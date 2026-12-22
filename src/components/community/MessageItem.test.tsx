import { render, screen, fireEvent, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { DMMessage } from '@/types/message'
import type { CityMessage } from '@/types/city-chat'
import MessageItem from './MessageItem'
import CityMessageItem from './CityMessageItem'

const NOW = new Date('2026-12-22T09:00:00.000Z').getTime()
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const MIN = 60 * 1000

const dm = (patch: Partial<DMMessage> = {}): DMMessage => ({ id: 'm1', sender_id: 'me', content: '안녕', created_at: ago(MIN), ...patch })
const city = (patch: Partial<CityMessage> = {}): CityMessage => ({ id: 'c1', author_id: 'me', city_id: 'seoul', content: '안녕', created_at: ago(MIN), ...patch })

const renderDM = (message: DMMessage, isOwn = true, onDelete = vi.fn()) => {
  render(<MessageItem message={message} isOwn={isOwn} isThemeAmber={false} onDelete={onDelete} />)
  return onDelete
}
const deleteButton = () => screen.queryByRole('button', { name: '메시지 삭제' })
const confirmText = () => screen.queryByText('모든 사람에게서 이 메시지를 삭제할까요?')

describe('메시지 삭제 메뉴', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('5분 안 내 메시지: 삭제 → 확인창 → 삭제하면 onDelete', () => {
    const onDelete = renderDM(dm())
    fireEvent.click(deleteButton()!)
    expect(confirmText()).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(confirmText()).not.toBeInTheDocument()
  })

  it('확인창에서 취소하면 지우지 않는다', () => {
    const onDelete = renderDM(dm())
    fireEvent.click(deleteButton()!)
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('길게 누르면(0.5초) 확인창, 짧게 누르면 아무 일 없음', () => {
    renderDM(dm())
    const bubble = screen.getByText('안녕')
    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(300))
    fireEvent.pointerUp(bubble)
    act(() => vi.advanceTimersByTime(1000))
    expect(confirmText()).not.toBeInTheDocument()

    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(500))
    expect(confirmText()).toBeInTheDocument()
  })

  // 안드로이드: 길게 누르는 중 확인창이 뜨고, 손을 떼면 그 자리(배경·버튼)에 click이 떨어진다
  const backdrop = () => document.querySelector('.backdrop-blur-sm') as HTMLElement

  it('길게 누름 → 손 뗌(배경에 click) → 확인창 유지', () => {
    const onDelete = renderDM(dm())
    const bubble = screen.getByText('안녕')
    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(500))
    fireEvent.pointerUp(bubble)
    fireEvent.click(backdrop())
    expect(confirmText()).toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('막혀야 함: 길게 누른 손을 떼며 생긴 click이 삭제 버튼에 떨어져도 지우지 않고, 새로 눌러야 지운다', () => {
    const onDelete = renderDM(dm())
    fireEvent.pointerDown(screen.getByText('안녕'))
    act(() => vi.advanceTimersByTime(500))
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(confirmText()).toBeInTheDocument()

    const confirm = screen.getByRole('button', { name: '삭제' })
    fireEvent.pointerDown(confirm)
    fireEvent.click(confirm)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('엣지: 손을 뗄 때 click이 안 오면(iOS) 다음 누르기가 그대로 동작한다 (배경을 눌러 닫기)', () => {
    renderDM(dm())
    fireEvent.contextMenu(screen.getByText('안녕'))
    fireEvent.pointerDown(backdrop())
    fireEvent.click(backdrop())
    expect(confirmText()).not.toBeInTheDocument()
  })

  it('남의 메시지에는 메뉴가 없다 (버튼·길게 누르기·우클릭 모두)', () => {
    renderDM(dm({ sender_id: 'friend' }), false)
    expect(deleteButton()).not.toBeInTheDocument()
    const bubble = screen.getByText('안녕')
    fireEvent.contextMenu(bubble)
    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(1000))
    expect(confirmText()).not.toBeInTheDocument()
  })

  it('보낸 지 5분이 지난 내 메시지에는 메뉴가 없다 (경계: 4분 59초는 있음, 5분은 없음)', () => {
    renderDM(dm({ id: 'old', content: '오래됨', created_at: ago(5 * MIN) }))
    expect(deleteButton()).not.toBeInTheDocument()
    fireEvent.contextMenu(screen.getByText('오래됨'))
    expect(confirmText()).not.toBeInTheDocument()

    renderDM(dm({ id: 'edge', content: '경계', created_at: ago(5 * MIN - 1000) }))
    expect(deleteButton()).toBeInTheDocument()
  })

  it('화면을 열어 둔 채 5분이 지나면 메뉴가 사라진다', () => {
    renderDM(dm({ created_at: ago(4 * MIN) }))
    expect(deleteButton()).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(MIN))
    expect(deleteButton()).not.toBeInTheDocument()
  })

  it('지운 메시지는 "삭제된 메시지입니다"만 보이고 메뉴가 없다', () => {
    renderDM(dm({ content: '삭제된 메시지입니다', deleted_at: ago(0) }))
    expect(screen.getByText('삭제된 메시지입니다')).toHaveClass('italic')
    expect(deleteButton()).not.toBeInTheDocument()
  })

  it('도시 채팅: 5분 안 내 메시지에만 메뉴, 지운 메시지는 표시 문구', () => {
    const onDelete = vi.fn()
    const { rerender } = render(<CityMessageItem message={city()} isOwn onProfileClick={vi.fn()} onDelete={onDelete} />)
    fireEvent.click(deleteButton()!)
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).toHaveBeenCalledTimes(1)

    rerender(<CityMessageItem message={city({ author_id: 'other' })} isOwn={false} onProfileClick={vi.fn()} onDelete={onDelete} />)
    expect(deleteButton()).not.toBeInTheDocument()

    rerender(<CityMessageItem message={city({ content: '삭제된 메시지입니다', deleted_at: ago(0) })} isOwn onProfileClick={vi.fn()} onDelete={onDelete} />)
    expect(screen.getByText('삭제된 메시지입니다')).toHaveClass('italic')
    expect(deleteButton()).not.toBeInTheDocument()
  })
})
