import { create } from 'zustand'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import { getT } from '@/store/useLocale'
import type { ChatRoom } from '@/types/friend'
import { textRecord } from '@/utils/cityNames'

export interface City {
  name: string
  lat: number
  lng: number
  timezone: string // e.g., 'Asia/Seoul'
  countryCode: string // e.g., 'KR'
  currencyCode: string // e.g., 'KRW'
  priority?: number // 1: Country Representative, 2: Major City, 3: Spot
  names?: Record<string, string> // 언어별 표시 이름 (D-19, 화면 표시·검색에만)
  aliases?: string[] // 검색만 되는 다른 표기
  id?: string // DB에서 받은 도시만 (검색으로 찾고 아직 등록 안 한 도시는 없음)
  discovererId?: string | null // 처음 등록한 사용자 (발견 도시 이름 신고에서 내 도시는 버튼을 숨김)
}

interface AppState {
  selectedCity: City | null
  setSelectedCity: (city: City, shouldPause?: boolean, openSidebar?: boolean) => void
  // 지도가 고른 도시로 가까이 갈지: 사용자가 고르면 true, 처음 위치 잡기(useInitialLocation, shouldPause=false)는 지구본만 돌림
  zoomToSelected: boolean
  isAutoRotating: boolean
  lastInteraction: number
  pauseRotation: () => void
  isSidebarOpen: boolean
  openSidebar: () => void
  closeSidebar: () => void
  isLoginModalOpen: boolean
  // 뒤 화면을 가리고 열려 있는 창(Dialog) 수 — 지구본이 그리기를 멈출지 정할 때 (N23)
  coveringDialogs: number
  openLoginModal: () => void
  closeLoginModal: () => void
  isSettingsOpen: boolean
  openSettings: () => void
  closeSettings: () => void
  isChatOpen: boolean
  toggleChat: () => void
  closeChat: () => void
  activeChat: { type: 'dm' | 'group' | 'open', id: string, name: string, avatar_url?: string } | null
  setActiveChat: (chat: { type: 'dm' | 'group' | 'open', id: string, name: string, avatar_url?: string } | null) => void
  // 1:1·방만 (도시 채팅은 볼 때만 받아서 안 읽음이 없음, C29 1단계)
  unreadState: {
    dms: Record<string, number>,
    rooms: Record<string, number>
  }
  incrementUnread: (type: 'dm' | 'room', id: string) => void
  resetUnread: (type: 'dm' | 'room', id?: string) => void
  // 1:1·방 안 읽음을 서버 값으로 (로그인·다시 연결 때, RT-06)
  fetchUnread: (userId: string) => Promise<void>
  // 대화 목록의 마지막 메시지 (1:1은 상대 id, 방은 방 id, D-03). 서버 값(로그인·다시 연결 때) + 실시간·내가 보낸 것
  chatPreviews: { dms: Record<string, ChatPreview>, rooms: Record<string, ChatPreview> }
  fetchChatPreviews: (userId: string) => Promise<void>
  setChatPreview: (type: 'dm' | 'room', id: string, preview: ChatPreview) => void
  markPreviewDeleted: (msgId: string) => void
  // 친구가 아닌 상대와의 1:1을 목록에서 숨김 (그 뒤 새 메시지가 오면 다시 보임). 성공했는지 돌려줌
  hideChat: (partnerId: string) => Promise<boolean>
  activeTab: 'city' | 'friends' | 'open'
  setActiveTab: (tab: 'city' | 'friends' | 'open') => void
  // 모바일 전용 뷰 관리
  setActiveView: (view: 'globe' | 'community' | 'chat' | 'settings') => void
  // 동적 도시 데이터 관리
  cities: City[]
  fetchCities: () => Promise<void>
  // 도시 목록 조회 실패 (핀 없는 지구본 대신 안내·다시 시도)
  citiesError: boolean
  discoveredCity: City | null
  setDiscoveredCity: (city: City | null) => void
  // 검색·지도에서 새로 찾은 장소: 약 15km 안에 등록된 도시가 있으면 그 도시를, 없으면 탐사 도시로 고른다
  selectFoundCity: (city: City) => void
  nameCity: (name: string, names: Record<string, string>) => void // 화면에 보일 언어별 이름을 더함 (저장하지 않음)
  // daily_limit: 24시간에 3곳까지(서버 guard_city_discovery, 20261101090005_xp_farming_guards.sql). 다시 시도해도 안 되므로 따로 알림
  registerCity: (city: City) => Promise<'ok' | 'daily_limit' | 'failed'>
  // 참여 중인 채팅방 정보
  joinedRooms: ChatRoom[]
  fetchJoinedRooms: (userId: string) => Promise<void>
  // 네비게이션 타겟 (알림 클릭 시 이동용)
  navigationTarget: { postId: string, commentId?: string } | null
  setNavigationTarget: (target: { postId: string, commentId?: string } | null) => void
}

