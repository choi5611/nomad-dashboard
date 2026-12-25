import { useState } from "react"
import { toast } from "sonner"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { userErrorMessage } from "@/utils/errorMessage"
import { BLOCK_MESSAGE, UNBLOCK_MESSAGE } from "@/constants/blocks"
import type { useBlocks } from "@/hooks/useBlocks"
import { ReportButton } from "./ReportDialog"

interface UserProfileBlockActionProps {
  userId: string
  username: string
  blocks: ReturnType<typeof useBlocks>
}

// 프로필 창 아래 신고, 차단·차단 해제 (확인 창을 거침)
export default function UserProfileBlockAction({ userId, username, blocks }: UserProfileBlockActionProps) {
  const [isConfirmOpen, setIsConfirmOpen] = useState(false)
  const isBlocked = blocks.blockedIds.has(userId)

  const handleConfirm = async () => {
    try {
      if (isBlocked) {
        await blocks.unblock(userId)
        toast.success(`${username}님 차단을 해제했어요`)
      } else {
        await blocks.block(userId)
        toast.success(`${username}님을 차단했어요`)
      }
    } catch (error) {
      toast.error(`${isBlocked ? "차단을 해제하지" : "차단하지"} 못했어요: ${userErrorMessage(error)}`)
    }
  }

  return (
    <div className="px-6 pb-6 flex items-center justify-center gap-3 text-xs shrink-0">
      {isBlocked && <span className="text-white/60">차단한 사용자</span>}
      <ReportButton
        targetType="user"
        targetId={userId}
        className="px-3 py-1.5 rounded-lg text-white/60 hover:text-red-300 hover:bg-red-500/10 transition-colors"
      >
        신고하기
      </ReportButton>
      <button
        type="button"
        onClick={() => setIsConfirmOpen(true)}
        className="px-3 py-1.5 rounded-lg text-white/60 hover:text-red-300 hover:bg-red-500/10 transition-colors"
      >
        {isBlocked ? "차단 해제" : "차단하기"}
      </button>
      <ConfirmModal
        isOpen={isConfirmOpen}
        title={isBlocked ? `${username}님 차단을 해제할까요?` : `${username}님을 차단할까요?`}
        message={isBlocked ? UNBLOCK_MESSAGE : BLOCK_MESSAGE}
        confirmText={isBlocked ? "해제하기" : "차단하기"}
        variant={isBlocked ? "info" : "danger"}
        onConfirm={handleConfirm}
        onClose={() => setIsConfirmOpen(false)}
      />
    </div>
  )
}
