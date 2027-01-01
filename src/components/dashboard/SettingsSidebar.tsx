import { useEffect, useState, useRef } from "react"
import { motion, AnimatePresence } from "framer-motion"
import { X, User, Loader2, Download, MapPinPlus, ShieldAlert } from "lucide-react"
import { useShallow } from "zustand/react/shallow"
import { useStore } from "@/store/useStore"
import { useAuth } from "@/store/useAuth"
import { toast } from "sonner"
import { useProfileUpdate } from "@/hooks/useProfileUpdate"
import { useAvatarCrop } from "@/hooks/useAvatarCrop"
import ProfileImageSection from "./ProfileImageSection"
import AvatarCropModal from "./AvatarCropModal"
import ProfileEditForm from "./ProfileEditForm"
import MyActivityList from "@/components/community/MyActivityList"
import BlockedUsersList from "@/components/community/BlockedUsersList"
import TravelLog from "@/components/community/TravelLog"
import { useMediaQuery } from "@/hooks/useMediaQuery"
import { useLocaleSetting } from "@/hooks/useLocaleSetting"
import { useDeleteAccount } from "@/hooks/useDeleteAccount"
import { useExportMyData } from "@/hooks/useExportMyData"
import ConfirmModal from "@/components/ui/ConfirmModal"
import { isLocale, LOCALE_NAMES, LOCALES, useLocale, useT } from "@/store/useLocale"
import PolicyChangeNotice from "@/components/common/PolicyChangeNotice"
import SuspensionNotice, { CONTACT } from "./SuspensionNotice"
import ReportQueueModal from "./ReportQueueModal"
import CitySuggestionsModal from "./CitySuggestionsModal"
import OpenReportBadge from "./OpenReportBadge"
import { isAdmin } from "@/hooks/useModeration"

