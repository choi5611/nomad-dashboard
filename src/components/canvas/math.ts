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

// 도시를 고르면 카메라를 지구 중심에서 이 거리에 둔다. 화면 맞춤이 세로 fov 기준이라 세로로 긴 화면(휴대폰)에서는
// 거리 12면 지구본이 화면 폭의 2배로 그려져 양옆이 잘리고 라벨이 몰림 → 지구본 지름이 화면 폭의 1.5배를 넘지 않게 뒤로 뺀다
// (지름 px = 높이/tan(fov/2) · R/√(d²−R²) ≤ 1.5·폭). 가로 화면·태블릿은 12 그대로
const CITY_DISTANCE = 12
export function cityCameraDistance(aspect: number, fovDeg = 45) {
  const k = GLOBE_RADIUS / (Math.tan((fovDeg * Math.PI) / 360) * 1.5 * aspect)
  return Math.max(CITY_DISTANCE, Math.sqrt(GLOBE_RADIUS ** 2 + k * k))
}
