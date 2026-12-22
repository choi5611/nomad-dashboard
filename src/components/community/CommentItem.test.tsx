import { render } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import CommentItem from './CommentItem'

// 멘션 강조는 알림 트리거(notify_on_comment)와 같은 규칙: 닉네임 글자(영문·숫자·_·한글)까지, 앞이 영문·숫자·_ 면(이메일) 멘션 아님
const renderContent = (content: string) => {
  const { container } = render(
    <CommentItem
      comment={{ id: 'c1', content, created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
      onReply={vi.fn()}
      onDelete={vi.fn()}
      onAvatarClick={vi.fn()}
    />,
  )
  const body = container.querySelector('.leading-relaxed')!
  return {
    mentions: Array.from(body.querySelectorAll('span.text-cyan-400.font-medium')).map((s) => s.textContent),
    tags: Array.from(body.querySelectorAll('span.cursor-pointer')).map((s) => s.textContent),
    text: body.textContent,
  }
}

describe('CommentItem 멘션 강조', () => {
  it.each([
    ['고마워 @minho.', ['@minho']],
    ['@minho, 이거 봐', ['@minho']],
    ['대박 @minho!', ['@minho']],
    ['참고 (@minho) 부탁', ['@minho']],
    ['@minho? 맞아?', ['@minho']],
    ['@김민호. 고마워요', ['@김민호']],
    ['@mi_nho.', ['@mi_nho']],
    ['@abcdefghijklmno.', ['@abcdefghijklmno']],
    ['@minho, @김민호!', ['@minho', '@김민호']],
    ['@minho.kim', ['@minho']],
    ['@minho @minho.', ['@minho', '@minho']],
  ])('문장부호 앞까지만 멘션: %s', (content, expected) => {
    const r = renderContent(content)
    expect(r.mentions).toEqual(expected)
    expect(r.text).toBe(content) // 글자는 빠짐없이 그대로
  })

  it('기존 동작: 공백 뒤·줄 끝·한글 바로 뒤 멘션, 같은 이름 두 번', () => {
    expect(renderContent('@minho 안녕').mentions).toEqual(['@minho'])
    expect(renderContent('줄 끝 @minho').mentions).toEqual(['@minho'])
    expect(renderContent('안녕@minho').mentions).toEqual(['@minho'])
    expect(renderContent('@minho @minho').mentions).toEqual(['@minho', '@minho'])
  })

  it('막혀야 함: 이메일 주소는 멘션으로 강조하지 않는다', () => {
    for (const content of ['연락은 test@gmail.com 으로', 'minho@gmail.com', 'a@b.com']) {
      const r = renderContent(content)
      expect(r.mentions).toEqual([])
      expect(r.text).toBe(content)
    }
  })

  it('엣지: 멘션 바로 뒤에 붙은 @는 이메일처럼 앞 글자가 있어 멘션이 아니다', () => {
    const r = renderContent('@minho@gmail.com')
    expect(r.mentions).toEqual(['@minho'])
    expect(r.text).toBe('@minho@gmail.com')
  })

  it('해시태그 강조는 그대로', () => {
    const r = renderContent('#서울 맛집 @minho')
    expect(r.tags).toEqual(['#서울'])
    expect(r.mentions).toEqual(['@minho'])
  })
})
