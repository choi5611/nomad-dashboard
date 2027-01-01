import { useState, useEffect, useId } from "react"
import CharCount from "@/components/ui/CharCount"
import { TEXT_LIMITS } from "@/constants/limits"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { X, Sparkles, Hash, Lock, Globe, Loader2, Save } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import { userErrorMessage } from "@/utils/errorMessage"
import { useCloseOnLogout, authChangedSince } from "@/hooks/useCloseOnLogout"
import type { ChatRoom } from "@/types/friend"
import { getT, useT } from "@/store/useLocale"

interface CreateChatModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (roomId: string, roomName: string, isOpen?: boolean) => void
  initialData?: ChatRoom | null // 추가: 수정 모드용
}

export default function CreateChatModal({ isOpen, onClose, onSuccess, initialData }: CreateChatModalProps) {
  const t = useT()
  const user = useCloseOnLogout(isOpen, onClose)
  const fieldId = useId()
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [isOpenChat, setIsOpenChat] = useState(true)
  const [tags, setTags] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const isEditMode = !!initialData

  useEffect(() => {
    if (isOpen) {
      if (initialData) {
        setName(initialData.name)
        setDescription(initialData.description || "")
        setIsOpenChat(initialData.is_open ?? true)
        setTags(initialData.tags?.join(", ") || "")
      } else {
        setName("")
        setDescription("")
        setIsOpenChat(true)
        setTags("")
      }
    }
  }, [initialData, isOpen])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    if (!name.trim()) {
      toast.error(t.chat.nameRequired)
      return
    }

    setIsSubmitting(true)
    try {
      const tagArray = tags
        .split(/[,\s]+/)
        .filter(tag => tag.length > 0)
        .map(tag => tag.replace(/^#/, ""))

      const roomData = {
        name: name.trim(),
        description: description.trim() || null,
        tags: tagArray,
      }

      if (isEditMode) {
      

        const { data: updateResult, error: updateError } = await supabase
          .from('chat_rooms')
          .update(initialData.is_anonymous ? { ...roomData, is_open: isOpenChat } : roomData)
          .eq('id', initialData.id)
          .select('id')

        if (authChangedSince(user.id)) return
        if (updateError) {
          console.error('chat_rooms update failed:', updateError)
          throw updateError
        }

        if (!updateResult || updateResult.length === 0) {
          console.error('No rows updated in chat_rooms - possible RLS issue')
          toast.error(getT().chat.ownerOnlyEdit)
          return
        }

        toast.success(getT().chat.roomUpdated)
        onSuccess(initialData.id, name.trim(), isOpenChat)
      } else {
        // 방과 내 멤버 행을 서버가 한 트랜잭션으로 만든다 (중간에 끊겨도 멤버 0명 방이 남지 않음, 방장 = 나)
        const { data: roomId, error } = await supabase.rpc('create_chat_room', {
          p_name: roomData.name,
          p_description: roomData.description as string, // 생성 타입은 함수 인자의 null을 못 나타냄 — 설명이 없으면 null 그대로 보냄
          p_tags: roomData.tags,
          p_is_lounge: isOpenChat,
        })

        if (authChangedSince(user.id)) return
        if (error) throw error
        toast.success(getT().chat.roomCreated)
        onSuccess(roomId as string, roomData.name, isOpenChat)
      }
      handleClose()
    } catch (err) {
      if (authChangedSince(user.id)) return
      console.error('Room action error:', err)
      toast.error((isEditMode ? getT().chat.updateFailed : getT().chat.createFailed)(userErrorMessage(err)))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleClose = () => {
    if (!isEditMode) {
      setName("")
      setDescription("")
      setIsOpenChat(true)
      setTags("")
    }
    onClose()
  }

  if (!isOpen) return null

  return (
    <Dialog
      onClose={handleClose}
      className="max-w-md bg-slate-900 border border-amber-500/20 rounded-3xl p-6 shadow-[0_0_50px_rgba(245,158,11,0.1)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <DialogTitle className="text-lg font-bold text-white uppercase tracking-tight">
              {isEditMode ? t.chat.editRoomTitle : t.chat.createRoomTitle}
            </DialogTitle>
            <p className="text-[11px] text-amber-500/80 font-mono tracking-widest uppercase">
              {isEditMode ? t.chat.editRoomSubtitle : t.chat.createRoomSubtitle}
            </p>
          </div>
        </div>
        <button
          aria-label={t.common.close}
          onClick={handleClose}
          className="p-2 hover:bg-white/5 rounded-xl text-white/60 hover:text-white transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* Room Name */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor={`${fieldId}-name`} className="text-[11px] font-bold text-white/60 uppercase tracking-widest ml-1">{t.chat.roomName}</label>
            <CharCount value={name} max={TEXT_LIMITS.roomName} />
          </div>
          <div className="relative group">
            <div className="absolute inset-0 bg-amber-500/5 rounded-xl blur-sm group-focus-within:bg-amber-500/10 transition-all" />
            <input
              id={`${fieldId}-name`}
              type="text"
              maxLength={TEXT_LIMITS.roomName}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder={t.chat.roomNamePlaceholder}
              className="relative w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus:border-amber-500/50 transition-all text-sm"
              autoFocus={!isEditMode}
            />
          </div>
        </div>

        {/* Description */}
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <label htmlFor={`${fieldId}-description`} className="text-[11px] font-bold text-white/60 uppercase tracking-widest ml-1">{t.chat.description}</label>
            <CharCount value={description} max={TEXT_LIMITS.roomDescription} />
          </div>
          <textarea
            id={`${fieldId}-description`}
            maxLength={TEXT_LIMITS.roomDescription}
            value={description}
            onChange={e => setDescription(e.target.value)}
            placeholder={t.chat.descriptionPlaceholder}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus:border-amber-500/50 transition-all text-sm h-24 resize-none"
          />
        </div>

        {/* Tags */}
        <div className="space-y-1.5">
          <label htmlFor={`${fieldId}-tags`} className="text-[11px] font-bold text-white/60 uppercase tracking-widest ml-1 flex items-center gap-1">
            <Hash className="w-3 h-3" /> <span>{t.chat.tags}</span>
          </label>
          <input
            id={`${fieldId}-tags`}
            type="text"
            value={tags}
            onChange={e => setTags(e.target.value)}
            maxLength={TEXT_LIMITS.roomTags}
            placeholder={t.chat.tagsPlaceholder}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 focus:border-amber-500/50 transition-all text-sm"
          />
        </div>

        {/* Visibility Toggle — 익명 여부는 만들 때 고정, 수정에서는 라운지의 목록 노출만 */}
        {(!isEditMode || initialData.is_anonymous) && (
        <div className="flex items-center justify-between p-4 bg-white/5 border border-white/10 rounded-2xl">
          <div className="flex items-center gap-3">
            <div className={`p-2 rounded-lg ${isOpenChat ? "bg-cyan-500/10 text-cyan-400" : "bg-purple-500/10 text-purple-400"}`}>
              {isOpenChat ? <Globe className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </div>
            <div>
              <p className="text-xs font-bold text-white">{isEditMode ? (isOpenChat ? t.chat.listedLounge : t.chat.hiddenLounge) : (isOpenChat ? t.chat.publicLounge : t.chat.privateGroup)}</p>
              <p className="text-[11px] text-white/60 uppercase">{isEditMode ? (isOpenChat ? t.chat.listedHint : t.chat.hiddenHint) : (isOpenChat ? t.chat.publicLoungeHint : t.chat.privateGroupHint)}</p>
            </div>
          </div>
          <button
            role="switch"
            aria-checked={isOpenChat}
            aria-label={isEditMode ? t.chat.showInList : t.chat.publicLounge}
            type="button"
            onClick={() => setIsOpenChat(!isOpenChat)}
            className={`w-12 h-6 rounded-full transition-all relative ${isOpenChat ? "bg-amber-500" : "bg-slate-700"}`}
          >
            <div className={`absolute top-1 w-4 h-4 bg-white rounded-full transition-all ${isOpenChat ? "left-7" : "left-1"}`} />
          </button>
        </div>
        )}

        {/* Actions */}
        <div className="flex gap-3 pt-2">
          <button
            type="button"
            onClick={handleClose}
            className="flex-1 px-4 py-3 rounded-xl bg-white/5 hover:bg-white/10 text-white font-bold text-xs uppercase tracking-widest transition-all"
          >
            {t.common.cancel}
          </button>
          <button
            disabled={!name.trim() || isSubmitting}
            className="flex-1 px-4 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-900 font-bold text-xs uppercase tracking-widest shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : isEditMode ? (
              <><Save className="w-4 h-4" /> <span>{t.common.save}</span></>
            ) : (
              <span>{t.chat.create}</span>
            )}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
