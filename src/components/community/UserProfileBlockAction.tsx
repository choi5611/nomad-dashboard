import { useState } from "react"
import { toast } from "sonner"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { userErrorMessage } from "@/utils/errorMessage"
import type { useBlocks } from "@/hooks/useBlocks"
import { ReportButton } from "./ReportDialog"
import { useT } from "@/store/useLocale"

interface UserProfileBlockActionProps {
  userId: string
  username: string
  blocks: ReturnType<typeof useBlocks>
}

// 프로필 창 아래 신고, 차단·차단 해제 (확인 창을 거침)
export default function UserProfileBlockAction({ userId, username, blocks }: UserProfileBlockActionProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const isBlocked = blocks.blockedIds.has(userId)
  const t = useT()

  const handleConfirm = async () => {
    try {
      if (isBlocked) {
        await blocks.unblock(userId)
        toast.success(t.social.unblocked(username))
      } else {
        await blocks.block(userId)
        toast.success(t.social.blocked(username))
      }
    } catch (error) {
      toast.error((isBlocked ? t.social.unblockFailed : t.social.blockFailed)(userErrorMessage(error)))
    }
  }

  return (
    <div className="px-6 pb-6 flex items-center justify-center gap-3 text-xs shrink-0">
      {isBlocked && <span className="text-white/60">{t.social.blockedUser}</span>}
      <ReportButton
        targetType="user"
        targetId={userId}
        className="px-3 py-1.5 rounded-lg text-white/60 hover:text-red-300 hover:bg-red-500/10 transition-colors"
      >
        {t.social.reportAction}
      </ReportButton>
      <button
        type="button"
        onClick={() => setIsConfirmOpen(true)}
        className="px-3 py-1.5 rounded-lg text-white/60 hover:text-red-300 hover:bg-red-500/10 transition-colors"
      >
        {isBlocked ? t.common.unblock : t.social.blockAction}
      </button>
      <ConfirmModal
        isOpen={isConfirmOpen}
        title={isBlocked ? t.social.unblockConfirm(username) : t.social.blockConfirm(username)}
        message={isBlocked ? t.social.unblockMessage : t.social.blockMessage}
        confirmText={isBlocked ? t.social.unblockAction : t.social.blockAction}
        variant={isBlocked ? "info" : "danger"}
        onConfirm={handleConfirm}
        onClose={() => setIsConfirmOpen(false)}
      />
    </div>
  )
}
