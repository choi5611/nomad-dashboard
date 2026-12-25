import { X, UserPlus, MessageSquare, Loader2, Check } from "lucide-react"
import { useStore } from "@/store/useStore"
import type { FriendshipState } from "@/hooks/useFriendship"
import type { Profile } from "@/types/profile"
import { useT } from "@/store/useLocale"

interface UserProfileFriendActionsProps {
  userId: string
  profile: Pick<Profile, 'username' | 'avatar_url'>
  friendship: FriendshipState
  onClose: () => void
}

// 프로필 창 아래 친구 버튼: 요청 보내기 / 보낸 요청 대기 / 받은 요청 수락·거절 / 친구면 DM 열기
export default function UserProfileFriendActions({ userId, profile, friendship: f, onClose }: UserProfileFriendActionsProps) {
  const { friendshipQuery, friendship, friendStatus, actionLoading } = f
  const t = useT()
  return (
    <>
        {friendshipQuery.isError && (
           <button
               onClick={() => friendshipQuery.refetch()}
               className="px-6 pb-6 text-xs text-white/60 hover:text-white/70"
           >
               {t.social.friendshipLoadFailed}
           </button>
        )}
        {friendshipQuery.isSuccess && (
           <div className="p-6 pt-0 shrink-0">
              {friendStatus === 'none' && (
                  <button
                      onClick={f.sendFriendRequest}
                      disabled={actionLoading}
                      className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                  >
                      {actionLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserPlus className="w-5 h-5" />}
                      <span>{t.social.sendRequest}</span>
                  </button>
              )}
              {friendStatus === 'pending_sent' && (
                  <div className="w-full py-4 bg-white/5 border border-white/10 text-white/50 font-bold rounded-2xl flex items-center justify-center gap-2 cursor-default uppercase text-xs tracking-widest">
                      <Loader2 className="w-4 h-4 animate-spin opacity-20" />
                      <span>{t.social.requestPending}</span>
                  </div>
              )}
              {friendship && friendStatus === 'pending_received' && (
                  <div className="flex gap-2">
                      <button
                          onClick={() => f.acceptFriendRequest(friendship.id)}
                          disabled={actionLoading}
                          className="flex-1 py-4 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                      >
                          {actionLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
                          <span>{t.social.accept}</span>
                      </button>
                      <button
                          onClick={() => f.rejectFriendRequest(friendship.id)}
                          disabled={actionLoading}
                          className="flex-1 py-4 bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 font-bold rounded-2xl flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                      >
                          <X className="w-5 h-5" />
                          <span>{t.social.decline}</span>
                      </button>
                  </div>
              )}
              {friendStatus === 'accepted' && (
                  <button
                      onClick={() => {
                          const { setActiveChat } = useStore.getState()

                          // 1. 대화 상대 지정
                          setActiveChat({
                              type: 'dm',
                              id: userId,
                              name: profile.username,
                              avatar_url: profile.avatar_url ?? undefined
                          })

                          // 2. 채팅창 열기 및 다른 창 정리
                          // (Zustand의 set을 직접 호출하거나 정의된 함수들을 조합)
                          useStore.setState({ isChatOpen: true, isSettingsOpen: false, isSidebarOpen: true, activeTab: 'friends' })

                          onClose()
                      }}
                      className="w-full py-4 bg-green-600 hover:bg-green-500 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all uppercase text-sm tracking-tighter"
                  >
                      <MessageSquare className="w-5 h-5" />
                      <span>{t.social.sendMessage}</span>
                  </button>
              )}
           </div>
        )}
    </>
  )
}
