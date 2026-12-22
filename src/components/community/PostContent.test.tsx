import { render, screen } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import PostContent from './PostContent'

describe('PostContent', () => {
  it('긴 URL·단어는 줄을 바꾼다 — 글 카드 밖으로 넘치지 않게 (BUG-31)', () => {
    const url = 'https://example.com/' + 'a'.repeat(200)
    render(<PostContent content={`링크 ${url}`} />)
    expect(screen.getByText(`링크 ${url}`).closest('.break-words')).not.toBeNull()
  })

  it('본문 해시태그를 누르면 # 없이 태그를 넘긴다', () => {
    const onTagClick = vi.fn()
    render(<PostContent content="오늘 #서울 맛집" onTagClick={onTagClick} />)
    screen.getByText('#서울').click()
    expect(onTagClick).toHaveBeenCalledWith('서울')
  })
})
