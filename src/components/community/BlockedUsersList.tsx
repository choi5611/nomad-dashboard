import { useState } from "react"
import { Loader2 } from "lucide-react"
import { toast } from "sonner"
import ConfirmModal from "@/components/ui/ConfirmModal"
import ErrorState from "@/components/common/ErrorState"
import { useBlocks, type BlockedUser } from "@/hooks/useBlocks"
import { avatarSrc } from "@/utils/media"
import { formatDate } from "@/utils/formatDate"
import { userErrorMessage } from "@/utils/errorMessage"
import { useT } from "@/store/useLocale"

const SEARCH_FROM = 10 // 이만큼 넘으면 이름으로 찾기

// 설정 → 차단한 사용자: 이름·차단한 날짜·해제 (해제는 확인 창을 거침)
export default function BlockedUsersList() {
  const { blocks, isLoading, isError, refetch, unblock } = useBlocks()
  const [target, setTarget] = useState<BlockedUser | null>(null)
  const [term, setTerm] = useState("")
  const t = useT()
  const nameOf = (b: BlockedUser) => b.blocked?.username ?? t.social.unknownUser

  if (isLoading) return <Loader2 className="w-5 h-5 mx-auto animate-spin text-cyan-500" aria-label={t.common.loading} />
  if (isError) return <ErrorState message={t.social.blocksLoadFailed} onRetry={() => refetch()} />
  if (blocks.length === 0) return <p className="text-xs text-white/50 px-1">{t.social.noBlocks}</p>

  const q = term.trim().toLowerCase()
  const shown = q ? blocks.filter((b) => nameOf(b).toLowerCase().includes(q)) : blocks

  const handleUnblock = async () => {
    if (!target) return
    try {
      await unblock(target.blocked_id)
      toast.success(t.social.unblocked(nameOf(target)))
    } catch (error) {
      toast.error(t.social.unblockFailed(userErrorMessage(error)))
    }
  }

  return (
    <div className="space-y-2">
      {blocks.length > SEARCH_FROM && (
        <input
          type="search"
          aria-label={t.social.searchBlocked}
          placeholder={t.social.searchByName}
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-sm text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40"
        />
      )}
      <ul className="bg-white/5 border border-white/10 rounded-2xl divide-y divide-white/5">
        {shown.map((b) => (
          <li key={b.blocked_id} className="flex items-center gap-3 p-3">
            <img src={avatarSrc(b.blocked?.avatar_url, b.blocked_id)} alt="" className="w-8 h-8 rounded-full bg-slate-800 object-cover" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-white truncate">{nameOf(b)}</p>
              <p className="text-[11px] text-white/50">{t.social.blockedOn(formatDate(b.created_at))}</p>
            </div>
            <button
              type="button"
              onClick={() => setTarget(b)}
              aria-label={t.social.unblockUser(nameOf(b))}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-cyan-300 bg-cyan-500/10 hover:bg-cyan-500/20 transition-colors"
            >
              {t.social.unblockShort}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="p-3 text-xs text-white/50">{t.social.noNameMatch}</li>}
      </ul>
      <ConfirmModal
        isOpen={!!target}
        title={target ? t.social.unblockConfirm(nameOf(target)) : ""}
        message={t.social.unblockMessage}
        confirmText={t.social.unblockAction}
        variant="info"
        onConfirm={handleUnblock}
        onClose={() => setTarget(null)}
      />
    </div>
  )
}
