import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import type { ChatRoom } from '@/types/friend'
import RoomPreviewModal from './RoomPreviewModal'

const lounge: ChatRoom = { id: 'l1', name: 'Lounge', is_open: true, is_anonymous: true, description: null, tags: [] }
const group: ChatRoom = { id: 'g1', name: 'Team', is_open: false, is_anonymous: false, description: null, tags: [] }

describe('RoomPreviewModal 방 종류별 문구 (BUG-06)', () => {
  it('라운지 목록에서 열면 공개 라운지 문구와 입장 버튼', async () => {
    const onJoin = vi.fn()
    render(<RoomPreviewModal isOpen onClose={vi.fn()} room={lounge} onJoin={onJoin} />)
    expect(screen.getByText('Anonymous Public Lounge')).toBeInTheDocument()
    expect(screen.getByText('About this lounge')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Establish Connection/ }))
    expect(onJoin).toHaveBeenCalledWith('l1', 'Lounge')
  })

  it('막혀야 함: 비공개 그룹의 정보 창에는 라운지·익명 문구가 없다', () => {
    render(<RoomPreviewModal isOpen onClose={vi.fn()} room={group} />)
    expect(screen.getByText('Private Group')).toBeInTheDocument()
    expect(screen.getByText('About this group')).toBeInTheDocument()
    expect(screen.getByText('No mission statement provided for this group.')).toBeInTheDocument()
    expect(screen.queryByText(/Lounge|Anonymous/)).not.toBeInTheDocument()
  })

  it('막혀야 함: 이미 들어온 방(입장 동작 없음)에는 입장 버튼이 없다', () => {
    render(<RoomPreviewModal isOpen onClose={vi.fn()} room={lounge} />)
    expect(screen.queryByRole('button', { name: /Establish Connection/ })).not.toBeInTheDocument()
  })
})

describe('RoomPreviewModal dialog (A11Y-01)', () => {
  it('방 이름이 창 이름, Esc로 닫힌다', () => {
    const onClose = vi.fn()
    render(<RoomPreviewModal isOpen onClose={onClose} room={lounge} />)
    expect(screen.getByRole('dialog', { name: 'Lounge' })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 닫혀 있으면 그리지 않는다', () => {
    render(<RoomPreviewModal isOpen={false} onClose={vi.fn()} room={lounge} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