export default function SettingsSidebar() {
  const isSettingsOpen = useStore((s) => s.isSettingsOpen)
  const closeSettings = useStore((s) => s.closeSettings)
  const { profile, fetchProfile, user, signOut, loading: authLoading } = useAuth(
    useShallow((s) => ({ profile: s.profile, fetchProfile: s.fetchProfile, user: s.user, signOut: s.signOut, loading: s.loading })),
  )
  const isMobile = useMediaQuery("(max-width: 767px)")
  const t = useT()
  const legalHash = useLocale((state) => state.locale) === 'en' ? '#en' : ''
  // Esc로 닫기. 안에서 연 창(신고 처리 등)이 있으면 그 창만 — 창이 닫히기 전 상태를 보려고 먼저(capture) 들음
  useEffect(() => {
    if (!isSettingsOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.isComposing && useStore.getState().coveringDialogs === 0) closeSettings()
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [isSettingsOpen, closeSettings])
  // 열면 창으로 포커스, 닫으면 연 버튼으로 (Dialog와 같음). 가두지는 않음: 휴대폰은 하단 탭 화면이라 탭으로 나갈 수 있어야 함
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!isSettingsOpen) return
    const opener = document.activeElement as HTMLElement | null
    const panel = panelRef.current
    panel?.focus({ preventScroll: true })
    return () => {
      // 그사이 다른 곳으로 옮긴 포커스는 그대로
      if (document.activeElement === document.body || panel?.contains(document.activeElement)) opener?.focus({ preventScroll: true })
    }
  }, [isSettingsOpen])
  const { deleteAccount } = useDeleteAccount()
  const { exportMyData, exporting } = useExportMyData()
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [isReportsOpen, setIsReportsOpen] = useState(false)
  const [isCitiesOpen, setIsCitiesOpen] = useState(false)

  // 프로필 업데이트 훅
  const { username, setUsername, loading, handleUpdateProfile, handleUpdatePrivacy } = useProfileUpdate(
    user,
    profile,
    fetchProfile
  )

  // 아바타 크롭 훅
  const {
    imageSrc,
    setImageSrc,
    crop,
    setCrop,
    zoom,
    setZoom,
    uploading,
    handleFileChange,
    onCropComplete,
    handleAvatarUpload
  } = useAvatarCrop(user, fetchProfile)

  const handleSignOut = async () => {
    try {
      await signOut()
      toast.success(t.settings.loggedOut)
      closeSettings()
    } catch {
      toast.error(t.settings.logoutFailed)
    }
  }

  const handleProfileSubmit = async () => {
    const success = await handleUpdateProfile()
    if (success) {
      closeSettings()
    }
  }

  return (
    <AnimatePresence>
      {isSettingsOpen && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeSettings}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm z-[80]"
          />

          {/* Sidebar */}
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 25, stiffness: 200 }}
            className={`outline-none fixed right-0 top-0 h-dvh w-full md:max-w-sm bg-slate-900 border-l border-white/10 z-[90] flex flex-col shadow-2xl pt-[env(safe-area-inset-top)] ${isMobile ? 'pb-[calc(80px+env(safe-area-inset-bottom))]' : ''}`}
          >
            {/* Header */}
            <div className="p-6 border-b border-white/10 flex items-center justify-between bg-slate-900/50 backdrop-blur-md sticky top-0 z-10">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-cyan-500/20 rounded-lg">
                  <User className="w-5 h-5 text-cyan-400" />
                </div>
                <h2 className="text-xl font-bold text-white">{t.settings.title}</h2>
              </div>
              <button
                aria-label={t.settings.closeSettings}
                onClick={closeSettings}
                className="p-2 hover:bg-white/10 rounded-full transition-colors text-white/50 hover:text-white"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {/* Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-8 no-scrollbar">
              {/* 화면 언어 (D-56): 로그인 전에도 바꿀 수 있게 맨 위 */}
              <LanguageSelect />

              {/* Profile Sections - Only for Logged In Users */}
              {authLoading ? (
                <div className="flex-1 flex items-center justify-center min-h-[200px]">
                  <Loader2 className="w-8 h-8 animate-spin text-cyan-500" />
                </div>
              ) : !user ? (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-6">
                  <div className="w-20 h-20 rounded-full bg-white/5 flex items-center justify-center border border-white/10">
                    <User className="w-10 h-10 text-white/20" />
                  </div>
                  <div className="space-y-2">
                    <p className="text-white font-bold text-lg">{t.settings.loginRequired}</p>
                    <p className="text-white/60 text-sm whitespace-pre-line">{t.settings.loginPrompt}</p>
                  </div>
                  <button
                    onClick={() => {
                      closeSettings()
                      useStore.getState().openLoginModal()
                    }}
                    className="w-full py-3 bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-bold rounded-xl transition-all shadow-lg shadow-cyan-500/20"
                  >
                    {t.settings.loginNow}
                  </button>
                </div>
              ) : (
                <>
                  <SuspensionNotice />

                  {/* Profile Image Section */}
                  <ProfileImageSection
                    email={user?.email}
                    avatarUrl={profile?.avatar_url || ''}
                    userId={user?.id || ''}
                    xp={profile?.xp || 0}
                    onFileChange={handleFileChange}
                    uploading={uploading}
                  />

                  {/* Travel Summary */}
                  <div className="pt-2">
                    <TravelLog userId={user.id} />
                  </div>

                  {/* Cropper Modal */}
                  {imageSrc && (
                    <AvatarCropModal
                      imageSrc={imageSrc}
                      crop={crop}
                      zoom={zoom}
                      uploading={uploading}
                      onCropChange={setCrop}
                      onZoomChange={setZoom}
                      onCropComplete={onCropComplete}
                      onCancel={() => setImageSrc(null)}
                      onConfirm={handleAvatarUpload}
                    />
                  )}

                  {/* Privacy Settings Section */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 px-1">
                      <div className="w-1 h-3 bg-red-500 rounded-full" />
                      <h3 className="text-sm font-bold text-white uppercase tracking-widest">{t.settings.privacy}</h3>
                    </div>
                    
                    <div className="bg-white/5 border border-white/10 rounded-2xl overflow-hidden divide-y divide-white/5">
                      <PrivacySwitch
                        id="stealth-mode"
                        label={t.settings.stealthMode}
                        description={t.settings.stealthModeHint}
                        checked={!!profile?.is_stealth_mode}
                        onToggle={(next) => handleUpdatePrivacy('is_stealth_mode', next)}
                      />
                      <PrivacySwitch
                        id="private-log"
                        label={t.settings.hideTravelLog}
                        description={t.settings.hideTravelLogHint}
                        checked={!!profile?.is_private_log}
                        onToggle={(next) => handleUpdatePrivacy('is_private_log', next)}
                      />
                    </div>
                  </div>

                  {/* 차단한 사용자 (해제) */}
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 px-1">
                      <div className="w-1 h-3 bg-red-500 rounded-full" />
                      <h3 className="text-sm font-bold text-white uppercase tracking-widest">{t.settings.blockedUsers}</h3>
                    </div>
                    <BlockedUsersList />
                  </div>

                  {/* Edit Form */}
                  <ProfileEditForm
                    username={username}
                    currentUsername={profile?.username}
                    loading={loading}
                    onUsernameChange={setUsername}
                    onSubmit={handleProfileSubmit}
                    onSignOut={handleSignOut}
                  />

                  {/* Personal Hub (Activity) */}
                  <div className="pt-4 space-y-4">
                    <div className="flex items-center gap-2 px-1">
                      <div className="w-1 h-3 bg-cyan-500 rounded-full" />
                      <h3 className="text-sm font-bold text-white uppercase tracking-widest">{t.settings.myActivity}</h3>
                    </div>
                    <MyActivityList />
                  </div>

                  {/* 내 데이터 내보내기·탈퇴 (D-57) */}
                  <div className="pt-4 border-t border-white/5 space-y-1">
                    {/* 운영자만 (app_metadata.admin) */}
                    {isAdmin(user) && (
                      <button
                        type="button"
                        onClick={() => setIsReportsOpen(true)}
                        className="w-full py-3 rounded-xl text-sm font-bold text-white/70 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center gap-2"
                      >
                        <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                        {t.settings.reportQueue}
                        <OpenReportBadge of="reports" />
                      </button>
                    )}
                    {isAdmin(user) && (
                      <button
                        type="button"
                        onClick={() => setIsCitiesOpen(true)}
                        className="w-full py-3 rounded-xl text-sm font-bold text-white/70 hover:text-white hover:bg-white/5 transition-colors flex items-center justify-center gap-2"
                      >
                        <MapPinPlus className="w-4 h-4" aria-hidden="true" />
                        {t.settings.cityQueue}
                        <OpenReportBadge of="cities" />
                      </button>
                    )}
                    {isCitiesOpen && <CitySuggestionsModal onClose={() => setIsCitiesOpen(false)} />}
                    {isReportsOpen && <ReportQueueModal onClose={() => setIsReportsOpen(false)} />}
                    <button
                      type="button"
                      onClick={exportMyData}
                      disabled={exporting}
                      className="w-full py-3 rounded-xl text-sm font-bold text-white/70 hover:text-white hover:bg-white/5 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                    >
                      {exporting ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
                      {exporting ? t.settings.exportingData : t.settings.exportData}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDeleteOpen(true)}
                      className="w-full py-3 rounded-xl text-sm font-bold text-red-400/80 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                    >
                      {t.settings.deleteAccount}
                    </button>
                    <ConfirmModal
                      isOpen={isDeleteOpen}
                      title={t.settings.deleteAccountTitle}
                      message={t.settings.deleteAccountMessage}
                      confirmText={t.settings.deleteAccountConfirm}
                      confirmPhrase={profile?.username ?? ""}
                      confirmPhraseLabel={t.settings.deleteAccountTypeNickname(profile?.username ?? "")}
                      onConfirm={() => deleteAccount(profile?.username ?? "")}
                      onClose={() => setIsDeleteOpen(false)}
                    />
                  </div>
                </>
              )}
            </div>

            {/* Footer Info */}
            <div className="p-6 border-t border-white/5 text-center">
              <p className="text-xs text-white/50">
                {t.settings.nicknameNote}
              </p>
              <p className="mt-3 text-xs text-white/50">
                <a href={`/terms.html${legalHash}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/80">{t.common.termsOfService}</a>
                {" · "}
                <a href={`/privacy.html${legalHash}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/80">{t.common.privacyPolicy}</a>
              </p>
              {/* 메일 앱이 없어도 옮겨 적을 수 있게 주소를 그대로 보임 */}
              <p className="mt-2 text-xs text-white/50">
                {t.settings.contact} <a href={`mailto:${CONTACT}`} className="underline hover:text-white/80">{CONTACT}</a>
              </p>
              <PolicyChangeNotice className="mt-2" />
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  )
}

