import { Ban } from "lucide-react"
import { useMySuspension } from "@/hooks/useModeration"
import type { ReportReason } from "@/hooks/useReport"
import { useLocale, useT } from "@/store/useLocale"

export const CONTACT = "157350@naver.com" // public/terms.html 문의 메일과 같게 (운영 처리 알림의 이의 연락처도)

/** 이용 정지 중이면 사유·끝나는 때·그래도 되는 것·이의 연락처 (정지 중 쓰기는 서버가 막고 오류 문구가 여기로 안내) */
export default function SuspensionNotice() {
  const t = useT()
  const locale = useLocale((s) => s.locale)
  const { data } = useMySuspension()
  if (!data) return null
  const reason = t.social.reportReasons[data.reason as ReportReason] ?? data.reason
  return (
    <div role="status" className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 space-y-1.5 text-sm">
      <p className="flex items-center gap-2 font-bold text-red-300">
        <Ban className="w-4 h-4" aria-hidden="true" />
        {t.settings.suspendedTitle}
      </p>
      <p className="text-white/80">{t.settings.suspendedReason(reason)}</p>
      <p className="text-white/80">
        {data.ends_at
          ? t.settings.suspendedUntil(new Date(data.ends_at).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }))
          : t.settings.suspendedForever}
      </p>
      <p className="text-xs text-white/50">
        {t.settings.suspendedHint}{" "}
        <a href={`mailto:${CONTACT}`} className="underline hover:text-white">
          {CONTACT}
        </a>
      </p>
    </div>
  )
}
