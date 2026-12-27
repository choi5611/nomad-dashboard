import { renderHook } from '@testing-library/react'
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useAnonymousNickname } from './useAnonymousNickname'

describe('useAnonymousNickname', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.restoreAllMocks())
  // 새로 만든 닉네임이 우연히(64분의 1) '용감한 노마드'와 같아 '다르다' 검사가 가끔 깨지지 않게 → '빛나는 아티스트'
  const notBrave = () => vi.spyOn(Math, 'random').mockReturnValue(0.99)

  it('라운지 닉네임을 만들어 계정·방마다 저장하고, 나라를 넣지 않는다', () => {
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open', 'A'))
    expect(result.current).toMatch(/^\S+ \S+$/)
    expect(result.current).not.toContain('의 ')
    expect(localStorage.getItem('anon_nick_A_l1')).toBe(result.current)
  })

  it('BUG-27: 같은 기기라도 다른 계정은 같은 방에서 자기 닉네임을 쓴다 (예전엔 방 id만 키라 같은 닉네임)', () => {
    localStorage.setItem('anon_nick_A_l1', '용감한 노마드')
    notBrave()
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open', 'B'))
    expect(result.current).not.toBe('용감한 노마드')
    expect(localStorage.getItem('anon_nick_A_l1')).toBe('용감한 노마드')
  })

  it('계정을 바꾸면(같은 화면) 닉네임도 바뀌고, 다시 돌아오면 원래 닉네임', () => {
    localStorage.setItem('anon_nick_A_l1', '용감한 노마드')
    localStorage.setItem('anon_nick_B_l1', '창의적인 탐험가')
    const { result, rerender } = renderHook(({ u }) => useAnonymousNickname('l1', 'open', u), { initialProps: { u: 'A' as string | undefined } })
    expect(result.current).toBe('용감한 노마드')
    rerender({ u: 'B' })
    expect(result.current).toBe('창의적인 탐험가')
    rerender({ u: undefined })
    expect(result.current).toBe('')
    rerender({ u: 'A' })
    expect(result.current).toBe('용감한 노마드')
  })

  it('업데이트 전 닉네임(방 id만 키)은 처음 연 계정이 한 번만 이어받고, 다음 계정은 새 닉네임', () => {
    localStorage.setItem('anon_nick_l1', '용감한 노마드')
    const a = renderHook(() => useAnonymousNickname('l1', 'open', 'A'))
    expect(a.result.current).toBe('용감한 노마드')
    expect(localStorage.getItem('anon_nick_l1')).toBeNull()
    notBrave()
    const b = renderHook(() => useAnonymousNickname('l1', 'open', 'B'))
    expect(b.result.current).not.toBe('용감한 노마드')
  })

  it('예전에 저장된 "US의 용감한 노마드"는 나라를 떼고 이어 쓴다 (다음 메시지부터 나라 없음)', () => {
    localStorage.setItem('anon_nick_l1', 'US의 용감한 노마드')
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open', 'A'))
    expect(result.current).toBe('용감한 노마드')
    expect(localStorage.getItem('anon_nick_A_l1')).toBe('용감한 노마드')
  })

  it('엣지: 새 형식으로 저장된 닉네임은 그대로, 예전 키가 남아 있어도 내 키가 우선', () => {
    localStorage.setItem('anon_nick_A_l1', '창의적인 탐험가')
    localStorage.setItem('anon_nick_l1', '용감한 노마드')
    const { result } = renderHook(() => useAnonymousNickname('l1', 'open', 'A'))
    expect(result.current).toBe('창의적인 탐험가')
  })

  it('막혀야 함: 라운지가 아니거나 로그아웃 상태면 닉네임을 만들지 않는다', () => {
    expect(renderHook(() => useAnonymousNickname('g1', 'group', 'A')).result.current).toBe('')
    expect(renderHook(() => useAnonymousNickname('l1', 'open', undefined)).result.current).toBe('')
    expect(localStorage.length).toBe(0)
  })
})
