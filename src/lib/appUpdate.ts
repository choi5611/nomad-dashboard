import { toast } from 'sonner'
import { getT } from '@/store/useLocale'

const RELOAD_AT_KEY = 'nomad_chunk_reload_at'
const RELOAD_GUARD_MS = 10_000

/**
 * 배포 뒤 열려 있던 옛 페이지가 이미 지워진 청크(지구본 등)를 요청해 실패하면 새로고침해 새 버전을 받는다.
 * 새로고침한 뒤에도 바로 또 실패하면(서버 문제 등) 반복하지 않게 10초 안에는 한 번만.
 * vite:preloadError는 Vite가 동적 import(청크·CSS) 실패 때 window에 보내는 이벤트.
 */
export function reloadOnceOnChunkError(reload = () => window.location.reload()) {
  const onError = () => {
    if (Date.now() - Number(sessionStorage.getItem(RELOAD_AT_KEY)) < RELOAD_GUARD_MS) return
    sessionStorage.setItem(RELOAD_AT_KEY, String(Date.now()))
    reload()
  }
  window.addEventListener('vite:preloadError', onError)
  return () => window.removeEventListener('vite:preloadError', onError)
}

/**
 * 열어 둔 탭이 새 배포를 알 수 있게, 탭으로 돌아올 때 index.html이 아직 지금 실행 중인 진입 파일(해시 이름)을 가리키는지 본다.
 * 다르면 "새 버전이 있어요 · 새로고침" 토스트를 한 번 띄운다.
 */
export function watchForNewVersion(entryPath: string) {
  let notified = false
  const check = async () => {
    if (notified || document.visibilityState !== 'visible') return
    try {
      const res = await fetch('/', { cache: 'no-store' })
      if (!res.ok || (await res.text()).includes(entryPath)) return
    } catch {
      return // 오프라인 등: 다음에 탭으로 돌아올 때 다시 확인
    }
    notified = true
    // id: 확인이 겹쳐도 토스트는 하나
    const t = getT().system
    toast(t.newVersion, {
      id: 'new-version',
      duration: Infinity,
      action: { label: t.reload, onClick: () => window.location.reload() },
    })
  }
  document.addEventListener('visibilitychange', check)
  return () => document.removeEventListener('visibilitychange', check)
}
