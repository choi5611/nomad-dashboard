import { Save, Loader2, LogOut } from "lucide-react"
import { isValidUsername, normalizeUsername, USERNAME_MAX } from "@/utils/nicknameUtils"
import { useT } from "@/store/useLocale"

interface ProfileEditFormProps {
  username: string
  currentUsername: string | undefined
  loading: boolean
  onUsernameChange: (value: string) => void
  onSubmit: () => void
  onSignOut: () => void
}

export default function ProfileEditForm({
  username,
  currentUsername,
  loading,
  onUsernameChange,
  onSubmit,
  onSignOut
}: ProfileEditFormProps) {
  const t = useT()
  const name = normalizeUsername(username)
  const valid = isValidUsername(name)

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    onSubmit()
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <NicknameField id="profile-username" value={username} onChange={onUsernameChange} />

      <div className="pt-2 space-y-3">
        <button
          type="submit"
          disabled={loading || name === currentUsername || !valid}
          className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 disabled:hover:bg-cyan-600 text-white font-bold rounded-xl transition-all shadow-lg shadow-cyan-900/20 flex items-center justify-center gap-2"
        >
          {loading ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <>
              <Save className="w-5 h-5" />
              {t.settings.saveSettings}
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onSignOut}
          className="w-full py-4 bg-white/5 hover:bg-red-500/10 border border-white/5 hover:border-red-500/30 text-white/60 hover:text-red-400 font-medium rounded-xl transition-all flex items-center justify-center gap-2"
        >
          <LogOut className="w-5 h-5" />
          {t.common.logout}
        </button>
      </div>
    </form>
  )
}

// 닉네임 입력칸·규칙 안내·글자 수 (설정과 가입 뒤 온보딩 창이 같이 씀)
export function NicknameField({ id, value, onChange }: { id: string; value: string; onChange: (value: string) => void }) {
  const t = useT()
  // maxLength로 자르면 붙여 넣은 긴 닉네임이 안내 없이 잘려서, 자르지 않고 글자 수와 이유를 보여 준다
  const name = normalizeUsername(value)
  const valid = isValidUsername(name)
  const length = [...name].length // 서버처럼 코드 포인트로 셈 (한자 확장 𠀀은 UTF-16 두 칸이어도 한 글자)
  const over = length - USERNAME_MAX

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="text-sm font-medium text-white/60 ml-1">{t.settings.nickname}</label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={t.settings.nicknamePlaceholder}
        aria-invalid={!!name && !valid}
        aria-describedby={`${id}-hint`}
        className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 aria-[invalid=true]:border-red-500/50 transition-all font-medium"
      />
      <div className="flex justify-between gap-3 px-1 text-xs">
        <p id={`${id}-hint`} aria-live="polite" className={name && !valid ? "text-red-400" : "text-white/60"}>
          {over > 0 ? t.settings.nicknameTooLong(USERNAME_MAX, over) : t.settings.nicknameRule}
        </p>
        <span aria-hidden="true" className={`shrink-0 tabular-nums ${over > 0 ? "text-red-400" : "text-white/60"}`}>
          {length}/{USERNAME_MAX}
        </span>
      </div>
    </div>
  )
}
