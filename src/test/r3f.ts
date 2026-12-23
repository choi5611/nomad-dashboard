import { createRoot, act, advance, extend } from '@react-three/fiber'
import type { RootState } from '@react-three/fiber'
import type { ReactNode } from 'react'
import * as THREE from 'three'

// <Canvas>가 하던 등록. createRoot를 직접 쓰므로 여기서 함
extend(THREE as never)

/**
 * WebGL이 없는 jsdom에서 R3F 트리를 실제 reconciler·useFrame으로 돌린다.
 * 렌더러는 아무것도 그리지 않는 가짜이고, 프레임은 step()으로 직접 넘긴다.
 */
export async function renderR3F(
  ui: ReactNode,
  { dpr, size = { width: 800, height: 600 } }: { dpr?: number | [number, number]; size?: { width: number; height: number } } = {},
) {
  const canvas = document.createElement('canvas')
  document.body.appendChild(canvas)
  const gl = { render() {}, setPixelRatio() {}, setSize() {}, domElement: canvas } as unknown as THREE.WebGLRenderer
  const root = createRoot(canvas)
  let store!: { getState: () => RootState }
  await act(async () => {
    await root.configure({
      gl,
      dpr,
      frameloop: 'never',
      size: { ...size, top: 0, left: 0 },
      camera: { position: [0, 0, 20], fov: 45 },
    })
    store = root.render(ui)
  })
  let time = 0
  return {
    state: () => store.getState(),
    rerender: (next: ReactNode) => act(async () => { root.render(next) }),
    step: (frames = 1) => act(async () => {
      for (let i = 0; i < frames; i++) advance((time += 16))
    }),
    unmount: () => act(async () => { root.unmount(); canvas.remove() }),
  }
}
