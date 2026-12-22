import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import Dialog, { DialogTitle } from './Dialog'

const backdrops = () => screen.getAllByTestId('dialog-backdrop')

// 여는 버튼 → 창(안에 또 여는 버튼) → 위 창까지: 포커스 복귀·중첩 확인용
function Harness({ inner = false }: { inner?: boolean }) {
  const [open, setOpen] = useState(false)
  const [innerOpen, setInnerOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>열기</button>
      {open && (
        <Dialog onClose={() => setOpen(false)}>
          <DialogTitle>아래 창</DialogTitle>
          <button onClick={() => setInnerOpen(true)}>위 창 열기</button>
          <button onClick={() => setOpen(false)}>닫기</button>
          {inner && innerOpen && (
            <Dialog onClose={() => setInnerOpen(false)}>
              <DialogTitle>위 창</DialogTitle>
              <button>위 첫 버튼</button>
              <button onClick={() => setInnerOpen(false)}>위 닫기</button>
            </Dialog>
          )}
        </Dialog>
      )}
    </>
  )
}

describe('Dialog 역할·이름·자리', () => {
  it('되어야 함: 이름이 붙은 모달 dialog가 body 바로 아래에 뜨고 창에 포커스가 간다', () => {
    const { container } = render(
      <div style={{ transform: 'translateX(0)' }}>
        <Dialog onClose={vi.fn()}>
          <DialogTitle>방장 넘기기</DialogTitle>
          <button>버튼</button>
        </Dialog>
      </div>,
    )
    const dialog = screen.getByRole('dialog', { name: '방장 넘기기' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(dialog).toHaveFocus()
    // transform이 있는 부모(피드 사이드바) 안에 갇히지 않게 (UX-19)
    expect(container.contains(dialog)).toBe(false)
    expect(backdrops()[0].parentElement).toBe(document.body)
  })

  it('보이는 제목이 없으면 aria-label이 이름', () => {
    render(<Dialog onClose={vi.fn()} aria-label="게시글 사진 보기"><button>닫기</button></Dialog>)
    expect(screen.getByRole('dialog', { name: '게시글 사진 보기' })).not.toHaveAttribute('aria-labelledby')
  })

  it('엣지: 창 안에 autoFocus 입력칸이 있으면 포커스를 뺏지 않고, 닫으면 그래도 연 버튼으로 돌아간다', async () => {
    const user = userEvent.setup()
    function AutoFocusHarness() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>열기</button>
          {open && (
            <Dialog onClose={() => setOpen(false)}>
              <DialogTitle>만들기</DialogTitle>
              <input aria-label="이름" autoFocus />
            </Dialog>
          )}
        </>
      )
    }
    render(<AutoFocusHarness />)
    await user.click(screen.getByRole('button', { name: '열기' }))
    expect(screen.getByLabelText('이름')).toHaveFocus()
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: '열기' })).toHaveFocus()
  })
})

