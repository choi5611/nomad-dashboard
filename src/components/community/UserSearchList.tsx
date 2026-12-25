import { useUserSearch } from "@/hooks/useUserSearch"
import { Loader2, Users, MapPin, Search } from "lucide-react"
import { motion, AnimatePresence } from "framer-motion"
import { useState } from "react"
import UserProfileModal from "./UserProfileModal"
import { supabase } from "@/lib/supabase"
import { useStore } from "@/store/useStore"
import { avatarSrc } from "@/utils/media"
import { countryLabel } from "@/types/city-chat"
import ErrorState from "../common/ErrorState"
import { useT } from "@/store/useLocale"

interface UserSearchListProps {
  searchQuery: string
}

export default function UserSearchList({ searchQuery }: UserSearchListProps) {
  const { data: users, isLoading, isError, refetch } = useUserSearch(searchQuery)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const setSelectedCity = useStore(state => state.setSelectedCity)
  const cities = useStore(state => state.cities)
  const t = useT()

  const handleUserClick = async (userId: string) => {
    setSelectedUserId(userId)
    
    // 유저의 최근 게시글이 있는 도시를 찾아 그리로 이동 (선택 사항, 글이 없으면 그대로 — single()은 0건이면 406)
    const { data: latestPost } = await supabase
      .from('posts')
      .select('city_id')
      .eq('author_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    if (latestPost && latestPost.city_id) {
      const city = cities.find(c => c.name.toLowerCase() === latestPost.city_id.toLowerCase())
      if (city) {
        setSelectedCity(city)
      }
    }
  }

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
            onClick={() => handleUserClick(user.id)}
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
                XP {user.xp?.toLocaleString() || 0} • {t.social.level(Math.floor((user.xp || 0) / 1000) + 1)}
              </span>
            </span>

            <span className="p-2 bg-white/5 rounded-lg text-white/50 group-hover:text-cyan-400 transition-colors">
              <MapPin className="w-4 h-4" />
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
