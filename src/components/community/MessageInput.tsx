import { useState } from "react"
import CharCount from "@/components/ui/CharCount"
import { TEXT_LIMITS } from "@/constants/limits"
import { Send } from "lucide-react"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { useT } from "@/store/useLocale"
import { tidyMessage } from "@/utils/sanitize"
import ChatTextarea from "./ChatTextarea"
import type { ChatInfo } from "@/types/message"

interface MessageInputProps {
  chat: ChatInfo
  anonNickname: string
  // 저장됐는지 돌려줌
  onSend: (content: string) => Promise<boolean>
}

export default function MessageInput({ chat, anonNickname, onSend }: MessageInputProps) {
  const t = useT()
  const [inputValue, setInputValue] = useState("")
  const isThemeAmber = chat.type === 'open'
  const isOnline = useOnlineStatus()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const content = tidyMessage(inputValue)
    // 오프라인이면 보내지 않고 쓰던 글을 그대로 둔다 (보내면 실패하고 입력칸만 비워짐)
    if (!content || !isOnline) return
    setInputValue("")
    // 실패하면 쓰던 글을 되돌림 — 그사이 새로 쓰기 시작했으면 덮지 않음 (BUG-01)
    if (!(await onSend(content))) setInputValue((now) => now || content)
  }

  return (
    <div className="p-4 border-t border-white/10 bg-black/40 relative z-20">
      <form onSubmit={handleSubmit} className="relative">
        <ChatTextarea
          aria-label={t.chat.messageInput}
          value={inputValue}
          onChange={setInputValue}
          maxLength={TEXT_LIMITS.chat}
          placeholder={chat.type === 'open' && anonNickname ? t.chat.anonPlaceholder(anonNickname) : t.chat.placeholder}
          autoFocus
          className={`w-full bg-white/5 border border-white/10 rounded-xl pl-4 pr-12 py-3 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 transition-all font-mono text-xs ${
            isThemeAmber ? 'focus:border-amber-500/50 focus-visible:ring-amber-500/40' : 'focus:border-indigo-500/50 focus-visible:ring-indigo-500/40'
          }`}
        />
        <button
          aria-label={t.chat.sendMessage}
          type="submit"
          disabled={!inputValue.trim() || !isOnline}
          title={isOnline ? undefined : t.chat.offlineCantSend}
          className={`absolute right-2 bottom-1.5 p-2 disabled:opacity-20 transition-all ${
            isThemeAmber ? 'text-amber-500 hover:text-amber-400' : 'text-indigo-400 hover:text-indigo-300'
          }`}
        >
          <Send className="w-5 h-5" />
        </button>
      </form>
      <CharCount value={inputValue} max={TEXT_LIMITS.chat} className="block text-right mt-1" />
    </div>
  )
}
