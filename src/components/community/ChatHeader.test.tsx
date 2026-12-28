import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ChatHeader from './ChatHeader'

const lounge = { type: 'open' as const, id: 'l1', name: '라운지' }

describe('ChatHeader 익명 닉네임 (D-01)', () => {
  it('서버에서 받은 내 닉네임을 보여 줌', () => {
    render(<ChatHeader chat={lounge} anonNickname="고독한 항해사" onBack={vi.fn()} />)
    expect(screen.getByText('닉네임 고독한 항해사')).toBeInTheDocument()
  })

  it('엣지: 받기 전·못 받으면 빈 "닉네임 "을 보이지 않음', () => {
    render(<ChatHeader chat={lounge} anonNickname="" onBack={vi.fn()} />)
    expect(screen.queryByText(/^닉네임/)).toBeNull()
    expect(screen.getByText('익명 대화')).toBeInTheDocument()
  })
})
