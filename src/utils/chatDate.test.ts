import { describe, it, expect, afterEach } from 'vitest'
import { dayBreakLabel, chatListTime } from './chatDate'
import { useLocale } from '@/store/useLocale'

// 기기 시간대 기준 (테스트도 로컬 시각으로 만든다)
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString()
const now = new Date(2026, 11, 22, 9, 0)

describe('dayBreakLabel 채팅 날짜 구분선 (BUG-32)', () => {
  it('첫 메시지에는 항상 구분선 — 오늘·어제·그 전은 날짜(요일)', () => {
    expect(dayBreakLabel(at(2026, 12, 22, 0, 1), undefined, now)).toBe('오늘')
    expect(dayBreakLabel(at(2026, 12, 21, 23, 59), undefined, now)).toBe('어제')
    expect(dayBreakLabel(at(2026, 12, 20), undefined, now)).toBe('12월 20일 (일)')
  })

  it('막혀야 함: 앞 메시지와 같은 날이면 구분선 없음 (자정 직전·직후는 다른 날)', () => {
    expect(dayBreakLabel(at(2026, 12, 21, 23, 59), at(2026, 12, 21, 0, 0), now)).toBeNull()
    expect(dayBreakLabel(at(2026, 12, 22, 0, 0), at(2026, 12, 21, 23, 59), now)).toBe('오늘')
  })

  it('엣지: 올해가 아니면 연도까지', () => {
    expect(dayBreakLabel(at(2025, 12, 31), undefined, now)).toMatch(/^2025년 12월 31일/)
  })
})

describe('dayBreakLabel 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await useLocale.getState().setLocale('ko')
  })

  it('되어야 함: 영어 화면이면 Today·Yesterday·영어 날짜 (ko-KR로 박혀 있지 않음)', async () => {
    await useLocale.getState().setLocale('en')
    expect(dayBreakLabel(at(2026, 12, 22, 0, 1), undefined, now)).toBe('Today')
    expect(dayBreakLabel(at(2026, 12, 21, 23, 59), undefined, now)).toBe('Yesterday')
    expect(dayBreakLabel(at(2026, 12, 20), undefined, now)).toBe('Sun, December 20')
  })
})

describe('chatListTime 대화 목록의 마지막 메시지 시각 (D-03)', () => {
  it('오늘은 시각, 어제는 어제, 올해는 월·일, 그 전은 연도까지', () => {
    expect(chatListTime(at(2026, 12, 22, 8, 5), now)).toMatch(/08:05/)
    expect(chatListTime(at(2026, 12, 21, 23, 59), now)).toBe('어제')
    expect(chatListTime(at(2026, 12, 20), now)).toBe('12월 20일')
    expect(chatListTime(at(2025, 12, 31), now)).toMatch(/^2025\. 12\. 31\.$/)
  })

  it('엣지: 자정 직후는 오늘, 기기 시계가 조금 늦어 미래 시각이어도 시각으로', () => {
    expect(chatListTime(at(2026, 12, 22, 0, 0), now)).toMatch(/00:00|12:00/)
    expect(chatListTime(at(2026, 12, 22, 9, 1), now)).toMatch(/09:01/)
  })
})
