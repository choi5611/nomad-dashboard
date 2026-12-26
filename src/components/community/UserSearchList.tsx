import { useUserSearch } from "@/hooks/useUserSearch"
import { Loader2, Users, ChevronRight, Search } from "lucide-react"
import { motion, AnimatePresence } from "framer-motion"
import { useState } from "react"
import UserProfileModal from "./UserProfileModal"
import { avatarSrc } from "@/utils/media"
import { countryLabel } from "@/types/city-chat"
import ErrorState from "../common/ErrorState"
import { useT } from "@/store/useLocale"
import { getNomadRank } from "@/utils/rankUtils"

interface UserSearchListProps {
  searchQuery: string
}

export default function UserSearchList({ searchQuery }: UserSearchListProps) {
  const { data: users, isLoading, isError, refetch } = useUserSearch(searchQuery)
  // 누르면 프로필만 연다 (보던 지구본·피드는 그대로). 그 사람 도시로 가기는 프로필 안 버튼 (D-12)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const t = useT()

  if (searchQuery.length < 2) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-white/50 text-center px-6">
        <Search className="w-10 h-10 mb-4 opacity-20" />
        <p className="text-sm whitespace-pre-line">{t.social.searchHint}</p>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-white/50 gap-3">
        <Loader2 className="w-8 h-8 animate-spin" />
        <p className="text-sm">{t.social.searching}</p>
      </div>
    )
  }

  if (isError) {
    return <ErrorState message={t.social.searchFailed} onRetry={() => refetch()} />
  }

  if (!users || users.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-white/50 text-center px-6">
        <Users className="w-10 h-10 mb-4 opacity-20" />
        <p className="text-sm">{t.social.noUsers}</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <AnimatePresence mode="popLayout">
        {users.map((user, index) => (
          <motion.button
            type="button"
            key={user.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.05 }}
            onClick={() => setSelectedUserId(user.id)}
            className="w-full text-left flex items-center gap-4 p-3 bg-white/5 border border-white/5 rounded-2xl hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50 transition-all group"
          >
            <span className="relative">
              <img
                src={avatarSrc(user.avatar_url, user.id)}
                alt=""
                className="w-12 h-12 rounded-xl object-cover border border-white/10"
              />
              <span className="absolute -bottom-1 -right-1 w-5 h-5 bg-slate-900 rounded-full flex items-center justify-center border border-white/10">
                {user.country_code ? (
                  <span className="text-[11px]" role="img" title={countryLabel(user.country_code)} aria-label={countryLabel(user.country_code)}>
                    {user.country_code}
                  </span>
                ) : (
                  <span className="text-[11px]">🌐</span>
                )}
              </span>
            </span>

            <span className="flex-1 min-w-0">
              <span className="block text-sm font-bold text-white truncate group-hover:text-cyan-400 transition-colors">
                {user.username}
              </span>
              <span className="block text-[11px] text-white/60 font-mono uppercase tracking-widest mt-0.5">
                XP {user.xp?.toLocaleString() || 0} • {getNomadRank(user.xp || 0).name}
              </span>
            </span>

            {/* 누르면 프로필이 열림 (도시로 가는 건 프로필 안 버튼, D-12) — 지도 핀이면 도시로 가는 줄 앎 */}
            <span className="p-2 bg-white/5 rounded-lg text-white/50 group-hover:text-cyan-400 transition-colors">
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </span>
          </motion.button>
        ))}
      </AnimatePresence>

      {selectedUserId && (
        <UserProfileModal
          userId={selectedUserId}
          isOpen={!!selectedUserId}
          onClose={() => setSelectedUserId(null)}
        />
      )}
    </div>
  )
}
