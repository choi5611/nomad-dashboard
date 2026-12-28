import { Award } from "lucide-react"
import MedalCollection from "../dashboard/MedalCollection"
import { BADGES } from "@/constants/badges"
import { getNomadRank } from "@/utils/rankUtils"
import { formatDate } from "@/utils/formatDate"
import type { Profile } from "@/types/profile"
import { useT } from "@/store/useLocale"

// 남의 프로필 창이 읽는 공개 칸 (설정 칸은 본인만, D-27)
export const PROFILE_DETAIL_COLUMNS = 'id, username, avatar_url, xp, badges, created_at, country_code, country_since, signup_country, country_changes, country_uncertain'
export type ProfileDetail = Pick<Profile, 'id' | 'username' | 'avatar_url' | 'xp' | 'country_code' | 'country_since' | 'signup_country' | 'country_changes' | 'country_uncertain'> & {
  created_at: string
  badges?: string[] | null
}

interface UserProfileBioTabProps {
  userId: string
  profile: ProfileDetail
}

// 프로필 창 'bio' 탭: 등급·XP·가입일·배지·메달
export default function UserProfileBioTab({ userId, profile }: UserProfileBioTabProps) {
  const t = useT()
  const rank = getNomadRank(profile.xp ?? 0)
  const RankIcon = rank.icon

  return (
    <>
      <div className={`p-4 rounded-2xl bg-white/5 border border-white/5 flex items-center gap-4 ${rank.color}`}>
          <div className="p-3 bg-black/40 rounded-xl border border-white/10">
              <RankIcon className="w-6 h-6" />
          </div>
          <div>
              <p className="text-[11px] opacity-60 uppercase font-extrabold tracking-widest">{t.social.rank}</p>
              <p className="text-lg font-bold leading-tight">{rank.name}</p>
          </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
          <div className="bg-white/5 rounded-2xl p-4 border border-white/5">
              <p className="text-[11px] text-white/60 mb-1 font-extrabold tracking-widest uppercase">{t.social.xpScore}</p>
              <p className="text-xl font-bold text-cyan-400">{profile?.xp?.toLocaleString() || 0}</p>
          </div>
          <div className="bg-white/5 rounded-2xl p-4 border border-white/5">
              <p className="text-[11px] text-white/60 mb-1 font-extrabold tracking-widest uppercase">{t.social.joined}</p>
              <p className="text-sm font-bold text-white mt-1">{formatDate(profile?.created_at) || '—'}</p>
          </div>
      </div>

      <div className="pt-2">
          <div className="flex items-center gap-2 mb-4 px-1">
              <Award className="w-4 h-4 text-cyan-400" />
              <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">{t.social.badges}</h3>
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
                          <span className="text-[11px] font-bold whitespace-nowrap">{badge.name}</span>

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
              <h3 className="text-[11px] font-bold text-white uppercase tracking-[0.2em] opacity-60">{t.social.earnedMedals}</h3>
          </div>
          {/* 메달 = 방문 도시 목록: 여행 기록을 숨긴 사람은 서버가 방문을 안 보내 메달 없음으로 보인다 */}
          <MedalCollection userId={userId} />
      </div>
    </>
  )
}
