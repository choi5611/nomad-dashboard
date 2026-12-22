import { useSyncExternalStore } from "react"

const subscribe = (onChange: () => void) => {
  window.addEventListener("online", onChange)
  window.addEventListener("offline", onChange)
  return () => {
    window.removeEventListener("online", onChange)
    window.removeEventListener("offline", onChange)
  }
}

// 브라우저가 아는 망 연결 여부 (와이파이는 붙었지만 인터넷이 안 되는 경우는 못 잡음)
export function useOnlineStatus() {
  return useSyncExternalStore(subscribe, () => navigator.onLine)
}
