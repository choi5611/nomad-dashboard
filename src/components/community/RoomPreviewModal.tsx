import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { X, Sparkles, Hash, ArrowRight, Info } from "lucide-react"
import type { ChatRoom } from "@/types/friend"
import { useT } from "@/store/useLocale"

interface RoomPreviewModalProps {
  isOpen: boolean
  onClose: () => void
  room: ChatRoom | null
  // 없으면 입장 버튼을 숨긴다 (이미 들어와 있는 방의 정보 창)
  onJoin?: (roomId: string, roomName: string) => void
}

export default function RoomPreviewModal({ isOpen, onClose, room, onJoin }: RoomPreviewModalProps) {
  const t = useT()
  if (!isOpen || !room) return null
  // 비공개 그룹의 정보 창에 라운지 문구가 뜨지 않게 (BUG-06). 숨긴 라운지(익명·목록에 없음)도 라운지
  const isLounge = room.is_open || room.is_anonymous
  const kindLabel = room.is_anonymous
    ? room.is_open ? t.chat.anonPublicLounge : t.chat.anonHiddenLounge
    : room.is_open ? t.chat.publicLounge : t.chat.privateGroup

  return (
    <Dialog
      onClose={onClose}
      className="max-w-sm bg-slate-900 border border-amber-500/20 rounded-[2.5rem] overflow-hidden shadow-2xl"
    >
      {/* Header / Cover */}
      <div className="h-32 bg-gradient-to-br from-amber-500/20 via-slate-900 to-slate-900 relative">
        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-10" />
        <button
          aria-label={t.common.close}
          onClick={onClose}
          className="absolute top-4 right-4 p-2 bg-black/20 hover:bg-black/40 rounded-full text-white/50 hover:text-white transition-all backdrop-blur-md"
        >
          <X className="w-4 h-4" />
        </button>
        
        <div className="absolute -bottom-6 left-6">
          <div className="w-16 h-16 rounded-2xl bg-slate-900 border-2 border-amber-500/50 flex items-center justify-center shadow-xl">
            <Sparkles className="w-8 h-8 text-amber-500" />
          </div>
        </div>
      </div>

      <div className="p-6 pt-10 space-y-6">
        {/* Title & Stats */}
        <div>
          <div className="flex items-center justify-between mb-1">
            <DialogTitle className="text-xl font-black text-white uppercase tracking-tighter">
              {room.name}
            </DialogTitle>
          </div>
          <p className="text-xs text-white/60 font-medium">
            {kindLabel}
          </p>
        </div>

        {/* Description */}
        <div className="bg-white/5 rounded-2xl p-4 border border-white/5">
          <div className="flex items-center gap-2 mb-2 text-amber-500/80">
            <Info className="w-3 h-3" />
            <span className="text-[11px] font-bold uppercase tracking-widest">{isLounge ? t.chat.aboutLounge : t.chat.aboutGroup}</span>
          </div>
          <p className="text-sm text-white/70 leading-relaxed font-medium">
            {room.description || t.chat.noDescription}
          </p>
        </div>

        {/* Tags */}
        {room.tags && room.tags.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {room.tags.map((tag, i) => (
              <span key={i} className="flex items-center gap-1 px-2.5 py-1 bg-white/5 text-[11px] text-white/60 font-bold rounded-full border border-white/10">
                <Hash className="w-2.5 h-2.5" /> {tag}
              </span>
            ))}
          </div>
        )}

        {/* Action */}
        {onJoin && (
          <button
            onClick={() => onJoin(room.id, room.name)}
            className="w-full py-4 bg-amber-500 hover:bg-amber-400 text-slate-900 font-black text-sm uppercase tracking-[0.2em] rounded-2xl shadow-[0_10px_30px_rgba(245,158,11,0.3)] transition-all flex items-center justify-center gap-2 group"
          >
            {t.chat.join}
            <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </button>
        )}
      </div>
    </Dialog>
  )
}
