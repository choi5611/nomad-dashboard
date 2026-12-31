import { describe, it, expect } from 'vitest'
import { LANDMARKS, landmarkKey } from './landmarkModels'
import { landmarkPx, pickLandmarks } from './landmarks3d'

const box = (left: number, top = 100, size = 50) => ({ left, top, right: left + size, bottom: top + size })

describe('pickLandmarks', () => {
  it('겹치면 앞 순서만 남긴다', () => {
    expect(pickLandmarks([box(0), box(30), box(100)], 800, 600)).toEqual([0, 2])
  })
  it('화면 밖에 있는 것은 자리를 차지하지 않는다', () => {
    expect(pickLandmarks([box(-200), box(900), box(10, -80), box(10, 700), box(10)], 800, 600)).toEqual([4])
  })
  it('정한 수까지만 고른다', () => {
    expect(pickLandmarks(Array.from({ length: 12 }, (_, i) => box(i * 60)), 2000, 600)).toHaveLength(8)
    expect(pickLandmarks([box(0), box(60), box(120)], 800, 600, 2)).toEqual([0, 1])
  })
  it('후보가 없으면 빈 목록', () => expect(pickLandmarks([], 800, 600)).toEqual([]))
})

describe('landmarkPx', () => {
  it('멀리선 작고 가까울수록 커지다가 멈춘다', () => {
    expect(landmarkPx(1, 800)).toBeLessThan(80)
    expect(landmarkPx(4, 800)).toBeGreaterThan(landmarkPx(3, 800))
    expect(landmarkPx(6, 800)).toBe(landmarkPx(12, 800))
  })
})

describe('랜드마크 모델', () => {
  it('도시마다 하나뿐이다', () => expect(new Set(LANDMARKS.map((l) => l.key)).size).toBe(LANDMARKS.length))
  it('도시 이름에서 나라를 떼고 찾는다', () => {
    expect(landmarkKey('New York, United States')).toBe('new york')
    expect(landmarkKey('Seoul')).toBe('seoul')
  })
  it.each(LANDMARKS.map((l) => [l.key, l] as const))('%s: 만들어지고 받침 위에 알맞은 크기로 선다', (_, l) => {
    const g = l.build()
    g.computeBoundingBox()
    const { min, max } = g.boundingBox!
    expect([min.x, min.y, min.z, max.x, max.y, max.z].every(Number.isFinite)).toBe(true)
    expect(max.y).toBeGreaterThan(0.3)
    expect(max.y).toBeLessThan(1.08)
    expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(0.5)
    expect(g.attributes.position.count / 3).toBeLessThan(9000)
    g.dispose()
  })
})
