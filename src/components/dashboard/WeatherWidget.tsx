import { GlassCard, CardHeader, CardTitle, CardContent } from "@/components/dashboard/GlassCard"
import { CloudSun, Loader2, AlertCircle } from "lucide-react"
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
    <GlassCard className="min-w-0 md:w-64 transition-all hover:bg-white/5">
      <CardHeader className="p-4 pb-2">
        <CardTitle className="text-sm font-medium text-blue-200 flex items-center gap-2">
          <CloudSun className="w-4 h-4" /> <span>{t.dashboard.weather}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 pt-2">
        {error ? (
          <div className="text-xs text-yellow-400 flex items-center gap-1">
            <AlertCircle className="w-3 h-3" /> <span>{t.dashboard.notAvailable}</span>
          </div>
        ) : !weather ? (
           <div className="flex items-center gap-2 text-white/50">
             <Loader2 className="w-4 h-4 animate-spin" /> <span>{t.common.loading}</span>
           </div>
        ) : (
          <div className="flex items-center gap-4">
            <span className="text-4xl drop-shadow-md">{getWeatherIcon(weather.weathercode)}</span>
            <div>
              <div className="text-2xl font-bold">
                <AnimatedNumber value={weather.temperature} suffix="°C" />
              </div>
              <div className="text-xs text-white/60"><span>{getWeatherLabel(weather.weathercode)}</span></div>
            </div>
          </div>
        )}
      </CardContent>
    </GlassCard>
  )
}
