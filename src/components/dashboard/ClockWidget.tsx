import { useState, useEffect } from "react"
import { GlassCard, CardHeader, CardTitle, CardContent } from "@/components/dashboard/GlassCard"
import { Clock } from "lucide-react"

interface ClockWidgetProps {
  timezone: string
}

// 도시 행은 사용자도 넣을 수 있어, 잘못된 시간대면 Intl이 RangeError를 던져 앱 전체가 내려간다 → UTC로 보여 준다
function validTimeZone(timeZone: string) {
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone })
    return timeZone
  } catch {
    return "UTC"
  }
}

export default function ClockWidget({ timezone }: ClockWidgetProps) {
  const [time, setTime] = useState(new Date())

  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const timeZone = validTimeZone(timezone)

  return (
    <GlassCard className="w-48">
      <CardHeader className="p-3 pb-1">
        <CardTitle className="text-sm font-medium text-blue-200 flex items-center gap-2">
          <Clock className="w-4 h-4" /> <span>Local Time</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-1">
        <div className="text-2xl font-bold font-mono">
          <span>{time.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" })}</span>
        </div>
        <div className="text-xs text-white/60">
          {/* sv-SE 날짜 형식이 yyyy-MM-dd */}
          <span>{time.toLocaleDateString("sv-SE", { timeZone })} ({timeZone.split("/").pop()})</span>
        </div>
      </CardContent>
    </GlassCard>
  )
}