const AUTO_ROTATE_DELAY = 5000 // 5초 후 다시 회전
const JOINED_ROOMS_ERROR_TOAST = 'joined-rooms-error'

// 본 대화를 서버에 '여기까지 읽음'으로 (RT-06). 보는 동안 새 메시지마다 불리므로 대화마다 2초에 한 번:
// 처음은 바로, 그 사이 다시 불리면 2초 뒤 한 번 더 (서버는 적는 순간의 시각을 씀)
const READ_THROTTLE_MS = 2000
const readTimers = new Map<string, { trailing: boolean }>()
function markReadOnServer(kind: 'dm' | 'room', id: string) {
  const key = `${kind}:${id}`
  const timer = readTimers.get(key)
  if (timer) {
    timer.trailing = true
    return
  }
  // 실패해도 안 읽음 수만 다음 로그인 때 예전 값이 될 뿐이라 알리지 않음 (다음에 볼 때 다시 적음)
  const send = () => Promise.resolve().then(() => supabase.rpc('mark_chat_read', { p_kind: kind, p_id: id })).catch(() => {})
  const state = { trailing: false }
  readTimers.set(key, state)
  void send()
  setTimeout(() => {
    readTimers.delete(key)
    if (state.trailing) void send()
  }, READ_THROTTLE_MS)
}

export interface ChatPreview {
  msgId: string
  at: string
  content: string | null // 지운 메시지는 null
  deleted: boolean
  senderId: string | null // 익명 라운지는 null
  // 1:1 상대 (친구가 아니게 된 상대는 친구 목록에 없어 여기서 그림)
  username?: string
  avatarUrl?: string | null
}

// 화면에 온 메시지 한 줄 → 미리보기 (실시간·보낸 결과)
export const previewOf = (m: { id: string; created_at?: string | null; content: string; deleted_at?: string | null; sender_id?: string | null }): ChatPreview => ({
  msgId: m.id,
  at: m.created_at ?? new Date().toISOString(),
  content: m.deleted_at ? null : m.content,
  deleted: !!m.deleted_at,
  senderId: m.sender_id ?? null,
})

interface CityRow {
  display_name: string
  lat: number
  lng: number
  timezone: string
  country_code: string
  currency_code: string
  priority?: number
  names?: unknown
  aliases?: unknown
  id?: string
  discoverer_id?: string | null
}

// 초기 기본값: 서울
const INITIAL_CITY: City = {
  name: "Seoul",
  lat: 37.5665,
  lng: 126.9780,
  timezone: "Asia/Seoul",
  countryCode: "KR",
  currencyCode: "KRW"
}

