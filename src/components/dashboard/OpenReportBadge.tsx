import { useOpenReportCount } from "@/hooks/useModeration"
import { useT } from "@/store/useLocale"
import { cn } from "@/lib/utils"

/** 열린 신고 수 (0이면 안 보임). 운영자 화면에만 그림 — 안에서 신고 목록을 읽음 */
export default function OpenReportBadge({ className }: { className?: string }) {
  const t = useT()
  const n = useOpenReportCount()
  if (n === 0) return null
  return (
    <span className={cn("min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[11px] leading-none font-bold flex items-center justify-center rounded-full border-2 border-slate-900", className)}>
      <span aria-hidden="true">{n > 99 ? "99+" : n}</span>
      <span className="sr-only">{t.settings.reportOpenCount(n)}</span>
    </span>
  )
}
