import * as THREE from 'three'

export const GLOBE_RADIUS = 5

/**
 * 위도(Latitude)와 경도(Longitude)를 3D Vector3 좌표로 변환합니다.
 *
 * 공식 출처: https://gist.github.com/nicoptere/2f2571db4b454bb18cd9
 * Three.js earth 텍스처와 호환되는 표준 공식
 */
export function getPositionFromLatLon(lat: number, lng: number, radius = GLOBE_RADIUS) {
  const phi = (90 - lat) * (Math.PI / 180)
  const theta = (lng + 90) * (Math.PI / 180)

  const x = radius * Math.sin(phi) * Math.sin(theta)
  const y = radius * Math.cos(phi)
  const z = radius * Math.sin(phi) * Math.cos(theta)

  return new THREE.Vector3(x, y, z)
}

// 라벨 크기: drei Html의 distanceFactor는 카메라 거리만 봐서 화면 크기와 상관없이 같은 픽셀로 그린다.
// 지구본이 화면에 그려지는 크기는 캔버스 높이에 비례(세로 fov)하므로 라벨도 높이에 비례시켜 지구본 대비 크기를 맞춘다
// (기준: 높이 720px에서 예전 크기 그대로. 0.75~1.15배 — 큰 화면에서 더 키우면 도시가 몰린 유럽에서 라벨끼리 많이 겹침)
const LABEL_DISTANCE_FACTOR = 8
export const labelDistanceFactor = (canvasHeight: number) =>
  LABEL_DISTANCE_FACTOR * Math.min(1.15, Math.max(0.75, canvasHeight / 720))

// 이름표가 화면에서 이 배율(이름표 높이 12.8~25.6px)보다 작거나 크게 그려지지 않게 (예전: 가장 멀리서 높이 3~4px라 못 읽음, 가장 가까이서 28~30px).
// 시작 화면과 도시를 고른 화면(휴대폰 약 0.85, 노트북 1.39, 큰 모니터 1.598배 — distanceFactor가 9.2에서 멈춰 이보다 커지지 않음)은 그대로
export const LABEL_MIN_SCALE = 0.8
export const LABEL_MAX_SCALE = 1.6
// drei Html(distanceFactor)이 그리는 배율과 같은 식으로 계산해, 범위 밖이면 범위 끝으로 되돌리는 보정 배율
export function labelScaleCorrection(distanceFactor: number, pinDistance: number, fovDeg: number) {
  const s = distanceFactor / (2 * Math.tan((fovDeg * Math.PI) / 360) * pinDistance)
  return Math.min(LABEL_MAX_SCALE, Math.max(LABEL_MIN_SCALE, s)) / s
}

// 가장 멀리 뺄 수 있는 거리. 50이면 노트북에서 지구본이 지름 175px 점이 됨 → 30 (노트북 약 290px, 휴대폰은 거의 화면 폭)
export const MAX_CAMERA_DISTANCE = 30

// 도시를 고르면 카메라를 지구 중심에서 이 거리에 둔다. 화면 맞춤이 세로 fov 기준이라 세로로 긴 화면(휴대폰)에서는
// 거리 12면 지구본이 화면 폭의 2배로 그려져 양옆이 잘리고 라벨이 몰림 → 지구본 지름이 화면 폭의 1.5배를 넘지 않게 뒤로 뺀다
// (지름 px = 높이/tan(fov/2) · R/√(d²−R²) ≤ 1.5·폭). 가로 화면·태블릿은 12 그대로
const CITY_DISTANCE = 12
export function cityCameraDistance(aspect: number, fovDeg = 45) {
  const k = GLOBE_RADIUS / (Math.tan((fovDeg * Math.PI) / 360) * 1.5 * aspect)
  return Math.max(CITY_DISTANCE, Math.sqrt(GLOBE_RADIUS ** 2 + k * k))
}

type Box = { left: number; top: number; right: number; bottom: number }
// 앞 순서가 이김: 이미 남긴 이름표와 겹치는(맞닿기만 한 건 아님) 이름표의 번호. 크기가 0인 상자(아직 안 그려짐)는 판정에서 뺌
export function hiddenByOverlap(boxes: Box[]): Set<number> {
  const kept: Box[] = []
  const hidden = new Set<number>()
  boxes.forEach((b, i) => {
    if (b.right <= b.left && b.bottom <= b.top) return
    const hit = kept.some((k) => b.left < k.right && b.right > k.left && b.top < k.bottom && b.bottom > k.top)
    if (hit) hidden.add(i)
    else kept.push(b)
  })
  return hidden
}
