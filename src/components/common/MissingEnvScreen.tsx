import { useT } from '@/store/useLocale'

// .env 없이 띄우면 흰 화면 대신 설정 방법을 보여 준다 (main.tsx가 앱 대신 렌더)
export function MissingEnvScreen() {
  const t = useT()
  return (
    <div className="flex min-h-screen items-center justify-center bg-black p-6 text-white">
      <div className="max-w-md space-y-3 text-sm leading-relaxed text-white/70">
        <h1 className="text-lg font-bold text-white">{t.dashboard.envTitle}</h1>
        <p>
          {t.dashboard.envCopy} <code>.env.example</code> → <code>.env</code>
        </p>
        <p>
          {t.dashboard.envFill} <code>VITE_SUPABASE_URL</code>, <code>VITE_SUPABASE_ANON_KEY</code>
        </p>
        <p>{t.dashboard.envRestart}</p>
      </div>
    </div>
  )
}
