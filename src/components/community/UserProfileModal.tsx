import { useState, useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { motion, AnimatePresence } from "framer-motion"
import { X, UserPlus, MessageSquare, Loader2, Award, Calendar, FileText, MapPin, Check } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { getNomadRank } from "@/utils/rankUtils"
import { userErrorMessage } from "@/utils/errorMessage"
import TravelLog from "./TravelLog"
import MedalCollection from "../dashboard/MedalCollection"
import { useInfinitePosts } from "@/hooks/useInfinitePosts"
import { BADGES } from "@/constants/badges"
import PostCard from "./PostCard"
import { getFlagEmoji } from "@/types/city-chat"
import type { Profile } from "@/types/profile"

interface UserProfileModalProps {
  userId: string
  isOpen: boolean
  onClose: () => void
}

type TabType = 'bio' | 'travel' | 'activity'
type FriendshipRow = { id: string; status: string; user_id: string }
const FRIENDSHIP_COLUMNS = 'id, status, user_id'

export default function UserProfileModal({ userId, isOpen, onClose }: UserProfileModalProps) {
  const { user: currentUser } = useAuth()
  const queryClient = useQueryClient()
  const myId = currentUser?.id
  const isOther = !!myId && myId !== userId
  const [actionLoading, setActionLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<TabType>('bio')

  // 사람별 캐시: 빨리 다른 사람 프로필을 열어도 늦게 온 앞사람 응답이 지금 화면을 덮지 않는다
  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
      if (error) throw error
      return data as Profile & { created_at: string; badges?: string[] | null }
    },
    enabled: isOpen && !!userId,
    staleTime: 0, // 열 때마다 최신 XP·국기 (캐시는 그동안 바로 보여 줌)
  })
  const profile = profileQuery.data

  // 나와 이 사람 사이의 친구 관계 한 줄 (없으면 null)
  const friendshipKey = ['friendship', myId, userId]
  const friendshipQuery = useQuery({
    queryKey: friendshipKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('friendships')
        .select(FRIENDSHIP_COLUMNS)
        .or(`and(user_id.eq.${myId},friend_id.eq.${userId}),and(user_id.eq.${userId},friend_id.eq.${myId})`)
        .maybeSingle<FriendshipRow>()
      if (error) throw error
      return data
    },
    enabled: isOpen && isOther,
    staleTime: 0,
  })
  const friendship = friendshipQuery.data
  const friendStatus = !friendship
    ? 'none'
    : friendship.status === 'accepted'
      ? 'accepted'
      : friendship.user_id === myId
        ? 'pending_sent'
        : 'pending_received'

  useEffect(() => {
    if (isOpen) setActiveTab('bio') // 모달 열릴 때 탭 초기화
  }, [isOpen, userId])

  // 실시간 친구 상태: 바뀌면 친구 상태만 조용히 다시 받는다 (프로필·탭은 그대로, 스피너 없음)
  // INSERT·UPDATE는 내가 낀 행만 받는다 (Realtime 필터는 or를 못 써서 두 줄).
  // DELETE는 payload.old에 PK만 있어 필터가 안 먹으므로 전부 받는다 (모달이 열려 있는 동안만)
  useEffect(() => {
    if (!isOpen || !isOther) return
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['friendship', myId, userId] })
    const friendshipChannel = supabase
      // 고유 이름: 닫았다 바로 다시 열 때 닫히는 중인 같은 이름 채널을 돌려받아 구독이 죽지 않게
      .channel(`profile-friendship:${crypto.randomUUID()}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friendships', filter: `user_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'friendships', filter: `friend_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `user_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'friendships', filter: `friend_id=eq.${myId}` }, refresh)
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'friendships' }, refresh)
      .subscribe()

    return () => {
      supabase.removeChannel(friendshipChannel)
    }
  }, [isOpen, isOther, myId, userId, queryClient])

  // 친구 요청 보내기·수락·거절: 성공하면 서버가 돌려준 행으로 상태를 바꾸고, 실패하면 서버 상태를 다시 받는다
  const changeFriendship = async (request: () => PromiseLike<{ data: FriendshipRow | null; error: unknown }>, done: string) => {
    if (!currentUser) return toast.error("로그인이 필요합니다.")
    setActionLoading(true)
    try {
      const { data, error } = await request()
      if (error) throw error
      queryClient.setQueryData(friendshipKey, data)
      toast.success(done)
    } catch (error) {
      toast.error("처리 실패: " + userErrorMessage(error))
      await queryClient.invalidateQueries({ queryKey: friendshipKey })
    } finally {
      setActionLoading(false)
    }
  }

  // 상대에게 가는 친구 요청 알림은 friendships INSERT 트리거(notify_on_friend_request)가 생성
  const sendFriendRequest = () =>
    changeFriendship(
      () => supabase.from('friendships').insert({ user_id: myId, friend_id: userId }).select(FRIENDSHIP_COLUMNS).single<FriendshipRow>(),
      "친구 요청을 보냈습니다!",
    )

  // 받은 요청 수락: 서버는 받는 사람이 status만 바꾸게 한다. 그사이 상대가 요청을 취소했으면 바뀐 행이 없다
  const acceptFriendRequest = (id: string) =>
    changeFriendship(async () => {
      const res = await supabase.from('friendships').update({ status: 'accepted' }).eq('id', id).select(FRIENDSHIP_COLUMNS).maybeSingle<FriendshipRow>()
      // 바뀐 행이 없으면 23503(대상 없음)과 같은 안내 ("그 사이 삭제됐을 수 있어요")
      return res.error || res.data ? res : { data: null, error: { code: '23503' } }
    }, "친구 요청을 수락했습니다!")

  const rejectFriendRequest = (id: string) =>
    changeFriendship(async () => {
      const { error } = await supabase.from('friendships').delete().eq('id', id)
      return { data: null, error }
    }, "요청을 거절했습니다.")

  if (!isOpen) return null

  const rank = profile ? getNomadRank(profile.xp) : null
  const RankIcon = rank?.icon

  return (
    <AnimatePresence>
        <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/80 backdrop-blur-md z-[100] flex items-center justify-center p-4"
        >
            <motion.div
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9, y: 20 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm bg-slate-900 border border-white/10 rounded-[2.5rem] overflow-hidden shadow-2xl relative flex flex-col max-h-[90vh]"
            >
                {/* Header Section */}
                <div className="relative shrink-0">
                    <div className="h-24 bg-gradient-to-br from-indigo-950 to-slate-900 relative">
                        <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20" />
                        <button
                            aria-label="닫기"
                            onClick={onClose}
                            className="absolute top-4 right-4 p-2 bg-black/40 hover:bg-black/60 rounded-full text-white/60 hover:text-white transition-colors z-10"
                        >
                            <X className="w-5 h-5" />
                        </button>
                    </div>

                    <div className="px-6 flex flex-col items-center -mt-12 relative pb-4 border-b border-white/5">
                        {/* Avatar */}
                        <div className="w-24 h-24 rounded-full border-4 border-slate-900 shadow-2xl overflow-hidden bg-slate-800 ring-1 ring-white/10">
                             <img 
                                src={profile?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${profile?.id}`} 
                                alt="Profile" 
                                className="w-full h-full object-cover"
                            />
                        </div>
                        <h2 className="mt-3 text-xl font-bold text-white flex items-center gap-2">
                          <span>{profile?.username}</span>
                          <span className="text-lg">{profile?.country_code ? getFlagEmoji(profile.country_code) : ''}</span>
                        </h2>
                        <div className="flex items-center gap-2 mt-1 px-3 py-1 bg-white/5 rounded-full border border-white/5">
                           <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                           <span className="text-[10px] text-white/40 font-bold tracking-widest uppercase">Nomad Authenticated</span>
                        </div>
                    </div>
                </div>

                {/* Tabs Wrapper */}
                <div className="flex px-4 pt-4 shrink-0">
                    <div className="flex w-full bg-white/5 p-1 rounded-2xl border border-white/10">
                        {(['bio', 'travel', 'activity'] as TabType[]).map((tab) => (
                           <button
                             key={tab}
                             onClick={() => setActiveTab(tab)}
                             className={`flex-1 flex flex-col items-center py-2 rounded-xl transition-all ${
                               activeTab === tab ? "bg-white/10 text-cyan-400 shadow-inner" : "text-white/20 hover:text-white/40"
                             }`}
                           >
                             {tab === 'bio' && <Award className="w-4 h-4 mb-1" />}
                             {tab === 'travel' && <Calendar className="w-4 h-4 mb-1" />}
                             {tab === 'activity' && <FileText className="w-4 h-4 mb-1" />}
                             <span className="text-[9px] font-bold uppercase tracking-tighter">{tab}</span>
                           </button>
                        ))}
                    </div>
                </div>

                {/* Content Area (Scrollable) */}
                <div className="flex-1 overflow-y-auto p-6 no-scrollbar min-h-[300px]">
                    {profileQuery.isError ? (
                        <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                            <p className="text-sm text-white/60">프로필을 불러오지 못했습니다.</p>
                            <button
                                onClick={() => profileQuery.refetch()}
                                disabled={profileQuery.isFetching}
                                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white disabled:opacity-50"
                            >
                                다시 시도
                            </button>
                        </div>
                    ) : !profile ? (
                        <div className="h-full flex items-center justify-center">
                            <Loader2 className="w-8 h-8 text-cyan-500 animate-spin" />
                        </div>
                    ) : (
                        <AnimatePresence mode="wait">
                            {activeTab === 'bio' && (
                                <motion.div
                                    key="bio"
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -10 }}
                                    className="space-y-6"
                                >
                                    <div className={`p-4 rounded-2xl bg-white/5 border border-white/5 flex items-center gap-4 ${rank?.color}`}>
                                        <div className="p-3 bg-black/40 rounded-xl border border-white/10">
                                            {RankIcon && <RankIcon className="w-6 h-6" />}
                                        </div>
                                        <div>
                                            <p className="text-[10px] opacity-60 uppercase font-extrabold tracking-widest">Global Rank</p>
                                            <p className="text-lg font-bold leading-tight">{rank?.name}</p>
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-4">
                                        <div className="bg-white/5 rounded-2xl p-4 border border-white/5">
                                            <p className="text-[10px] text-white/40 mb-1 font-extrabold tracking-widest uppercase">XP Score</p>
                                            <p className="text-xl font-bold text-cyan-400">{profile?.xp?.toLocaleString() || 0}</p>
                                        </div>
                                        <div className="bg-white/5 rounded-2xl p-4 border border-white/5">
                                            <p className="text-[10px] text-white/40 mb-1 font-extrabold tracking-widest uppercase">Verified Since</p>
                                            <p className="text-sm font-bold text-white mt-1">{new Date(profile?.created_at).toLocaleDateString()}</p>
                                        </div>
                                    </div>

                                    <div className="pt-2">
                                        <div className="flex items-center gap-2 mb-4 px-1">
                                            <Award className="w-4 h-4 text-cyan-400" />
                                            <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">Badges</h3>
                                        </div>
                                        <div className="flex flex-wrap gap-3">
                                            {Object.values(BADGES).map((badge) => {
                                                const hasBadge = (profile?.badges || []).includes(badge.id)
                                                return (
                                                    <div 
                                                        key={badge.id}
                                                        className={`relative group p-3 rounded-xl border flex flex-col items-center justify-center gap-1 transition-all ${
                                                            hasBadge 
                                                            ? `bg-white/5 border-white/10 ${badge.color || 'text-white'}` 
                                                            : 'bg-white/5 border-transparent opacity-30 grayscale'
                                                        }`}
                                                        title={badge.description}
                                                    >
                                                        <span className="text-2xl">{badge.icon}</span>
                                                        <span className="text-[10px] font-bold whitespace-nowrap">{badge.name}</span>
                                                        
                                                        {!hasBadge && (
                                                            <div className="absolute inset-0 bg-black/50 rounded-xl" />
                                                        )}
                                                    </div>
                                                )
                                            })}
                                        </div>
                                    </div>

                                    <div className="pt-4">
                                        <div className="flex items-center gap-2 mb-4 px-1">
                                            <Award className="w-4 h-4 text-cyan-400" />
                                            <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">Earned Medals</h3>
                                        </div>
                                        {/* 메달 = 방문 도시 목록이므로 여행 기록 비공개 설정을 똑같이 따른다 */}
                                        {profile?.is_private_log && currentUser?.id !== userId ? (
                                            <p className="text-xs text-white/20 italic">This nomad's travel log is private.</p>
                                        ) : (
                                            <MedalCollection userId={userId} />
                                        )}
                                    </div>
                                </motion.div>
                            )}

                            {activeTab === 'travel' && (
                                <motion.div
                                    key="travel"
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -10 }}
                                >
                                    {profile?.is_private_log && currentUser?.id !== userId ? (
                                        <div className="py-20 text-center flex flex-col items-center gap-4">
                                            <div className="p-4 bg-white/5 rounded-full border border-white/10">
                                                <Award className="w-8 h-8 text-white/20" />
                                            </div>
                                            <div className="space-y-1">
                                                <p className="text-sm font-bold text-white/60">Signal Encrypted</p>
                                                <p className="text-[10px] text-white/20 uppercase tracking-widest">This nomad's travel log is private.</p>
                                            </div>
                                        </div>
                                    ) : (
                                        <TravelLog userId={userId} compact />
                                    )}
                                </motion.div>
                            )}

                            {activeTab === 'activity' && (
                                <motion.div
                                    key="activity"
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -10 }}
                                >
                                    {/* 이 부분은 MyActivityList가 본인 계정만 보여주게 되어있으므로, 
                                        현재는 프로필 주인의 대상을 넘겨줄 수 있도록 수정 가능 */}
                                    <div className="space-y-4">
                                       <div className="flex items-center gap-2 mb-4 px-1">
                                          <FileText className="w-4 h-4 text-cyan-400" />
                                          <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">Communication Logs</h3>
                                       </div>
                                       {/* MyActivityList 대신 간단한 유저 게시글 리스트 컴포넌트 필요할 수 있음 */}
                                       <ActivityWrapper userId={userId} />
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    )}
                </div>

                {/* Footer Action */}
                {profile && isOther && friendshipQuery.isError && (
                   <button
                       onClick={() => friendshipQuery.refetch()}
                       className="px-6 pb-6 text-xs text-white/40 hover:text-white/70"
                   >
                       친구 상태를 불러오지 못했습니다 · 다시 시도
                   </button>
                )}
                {profile && isOther && friendshipQuery.isSuccess && (
                   <div className="p-6 pt-0 shrink-0">
                      {friendStatus === 'none' && (
                          <button
                              onClick={sendFriendRequest}
                              disabled={actionLoading}
                              className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                          >
                              {actionLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserPlus className="w-5 h-5" />}
                              <span>SEND SIGNAL INVITATION</span>
                          </button>
                      )}
                      {friendStatus === 'pending_sent' && (
                          <div className="w-full py-4 bg-white/5 border border-white/10 text-white/30 font-bold rounded-2xl flex items-center justify-center gap-2 cursor-default uppercase text-xs tracking-widest">
                              <Loader2 className="w-4 h-4 animate-spin opacity-20" />
                              <span>Signal Pending</span>
                          </div>
                      )}
                      {friendship && friendStatus === 'pending_received' && (
                          <div className="flex gap-2">
                              <button
                                  onClick={() => acceptFriendRequest(friendship.id)}
                                  disabled={actionLoading}
                                  className="flex-1 py-4 bg-cyan-600 hover:bg-cyan-500 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                              >
                                  {actionLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Check className="w-5 h-5" />}
                                  <span>수락</span>
                              </button>
                              <button
                                  onClick={() => rejectFriendRequest(friendship.id)}
                                  disabled={actionLoading}
                                  className="flex-1 py-4 bg-white/5 hover:bg-white/10 border border-white/10 text-white/60 font-bold rounded-2xl flex items-center justify-center gap-2 transition-all disabled:opacity-50"
                              >
                                  <X className="w-5 h-5" />
                                  <span>거절</span>
                              </button>
                          </div>
                      )}
                      {friendStatus === 'accepted' && (
                          <button
                              onClick={() => {
                                  const { setActiveChat } = (useStore as any).getState()
                                  
                                  // 1. 대화 상대 지정
                                  setActiveChat({
                                      type: 'dm',
                                      id: userId,
                                      name: profile.username,
                                      avatar_url: profile.avatar_url
                                  })
                                  
                                  // 2. 채팅창 열기 및 다른 창 정리
                                  // (Zustand의 set을 직접 호출하거나 정의된 함수들을 조합)
                                  useStore.setState({ isChatOpen: true, isSettingsOpen: false, isSidebarOpen: true, activeTab: 'friends' })
                                  
                                  onClose()
                              }}
                              className="w-full py-4 bg-green-600 hover:bg-green-500 text-white font-bold rounded-2xl shadow-lg flex items-center justify-center gap-2 transition-all uppercase text-sm tracking-tighter"
                          >
                              <MessageSquare className="w-5 h-5" />
                              <span>ESTABLISH DIRECT LINK</span>
                          </button>
                      )}
                   </div>
                )}
            </motion.div>
        </motion.div>
    </AnimatePresence>
  )
}

// ActivityWrapper for handling User ID specific posts
function ActivityWrapper({ userId }: { userId: string }) {
   const { data, status, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfinitePosts({
     category: "all",
     authorId: userId
   })

   if (status === 'pending') {
     return (
       <div className="flex items-center justify-center py-10">
         <Loader2 className="w-6 h-6 text-cyan-500 animate-spin" />
       </div>
     )
   }
   if (status === 'error') return <p className="text-xs text-white/40">글을 불러오지 못했습니다.</p>

   const posts = data.pages.flat()
   if (posts.length === 0) return <p className="text-xs text-white/20 italic">No public logs found.</p>

   return (
     <div className="space-y-4">
        {posts.map(post => (
          <div key={post.id} className="w-full">
             <PostCard 
                post={post} 
                typeIcon={MapPin} 
                typeLabel="LOG" 
                disableProfileClick={true}
             />
          </div>
        ))}
        {hasNextPage && (
          <button
            onClick={() => fetchNextPage()}
            disabled={isFetchingNextPage}
            className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-xs font-bold text-white/60 hover:text-cyan-400 transition-all flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isFetchingNextPage ? <Loader2 className="w-4 h-4 animate-spin" /> : '더 보기'}
          </button>
        )}
     </div>
   )
}
