import { render, screen, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import HashtagText from './HashtagText'

const renderText = (text: string) => {
  const onTagClick = vi.fn()
  const { container } = render(<HashtagText text={text} onTagClick={onTagClick} />)
  const tags = within(container).queryAllByRole('button')
  return { onTagClick, tags, names: tags.map((t) => t.textContent), text: container.textContent }
}

describe('HashtagText (글 본문)', () => {
  it('#태그@이름: 태그는 @ 앞에서 끝나 누르면 그 태그로 검색 (전에는 "태그@이름"이 넘어가 @가 빠진 검색어로 아무것도 못 찾음)', () => {
    const r = renderText('#서울@minho 추천')
    expect(r.names).toEqual(['#서울'])
    expect(r.text).toBe('#서울@minho 추천')

    fireEvent.click(r.tags[0])
    expect(r.onTagClick).toHaveBeenCalledWith('서울')
  })

  it('여러 태그·@이름만 있는 글', () => {
    expect(renderText('#서울 #맛집 좋아요').names).toEqual(['#서울', '#맛집'])
    // 글에는 멘션 알림이 없어(트리거는 댓글만) @이름은 강조하지 않는다
    expect(renderText('@minho 안녕').names).toEqual([])
  })

  it('엣지: # 만 있거나 # 바로 뒤가 @이면 태그가 아니다', () => {
    expect(renderText('# 빈 태그').names).toEqual([])
    expect(renderText('#@minho').names).toEqual([])
  })

  it('A11Y-02: 태그는 버튼이라 Tab으로 가서 Enter·Space로 검색', async () => {
    const user = userEvent.setup()
    const r = renderText('#서울 #맛집')
    await user.tab()
    expect(r.tags[0]).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(r.onTagClick).toHaveBeenLastCalledWith('서울')
    await user.tab()
    await user.keyboard(' ')
    expect(r.onTagClick).toHaveBeenLastCalledWith('맛집')
  })

  it('A11Y-02 막혀야 함: 누를 곳(onTagClick)이 없으면 버튼이 아니라 강조만 (Tab이 멈추지 않음)', () => {
    const { container } = render(<HashtagText text="#서울 좋아요" />)
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.textContent).toBe('#서울 좋아요')
  })

  it('A11Y-02: 태그를 눌러도 글 카드(부모)의 클릭으로 번지지 않는다', () => {
    const parent = vi.fn()
    const onTagClick = vi.fn()
    render(<div onClick={parent}><HashtagText text="#서울" onTagClick={onTagClick} /></div>)
    fireEvent.click(screen.getByRole('button', { name: '#서울' }))
    expect(onTagClick).toHaveBeenCalledWith('서울')
    expect(parent).not.toHaveBeenCalled()
  })
})
