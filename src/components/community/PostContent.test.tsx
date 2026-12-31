import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import PostContent from './PostContent'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('./TranslateToggle', () => ({ default: () => <button type="button">번역 보기</button> }))

it('태그·번역 버튼을 누르면 그것만, 글자를 누르면 글이 열림', () => {
  const [onTagClick, onOpen] = [vi.fn(), vi.fn()]
  render(<PostContent content="바다 #부산" onTagClick={onTagClick} onOpen={onOpen} />)
  fireEvent.click(screen.getByText('#부산'))
  expect([onTagClick.mock.calls.length, onOpen.mock.calls.length]).toEqual([1, 0])
  fireEvent.click(screen.getByText('번역 보기'))
  expect(onOpen).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText(/바다/))
  expect(onOpen).toHaveBeenCalledTimes(1)
})
