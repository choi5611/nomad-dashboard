import { useState } from "react"
import { toast } from "sonner"
import { Loader2, ShieldAlert, X } from "lucide-react"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { useModerationActions, useReportQueue, type OpenReport, type ReportAction } from "@/hooks/useModeration"
import type { ReportReason, ReportTargetType } from "@/hooks/useReport"
import { useLocale, useT } from "@/store/useLocale"
import { userErrorMessage } from "@/utils/errorMessage"
import { avatarSrc, postMediaKind } from "@/utils/media"

type Snapshot = Record<string, unknown> | null
type Pending = { report: OpenReport; action: ReportAction; days?: number; label: string }

// 신고 시점 사본에서 보여 줄 글자. 종류마다 모양이 다름 (20261225110000_reports.sql fill_report, 도시는 20261227130000)
function snapshotText(type: string, s: Snapshot): string {
  const str = (v: unknown) => (typeof v === "string" ? v : "")
  if (!s) return ""
  if (type === "direct_message") return str((s.message as Snapshot)?.content)
  if (type === "user") return [str(s.username), str(s.bio)].filter(Boolean).join(" — ")
  if (type === "city") return str(s.display_name) || str(s.name)
  return str(s.content)
}

const SUSPEND_DAYS = [7, 30, null] as const // null = 영구

