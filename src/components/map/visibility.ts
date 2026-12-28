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

/** 두 지점 사이의 중심각(도). 지구본 가장자리 근처 핀을 숨기는 데 씀 */
export function angularDistance(a: { lng: number; lat: number }, b: { lng: number; lat: number }): number {
  const r = Math.PI / 180
  const cos = Math.sin(a.lat * r) * Math.sin(b.lat * r) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r)
  return Math.acos(Math.min(1, Math.max(-1, cos))) / r // 반올림으로 1을 조금 넘어도 NaN이 되지 않게
}
