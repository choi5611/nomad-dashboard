import { useId, useState, type FormEvent, type ReactNode } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useReport, REPORT_REASONS, REPORT_DETAIL_MAX, type ReportReason, type ReportTargetType } from "@/hooks/useReport"
import { useCloseOnLogout } from "@/hooks/useCloseOnLogout"
import { useAuth } from "@/store/useAuth"
import { reportErrorMessage } from "@/utils/errorMessage"

const TITLES: Record<ReportTargetType, string> = {
  post: "게시글 신고",
  comment: "댓글 신고",
  city_message: "메시지 신고",
  direct_message: "메시지 신고",
  user: "사용자 신고",
}

interface ReportDialogProps {
  targetType: ReportTargetType
  targetId: string
  onClose: () => void
}

// 신고 창 (D-46): 사유(필수)와 자세한 내용(선택, 500자). 열고 닫기는 부모가 그리기 여부로 정한다
export default function ReportDialog({ targetType, targetId, onClose }: ReportDialogProps) {
  const { report } = useReport()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [detail, setDetail] = useState("")
  const [pending, setPending] = useState(false)
  const noticeId = useId()
  const radioName = useId()
  const detailId = useId()
  const counterId = useId()
  useCloseOnLogout(true, onClose)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!reason || pending) return
    setPending(true)
    try {
      await report(targetType, targetId, reason, detail)
      toast.success("신고가 접수됐어요. 운영자가 확인할게요")
      onClose()
    } catch (error) {
      toast.error(reportErrorMessage(error))
      // 이미 신고한 대상이면 더 보낼 게 없어 닫고, 그 밖에는 창을 그대로 두어 다시 보낼 수 있게
      if ((error as { code?: unknown } | null)?.code === '23505') onClose()
      else setPending(false)
    }
  }

  return (
    // 보내는 중에는 Esc·배경으로도 닫지 않음 (ConfirmModal과 같음)
    <Dialog
      onClose={() => { if (!pending) onClose() }}
      aria-describedby={noticeId}
      overlayClassName="bg-black/60 backdrop-blur-sm"
      className="max-w-sm max-h-[90vh] overflow-y-auto bg-slate-900 border border-white/10 rounded-2xl p-6 shadow-2xl"
    >
      <form onSubmit={handleSubmit}>
        <DialogTitle className="text-lg font-bold text-white">{TITLES[targetType]}</DialogTitle>
        <p id={noticeId} className="mt-1 text-sm text-white/60">상대에게는 알리지 않아요</p>

        <fieldset className="mt-4" disabled={pending}>
          <legend className="mb-2 text-sm font-medium text-white/80">신고 사유</legend>
          {REPORT_REASONS.map((r) => (
            <label key={r.value} className="flex items-center gap-3 px-3 py-2 rounded-xl text-sm text-white/90 hover:bg-white/5 cursor-pointer">
              <input
                type="radio"
                name={radioName}
                value={r.value}
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
                className="w-4 h-4 accent-cyan-500"
              />
              {r.label}
            </label>
          ))}
        </fieldset>

        <label htmlFor={detailId} className="mt-4 block text-sm font-medium text-white/80">자세한 내용 (선택)</label>
        <textarea
          id={detailId}
          value={detail}
          onChange={(e) => setDetail(e.target.value.slice(0, REPORT_DETAIL_MAX))}
          maxLength={REPORT_DETAIL_MAX}
          rows={3}
          disabled={pending}
          aria-describedby={counterId}
          className="mt-2 w-full bg-white/5 border border-white/10 rounded-xl p-3 text-sm text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 resize-none"
        />
        <p id={counterId} className="mt-1 text-right text-[11px] text-white/50">
          {detail.length}/{REPORT_DETAIL_MAX}
        </p>

        <div className="mt-4 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-50 text-white font-medium transition-colors"
          >
            취소
          </button>
          <button
            type="submit"
            disabled={!reason || pending}
            className="flex-1 px-4 py-2.5 rounded-xl bg-red-500 hover:bg-red-600 disabled:opacity-50 disabled:hover:bg-red-500 text-white font-medium transition-colors flex items-center justify-center gap-2"
          >
            {pending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            신고하기
          </button>
        </div>
      </form>
    </Dialog>
  )
}

interface ReportButtonProps {
  targetType: ReportTargetType
  targetId: string
  className?: string
  /** 아이콘만 있는 버튼의 이름 (마우스를 올리면 툴팁으로도) */
  "aria-label"?: string
  children: ReactNode
}

// 신고 버튼 + 창. 로그인했을 때만 버튼이 보인다 (내 것인지는 부르는 쪽이 가림).
// 창은 버튼과 따로 그려, 열린 채 로그아웃되면 버튼만 사라지고 창은 useCloseOnLogout이 닫는다
export function ReportButton({ targetType, targetId, className, "aria-label": ariaLabel, children }: ReportButtonProps) {
  const signedIn = useAuth((s) => !!s.user)
  const [open, setOpen] = useState(false)
  return (
    <>
      {signedIn && (
        <button type="button" aria-label={ariaLabel} title={ariaLabel} onClick={() => setOpen(true)} className={className}>
          {children}
        </button>
      )}
      {open && <ReportDialog targetType={targetType} targetId={targetId} onClose={() => setOpen(false)} />}
    </>
  )
}
