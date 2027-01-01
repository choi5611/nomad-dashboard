import { useState, useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import { motion, AnimatePresence } from "framer-motion"
import { X, Loader2, Award, Calendar, FileText, MapPin } from "lucide-react"
import { toast } from "sonner"
import { supabase } from "@/lib/supabase"
import { avatarSrc } from "@/utils/media"
import { useFriendship } from "@/hooks/useFriendship"
import { useBlocks } from "@/hooks/useBlocks"
import TravelLog from "./TravelLog"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { countryLabel, countryHistory } from "@/types/city-chat"
import CountryFlag from "@/components/common/CountryFlag"
import { formatDate } from "@/utils/formatDate"
import UserProfileBioTab, { type ProfileDetail, PROFILE_DETAIL_COLUMNS } from "./UserProfileBioTab"
import UserProfileActivityTab from "./UserProfileActivityTab"
import UserProfileFriendActions from "./UserProfileFriendActions"
import UserProfileBlockAction from "./UserProfileBlockAction"
import { useT } from "@/store/useLocale"
import { useStore } from "@/store/useStore"

interface UserProfileModalProps {
  userId: string
  isOpen: boolean
  onClose: () => void
}

type TabType = 'bio' | 'travel' | 'activity'

export default function UserProfileModal({ userId, isOpen, onClose }: UserProfileModalProps) {
  const [activeTab, setActiveTab] = useState<TabType>('bio')
  const t = useT()

  // 사람별 캐시: 빨리 다른 사람 프로필을 열어도 늦게 온 앞사람 응답이 지금 화면을 덮지 않는다
  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select(PROFILE_DETAIL_COLUMNS).eq('id', userId).single()
      if (error) throw error
      return data as ProfileDetail
    },
    enabled: isOpen && !!userId,
    staleTime: 0, // 열 때마다 최신 XP·국기 (캐시는 그동안 바로 보여 줌)
  })
  const profile = profileQuery.data

  const friendship = useFriendship(userId, isOpen)
  const blocks = useBlocks()

  // 이 사람이 마지막으로 글을 쓴 도시로 지구본·피드를 옮기고 창을 닫음 (검색 결과를 누르면 프로필만 열림, D-12)
  const cities = useStore((s) => s.cities)
  const setSelectedCity = useStore((s) => s.setSelectedCity)
  const [findingCity, setFindingCity] = useState(false)
  const goToLatestCity = async () => {
    setFindingCity(true)
    const { data, error } = await supabase
      .from('posts')
      .select('city_id')
      .eq('author_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    setFindingCity(false)
    const city = data && cities.find((c) => c.name.toLowerCase() === data.city_id.toLowerCase())
    if (error) toast.error(t.social.cityLookupFailed)
    else if (!city) toast(t.social.noRecentCity)
    else {
      setSelectedCity(city)
      onClose()
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 열 때마다 탭을 처음으로, 나누기 전 동작 그대로 둠
    if (isOpen) setActiveTab('bio') // 모달 열릴 때 탭 초기화
  }, [isOpen, userId])

  if (!isOpen) return null

  return (
    <Dialog
        onClose={onClose}
        className="max-w-sm bg-slate-900 border border-white/10 rounded-[2.5rem] overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
    >
        {/* Header Section */}
        <div className="relative shrink-0">
            <div className="h-24 bg-gradient-to-br from-indigo-950 to-slate-900 relative">
                <button
                    aria-label={t.common.close}
                    onClick={onClose}
                    className="absolute top-4 right-4 p-2 bg-black/40 hover:bg-black/60 rounded-full text-white/60 hover:text-white transition-colors z-10"
                >
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="px-6 flex flex-col items-center -mt-12 relative pb-4 border-b border-white/5">
                {/* Avatar */}
                <div className="w-24 h-24 rounded-full border-4 border-slate-900 shadow-2xl overflow-hidden bg-slate-800 ring-1 ring-white/10">
                     <img 
                        src={avatarSrc(profile?.avatar_url, userId)}
                        alt={t.social.profile}
                        className="w-full h-full object-cover"
                    />
                </div>
                <DialogTitle className="mt-3 text-xl font-bold text-white flex items-center gap-2">
                  {/* 받기 전에도 창 이름이 비지 않게 (보이지는 않음) */}
                  <span>{profile?.username ?? <span className="sr-only">{t.social.profile}</span>}</span>
                </DialogTitle>
                {/* 국기는 서버가 요청 IP로 정한 접속 국가 (refresh_my_country) */}
                {profile?.country_code && (
                  <p className="mt-1 text-[11px] text-white/60">
                    <span aria-hidden="true"><CountryFlag code={profile.country_code} /></span> {countryLabel(profile.country_code, profile.country_uncertain)}
                    {profile.country_since && ` · ${t.social.countrySince(formatDate(profile.country_since))}`}
                  </p>
                )}
                {profile && countryHistory(profile) && (
                  <p className="text-[11px] text-white/60">{countryHistory(profile)}</p>
                )}
                {profile && (
                  <button
                    type="button"
                    onClick={goToLatestCity}
                    disabled={findingCity}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-[11px] font-bold text-cyan-300 hover:bg-white/10 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60"
                  >
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.social.viewLatestCity}
                  </button>
                )}
            </div>
        </div>

        {/* Tabs Wrapper */}
        <div className="flex px-4 pt-4 shrink-0">
            <div className="flex w-full bg-white/5 p-1 rounded-2xl border border-white/10">
                {(['bio', 'travel', 'activity'] as TabType[]).map((tab) => (
                   <button
                     key={tab}
                     onClick={() => setActiveTab(tab)}
                     aria-pressed={activeTab === tab}
                     className={`flex-1 flex flex-col items-center py-2 rounded-xl transition-all ${
                       activeTab === tab ? "bg-white/10 text-cyan-400 shadow-inner" : "text-white/50 hover:text-white/70"
                     }`}
                   >
                     {tab === 'bio' && <Award className="w-4 h-4 mb-1" />}
                     {tab === 'travel' && <Calendar className="w-4 h-4 mb-1" />}
                     {tab === 'activity' && <FileText className="w-4 h-4 mb-1" />}
                     <span className="text-[11px] font-bold uppercase tracking-tighter">{t.social.tabs[tab]}</span>
                   </button>
                ))}
            </div>
        </div>

        {/* Content Area (Scrollable) */}
        {/* 낮은 화면에서는 이 칸이 줄어야 아래 친구·신고·차단 버튼이 창 밖으로 잘리지 않음 */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 no-scrollbar [@media(min-height:900px)]:min-h-[300px]">
            {profileQuery.isError ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                    <p className="text-sm text-white/60">{t.social.profileLoadFailed}</p>
                    <button
                        onClick={() => profileQuery.refetch()}
                        disabled={profileQuery.isFetching}
                        className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white disabled:opacity-50"
                    >
                        {t.common.retry}
                    </button>
                </div>
            ) : !profile ? (
                <div className="h-full flex items-center justify-center">
                    <Loader2 className="w-8 h-8 text-cyan-500 animate-spin" />
                </div>
            ) : (
                <AnimatePresence mode="wait">
                    {activeTab === 'bio' && (
                        <motion.div
                            key="bio"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                            className="space-y-6"
                        >
                            <UserProfileBioTab userId={userId} profile={profile} />
                        </motion.div>
                    )}

                    {activeTab === 'travel' && (
                        <motion.div
                            key="travel"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                        >
                            {/* 여행 기록을 숨긴 사람의 방문은 서버가 안 보내 줘서 기록 없음과 똑같이 보인다 (숨겼는지 드러내지 않음, D-27) */}
                            <TravelLog userId={userId} compact />
                        </motion.div>
                    )}

                    {activeTab === 'activity' && (
                        <motion.div
                            key="activity"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                        >
                            <UserProfileActivityTab userId={userId} />
                        </motion.div>
                    )}
                </AnimatePresence>
            )}
        </div>

        {/* Footer Action */}
        {/* 차단한 사람에게는 친구 버튼 대신 "차단한 사용자" + 해제 */}
        {profile && friendship.isOther && (
            <>
                {!blocks.blockedIds.has(userId) && (
                    <UserProfileFriendActions userId={userId} profile={profile} friendship={friendship} onClose={onClose} />
                )}
                <UserProfileBlockAction userId={userId} username={profile.username} blocks={blocks} />
            </>
        )}
    </Dialog>
  )
}
