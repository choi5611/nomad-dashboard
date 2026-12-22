import { useState } from "react"
import { supabase } from "@/lib/supabase"
import { useAuth } from "@/store/useAuth"
import { toast } from "sonner"
import AuthDialog from "./AuthDialog"
import { authErrorMessage } from "./authErrorMessage"

interface NewPasswordModalProps {
  onClose: () => void
}

// 비밀번호 재설정 메일의 링크로 들어오면(PASSWORD_RECOVERY) 새 비밀번호를 받는 창. 이때는 링크 세션으로 이미 로그인된 상태
export default function NewPasswordModal({ onClose }: NewPasswordModalProps) {
  const email = useAuth((s) => s.user?.email ?? "")
  const [password, setPassword] = useState("")
  const [passwordConfirm, setPasswordConfirm] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password !== passwordConfirm) {
      toast.error("비밀번호가 서로 달라요. 다시 확인해 주세요.")
      return
    }
    setLoading(true)
    const { error } = await supabase.auth.updateUser({ password })
    setLoading(false)
    if (error) {
      toast.error(authErrorMessage(error))
      return
    }
    toast.success("비밀번호를 바꿨어요. 다음부터 새 비밀번호로 로그인하세요.")
    onClose()
  }

  const inputClass = "w-full bg-white/5 border border-white/10 rounded-xl p-3.5 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 transition-all text-sm"

  return (
    <AuthDialog title="새 비밀번호 설정" description="앞으로 로그인할 때 쓸 비밀번호를 입력해 주세요." onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-3">
          {/* 비밀번호 관리자가 어느 계정의 새 비밀번호인지 알도록 (읽기 전용) */}
          <input
            type="email"
            name="email"
            autoComplete="username"
            aria-label="계정 이메일"
            value={email}
            readOnly
            className={`${inputClass} text-white/50`}
          />
          <input
            type="password"
            name="new-password"
            autoComplete="new-password"
            aria-label="새 비밀번호"
            placeholder="새 비밀번호 (6자 이상)"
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
            aria-label="새 비밀번호 확인"
            placeholder="새 비밀번호 확인"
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
          {loading ? "처리 중..." : "비밀번호 바꾸기"}
        </button>
      </form>
    </AuthDialog>
  )
}
