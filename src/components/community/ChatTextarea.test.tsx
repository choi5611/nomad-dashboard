import { useState } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import ChatTextarea from './ChatTextarea'

function Form({ onSubmit }: { onSubmit: () => void }) {
  const [v, setV] = useState('안녕')
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSubmit() }}>
      <ChatTextarea aria-label="메시지" value={v} onChange={setV} />
    </form>
  )
}
const setup = () => {
  const onSubmit = vi.fn()
  render(<Form onSubmit={onSubmit} />)
  return { onSubmit, box: screen.getByRole('textbox', { name: '메시지' }) }
}
const touchDevice = (coarse: boolean) =>
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: coarse && q === '(pointer: coarse)', addEventListener() {}, removeEventListener() {} }))

afterEach(() => vi.unstubAllGlobals())

describe('ChatTextarea (여러 줄 채팅 입력, D-05)', () => {
  it('마우스·키보드 기기: Enter는 보내고, Shift+Enter는 보내지 않음(줄바꿈)', () => {
    touchDevice(false)
    const { onSubmit, box } = setup()
    expect(box.tagName).toBe('TEXTAREA')
    expect(box).toHaveAttribute('enterkeyhint', 'send')
    fireEvent.keyDown(box, { key: 'Enter', shiftKey: true })
    expect(onSubmit).not.toHaveBeenCalled()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 한글 조합 중의 Enter는 보내지 않음 (조합을 끝내는 키)', () => {
    touchDevice(false)
    const { onSubmit, box } = setup()
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(box, { key: 'Enter', keyCode: 229 })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('터치 기기: Enter는 줄바꿈 (전송 버튼으로만 보냄)', () => {
    touchDevice(true)
    const { onSubmit, box } = setup()
    expect(box).toHaveAttribute('enterkeyhint', 'enter')
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('엣지: matchMedia가 없는 환경은 마우스·키보드 기기로', () => {
    vi.stubGlobal('matchMedia', undefined)
    const { onSubmit, box } = setup()
    fireEvent.keyDown(box, { key: 'Enter' })
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})
