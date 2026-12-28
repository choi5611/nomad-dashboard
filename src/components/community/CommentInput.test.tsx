import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import type { User } from '@supabase/supabase-js'
import CommentInput from './CommentInput'

const renderInput = (content: string) =>
  render(
    <CommentInput content={content} setContent={vi.fn()} submitting={false} replyTo={null} onSubmit={vi.fn()}
      onCancelReply={vi.fn()} inputRef={{ current: null }} user={{ id: 'me' } as User} />,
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