describe('Dialog 키보드', () => {
  it('Tab은 창 안에서 돈다 (창 자체에서 Shift+Tab은 마지막으로)', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '열기' }))
    expect(screen.getByRole('dialog')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: '닫기' })).toHaveFocus()
    await user.tab()
    expect(screen.getByRole('button', { name: '위 창 열기' })).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: '닫기' })).toHaveFocus()
  })

  it('엣지: 포커스할 요소가 없으면 Tab을 눌러도 창에 머문다', async () => {
    const user = userEvent.setup()
    render(
      <>
        <button>뒤 화면 버튼</button>
        <Dialog onClose={vi.fn()} aria-label="빈 창"><p>내용만</p></Dialog>
      </>,
    )
    await user.tab()
    expect(screen.getByRole('dialog')).toHaveFocus()
    await user.tab({ shift: true })
    expect(screen.getByRole('dialog')).toHaveFocus()
  })

  it('Esc로 닫힌다', () => {
    const onClose = vi.fn()
    render(<Dialog onClose={onClose} aria-label="창"><button>버튼</button></Dialog>)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 한글 조합 중 Esc(조합 취소)나 안에서 이미 처리한 Esc로는 닫히지 않는다', () => {
    const onClose = vi.fn()
    render(<Dialog onClose={onClose} aria-label="창"><input aria-label="입력" /></Dialog>)
    fireEvent.keyDown(screen.getByLabelText('입력'), { key: 'Escape', isComposing: true })
    const handled = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    handled.preventDefault()
    window.dispatchEvent(handled)
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Dialog 배경 누르기', () => {
  it('배경에서 누르고 떼면 닫힌다', () => {
    const onClose = vi.fn()
    render(<Dialog onClose={onClose} aria-label="창"><p>내용</p></Dialog>)
    fireEvent.pointerDown(backdrops()[0])
    fireEvent.click(backdrops()[0])
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 창 안에서 누르고 배경에서 떼거나, 누르기 없이 온 click(길게 눌러 연 손을 뗌)으로는 닫히지 않는다', () => {
    const onClose = vi.fn()
    render(<Dialog onClose={onClose} aria-label="창"><p>내용</p></Dialog>)
    fireEvent.click(backdrops()[0])
    fireEvent.pointerDown(screen.getByText('내용'))
    fireEvent.click(backdrops()[0])
    fireEvent.pointerDown(screen.getByText('내용'))
    fireEvent.click(screen.getByText('내용'))
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('Dialog 닫은 뒤 포커스·스크롤', () => {
  it('닫으면 연 버튼으로 포커스가 돌아가고, 열린 동안 잠근 뒤 스크롤을 원래대로 푼다', async () => {
    const user = userEvent.setup()
    document.body.style.overflow = 'auto'
    render(<Harness />)
    const opener = screen.getByRole('button', { name: '열기' })
    await user.click(opener)
    expect(document.body.style.overflow).toBe('hidden')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(opener).toHaveFocus()
    expect(document.body.style.overflow).toBe('auto')
    document.body.style.overflow = ''
  })

  it('엣지: 연 버튼이 사라졌으면 오류 없이 닫히고 포커스는 body로', async () => {
    const user = userEvent.setup()
    function VanishingOpener() {
      const [open, setOpen] = useState(false)
      return (
        <>
          {!open && <button onClick={() => setOpen(true)}>열기</button>}
          {open && <Dialog onClose={() => setOpen(false)} aria-label="창"><button>버튼</button></Dialog>}
        </>
      )
    }
    render(<VanishingOpener />)
    await user.click(screen.getByRole('button', { name: '열기' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.body).toHaveFocus()
  })

  it('누른 버튼이 사라져 포커스가 body로 빠지면 다시 그릴 때 창으로 되돌린다', async () => {
    const user = userEvent.setup()
    function SwitchingView() {
      const [step, setStep] = useState(1)
      return (
        <Dialog onClose={vi.fn()} aria-label="창">
          {step === 1 ? <button onClick={() => setStep(2)}>다음</button> : <p>두 번째 화면</p>}
        </Dialog>
      )
    }
    render(<SwitchingView />)
    await user.click(screen.getByRole('button', { name: '다음' }))
    expect(screen.getByText('두 번째 화면')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toHaveFocus()
  })
})

describe('Dialog 중첩 (프로필 창 위 확인창 등)', () => {
  it('Esc는 위 창만 닫고, Tab은 위 창 안에서만, 닫으면 위 창을 연 버튼으로, 다음 Esc가 아래 창을 닫는다', async () => {
    const user = userEvent.setup()
    document.body.style.overflow = ''
    render(<Harness inner />)
    await user.click(screen.getByRole('button', { name: '열기' }))
    const innerOpener = screen.getByRole('button', { name: '위 창 열기' })
    await user.click(innerOpener)
    expect(screen.getByRole('dialog', { name: '위 창' })).toHaveFocus()

    await user.tab()
    await user.tab()
    await user.tab()
    expect(screen.getByRole('button', { name: '위 첫 버튼' })).toHaveFocus()

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: '위 창' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '아래 창' })).toBeInTheDocument()
    expect(innerOpener).toHaveFocus()
    expect(document.body.style.overflow).toBe('hidden') // 아래 창이 아직 열려 있음

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('button', { name: '열기' })).toHaveFocus()
    expect(document.body.style.overflow).toBe('')
  })

  it('막혀야 함: 위 창의 배경을 눌러도 아래 창은 닫히지 않는다', async () => {
    const user = userEvent.setup()
    render(<Harness inner />)
    await user.click(screen.getByRole('button', { name: '열기' }))
    await user.click(screen.getByRole('button', { name: '위 창 열기' }))
    const top = backdrops()[1]
    fireEvent.pointerDown(top)
    fireEvent.click(top)
    expect(screen.queryByRole('dialog', { name: '위 창' })).toBeNull()
    expect(screen.getByRole('dialog', { name: '아래 창' })).toBeInTheDocument()
  })

  it('엣지: 위 창을 연 버튼이 사라졌으면 아래 창으로 포커스 (아래 창은 다시 그려지지 않아도)', async () => {
    const user = userEvent.setup()
    // 위 창 상태가 아래 창 안의 자식에 있음 (프로필 창 안 글 카드의 삭제 확인처럼): 위 창을 닫아도 아래 Dialog는 다시 그리지 않음
    function InnerOpener() {
      const [innerOpen, setInnerOpen] = useState(false)
      return (
        <>
          {!innerOpen && <button onClick={() => setInnerOpen(true)}>위 창 열기</button>}
          {innerOpen && <Dialog onClose={() => setInnerOpen(false)} aria-label="위 창"><button>버튼</button></Dialog>}
        </>
      )
    }
    render(<Dialog onClose={vi.fn()} aria-label="아래 창"><InnerOpener /></Dialog>)
    await user.click(screen.getByRole('button', { name: '위 창 열기' }))
    await user.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: '아래 창' })).toHaveFocus()
  })
})
