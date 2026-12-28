import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'framer-motion'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/common/ErrorBoundary'
import { MissingEnvScreen } from './components/common/MissingEnvScreen'
import { isSupabaseConfigured } from './lib/supabase'
import { reloadOnceOnChunkError, watchForNewVersion } from './lib/appUpdate'
import { loadSentry } from './lib/sentry'
import { detectLocale, savedLocale, useLocale } from './store/useLocale'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60, // 1 minute
      refetchOnWindowFocus: false,
      // 다시 연결되면 화면에 있는 데이터는 신선도와 상관없이 다시 받음 (끊긴 사이 실시간 이벤트를 놓쳤을 수 있음)
      refetchOnReconnect: 'always',
    },
  },
})

const render = () => createRoot(document.getElementById('root')!).render(
  isSupabaseConfigured ? (
    <StrictMode>
      <ErrorBoundary>
        <QueryClientProvider client={queryClient}>
          {/* OS '동작 줄이기'(A11Y-04)면 framer-motion의 이동·확대 애니메이션을 끔 (투명도 변화는 유지) */}
          <MotionConfig reducedMotion="user">
            <App />
          </MotionConfig>
        </QueryClientProvider>
      </ErrorBoundary>
    </StrictMode>
  ) : (
    <MissingEnvScreen />
  ),
)

// 화면 언어 사전을 받은 뒤 그린다 (영어 사용자가 한국어를 잠깐 보지 않게, D-56). 받지 못하면 첫 번들의 한국어로
useLocale.getState().setLocale(detectLocale(), savedLocale() !== null).catch(() => {}).finally(render)

if (import.meta.env.PROD) {
  // 배포 뒤 옛 페이지: 없어진 청크를 부르다 실패하면 한 번 새로고침, 탭으로 돌아오면 새 버전 안내
  reloadOnceOnChunkError()
  watchForNewVersion(new URL(import.meta.url).pathname)
}

// 오류 모니터링은 첫 화면을 불러온 뒤에 (D-70)
window.addEventListener('load', () => void loadSentry(), { once: true })

// PWA 서비스 워커는 운영 빌드에서만 등록 (개발 서버에선 HMR 응답과 섞여 혼란. e2e는 vite preview로 운영 빌드를 검사)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js').catch((error) => {
      console.error('Service Worker registration failed:', error)
    })
  })
}
