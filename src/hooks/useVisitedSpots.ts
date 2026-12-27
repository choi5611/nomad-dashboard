import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

const EMPTY = new Set<string>()

// 사용자가 발견한 도시 중 방문 기록이 있는 것의 이름(City.name). 지구본이 가까이서만 작게 핀을 세움 (UX-21)
export function useVisitedSpots(): Set<string> {
  const { data } = useQuery({
    queryKey: ['visitedSpots'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('visited_discovered_cities')
      if (error) throw error
      return new Set(data ?? [])
    },
    staleTime: 5 * 60 * 1000,
  })
  // 실패하면 발견 도시 핀만 안 보임 (주요 도시 핀은 그대로)
  return data ?? EMPTY
}
