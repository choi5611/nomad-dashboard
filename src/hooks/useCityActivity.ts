import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

const REFRESH_MS = 60 * 1000
const EMPTY: Record<string, number> = {}

async function fetchActivities() {
  // 최근 30분간의 활동만 체크
  const recentThreshold = new Date(Date.now() - 30 * 60 * 1000).toISOString()

  // shortcut: 30분 안의 행을 전부 받아 브라우저에서 센다, 활동이 늘면 city_id로 묶어 세는 RPC로 교체 (DB 변경 필요)
  const [posts, messages] = await Promise.all([
    supabase.from('posts').select('city_id').gt('created_at', recentThreshold),
    supabase.from('messages').select('city_id').gt('created_at', recentThreshold),
  ])
  if (posts.error) throw posts.error
  if (messages.error) throw messages.error

  const counts: Record<string, number> = {}

  posts.data?.forEach(p => {
    if (p.city_id) {
      const id = p.city_id.toLowerCase()
      counts[id] = (counts[id] || 0) + 3 // 게시글은 더 높은 가중치 (+3)
    }
  })

  messages.data?.forEach(m => {
    if (m.city_id) {
      const id = m.city_id.toLowerCase()
      counts[id] = (counts[id] || 0) + 1
    }
  })

  return counts
}

export function useCityActivity() {
  const { data } = useQuery({
    queryKey: ['cityActivity'],
    queryFn: fetchActivities,
    staleTime: REFRESH_MS,
    // 1분마다 갱신하되 탭이 숨겨져 있으면 쉰다(refetchIntervalInBackground 기본 false).
    // 다시 보이면 1분이 지났을 때만 바로 갱신한다
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: true,
  })
  // 실패하면 마지막으로 받은 값을 그대로 쓴다 (Query가 data를 유지)
  return data ?? EMPTY
}
