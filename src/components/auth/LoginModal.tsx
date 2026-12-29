import { useRef, useState } from "react"
import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile"
import { Github, Mail } from "lucide-react"
import { supabase } from "@/lib/supabase"
import { toast } from "sonner"
import AuthDialog from "./AuthDialog"
import { authErrorMessage } from "./authErrorMessage"
import { keepSharedPostForLogin } from "@/hooks/useSharedPostLink"
import { getT, useLocale, useT } from "@/store/useLocale"
import PolicyChangeNotice from "@/components/common/PolicyChangeNotice"

interface LoginModalProps {
  isOpen: boolean
  onClose: () => void
}

type Provider = 'github' | 'google'
type View = 'signin' | 'signup' | 'forgot'

export default function LoginModal({ isOpen, onClose }: LoginModalProps) {
  const t = useT()
  const locale = useLocale((state) => state.locale)
  const legalHash = locale === 'en' ? '#en' : ''
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [passwordConfirm, setPasswordConfirm] = useState("")
  const [loading, setLoading] = useState(false)
  const [view, setView] = useState<View>('signin')
  const captchaRef = useRef<TurnstileInstance>(null)
  const [captchaToken, setCaptchaToken] = useState<string>()
  const [captchaFailed, setCaptchaFailed] = useState(false)

  if (!isOpen) return null
  const isSignUp = view === 'signup'
  // 가입·로그인·비밀번호 찾기의 봇 방지(Cloudflare Turnstile, D-88). 키가 없는 빌드(개발·단위 테스트)에선 띄우지 않음
  const captchaSiteKey: string | undefined = import.meta.env.VITE_TURNSTILE_SITE_KEY || undefined

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    // 가입은 한 번 더 입력받아 오타 난 비밀번호로 계정이 만들어지지 않게
    if (isSignUp && password !== passwordConfirm) {
      toast.error(getT().auth.passwordMismatch)
      return
    }
    setLoading(true)

    try {
      if (view === 'forgot') {
        // 링크를 누르면 이 주소로 돌아와 App이 PASSWORD_RECOVERY 이벤트로 새 비밀번호 창을 띄움
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin, captchaToken })
        if (error) throw error
        // 없는 이메일에도 서버는 성공을 줘서(가입 여부 숨김) 문구도 "가입한 이메일이면"
        toast.success(getT().auth.resetSent, { description: getT().auth.resetSentDetail })
        setView('signin')
      } else if (isSignUp) {
        // 인증·비밀번호 찾기 메일 템플릿이 user_metadata.locale로 언어를 고름 (supabase/templates/)
        const { error } = await supabase.auth.signUp({ email, password, options: { captchaToken, data: { locale } } })
        if (error) throw error
        toast.success(getT().auth.signupSent, { description: getT().auth.signupSentDetail })
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } })
        if (error) throw error
        toast.success(getT().auth.signedIn)
        onClose()
      }
    } catch (error) {
      toast.error(authErrorMessage(error))
    } finally {
      setLoading(false)
      // 토큰은 한 번만 쓸 수 있어 시도마다 새로 받음
      if (captchaSiteKey) {
        setCaptchaToken(undefined)
        captchaRef.current?.reset()
      }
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
    <AuthDialog title={t.auth.views[view].title} description={t.auth.views[view].description} onClose={onClose}>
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
                {t.auth.continueWithGoogle}
              </button>
              <button
                type="button"
                onClick={() => handleOAuthLogin('github')}
                className="flex items-center justify-center gap-3 py-3 bg-[#24292e] hover:bg-[#2c3238] border border-white/10 rounded-xl text-white font-semibold transition-all shadow-lg"
              >
                <Github className="w-5 h-5" />
                {t.auth.continueWithGithub}
              </button>
            </div>

            <div className="relative py-4">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-white/5"></div>
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-slate-900 px-2 text-white/50 font-medium">{t.auth.orEmail}</span>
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
                aria-label={t.auth.email}
                placeholder={t.auth.email}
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
                aria-label={t.auth.password}
                placeholder={t.auth.password}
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
                aria-label={t.auth.passwordConfirm}
                placeholder={t.auth.passwordConfirm}
                value={passwordConfirm}
                onChange={(e) => setPasswordConfirm(e.target.value)}
                className={inputClass}
                required
              />
            )}
          </div>
          {captchaSiteKey && (
            <>
              <Turnstile
                ref={captchaRef}
                siteKey={captchaSiteKey}
                options={{ theme: 'dark', size: 'flexible' }}
                onSuccess={(token) => {
                  setCaptchaToken(token)
                  setCaptchaFailed(false)
                }}
                onExpire={() => setCaptchaToken(undefined)}
                onError={() => {
                  setCaptchaToken(undefined)
                  setCaptchaFailed(true)
                }}
              />
              {captchaFailed && <p role="alert" className="text-center text-xs text-red-400">{t.auth.captchaFailed}</p>}
            </>
          )}
          <button
            type="submit"
            // 위젯을 못 불러오면 잠그지 않고 서버에 맡김 (서버가 CAPTCHA를 요구하기 전이면 그대로 로그인, 요구하면 서버가 막음)
            disabled={loading || (!!captchaSiteKey && !captchaToken && !captchaFailed)}
            className="w-full py-3.5 bg-cyan-600 hover:bg-cyan-500 disabled:opacity-50 text-white font-bold rounded-xl transition-all shadow-lg shadow-cyan-900/20 text-sm"
          >
            {loading ? t.auth.processing : t.auth.views[view].submit}
          </button>
          {isSignUp && <p className="text-center text-[11px] text-white/60">{t.auth.signupNotice}</p>}
        </form>

        {view === 'signin' && (
          <button
            type="button"
            onClick={() => setView('forgot')}
            className="block mx-auto text-sm text-white/60 hover:text-white/70 transition-colors"
          >
            {t.auth.forgotPassword}
          </button>
        )}

        <p className="text-center text-sm text-white/60 mt-6">
          {view === 'signin' ? t.auth.noAccount : view === 'signup' ? t.auth.haveAccount : t.auth.rememberedPassword}
          <button
            type="button"
            onClick={() => setView(view === 'signin' ? 'signup' : 'signin')}
            className="ml-2 text-cyan-400 hover:text-cyan-300 font-medium transition-colors"
          >
            {view === 'signin' ? t.auth.goSignup : t.auth.goSignin}
          </button>
        </p>

        {/* 구글·깃허브 버튼으로도 가입되므로 로그인·가입 화면 모두에 고지. 새 탭으로 열어 입력한 내용을 잃지 않게 (D-58) */}
        {view !== 'forgot' && (
          <p className="text-center text-[11px] text-white/50 mt-4">
            {t.auth.legalPrefix}
            <a href={`/terms.html${legalHash}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/80">{t.common.termsOfService}</a>
            {t.auth.legalJoin}
            <a href={`/privacy.html${legalHash}`} target="_blank" rel="noopener noreferrer" className="underline hover:text-white/80">{t.common.privacyPolicy}</a>
            {t.auth.legalSuffix}
          </p>
        )}
        {view !== 'forgot' && <PolicyChangeNotice className="text-center mt-1" />}
      </div>
    </AuthDialog>
  )
}
