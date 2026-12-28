import { useId, useState, type ReactNode } from "react"
import { Camera, Loader2 } from "lucide-react"
import { toast } from "sonner"
import type { User } from "@supabase/supabase-js"
import Dialog, { DialogTitle } from "@/components/ui/Dialog"
import { NicknameField } from "@/components/dashboard/ProfileEditForm"
import AvatarCropModal from "@/components/dashboard/AvatarCropModal"
import { useAuth } from "@/store/useAuth"
import { useLocale, useT } from "@/store/useLocale"
import { useAvatarCrop } from "@/hooks/useAvatarCrop"
import { useCompleteOnboarding } from "@/hooks/useCompleteOnboarding"
import { isValidUsername, normalizeUsername } from "@/utils/nicknameUtils"
import { avatarSrc } from "@/utils/media"
import type { Profile } from "@/types/profile"
import PolicyChangeNotice from "@/components/common/PolicyChangeNotice"

// 닫을 수 없는 창: Esc·배경 누르기는 아무것도 안 함 (나가려면 로그아웃)
const stayOpen = () => {}

// 가입 뒤 한 번: 닉네임 확인 + 이용약관·개인정보 처리방침 동의 + 만 14세 이상 확인 (D-47·D-59). 이미 가입한 사람도 다음 방문 때 한 번
export default function OnboardingDialog() {
  const user = useAuth((s) => s.user)
  const profile = useAuth((s) => s.profile)
  // undefined = 칸이 없는 DB(마이그레이션 전 배포)라 띄우지 않음. 프로필을 아직 못 읽었으면(null) 기다림
  if (!user || profile?.onboarded_at !== null) return null
  return <OnboardingForm key={user.id} user={user} profile={profile} />
}

function OnboardingForm({ user, profile }: { user: User; profile: Profile }) {
  const t = useT()
  const o = t.auth.onboarding
  const legalHash = useLocale((s) => s.locale) === "en" ? "#en" : ""
  const fetchProfile = useAuth((s) => s.fetchProfile)
  const signOut = useAuth((s) => s.signOut)
  const descId = useId()
  const [username, setUsername] = useState(profile.username)
  const [agreed, setAgreed] = useState(false)
  const [over14, setOver14] = useState(false)
  const { completeOnboarding, pending } = useCompleteOnboarding()
  const avatar = useAvatarCrop(user, fetchProfile)

  const name = normalizeUsername(username)
  const canSubmit = agreed && over14 && isValidUsername(name) && !pending

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (canSubmit) completeOnboarding(name)
  }

  const handleSignOut = async () => {
    try {
      await signOut()
      toast.success(t.settings.loggedOut)
    } catch {
      toast.error(t.settings.logoutFailed)
    }
  }

  // 동의 문장의 {terms}·{privacy} 자리: 새 탭으로 열어 입력한 내용을 잃지 않게 (LoginModal과 같은 주소, 영어 화면은 #en)
  const legalLink = (href: string, text: string) => (
    <a key={href} href={`${href}${legalHash}`} target="_blank" rel="noopener noreferrer" className="text-cyan-400 underline underline-offset-2 hover:text-cyan-300">
      {text}
    </a>
  )
  const legalLinks: Record<string, ReactNode> = {
    "{terms}": legalLink("/terms.html", t.common.termsOfService),
    "{privacy}": legalLink("/privacy.html", t.common.privacyPolicy),
  }
  const boxRow = "flex items-start gap-3 p-3.5 rounded-xl bg-white/5 border border-white/10 has-[:checked]:border-cyan-500/40 cursor-pointer transition-colors"
  const box = "mt-0.5 w-5 h-5 shrink-0 accent-cyan-500 cursor-pointer"

  return (
    <Dialog
      onClose={stayOpen}
      aria-describedby={descId}
      overlayClassName="bg-black/60 backdrop-blur-sm"
      className="max-w-md max-h-full overflow-y-auto bg-slate-900 border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="text-center">
          <DialogTitle className="text-2xl font-bold text-white mb-2">{o.title}</DialogTitle>
          <p id={descId} className="text-sm text-white/60">{o.description}</p>
        </div>

        {/* 사진(선택): 설정과 같은 고르기·자르기. 줄 전체가 파일 고르기 */}
        <label className="flex items-center gap-4 p-3 rounded-xl border border-white/10 hover:bg-white/5 focus-within:ring-2 focus-within:ring-cyan-500/40 cursor-pointer transition-colors">
          <span className="relative shrink-0">
            <img src={avatarSrc(profile.avatar_url, user.id)} alt="" className="w-14 h-14 rounded-full object-cover border-2 border-cyan-500/20" />
            <span className="absolute -bottom-1 -right-1 p-1.5 rounded-full bg-cyan-600 border-2 border-slate-900">
              {avatar.uploading ? <Loader2 className="w-3 h-3 text-white animate-spin" aria-hidden="true" /> : <Camera className="w-3 h-3 text-white" aria-hidden="true" />}
            </span>
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-white">
              {t.settings.changePhoto} <span className="font-normal text-white/60">{o.photoOptional}</span>
            </span>
            <span className="block text-xs text-white/60">{o.photoLater}</span>
          </span>
          <input type="file" accept="image/*" className="sr-only" onChange={avatar.handleFileChange} disabled={avatar.uploading} />
        </label>

        <div className="space-y-2">
          <NicknameField id="onboarding-username" value={username} onChange={setUsername} />
          <p className="px-1 text-xs text-white/60">{o.nicknameNote}</p>
        </div>

        <div className="space-y-2">
          <label className={boxRow}>
            <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className={box} />
            <span className="text-sm text-white/80 leading-snug">
              {o.terms.split(/(\{terms\}|\{privacy\})/).map((part) => legalLinks[part] ?? part)}
            </span>
          </label>
          <label className={boxRow}>
            <input type="checkbox" required checked={over14} onChange={(e) => setOver14(e.target.checked)} className={box} />
            <span className="text-sm text-white/80 leading-snug">{o.age}</span>
          </label>
          <PolicyChangeNotice className="px-1" />
        </div>

        <div className="space-y-3">
          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full py-3.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:hover:bg-cyan-600 text-white font-bold rounded-xl transition-all shadow-lg shadow-cyan-900/20 flex items-center justify-center gap-2"
          >
            {pending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {o.start}
          </button>
          <button type="button" onClick={handleSignOut} className="block mx-auto px-2 py-1 text-sm text-white/60 hover:text-white transition-colors">
            {t.common.logout}
          </button>
        </div>
      </form>

      {/* 폼 밖에 둠: 자르기 창의 버튼(type 없음)이 온보딩 폼을 제출하지 않게 */}
      {avatar.imageSrc && (
        <AvatarCropModal
          imageSrc={avatar.imageSrc}
          crop={avatar.crop}
          zoom={avatar.zoom}
          uploading={avatar.uploading}
          onCropChange={avatar.setCrop}
          onZoomChange={avatar.setZoom}
          onCropComplete={avatar.onCropComplete}
          onCancel={() => avatar.setImageSrc(null)}
          onConfirm={avatar.handleAvatarUpload}
        />
      )}
    </Dialog>
  )
}
