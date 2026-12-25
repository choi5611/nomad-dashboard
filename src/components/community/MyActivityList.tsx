import { useState } from "react"
import { useInfinitePosts } from "@/hooks/useInfinitePosts"
import { useAuth } from "@/store/useAuth"
import PostCard from "./PostCard"
import { Loader2, FileText, Heart } from "lucide-react"
import { postCategory } from "@/constants/categories"
import ErrorState from "../common/ErrorState"
import { useT } from "@/store/useLocale"

export default function MyActivityList() {
  const [activeTab, setActiveTab] = useState<"posts" | "likes">("posts")
  const user = useAuth((state) => state.user)
  const t = useT()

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
    authorId: activeTab === "posts" ? user?.id : undefined,
    likedByUserId: activeTab === "likes" ? user?.id : undefined
  })

  // 더 보기 버튼 클릭 시 실행
  const handleLoadMore = () => {
    if (hasNextPage) {
      fetchNextPage()
    }
  }

  if (!user) return null

  const allPosts = data?.pages.flatMap(page => page) || []

  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div className="flex gap-2 p-1 bg-white/5 rounded-xl border border-white/10">
        <button
          onClick={() => setActiveTab("posts")}
          aria-pressed={activeTab === "posts"}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === "posts" 
              ? "bg-cyan-500 text-white shadow-lg" 
              : "text-white/60 hover:bg-white/5"
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          {t.settings.myPosts}
        </button>
        <button
          onClick={() => setActiveTab("likes")}
          aria-pressed={activeTab === "likes"}
          className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-bold transition-all ${
            activeTab === "likes" 
              ? "bg-pink-500 text-white shadow-lg" 
              : "text-white/60 hover:bg-white/5"
          }`}
        >
          <Heart className="w-3.5 h-3.5" />
          {t.settings.likedPosts}
        </button>
      </div>

      {/* List Container */}
      <div className="space-y-4">
        {status === "pending" ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="w-6 h-6 text-cyan-500 animate-spin" />
          </div>
        ) : allPosts.length === 0 && status === "error" ? (
          // 조회 실패를 '활동 없음'으로 보이지 않게 (BUG-03)
          <ErrorState message={t.settings.activityLoadFailed} onRetry={() => refetch()} />
        ) : allPosts.length === 0 ? (
          <div className="text-center py-10 border border-dashed border-white/10 rounded-2xl">
            <p className="text-sm text-white/50">{t.settings.noActivity}</p>
          </div>
        ) : (
          <>
            <div className="space-y-4 pt-2">
              {allPosts.map((post) => {
                 const { icon, label } = postCategory(post.category)

                 return (
                   <div key={post.id} className="w-full">
                      <PostCard 
                        post={post} 
                        typeIcon={icon}
                        typeLabel={label}
                      />
                   </div>
                 )
              })}
            </div>
            
            {/* Load More Button (다음 페이지가 실패하면 불러온 글은 두고 실패를 알림) */}
            {isFetchNextPageError ? (
              <ErrorState message={t.settings.nextPostsLoadFailed} onRetry={() => fetchNextPage()} />
            ) : hasNextPage && (
              <div className="pt-8 pb-4">
                <button
                  onClick={handleLoadMore}
                  disabled={isFetchingNextPage}
                  className="w-full py-3 bg-white/5 hover:bg-white/10 border border-white/10 rounded-xl text-[11px] font-bold text-white/60 hover:text-cyan-400 transition-all flex items-center justify-center gap-2 group"
                >
                  {isFetchingNextPage ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <span>{t.settings.loadMore}</span>
                      <span aria-hidden="true" className="text-white/10 group-hover:text-cyan-500/30">|</span>
                      <span className="text-[11px] opacity-60">{t.settings.showing(allPosts.length)}</span>
                    </>
                  )}
                </button>
              </div>
            )}
            
            {!hasNextPage && allPosts.length > 0 && (
              <p className="text-center py-4 text-[11px] text-white/50 tracking-widest font-mono">
                {t.settings.endOfPosts}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  )
}
