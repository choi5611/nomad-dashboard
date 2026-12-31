import { CloudOff, Loader2 } from "lucide-react"
import { useWeather, getWeatherIcon, getWeatherLabel, fetchWeather } from "@/hooks/useWeather"
import AnimatedNumber from "@/components/ui/AnimatedNumber"
import { useStore } from "@/store/useStore"
import { useT } from "@/store/useLocale"

// 번들이 실행되자마자 첫 도시 날씨를 요청한다 (React 렌더를 기다리지 않음).
// open-meteo 응답이 1초 넘게 걸려 이 아이콘이 첫 화면 LCP를 늦추고 있었다(측정)
const firstCity = useStore.getState().selectedCity
if (firstCity) fetchWeather(firstCity.lat, firstCity.lng).catch(() => {})

interface WeatherWidgetProps {
  lat: number
  lng: number
}

export default function WeatherWidget({ lat, lng }: WeatherWidgetProps) {
  const { weather, error } = useWeather(lat, lng)
  const t = useT()

  return (
    <span className="flex items-center gap-1">
      <span className="sr-only">{t.dashboard.weather}</span>
      {error ? (
        <><CloudOff className="w-3.5 h-3.5 text-white/50" aria-hidden="true" /> <span className="text-white/50">{t.dashboard.notAvailable}</span></>
      ) : !weather ? (
        <><Loader2 className="w-3.5 h-3.5 animate-spin text-white/50" aria-hidden="true" /> <span className="sr-only">{t.common.loading}</span></>
      ) : (
        <>
          <span aria-hidden="true">{getWeatherIcon(weather.weathercode)}</span>
          <AnimatedNumber value={weather.temperature} suffix="°C" />
          <span className="text-white/60">{getWeatherLabel(weather.weathercode)}</span>
        </>
      )}
    </span>
  )
}
