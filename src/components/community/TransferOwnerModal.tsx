import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { X, Crown, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { supabase } from "@/lib/supabase"
import ConfirmModal from "@/components/ui/ConfirmModal"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { avatarSrc } from "@/utils/media"
import { useCloseOnLogout, authChangedSince } from "@/hooks/useCloseOnLogout"
import { getT, useT } from "@/store/useLocale"

interface Member {
  id: string
  username: string
  avatar_url: string | null
}

interface TransferOwnerModalProps {
  isOpen: boolean
  onClose: () => void
  roomId: string
  memberIds: string[] // 나를 뺀 멤버
  onTransferred: () => void
}

// 실명 그룹 방장 넘기기: 멤버를 고르고 확인 (라운지는 신원이 보이면 안 돼서 이 창을 쓰지 않음)
export default function TransferOwnerModal({ isOpen, onClose, roomId, memberIds, onTransferred }: TransferOwnerModalProps) {
  const t = useT()
  const [target, setTarget] = useState<Member | null>(null)
  // 확인창이 열린 채 닫히면 고른 멤버도 지움 (다시 열 때 앞서 고른 확인창이 바로 뜨지 않게)
  const user = useCloseOnLogout(isOpen, () => {
    setTarget(null)
    onClose()
  })

  const { data: members = [], isLoading, isError } = useQuery({
    queryKey: ["roomMemberProfiles", roomId, memberIds],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('id, username, avatar_url').in('id', memberIds)
      if (error) throw error
      return data as Member[]
    },
    enabled: isOpen && memberIds.length > 0,
  })

  const handleTransfer = async (member: Member) => {
    const userId = user?.id
    const { error } = await supabase.rpc('transfer_room_owner', { p_room_id: roomId, p_new_owner: member.id })
    if (authChangedSince(userId)) return
    if (error) {
      toast.error(getT().chat.transferFailed(userErrorMessage(error)))
      return
    }
    toast.success(getT().chat.transferred(member.username))
    onTransferred()
    onClose()
  }

  if (!isOpen) return null

  return (
    <>
      <Dialog
        onClose={onClose}
        className="max-w-sm bg-slate-900 border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col max-h-[80vh]"
      >
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <Crown className="w-5 h-5" />
            </div>
            <DialogTitle className="text-lg font-bold text-white">{t.chat.transferOwner}</DialogTitle>
          </div>
          <button aria-label={t.common.close} onClick={onClose} className="p-2 hover:bg-white/5 rounded-xl text-white/60 hover:text-white transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 pr-2 no-scrollbar min-h-[120px]">
          {isLoading ? (
            <Loader2 className="w-5 h-5 mx-auto mt-10 animate-spin text-white/40" />
          ) : isError ? (
            <p className="py-10 text-center text-xs text-white/60">{t.chat.membersLoadFailed}</p>
          ) : members.length === 0 ? (
            <p className="py-10 text-center text-xs text-white/60">{t.chat.noMembersToTransfer}</p>
          ) : (
            members.map((member) => (
              <button
                key={member.id}
                onClick={() => setTarget(member)}
                className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white/5 hover:bg-white/10 transition-all"
              >
                <img
                  alt=""
                  src={avatarSrc(member.avatar_url, member.id)}
                  className="w-8 h-8 rounded-full bg-slate-800"
                />
                <span className="text-sm font-bold text-white">{member.username}</span>
              </button>
            ))
          )}
        </div>
      </Dialog>

      <ConfirmModal
        isOpen={!!target}
        title={t.chat.transferOwner}
        message={t.chat.transferConfirm(target?.username ?? '')}
        confirmText={t.chat.transfer}
        cancelText={t.common.cancel}
        variant="info"
        onConfirm={() => (target ? handleTransfer(target) : undefined)}
        onClose={() => setTarget(null)}
      />
    </>
  )
}
