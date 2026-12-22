import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { motion, AnimatePresence } from "framer-motion"
import { X, Crown, Loader2 } from "lucide-react"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { supabase } from "@/lib/supabase"
import ConfirmModal from "@/components/ui/ConfirmModal"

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
  const [target, setTarget] = useState<Member | null>(null)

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
    const { error } = await supabase.rpc('transfer_room_owner', { p_room_id: roomId, p_new_owner: member.id })
    if (error) {
      toast.error(`방장을 넘기지 못했어요: ${userErrorMessage(error)}`)
      return
    }
    toast.success(`'${member.username}'님에게 방장을 넘겼어요`)
    onTransferred()
    onClose()
  }

  if (!isOpen) return null

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-md"
        />

        <motion.div
          initial={{ scale: 0.95, opacity: 0, y: 20 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 20 }}
          className="relative w-full max-w-sm bg-slate-900 border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col max-h-[80vh]"
        >
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
                <Crown className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-white">방장 넘기기</h3>
            </div>
            <button aria-label="닫기" onClick={onClose} className="p-2 hover:bg-white/5 rounded-xl text-white/40 hover:text-white transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto space-y-2 pr-2 no-scrollbar min-h-[120px]">
            {isLoading ? (
              <Loader2 className="w-5 h-5 mx-auto mt-10 animate-spin text-white/40" />
            ) : isError ? (
              <p className="py-10 text-center text-xs text-white/40">멤버를 불러오지 못했어요.</p>
            ) : members.length === 0 ? (
              <p className="py-10 text-center text-xs text-white/40">넘겨받을 멤버가 없어요.</p>
            ) : (
              members.map((member) => (
                <button
                  key={member.id}
                  onClick={() => setTarget(member)}
                  className="w-full flex items-center gap-3 p-3 rounded-2xl bg-white/5 hover:bg-white/10 transition-all"
                >
                  <img
                    alt=""
                    src={member.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${member.username}`}
                    className="w-8 h-8 rounded-full bg-slate-800"
                  />
                  <span className="text-sm font-bold text-white">{member.username}</span>
                </button>
              ))
            )}
          </div>
        </motion.div>

        <ConfirmModal
          isOpen={!!target}
          title="방장 넘기기"
          message={`'${target?.username}'님에게 방장을 넘길까요? 넘기면 방 설정과 삭제는 새 방장만 할 수 있어요.`}
          confirmText="넘기기"
          cancelText="취소"
          variant="info"
          onConfirm={() => target && handleTransfer(target)}
          onClose={() => setTarget(null)}
        />
      </div>
    </AnimatePresence>
  )
}
