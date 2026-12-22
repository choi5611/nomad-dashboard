import { useState, useEffect, useRef } from "react"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"

const STORAGE_KEY = "nomad_location_detected"

/** 나라 코드를 추측한다. ipapi가 실패·차단되면 브라우저 언어의 지역(ko-KR → KR), 그것도 없으면 "" */
async function detectCountry(): Promise<string> {
  try {
    const res = await fetch("https://ipapi.co/json/")
    if (!res.ok) throw new Error("ip api failed")
    const data = await res.json()
    if (data && data.country_code) return data.country_code
  } catch {
    const locale = navigator.language || (navigator as any).userLanguage
    if (locale && locale.includes("-")) return locale.split("-")[1].toUpperCase()
  }
  return ""
}

export function useInitialLocation(user: { id: string } | null) {
  const appliedRef = useRef(false)
  const setSelectedCity = useStore((state) => state.setSelectedCity)
  const cities = useStore((state) => state.cities)
  // null: 감지 중, "": 감지 실패. 새로고침하면 세션에 저장된 나라를 쓴다
  const [country, setCountry] = useState<string | null>(() => sessionStorage.getItem(STORAGE_KEY))

  // 1. 나라 감지는 세션당 한 번 (도시 목록·로그인과 상관없이 요청 하나)
  useEffect(() => {
    if (country !== null) return
    detectCountry().then((detected) => {
      if (detected) sessionStorage.setItem(STORAGE_KEY, detected)
      setCountry(detected)
    })
  }, [country])

  // 2. 도시 목록이 온 뒤에 한 번만 그 나라 도시로 이동 (맞는 도시가 없으면 기본 도시 그대로)
  useEffect(() => {
    if (appliedRef.current || country === null) return
    if (country) {
      if (cities.length === 0) return
      const matchingCity = cities.find((c) => c.countryCode === country)
      if (matchingCity) setSelectedCity(matchingCity, false)
    }
    appliedRef.current = true
  }, [country, cities, setSelectedCity])

  // 3. 로그인 사용자는 감지한 나라를 프로필에 저장 (방문 인증이 이 값으로 잠금을 푼다)
  const userId = user?.id
  useEffect(() => {
    if (!userId || !country) return
    supabase
      .from("profiles")
      .update({ country_code: country })
      .eq("id", userId)
      .then(({ error }) => {
        if (error) console.error("Failed to update country_code:", error)
      })
  }, [userId, country])
}
