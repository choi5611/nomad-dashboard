import { useLeaderboard } from "@/hooks/useLeaderboard"
import { useAuth } from "@/store/useAuth"
import { useBlocks } from "@/hooks/useBlocks"
import { X, Trophy, Medal, Crown } from "lucide-react"
import { avatarSrc } from "@/utils/media"
import { countryLabel } from "@/types/city-chat"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { useT } from "@/store/useLocale"
import { getNomadRank } from "@/utils/rankUtils"

interface LeaderboardModalProps {
  isOpen: boolean
  onClose: () => void
}

export default function LeaderboardModal({ isOpen, onClose }: LeaderboardModalProps) {
  const t = useT()
  const { data: rankings, isLoading, isError, isFetching, refetch } = useLeaderboard(isOpen)
  const { blockedIds } = useBlocks()
  const user = useAuth((state) => state.user)
  const myProfile = useAuth((state) => state.profile)

  if (!isOpen) return null

  const myRankIndex = rankings?.findIndex(p => p.id === user?.id)
  const myRank = myRankIndex !== undefined && myRankIndex !== -1 ? myRankIndex + 1 : null
  // 100위 밖이면 순위 대신 'TOP 100 밖'과 내 프로필 XP (예전엔 내 칸이 아예 안 보였음, BUG-18)
  const myData = rankings && myRankIndex !== undefined && myRankIndex !== -1 ? rankings[myRankIndex] : rankings ? myProfile : null

  return (
    <Dialog
      onClose={onClose}
      overlayClassName="backdrop-blur-sm"
      className="max-w-md bg-zinc-900 border border-zinc-800 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
    >
      {/* Header */}
      <div className="p-6 pb-2 flex items-center justify-between border-b border-white/5">
        <div className="flex items-center gap-2">
          <Trophy className="w-6 h-6 text-yellow-400" />
          <DialogTitle className="text-xl font-bold text-white tracking-tight">{t.feed.leaderboardTitle}</DialogTitle>
        </div>
        <button aria-label={t.common.close} onClick={onClose} className="p-2 hover:bg-white/10 rounded-full transition-colors">
          <X className="w-5 h-5 text-gray-400" />
        </button>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-4 space-y-2">
        {isLoading ? (
          <div className="flex justify-center items-center h-40">
            <div className="w-8 h-8 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : isError && !rankings ? (
          <div className="flex flex-col items-center justify-center gap-3 h-40 text-center">
            <p className="text-sm text-white/60">{t.feed.rankingsLoadFailed}</p>
            <button
              onClick={() => refetch()}
              disabled={isFetching}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white disabled:opacity-50"
            >
              {t.common.retry}
            </button>
          </div>
        ) : (
          rankings?.map((profile, index) => {
            if (blockedIds.has(profile.id)) return null // 내가 차단한 사람은 뺌. 순위 숫자는 모두에게 같게 그대로
            const rank = index + 1
            const isMe = profile.id === user?.id
            
            let RankIcon = null
            let rankColor = "text-zinc-500"
            let bgGlow = ""

            if (rank === 1) {
              RankIcon = <Crown className="w-5 h-5 text-yellow-400 fill-yellow-400/20" />
              rankColor = "text-yellow-400 font-bold"
              bgGlow = "bg-yellow-400/10 border-yellow-400/20"
            } else if (rank === 2) {
              RankIcon = <Medal className="w-5 h-5 text-zinc-300" />
              rankColor = "text-zinc-300 font-bold"
              bgGlow = "bg-white/5"
            } else if (rank === 3) {
              RankIcon = <Medal className="w-5 h-5 text-amber-600" />
              rankColor = "text-amber-600 font-bold"
              bgGlow = "bg-amber-600/5"
            }

            return (
              <div 
                key={profile.id}
                className={`flex items-center gap-4 p-3 rounded-xl border border-transparent transition-all ${
                  isMe ? 'bg-cyan-500/10 border-cyan-500/30' : 'hover:bg-white/5'
                } ${bgGlow}`}
              >
                <div className={`w-8 flex justify-center ${rankColor} text-lg`}>
                  {RankIcon || rank}
                </div>
                
                <div className="flex-shrink-0 relative">
                  <img 
                    src={avatarSrc(profile.avatar_url, profile.id)} 
                    alt={profile.username || t.feed.anonymousNomad}
                    className="w-10 h-10 rounded-full bg-zinc-800 object-cover border border-white/10"
                  />
                  {isMe && <div className="absolute -bottom-1 -right-1 w-3 h-3 bg-green-500 rounded-full border-2 border-zinc-900" />}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                     <span className={`font-medium truncate ${isMe ? 'text-cyan-400' : 'text-white'}`}>
                       {profile.username || t.feed.anonymousNomad}
                     </span>
                     {profile.country_code && (
                       <span className="text-xs text-zinc-500" role="img" title={countryLabel(profile.country_code)} aria-label={countryLabel(profile.country_code)}>
                         {/* 국기를 이모지로 보여줄 수도 있음 */}
                         {profile.country_code}
                       </span>
                     )}
                  </div>
                  <div className="text-xs text-zinc-400 flex items-center gap-1">
                    {getNomadRank(profile.xp || 0).name}
                  </div>
                </div>

                <div className="text-right">
                  <div className="text-sm font-bold text-white tabular-nums">
                    {profile.xp?.toLocaleString()} XP
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* My Sticky Footer (if I am ranked but scrolled away, or just always show?) */}
      {/* Let's just show it always if user is logged in */}
      {user && myData && (
        <div className="p-4 bg-zinc-900/90 border-t border-white/10 backdrop-blur">
          <div className="flex items-center gap-4 p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/30">
            <div className="w-8 text-center text-cyan-400 font-bold text-lg">
              {myRank ?? '—'}
            </div>
            <img 
              src={avatarSrc(myData.avatar_url, myData.id)} 
              alt={t.feed.me}
              className="w-10 h-10 rounded-full bg-zinc-800 object-cover"
            />
            <div className="flex-1">
              <div className="font-bold text-white">{t.feed.myRank}</div>
              <div className="text-xs text-cyan-400">
                 {/* 받는 건 상위 100명뿐이라 '상위 x%'는 100명 중 비율이었음 (100등이면 상위 100%) → 100명 안 순위로 (BUG-18) */}
                 {myRank ? t.feed.rankOfTop100(myRank) : t.feed.outsideTop100}
              </div>
            </div>
            <div className="text-right font-bold text-white">
              {myData.xp?.toLocaleString()} XP
            </div>
          </div>
        </div>
      )}
    </Dialog>
  )
}
