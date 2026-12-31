import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useHiddenNicknames } from './useHiddenNicknames'

const KEY = 'nomad-hidden-lounge-nicknames'
beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

it('숨기면 다시 열어도 남고, 다른 방에는 영향이 없고, 다시 누르면 풀린다', () => {
  const a = renderHook(() => useHiddenNicknames('room-a'))
  act(() => a.result.current.toggle('0.0'))
  act(() => a.result.current.toggle('1.2'))
  expect([...renderHook(() => useHiddenNicknames('room-a')).result.current.hidden]).toEqual(['0.0', '1.2'])
  const b = renderHook(() => useHiddenNicknames('room-b'))
  expect(b.result.current.hidden.size).toBe(0)
  act(() => b.result.current.toggle('3.3'))
  act(() => a.result.current.toggle('0.0'))
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ 'room-a': ['1.2'], 'room-b': ['3.3'] })
})

it.each(['깨진 값', 'null', '[]', '"글자"', '{"room-a":"0.0"}'])('저장된 값이 이상해도(%s) 빈 목록으로 시작', (saved) => {
  localStorage.setItem(KEY, saved)
  expect(renderHook(() => useHiddenNicknames('room-a')).result.current.hidden.size).toBe(0)
})

it('저장소를 못 써도 지금 화면에서는 숨긴다', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('막힘') })
  const { result } = renderHook(() => useHiddenNicknames('room-a'))
  act(() => result.current.toggle('0.0'))
  expect(result.current.hidden.has('0.0')).toBe(true)
})
