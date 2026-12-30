import { render, screen, fireEvent, act } from '@testing-library/react'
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

describe('ConfirmModal 비동기 확인 (UX-18)', () => {
  // 끝을 테스트가 정하는 onConfirm
  const deferred = () => {
    let resolve!: () => void
    let reject!: (e: unknown) => void
    const promise = new Promise<void>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  const renderAsync = (onConfirm: () => Promise<void>) => {
    const onClose = vi.fn()
    const view = (open = true) => (
      <ConfirmModal isOpen={open} title="게시글 삭제" message="지울까요?" confirmText="삭제" onConfirm={onConfirm} onClose={onClose} />
    )
    const r = render(view())
    return { onClose, reopen: () => { r.rerender(view(false)); r.rerender(view()) } }
  }
  const confirmButton = () => screen.getByRole('button', { name: '삭제' })

  it('되어야 함: 끝날 때까지 창을 두고 버튼을 잠근 뒤, 끝나면 닫는다', async () => {
    const d = deferred()
    const onConfirm = vi.fn(() => d.promise)
    const { onClose } = renderAsync(onConfirm)
    fireEvent.click(confirmButton())
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    expect(confirmButton()).toBeDisabled()
    expect(screen.getByRole('button', { name: '취소' })).toBeDisabled()

    await act(async () => d.resolve())
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 진행 중에는 다시 누르기·Esc·배경·취소로 닫히거나 두 번 요청되지 않는다', async () => {
    const d = deferred()
    const onConfirm = vi.fn(() => d.promise)
    const { onClose } = renderAsync(onConfirm)
    fireEvent.click(confirmButton())
    fireEvent.click(confirmButton())
    fireEvent.keyDown(window, { key: 'Escape' })
    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => d.resolve())
  })

  it('엣지: 예상 못 한 예외로 끝나면 닫지 않고 다시 누를 수 있게, 오류는 콘솔에 남긴다', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const d = deferred()
    const { onClose } = renderAsync(() => d.promise)
    fireEvent.click(confirmButton())
    await act(async () => d.reject(new Error('boom')))
    expect(onClose).not.toHaveBeenCalled()
    expect(confirmButton()).toBeEnabled()
    expect(error).toHaveBeenCalledWith(new Error('boom'))
    error.mockRestore()
  })

  it('엣지: 끝나고 닫힌 뒤 다시 열면 버튼이 잠겨 있지 않다', async () => {
    const d = deferred()
    const { reopen } = renderAsync(() => d.promise)
    fireEvent.click(confirmButton())
    await act(async () => d.resolve())
    reopen()
    expect(confirmButton()).toBeEnabled()
  })
})

describe('ConfirmModal 글자 입력 확인 (탈퇴, D-57)', () => {
  const renderPhrase = () => {
    const onClose = vi.fn()
    const onConfirm = vi.fn()
    const view = (open = true) => (
      <ConfirmModal isOpen={open} title="계정 삭제" message="되돌릴 수 없어요" confirmText="영구 삭제"
        confirmPhrase="nomad_kim" confirmPhraseLabel="닉네임을 입력하세요" onConfirm={onConfirm} onClose={onClose} />
    )
    const r = render(view())
    return { onClose, onConfirm, reopen: () => { r.rerender(view(false)); r.rerender(view()) } }
  }
  const input = () => screen.getByLabelText('닉네임을 입력하세요')
  const confirm = () => screen.getByRole('button', { name: '영구 삭제' })

  it('되어야 함: 글자를 그대로 입력해야 확인 버튼이 눌린다', () => {
    const { onConfirm } = renderPhrase()
    expect(confirm()).toBeDisabled()
    fireEvent.change(input(), { target: { value: 'nomad_kim' } })
    expect(confirm()).toBeEnabled()
    fireEvent.click(confirm())
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 일부만·대소문자 다르게·뒤에 공백을 붙여 입력하면 눌리지 않는다', () => {
    const { onConfirm } = renderPhrase()
    for (const value of ['nomad', 'NOMAD_KIM', 'nomad_kim ']) {
      fireEvent.change(input(), { target: { value } })
      expect(confirm()).toBeDisabled()
      fireEvent.click(confirm())
    }
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('엣지: 취소하고 다시 열면 지난번 입력이 남지 않는다', () => {
    const { onClose, reopen } = renderPhrase()
    fireEvent.change(input(), { target: { value: 'nomad_kim' } })
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    reopen()
    expect(input()).toHaveValue('')
    expect(confirm()).toBeDisabled()
  })

  it('막혀야 함: 맞출 글자가 비어 있으면(프로필을 아직 못 읽음) 빈 입력으로도 눌리지 않는다', () => {
    render(<ConfirmModal isOpen title="계정 삭제" message="m" confirmText="영구 삭제" confirmPhrase="" confirmPhraseLabel="닉네임" onConfirm={vi.fn()} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: '영구 삭제' })).toBeDisabled()
  })

  it('엣지: 글자 입력이 없는 보통 확인 창에는 입력칸이 없다', () => {
    render(<ConfirmModal isOpen title="삭제" message="지울까요?" onConfirm={vi.fn()} onClose={vi.fn()} />)
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('ConfirmModal 고르기 칸 (신고 처리 지우기)', () => {
  it('막혀야 함: confirmDisabled면 확인 버튼이 안 눌리고, 문구와 버튼 사이에 넣은 것이 보인다', () => {
    const onConfirm = vi.fn()
    render(
      <ConfirmModal isOpen title="지우기" message="지울까요?" onConfirm={onConfirm} onClose={vi.fn()} confirmDisabled>
        <label><input type="checkbox" /> 닉네임</label>
      </ConfirmModal>,
    )
    expect(screen.getByRole('checkbox', { name: '닉네임' })).toBeInTheDocument()
    const confirm = screen.getByRole('button', { name: '확인' })
    expect(confirm).toBeDisabled()
    fireEvent.click(confirm)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('되어야 함: confirmDisabled가 풀리면 눌린다', () => {
    const onConfirm = vi.fn()
    render(<ConfirmModal isOpen title="지우기" message="지울까요?" onConfirm={onConfirm} onClose={vi.fn()} confirmDisabled={false} />)
    fireEvent.click(screen.getByRole('button', { name: '확인' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
