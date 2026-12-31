import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl'

// 약한 기기에서 지도를 가볍게: 위성 사진 조각을 덜 받고, 고도 색·산 그림자를 빼고, 화면 픽셀을 줄임
// (12-31 측정: 그래픽카드 없는 조건에서 확대·축소가 가장 느린 곳이 이 셋. 앱 코드는 1% 미만)
const HEAVY_LAYERS = ['relief', 'hills']
const SLOW_FRAME_MS = 50 // 20fps보다 느리면
const SAMPLE_FRAMES = 24 // 이만큼 그려 보고 절반 넘게 느리면 (평균으로 보면 셰이더 준비 때 한 번 길게 멈춘 좋은 기기도 걸림)

/** 그래픽카드 없이 CPU로 그리는지 */
export const isSoftwareRenderer = (renderer: string) => /swiftshader|llvmpipe|software|basic render/i.test(renderer)

/** 처음부터 가볍게 시작할 기기: 메모리 4GB 이하, 코어 4개 이하, 데이터 절약 켬, 그래픽카드 없이 그림.
 *  사파리·파이어폭스는 메모리를 안 알려 주고 코어 수도 줄여서 말할 수 있어 여기선 판단하지 않음 (watchSlowFrames가 봄) */
export function isWeakDevice(renderer: string): boolean {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  const small = nav.deviceMemory !== undefined && (nav.deviceMemory <= 4 || nav.hardwareConcurrency <= 4)
  return small || !!nav.connection?.saveData || isSoftwareRenderer(renderer)
}

/** 화면 배율 3(휴대폰)은 2배로 충분 — 픽셀 수가 절반 아래로 줆. 가벼운 지도는 1배, 촘촘한 화면(2배 이상)은 글자가 흐리지 않게 1.5배 */
export function mapPixelRatio(light: boolean) {
  const dpr = window.devicePixelRatio || 1
  return Math.min(dpr, light ? (dpr >= 2 ? 1.5 : 1) : 2)
}

export function lightStyle(style: StyleSpecification): StyleSpecification {
  const nasa = style.sources.nasa
  return {
    ...style,
    sources: nasa?.type === 'raster' ? { ...style.sources, nasa: { ...nasa, tileSize: 512 } } : style.sources,
    layers: style.layers.filter((l) => !HEAVY_LAYERS.includes(l.id)),
  }
}

/** 지도를 움직이는 동안 실제로 버벅이면 한 번 가볍게 바꾸고 onSlow를 부른다. 돌려주는 함수로 그만 봄 */
export function watchSlowFrames(map: MapLibreMap, onSlow: () => void): () => void {
  let last = 0
  let frames = 0
  let slow = 0
  const stop = () => { map.off('render', onRender) }
  const onRender = () => {
    const now = performance.now()
    const gap = now - last
    last = now
    // 멈춰 있던 시간·탭을 숨긴 시간은 빼고, 이어서 움직이는 동안만
    if (!map.isMoving() || gap > 1000) return
    if (gap > SLOW_FRAME_MS) slow++
    if (++frames < SAMPLE_FRAMES) return
    if (slow > SAMPLE_FRAMES / 2) {
      stop()
      for (const id of HEAVY_LAYERS) if (map.getLayer(id)) map.removeLayer(id)
      map.setPixelRatio(mapPixelRatio(true))
      onSlow()
    }
    frames = slow = 0
  }
  map.on('render', onRender)
  return stop
}
