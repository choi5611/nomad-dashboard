// .env 없이 띄우면 흰 화면 대신 설정 방법을 보여 준다 (main.tsx가 앱 대신 렌더)
export function MissingEnvScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-black p-6 text-white">
      <div className="max-w-md space-y-3 text-sm leading-relaxed text-white/70">
        <h1 className="text-lg font-bold text-white">Supabase 설정이 필요해요</h1>
        <p>
          <code>.env.example</code>을 <code>.env</code>로 복사하고 <code>VITE_SUPABASE_URL</code>,{' '}
          <code>VITE_SUPABASE_ANON_KEY</code>를 채운 뒤 개발 서버를 다시 시작하세요. 배포라면 환경 변수를 넣고 다시
          배포하세요.
        </p>
      </div>
    </div>
  )
}
