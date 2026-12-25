import { useState } from "react"
import { Github, Mail } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import AuthDialog from "./AuthDialog"
import { authErrorMessage } from "./authErrorMessage"
import { keepSharedPostForLogin } from "@/hooks/useSharedPostLink"

interface LoginModalProps {
  isOpen: boolean
  onClose: () => void
}

type Provider = 'github' | 'google'
type View = 'signin' | 'signup' | 'forgot'

const HEADINGS: Record<View, [title: string, description: string]> = {
  signin: ["Hello Traveler!", "로그인하고 경험을 공유하세요."],
  signup: ["계정 만들기", "노마드 커뮤니티의 일원이 되어보세요."],
  forgot: ["비밀번호 찾기", "가입한 이메일로 비밀번호 재설정 링크를 보내 드려요."],
}

export default function LoginModal({ isOpen, onClose }: LoginModalProps) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [passwordConfirm, setPasswordConfirm] = useState("")
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState<View>('signin')

  if (!isOpen) return null
  const isSignUp = view === 'signup'

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    // 가입은 한 번 더 입력받아 오타 난 비밀번호로 계정이 만들어지지 않게
    if (isSignUp && password !== passwordConfirm) {
      toast.error("비밀번호가 서로 달라요. 다시 확인해 주세요.")
      return
    }
    setLoading(true)

    try {
      if (view === 'forgot') {
        // 링크를 누르면 이 주소로 돌아와 App이 PASSWORD_RECOVERY 이벤트로 새 비밀번호 창을 띄움
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
        if (error) throw error
        // 없는 이메일에도 서버는 성공을 줘서(가입 여부 숨김) 문구도 "가입한 이메일이면"
        toast.success("재설정 메일을 보냈어요.", {
          description: "가입한 이메일이면 곧 링크가 도착해요. 스팸함도 확인해 주세요."
        })
        setView('signin')
      } else if (isSignUp) {
        const { error } = await supabase.auth.signUp({ email, password })
        if (error) throw error
        toast.success("확인 이메일을 보냈습니다!", {
          description: "메일함을 확인하여 계정을 활성화해주세요."
        })
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password })
        if (error) throw error
        toast.success("로그인되었습니다.")
        onClose()
      }
    } catch (error) {
      toast.error(authErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }

  const handleOAuthLogin = async (provider: Provider) => {
    // 쿼리 붙은 redirectTo가 대시보드 허용 목록에 맞는지 확인할 수 없어, 링크로 연 글은 세션에 적어 두고 돌아와서 연다 (D-52)
    keepSharedPostForLogin()
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.origin
      }
    })
    if (error) toast.error(authErrorMessage(error))
  }

  const inputClass = "w-full bg-white/5 border border-white/10 rounded-xl p-3.5 text-white placeholder:text-white/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/40 focus:border-cyan-500/50 transition-all text-sm"

  return (
    <AuthDialog title={HEADINGS[view][0]} description={HEADINGS[view][1]} onClose={onClose}>
      <div className="space-y-3">
        {/* 소셜 로그인 버튼 */}
        {view !== 'forgot' && (
          <>
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => handleOAuthLogin('google')}
                className="flex items-center justify-center gap-3 py-3 bg-white hover:bg-white/90 border border-white/10 rounded-xl text-black font-semibold transition-all shadow-lg"
              >
                <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Google로 시작하기
              </button>
              <button
                type="button"
                onClick={() => handleOAuthLogin('github')}
                className="flex items-center justify-center gap-3 py-3 bg-[#24292e] hover:bg-[#2c3238] border border-white/10 rounded-xl text-white font-semibold transition-all shadow-lg"
              >
                <Github className="w-5 h-5" />
                GitHub으로 시작하기
              </button>
            </div>

            <div className="relative py-4">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/5"></div>
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-slate-900 px-2 text-white/50 font-medium">또는 이메일로 계속하기</span>
              </div>
            </div>
          </>
        )}

        {/* 이메일 로그인 — name·autoComplete로 비밀번호 관리자가 로그인(current)·가입(new)을 구분해 채우고 저장함 */}
        <form onSubmit={handleEmailAuth} className="space-y-4">
          <div className="space-y-3">
            <div className="relative">
              <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-white/20" />
              <input
                type="email"
                name="email"
                autoComplete="username"
                aria-label="이메일 주소"
                placeholder="이메일 주소"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={`${inputClass} pl-11`}
                required
              />
            </div>
            {view !== 'forgot' && (
              <input
                type="password"
                name="password"
                autoComplete={isSignUp ? "new-password" : "current-password"}
                aria-label="비밀번호"
                placeholder="비밀번호"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputClass}
                minLength={isSignUp ? 6 : undefined}
                required
              />
            )}
            {isSignUp && (
              <input
                type="password"
                name="password-confirm"
                autoComplete="new-password"
                aria-label="비밀번호 확인"
                placeholder="비밀번호 확인"
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                className={inputClass}
                required
              />
            )}
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg shadow-cyan-900/20 text-sm"
          >
            {loading ? "처리 중..." : { signin: "로그인", signup: "가입하기", forgot: "재설정 링크 보내기" }[view]}
          </button>
          {isSignUp && <p className="text-center text-[11px] text-white/60">가입하면 다른 사용자에게 접속 국가(나라 단위)가 국기로, 가입 국가와 나라가 바뀐 횟수가 프로필에 보입니다.</p>}
        </form>

        {view === 'signin' && (
          <button
            type="button"
            onClick={() => setView('forgot')}
            className="block mx-auto text-sm text-white/60 hover:text-white/70 transition-colors"
          >
            비밀번호를 잊으셨나요?
          </button>
        )}

        <p className="text-center text-sm text-white/60 mt-6">
          {view === 'signin' ? "아직 계정이 없으신가요?" : view === 'signup' ? "이미 계정이 있으신가요?" : "비밀번호가 생각나셨나요?"}
          <button
            type="button"
            onClick={() => setView(view === 'signin' ? 'signup' : 'signin')}
            className="ml-2 text-cyan-400 hover:text-cyan-300 font-medium transition-colors"
          >
            {view === 'signin' ? "회원가입하기" : "로그인하기"}
          </button>
        </p>
      </div>
    </AuthDialog>
  )
}
