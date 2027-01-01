import { useState, useEffect, useRef } from "react"
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query"
import { Bell, Heart, MessageCircle, X, Circle, UserPlus, Reply, AtSign, ShieldAlert } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { useStore } from "@/store/useStore"
import { toast } from "sonner"
import { formatDistanceToNow } from "date-fns"
import { enUS, ko } from "date-fns/locale"
import { avatarSrc } from "@/utils/media"
import ErrorState from "@/components/common/ErrorState"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useLocale, useT } from "@/store/useLocale"
import { CONTACT } from "@/components/dashboard/SuspensionNotice"

interface Notification {
  id: string
  created_at: string
  type: 'like' | 'comment' | 'friend_request' | 'reply' | 'mention' | 'moderation'
  is_read: boolean
  post_id?: string | null
  comment_id?: string | null
  // 운영 처리 알림(moderation)은 보낸 사람이 없고 detail에 무엇을 했는지 (DB 검사로 정해진 값만)
  detail?: ModerationDetail | null
  sender_id: string | null
  sender_profile: {
    username: string
    avatar_url: string
  } | null
}

type ModerationDetail = 'post' | 'comment' | 'city_message' | 'direct_message' | 'city' | 'profile' | 'nickname' | 'profile_nickname' | 'suspended'
// 설정에서 볼 것이 있는 운영 알림 (내 프로필·정지 안내) — 누르면 설정을 연다. 지운 글·댓글 등은 갈 곳이 없음
const OPENS_SETTINGS: (ModerationDetail | null | undefined)[] = ['profile', 'nickname', 'profile_nickname', 'suspended']

const PAGE_SIZE = 20

