import { useInfiniteQuery, useQuery } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import type { ChatInfo, DMMessage } from "@/types/message"

const PAGE_SIZE = 30

export function useInfiniteMessages(chat: ChatInfo, userId: string | undefined) {
  // 1. 멤버십 및 방 정보 우선 조회
  const membership = useQuery({
    queryKey: ['chatMembership', chat.id, userId],
    queryFn: async () => {
      if (!userId || !chat.id) return null

      // [핵심 수정] DM인 경우 방 정보 상시 조회를 하지 않음 (406 에러 방지)
      if (chat.type === 'dm') {
        return { isCreator: false, joinedAt: new Date(0).toISOString(), memberInfo: null }
      }

      // 방 정보(익명 여부)·방장 여부(created_by는 못 읽어 서버에 물음)·멤버십 정보 병렬 조회
      const [roomResult, ownerResult, memberResult] = await Promise.all([
        supabase.from('chat_rooms').select('is_anonymous').eq('id', chat.id).maybeSingle(), // single() 대신 maybeSingle()로 안전하게 조회
        supabase.rpc('is_room_owner', { rid: chat.id }),
        // custom_name은 컬럼 권한이 없어 '*'로 읽으면 권한 오류
        supabase.from('room_members').select('created_at').eq('room_id', chat.id).eq('user_id', userId).maybeSingle()
      ])

      // 못 물어본 것을 '멤버 아님'으로 보면 라운지 기록이 잠긴 채 1분 캐시된다 → 실패로 던져 다시 시도
      const failed = roomResult.error ?? ownerResult.error ?? memberResult.error
      if (failed) throw failed

      const isCreator = ownerResult.data === true
      const isAnonymousRoom = roomResult.data?.is_anonymous
      const memberInfo = memberResult.data
      

      let joinedAt = new Date().toISOString()

      // 생성자이거나, 실명 그룹방(is_anonymous=false)인 경우 히스토리 전체 공개 (동기화 문제 해결을 위한 조치)
      if (isCreator || isAnonymousRoom === false) {
        joinedAt = new Date(0).toISOString() 
      } else if (memberInfo && memberInfo.created_at) {
        const date = new Date(memberInfo.created_at)
        // 1시간 버퍼
        date.setHours(date.getHours() - 1)
        joinedAt = date.toISOString()
      } else {
        console.warn(' - Final Result: NO MEMBERSHIP found. History locked to NULL.');
      }

      return { isCreator, joinedAt, memberInfo }
    },
    enabled: !!userId && !!chat.id,
    staleTime: 60 * 1000,
  })

  const { data: membershipData, isSuccess: isMembershipLoaded } = membership

  // 2. 메시지 조회 (멤버십 정보가 로드된 후에만 실행)
  const query = useInfiniteQuery({
    // 사용자 id까지 넣어 같은 기기에서 계정이 바뀌어도 앞사람 대화 캐시를 쓰지 않는다 (C23, 로그아웃 정리와 별개로)
    queryKey: ["messages", chat.type, chat.id, userId, membershipData?.joinedAt, membershipData?.isCreator],
    queryFn: async ({ pageParam = 0 }) => {
      if (!userId) throw new Error("User not authenticated")

      const from = (pageParam as number) * PAGE_SIZE
      const to = from + PAGE_SIZE - 1
      
      // 비밀 그룹방 + 멤버인 경우, 캐시가 꼬일 수 있으므로 확실한 과거 시간으로 재설정
      const joinedAt = membershipData?.joinedAt || new Date(0).toISOString()
      

      let data, error

      if (chat.type === 'dm') {
        const result = await supabase
          .from('direct_messages')
          .select('*, sender:profiles!sender_id(username, avatar_url, country_code)')
          .or(`and(sender_id.eq.${userId},receiver_id.eq.${chat.id}),and(sender_id.eq.${chat.id},receiver_id.eq.${userId})`)
          .order('created_at', { ascending: false })
          .range(from, to)

        data = result.data
        error = result.error
      } else {
        const queryBuilder = supabase.from('direct_messages').select('*, sender:profiles!sender_id(username, avatar_url, country_code)')

        const result = await queryBuilder
          .eq('room_id', chat.id)
          .gte('created_at', joinedAt)
          .order('created_at', { ascending: false })
          .range(from, to)

        data = result.data
        error = result.error
        
      }

      if (error) {
        console.error("[CMS-Debug] Supabase Error:", error);
        throw error
      }

      return {
        messages: (data || []) as DMMessage[],
        nextPage: (data && data.length === PAGE_SIZE) ? (pageParam as number) + 1 : undefined,
      }
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
    initialPageParam: 0,
    enabled: !!userId && !!chat.id && (chat.type === 'dm' || isMembershipLoaded),
    // 0이면 다시 열 때마다 불러온 모든 페이지를 재요청 (PERF-18). 캐시를 바로 보여 주고, 최신은 실시간 + (재)연결 때 무효화(useMessages)로
    staleTime: 60 * 1000,
    // 화면을 껐다 켜거나 탭으로 돌아오면(1분 지났을 때) 다시 받는다 — 앱 기본값(false)과 다름 (RT-01)
    refetchOnWindowFocus: true,
  })

  return {
    ...query,
    membershipData,
    // 멤버십을 받는 중·못 받은 것도 이 대화를 받는 중·못 받은 것 (빈 대화로 보이지 않게)
    isLoading: membership.isLoading || query.isLoading,
    loadError: !query.data && ((membership.isError && !membershipData) || query.isError),
    reload: () => void (isMembershipLoaded ? query.refetch() : membership.refetch()),
  }
}
