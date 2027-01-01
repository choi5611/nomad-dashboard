import { useState, useEffect, useCallback } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { X, Activity } from "lucide-react"
import { useShallow } from "zustand/react/shallow"
import { useStore, selectUnreadCounts } from "@/store/useStore"
import { useAuth } from "@/store/useAuth"
import { useCityChat } from "@/hooks/useCityChat"
import UserProfileModal from "./UserProfileModal"
import FriendsList from "./FriendsList"
import DirectMessageView from "./DirectMessageView"
import ChatTabSwitcher from "./ChatTabSwitcher"
import CityChat from "./CityChat"
import SuggestCityDialog from "@/components/dashboard/SuggestCityDialog"
import OpenChatRoomList from "./OpenChatRoomList"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useBlocks } from "@/hooks/useBlocks"
import { useUnpinnedCity } from "@/hooks/useCitySuggestions"
import { useNameLocale, useT } from "@/store/useLocale"
import { cityLabel } from "@/utils/cityNames"

export default function ChatSidebar() {
  // 쓰는 값만 구독: 스토어 전체를 구독하면 지구본을 돌릴 때마다(lastInteraction) 채팅 화면 전체가 다시 그려진다 (PERF-11)
  const { isChatOpen, closeChat, selectedCity, isSidebarOpen, activeChat, setActiveChat, resetUnread, activeTab, setActiveTab } =
    useStore(
      useShallow((s) => ({
        isChatOpen: s.isChatOpen,
        closeChat: s.closeChat,
        selectedCity: s.selectedCity,
        isSidebarOpen: s.isSidebarOpen,
        activeChat: s.activeChat,
        setActiveChat: s.setActiveChat,
        resetUnread: s.resetUnread,
        activeTab: s.activeTab,
        setActiveTab: s.setActiveTab,
      })),
    )
  // 탭 배지 (헤더·하단바 합계와 같은 규칙) — 숫자가 바뀔 때만 다시 그린다
  const unreadCounts = useStore(useShallow(selectUnreadCounts))
  const { user, profile } = useAuth(useShallow((s) => ({ user: s.user, profile: s.profile })))
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null)
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const isMobile = useMediaQuery("(max-width: 767px)")
  const { blockedIds } = useBlocks()
  const unpinned = useUnpinnedCity() // 핀이 없는 곳의 채팅은 서버가 받지 않음 → 채팅 대신 건의
  const [isSuggesting, setIsSuggesting] = useState(false)
  const t = useT()
  useNameLocale() // 화면 언어를 바꾸면 도시 이름을 다시 그림

  // 도시 채팅 훅 — 도시 채팅이 화면에 보일 때만(채팅 열림 + 도시 탭 + 열린 대화 없음) 기록·접속자·실시간을 받는다 (PERF-12, C29 1단계)
  // 다시 보이면 놓친 메시지를 다시 받음(useCityChat이 붙을 때 무효화). 도시 안 읽음 수는 없음
  const { 
    messages, 
    onlineCount, 
    channel,
    channels,
    switchChannel,
    isReconnecting,
    handleSendMessage, 
    handleDeleteMessage,
    loading, 
    loadError,
    reload,
    hasNextPage, 
    isFetchingNextPage, 
    loadOlderFailed,
    fetchNextPage 
  } = useCityChat(
    isChatOpen && activeTab === 'city' && !activeChat && !unpinned ? selectedCity?.name : undefined,
    user,
    profile
  )

  // 메시지 항목(memo)이 다시 그려지지 않게 같은 함수 유지
  const openProfile = useCallback((id: string) => {
    setSelectedProfileId(id)
    setIsProfileOpen(true)
  }, [])

  // 화면에 보이는 대화의 안 읽음은 0 — 탭·목록·프로필 DM·채팅 다시 열기 등 어느 경로로 보이게 됐든
  useEffect(() => {
    if (!isChatOpen) return
    if (activeChat) resetUnread(activeChat.type === 'dm' ? 'dm' : 'room', activeChat.id)
  }, [isChatOpen, activeChat, resetUnread])

  const handleTabChange = (tab: 'city' | 'friends' | 'open') => {
    setActiveTab(tab)
    setActiveChat(null)
  }

  const handleOpenRoomClick = (roomId: string, roomName: string) => {
    setActiveChat({ type: 'open', id: roomId, name: roomName })
  }

  const handleRoomCreated = (roomId: string, roomName: string, isOpen: boolean) => {
    // 채팅방 생성 후 FRIENDS 탭으로 이동
    setActiveTab('friends')
    setActiveChat({ type: isOpen ? 'open' : 'group', id: roomId, name: roomName })
  }

  return (
    <AnimatePresence>
      {isChatOpen && (
        <motion.div
          initial={{ x: 400, opacity: 0, right: (isSidebarOpen && !isMobile) ? 384 : 0 }}
          animate={{
            x: 0,
            opacity: 1,
            right: (isSidebarOpen && !isMobile) ? 384 : 0
          }}
          exit={{ x: 400, opacity: 0 }}
          transition={{
            type: "spring",
            damping: 25,
            stiffness: 200,
            right: { duration: 0.3 }
          }}
          className={`fixed top-0 right-0 h-full w-full md:w-[400px] bg-slate-900 md:bg-slate-900/95 border-l border-white/10 z-[49] flex flex-col shadow-[-20px_0_50px_rgba(0,0,0,0.5)] ${isMobile ? 'pb-[calc(72px+env(safe-area-inset-bottom))]' : ''}`}
        >
          {/* Header */}
          <div className="p-4 border-b border-cyan-500/20 bg-cyan-500/5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-cyan-400 animate-pulse" />
                <h2 className="text-lg font-bold text-white tracking-widest uppercase">
                  {t.chat.title}
                </h2>
              </div>
              <button aria-label={t.chat.closeChat} onClick={closeChat} className="p-2 hover:bg-white/10 rounded-lg text-white/50 hover:text-white transition-colors">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tab Switcher */}
            <ChatTabSwitcher
              activeTab={activeTab}
              unreadCounts={unreadCounts}
              onTabChange={handleTabChange}
            />
            <p className="text-[11px] text-cyan-400/80 font-mono tracking-tighter truncate">
              {selectedCity && t.chat.cityTag(cityLabel(selectedCity))}
            </p>
          </div>

          {/* Content Area */}
          <div className="flex-1 overflow-hidden flex flex-col">
            {activeChat ? (
              <DirectMessageView
                key={activeChat.id}
                chat={activeChat}
                onBack={() => setActiveChat(null)}
              />
            ) : activeTab === 'city' && unpinned ? (
              <div className="flex-1 flex flex-col items-center justify-center gap-4 p-8 text-center">
                <p className="text-sm text-white/60 break-keep">{t.dashboard.suggestHint}</p>
                <button
                  type="button"
                  onClick={() => setIsSuggesting(true)}
                  className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold transition-colors"
                >
                  {t.dashboard.suggestTitle}
                </button>
                {isSuggesting && <SuggestCityDialog city={unpinned} onClose={() => setIsSuggesting(false)} />}
              </div>
            ) : activeTab === 'city' ? (
              <CityChat
                // 도시·채널을 바꾸면 스크롤·새 메시지 표시를 새로
                key={`${selectedCity?.name}:${channel}`}
                cityName={selectedCity ? cityLabel(selectedCity) : ''}
                messages={messages}
                onlineCount={onlineCount}
                channel={channel}
                channels={channels}
                onSwitchChannel={switchChannel}
                isReconnecting={isReconnecting}
                userId={user?.id}
                onSendMessage={handleSendMessage}
                onProfileClick={openProfile}
                disabled={!user}
                loading={loading}
                loadError={loadError}
                onReload={reload}
                hasNextPage={hasNextPage}
                isFetchingNextPage={isFetchingNextPage}
                loadOlderFailed={loadOlderFailed}
                onFetchNextPage={fetchNextPage}
                onDeleteMessage={handleDeleteMessage}
                blockedIds={blockedIds}
              />
            ) : activeTab === 'friends' ? (
              <div className="flex-1 flex flex-col p-4 overflow-hidden">
                <FriendsList />
              </div>
            ) : (
              <OpenChatRoomList
                user={user}
                onRoomClick={handleOpenRoomClick}
                onRoomCreated={handleRoomCreated}
              />
            )}
          </div>

          {/* Holographic Grid Decor */}
          <div className="absolute inset-0 pointer-events-none opacity-[0.03] overflow-hidden">
            <div className="w-full h-full bg-[linear-gradient(to_right,#888_1px,transparent_1px),linear-gradient(to_bottom,#888_1px,transparent_1px)] bg-[size:20px_20px]" />
          </div>

          {/* Context Modals */}
          {selectedProfileId && (
            <UserProfileModal
              userId={selectedProfileId}
              isOpen={isProfileOpen}
              onClose={() => setIsProfileOpen(false)}
            />
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
