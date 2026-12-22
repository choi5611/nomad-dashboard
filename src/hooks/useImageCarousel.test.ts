import { describe, it, expect } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useImageCarousel } from './useImageCarousel'

describe('useImageCarousel: 끝에서 넘기면 반대쪽 끝으로', () => {
  it('첫 장에서 이전 → 마지막 장, 다시 이전 → 그 앞 장', () => {
    const { result } = renderHook(() => useImageCarousel(3))
    act(() => result.current.paginate(-1))
    expect(result.current.currentImageIndex).toBe(2)
    act(() => result.current.paginate(-1))
    expect(result.current.currentImageIndex).toBe(1)
  })

  it('마지막 장에서 다음 → 첫 장', () => {
    const { result } = renderHook(() => useImageCarousel(2))
    act(() => result.current.paginate(1))
    expect(result.current.currentImageIndex).toBe(1)
    act(() => result.current.paginate(1))
    expect(result.current.currentImageIndex).toBe(0)
  })

  it('한 장이면 넘겨도 그대로, 여러 장 표시 없음', () => {
    const { result } = renderHook(() => useImageCarousel(1))
    act(() => result.current.paginate(-1))
    expect(result.current.currentImageIndex).toBe(0)
    expect(result.current.hasMultipleImages).toBe(false)
  })
})
