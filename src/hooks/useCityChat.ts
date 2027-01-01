import { useState, useEffect, useRef, useMemo, useCallback } from "react"
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { getT } from "@/store/useLocale"
import { useStore } from "@/store/useStore"
import type { CityMessage } from "@/types/city-chat"
import type { RealtimeChannel, User } from "@supabase/supabase-js"
import type { Profile } from "@/types/profile"
import { useMessageDeletion } from "./useMessageDeletion"
import { fetchSenderProfile } from "./messageSenders"
import { capRealtime, keptAfterCut, firstPageOnly, type RealtimeList } from "./chatBuffer"

const PAGE_SIZE = 30

// 한 채널 정원: 넘으면 다음에 들어오는 사람부터 다음 채널 (todo C29 3단계 — 사람이 적을 때 나누면 방이 비어 보여서 붐빌 때만)
// 50: 메시지 하나를 받는 사람 수(Broadcast 전달)를 줄이려고 (예전 200)
// shortcut: 둘이 같은 순간에 들어오면 둘 다 같은 채널을 골라 정원을 조금 넘을 수 있음, 정원이 엄격해야 하면 서버에서 배정
const CHANNEL_CAP = 50
const MAX_CHANNEL = 50 // DB 검사 messages_channel_range와 같게

// 프레즌스로 채널마다 몇 명인지. 채널을 안 싣는 클라이언트(앱·옛 웹)와 이상한 값은 1번 채널로 (프레즌스는 남이 보낸 값)
type PresenceMeta = { channel?: unknown }
function channelCounts(state: Record<string, PresenceMeta[]>): Map<number, number> {
  const counts = new Map<number, number>()
  for (const metas of Object.values(state)) {
    const c = metas[metas.length - 1]?.channel
    const n = typeof c === 'number' && Number.isInteger(c) && c >= 1 && c <= MAX_CHANNEL ? c : 1
    counts.set(n, (counts.get(n) ?? 0) + 1)
  }
  return counts
}

// 나가는 중인 채널 (이름 → 나가기 완료). 프레즌스·방 토픽은 같은 방이면 모두 같은 이름을 써야 하는데,
// 같은 이름 채널을 나가기 전에 다시 만들면 supabase-js가 나가는 채널을 돌려줘 구독이 죽는다 (도시·채널 A→B→A 빠른 전환, RT-04)
const leavingChannels = new Map<string, Promise<unknown>>()
// 나가는 중인 같은 이름 채널이 있으면 나간 뒤에 만든다
const afterLeaving = (topic: string, join: () => void) => {
  const leaving = leavingChannels.get(topic)
  if (leaving) leaving.then(join)
  else join()
}
function leave(topic: string, channel: RealtimeChannel) {
  const done = Promise.resolve(supabase.removeChannel(channel)).catch(() => {})
  leavingChannels.set(topic, done)
  done.finally(() => {
    if (leavingChannels.get(topic) === done) leavingChannels.delete(topic)
  })
}

async function fetchCityMessages(cityId: string, channel: number, page: number) {
  const from = page * PAGE_SIZE
  const to = from + PAGE_SIZE - 1

  const { data, error } = await supabase
    .from("messages")
    .select("*, profiles(username, avatar_url, country_code, country_uncertain)")
    .eq("city_id", cityId)
    .eq("channel", channel)
    .order("created_at", { ascending: false })
    .range(from, to)

  if (error) {
    console.error("Chat fetch error:", error)
    throw error
  }

  return (data || []) as CityMessage[]
}