interface PrivacySwitchProps {
  id: string
  label: string
  description: string
  checked: boolean
  onToggle: (next: boolean) => void
}

// 켜짐 상태를 보조기기가 읽도록 role="switch" + aria-checked, 이름은 제목, 설명은 aria-describedby (A11Y-09)
function PrivacySwitch({ id, label, description, checked, onToggle }: PrivacySwitchProps) {
  return (
    <div className="p-4 flex items-center justify-between hover:bg-white/5 transition-colors">
      <div className="flex-1">
        <p id={`${id}-label`} className="text-sm font-bold text-white">{label}</p>
        <p id={`${id}-desc`} className="text-[11px] text-white/50 tracking-tighter">{description}</p>
      </div>
      <motion.button
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-desc`}
        whileTap={{ scale: 0.98 }}
        onClick={() => onToggle(!checked)}
        className="w-11 h-6 rounded-full relative bg-white/10"
      >
        <motion.div
          initial={false}
          animate={{ backgroundColor: checked ? "rgb(6, 182, 212)" : "rgba(255, 255, 255, 0.1)" }}
          className="absolute inset-0 rounded-full"
        />
        <motion.div
          initial={false}
          animate={{ x: checked ? 20 : 0 }}
          transition={{ type: "spring", stiffness: 300, damping: 25 }}
          className="absolute top-1 left-1 w-4 h-4 rounded-full bg-white shadow-md z-10"
        />
      </motion.button>
    </div>
  )
}

function LanguageSelect() {
  const t = useT()
  const { locale, changeLocale } = useLocaleSetting()
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2 px-1">
        <div className="w-1 h-3 bg-cyan-500 rounded-full" />
        <label htmlFor="locale-select" className="text-sm font-bold text-white uppercase tracking-widest">{t.settings.language}</label>
      </div>
      <select
        id="locale-select"
        value={locale}
        aria-describedby="locale-hint"
        onChange={(e) => {
          if (isLocale(e.target.value)) changeLocale(e.target.value)
        }}
        className="w-full bg-slate-800 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>
        ))}
      </select>
      <p id="locale-hint" className="text-xs text-white/50 px-1">{t.settings.languageHint}</p>
    </div>
  )
}
