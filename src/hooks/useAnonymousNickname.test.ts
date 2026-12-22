import { renderHook } from '@testing-library/react'
import { describe, it, expect, beforeEach } from 'vitest'
import { useAnonymousNickname } from './useAnonymousNickname'

describe('useAnonymousNickname', () => {
  beforeEach(() => localStorage.clear())

  it('라운지 닉네임을 만들어 방마다 저장하고, 나라를 넣지 않는다', () => {
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open'))
    expect(result.current).toMatch(/^\S+ \S+$/)
    expect(result.current).not.toContain('의 ')
    expect(localStorage.getItem('anon_nick_l1')).toBe(result.current)
  })

  it('예전에 저장된 "US의 용감한 노마드"는 나라를 떼고 이어 쓴다 (다음 메시지부터 나라 없음)', () => {
    localStorage.setItem('anon_nick_l1', 'US의 용감한 노마드')
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open'))
    expect(result.current).toBe('용감한 노마드')
    expect(localStorage.getItem('anon_nick_l1')).toBe('용감한 노마드')
  })

  it('엣지: 새 형식으로 저장된 닉네임은 그대로', () => {
    localStorage.setItem('anon_nick_l1', '창의적인 탐험가')
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open'))
    expect(result.current).toBe('창의적인 탐험가')
  })

  it('라운지가 아니면 닉네임을 만들지 않는다', () => {
    const { result } = renderHook(() => useAnonymousNickname('g1', 'group'))
    expect(result.current).toBe('')
    expect(localStorage.getItem('anon_nick_g1')).toBeNull()
  })
})
