import { useOpenSuggestionCount } from "@/hooks/useCitySuggestions"
import { useOpenReportCount } from "@/hooks/useModeration"
import { useT } from "@/store/useLocale"
import { cn } from "@/lib/utils"

/** 운영자가 처리할 일 수: 신고·도시 건의, 정하지 않으면 둘의 합 (0이면 안 보임). 운영자 화면에만 그림 — 안에서 목록을 읽음 */
export default function OpenReportBadge({ of, className }: { of?: "reports" | "cities"; className?: string }) {
  const t = useT()
  const reports = useOpenReportCount()
  const cities = useOpenSuggestionCount()
  const n = (of === "cities" ? 0 : reports) + (of === "reports" ? 0 : cities)
  if (n === 0) return null
  return (
    <span className={cn("min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[11px] leading-none font-bold flex items-center justify-center rounded-full border-2 border-slate-900", className)}>
      <span aria-hidden="true">{n > 99 ? "99+" : n}</span>
      <span className="sr-only">{t.settings.adminOpenCount(n)}</span>
    </span>
  )
}
