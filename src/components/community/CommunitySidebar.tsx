import { useState, useEffect } from "react"
import { X, MapPin, Globe, Plus, Loader2, MessageSquare, Search, RefreshCw, Trophy } from "lucide-react"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useStore } from "@/store/useStore"
import { useAuth } from "@/store/useAuth"
import { useInView } from "react-intersection-observer"
import { useInfinitePosts, usePostById } from "@/hooks/useInfinitePosts"
import { toast } from "sonner"
import PostCard from "./PostCard"
import WritePostForm from "./WritePostForm"
import UserSearchList from "./UserSearchList"
import { useQueryClient } from "@tanstack/react-query"
import PullToRefresh from "./PullToRefresh"
import LeaderboardModal from "./LeaderboardModal"
import ErrorState from "../common/ErrorState"
import { useDebounce } from "@/hooks/useDebounce"
import { postCategory } from "@/constants/categories"
import { cityLabel } from "@/utils/cityNames"
import { getT, useNameLocale, useT } from "@/store/useLocale"

// 해시태그 값이라 번역하지 않는다 (누르면 이 글자로 글을 거름)
export default function CommunitySidebar() {
  useNameLocale() // 화면 언어를 바꾸면 도시 이름을 다시 그림
  const t = useT()
  const tabs = [
    { id: "all", label: t.feed.tabAll },
    { id: "experience", label: t.feed.category.experience },
    { id: "restaurant", label: t.feed.category.restaurant },
    { id: "cafe", label: t.feed.category.cafe },
    { id: "tip", label: t.feed.category.tip },
    { id: "users", label: t.feed.tabUsers },
  ]
  const selectedCity = useStore((state) => state.selectedCity)
  const isSidebarOpen = useStore((state) => state.isSidebarOpen)
  const closeSidebar = useStore((state) => state.closeSidebar)
  const [activeTab, setActiveTab] = useState("all")
  const [isWriting, setIsWriting] = useState(false)
  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState(false)
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  const isChatOpen = useStore((state) => state.isChatOpen)
  const toggleChat = useStore((state) => state.toggleChat)
  const isMobile = useMediaQuery("(max-width: 767px)")
  const queryClient = useQueryClient()
  const [isRefreshing, setIsRefreshing] = useState(false)
  
  const { ref, inView } = useInView()
  
  // Search Debounce (300ms)
  const debouncedSearchQuery = useDebounce(searchQuery, 300)

  const cityId = selectedCity?.name?.toLowerCase()
  // 모든 도시: 도시 구분 없이 최신순 (글이 없는 도시도 빈 화면이 안 되게, todo2 D-42). 다른 도시를 고르면 그 도시로 돌아감
  const [allCities, setAllCities] = useState(false)
  const [prevCityId, setPrevCityId] = useState(cityId)
  if (cityId !== prevCityId) {
    setPrevCityId(cityId)
    setAllCities(false)
  }
  const showAll = allCities || !cityId
  const { 
    data, 
    fetchNextPage, 
    hasNextPage, 
    isFetchingNextPage, 
    isFetchNextPageError,
    status,
    refetch
  } = useInfinitePosts({ 
    category: activeTab, 
    cityId: showAll ? undefined : cityId,
    excludeTestAccounts: showAll,
    // 모든 도시는 추천순(검색·태그는 최신순 그대로). 한 도시 피드는 글이 적어 최신순
    recommended: showAll && !selectedTag && !debouncedSearchQuery,
    viewCity: cityId,
    hashtag: selectedTag,
    searchQuery: debouncedSearchQuery
  })

  const navigationTarget = useStore((state) => state.navigationTarget)
  const [prevNavTarget, setPrevNavTarget] = useState(navigationTarget)
  // 알림으로 간 글 id는 여기 따로 둔다: 스토어의 이동 대상은 이동·강조가 끝나면 지워지지만(PostCard) 위에 붙인 글은 남아야 함
  const [targetId, setTargetId] = useState(navigationTarget?.postId)
  // 계정이 바뀌면(로그아웃 포함) 앞사람이 알림으로 간 글을 위에 남기지 않는다
  const userId = useAuth((state) => state.user?.id)
  const [prevUserId, setPrevUserId] = useState(userId)
  if (userId !== prevUserId) {
    setPrevUserId(userId)
    setTargetId(undefined)
  }
  // 네비게이션 발생 시 필터 초기화 (effect 대신 렌더 단계 조정 패턴)
  if (navigationTarget !== prevNavTarget) {
    setPrevNavTarget(navigationTarget)
    if (navigationTarget) {
      setAllCities(false)
      setActiveTab("all")
      setSelectedTag(null)
      setSearchQuery("")
      setTargetId(navigationTarget.postId)
    }
  }

  useEffect(() => {
    if (inView && hasNextPage) {
      fetchNextPage()
    }
  }, [inView, hasNextPage, fetchNextPage])

  const posts = data?.pages.flatMap((page) => page) || []

  // 알림으로 간 글이 불러온 목록(최신 10개씩)에 없으면 id로 가져와 목록 위에 붙인다
  const isPlainFeed = activeTab === "all" && !selectedTag && !debouncedSearchQuery
  const { data: targetPost, isError: isTargetError } = usePostById(
    targetId,
    isPlainFeed && status === "success" && !posts.some((p) => p.id === targetId)
  )
  // 한 번 붙인 글은 스크롤로 목록에 들어와도 위에 그대로 둔다 (자리가 바뀌며 화면이 튀지 않게)
  const pinnedPost = isPlainFeed && targetPost?.city_id === cityId ? targetPost : null
  const listPosts = pinnedPost ? posts.filter((p) => p.id !== pinnedPost.id) : posts

  useEffect(() => {
    if (isTargetError) toast.error(getT().feed.postLoadFailed)
  }, [isTargetError])

  // 검색·태그·카테고리로 걸렀는데 없으면 '첫 글을 써 달라' 대신 걸러서 없다고 알려 준다
  const emptyMessage = debouncedSearchQuery
    ? t.feed.emptySearch(debouncedSearchQuery)
    : selectedTag
      ? t.feed.emptyTag(selectedTag)
      : activeTab !== "all"
        ? t.feed.emptyCategory(tabs.find((tab) => tab.id === activeTab)?.label ?? "")
        : null

  const cities = useStore((state) => state.cities)
  const renderPost = (post: (typeof posts)[number]) => {
    const { icon, label } = postCategory(post.category)
    // 모든 도시에서는 어느 도시 글인지 보여 줌 (city_id는 도시 이름 소문자)
    const city = showAll && post.city_id ? cities.find((c) => c.name.toLowerCase() === post.city_id) : undefined

    return (
      <PostCard 
        key={post.id} 
        post={post} 
        typeIcon={icon} 
        typeLabel={label} 
        onTagClick={setSelectedTag}
        cityName={showAll ? (city ? cityLabel(city) : post.city_id ?? undefined) : undefined}
      />
    )
  }

  return (
    <div
      // 닫히면 화면 밖으로 밀기만 해서, Tab·스크린 리더가 안 보이는 검색창·버튼으로 가지 않게 (A11Y-03)
      inert={!isSidebarOpen}
      className={`fixed top-0 right-0 h-full w-full md:w-96 flex flex-col bg-slate-900 md:bg-slate-900/95 border-l border-white/10 z-50 transform transition-transform duration-300 ease-out ${
        isSidebarOpen ? "translate-x-0" : "translate-x-full"
      } ${isMobile ? 'pb-[80px]' : ''}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-white/10">
        {selectedCity ? (
          <>
            <h2 className="sr-only">{showAll ? t.feed.allCities : cityLabel(selectedCity)}</h2>
            <div role="group" aria-label={t.feed.feedScope} className="flex min-w-0 items-center gap-0.5 rounded-lg bg-white/5 p-0.5">
              {[
                { all: false, icon: MapPin, label: cityLabel(selectedCity) },
                { all: true, icon: Globe, label: t.feed.allCities },
              ].map(({ all, icon: Icon, label }) => (
                <button
                  key={label}
                  onClick={() => setAllCities(all)}
                  aria-pressed={allCities === all}
                  title={label} // 긴 도시 이름은 잘려 보여서 마우스를 올리면 전체
                  className={`flex min-w-0 items-center gap-1 rounded-md px-2 py-1.5 text-sm font-semibold transition-colors ${
                    allCities === all ? "bg-cyan-500/20 text-cyan-300" : "text-white/60 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className={all ? "whitespace-nowrap" : "truncate"}>{label}</span>
                </button>
              ))}
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2">
            <Globe className="w-5 h-5 text-cyan-400" />
            <h2 className="text-lg font-bold text-white">{t.feed.allCities}</h2>
          </div>
        )}
        {/* 컴퓨터는 새로고침까지 단추 5개라 도시 이름이 잘리지 않게 여백을 줄임 */}
        <div className="flex shrink-0 items-center gap-1 md:[&>button]:p-1.5">
          <button 
            onClick={() => setIsLeaderboardOpen(true)}
            className="p-2 hover:bg-white/10 rounded-lg transition-colors text-yellow-400 group relative"
            title={t.feed.leaderboard}
          >
            <Trophy className="w-5 h-5 group-hover:drop-shadow-[0_0_8px_rgba(250,204,21,0.5)] transition-all" />
          </button>

          <button 
            onClick={() => setIsWriting(true)} 
            className="p-2 hover:bg-white/10 rounded-lg transition-colors text-cyan-400"
            title={t.feed.newPost}
          >
            <Plus className="w-5 h-5" />
          </button>
          
          {/* Desktop Refresh Button */}
          {!isMobile && (
            <button 
              onClick={async () => {
                setIsRefreshing(true)
                await queryClient.refetchQueries({ queryKey: ["posts"] })
                setTimeout(() => setIsRefreshing(false), 500)
              }} 
              className="p-2 hover:bg-white/10 rounded-lg transition-colors text-cyan-400"
              title={t.feed.refresh}
              disabled={isRefreshing}
            >
              <RefreshCw className={`w-5 h-5 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
          )}
          <button 
            onClick={toggleChat} 
            className={`p-2 rounded-lg transition-colors  ${
              isChatOpen ? "bg-cyan-500/20 text-cyan-400 " : "hover:bg-white/10 text-cyan-400/80 hover:text-cyan-400 "
            }`}
            title={t.feed.liveChat}
          >
            <MessageSquare className="w-5 h-5 " />
          </button>
        <button
          aria-label={t.common.close}
          onClick={closeSidebar}
          className="p-2 hover:bg-white/10 rounded-lg transition-colors"
        >
          <X className="w-5 h-5 text-white/70" />
        </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="p-3 border-b border-white/5 bg-white/5">
        <div className="relative group">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30 group-focus-within:text-cyan-400 transition-colors" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.feed.searchPlaceholder}
            className="w-full bg-black/20 border border-white/10 rounded-xl py-2 pl-10 pr-10 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 transition-all placeholder:text-white/50"
          />
          {searchQuery && (
            <button
              aria-label={t.feed.clearSearch}
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-white/10 rounded-full transition-colors"
            >
              <X className="w-3 h-3 text-white/40" />
            </button>
          )}
        </div>
        
        {/* Popular Tags Suggestion */}
        <div className="flex flex-wrap gap-1.5 mt-2">
          {t.feed.popularTags.map(tag => (
            <button
              key={tag}
              onClick={() => setSelectedTag(tag)}
              className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/5 text-white/60 hover:text-cyan-400 hover:border-cyan-500/30 hover:bg-cyan-500/5 transition-all"
            >
              #{tag}
            </button>
          ))}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-white/10">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            // 피드 탭만 바꾼다 (예전엔 채팅창 탭까지 친구·도시로 바꿨음, UX-13)
            onClick={() => setActiveTab(tab.id)}
            aria-pressed={activeTab === tab.id}
            className={`flex-1 py-3 text-sm font-medium text-white/70 hover:text-white hover:bg-white/5 transition-colors ${
              activeTab === tab.id ? "text-cyan-400 border-b-2 border-cyan-400 bg-white/5" 
              : "text-white/70 hover:text-white hover:bg-white/5"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tag Badge */}
      {selectedTag && (
        <div className="px-4 py-2 bg-cyan-500/10 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-cyan-400">{t.feed.tagFilter}</span>
            <span className="px-2 py-0.5 bg-cyan-500 text-white text-xs font-bold rounded-full">
              #{selectedTag}
            </span>
          </div>
          <button 
            onClick={() => setSelectedTag(null)}
            className="text-xs text-white/60 hover:text-white transition-colors"
          >
            {t.feed.clearFilter}
          </button>
        </div>
      )}

      {/* Content Area */}
      <PullToRefresh 
        onRefresh={async () => {
          await queryClient.refetchQueries({ queryKey: ["posts"] })
        }}
        // 헤더·검색·탭 아래 남은 높이를 다 쓴다 (고정 픽셀 calc는 헤더 높이가 바뀌면 화면 밖으로 넘쳐 무한 스크롤이 멈췄음)
        className="flex-1 min-h-0"
        disabled={!isMobile}
      >
        <div className="p-4 space-y-4">
          {activeTab === "users" ? (
            <UserSearchList searchQuery={debouncedSearchQuery} />
          ) : status === 'pending' ? (
            <div className="flex flex-col items-center justify-center h-40 text-white/50 gap-3">
              <Loader2 className="w-8 h-8 animate-spin" />
              <p className="text-sm">{t.feed.loadingPosts}</p>
            </div>
          ) : posts.length > 0 ? (
            <>
              {pinnedPost && renderPost(pinnedPost)}
              {listPosts.map(renderPost)}
              {isFetchNextPageError ? (
                <ErrorState message={t.feed.morePostsFailed} onRetry={() => fetchNextPage()} />
              ) : (
                // Infinite Scroll Trigger
                <div ref={ref} className="h-10 flex justify-center items-center">
                  {isFetchingNextPage && <Loader2 className="w-6 h-6 animate-spin text-cyan-500" />}
                </div>
              )}
            </>
          ) : status === 'error' ? (
            // 조회 실패를 '글 없음'으로 보이지 않게
            <ErrorState message={t.feed.postsLoadFailed} onRetry={() => refetch()} />
          ) : (
            <div className="flex flex-col items-center justify-center h-40 text-white/50 text-center px-6">
              <p className="text-sm">
                {emptyMessage ?? <>{t.feed.emptyFeed}<br/>{t.feed.emptyFeedHint}</>}
              </p>
            </div>
          )}
        </div>
      </PullToRefresh>
      {isWriting && (
        <WritePostForm
          onClose={() => setIsWriting(false)}
          onPostCreate={() => queryClient.invalidateQueries({ queryKey: ["posts"] })}
        />
      )}
      <LeaderboardModal isOpen={isLeaderboardOpen} onClose={() => setIsLeaderboardOpen(false)} />
    </div>
  )
}
