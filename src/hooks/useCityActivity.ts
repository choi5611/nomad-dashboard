import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

const REFRESH_MS = 60 * 1000
const EMPTY: Record<string, number> = {}

async function fetchActivities() {
  // 최근 30분 글 3점·도시 채팅 1점을 DB가 도시 id(소문자)별로 묶어 센다 (supabase/migrations/20261222141100_city_activity.sql)
  const { data, error } = await supabase.rpc('city_activity')
  if (error) throw error
  return Object.fromEntries(((data ?? []) as { city_id: string; score: number }[]).map((r) => [r.city_id, r.score]))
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
