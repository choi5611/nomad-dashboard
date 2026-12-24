import { useState, useEffect } from "react"
import { useQuery } from "@tanstack/react-query"
import { motion, AnimatePresence } from "framer-motion"
import { X, Loader2, Award, Calendar, FileText } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { avatarSrc } from "@/utils/media"
import { useFriendship } from "@/hooks/useFriendship"
import { useBlocks } from "@/hooks/useBlocks"
import TravelLog from "./TravelLog"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { getFlagEmoji, countryLabel, countryHistory } from "@/types/city-chat"
import { formatDate } from "@/utils/formatDate"
import UserProfileBioTab, { type ProfileDetail } from "./UserProfileBioTab"
import UserProfileActivityTab from "./UserProfileActivityTab"
import UserProfileFriendActions from "./UserProfileFriendActions"
import UserProfileBlockAction from "./UserProfileBlockAction"

interface UserProfileModalProps {
  userId: string
  isOpen: boolean
  onClose: () => void
}

type TabType = 'bio' | 'travel' | 'activity'

export default function UserProfileModal({ userId, isOpen, onClose }: UserProfileModalProps) {
  const currentUser = useAuth((state) => state.user)
  const [activeTab, setActiveTab] = useState<TabType>('bio')

  // 사람별 캐시: 빨리 다른 사람 프로필을 열어도 늦게 온 앞사람 응답이 지금 화면을 덮지 않는다
  const profileQuery = useQuery({
    queryKey: ['profile', userId],
    queryFn: async () => {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
      if (error) throw error
      return data as ProfileDetail
    },
    enabled: isOpen && !!userId,
    staleTime: 0, // 열 때마다 최신 XP·국기 (캐시는 그동안 바로 보여 줌)
  })
  const profile = profileQuery.data

  const friendship = useFriendship(userId, isOpen)
  const blocks = useBlocks()

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 열 때마다 탭을 처음으로, 나누기 전 동작 그대로 둠
    if (isOpen) setActiveTab('bio') // 모달 열릴 때 탭 초기화
  }, [isOpen, userId])

  if (!isOpen) return null

  const logHidden = !!profile?.is_private_log && currentUser?.id !== userId // 여행 기록 비공개인 남의 프로필

  return (
    <Dialog
        onClose={onClose}
        className="max-w-sm bg-slate-900 border border-white/10 rounded-[2.5rem] overflow-hidden shadow-2xl flex flex-col max-h-[90vh]"
    >
        {/* Header Section */}
        <div className="relative shrink-0">
            <div className="h-24 bg-gradient-to-br from-indigo-950 to-slate-900 relative">
                <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/carbon-fibre.png')] opacity-20" />
                <button
                    aria-label="닫기"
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
                        alt="Profile" 
                        className="w-full h-full object-cover"
                    />
                </div>
                <DialogTitle className="mt-3 text-xl font-bold text-white flex items-center gap-2">
                  {/* 받기 전에도 창 이름이 비지 않게 (보이지는 않음) */}
                  <span>{profile?.username ?? <span className="sr-only">프로필</span>}</span>
                </DialogTitle>
                {/* 국기는 서버가 요청 IP로 정한 접속 국가 (refresh_my_country) */}
                {profile?.country_code && (
                  <p className="mt-1 text-[11px] text-white/60">
                    <span aria-hidden="true">{getFlagEmoji(profile.country_code)}</span> {countryLabel(profile.country_code)}
                    {profile.country_since && ` · ${formatDate(profile.country_since)}부터`}
                  </p>
                )}
                {profile && countryHistory(profile) && (
                  <p className="text-[11px] text-white/60">{countryHistory(profile)}</p>
                )}
                <div className="flex items-center gap-2 mt-1 px-3 py-1 bg-white/5 rounded-full border border-white/5">
                   <div className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse" />
                   <span className="text-[11px] text-white/60 font-bold tracking-widest uppercase">Nomad Authenticated</span>
                </div>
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
                     <span className="text-[11px] font-bold uppercase tracking-tighter">{tab}</span>
                   </button>
                ))}
            </div>
        </div>

        {/* Content Area (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-6 no-scrollbar min-h-[300px]">
            {profileQuery.isError ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 text-center">
                    <p className="text-sm text-white/60">프로필을 불러오지 못했습니다.</p>
                    <button
                        onClick={() => profileQuery.refetch()}
                        disabled={profileQuery.isFetching}
                        className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white disabled:opacity-50"
                    >
                        다시 시도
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
                            <UserProfileBioTab userId={userId} profile={profile} logHidden={logHidden} />
                        </motion.div>
                    )}

                    {activeTab === 'travel' && (
                        <motion.div
                            key="travel"
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -10 }}
                        >
                            {logHidden ? (
                                <div className="py-20 text-center flex flex-col items-center gap-4">
                                    <div className="p-4 bg-white/5 rounded-full border border-white/10">
                                        <Award className="w-8 h-8 text-white/20" />
                                    </div>
                                    <div className="space-y-1">
                                        <p className="text-sm font-bold text-white/60">Signal Encrypted</p>
                                        <p className="text-[11px] text-white/50 uppercase tracking-widest">This nomad's travel log is private.</p>
                                    </div>
                                </div>
                            ) : (
                                <TravelLog userId={userId} compact />
                            )}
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
