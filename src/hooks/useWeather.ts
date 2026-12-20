import { useState, useEffect, useMemo } from "react"

interface WeatherData {
  temperature: number
  weathercode: number
}

const CACHE_KEY = "nomad_weather"
// 다시 방문했을 때 이 시간 안의 값이면 먼저 보여 주고 뒤에서 새로 받는다
const CACHE_MAX_AGE_MS = 3 * 60 * 60 * 1000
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
  const key = coordKey(lat, lng)
  // 응답에 좌표 키를 붙여 두면 도시가 바뀐 뒤 늦게 온 이전 도시 응답은 저절로 무시된다
  const [result, setResult] = useState<{ key: string; data: WeatherData } | null>(null)
  const cached = useMemo(() => readCachedWeather(lat, lng), [lat, lng])

  useEffect(() => {
    fetchWeather(lat, lng)
      .then((data) => setResult({ key, data }))
      .catch((error) => console.error("Failed to fetch weather", error))
  }, [lat, lng, key])

  const weather = result?.key === key ? result.data : cached
  return { weather, loading: !weather }
}

// WMO Weather interpretation codes (Simplified)
export function getWeatherIcon(code: number) {
  if (code === 0) return "☀️" // Clear sky
  if (code >= 1 && code <= 3) return "⛅" // Partly cloudy
  if (code >= 45 && code <= 48) return "🌫️" // Fog
  if (code >= 51 && code <= 67) return "🌧️" // Drizzle / Rain
  if (code >= 71 && code <= 77) return "❄️" // Snow
  if (code >= 95 && code <= 99) return "⛈️" // Thunderstorm
  return "❓"
}

export function getWeatherLabel(code: number) {
  if (code === 0) return "Clear Sky"
  if (code >= 1 && code <= 3) return "Partly Cloudy"
  if (code >= 45 && code <= 48) return "Foggy"
  if (code >= 51 && code <= 67) return "Rainy"
  if (code >= 71 && code <= 77) return "Snowy"
  if (code >= 95 && code <= 99) return "Thunderstorm"
  return "Unknown"
}
