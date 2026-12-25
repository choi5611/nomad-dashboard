import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { getT } from "@/store/useLocale"

interface WeatherData {
  temperature: number
  weathercode: number
}

const CACHE_KEY = "nomad_weather"
// 다시 방문했을 때 이 시간 안의 값이면 먼저 보여 주고 뒤에서 새로 받는다
const CACHE_MAX_AGE_MS = 3 * 60 * 60 * 1000
// open-meteo 현재 날씨는 15분 단위 자료라 그보다 자주 받을 이유가 없다 (응답에 Cache-Control이 없어 브라우저도 캐시하지 않음)
export const WEATHER_STALE_MS = 15 * 60 * 1000
const inflight = new Map<string, Promise<WeatherData>>()

const coordKey = (lat: number, lng: number) => `${lat.toFixed(2)},${lng.toFixed(2)}`

export function readCachedWeather(lat: number, lng: number): WeatherData | null {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? "null")
    if (cached?.key === coordKey(lat, lng) && Date.now() - cached.savedAt < CACHE_MAX_AGE_MS) return cached.data
  } catch {
    // 깨진 캐시는 무시하고 새로 받는다
  }
  return null
}

/** 같은 좌표 요청이 진행 중이면 그 요청을 같이 기다린다 (번들 실행 직후 선요청과 위젯 요청을 하나로) */
export function fetchWeather(lat: number, lng: number): Promise<WeatherData> {
  const key = coordKey(lat, lng)
  let request = inflight.get(key)
  if (!request) {
    request = fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current_weather=true`)
      .then((res) => {
        if (!res.ok) throw new Error(`weather ${res.status}`)
        return res.json()
      })
      .then((data) => {
        const weather: WeatherData = data.current_weather
        try {
          localStorage.setItem(CACHE_KEY, JSON.stringify({ key, data: weather, savedAt: Date.now() }))
        } catch {
          // 저장 공간이 없거나 막혀 있어도 날씨 표시는 그대로 한다
        }
        return weather
      })
      .finally(() => inflight.delete(key))
    inflight.set(key, request)
  }
  return request
}

export function useWeather(lat: number, lng: number) {
  // 좌표별 캐시: 도시를 다시 고르면 15분 안에는 재요청하지 않고, 늦게 온 이전 도시 응답은 그 도시 캐시에만 들어간다
  const query = useQuery({
    queryKey: ["weather", coordKey(lat, lng)],
    queryFn: () => fetchWeather(lat, lng),
    staleTime: WEATHER_STALE_MS,
    gcTime: WEATHER_STALE_MS,
    retry: 1,
  })
  // 새로고침 직후엔 저장해 둔 값을 먼저 보여 주고, 요청이 실패해도 같은 좌표의 저장 값(3시간 안)이 있으면 그걸 보여 준다
  const cached = useMemo(() => readCachedWeather(lat, lng), [lat, lng])
  const weather = query.data ?? cached
  return { weather, error: !weather && query.isError }
}

// WMO Weather interpretation codes (Simplified)
export function getWeatherIcon(code: number) {
  if (code === 0) return "☀️" // Clear sky
  if (code === 1 || code === 2) return "⛅" // Mainly clear / Partly cloudy
  if (code === 3) return "☁️" // Overcast
  if (code >= 45 && code <= 48) return "🌫️" // Fog
  if (code >= 51 && code <= 67) return "🌧️" // Drizzle / Rain
  if (code >= 71 && code <= 77) return "❄️" // Snow
  if (code >= 80 && code <= 82) return "🌦️" // Rain showers
  if (code === 85 || code === 86) return "🌨️" // Snow showers
  if (code >= 95 && code <= 99) return "⛈️" // Thunderstorm
  return "❓"
}

export function getWeatherLabel(code: number) {
  const l = getT().dashboard.weatherLabels
  if (code === 0) return l.clear
  if (code === 1 || code === 2) return l.partlyCloudy
  if (code === 3) return l.overcast
  if (code >= 45 && code <= 48) return l.fog
  if (code >= 51 && code <= 67) return l.rain
  if (code >= 71 && code <= 77) return l.snow
  if (code >= 80 && code <= 82) return l.rainShowers
  if (code === 85 || code === 86) return l.snowShowers
  if (code >= 95 && code <= 99) return l.thunderstorm
  return l.unknown
}
