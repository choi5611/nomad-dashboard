import { describe, it, expect, afterEach } from 'vitest'
import { getFlagEmoji, countryLabel, countryHistory } from './city-chat'
import { useLocale } from '@/store/useLocale'

describe('getFlagEmoji', () => {
  it('두 글자 국가 코드는 국기 (소문자도)', () => {
    expect(getFlagEmoji('KR')).toBe('🇰🇷')
    expect(getFlagEmoji('jp')).toBe('🇯🇵')
  })

  it.each(['', 'HANS', '419', 'K', 'K1', 'KOR'])('두 글자 알파벳이 아닌 %j 는 깨진 글자 대신 빈 문자열', (code) => {
    expect(getFlagEmoji(code)).toBe('')
  })
})

describe('countryLabel', () => {
  it('두 글자 국가 코드는 한국어 나라 이름 (소문자도)', () => {
    expect(countryLabel('TH')).toBe('접속 국가: 태국')
    expect(countryLabel('kr')).toBe('접속 국가: 대한민국')
  })

  it.each(['HANS', '419', ''])('엣지: 두 글자가 아닌 %j 도 오류 없이 코드 그대로', (code) => {
    expect(countryLabel(code)).toBe(`접속 국가: ${code}`)
  })

  it('C28: uncertain이면 뒤에 "정확하지 않을 수 있어요", false·생략은 예전 그대로', () => {
    expect(countryLabel('CN', true)).toBe('접속 국가: 중국 · 정확하지 않을 수 있어요')
    expect(countryLabel('CN', false)).toBe('접속 국가: 중국')
    expect(countryLabel('CN')).toBe('접속 국가: 중국')
  })
})

describe('countryHistory', () => {
  const base = { country_code: 'KR', signup_country: 'KR', country_changes: 0, created_at: '2026-12-25T00:00:00+00:00' }

  it('가입 국가가 지금 접속 국가와 같고 바뀐 적이 없으면 빈 문자열 (표시 안 함)', () => {
    expect(countryHistory(base)).toBe('')
  })

  it('가입 국가가 다르면 나라 이름으로, 바뀐 횟수와 함께', () => {
    expect(countryHistory({ ...base, signup_country: 'CN', country_changes: 2 })).toBe('가입 국가: 중국 · 나라 바뀐 횟수 2회')
  })

  it('같은 나라로 돌아왔어도 횟수는 보여 줌', () => {
    expect(countryHistory({ ...base, country_changes: 2 })).toBe('나라 바뀐 횟수 2회')
  })

  it('기록 시작(2026-12-24) 전 가입자의 가입 국가에는 기록 시작일을 붙임', () => {
    expect(countryHistory({ ...base, signup_country: 'CN', created_at: '2026-12-23T23:59:59+00:00' })).toBe('가입 국가: 중국 (2026-12-24부터 기록)')
  })

  it('엣지: 아직 판정 전(가입 국가·접속 국가 없음)이거나 칸이 없는 옛 응답이면 빈 문자열', () => {
    expect(countryHistory({ country_code: null, signup_country: null, country_changes: 0 })).toBe('')
    expect(countryHistory({ country_code: 'KR' })).toBe('')
  })

  it('엣지: 접속 국가가 비었는데 가입 국가만 있으면 가입 국가를 보여 줌', () => {
    expect(countryHistory({ ...base, country_code: null })).toBe('가입 국가: 대한민국')
  })
})

describe('countryLabel·countryHistory 화면 언어 (D-56)', () => {
  afterEach(async () => {
    await useLocale.getState().setLocale('ko')
  })

  it('되어야 함: 영어 화면이면 문구와 나라 이름이 영어로 (같은 함수 이름·인자)', async () => {
    await useLocale.getState().setLocale('en')
    expect(countryLabel('TH')).toBe('Connected from: Thailand')
    expect(countryLabel('TH', true)).toBe('Connected from: Thailand · may be inaccurate')
    expect(countryHistory({ country_code: 'KR', signup_country: 'CN', country_changes: 1, created_at: '2026-12-23T00:00:00+00:00' }))
      .toBe('Signed up in: China (recorded since 2026-12-24) · Country changed once')
  })

  it('회귀: 한국어로 되돌리면 다시 한국어 나라 이름 (언어별로 따로 만든 이름표를 섞지 않음)', async () => {
    await useLocale.getState().setLocale('en')
    countryLabel('TH')
    await useLocale.getState().setLocale('ko')
    expect(countryLabel('TH')).toBe('접속 국가: 태국')
  })
})
