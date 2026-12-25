import { Loader2, FileText, MapPin } from "lucide-react"
import { useInfinitePosts } from "@/hooks/useInfinitePosts"
import PostCard from "./PostCard"
import { useT } from "@/store/useLocale"

// 프로필 창 'activity' 탭: 이 사람이 쓴 글 목록
export default function UserProfileActivityTab({ userId }: { userId: string }) {
  const t = useT()
  return (
    <div className="space-y-4">
       <div className="flex items-center gap-2 mb-4 px-1">
          <FileText className="w-4 h-4 text-cyan-400" />
          <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">{t.social.posts}</h3>
       </div>
       {/* MyActivityList 대신 간단한 유저 게시글 리스트 컴포넌트 필요할 수 있음 */}
       <ActivityWrapper userId={userId} />
    </div>
  )
}

function ActivityWrapper({ userId }: { userId: string }) {
   const t = useT()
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
   if (status === 'error') return <p className="text-xs text-white/60">{t.social.postsLoadFailed}</p>

   const posts = data.pages.flat()
   if (posts.length === 0) return <p className="text-xs text-white/50 italic">{t.social.noPosts}</p>

   return (
     <div className="space-y-4">
        {posts.map(post => (
          <div key={post.id} className="w-full">
             <PostCard 
                post={post} 
                typeIcon={MapPin} 
                typeLabel={t.social.postLabel}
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
            {isFetchingNextPage ? <Loader2 className="w-4 h-4 animate-spin" /> : t.common.more}
          </button>
        )}
     </div>
   )
}
