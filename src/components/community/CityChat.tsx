import { Fragment, useState } from "react"
import CharCount from "@/components/ui/CharCount"
import { TEXT_LIMITS } from "@/constants/limits"
import { Send, Loader2, ArrowDown, LogIn } from "lucide-react"
import { useScrollBehavior } from "@/hooks/useScrollBehavior"
import { useStore } from "@/store/useStore"
import { useOnlineStatus } from "@/hooks/useOnlineStatus"
import { useT } from "@/store/useLocale"
import { dayBreakLabel } from "@/utils/chatDate"
import CityMessageItem from "./CityMessageItem"
import BlockedFold from "./BlockedFold"
import DayDivider from "./DayDivider"
import ErrorState from "../common/ErrorState"
import ChatTextarea from "./ChatTextarea"
import { tidyMessage } from "@/utils/sanitize"
import type { CityMessage } from "@/types/city-chat"

interface CityChatProps {
  cityName: string
  messages: CityMessage[]
  onlineCount: number | null // 아직 모르면 null (도시 이름만)
  // 붐비는 도시만 채널이 둘 이상 → 그때만 고르기를 보인다 (정원이 찬 채널은 못 고름)
  channel: number
  channels: { n: number; count: number; full: boolean }[]
  onSwitchChannel: (n: number) => void
  isReconnecting: boolean
  userId: string | undefined
  // 저장됐는지 돌려줌
  onSendMessage: (content: string) => Promise<boolean>
  onProfileClick: (userId: string) => void
  disabled: boolean
  loading: boolean
  loadError: boolean // 기록을 못 받음 (빈 대화와 구분)
  onReload: () => void
  hasNextPage: boolean
  isFetchingNextPage: boolean
  loadOlderFailed: boolean
  onFetchNextPage: () => void
  onDeleteMessage: (id: string) => void
  blockedIds?: ReadonlySet<string> // 내가 차단한 사람의 메시지는 접는다
}

