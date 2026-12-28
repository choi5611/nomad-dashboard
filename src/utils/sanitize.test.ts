import { describe, it, expect } from 'vitest'
import { sanitizeSearchQuery, sanitizeHashtag, escapeLikePattern, tidyMessage } from './sanitize'

describe('sanitize utilities', () => {
  describe('sanitizeSearchQuery', () => {
    it('keeps words that contain "script" and quotes', () => {
      expect(sanitizeSearchQuery('TypeScript')).toBe('TypeScript')
      expect(sanitizeSearchQuery('description')).toBe('description')
      expect(sanitizeSearchQuery("don't")).toBe("don't")
    })

    it('trims whitespace', () => {
      expect(sanitizeSearchQuery('  cafe  ')).toBe('cafe')
    })

    it('should limit length to 100 characters', () => {
      const longQuery = 'a'.repeat(150)
      expect(sanitizeSearchQuery(longQuery)).toHaveLength(100)
    })
  })

  describe('sanitizeHashtag', () => {
    it('should only allow alphanumeric, korean, and underscore', () => {
      expect(sanitizeHashtag('노마드_여행123')).toBe('노마드_여행123')
      expect(sanitizeHashtag('hello<script>')).toBe('helloscript')
    })

    it('should limit length to 50 characters', () => {
      const longTag = 'a'.repeat(100)
      expect(sanitizeHashtag(longTag)).toHaveLength(50)
    })

    it('should remove special characters', () => {
      expect(sanitizeHashtag('hello!@#$world')).toBe('helloworld')
    })
  })

  describe('escapeLikePattern (PERF-08)', () => {
    it('되어야 함: 보통 글자·한글은 그대로', () => {
      expect(escapeLikePattern('맛집 cafe')).toBe('맛집 cafe')
    })

    it('막혀야 함: %, _ 는 와일드카드가 아니라 글자 그대로 찾게 이스케이프', () => {
      expect(escapeLikePattern('100%')).toBe('100\\%')
      expect(escapeLikePattern('a_b')).toBe('a\\_b')
    })

    it('엣지: 백슬래시는 먼저 이스케이프, *는 한 글자 와일드카드로 (PostgREST가 *를 %로 바꿈)', () => {
      expect(escapeLikePattern('a\\%')).toBe('a\\\\\\%')
      expect(escapeLikePattern('a*b')).toBe('a_b')
      expect(escapeLikePattern('')).toBe('')
    })
  })
})

describe('tidyMessage (보낼 채팅 메시지, D-05)', () => {
  it('앞뒤 공백을 빼고, 줄바꿈과 빈 줄 하나는 그대로', () => {
    expect(tidyMessage('  안녕\n반가워 \n')).toBe('안녕\n반가워')
    expect(tidyMessage('a\n\nb')).toBe('a\n\nb')
  })

  it('막혀야 함: 빈 줄이 여러 개면(공백만 있는 줄 포함) 하나로', () => {
    expect(tidyMessage('a\n\n\nb')).toBe('a\n\nb')
    expect(tidyMessage('a' + '\n'.repeat(300) + 'b')).toBe('a\n\nb')
    expect(tidyMessage('a\n  \n \t\n\nb\n\n\n\nc')).toBe('a\n\nb\n\nc')
  })

  it('엣지: 줄바꿈·공백만 있으면 빈 글자 (보내지 않음)', () => {
    expect(tidyMessage('\n \n\n ')).toBe('')
  })
})
