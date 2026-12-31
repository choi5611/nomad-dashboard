import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useStore } from '@/store/useStore'
import CommentInput from './CommentInput'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))

const renderInput = (content: string, user: User | null = { id: 'me' } as User) =>
  render(
    <CommentInput content={content} setContent={vi.fn()} submitting={false} replyTo={null} onSubmit={vi.fn()}
      onCancelReply={vi.fn()} inputRef={{ current: null }} user={user} />,
  )

describe('CommentInput 글자 수 한도 (D-10)', () => {
  it('댓글은 DB 한도(1000)까지, 800자부터 글자 수', () => {
    renderInput('a'.repeat(800))
    expect(screen.getByRole('textbox')).toHaveAttribute('maxLength', '1000')
    expect(screen.getByText('800/1000')).toBeInTheDocument()
  })

  it('엣지: 짧은 댓글에는 글자 수를 안 보임', () => {
    renderInput('a'.repeat(799))
    expect(screen.queryByText(/\/1000$/)).toBeNull()
  })
})

it('로그인 전에는 꺼진 입력칸 대신 로그인 창을 여는 버튼', () => {
  renderInput('', null)
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '로그인하고 댓글 쓰기' }))
  expect(useStore.getState().isLoginModalOpen).toBe(true)
  useStore.setState({ isLoginModalOpen: false })
})
