import { describe, it, expect } from 'vitest'
import { getFlagEmoji, countryLabel } from './city-chat'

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
})
