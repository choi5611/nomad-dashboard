import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import ProfileEditForm from './ProfileEditForm'

// 실제처럼 입력값을 부모가 들고 있는 폼
function Harness({ onSubmit = vi.fn(), initial = 'old_name' }: { onSubmit?: () => void; initial?: string }) {
  const [username, setUsername] = useState(initial)
  return (
    <ProfileEditForm
      username={username}
      currentUsername="old_name"
      loading={false}
      onUsernameChange={setUsername}
      onSubmit={onSubmit}
      onSignOut={vi.fn()}
    />
  )
}

const input = () => screen.getByLabelText('닉네임') as HTMLInputElement
const save = () => screen.getByRole('button', { name: /설정 저장하기/ })
const hint = () => document.getElementById('profile-username-hint')!

async function replaceWith(text: string) {
  await userEvent.clear(input())
  await userEvent.click(input())
  await userEvent.paste(text)
}

describe('ProfileEditForm 닉네임 입력', () => {
  it('막혀야 함: 16자를 붙여 넣으면 안내 없이 자르지 않고, 글자 수와 지울 수를 보여 주며 저장을 막는다', async () => {
    render(<Harness />)
    await replaceWith('abcdefghijklmnop')

    expect(input().value).toBe('abcdefghijklmnop')
    expect(screen.getByText('16/15')).toBeInTheDocument()
    expect(hint()).toHaveTextContent('15자까지 쓸 수 있어요. 1자를 지워 주세요')
    expect(input()).toHaveAttribute('aria-invalid', 'true')
    expect(save()).toBeDisabled()
  })

  it('되어야 함: 15자는 그대로 저장할 수 있다', async () => {
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await replaceWith('가나다라마바사아자차카타파하가')

    expect(screen.getByText('15/15')).toBeInTheDocument()
    expect(input()).toHaveAttribute('aria-invalid', 'false')
    await userEvent.click(save())
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it.each(['a', 'nomad 01', '노마드!', 'ㄱㄴ'])('막혀야 함: 규칙에 안 맞는 "%s"는 이유를 빨갛게 보여 주고 저장을 막는다', async (text) => {
    render(<Harness />)
    await replaceWith(text)

    expect(hint()).toHaveTextContent('2~15자의 글자(어느 나라 글자든), 숫자, _ 만 쓸 수 있어요')
    expect(hint()).toHaveClass('text-red-400')
    expect(save()).toBeDisabled()
  })

  it('엣지: 앞뒤 공백은 세지 않고, 자모가 분리된(NFD) 한글도 한 글자로 센다', async () => {
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await replaceWith('  노마드 '.normalize('NFD'))

    expect(screen.getByText('3/15')).toBeInTheDocument()
    await userEvent.click(save())
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it.each([['やまだ', '3/15'], ['น\u0E49\u0E33', '3/15'], ['\u{20000}\u{20001}', '2/15']])('되어야 함: 모든 나라 글자 "%s"는 저장할 수 있고 서버처럼 코드 포인트로 센다', async (text, count) => {
    const onSubmit = vi.fn()
    render(<Harness onSubmit={onSubmit} />)
    await replaceWith(text)

    expect(screen.getByText(count)).toBeInTheDocument()
    expect(input()).toHaveAttribute('aria-invalid', 'false')
    await userEvent.click(save())
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('엣지: 지금 닉네임 그대로면 저장할 것이 없어 막는다', () => {
    render(<Harness />)
    expect(save()).toBeDisabled()
    expect(hint()).not.toHaveClass('text-red-400')
  })
})
