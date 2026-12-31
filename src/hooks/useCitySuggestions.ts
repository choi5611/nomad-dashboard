import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore, type City } from "@/store/useStore"
import type { Database } from "@/types/database"
import { isAdmin } from "./useModeration"

export type CitySuggestion = Database["public"]["Functions"]["admin_city_suggestions"]["Returns"][number]

/** 고른 곳이 아직 지도에 핀이 없는 장소인가 (검색·바탕 지명으로 연 곳). 핀은 운영자만 만들어서 글 대신 건의를 받음 */
export const useUnpinnedCity = (): City | null =>
  useStore((s) => {
    const city = s.selectedCity
    // 보고 있는 동안 핀이 생기면(운영자가 승인) 바로 풀림. 이름이 같은 다른 나라 도시는 이 곳의 핀이 아님
    return city && s.discoveredCity?.name === city.name && !s.cities.some((c) => c.name === city.name && c.countryCode === city.countryCode) ? city : null
  })

/** 핀 건의 (20270101010000_city_suggestions.sql, 하루 3곳) */
export function useSuggestCity() {
  return useMutation({
    mutationFn: async (city: City) => {
      const { error } = await supabase.rpc("suggest_city", {
        p_name: city.name,
        p_lat: city.lat,
        p_lng: city.lng,
        p_country_code: city.countryCode,
        p_timezone: city.timezone,
        p_currency_code: city.currencyCode,
        p_names: city.names ?? {},
      })
      if (error) throw error
    },
  })
}

const suggestionQueue = queryOptions({
  queryKey: ["admin-city-suggestions"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("admin_city_suggestions")
    if (error) throw error
    return data
  },
})

/** 운영자: 건의 목록 (같은 곳은 묶임) */
export const useSuggestionQueue = () => useQuery(suggestionQueue)

/** 운영자: 기다리는 건의 수 (배지, 신고 배지와 같이 5분마다) */
export function useOpenSuggestionCount() {
  const admin = useAuth((s) => isAdmin(s.user))
  const { data } = useQuery({ ...suggestionQueue, enabled: admin, refetchInterval: 5 * 60_000, refetchOnWindowFocus: true, select: (d) => d.length })
  return admin ? (data ?? 0) : 0
}

/** 운영자: 핀 만들기(보일 이름 두 가지, 글·채팅이 이어지는 이름) 또는 거절 */
export function useHandleSuggestion() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, names }: { id: string; names?: { en: string; ko: string; link: string } }) => {
      const { error } = await supabase.rpc("admin_handle_city_suggestion", {
        p_id: id,
        p_approve: !!names,
        ...(names && { p_name_en: names.en, p_name_ko: names.ko, p_link_name: names.link }),
      })
      if (error) throw error
      if (names) await useStore.getState().fetchCities() // 새 핀이 바로 보이게
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["admin-city-suggestions"] }), // 실패해도 (이미 처리됨 등) 목록을 새로
  })
}
