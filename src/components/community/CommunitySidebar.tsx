import { useCallback, useEffect, useState } from "react"
import { X, MapPin, Globe, Plus, Loader2, Search, RefreshCw, Trophy } from "lucide-react"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useStore } from "@/store/useStore"
import LeaderboardModal from "./LeaderboardModal"
import { useAuth } from "@/store/useAuth"
import { useInView } from "react-intersection-observer"
import { useInfinitePosts, usePostById } from "@/hooks/useInfinitePosts"
import { toast } from "sonner"
import PostCard from "./PostCard"
import WritePostForm from "./WritePostForm"
import SuggestCityDialog from "@/components/dashboard/SuggestCityDialog"
import { useUnpinnedCity } from "@/hooks/useCitySuggestions"
import UserSearchList from "./UserSearchList"
import { useUserSearch } from "@/hooks/useUserSearch"
import { useQueryClient } from "@tanstack/react-query"
import PullToRefresh from "./PullToRefresh"
import ErrorState from "../common/ErrorState"
import { useDebounce } from "@/hooks/useDebounce"
import { postCategory } from "@/constants/categories"
import { cityLabel } from "@/utils/cityNames"
import { getT, useNameLocale, useT } from "@/store/useLocale"

export default function CommunitySidebar() {
  useNameLocale() // 화면 언어를 바꾸면 도시 이름을 다시 그림
  const t = useT()
  const selectedCity = useStore((state) => state.selectedCity)
  const isSidebarOpen = useStore((state) => state.isSidebarOpen)
  const closeSidebar = useStore((state) => state.closeSidebar)
  const [isWriting, setIsWriting] = useState(false)
  const [isRanking, setIsRanking] = useState(false)
  const unpinned = useUnpinnedCity() // 핀이 없는 곳에는 글 대신 건의 창
  const [selectedTag, setSelectedTag] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState("")
  // 검색 화면: 검색창에 들어오면 켜지고(글자를 치기 전엔 추천 게시물) X·Esc나 도시·범위·태그를 고르면 꺼짐
  const [isSearching, setIsSearching] = useState(false)
  const closeSearch = useCallback(() => {
    setIsSearching(false)
    setSearchQuery("")
  }, [])
  const isMobile = useMediaQuery("(max-width: 767px)")
  const queryClient = useQueryClient()
  const [isRefreshing, setIsRefreshing] = useState(false)
  
  const { ref, inView } = useInView()
  
  // Search Debounce (300ms)
  const debouncedSearchQuery = useDebounce(searchQuery, 300)
  const query = searchQuery.trim() ? debouncedSearchQuery.trim() : "" // 지우면 기다리지 않고 바로

  const cityId = selectedCity?.name?.toLowerCase()
  // 모든 도시: 도시 구분 없이 최신순 (글이 없는 도시도 빈 화면이 안 되게, todo2 D-42). 다른 도시를 고르면 그 도시로 돌아감
  const [allCities, setAllCities] = useState(false)
  const [prevCityId, setPrevCityId] = useState(cityId)
  if (cityId !== prevCityId) {
    setPrevCityId(cityId)
    setAllCities(false)
    closeSearch()
  }
  // 글자를 칠 때마다 카드(memo)를 다시 그리지 않게 같은 함수로
  const onTagClick = useCallback((tag: string) => {
    if (isSearching) setAllCities(true) // 검색 결과는 모든 도시 글이라, 한 도시로 거르면 누른 글이 사라짐
    closeSearch()
    setSelectedTag(tag)
  }, [isSearching, closeSearch])
  const showAll = allCities || !cityId || isSearching // 검색은 도시 구분 없이
  const { 
    data, 
    fetchNextPage, 
    hasNextPage, 
    isFetchingNextPage, 
    isFetchNextPageError,
    status,
    refetch
  } = useInfinitePosts({ 
    category: "all", 
    cityId: showAll ? undefined : cityId,
    excludeTestAccounts: showAll,
    // 모든 도시·검색은 추천순(태그는 최신순 그대로). 한 도시 피드는 글이 적어 최신순
    recommended: showAll && !selectedTag,
    viewCity: cityId,
    hashtag: selectedTag,
    searchQuery: query
  })
  const { data: people } = useUserSearch(query)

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
      setSelectedTag(null)
      closeSearch()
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
  const isPlainFeed = !selectedTag && !isSearching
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

  // 검색·태그로 걸렀는데 없으면 '첫 글을 써 달라' 대신 걸러서 없다고 알려 준다
  const emptyMessage = query ? t.feed.emptySearch(query) : selectedTag ? t.feed.emptyTag(selectedTag) : null
  const matched = listPosts.filter((p) => !p.similar_post)
  const similar = listPosts.filter((p) => p.similar_post)
  const heading = (text: string) => <h3 className="text-sm font-semibold text-white/70">{text}</h3>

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
        onTagClick={onTagClick}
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
      <div className="flex items-center justify-between gap-3 p-4 border-b border-white/10">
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
                  onClick={() => {
                    setAllCities(all)
                    closeSearch()
                  }}
                  aria-pressed={showAll === all}
                  title={label} // 긴 도시 이름은 잘려 보여서 마우스를 올리면 전체
                  // '모든 도시'는 줄지 않고(전에는 같이 줄어 글자가 오른쪽 단추 위로 넘침) 자리가 모자라면 도시 이름만 말줄임
                  className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-sm font-semibold transition-colors ${all ? "shrink-0" : "min-w-0"} ${
                    showAll === all ? "bg-cyan-500/20 text-cyan-300" : "text-white/60 hover:bg-white/5 hover:text-white"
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
        {/* 도시 이름이 잘리지 않게 여백을 줄임. 채팅은 위 막대(컴퓨터)·아래 탭(휴대폰)에 늘 있어 여기엔 없음. 리더보드는 프로필의 랭크 카드로 옮김 */}
        <div className="flex shrink-0 items-center gap-1 md:[&>button]:p-1.5">
          <button 
            onClick={() => (userId || unpinned ? setIsWriting(true) : useStore.getState().openLoginModal())}
            className="flex items-center gap-1 p-2 hover:bg-white/10 rounded-lg transition-colors text-cyan-400 text-xs font-bold"
          >
            <Plus className="w-5 h-5" aria-hidden="true" />
            {t.feed.newPost}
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
          aria-label={t.common.close}
          onClick={closeSidebar}
          className="p-2 hover:bg-white/10 rounded-lg transition-colors"
        >
          <X className="w-5 h-5 text-white/70" />
        </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="p-3 border-b border-white/5 bg-white/5 flex items-center gap-2">
        <div className="relative group flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30 group-focus-within:text-cyan-400 transition-colors" />
          <input
            id="feed-search" // 친구 목록의 "친구 찾기"가 여기로 포커스를 보냄
            type="text"
            value={searchQuery}
            onFocus={() => {
              setIsSearching(true)
              setSelectedTag(null)
            }}
            onChange={(e) => {
              setIsSearching(true) // Esc로 닫은 뒤 다시 입력하면
              setSearchQuery(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing) closeSearch()
            }}
            placeholder={t.feed.searchPlaceholder}
            className="w-full bg-black/20 border border-white/10 rounded-xl py-2 pl-10 pr-10 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 transition-all placeholder:text-white/50"
          />
          {isSearching && (
            <button
              aria-label={t.feed.closeSearch}
              onClick={closeSearch}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:bg-white/10 rounded-full transition-colors"
            >
              <X className="w-3 h-3 text-white/40" />
            </button>
          )}
        </div>
        {/* 로그인 전에도 순위를 볼 수 있게 (내 등급 옆 단추는 로그인해야 보임) */}
        <button
          type="button"
          onClick={() => setIsRanking(true)}
          className="shrink-0 flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-bold text-yellow-400 hover:bg-white/10 transition-colors"
        >
          <Trophy className="w-4 h-4" aria-hidden="true" />
          {t.feed.leaderboard}
        </button>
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
          {query && <UserSearchList key={query} searchQuery={query} />}
          {status === 'pending' ? (
            <div className="flex flex-col items-center justify-center h-40 text-white/50 gap-3">
              <Loader2 className="w-8 h-8 animate-spin" />
              <p className="text-sm">{t.feed.loadingPosts}</p>
            </div>
          ) : posts.length > 0 ? (
            <>
              {pinnedPost && renderPost(pinnedPost)}
              {isSearching && matched.length > 0 && heading(query ? t.feed.matchedPosts : t.feed.recommendedPosts)}
              {matched.map(renderPost)}
              {similar.length > 0 && heading(t.feed.similarPosts)}
              {similar.map(renderPost)}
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
          ) : query && people?.length ? null : ( // 사람은 찾았으면 '결과 없음'을 보이지 않음
            <div className="flex flex-col items-center justify-center h-40 text-white/50 text-center px-6">
              <p className="text-sm break-keep">
                {emptyMessage ?? (unpinned && !showAll ? t.dashboard.suggestHint : <>{t.feed.emptyFeed}<br/>{t.feed.emptyFeedHint}</>)}
              </p>
              {/* 휴대폰은 피드가 지도 쪽 건의 버튼을 덮음 */}
              {!emptyMessage && unpinned && !showAll && (
                <button
                  type="button"
                  onClick={() => setIsWriting(true)}
                  className="mt-4 px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-sm font-bold transition-colors"
                >
                  {t.dashboard.suggestTitle}
                </button>
              )}
            </div>
          )}
        </div>
      </PullToRefresh>
      <LeaderboardModal isOpen={isRanking} onClose={() => setIsRanking(false)} />
      {isWriting && unpinned && <SuggestCityDialog city={unpinned} onClose={() => setIsWriting(false)} />}
      {isWriting && !unpinned && (
        <WritePostForm
          onClose={() => setIsWriting(false)}
          onPostCreate={() => queryClient.invalidateQueries({ queryKey: ["posts"] })}
        />
      )}
    </div>
  )
}
