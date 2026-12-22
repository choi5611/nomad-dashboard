import { render, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import HashtagText from './HashtagText'

const renderText = (text: string) => {
  const onTagClick = vi.fn()
  const { container } = render(<HashtagText text={text} onTagClick={onTagClick} />)
  const tags = Array.from(container.querySelectorAll('span.cursor-pointer'))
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
})