export function useCityChat(
  cityName: string | undefined,
  user: User | null,
  profile: Profile | null
) {
  const cityId = cityName?.toLowerCase()
  const queryClient = useQueryClient()

  // 어느 도시의 접속자 수인지 같이 둠: 첫 sync 전·도시를 옮긴 직후에는 모름(null) — 가짜 1명이나 옛 도시 수를 보이지 않게 (RT-05)
  const [online, setOnline] = useState<{ cityId: string | undefined; counts: Map<number, number> } | null>(null)
  // 이 도시에서 들어간 채널. 첫 sync에서 정원이 남은 가장 낮은 채널로 정하기 전에는 1번
  const [choice, setChoice] = useState<{ cityId: string; channel: number } | null>(null)
  const channel = cityId && choice?.cityId === cityId ? choice.channel : 1
  // 프레즌스(도시마다 하나)가 지금 채널을 읽는다
  const channelNoRef = useRef(channel)
  channelNoRef.current = channel
  // 실시간/낙관적 메시지 (캐시된 히스토리와 별개로 관리, 최근 MAX_REALTIME개만)
  const [realtime, setRealtime] = useState<RealtimeList<CityMessage>>({ list: [], cutMs: null })
  const setRealtimeMessages = useCallback(
    (update: (list: CityMessage[]) => CityMessage[]) => setRealtime((s) => capRealtime(s, update(s.list))),
    []
  )
  const bufferRef = useRef<CityMessage[]>([])
  const { markDeleted, withDeleted, deleteMessage } = useMessageDeletion()

  // 1. 히스토리 로드 (도시별 캐싱 — 재방문 시 캐시 즉시 표시 후 백그라운드 갱신)
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isLoading,
    isError,
    refetch,
  } = useInfiniteQuery({
    queryKey: ["cityMessages", cityId, channel],
    queryFn: ({ pageParam }) => fetchCityMessages(cityId!, channel, pageParam as number),
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === PAGE_SIZE ? allPages.length : undefined,
    initialPageParam: 0,
    enabled: !!cityId,
    // 0이면 다시 열 때마다 불러온 모든 페이지를 재요청 (PERF-18). 최신은 실시간 + (재)연결 때 무효화로 받는다
    staleTime: 60 * 1000,
    // 화면을 껐다 켜거나 탭으로 돌아오면(1분 지났을 때) 다시 받는다 — 앱 기본값(false)과 다름 (RT-01)
    refetchOnWindowFocus: true,
  })

  // 2. 히스토리(내림차순 페이지) + 실시간 버퍼 병합, 중복 제거 후 시간순 정렬
  const messages = useMemo(() => {
    const history = (data?.pages.flat() ?? []).filter((m) => keptAfterCut(realtime.cutMs, m))
    const uniqueMap = new Map<string, CityMessage>()
    for (const m of [...history].reverse()) uniqueMap.set(m.id, m)
    for (const m of realtime.list) {
      const fromHistory = uniqueMap.get(m.id)
      if (!fromHistory) uniqueMap.set(m.id, m)
      // 히스토리가 다시 불러와져도 내 메시지의 key가 바뀌지 않게
      else if (m.clientKey) uniqueMap.set(m.id, { ...fromHistory, clientKey: m.clientKey })
    }
    // 보내는 중인 내 메시지는 기기 시계와 상관없이 맨 아래, 나머지는 서버 시각순 (BUG-33)
    return Array.from(uniqueMap.values()).map(withDeleted).sort(
      (a, b) => Number(!!a.pending) - Number(!!b.pending) || new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    )
  }, [data, realtime, withDeleted])

  // 도시·채널을 바꾸면 이전 방의 실시간 메시지/버퍼 초기화
  useEffect(() => {
    bufferRef.current = []
    setRealtime({ list: [], cutMs: null })
  }, [cityId, channel])

  // 로그인 상태가 바뀌어도 채널을 다시 만들지 않도록 user id는 ref로 읽는다
  // (같은 이름 채널을 바로 다시 만들면 supabase-js가 닫히는 중인 채널을 돌려줘 구독이 조용히 죽음)
  const userIdRef = useRef(user?.id)
  // 이 기기에서 insert 응답을 기다리는 내 메시지 수
  const pendingSendsRef = useRef(0)
  useEffect(() => {
    userIdRef.current = user?.id
  }, [user?.id])

  // 스텔스 모드면 도시 접속자 수에서도 빠진다
  const isStealth = !!user && !!profile?.is_stealth_mode
  const isStealthRef = useRef(isStealth)
  const channelRef = useRef<RealtimeChannel | null>(null)
  const joinedRef = useRef(false)
  // 실시간 연결이 끊긴 도시 (supabase-js가 알아서 다시 붙는다). 도시를 바꾸면 그 도시 기준으로 다시 판단
  const [lostCityId, setLostCityId] = useState<string | null>(null)

  // 3. 프레즌스: 도시 전체 공개 토픽에서 채널마다 접속자 수를 세고, 첫 sync에서 들어갈 채널을 정한다
  useEffect(() => {
    if (!cityId) return

    const topic = `chat:${cityId}`
    let channel: RealtimeChannel | null = null
    let closed = false
    // 이번 구독에서 채널을 정했는지 (다시 붙을 때는 정한 채널 그대로 다시 알림)
    let settled = false
    const track = (ch: RealtimeChannel) => ch.track({ online_at: new Date().toISOString(), channel: channelNoRef.current })

    const join = () => {
      if (closed) return
      const ch = supabase.channel(topic)
      channel = ch
      channelRef.current = ch

      ch
        .on('presence', { event: 'sync' }, () => {
          if (closed) return // 나가는 중인 옛 도시 채널이 새 도시 접속자 수를 덮지 않게
          const counts = channelCounts(ch.presenceState<PresenceMeta>())
          setOnline({ cityId, counts })
          if (settled) return
          // 처음 sync(들어오기 전의 접속자)에서 정원이 남은 가장 낮은 채널로 정하고 그 채널로 알린다
          settled = true
          let n = 1
          while (n < MAX_CHANNEL && (counts.get(n) ?? 0) >= CHANNEL_CAP) n++
          channelNoRef.current = n
          setChoice({ cityId, channel: n })
          if (!isStealthRef.current) void track(ch)
        })
        .subscribe(async (status) => {
          if (closed || status !== 'SUBSCRIBED') return
          joinedRef.current = true
          // 처음 붙을 때는 첫 sync에서 채널을 정한 뒤 알린다
          if (settled && !isStealthRef.current) await track(ch)
        })
    }
    afterLeaving(topic, join)

    // 200ms 배치 flush (렌더 폭주 방지)
    const timer = setInterval(() => {
      if (bufferRef.current.length > 0) {
        // 보내는 중이면 내 메시지는 insert 응답(실제 id)이 올 때까지 남겨 둔다
        // — 실시간이 응답보다 먼저 와도 낙관적 메시지와 두 번 보이지 않게 (응답 뒤엔 아래 id 비교로 걸러짐)
        const hold = (m: CityMessage) => pendingSendsRef.current > 0 && m.author_id === userIdRef.current
        const flushed = bufferRef.current.filter((m) => !hold(m))
        bufferRef.current = bufferRef.current.filter(hold)
        if (flushed.length === 0) return
        setRealtimeMessages((prev) => {
          const existingIds = new Set(prev.map(m => m.id))
          const uniqueNewMessages = flushed.filter(m => !existingIds.has(m.id))
          if (uniqueNewMessages.length === 0) return prev
          return [...prev, ...uniqueNewMessages]
        })
      }
    }, 200)

    return () => {
      closed = true
      channelRef.current = null
      joinedRef.current = false
      clearInterval(timer)
      queryClient.setQueriesData<InfiniteData<CityMessage[]>>({ queryKey: ["cityMessages", cityId] }, firstPageOnly)
      if (channel) leave(topic, channel)
    }
  }, [cityId, queryClient, setRealtimeMessages])

  // 4. 새 메시지·삭제: 이 방(도시·채널)의 비공개 Broadcast 토픽만 받는다. DB 트리거가 메시지마다 한 번 보냄 (20261228230000)
  //    — 예전처럼 모든 도시의 메시지를 받아 거르지 않음. 'city:' 토픽은 로그인 안 해도 읽기만 됨 (realtime.messages 정책)
  useEffect(() => {
    if (!cityId) return

    const topic = `city:${cityId}:${channel}`
    let room: RealtimeChannel | null = null
    let closed = false

    const join = () => {
      if (closed) return
      room = supabase.channel(topic, { config: { private: true } })
        // payload는 messages 행 그대로 (to_jsonb)
        .on('broadcast', { event: 'insert' }, async ({ payload }) => {
          if (closed) return
          // 보낸 사람 프로필은 사람마다 캐시 (메시지마다 조회하지 않음, RT-03)
          const profiles = await fetchSenderProfile(queryClient, payload.author_id)
          // 기다리는 사이 다른 도시·채널로 옮겼으면 버린다 (버퍼는 도시와 상관없이 하나)
          if (closed) return
          bufferRef.current.push({ ...payload, profiles } as CityMessage)
        })
        // 메시지 UPDATE는 삭제(delete_own_message)뿐
        .on('broadcast', { event: 'update' }, ({ payload }) => {
          if (payload.deleted_at) markDeleted(payload.id, payload.deleted_at)
        })
        .subscribe((status) => {
          if (closed) return
          if (status !== 'SUBSCRIBED') {
            setLostCityId(cityId) // CHANNEL_ERROR · TIMED_OUT · CLOSED
            return
          }
          setLostCityId(null)
          // 처음 붙을 때(닫혀 있던 동안)와 다시 붙을 때(끊긴 동안) 놓친 메시지를 다시 받는다 (RT-01)
          queryClient.invalidateQueries({ queryKey: ["cityMessages", cityId] })
        })
    }
    afterLeaving(topic, join)

    return () => {
      closed = true
      if (room) leave(topic, room)
    }
  }, [cityId, channel, markDeleted, queryClient])

  // 스텔스 설정이 바뀌면 채널은 그대로 두고 트래킹만 켜고 끈다
  useEffect(() => {
    isStealthRef.current = isStealth
    const channel = channelRef.current
    if (!channel || !joinedRef.current) return
    if (isStealth) channel.untrack()
    else channel.track({ online_at: new Date().toISOString(), channel: channelNoRef.current })
  }, [isStealth])

  // 다른 채널로 옮기기 (정원이 찬 채널은 화면에서 못 고름). 접속자 수에 바로 반영되게 새 채널로 다시 알림
  const switchChannel = useCallback((n: number) => {
    if (!cityId || n === channelNoRef.current || n < 1 || n > MAX_CHANNEL) return
    channelNoRef.current = n
    setChoice({ cityId, channel: n })
    const ch = channelRef.current
    if (ch && joinedRef.current && !isStealthRef.current) ch.track({ online_at: new Date().toISOString(), channel: n })
  }, [cityId])

  // 저장됐는지 돌려줌 (실패하면 입력칸이 쓰던 글을 되돌림, BUG-01)
  const handleSendMessage = async (content: string): Promise<boolean> => {
    if (!user || !content.trim() || !cityId) return false

    const tempId = Math.random().toString(36).substring(7)
    const senderProfile = {
      username: profile?.username || user.email?.split('@')[0] || getT().chat.unknownUser, // 화면용 (저장하지 않음)
      avatar_url: profile?.avatar_url || null,
      country_code: profile?.country_code || null, // 없으면 국기를 그리지 않는다 (예전엔 'KR')
      country_uncertain: profile?.country_uncertain
    }
    const optimisticMessage: CityMessage = {
      id: tempId,
      content,
      author_id: user.id,
      city_id: cityId,
      channel,
      created_at: new Date().toISOString(),
      pending: true,
      profiles: senderProfile
    }

    setRealtimeMessages(prev => [...prev, optimisticMessage])
    pendingSendsRef.current++

    try {
      // 아직 등록되지 않은 도시의 첫 채팅이면 먼저 등록
      const { selectedCity, registerCity } = useStore.getState()
      if (selectedCity?.name === cityName) await registerCity(selectedCity!)
      const { data: inserted, error } = await supabase
        .from("messages")
        .insert({
          content,
          author_id: user.id,
          city_id: cityId,
          channel,
        })
        .select()
        .single()
      if (error) throw error

      // 임시 메시지를 실제 DB 행으로 교체 (캐시 갱신 시 중복 방지)
      setRealtimeMessages(prev =>
        prev.map(m => m.id === tempId ? { ...inserted, profiles: senderProfile, clientKey: tempId } as CityMessage : m)
      )
      return true
    } catch (err) {
      setRealtimeMessages(prev => prev.filter(m => m.id !== tempId))
      toast.error(getT().chat.sendFailed(userErrorMessage(err)))
      return false
    } finally {
      pendingSendsRef.current--
    }
  }

  const handleFetchNextPage = async () => {
    if (!hasNextPage || isFetchingNextPage) return
    await fetchNextPage()
  }

  const counts = online && online.cityId === cityId ? online.counts : null
  // 사람이 있는 채널 + 내 채널. 하나뿐이면 화면에 채널을 보이지 않는다
  const channels = [...new Set([...(counts?.keys() ?? []), channel])]
    .sort((a, b) => a - b)
    .map((n) => ({ n, count: counts?.get(n) ?? 0, full: n !== channel && (counts?.get(n) ?? 0) >= CHANNEL_CAP }))

  return {
    messages,
    // 내 채널의 접속자 수 (채널이 하나면 도시 전체)
    onlineCount: counts ? counts.get(channel) ?? 0 : null,
    channel,
    channels,
    switchChannel,
    isReconnecting: !!cityId && lostCityId === cityId,
    loading: isLoading,
    loadError: isError && !data,
    reload: () => void refetch(),
    // 실시간이 넘쳐 옛 기록을 숨겼으면 위로 더 불러오지 않는다 (다시 열면 처음부터)
    hasNextPage: hasNextPage && realtime.cutMs === null,
    isFetchingNextPage,
    loadOlderFailed: isFetchNextPageError,
    fetchNextPage: handleFetchNextPage,
    handleSendMessage,
    handleDeleteMessage: deleteMessage
  }
}
