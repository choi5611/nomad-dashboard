import { describe, it, expect } from 'vitest'
import { getFlagEmoji } from './city-chat'

describe('getFlagEmoji', () => {
  it('두 글자 국가 코드는 국기 (소문자도)', () => {
    expect(getFlagEmoji('KR')).toBe('🇰🇷')
    expect(getFlagEmoji('jp')).toBe('🇯🇵')
  })

  it.each(['', 'HANS', '419', 'K', 'K1', 'KOR'])('두 글자 알파벳이 아닌 %j 는 깨진 글자 대신 빈 문자열', (code) => {
    expect(getFlagEmoji(code)).toBe('')
  })
})