/** 운영자만: 열린 신고를 대상별로 보고 기각·지우기·정지, 정지 중인 사용자 풀기. 권한은 서버 함수가 다시 확인 */
export default function ReportQueueModal({ onClose }: { onClose: () => void }) {
  const t = useT()
  const locale = useLocale((s) => s.locale)
  const { data, isLoading, isError, refetch, isFetching } = useReportQueue(true)
  const { handle, lift } = useModerationActions()
  const [pending, setPending] = useState<Pending | null>(null)
  // 사용자 신고 지우기·정지: 사진·소개 / 닉네임 중 고른 것만, 정지는 안 골라도 됨 (사진만 문제인 사람의 닉네임, 닉네임만 문제인 사람의 사진을 같이 지우지 않게, 20261230140000)
  const [parts, setParts] = useState({ profile: false, name: false })
  const pickParts = pending?.report.target_type === "user"
  const suspending = pending?.action === "suspend"
  const cleanup = parts.profile && parts.name ? "remove_all" : parts.name ? "remove_name" : parts.profile ? "remove" : null
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })
  const reasonLabel = (r: string) => t.social.reportReasons[r as ReportReason] ?? r

  const run = async (p: Omit<Pending, "label">) => {
    try {
      await handle.mutateAsync(p)
      toast.success(t.settings.reportHandled)
    } catch (error) {
      toast.error(t.settings.reportActionFailed(userErrorMessage(error)))
    }
  }

  const liftOne = async (userId: string) => {
    try {
      await lift.mutateAsync(userId)
      toast.success(t.settings.suspensionLifted)
    } catch (error) {
      toast.error(t.settings.reportActionFailed(userErrorMessage(error)))
    }
  }

  const button = "px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors disabled:opacity-50"

  return (
    <Dialog
      onClose={onClose}
      overlayClassName="backdrop-blur-sm"
      className="max-w-lg bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
    >
      <div className="p-5 flex items-center justify-between border-b border-white/5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-5 h-5 text-red-400" aria-hidden="true" />
          <DialogTitle className="text-lg font-bold text-white">{t.settings.reportQueue}</DialogTitle>
        </div>
        <button aria-label={t.common.close} onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
          <X className="w-5 h-5 text-gray-400" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {isLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="w-6 h-6 animate-spin text-cyan-500" aria-hidden="true" />
          </div>
        ) : isError || !data ? (
          <div className="flex flex-col items-center gap-3 py-12 text-center">
            <p className="text-sm text-white/60">{t.settings.reportQueueLoadFailed}</p>
            <button onClick={() => refetch()} disabled={isFetching} className={`${button} bg-white/10 hover:bg-white/20 text-white`}>
              {t.common.retry}
            </button>
          </div>
        ) : (
          <>
            {data.reports.length === 0 ? (
              <p className="py-8 text-center text-sm text-white/50">{t.settings.reportQueueEmpty}</p>
            ) : (
              <ul className="space-y-3">
                {data.reports.map((r) => {
                  const snapshot = r.snapshot as Snapshot
                  const text = snapshotText(r.target_type, snapshot)
                  const media = r.target_type === "post" && Array.isArray(snapshot?.image_urls) ? (snapshot.image_urls as unknown[]) : []
                  const avatar = r.target_type === "user" && typeof snapshot?.avatar_url === "string" ? snapshot.avatar_url : null
                  const busy = handle.isPending && handle.variables?.report.target_id === r.target_id
                  return (
                    <li key={`${r.target_type}:${r.target_id}`} className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2">
                      <div className="flex items-center gap-2 text-xs text-white/60">
                        <span className="font-bold text-white shrink-0">{t.social.reportTitles[r.target_type as ReportTargetType] ?? r.target_type}</span>
                        <span className="shrink-0">{t.settings.reportCount(r.report_count)}</span>
                        <span className="ml-auto min-w-0 truncate">{r.target_username ?? t.chat.deletedUser}</span>
                        {r.target_suspended && <span className="shrink-0 text-red-300">{t.settings.targetSuspended}</span>}
                      </div>
                      <p className="text-xs text-amber-300/90">{r.reasons.map(reasonLabel).join(", ")}</p>
                      {avatar && <img src={avatarSrc(avatar, r.target_user_id)} alt="" className="w-16 h-16 rounded-full object-cover" />}
                      {text && <p className="text-sm text-white/90 whitespace-pre-wrap break-words line-clamp-6">{text}</p>}
                      {media.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {media.map((url, i) => {
                            const kind = postMediaKind(url) // 이 프로젝트 Storage 주소만 띄움
                            if (kind === "image") return <img key={i} src={url as string} alt="" className="w-20 h-20 rounded-lg object-cover" />
                            if (kind === "video") return <video key={i} src={url as string} controls preload="metadata" className="h-28 rounded-lg" />
                            return null
                          })}
                        </div>
                      )}
                      {r.details.length > 0 && (
                        <ul className="text-xs text-white/50 space-y-1">
                          {r.details.map((d, i) => <li key={i} className="break-words">“{d}”</li>)}
                        </ul>
                      )}
                      <p className="text-[11px] text-white/50">{when(r.last_at)}</p>
                      <div className="flex flex-wrap gap-1.5">
                        <button disabled={busy} onClick={() => run({ report: r, action: "dismiss" })} className={`${button} bg-white/10 hover:bg-white/20 text-white`}>
                          {t.settings.reportDismiss}
                        </button>
                        <button disabled={busy} onClick={() => { setParts({ profile: false, name: false }); setPending({ report: r, action: "remove", label: t.settings.reportRemove }) }} className={`${button} bg-orange-500/20 hover:bg-orange-500/30 text-orange-200`}>
                          {t.settings.reportRemove}
                        </button>
                        {r.target_user_id &&
                          SUSPEND_DAYS.map((days) => (
                            <button
                              key={days ?? "forever"}
                              disabled={busy}
                              onClick={() => { setParts({ profile: false, name: false }); setPending({ report: r, action: "suspend", days: days ?? undefined, label: t.settings.reportSuspend(days) }) }}
                              className={`${button} bg-red-500/20 hover:bg-red-500/30 text-red-200`}
                            >
                              {t.settings.reportSuspend(days)}
                            </button>
                          ))}
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            {data.suspensions.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest">{t.settings.suspensionsTitle}</h3>
                <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
                  {data.suspensions.map((s) => (
                    <li key={s.user_id} className="flex items-center gap-2 p-3 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-bold text-white">{s.username ?? t.chat.deletedUser}</p>
                        <p className="text-xs text-white/50">
                          {reasonLabel(s.reason)} · {s.ends_at ? when(s.ends_at) : t.settings.suspensionForever}
                        </p>
                      </div>
                      <button
                        disabled={lift.isPending}
                        onClick={() => liftOne(s.user_id)}
                        className={`${button} ml-auto shrink-0 bg-white/10 hover:bg-white/20 text-white`}
                      >
                        {t.settings.liftSuspension}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>

      <ConfirmModal
        isOpen={!!pending}
        title={t.settings.reportConfirmTitle(pending?.label ?? "")}
        message={[
          t.settings.reportConfirmMessage,
          // 정지는 글·댓글 등은 지우지만 프로필은 고른 것만 지움 (사용자 신고는 행동 때문인 경우가 많아서, 20261230100000)
          pickParts ? (suspending ? t.settings.reportSuspendProfileNote : t.settings.reportRemoveProfileNote) : suspending && t.settings.reportRemoveNote,
        ].filter(Boolean).join(" ")}
        confirmText={pending?.label}
        confirmDisabled={pickParts && !suspending && !cleanup}
        onConfirm={() =>
          pending
            ? run(pickParts && cleanup ? { ...pending, action: suspending ? `suspend_${cleanup}` : cleanup } : pending)
            : undefined
        }
        onClose={() => setPending(null)}
      >
        {pickParts && (
          <div className="mb-6 space-y-2">
            {([["profile", t.settings.reportRemovePhotoBio], ["name", t.settings.reportResetNickname]] as const).map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm text-white/80">
                <input
                  type="checkbox"
                  checked={parts[key]}
                  onChange={(e) => setParts((p) => ({ ...p, [key]: e.target.checked }))}
                  className="w-4 h-4 accent-red-500"
                />
                {label}
              </label>
            ))}
          </div>
        )}
      </ConfirmModal>
    </Dialog>
  )
}
