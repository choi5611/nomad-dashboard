import { useState, useEffect } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { motion, AnimatePresence } from "framer-motion"
import { Bell, Heart, MessageCircle, X, Circle, UserPlus, Reply, AtSign } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { formatDistanceToNow } from "date-fns"
import { ko } from "date-fns/locale"
import { avatarSrc } from "@/utils/media"
import ErrorState from "@/components/common/ErrorState"

interface Notification {
  id: string
  created_at: string
  type: 'like' | 'comment' | 'friend_request' | 'reply' | 'mention'
  is_read: boolean
  post_id?: string | null
  comment_id?: string | null
  sender_id: string
  sender_profile: {
    username: string
    avatar_url: string
  }
}

export default function NotificationCenter() {
  const { user } = useAuth()
  const userId = user?.id
  const queryClient = useQueryClient()
  const setNavigationTarget = useStore(state => state.setNavigationTarget)
  const [isOpen, setIsOpen] = useState(false)

  // 목록(최근 20개)과 안 읽음 수(전체)를 따로 센다. 캐시라 화면 폭이 바뀌어 다시 마운트돼도 0으로 깜빡이지 않음
  const listKey = ['notifications', userId, 'list']
  const unreadKey = ['notifications', userId, 'unread']
  const listQuery = useQuery({
    queryKey: listKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("notifications")
        .select(`
          *,
          sender_profile:profiles!notifications_sender_id_fkey(username, avatar_url)
        `)
        .eq("receiver_id", userId)
        .order("created_at", { ascending: false })
        .limit(20)
      if (error) throw error
      return (data ?? []) as Notification[]
    },
    enabled: !!userId,
  })
  const unreadQuery = useQuery({
    queryKey: unreadKey,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("receiver_id", userId)
        .eq("is_read", false)
      if (error) throw error
      return count ?? 0
    },
    enabled: !!userId,
  })
  const notifications = listQuery.data ?? []
  const unreadCount = unreadQuery.data ?? 0

  useEffect(() => {
    if (!userId) return
    // 새 알림·재연결: 목록과 수를 다시 받는다 (보낸 사람 이름·사진도 목록 조회가 같이 가져옴)
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
    let joined = false

    // 실시간 알림 구독
    const channel = supabase
      // 고유 이름: 데스크톱·모바일 쪽이 교체될 때 닫히는 중인 같은 이름 채널을 돌려받아 구독이 죽는 것을 방지
      .channel(`notifications:${userId}:${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `receiver_id=eq.${userId}`,
        },
        refresh
      )
      // 끊겼다 다시 붙으면(화면 껐다 켬 등) 그 사이 온 알림을 받는다. 처음 붙을 때는 방금 받았으니 건너뜀
      .subscribe((status) => {
        if (status !== "SUBSCRIBED") return
        if (joined) refresh()
        joined = true
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [userId, queryClient])

  const markAsRead = async (id?: string) => {
    if (!userId) return

    let query = supabase.from("notifications").update({ is_read: true })

    if (id) {
      query = query.eq("id", id)
    } else {
      query = query.eq("receiver_id", userId).eq("is_read", false)
    }

    const { error } = await query

    if (error) {
      console.error("Failed to mark as read:", error)
      return
    }

    // 바로 보이게 고치고, 그사이 받던 조회가 옛 값으로 덮지 않게 서버 값으로 다시 받는다
    queryClient.setQueryData<Notification[]>(listKey, prev => prev?.map(n => (!id || n.id === id ? { ...n, is_read: true } : n)))
    queryClient.setQueryData<number>(unreadKey, prev => (id ? Math.max(0, (prev ?? 0) - 1) : 0))
    queryClient.invalidateQueries({ queryKey: ['notifications', userId] })
  }

  const handleNotifClick = async (n: Notification) => {
    if (!n.is_read) markAsRead(n.id) // 이미 읽은 알림은 요청도, 수 빼기도 하지 않음
    setIsOpen(false)
    
    if (n.post_id) {
      // 1. 포스트의 도시로 이동 (posts.city_id와 cities 사이에 FK가 없어 join 대신 스토어 도시 목록에서 찾음)
      const { data: postData, error } = await supabase
        .from('posts')
        .select('city_id')
        .eq('id', n.post_id)
        .maybeSingle()
      // 못 가져오면 사이드바를 빈 채로 열지 않고 알린다
      if (error || !postData) {
        toast.error(error ? "글을 불러오지 못했어요" : "삭제된 글이에요")
        return
      }

      const { cities, selectedCity, setSelectedCity } = useStore.getState()
      const city = cities.find(c => c.name.toLowerCase() === postData.city_id)
      if (city && selectedCity?.name !== city.name) {
        setSelectedCity(city)
      }

      setNavigationTarget({ 
        postId: n.post_id, 
        commentId: n.comment_id || undefined 
      })
    } else if (n.type === 'friend_request') {
      const store = useStore.getState()
      store.setActiveTab('friends')
      store.setNavigationTarget(null) // 기존 포스트 타겟 초기화
      // 친구 요청은 Terminal(ChatSidebar)에 있으므로 커뮤니티 사이드바는 닫고 터미널을 엽니다.
      useStore.setState({ isChatOpen: true, isSidebarOpen: false })
    }
  }

  return (
    <div className="relative">
      {/* Trigger Button */}
      <button 
        onClick={() => setIsOpen(!isOpen)}
        aria-label={unreadCount > 0 ? `알림 (안 읽음 ${unreadCount})` : "알림"}
        className="relative p-2 hover:bg-white/10 rounded-full transition-colors group"
      >
        <Bell className={`w-6 h-6 ${unreadCount > 0 ? 'text-cyan-400 animate-bounce' : 'text-white/60'}`} />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 w-4 h-4 bg-red-500 text-white text-[10px] font-bold flex items-center justify-center rounded-full border-2 border-slate-900">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* 안 읽은 알림 수가 바뀌면 스크린리더가 읽어 줌 */}
      <span role="status" className="sr-only">
        {unreadCount > 0 ? `안 읽은 알림 ${unreadCount}개` : ""}
      </span>

      {/* Notification List Panel */}
      <AnimatePresence>
        {isOpen && (
          <>
            {/* Backdrop for mobile/easy close */}
            <div 
              className="fixed inset-0 z-40" 
              onClick={() => setIsOpen(false)} 
            />
            
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.95 }}
              className="absolute right-0 mt-3 w-80 bg-slate-900/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl z-50 overflow-hidden"
            >
              <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/5">
                <h3 className="font-bold text-sm tracking-widest uppercase text-cyan-400">Tactical Logs</h3>
                <div className="flex gap-2">
                  <button 
                    onClick={() => markAsRead()}
                    className="text-[10px] text-white/40 hover:text-white uppercase tracking-tighter"
                  >
                    Clear All
                  </button>
                  <button aria-label="알림 닫기" onClick={() => setIsOpen(false)}>
                    <X className="w-4 h-4 text-white/40 hover:text-white" />
                  </button>
                </div>
              </div>

              <div className="max-h-[400px] overflow-y-auto no-scrollbar">
                {listQuery.isError ? (
                  <ErrorState message="알림을 불러오지 못했어요" onRetry={() => listQuery.refetch()} />
                ) : notifications.length === 0 ? (
                  <div className="p-8 text-center">
                    <p className="text-xs text-white/20 italic">No incoming signals detected.</p>
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div 
                      key={n.id}
                      onClick={() => handleNotifClick(n)}
                      className={`p-4 border-b border-white/5 cursor-pointer transition-colors hover:bg-white/5 flex gap-3 relative ${!n.is_read ? 'bg-cyan-500/5' : ''}`}
                    >
                      <div className="relative">
                        <img
                          alt=""
                          src={avatarSrc(n.sender_profile?.avatar_url, n.sender_id)} 
                          className="w-10 h-10 rounded-full border border-white/10"
                        />
                        <div className="absolute -bottom-1 -right-1 bg-slate-900 rounded-full p-1 border border-white/10">
                          {n.type === 'like' ? (
                            <Heart className="w-3 h-3 text-red-500 fill-red-500" />
                          ) : n.type === 'comment' ? (
                            <MessageCircle className="w-3 h-3 text-cyan-400 fill-cyan-400" />
                          ) : n.type === 'reply' ? (
                            <Reply className="w-3 h-3 text-emerald-400" />
                          ) : n.type === 'mention' ? (
                            <AtSign className="w-3 h-3 text-amber-400" />
                          ) : (
                            <UserPlus className="w-3 h-3 text-indigo-400 fill-indigo-400" />
                          )}
                        </div>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-white/80 leading-snug">
                          <span className="font-bold text-white">{n.sender_profile?.username || 'Somebody'}</span>
                          <span>님이</span>
                          {n.type === 'like' ? <span> 게시글을 좋아합니다.</span> : 
                           n.type === 'comment' ? <span> 댓글을 남겼습니다.</span> : 
                           n.type === 'reply' ? <span> 내 댓글에 답글을 남겼습니다.</span> : 
                           n.type === 'mention' ? <span> 댓글에서 나를 언급했습니다.</span> : 
                           <span> 친구 요청을 보냈습니다.</span>}
                        </p>
                        <p className="text-[10px] text-white/30 mt-1 font-mono">
                          {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: ko })}
                        </p>
                      </div>
                      {!n.is_read && (
                        <Circle className="w-2 h-2 text-cyan-500 fill-cyan-500 absolute top-4 right-4" />
                      )}
                    </div>
                  ))
                )}
              </div>
              
              <div className="p-3 bg-white/5 text-center text-[10px] text-white/20 font-mono tracking-widest border-t border-white/10">
                END OF SIGNAL LOG
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  )
}