export default function NotificationCenter() {
  const userId = useAuth((state) => state.user?.id)
  const queryClient = useQueryClient()
  const setNavigationTarget = useStore(state => state.setNavigationTarget)
  const t = useT()
  const locale = useLocale((s) => s.locale)
  const triggerRef = useRef<HTMLButtonElement>(null)
  // 열린 동안 패널 자리 (null이면 닫힘): 벨 바로 아래, 오른쪽 끝을 벨에 맞춤. 창은 body로 뜨므로 열 때 잰다
  // shortcut: 열려 있는 동안 화면 크기가 바뀌어도(회전) 자리를 다시 재지 않음, 어긋난다는 말이 나오면 resize에 다시 재기
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const open = () => {
    const r = triggerRef.current!.getBoundingClientRect()
    setAnchor({ top: r.bottom + 12, right: document.documentElement.clientWidth - r.right })
  }
  const close = () => setAnchor(null)

  // 목록(최근 20개씩 더 보기)과 안 읽음 수(전체)를 따로 센다. 캐시라 화면 폭이 바뀌어 다시 마운트돼도 0으로 깜빡이지 않음
  // shortcut: 더 보기마다 처음부터 limit만큼 다시 받음(실시간 갱신도 같이 맞춰짐), 알림이 수백 개씩 쌓이면 커서 페이지로
  const [limit, setLimit] = useState(PAGE_SIZE)
  const listKey = ['notifications', userId, 'list', limit]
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
        .eq("receiver_id", userId!)
        .order("created_at", { ascending: false })
        .limit(limit + 1) // 하나 더 받아 더 있는지 안다
      if (error) throw error
      return (data ?? []) as Notification[]
    },
    enabled: !!userId,
    placeholderData: keepPreviousData, // 더 보기 동안 받아 둔 목록을 그대로 보여 줌
  })
  const unreadQuery = useQuery({
    queryKey: unreadKey,
    queryFn: async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("receiver_id", userId!)
        .eq("is_read", false)
      if (error) throw error
      return count ?? 0
    },
    enabled: !!userId,
  })
  const notifications = (listQuery.data ?? []).slice(0, limit)
  const hasMore = (listQuery.data?.length ?? 0) > limit
  const unreadCount = unreadQuery.data ?? 0

  useEffect(() => {
    if (!userId) return
    // 새 알림·재연결: 목록과 수를 다시 받는다 (보낸 사람 이름·사진도 목록 조회가 같이 가져옴)
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications', userId] })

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
      // 붙을 때마다 다시 받는다: 재연결(화면 껐다 켬 등) 사이, 처음 조회(또는 캐시)와 구독 사이에 온 알림이 빠지지 않게
      .subscribe((status) => {
        if (status === "SUBSCRIBED") refresh()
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
    close()
    
    if (n.post_id) {
      // 1. 포스트의 도시로 이동 (posts.city_id와 cities 사이에 FK가 없어 join 대신 스토어 도시 목록에서 찾음)
      const { data: postData, error } = await supabase
        .from('posts')
        .select('city_id')
        .eq('id', n.post_id)
        .maybeSingle()
      // 못 가져오면 사이드바를 빈 채로 열지 않고 알린다
      if (error || !postData) {
        toast.error(error ? t.social.postLoadFailed : t.social.postDeleted)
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
    } else if (n.type === 'moderation') {
      if (OPENS_SETTINGS.includes(n.detail)) useStore.getState().openSettings()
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
        ref={triggerRef}
        onClick={open}
        aria-label={unreadCount > 0 ? t.social.notificationsUnread(unreadCount) : t.social.notifications}
        className="relative p-2 hover:bg-white/10 rounded-full transition-colors group"
      >
        <Bell className={`w-6 h-6 ${unreadCount > 0 ? 'text-cyan-400 animate-bounce' : 'text-white/60'}`} />
        {unreadCount > 0 && (
          <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[11px] leading-none font-bold flex items-center justify-center rounded-full border-2 border-slate-900">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* 안 읽은 알림 수가 바뀌면 스크린리더가 읽어 줌 */}
      <span role="status" className="sr-only">
        {unreadCount > 0 ? t.social.unreadNotifications(unreadCount) : ""}
      </span>

      {/* Notification List Panel — 바깥(투명 배경)을 누르면 닫힘 */}
      {anchor && (
        <Dialog
          onClose={close}
          seeThrough
          overlayClassName="p-0 bg-transparent backdrop-blur-none"
          className="fixed w-80 bg-slate-900/95 backdrop-blur-xl border border-white/10 rounded-2xl shadow-2xl overflow-hidden"
          style={anchor}
        >
          <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/5">
            <DialogTitle className="font-bold text-sm tracking-widest uppercase text-cyan-400">{t.social.notifications}</DialogTitle>
            <div className="-my-2 -mr-2 flex items-center">
              <button 
                onClick={() => markAsRead()}
                className="p-2 text-[11px] text-white/60 hover:text-white uppercase tracking-tighter"
              >
                {t.social.markAllRead}
              </button>
              <button aria-label={t.social.closeNotifications} onClick={close} className="p-2">
                <X className="w-4 h-4 text-white/40 hover:text-white" />
              </button>
            </div>
          </div>

          <div className="max-h-[400px] overflow-y-auto no-scrollbar">
            {listQuery.isError ? (
              <ErrorState message={t.social.notificationsLoadFailed} onRetry={() => listQuery.refetch()} />
            ) : notifications.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-xs text-white/50 italic">{t.social.noNotifications}</p>
              </div>
            ) : (
              notifications.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  onClick={() => handleNotifClick(n)}
                  className={`w-full text-left p-4 border-b border-white/5 transition-colors hover:bg-white/5 focus-visible:outline-none focus-visible:bg-white/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-500/50 flex gap-3 relative ${!n.is_read ? 'bg-cyan-500/5' : ''}`}
                >
                  {n.type === 'moderation' ? (
                    <span className="shrink-0 w-10 h-10 rounded-full border border-amber-400/30 bg-amber-400/10 flex items-center justify-center">
                      <ShieldAlert aria-hidden="true" className="w-5 h-5 text-amber-400" />
                    </span>
                  ) : (
                  <span className="relative shrink-0">
                    <img
                      alt=""
                      src={avatarSrc(n.sender_profile?.avatar_url, n.sender_id)} 
                      className="w-10 h-10 rounded-full border border-white/10"
                    />
                    <span className="absolute -bottom-1 -right-1 bg-slate-900 rounded-full p-1 border border-white/10">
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
                    </span>
                  </span>
                  )}
                  <span className="flex-1 min-w-0 pr-3">{/* 오른쪽 위 안 읽음 점과 글자가 겹치지 않게 */}
                    {n.type === 'moderation' ? (
                      <>
                        <span className="block text-xs text-white/80 leading-snug">
                          <span className="font-bold text-white">{t.social.moderationFrom}</span>
                          <span>{n.detail && t.social.moderationText[n.detail]}</span>
                        </span>
                        <span className="block text-[11px] text-white/50 mt-1">{t.social.moderationAppeal(CONTACT)}</span>
                      </>
                    ) : (
                    <span className="block text-xs text-white/80 leading-snug">
                      <span className="font-bold text-white">{n.sender_profile?.username || t.social.someone}</span>
                      <span>{t.social.notificationText[n.type] ?? t.social.notificationText.friend_request}</span>
                    </span>
                    )}
                    <span className="block text-[11px] text-white/50 mt-1 font-mono">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: locale === 'en' ? enUS : ko })}
                    </span>
                  </span>
                  {!n.is_read && (
                    <>
                      <Circle aria-hidden="true" className="w-2 h-2 text-cyan-500 fill-cyan-500 absolute top-4 right-4" />
                      <span className="sr-only">{t.social.unread}</span>
                    </>
                  )}
                </button>
              ))
            )}
            {hasMore && (
              <button onClick={() => setLimit((n) => n + PAGE_SIZE)} className="w-full p-3 text-xs text-white/60 hover:text-cyan-400 hover:bg-white/5">
                {t.common.more}
              </button>
            )}
          </div>
        
          {!hasMore && notifications.length > 0 && (
            <div className="p-3 bg-white/5 text-center text-[11px] text-white/50 font-mono tracking-widest border-t border-white/10">
              {t.social.endOfNotifications}
            </div>
          )}
        </Dialog>
      )}
    </div>
  )
}
