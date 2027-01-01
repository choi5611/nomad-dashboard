import { Fragment, useState } from "react"
import { Loader2, ArrowDown } from "lucide-react"
import MessageItem from "./MessageItem"
import BlockedFold from "./BlockedFold"
import DayDivider from "./DayDivider"
import ErrorState from "../common/ErrorState"
import { dayBreakLabel } from "@/utils/chatDate"
import { useT } from "@/store/useLocale"
import type { Dict } from "@/i18n/types"
import { loungeNickname } from "@/utils/nicknameUtils"
import { nicknameKey } from "@/hooks/useHiddenNicknames"
import type { DMMessage } from "@/types/message"
import type { RefObject } from "react"

interface MessageListProps {
  messages: DMMessage[]
  isOwn: (m: DMMessage) => boolean // 익명 라운지의 내 메시지는 보낸 사람 칸이 비어 있어 id로 판단
  loading: boolean
  loadError: boolean // 기록을 못 받음 (빈 대화와 구분)
  onReload: () => void
  isReconnecting: boolean
  isThemeAmber: boolean
  scrollRef: RefObject<HTMLDivElement | null>
  showNewMessageAlert: boolean
  onScroll: () => void
  onScrollToBottom: () => void
  sentinelRef: (node?: Element | null) => void
  isFetchingNextPage: boolean
  loadOlderFailed: boolean
  onLoadOlder: () => void
  onDeleteMessage: (id: string) => void
  blockedIds?: ReadonlySet<string> // 그룹방에서만: 내가 차단한 사람의 메시지는 접는다 (익명 라운지는 숨기지 않음)
  hiddenNicknames?: ReadonlySet<string> // 익명 라운지에서만: 내가 이 방에서 숨긴 닉네임
  onToggleNickname?: (nickname: string) => void
}

const senderName = (m: DMMessage, t: Dict) => (m.is_anonymous ? loungeNickname(m.nickname_code, m.nickname, t) : m.sender?.username || m.nickname)

export default function MessageList({
  messages,
  isOwn,
  loading,
  loadError,
  onReload,
  isReconnecting,
  isThemeAmber,
  scrollRef,
  showNewMessageAlert,
  onScroll,
  onScrollToBottom,
  sentinelRef,
  isFetchingNextPage,
  loadOlderFailed,
  onLoadOlder,
  onDeleteMessage,
  blockedIds,
  hiddenNicknames,
  onToggleNickname
}: MessageListProps) {
  const t = useT()
  // 목록을 연 뒤에 온 메시지만 등장 애니메이션·스크린리더 안내 (기록·위로 불러온 옛 메시지는 조용히)
  const [openedAt] = useState(() => Date.now())
  const isNew = (m: DMMessage) => new Date(m.created_at).getTime() > openedAt
  const isBlocked = (m: DMMessage) => !!blockedIds && blockedIds.has(m.sender_id || m.user_id || "")
  const isHidden = (m: DMMessage) => !isOwn(m) && !!hiddenNicknames?.has(nicknameKey(m) ?? "")
  const lastIncoming = [...messages].reverse().find((m) => !isOwn(m) && !isBlocked(m) && !isHidden(m))
  const announce = lastIncoming && isNew(lastIncoming) && !lastIncoming.deleted_at
    ? lastIncoming.content.startsWith('[SYSTEM]')
      ? lastIncoming.content.replace('[SYSTEM]', '').trim()
      : `${senderName(lastIncoming, t) || t.chat.unknownUser}: ${lastIncoming.content}`
    : ""

  return (
    <>
      {isReconnecting && (
        <p role="status" className="px-4 py-1.5 text-[11px] font-mono text-amber-300 bg-amber-500/10 border-b border-amber-500/20 shrink-0">
          {t.chat.reconnecting}
        </p>
      )}
      {/* 새 메시지를 스크린리더가 읽는다 (A11Y-05). 목록 전체를 role="log"로 하면 위로 불러온 옛 메시지까지 읽어서 마지막 한 개만 */}
      <p className="sr-only" aria-live="polite">{announce}</p>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="flex-1 overflow-y-auto p-4 space-y-4 no-scrollbar relative"
      >
        {loading ? (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-white/50">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="text-[11px] font-mono">{t.chat.loadingMessages}</p>
          </div>
        ) : (
          <>
            {/* Sentinel for infinite scroll (at the top) */}
            <div ref={sentinelRef} className="min-h-4 flex justify-center items-center">
              {loadOlderFailed && !isFetchingNextPage && (
                <button
                  type="button"
                  onClick={onLoadOlder}
                  className="min-h-11 px-3 text-xs text-amber-300 hover:text-amber-200 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  {t.chat.olderFailed}
                </button>
              )}
              {isFetchingNextPage && (
                <div className="flex items-center gap-2 text-white/50 text-xs">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{t.chat.loadingOlder}</span>
                </div>
              )}
            </div>

            {loadError && <ErrorState message={t.chat.messagesLoadFailed} onRetry={onReload} />}

            {messages.map((msg, i) => {
              const day = dayBreakLabel(msg.created_at, messages[i - 1]?.created_at)
              const hidden = isHidden(msg)
              const item = (
                <MessageItem
                  message={msg}
                  isOwn={isOwn(msg)}
                  isThemeAmber={isThemeAmber}
                  onDelete={onDeleteMessage}
                  animate={isNew(msg)}
                  hidden={hidden}
                  onToggleNickname={onToggleNickname}
                />
              )
              return (
                <Fragment key={msg.clientKey ?? msg.id}>
                  {day && <DayDivider label={day} />}
                  {isBlocked(msg) || hidden ? <BlockedFold label={hidden ? t.chat.hiddenMessage : undefined}>{item}</BlockedFold> : item}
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
            onClick={onScrollToBottom}
            className="pointer-events-auto flex items-center gap-2 px-4 py-2 bg-cyan-500 text-white rounded-full shadow-lg shadow-cyan-500/20 text-xs font-bold animate-bounce"
          >
            <ArrowDown className="w-3 h-3" />
            {t.chat.newMessage}
          </button>
        </div>
      )}
    </>
  )
}