export const useStore = create<AppState>((set, get) => ({
  selectedCity: INITIAL_CITY,
  zoomToSelected: false,
  setSelectedCity: (city, shouldPause = true, openSidebar = true) => {
    set(openSidebar ? { selectedCity: city, isSidebarOpen: true, zoomToSelected: shouldPause } : { selectedCity: city, zoomToSelected: shouldPause })
    if (shouldPause) {
      get().pauseRotation()
    }
  },
  isAutoRotating: true,
  lastInteraction: 0,
  pauseRotation: () => {
    set({ isAutoRotating: false, lastInteraction: Date.now() })
    setTimeout(() => {
      const { lastInteraction } = get()
      if (Date.now() - lastInteraction >= AUTO_ROTATE_DELAY - 100) {
        set({ isAutoRotating: true })
      }
    }, AUTO_ROTATE_DELAY)
  },
  isSidebarOpen: false,
  openSidebar: () => set({ isSidebarOpen: true }),
  closeSidebar: () => set({ isSidebarOpen: false }),
  isLoginModalOpen: false,
  coveringDialogs: 0,
  openLoginModal: () => set({ isLoginModalOpen: true }),
  closeLoginModal: () => set({ isLoginModalOpen: false }),
  isSettingsOpen: false,
  openSettings: () => set({ isSettingsOpen: true, isSidebarOpen: false }), // 설정 열 때 커뮤니티 사이드바는 닫음
  closeSettings: () => set({ isSettingsOpen: false }),
  isChatOpen: false,
  toggleChat: () => set((state) => ({ isChatOpen: !state.isChatOpen })),
  closeChat: () => set({ isChatOpen: false }),
  activeChat: null,
  setActiveChat: (chat) => set({ activeChat: chat }),
  unreadState: { dms: {}, rooms: {} },
  incrementUnread: (type, id) => set((state) => {
    const newState = { ...state.unreadState }
    if (type === 'dm') {
      newState.dms = { ...newState.dms, [id]: Math.min(99, (newState.dms[id] || 0) + 1) }
    } else {
      newState.rooms = { ...newState.rooms, [id]: Math.min(99, (newState.rooms[id] || 0) + 1) }
    }
    return { unreadState: newState }
  }),
  resetUnread: (type, id) => set((state) => {
    // 로그아웃 상태면 서버가 받지 않음(로그인한 사람만 부를 수 있음)
    if (id) markReadOnServer(type, id)
    const newState = { ...state.unreadState }
    if (type === 'dm' && id) {
      newState.dms = { ...newState.dms, [id]: 0 }
    } else if (type === 'room' && id) {
      newState.rooms = { ...newState.rooms, [id]: 0 }
    } else if (type === 'dm') { // 전체 초기화 (탭 클릭 시 등)
      newState.dms = {}
    } else if (type === 'room') {
      newState.rooms = {}
    }
    return { unreadState: newState }
  }),
  fetchUnread: async (userId) => {
    // 실패하면 지금처럼 메모리 수만 (다시 연결될 때 다시 받음)
    const res = await Promise.resolve().then(() => supabase.rpc('my_unread_counts')).catch(() => null)
    const data = res && !res.error ? res.data : null
    // 기다리는 사이 로그아웃·계정 전환이 있었으면 앞사람 수를 넣지 않음
    if (!data || useAuth.getState().user?.id !== userId) return
    const dms: Record<string, number> = {}
    const rooms: Record<string, number> = {}
    for (const row of data) (row.kind === 'dm' ? dms : rooms)[row.id] = row.n
    // 지금 보고 있는 대화는 0 (받는 사이 읽은 것)
    // shortcut: 서버가 센 뒤 여기까지 오는 사이 온 실시간 +1은 덮여 빠질 수 있음, 다음에 다시 받을 때(다시 연결·새로고침) 맞춰짐
    const { isChatOpen, activeChat } = get()
    if (isChatOpen && activeChat) delete (activeChat.type === 'dm' ? dms : rooms)[activeChat.id]
    set({ unreadState: { dms, rooms } })
  },
  chatPreviews: { dms: {}, rooms: {} },
  fetchChatPreviews: async (userId) => {
    // 실패하면 미리보기 없이 (다시 연결될 때 다시 받음) — 목록 자체는 방·친구 목록으로 그려짐
    const startedAt = Date.now()
    const res = await Promise.resolve().then(() => supabase.rpc('my_chat_previews')).catch(() => null)
    const data = res && !res.error ? res.data : null
    if (!data || useAuth.getState().user?.id !== userId) return
    const dms: Record<string, ChatPreview> = {}
    const rooms: Record<string, ChatPreview> = {}
    for (const r of data) {
      const p: ChatPreview = { msgId: r.msg_id, at: r.last_at, content: r.content, deleted: r.deleted, senderId: r.sender_id }
      if (r.kind === 'dm') dms[r.id] = { ...p, username: r.username ?? undefined, avatarUrl: r.avatar_url }
      else rooms[r.id] = p
    }
    // 서버가 고르는 사이 실시간·보낸 결과로 들어온 것은 남김: 더 새 메시지, 같은 메시지의 지운 표시, 받는 동안 처음 생긴 대화
    // shortcut: '받는 동안'은 기기 시계로 5초 여유, 기기 시계가 크게 틀리면 다음에 다시 받을 때 맞춰짐
    const keep = (server: Record<string, ChatPreview>, current: Record<string, ChatPreview>) => {
      const out = { ...server }
      for (const [id, cur] of Object.entries(current)) {
        const srv = server[id]
        if (srv ? Date.parse(cur.at) > Date.parse(srv.at) || (cur.msgId === srv.msgId && cur.deleted) : Date.parse(cur.at) >= startedAt - 5000) {
          out[id] = { ...cur, username: cur.username ?? srv?.username, avatarUrl: cur.avatarUrl ?? srv?.avatarUrl }
        }
      }
      return out
    }
    const current = get().chatPreviews
    set({ chatPreviews: { dms: keep(dms, current.dms), rooms: keep(rooms, current.rooms) } })
  },
  setChatPreview: (type, id, preview) => set((state) => {
    const key = type === 'dm' ? 'dms' : 'rooms'
    const prev = state.chatPreviews[key][id]
    // 늦게 온 옛 메시지로 덮지 않음 (같은 메시지면 보낸 결과로 바꿈)
    if (prev && prev.msgId !== preview.msgId && Date.parse(prev.at) > Date.parse(preview.at)) return {}
    const next = { ...prev, ...preview, username: prev?.username ?? preview.username, avatarUrl: prev?.avatarUrl ?? preview.avatarUrl }
    return { chatPreviews: { ...state.chatPreviews, [key]: { ...state.chatPreviews[key], [id]: next } } }
  }),
  markPreviewDeleted: (msgId) => set((state) => {
    const mark = (m: Record<string, ChatPreview>) => {
      const hit = Object.keys(m).find((k) => m[k].msgId === msgId)
      return hit ? { ...m, [hit]: { ...m[hit], content: null, deleted: true } } : m
    }
    const dms = mark(state.chatPreviews.dms)
    const rooms = mark(state.chatPreviews.rooms)
    return dms === state.chatPreviews.dms && rooms === state.chatPreviews.rooms ? {} : { chatPreviews: { dms, rooms } }
  }),
  hideChat: async (partnerId) => {
    const { error } = await supabase.rpc('hide_chat', { p_partner: partnerId })
    if (error) return false
    set((state) => {
      const dms = { ...state.chatPreviews.dms }
      delete dms[partnerId]
      // 안 읽음도 지움: 배지에 남으면 숨긴 대화라 열어서 지울 길이 없음 (서버는 친구가 보낸 것만 세서 다음에 받아도 0)
      const unread = { ...state.unreadState.dms }
      delete unread[partnerId]
      return { chatPreviews: { ...state.chatPreviews, dms }, unreadState: { ...state.unreadState, dms: unread } }
    })
    return true
  },
  activeTab: 'city',
  setActiveTab: (tab) => set({ activeTab: tab }),
  setActiveView: (view) => set({
    isSidebarOpen: view === 'community',
    isChatOpen: view === 'chat',
    isSettingsOpen: view === 'settings',
  }),
  cities: [],
  citiesError: false,
  fetchCities: async () => {
    // 다시 시도를 누르면 안내가 잠깐 사라졌다 실패 시 다시 떠서 눌린 걸 알 수 있음
    set({ citiesError: false })
    const { data, error } = await supabase
      .from('cities')
      .select('*')
      .order('priority', { ascending: true })

    if (error || !data) {
      console.error('Error fetching cities:', error)
      set({ citiesError: true })
      return
    }
    const mappedCities: City[] = (data as CityRow[]).map((c) => ({
      name: c.display_name,
      lat: c.lat,
      lng: c.lng,
      timezone: c.timezone,
      countryCode: c.country_code,
      currencyCode: c.currency_code,
      priority: c.priority,
      // 방금 등록한 도시는 DB에 이름이 없어(사용자는 못 넣음) 보고 있던 이름을 이어 씀
      names: { ...(get().selectedCity?.name === c.display_name ? get().selectedCity?.names : {}), ...textRecord(c.names) },
      aliases: Array.isArray(c.aliases) ? c.aliases.filter((a): a is string => typeof a === 'string') : [],
      id: c.id,
      discovererId: c.discoverer_id,
    }))
    // 고른 도시가 처음 기본값(INITIAL_CITY)이나 예전 목록의 것이면 받은 것으로 바꿔 여러 언어 이름(names)·최신 값이 따라오게.
    // 내용이 같으면 그대로 둠 (다시 연결할 때 받아도 카메라가 그 도시로 되돌아가지 않게)
    const selected = get().selectedCity
    const fresh = selected && mappedCities.find((c) => c.name === selected.name)
    if (fresh && JSON.stringify(fresh) !== JSON.stringify(selected)) set({ cities: mappedCities, selectedCity: fresh })
    else set({ cities: mappedCities })
  },
  discoveredCity: null,
  setDiscoveredCity: (city) => set({ discoveredCity: city }),
  nameCity: (name, names) => {
    const add = <T extends City | null>(c: T): T => (c?.name === name ? { ...c, names: { ...c.names, ...names } } : c)
    set((s) => ({ cities: s.cities.map(add), selectedCity: add(s.selectedCity), discoveredCity: add(s.discoveredCity) }))
  },
  selectFoundCity: (city) => {
    const existing = get().cities.find((db) => Math.abs(db.lat - city.lat) < 0.15 && Math.abs(db.lng - city.lng) < 0.15)
    set({ discoveredCity: existing ? null : city })
    get().setSelectedCity(existing ?? city)
  },
  registerCity: async (city) => {
    try {
      const { error } = await supabase.from('cities').insert({
        name: city.name.toLowerCase().replace(/\s+/g, '-'), // URL-friendly name
        display_name: city.name, // 보여질 이름
        lat: city.lat,
        lng: city.lng,
        country_code: city.countryCode,
        timezone: city.timezone || "UTC",
        currency_code: city.currencyCode || "USD",
        priority: 3
      })

      if (error) throw error
      
      // 🏆 최초 발견자 보너스(+100)는 cities INSERT 트리거(award_xp_on_city)가 서버에서 지급

      // 상태 갱신
      await useStore.getState().fetchCities()
      set({ discoveredCity: null })
      return 'ok'
    } catch (e) {
      console.error("Failed to register city:", e)
      return (e as { message?: unknown })?.message === 'daily city discovery limit reached' ? 'daily_limit' : 'failed'
    }
  },
  joinedRooms: [],
  fetchJoinedRooms: async (userId: string) => {
    // 실패하면 빈 목록처럼 보이지 않게 알리고 다시 시도 (같은 id라 실시간 갱신이 연달아 실패해도 한 개, 성공하면 닫음)
    const fail = (err: unknown) => {
      console.error('Error fetching joined rooms:', err)
      const t = getT()
      toast.error(t.system.joinedRoomsFailed, {
        id: JOINED_ROOMS_ERROR_TOAST,
        duration: Infinity,
        action: { label: t.common.retry, onClick: () => useStore.getState().fetchJoinedRooms(userId) },
      })
    }
    // 기다리는 사이 로그아웃·계정 전환이 있었으면 앞사람 방 목록을 다시 넣지 않는다 (fetchProfile과 같은 경쟁)
    const stale = () => useAuth.getState().user?.id !== userId
    try {
      const { data: memberData, error: memberError } = await supabase
        .from('room_members')
        .select('room_id')
        .eq('user_id', userId)

      if (stale()) return
      if (memberError) return fail(memberError)

      if (!memberData || memberData.length === 0) {
        set({ joinedRooms: [] })
        toast.dismiss(JOINED_ROOMS_ERROR_TOAST)
        return
      }

      const roomIds = memberData.map(r => r.room_id)

      const [{ data: rooms, error: roomsError }, { data: owners }, { data: names }] = await Promise.all([
        supabase
          .from('chat_rooms')
          .select('id, name, description, is_open, is_anonymous, tags')
          .in('id', roomIds)
          .order('created_at', { ascending: false }),
        // 방장은 chat_rooms에서 못 읽는다. 실패해도(마이그레이션 전 등) 방 목록은 채우고 방장만 비움
        supabase.rpc('my_room_owners'),
        // 나에게만 보이는 방 이름은 본인 것만 서버가 준다 (room_members.custom_name은 못 읽음). 실패하면 원래 이름
        supabase.rpc('my_room_custom_names'),
      ])
      if (stale()) return
      if (roomsError || !rooms) return fail(roomsError)
      const ownerOf = new Map(((owners ?? []) as { room_id: string; owner_id: string | null }[]).map((o) => [o.room_id, o.owner_id]))
      const customNames = new Map(((names ?? []) as { room_id: string; custom_name: string }[]).map((n) => [n.room_id, n.custom_name]))

      const roomsWithCustomName = rooms.map(room => ({
        ...room,
        // shortcut: 마이그레이션(20261221233000) 전 DB에는 is_anonymous가 없어 is_open으로 대신함, 운영 적용 후 제거 가능
        is_anonymous: room.is_anonymous ?? room.is_open,
        created_by: ownerOf.get(room.id) ?? null,
        custom_name: customNames.get(room.id) || null
      }))
      set({ joinedRooms: roomsWithCustomName })
      toast.dismiss(JOINED_ROOMS_ERROR_TOAST)
    } catch (err) {
      if (!stale()) fail(err)
    }
  },
  navigationTarget: null,
  setNavigationTarget: (target) => set({ 
    navigationTarget: target,
    isSidebarOpen: !!target // 타겟이 설정되면 사이드바를 자동으로 엽니다.
  })
}))

// 채팅 안 읽음 수 — 헤더·모바일 하단바·채팅 탭(친구 탭 = DM + 그룹, 오픈 탭 = 라운지)이 같이 쓴다
// 방은 지금 들어가 있는 방만 센다: 다른 기기에서 나간 방의 남은 수는 목록에 없어 열어서 지울 수 없다
export function selectUnreadCounts({ unreadState, joinedRooms }: Pick<AppState, 'unreadState' | 'joinedRooms'>) {
  let friends = Object.values(unreadState.dms).reduce((a, b) => a + b, 0)
  let open = 0
  for (const room of joinedRooms) {
    const n = unreadState.rooms[room.id] || 0
    if (room.is_anonymous) open += n
    else friends += n
  }
  return { friends, open, total: friends + open }
}
