import { useState, useEffect } from "react"
import { Clock } from "lucide-react"
import { useT } from "@/store/useLocale"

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
  const t = useT()
  const [time, setTime] = useState(new Date())

  // 시:분만 보여 주므로 매초가 아니라 다음 분 경계에만 다시 그린다 (모든 시간대 오프셋이 분 단위라 UTC 분 경계와 같음)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => {
      timer = setTimeout(() => {
        setTime(new Date())
        schedule()
      }, 60_000 - (Date.now() % 60_000))
    }
    schedule()
    return () => clearTimeout(timer)
  }, [])

  const timeZone = validTimeZone(timezone)

  // sv-SE 날짜 형식이 yyyy-MM-dd
  const date = `${time.toLocaleDateString("sv-SE", { timeZone })} (${timeZone.split("/").pop()?.replace(/_/g, " ")})`

  return (
    <span className="flex items-center gap-1" title={date}>
      <span className="sr-only">{t.dashboard.localTime}</span>
      <Clock className="w-3.5 h-3.5 text-white/60" aria-hidden="true" />
      <span className="tabular-nums">{time.toLocaleTimeString("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" })}</span>
      <span className="sr-only">{date}</span>
    </span>
  )
}
