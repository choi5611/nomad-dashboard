import { describe, it, expect, afterEach } from 'vitest'
import { formatDate } from './formatDate'
import { useLocale } from '@/store/useLocale'

// 낮 12시(UTC)라 어느 시간대에서 돌려도 날짜가 같다
const D = '2026-12-05T12:00:00Z'

describe('formatDate (BUG-39)', () => {
  it('되어야 함: 언어마다 그 언어의 중간 길이 — 월 이름이라 12/5와 5/12가 헷갈리지 않는다', () => {
    expect(formatDate(D, 'ko-KR')).toBe('2026. 12. 5.')
    expect(formatDate(D, 'en-US')).toBe('Dec 5, 2026')
    expect(formatDate(D, 'en-GB')).toBe('5 Dec 2026')
  })

  describe('locale을 안 주면 부르는 때의 화면 언어 (D-56)', () => {
    afterEach(async () => {
      await useLocale.getState().setLocale('ko')
    })

    it('되어야 함: 기본 한국어 → 영어로 바꾸면 영어 형식, 되돌리면 한국어', async () => {
      expect(formatDate(D)).toBe('2026. 12. 5.')
      await useLocale.getState().setLocale('en')
      expect(formatDate(D)).toBe('Dec 5, 2026')
      await useLocale.getState().setLocale('ko')
      expect(formatDate(D)).toBe('2026. 12. 5.')
    })

    it('엣지: locale을 직접 주면 화면 언어보다 그 값', async () => {
      await useLocale.getState().setLocale('en')
      expect(formatDate(D, 'en-GB')).toBe('5 Dec 2026')
    })
  })

  it('문자열·숫자·Date 모두 같은 날짜', () => {
    const ms = Date.parse(D)
    expect(formatDate(ms, 'en-US')).toBe('Dec 5, 2026')
    expect(formatDate(new Date(ms), 'en-US')).toBe('Dec 5, 2026')
  })

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['빈 문자열', ''],
    ['날짜가 아닌 문자열', 'not-a-date'],
  ])('막혀야 함: %s면 "Invalid Date"나 1970년이 아니라 빈 값', (_label, value) => {
    expect(formatDate(value)).toBe('')
  })

  it('엣지: 0(1970-01-01)은 실제 값이라 날짜로 보여 준다', () => {
    expect(formatDate(0, 'en-US')).toMatch(/1970|1969/) // 시간대에 따라 12월 31일
  })
})
