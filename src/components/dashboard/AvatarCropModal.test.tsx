import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import AvatarCropModal from './AvatarCropModal'

function renderModal() {
  const onCancel = vi.fn()
  const onZoomChange = vi.fn()
  render(
    <AvatarCropModal
      imageSrc="data:image/png;base64,iVBORw0KGgo="
      crop={{ x: 0, y: 0 }}
      zoom={1}
      uploading={false}
      onCropChange={vi.fn()}
      onZoomChange={onZoomChange}
      onCropComplete={vi.fn()}
      onCancel={onCancel}
      onConfirm={vi.fn()}
    />,
  )
  return { onCancel, onZoomChange }
}

describe('AvatarCropModal dialog (A11Y-01)', () => {
  it('이름이 붙은 dialog, 확대 막대에 이름이 있다', () => {
    const { onZoomChange } = renderModal()
    expect(screen.getByRole('dialog', { name: '프로필 사진 자르기' })).toHaveFocus()
    fireEvent.change(screen.getByRole('slider', { name: '확대/축소' }), { target: { value: '2' } })
    expect(onZoomChange).toHaveBeenCalledWith(2)
  })

  it('Esc·배경 누르기는 취소와 같다', () => {
    const { onCancel } = renderModal()
    fireEvent.keyDown(window, { key: 'Escape' })
    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(onCancel).toHaveBeenCalledTimes(2)
  })
})