export default function CityChat({
  cityName,
  messages,
  onlineCount,
  channel,
  channels,
  onSwitchChannel,
  isReconnecting,
  userId,
  onSendMessage,
  onProfileClick,
  disabled,
  loading,
  loadError,
  onReload,
  hasNextPage,
  isFetchingNextPage,
  loadOlderFailed,
  onFetchNextPage,
  onDeleteMessage,
  blockedIds
}: CityChatProps) {
  const t = useT()
  const [inputValue, setInputValue] = useState("")
  const openLoginModal = useStore((s) => s.openLoginModal)
  const isOnline = useOnlineStatus()
  // 목록을 연 뒤에 온 메시지만 등장 애니메이션·스크린리더 안내 (기록·위로 불러온 옛 메시지는 조용히)
  const [openedAt] = useState(() => Date.now())
  const isNew = (m: CityMessage) => new Date(m.created_at).getTime() > openedAt
  const isOwn = (m: CityMessage) => m.author_id === userId
  const isBlocked = (m: CityMessage) => !!m.author_id && !!blockedIds?.has(m.author_id)
  const lastIncoming = [...messages].reverse().find((m) => !isOwn(m) && !isBlocked(m))
  const announce = lastIncoming && isNew(lastIncoming) && !lastIncoming.deleted_at
    ? `${lastIncoming.profiles?.username || t.chat.unknownUser}: ${lastIncoming.content}`
    : ""

  // 스크롤·옛 메시지 불러오기 (도시가 바뀌면 ChatSidebar가 key로 새로 그린다)
  const { scrollRef, sentinelRef, handleScroll, showNewMessageAlert, scrollToBottom, loadOlder } = useScrollBehavior({
    messages,
    isOwn,
    loading,
    hasNextPage,
    isFetchingNextPage,
    loadOlderFailed,
    fetchNextPage: onFetchNextPage,
  })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const content = tidyMessage(inputValue)
    // 오프라인이면 보내지 않고 쓰던 글을 그대로 둔다 (보내면 실패하고 입력칸만 비워짐)
    if (!content || !isOnline) return
    setInputValue("")
    // 실패하면 쓰던 글을 되돌림 — 그사이 새로 쓰기 시작했으면 덮지 않음 (BUG-01)
    if (!(await onSendMessage(content))) setInputValue((now) => now || content)
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <div className="px-4 py-2 border-b border-white/5 bg-white/5 shrink-0 flex items-center justify-between gap-2">
        <p className="text-[11px] text-cyan-400 font-mono tracking-tighter uppercase">
          {onlineCount === null ? cityName : t.chat.cityOnline(cityName, onlineCount)}
        </p>
        {channels.length > 1 && (
          <select
            aria-label={t.chat.channel}
            value={channel}
            onChange={(e) => onSwitchChannel(Number(e.target.value))}
            className="shrink-0 bg-slate-900 border border-cyan-500/30 rounded-md px-1.5 py-0.5 text-[11px] font-mono text-cyan-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40"
          >
            {channels.map((c) => (
              <option key={c.n} value={c.n} disabled={c.full}>
                {t.chat.channelOption(c.n, c.count, c.full)}
              </option>
            ))}
          </select>
        )}
      </div>
      
      {isReconnecting && (
        <p role="status" className="px-4 py-1.5 text-[11px] font-mono text-amber-300 bg-amber-500/10 border-b border-amber-500/20 shrink-0">
          {t.chat.reconnecting}
        </p>
      )}
      {/* 새 메시지를 스크린리더가 읽는다 (A11Y-05). 목록 전체를 role="log"로 하면 위로 불러온 옛 메시지까지 읽어서 마지막 한 개만 */}
      <p className="sr-only" aria-live="polite">{announce}</p>
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar relative"
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-white/50">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="text-[11px] font-mono">{t.chat.loadingMessages}</p>
          </div>
        ) : (
          <>
            {/* Infinite Scroll Sentinel */}
            <div ref={sentinelRef} className="min-h-4 flex justify-center items-center">
              {loadOlderFailed && !isFetchingNextPage && (
                <button
                  type="button"
                  onClick={loadOlder}
                  className="min-h-11 px-3 text-xs text-amber-300 hover:text-amber-200 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  {t.chat.olderFailed}
                </button>
              )}
              {isFetchingNextPage && (
                <div className="flex items-center gap-2 text-white/50 text-[11px] font-mono">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{t.chat.loadingOlder}</span>
                </div>
              )}
            </div>

            {loadError && <ErrorState message={t.chat.messagesLoadFailed} onRetry={onReload} />}

            {messages.map((msg, i) => {
              const day = dayBreakLabel(msg.created_at, messages[i - 1]?.created_at)
              const item = (
                <CityMessageItem
                  message={msg}
                  isOwn={isOwn(msg)}
                  onProfileClick={onProfileClick}
                  onDelete={onDeleteMessage}
                  animate={isNew(msg)}
                />
              )
              return (
                <Fragment key={msg.clientKey ?? msg.id}>
                  {day && <DayDivider label={day} />}
                  {isBlocked(msg) ? <BlockedFold>{item}</BlockedFold> : item}
                </Fragment>
              )
            })}
          </>
        )}
      </div>

      {/* New Message Alert */}
      {showNewMessageAlert && (
        <div className="absolute bottom-[80px] left-0 right-0 flex justify-center z-10 pointer-events-none">
          <button
            onClick={scrollToBottom}
            className="pointer-events-auto flex items-center gap-2 px-4 py-2 bg-cyan-500 text-white rounded-full shadow-lg shadow-cyan-500/20 text-[11px] font-bold animate-bounce uppercase tracking-tighter"
          >
            <ArrowDown className="w-3 h-3" />
            {t.chat.newMessage}
          </button>
        </div>
      )}

      {/* Input Area — 로그인 전에는 꺼진 입력창 대신 이유와 로그인 버튼 (UX-12) */}
      <div className="p-4 border-t border-white/10 bg-black/20 shrink-0">
        {disabled ? (
          <button
            type="button"
            onClick={openLoginModal}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/25 text-sm font-bold transition-colors"
          >
            <LogIn className="w-4 h-4" />
            {t.chat.loginToChat}
          </button>
        ) : (
          <>
            <form onSubmit={handleSubmit} className="relative">
              <ChatTextarea
                aria-label={t.chat.messageInput}
                value={inputValue}
                onChange={setInputValue}
                maxLength={TEXT_LIMITS.cityChat}
                placeholder={t.chat.placeholder}
                className="w-full bg-white/5 border border-white/10 rounded-xl pl-4 pr-12 py-3 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 transition-all font-mono text-sm leading-snug"
              />
              <button
                aria-label={t.chat.sendMessage}
                type="submit"
                disabled={!inputValue.trim() || !isOnline}
                title={isOnline ? undefined : t.chat.offlineCantSend}
                className="absolute right-2 bottom-1.5 p-2 text-cyan-400 hover:text-cyan-300 disabled:opacity-20 transition-all"
              >
                <Send className="w-5 h-5" />
              </button>
            </form>
            <CharCount value={inputValue} max={TEXT_LIMITS.cityChat} className="block text-right mt-1" />
          </>
        )}
      </div>
    </div>
  )
}
