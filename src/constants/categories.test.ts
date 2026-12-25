import { describe, it, expect, afterEach } from 'vitest'
import { AlertTriangle, Building2, Coffee, Utensils } from 'lucide-react'
import { postCategory } from './categories'
import { useLocale } from '@/store/useLocale'

describe('postCategory (CH-02 카테고리 정의 한 벌)', () => {
  it('되어야 함: 피드·내 활동이 같은 아이콘·라벨 (예전엔 내 활동의 팁 아이콘이 커피, 카페는 "기타")', () => {
    expect(postCategory('experience')).toEqual({ icon: Building2, label: '경험담' })
    expect(postCategory('restaurant')).toEqual({ icon: Utensils, label: '맛집' })
    expect(postCategory('cafe')).toEqual({ icon: Coffee, label: '카페' })
    expect(postCategory('tip')).toEqual({ icon: AlertTriangle, label: '팁' })
  })

  it('엣지: 모르는 값·빈 값·대소문자 다른 값은 "기타"', () => {
    for (const c of ['users', 'emergency', '', 'TIP']) expect(postCategory(c)).toEqual({ icon: Building2, label: '기타' })
  })

  it('막혀야 함: Object.prototype 이름(사용자가 API로 넣을 수 있음)도 "기타" — 객체 조회였으면 아이콘 자리에 Object가 들어가 카드가 깨짐', () => {
    for (const c of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      expect(postCategory(c)).toEqual({ icon: Building2, label: '기타' })
    }
  })
})

describe('postCategory 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await useLocale.getState().setLocale('ko')
  })

  it('되어야 함: 부르는 때의 언어로 라벨 (모양 {icon, label}은 그대로), 모르는 값은 Other', async () => {
    await useLocale.getState().setLocale('en')
    expect(postCategory('restaurant')).toEqual({ icon: Utensils, label: 'Food' })
    expect(postCategory('constructor')).toEqual({ icon: Building2, label: 'Other' })
  })
})
