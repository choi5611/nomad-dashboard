import { useState } from "react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { toast } from "sonner"
import AuthDialog from "./AuthDialog"
import { authErrorMessage } from "./authErrorMessage"
import { getT, useT } from "@/store/useLocale"

interface NewPasswordModalProps {
  onClose: () => void
}

// 비밀번호 재설정 메일의 링크로 들어오면(PASSWORD_RECOVERY) 새 비밀번호를 받는 창. 이때는 링크 세션으로 이미 로그인된 상태
export default function NewPasswordModal({ onClose }: NewPasswordModalProps) {
  const t = useT()
  const email = useAuth((s) => s.user?.email ?? "")
  const [password, setPassword] = useState("")
  const [passwordConfirm, setPasswordConfirm] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password !== passwordConfirm) {
      toast.error(getT().auth.passwordMismatch)
      return
    }
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (error) {
      toast.error(authErrorMessage(error))
      return
    }
    toast.success(getT().auth.passwordChanged)
    onClose()
  }

  const inputClass = "w-full bg-white/5 border border-white/10 rounded-xl p-3.5 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 transition-all text-sm"

  return (
    <AuthDialog title={t.auth.newPasswordTitle} description={t.auth.newPasswordDescription} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-3">
          {/* 비밀번호 관리자가 어느 계정의 새 비밀번호인지 알도록 (읽기 전용) */}
          <input
            type="email"
            name="email"
            autoComplete="username"
            aria-label={t.auth.accountEmail}
            value={email}
            readOnly
            className={`${inputClass} text-white/50`}
          />
          <input
            type="password"
            name="new-password"
            autoComplete="new-password"
            aria-label={t.auth.newPassword}
            placeholder={t.auth.newPasswordPlaceholder}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={inputClass}
            minLength={6}
            required
          />
          <input
            type="password"
            name="new-password-confirm"
            autoComplete="new-password"
            aria-label={t.auth.newPasswordConfirm}
            placeholder={t.auth.newPasswordConfirm}
            value={passwordConfirm}
            onChange={(e) => setPasswordConfirm(e.target.value)}
            className={inputClass}
            required
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg shadow-cyan-900/20 text-sm"
        >
          {loading ? t.auth.processing : t.auth.changePassword}
        </button>
      </form>
    </AuthDialog>
  )
}
