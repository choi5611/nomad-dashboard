import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import ConfirmModal from './ConfirmModal'

const setup = () => {
  const onClose = vi.fn()
  const onConfirm = vi.fn()
  render(<ConfirmModal isOpen title="메시지 삭제" message="지울까요?" onConfirm={onConfirm} onClose={onClose} />)
  const backdrop = screen.getByTestId('dialog-backdrop')
  return { onClose, onConfirm, backdrop }
}

describe('ConfirmModal 배경 눌러 닫기', () => {
  it('배경을 눌러 떼면 닫힌다', () => {
    const { onClose, backdrop } = setup()
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 창 안에서 누르고 배경에서 떼면 닫히지 않는다', () => {
    const { onClose, backdrop } = setup()
    fireEvent.pointerDown(screen.getByText('지울까요?'))
    fireEvent.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('막혀야 함: 누르기 없이 온 click(창이 뜨기 전에 누른 손을 뗌)으로는 닫히지 않는다', () => {
    const { onClose, backdrop } = setup()
    fireEvent.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('엣지: 배경 누르기가 click 없이 끝난 뒤(끌기 등) 창 안에서 누르고 배경에서 떼도 닫히지 않는다', () => {
    const { onClose, backdrop } = setup()
    fireEvent.pointerDown(backdrop)
    fireEvent.pointerDown(screen.getByText('지울까요?'))
    fireEvent.click(backdrop)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('버튼은 그대로: 확인은 onConfirm 후 닫기, 취소는 닫기만', () => {
    const { onClose, onConfirm } = setup()
    fireEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})

describe('ConfirmModal dialog (A11Y-01)', () => {
  it('제목이 이름, 메시지가 설명인 모달 dialog', () => {
    setup()
    const dialog = screen.getByRole('dialog', { name: '메시지 삭제' })
    expect(dialog).toHaveAccessibleDescription('지울까요?')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
  })

  it('Esc로 닫힌다 (onConfirm은 부르지 않음)', () => {
    const { onClose, onConfirm } = setup()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
