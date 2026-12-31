import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { useAuth } from '@/store/useAuth'
import { expectVisibleWithoutHover } from '@/test/hoverOnly'
import CommentItem from './CommentItem'
import { defaultAvatar } from '@/utils/media'

// 멘션 강조는 알림 트리거(notify_on_comment)와 같은 규칙: 닉네임 글자(모든 나라 글자·숫자·_)까지, 앞이 글자·숫자·_ 면(이메일) 멘션 아님
const renderContent = (content: string) => {
  const { container } = render(
    <CommentItem
      comment={{ id: 'c1', content, created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
      onReply={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onAvatarClick={vi.fn()}
    />,
  )
  const body = container.querySelector('.leading-relaxed')!
  return {
    mentions: Array.from(body.querySelectorAll('span.text-cyan-400.font-medium')).map((s) => s.textContent),
    tags: Array.from(body.querySelectorAll('span.text-cyan-400:not(.font-medium)')).map((s) => s.textContent),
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

  it('기존 동작: 공백 뒤·줄 끝 멘션, 같은 이름 두 번', () => {
    expect(renderContent('@minho 안녕').mentions).toEqual(['@minho'])
    expect(renderContent('줄 끝 @minho').mentions).toEqual(['@minho'])
    expect(renderContent('@minho @minho').mentions).toEqual(['@minho', '@minho'])
  })

  it.each([
    ['@やまだ こんにちは', ['@やまだ']],
    ['(@น\u0E49\u0E33)', ['@น\u0E49\u0E33']],
    ['@Иван, привет', ['@Иван']],
    ['@José!', ['@José']],
    ['@राहुल जी', ['@राहुल']],
    ['@やまだ@สมชาย', ['@やまだ']],
  ])('되어야 함: 모든 나라 글자 닉네임 멘션 강조 (%s)', (content, expected) => {
    const r = renderContent(content)
    expect(r.mentions).toEqual(expected)
    expect(r.text).toBe(content)
  })

  it('막혀야 함: @ 바로 앞이 어느 나라든 글자·숫자·결합 부호면 멘션 아님 (한글 바로 뒤도, 트리거가 알림을 안 보냄)', () => {
    for (const content of ['x@やまだ', 'メール@やまだ', '1@สมชาย', 'น\u0E49@สมชาย', '\u{20000}@やまだ', '안녕@minho']) {
      const r = renderContent(content)
      expect(r.mentions).toEqual([])
      expect(r.text).toBe(content)
    }
  })

  it('회귀: 닉네임에 못 쓰는 자모에서 이름이 끊김 ("@민호ㅋㅋ" → @민호)', () => {
    const r = renderContent('@민호ㅋㅋ 웃겨')
    expect(r.mentions).toEqual(['@민호'])
    expect(r.text).toBe('@민호ㅋㅋ 웃겨')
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

describe('CommentItem 한글 호칭·조사가 붙은 멘션 (D-81, 트리거와 같은 규칙)', () => {
  it('"@minho님"·"@민호님이"는 이름 부분만 강조하고 호칭·조사는 보통 글자', () => {
    const r = renderContent('@minho님 고마워요, @민호님이 말한 곳')
    expect(r.mentions).toEqual(['@minho', '@민호'])
    expect(r.text).toBe('@minho님 고마워요, @민호님이 말한 곳')
  })

  it('막혀야 함: 정해진 글자가 아니거나 조사만 붙으면 자르지 않음 ("@notion"·"@민호네집"·"@고양이")', () => {
    expect(renderContent('@notion 써 봤어? @민호네집 @고양이').mentions).toEqual(['@notion', '@민호네집', '@고양이'])
  })
})

describe('CommentItem 해시태그와 멘션이 붙은 경우 (트리거 규칙과 같게)', () => {
  it('#태그@이름: 해시태그는 @ 앞에서 끝나고, @ 앞이 태그 글자라 멘션도 아님 (트리거도 알림을 안 보냄)', () => {
    const r = renderContent('#서울@minho 여기 좋아요')
    expect(r.tags).toEqual(['#서울'])
    expect(r.mentions).toEqual([])
    expect(r.text).toBe('#서울@minho 여기 좋아요')
  })

  it('#태그·@이름 각각은 그대로', () => {
    expect(renderContent('#서울')).toMatchObject({ tags: ['#서울'], mentions: [] })
    expect(renderContent('@minho')).toMatchObject({ tags: [], mentions: ['@minho'] })
    expect(renderContent('#서울 @minho')).toMatchObject({ tags: ['#서울'], mentions: ['@minho'] })
  })

  it('막혀야 함: 영문 태그 바로 뒤 @이름은 트리거가 알림을 안 보내니(앞이 영문) 멘션으로 칠하지 않는다', () => {
    const r = renderContent('#seoul@minho')
    expect(r.tags).toEqual(['#seoul'])
    expect(r.mentions).toEqual([])
    expect(r.text).toBe('#seoul@minho')
  })

  it('엣지: # 바로 뒤 @이름은 태그가 아니라 멘션, 태그 사이 @가 여러 개여도 글자는 그대로', () => {
    expect(renderContent('#@minho')).toMatchObject({ tags: [], mentions: ['@minho'], text: '#@minho' })
    const r = renderContent('#맛집@minho@gmail.com')
    expect(r.tags).toEqual(['#맛집'])
    expect(r.mentions).toEqual([])
    expect(r.text).toBe('#맛집@minho@gmail.com')
  })
})

describe('CommentItem 일반 글자', () => {
  it('막혀야 함: 태그·멘션 모양이 아닌 #·@(뒤가 공백)로 시작하는 글은 강조하지 않는다', () => {
    for (const content of ['# 공지', '@ 안녕', '#', '@']) {
      const r = renderContent(content)
      expect(r.tags).toEqual([])
      expect(r.mentions).toEqual([])
      expect(r.text).toBe(content)
    }
  })
})


describe('CommentItem 긴 단어 (BUG-31)', () => {
  it('긴 URL은 줄을 바꾼다: 본문이 break-words이고, 그 칸(flex-1)이 min-w-0이라 가장 긴 단어보다 좁아질 수 있다', () => {
    const url = 'https://example.com/' + 'a'.repeat(200)
    const { container } = render(
      <CommentItem
        comment={{ id: 'c1', content: url, created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
        onReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onAvatarClick={vi.fn()}
      />,
    )
    const body = container.querySelector('.leading-relaxed')!
    expect(body).toHaveClass('break-words')
    expect(body.closest('.flex-1')).toHaveClass('min-w-0')
  })
})

describe('CommentItem 답글·삭제 버튼 (UX-04)', () => {
  const renderItem = (currentUserId?: string) => {
    const onReply = vi.fn()
    const onDelete = vi.fn()
    render(
      <CommentItem
        comment={{ id: 'c1', content: '댓글', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
        currentUserId={currentUserId}
        onReply={onReply}
        onEdit={vi.fn()}
        onDelete={onDelete}
        onAvatarClick={vi.fn()}
      />,
    )
    return { onReply, onDelete }
  }

  it('되어야 함: 내 댓글의 답글·삭제 버튼은 마우스를 올리지 않아도(터치·키보드) 보이고 누를 수 있다', () => {
    const { onReply, onDelete } = renderItem('a')
    for (const name of ['답글', '삭제']) expectVisibleWithoutHover(screen.getByRole('button', { name }))
    fireEvent.click(screen.getByRole('button', { name: '답글' }))
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onReply).toHaveBeenCalledTimes(1)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 남의 댓글에는 삭제 버튼이 없다', () => {
    renderItem('b')
    expect(screen.getByRole('button', { name: '답글' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '삭제' })).toBeNull()
  })

  it('엣지: 마우스로는 그 댓글에 올렸을 때만 — 글 카드(group) 아무 데나 올려도 모든 댓글 버튼이 보이지 않게 이름 붙인 group', () => {
    renderItem('a')
    const actions = screen.getByRole('button', { name: '답글' }).parentElement!
    expect(actions.className).toContain('group-hover/comment:opacity-100')
    expect(actions.className).not.toMatch(/(^|\s|:)group-hover:opacity-100/)
  })
})

describe('CommentItem 아바타 (N22)', () => {
  const renderAvatar = (avatar_url: string | null) => {
    const { container } = render(
      <CommentItem
        comment={{ id: 'c1', content: '댓글', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'u-a', username: 'alice', avatar_url } }}
        onReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onAvatarClick={vi.fn()}
      />,
    )
    return container.querySelector('img')!.getAttribute('src')
  }

  it('되어야 함: 허용된 프로필 사진(GitHub 등)은 그대로', () => {
    expect(renderAvatar('https://avatars.githubusercontent.com/u/1')).toBe('https://avatars.githubusercontent.com/u/1')
  })

  it('막혀야 함: 허용 목록 밖 주소(보는 사람 IP가 새는 외부 서버)는 띄우지 않고 작성자 id로 만든 기본 그림', () => {
    // 예전 가입 기본값(DiceBear)도: 띄우면 보는 사람마다 작성자 id가 DiceBear로 감 (SEC-09)
    for (const url of ['https://tracker.example/p.png', 'http://api.dicebear.com/x.svg', 'https://api.dicebear.com/7.x/avataaars/svg?seed=u-a', 'javascript:alert(1)']) {
      expect(renderAvatar(url)).toBe(defaultAvatar('u-a'))
    }
  })

  it('엣지: 사진이 없으면 작성자 id로 만든 기본 그림', () => {
    expect(renderAvatar(null)).toBe(defaultAvatar('u-a'))
  })
})

describe('CommentItem 작성자 프로필 (A11Y-02)', () => {
  it('되어야 함: 키보드로 작성자 이름에 가서 Enter를 누르면 프로필을 연다', async () => {
    const onAvatarClick = vi.fn()
    render(
      <CommentItem
        comment={{ id: 'c1', content: '댓글', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
        onReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onAvatarClick={onAvatarClick}
      />,
    )
    const user = userEvent.setup()
    await user.tab()
    expect(screen.getByRole('button', { name: 'alice' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(onAvatarClick).toHaveBeenCalledTimes(1)
  })
})

describe('CommentItem 신고 (D-46)', () => {
  // 화면을 먼저 내린 뒤 로그아웃 상태로 (그린 채 바꾸면 신고 버튼·창이 act 밖에서 다시 그려짐)
  afterEach(() => {
    cleanup()
    useAuth.setState({ user: null })
  })
  const renderAs = (me: string | null) => {
    useAuth.setState({ user: me ? ({ id: me } as User) : null })
    render(
      <CommentItem
        comment={{ id: 'c1', content: '댓글', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
        currentUserId={me ?? undefined}
        onReply={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onAvatarClick={vi.fn()}
      />,
    )
  }

  it('되어야 함: 남의 댓글은 답글 옆 신고 버튼(마우스 없이도 보임), 누르면 댓글 신고 창', async () => {
    renderAs('b')
    const button = screen.getByRole('button', { name: '신고' })
    expectVisibleWithoutHover(button)
    await userEvent.click(button)
    expect(screen.getByRole('dialog', { name: '댓글 신고' })).toBeInTheDocument()
  })

  it('막혀야 함: 내 댓글·비로그인에는 신고 버튼이 없다', () => {
    renderAs('a')
    expect(screen.queryByRole('button', { name: '신고' })).toBeNull()
    cleanup()
    renderAs(null)
    expect(screen.queryByRole('button', { name: '신고' })).toBeNull()
  })
})

describe('CommentItem 수정', () => {
  const renderAs = (me: string, edited_at: string | null = null) => {
    const onEdit = vi.fn()
    render(
      <CommentItem
        comment={{ id: 'c1', content: '댓글', created_at: '2026-12-22T00:00:00Z', edited_at, parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null } }}
        currentUserId={me}
        onReply={vi.fn()}
        onEdit={onEdit}
        onDelete={vi.fn()}
        onAvatarClick={vi.fn()}
      />,
    )
    return onEdit
  }

  it('되어야 함: 내 댓글에는 수정 버튼(마우스 없이도 보임), 누르면 고치기', () => {
    const onEdit = renderAs('a')
    const button = screen.getByRole('button', { name: '수정' })
    expectVisibleWithoutHover(button)
    fireEvent.click(button)
    expect(onEdit).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 남의 댓글에는 수정 버튼이 없다', () => {
    renderAs('b')
    expect(screen.queryByRole('button', { name: '수정' })).toBeNull()
  })

  it('고친 댓글에만 수정됨이 보인다', () => {
    renderAs('b', '2026-12-23T00:00:00Z')
    expect(screen.getByText(/· 수정됨$/)).toBeInTheDocument()
    cleanup()
    renderAs('b')
    expect(screen.queryByText(/수정됨/)).toBeNull()
  })
})

describe('CommentItem 글쓴이 국기', () => {
  const show = (author: { country_code?: string | null; country_uncertain?: boolean | null }) =>
    render(
      <CommentItem
        comment={{ id: 'c1', content: 'hi', created_at: '2026-12-22T00:00:00Z', parent_id: null, author: { id: 'a', username: 'alice', avatar_url: null, ...author } }}
        onReply={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} onAvatarClick={vi.fn()}
      />,
    )
  it('되어야 함: 이름 옆에 접속 국가 국기, 불확실하면 설명에 적는다', () => {
    show({ country_code: 'TH' })
    expect(screen.getByRole('img', { name: '접속 국가: 태국' })).toHaveTextContent('🇹🇭')
    cleanup()
    show({ country_code: 'TH', country_uncertain: true })
    expect(screen.getByRole('img', { name: /정확하지 않을 수 있/ })).toBeInTheDocument()
  })
  it('엣지: 나라를 모르거나 이상한 값이면 아무것도 안 그린다', () => {
    for (const code of [null, undefined, '', 'KOR', '1']) {
      show({ country_code: code })
      expect(screen.queryByRole('img', { name: /접속 국가/ })).toBeNull()
      cleanup()
    }
  })
})
