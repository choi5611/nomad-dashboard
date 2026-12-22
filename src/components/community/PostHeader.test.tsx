import { render, screen, fireEvent } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { Building2 } from 'lucide-react'
import { expectVisibleWithoutHover } from '@/test/hoverOnly'
import PostHeader from './PostHeader'

function renderHeader(isAuthor: boolean) {
  const onDelete = vi.fn()
  render(
    <PostHeader
      authorName="alice"
      avatarUrl="https://api.dicebear.com/7.x/avataaars/svg?seed=a"
      formattedDate="2026. 12. 22."
      isAuthor={isAuthor}
      typeIcon={Building2}
      typeLabel="경험담"
      onDelete={onDelete}
    />,
  )
  return { onDelete }
}

describe('PostHeader 글 삭제 버튼 (UX-04)', () => {
  it('되어야 함: 내 글의 삭제 버튼은 마우스를 올리지 않아도(터치·키보드) 보이고 누를 수 있다', () => {
    const { onDelete } = renderHeader(true)
    const button = screen.getByRole('button', { name: '게시글 삭제' })
    expectVisibleWithoutHover(button)
    fireEvent.click(button)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 남의 글에는 삭제 버튼이 없다', () => {
    renderHeader(false)
    expect(screen.queryByRole('button', { name: '게시글 삭제' })).toBeNull()
  })
})
