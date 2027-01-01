import { useState, useEffect, useRef } from "react"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"
import { useAuth } from "@/store/useAuth"

const STORAGE_KEY = "nomad_location_detected"
// 첫 도시를 고를 때 쓰는 값은 두 글자 국가 코드뿐 (zh-Hans의 HANS, es-419의 419 같은 값을 막는다)
const isCountryCode = (code: unknown): code is string => typeof code === "string" && /^[A-Z]{2}$/.test(code)

/** 브라우저 언어의 지역으로 나라를 추측한다 (ko-KR → KR, zh-Hant-TW → TW). 모르면 "" — IP를 외부로 보내지 않는다 */
function localeCountry(): string {
  try {
    const code = new Intl.Locale(navigator.language).region // 지역이 없는 en·ko는 undefined
    return isCountryCode(code) ? code : ""
  } catch {
    return "" // 언어 태그가 깨졌으면(x-y-z, ko_KR) 나라를 모르는 것으로
  }
}

export function useInitialLocation(user: { id: string } | null, hold = false) {
  const appliedRef = useRef(false)
  const setSelectedCity = useStore((state) => state.setSelectedCity)
  const cities = useStore((state) => state.cities)
  const authLoading = useAuth((state) => state.loading)
  // 서버가 돌려준 나라(실패면 언어로 추측). null: 아직 모름, "": 알 수 없음. 새로고침하면 세션에 저장된 서버 값을 쓴다
  const [savedCountry, setSavedCountry] = useState<string | null>(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY)
    return isCountryCode(saved) ? saved : null // 예전 버전이 저장한 깨진 값이면 다시 정함
  })

  // 1. 로그인 사용자: 서버가 요청 IP로 접속 국가를 정해 프로필에 저장하고 돌려준다 (로그인·계정마다 한 번, 서버가 1시간에 한 번만 조회)
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    let stale = false
    // 기기 시간대도 넘김: 신고된 계정이면 서버가 시간대의 나라와 IP의 나라를 비교 (시간대는 저장하지 않음)
    supabase.rpc("refresh_my_country", { p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone }).then(({ data, error }) => {
      if (stale) return
      // 실패·모름이면 첫 도시만 언어로 추측 (국기·방문 인증은 서버 값 그대로)
      if (error || !isCountryCode(data)) {
        setSavedCountry((prev) => prev ?? localeCountry())
        return
      }
      sessionStorage.setItem(STORAGE_KEY, data)
      setSavedCountry(data)
      // 화면의 내 프로필(도시 채팅 국기·방문 인증)도 새 나라로. 이미 같으면·그사이 로그아웃·계정 전환이면 건너뜀
      if (useAuth.getState().profile?.country_code !== data) useAuth.getState().fetchProfile(userId, true)
    })
    return () => {
      stale = true
    }
  }, [userId])

  // 2. 로그인 안 한 사람은 (로그인 여부를 안 뒤) 브라우저 언어로만 추측
  const country = savedCountry ?? (!authLoading && !userId ? localeCountry() : null)

  // 3. 도시 목록이 온 뒤에 한 번만 그 나라 도시로 이동 (맞는 도시가 없으면 기본 도시 그대로)
  //    공유 링크로 글을 여는 중이거나 열었으면(hold) 그 도시를 덮어쓰지 않는다 (D-52)
  useEffect(() => {
    if (appliedRef.current || country === null || hold) return
    if (country) {
      if (cities.length === 0) return
      // 목록이 오기 전에 사용자가 이미 도시를 골랐으면 덮어쓰지 않음
      const matchingCity = useStore.getState().zoomToSelected ? undefined : cities.find((c) => c.countryCode === country)
      // 휴대폰은 피드가 전체 화면이라 첫 화면은 지구본이 보이게 피드를 열지 않는다 (D-20). 데스크톱은 옆에 붙어 그대로 연다
      const isPhone = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 767px)").matches
      if (matchingCity) setSelectedCity(matchingCity, false, !isPhone)
    }
    appliedRef.current = true
  }, [country, cities, setSelectedCity, hold])
}
