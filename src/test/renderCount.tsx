import { Profiler, type ReactElement } from 'react'
import { render, act } from '@testing-library/react'
import { useStore } from '@/store/useStore'

/** 그린 뒤(마운트·마운트 effect 이후) 다시 그린 횟수를 센다 (React Profiler의 update 커밋) */
export function renderCountingUpdates(ui: ReactElement) {
  const counter = { updates: 0 }
  render(
    <Profiler id="counted" onRender={(_id, phase) => void (phase !== 'mount' && counter.updates++)}>
      {ui}
    </Profiler>,
  )
  counter.updates = 0
  return counter
}

/** 지구본을 돌리고 놓기를 반복할 때 스토어에서 바뀌는 값 (Scene의 controlend → pauseRotation, 5초 뒤 자동 회전 재개) */
export function rotateGlobe(times = 10) {
  for (let i = 0; i < times; i++) {
    act(() => useStore.setState({ isAutoRotating: false, lastInteraction: Date.now() + i }))
    act(() => useStore.setState({ isAutoRotating: true }))
  }
}
