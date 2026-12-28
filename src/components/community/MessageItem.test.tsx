import { render, screen, fireEvent, act, within, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import type { DMMessage } from '@/types/message'
import type { CityMessage } from '@/types/city-chat'
import { useAuth } from '@/store/useAuth'
import { expectVisibleWithoutHover } from '@/test/hoverOnly'
import MessageItem from './MessageItem'
import CityMessageItem from './CityMessageItem'

// 신고 창이 보내는 insert만 기록한다 (성공 응답)
const h = vi.hoisted(() => ({ inserts: [] as { table: string; row: unknown }[] }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: (table: string) => ({
      insert: (row: unknown) => {
        h.inserts.push({ table, row })
        return Promise.resolve({ data: null, error: null })
      },
    }),
  },
}))

const NOW = new Date('2026-12-22T09:00:00.000Z').getTime()
const ago = (ms: number) => new Date(NOW - ms).toISOString()
const MIN = 60 * 1000

const dm = (patch: Partial<DMMessage> = {}): DMMessage => ({ id: 'm1', sender_id: 'me', content: '안녕', created_at: ago(MIN), ...patch })
const city = (patch: Partial<CityMessage> = {}): CityMessage => ({ id: 'c1', author_id: 'me', city_id: 'seoul', content: '안녕', created_at: ago(MIN), ...patch })

const renderDM = (message: DMMessage, isOwn = true, onDelete = vi.fn()) => {
  render(<MessageItem message={message} isOwn={isOwn} isThemeAmber={false} onDelete={onDelete} />)
  return onDelete
}
const deleteButton = () => screen.queryByRole('button', { name: '메시지 삭제' })
const confirmText = () => screen.queryByText('모든 사람에게서 이 메시지를 삭제할까요?')

describe('메시지 삭제 메뉴', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('5분 안 내 메시지: 삭제 → 확인창 → 삭제하면 onDelete', () => {
    const onDelete = renderDM(dm())
    fireEvent.click(deleteButton()!)
    expect(confirmText()).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).toHaveBeenCalledTimes(1)
    expect(confirmText()).not.toBeInTheDocument()
  })

  it('확인창에서 취소하면 지우지 않는다', () => {
    const onDelete = renderDM(dm())
    fireEvent.click(deleteButton()!)
    fireEvent.click(screen.getByRole('button', { name: '취소' }))
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('길게 누르면(0.5초) 확인창, 짧게 누르면 아무 일 없음', () => {
    renderDM(dm())
    const bubble = screen.getByText('안녕')
    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(300))
    fireEvent.pointerUp(bubble)
    act(() => vi.advanceTimersByTime(1000))
    expect(confirmText()).not.toBeInTheDocument()

    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(500))
    expect(confirmText()).toBeInTheDocument()
  })

  // 안드로이드: 길게 누르는 중 확인창이 뜨고, 손을 떼면 그 자리(배경·버튼)에 click이 떨어진다
  const backdrop = () => document.querySelector('.backdrop-blur-sm') as HTMLElement

  it('길게 누름 → 손 뗌(배경에 click) → 확인창 유지', () => {
    const onDelete = renderDM(dm())
    const bubble = screen.getByText('안녕')
    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(500))
    fireEvent.pointerUp(bubble)
    fireEvent.click(backdrop())
    expect(confirmText()).toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('막혀야 함: 길게 누른 손을 떼며 생긴 click이 삭제 버튼에 떨어져도 지우지 않고, 새로 눌러야 지운다', () => {
    const onDelete = renderDM(dm())
    fireEvent.pointerDown(screen.getByText('안녕'))
    act(() => vi.advanceTimersByTime(500))
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(confirmText()).toBeInTheDocument()

    const confirm = screen.getByRole('button', { name: '삭제' })
    fireEvent.pointerDown(confirm)
    fireEvent.click(confirm)
    expect(onDelete).toHaveBeenCalledTimes(1)
  })

  it('엣지: 손을 뗄 때 click이 안 오면(iOS) 다음 누르기가 그대로 동작한다 (배경을 눌러 닫기)', () => {
    renderDM(dm())
    fireEvent.contextMenu(screen.getByText('안녕'))
    fireEvent.pointerDown(backdrop())
    fireEvent.click(backdrop())
    expect(confirmText()).not.toBeInTheDocument()
  })

  it('남의 메시지에는 메뉴가 없다 (버튼·길게 누르기·우클릭 모두)', () => {
    renderDM(dm({ sender_id: 'friend' }), false)
    expect(deleteButton()).not.toBeInTheDocument()
    const bubble = screen.getByText('안녕')
    fireEvent.contextMenu(bubble)
    fireEvent.pointerDown(bubble)
    act(() => vi.advanceTimersByTime(1000))
    expect(confirmText()).not.toBeInTheDocument()
  })

  it('보낸 지 5분이 지난 내 메시지에는 메뉴가 없다 (경계: 4분 59초는 있음, 5분은 없음)', () => {
    renderDM(dm({ id: 'old', content: '오래됨', created_at: ago(5 * MIN) }))
    expect(deleteButton()).not.toBeInTheDocument()
    fireEvent.contextMenu(screen.getByText('오래됨'))
    expect(confirmText()).not.toBeInTheDocument()

    renderDM(dm({ id: 'edge', content: '경계', created_at: ago(5 * MIN - 1000) }))
    expect(deleteButton()).toBeInTheDocument()
  })

  it('화면을 열어 둔 채 5분이 지나면 메뉴가 사라진다', () => {
    renderDM(dm({ created_at: ago(4 * MIN) }))
    expect(deleteButton()).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(MIN))
    expect(deleteButton()).not.toBeInTheDocument()
  })

  it('지운 메시지는 "삭제된 메시지입니다"만 보이고 메뉴가 없다', () => {
    renderDM(dm({ content: '삭제된 메시지입니다', deleted_at: ago(0) }))
    expect(screen.getByText('삭제된 메시지입니다')).toHaveClass('italic')
    expect(deleteButton()).not.toBeInTheDocument()
  })

  it('도시 채팅: 5분 안 내 메시지에만 메뉴, 지운 메시지는 표시 문구', () => {
    const onDelete = vi.fn()
    const { rerender } = render(<CityMessageItem message={city()} isOwn onProfileClick={vi.fn()} onDelete={onDelete} />)
    fireEvent.click(deleteButton()!)
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).toHaveBeenCalledTimes(1)

    rerender(<CityMessageItem message={city({ author_id: 'other' })} isOwn={false} onProfileClick={vi.fn()} onDelete={onDelete} />)
    expect(deleteButton()).not.toBeInTheDocument()

    rerender(<CityMessageItem message={city({ content: '삭제된 메시지입니다', deleted_at: ago(0) })} isOwn onProfileClick={vi.fn()} onDelete={onDelete} />)
    expect(screen.getByText('삭제된 메시지입니다')).toHaveClass('italic')
    expect(deleteButton()).not.toBeInTheDocument()
  })
})

describe('말풍선 표시', () => {
  it('긴 단어·URL은 말풍선 안에서 줄바꿈 (BUG-31)', () => {
    const long = 'https://example.com/' + 'a'.repeat(300)
    render(<MessageItem message={dm({ content: long })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    render(<CityMessageItem message={city({ content: long + '-city' })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByText(long).closest('div')).toHaveClass('[overflow-wrap:anywhere]')
    expect(screen.getByText(long + '-city').closest('div')).toHaveClass('[overflow-wrap:anywhere]')
  })

  it('막혀야 함: 보내는 중인 내 메시지는 지울 수 없고(아직 서버 id 없음) "보내는 중…"', () => {
    render(<MessageItem message={dm({ pending: true, created_at: new Date().toISOString() })} isOwn isThemeAmber={false} onDelete={vi.fn()} />)
    render(<CityMessageItem message={city({ id: 'c2', content: '도시', pending: true, created_at: new Date().toISOString() })} isOwn onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(deleteButton()).not.toBeInTheDocument()
    expect(screen.getAllByText('보내는 중…')).toHaveLength(2)
  })

  it("도시 채팅: 국가를 모르면 국기를 그리지 않는다 (예전엔 한국 국기, BUG-33)", () => {
    const { container, rerender } = render(<CityMessageItem message={city({ profiles: { username: 'kim', avatar_url: null, country_code: null } })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(container.textContent).not.toContain('🇰🇷')
    rerender(<CityMessageItem message={city({ profiles: { username: 'kim', avatar_url: null, country_code: 'KR' } })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(container.textContent).toContain('🇰🇷')
  })

  it('접속 국가: 국기·나라 코드에 "접속 국가: <나라>" 설명, 모르거나 익명이면 표시 없음', () => {
    render(<CityMessageItem message={city({ author_id: 'u2', profiles: { username: 'kim', avatar_url: null, country_code: 'TH' } })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    const flag = screen.getByRole('img', { name: '접속 국가: 태국' })
    expect(flag).toHaveTextContent('🇹🇭')
    expect(flag).toHaveAttribute('title', '접속 국가: 태국')

    render(<MessageItem message={dm({ sender_id: 'u3', sender: { username: 'lee', avatar_url: null, country_code: 'JP' } })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    const code = screen.getByRole('img', { name: '접속 국가: 일본' })
    expect(code).toHaveTextContent('JP')
    expect(code).toHaveAttribute('title', '접속 국가: 일본')

    render(<MessageItem message={dm({ id: 'm9', sender_id: 'u4', sender: { username: 'park', avatar_url: null, country_code: null } })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    render(<MessageItem message={dm({ id: 'm10', is_anonymous: true, nickname: '익명', sender: { username: 'choi', avatar_url: null, country_code: 'KR' } })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    expect(screen.getAllByRole('img', { name: /접속 국가/ })).toHaveLength(2)
  })

  it('C28 도시 채팅 국기: 서버가 접속 국가를 확신하지 못하면(country_uncertain) 설명 뒤에 "정확하지 않을 수 있어요", false면 예전 그대로', () => {
    render(<CityMessageItem message={city({ author_id: 'u2', profiles: { username: 'kim', avatar_url: null, country_code: 'TH', country_uncertain: true } })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByRole('img', { name: '접속 국가: 태국 · 정확하지 않을 수 있어요' })).toHaveAttribute('title', '접속 국가: 태국 · 정확하지 않을 수 있어요')
    render(<CityMessageItem message={city({ id: 'c3', author_id: 'u3', profiles: { username: 'lee', avatar_url: null, country_code: 'JP', country_uncertain: false } })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByRole('img', { name: '접속 국가: 일본' })).toHaveAttribute('title', '접속 국가: 일본')
    // 어디에도 "VPN" 같은 말은 없음
    expect(document.body.textContent + Array.from(document.querySelectorAll('[title]'), (e) => e.getAttribute('title')).join()).not.toMatch(/vpn|proxy|프록시/i)
  })

  it('도시 채팅: 이름·사진을 누르면 보낸 사람 프로필, 삭제는 메시지 id로', () => {
    const onProfileClick = vi.fn()
    const onDelete = vi.fn()
    render(<CityMessageItem message={city({ id: 'c9', author_id: 'u9', created_at: new Date().toISOString(), profiles: { username: 'kim', avatar_url: null, country_code: null } })} isOwn onProfileClick={onProfileClick} onDelete={onDelete} />)
    fireEvent.click(screen.getByText('kim'))
    fireEvent.click(screen.getByAltText('프로필 사진'))
    expect(onProfileClick).toHaveBeenCalledWith('u9')
    expect(onProfileClick).toHaveBeenCalledTimes(2)
    fireEvent.click(deleteButton()!)
    fireEvent.pointerDown(screen.getByRole('button', { name: '삭제' }))
    fireEvent.click(screen.getByRole('button', { name: '삭제' }))
    expect(onDelete).toHaveBeenCalledWith('c9')
  })

  it('탈퇴한 사람(D-57): 도시 채팅은 "탈퇴한 사용자"로 보이고 눌러도 프로필을 열지 않는다', () => {
    const onProfileClick = vi.fn()
    render(<CityMessageItem message={city({ author_id: null, content: '삭제된 메시지입니다', deleted_at: ago(0), profiles: null })} isOwn={false} onProfileClick={onProfileClick} onDelete={vi.fn()} />)
    fireEvent.click(screen.getByText('탈퇴한 사용자'))
    fireEvent.click(screen.getByAltText('프로필 사진'))
    expect(onProfileClick).not.toHaveBeenCalled()
  })

  it('탈퇴한 사람(D-57): 실명 그룹방에서 보낸 사람이 비면 "탈퇴한 사용자", 익명 라운지는 익명 닉네임 그대로', () => {
    render(<MessageItem message={dm({ id: 'g1', sender_id: null, is_anonymous: false, nickname: null, content: '삭제된 메시지입니다', deleted_at: ago(0) })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    render(<MessageItem message={dm({ id: 'l1', sender_id: null, is_anonymous: true, nickname: '가면', content: '삭제된 메시지입니다', deleted_at: ago(0) })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    expect(screen.getByText('탈퇴한 사용자')).toBeInTheDocument()
    expect(screen.getByText('가면')).toBeInTheDocument()
  })

  it('엣지: 보낸 사람 id는 있는데 프로필을 못 읽으면 탈퇴가 아니라 "알 수 없음"', () => {
    render(<MessageItem message={dm({ id: 'g2', sender_id: 'u5', is_anonymous: false, nickname: null })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    render(<CityMessageItem message={city({ id: 'c5', author_id: 'u5', profiles: null })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getAllByText('알 수 없음')).toHaveLength(2)
    expect(screen.queryByText('탈퇴한 사용자')).toBeNull()
  })
})

describe('메시지 신고 (D-46)', () => {
  beforeEach(() => {
    h.inserts = []
    useAuth.setState({ user: { id: 'me' } as User })
  })
  // 화면을 먼저 내린 뒤 로그아웃 상태로 (그린 채 바꾸면 신고 버튼·창이 act 밖에서 다시 그려짐)
  afterEach(() => {
    cleanup()
    useAuth.setState({ user: null })
  })
  const reportButton = () => screen.queryByRole('button', { name: '메시지 신고' })
  const sendReport = async () => {
    fireEvent.click(reportButton()!)
    const dialog = screen.getByRole('dialog', { name: '메시지 신고' })
    fireEvent.click(within(dialog).getByRole('radio', { name: '스팸·광고' }))
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: '신고하기' })))
  }

  it('되어야 함: 1:1·그룹방 남의 메시지는 신고 버튼(마우스 없이도 보임) → direct_message로 그 메시지 id', async () => {
    render(<MessageItem message={dm({ id: 'm7', sender_id: 'friend' })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    expectVisibleWithoutHover(reportButton()!)
    await sendReport()
    expect(h.inserts).toEqual([{ table: 'reports', row: { target_type: 'direct_message', target_id: 'm7', reason: 'spam' } }])
  })

  it('되어야 함: 익명 라운지 남의 메시지도 신고할 수 있다 (보낸 사람은 서버만 앎)', async () => {
    render(<MessageItem message={dm({ id: 'm8', sender_id: null, is_anonymous: true, nickname: '익명 여우' })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    await sendReport()
    expect(h.inserts).toEqual([{ table: 'reports', row: { target_type: 'direct_message', target_id: 'm8', reason: 'spam' } }])
  })

  it('되어야 함: 도시 채팅 남의 메시지 → city_message로 그 메시지 id', async () => {
    render(<CityMessageItem message={city({ id: 'c7', author_id: 'other' })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expectVisibleWithoutHover(reportButton()!)
    await sendReport()
    expect(h.inserts).toEqual([{ table: 'reports', row: { target_type: 'city_message', target_id: 'c7', reason: 'spam' } }])
  })

  it('막혀야 함: 내 메시지(익명 라운지의 내 것 포함)에는 신고 버튼이 없다', () => {
    render(<MessageItem message={dm()} isOwn isThemeAmber={false} onDelete={vi.fn()} />)
    render(<MessageItem message={dm({ id: 'm2', sender_id: null, is_anonymous: true, nickname: '익명 여우' })} isOwn isThemeAmber={false} onDelete={vi.fn()} />)
    render(<CityMessageItem message={city()} isOwn onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    expect(reportButton()).toBeNull()
  })

  it('막혀야 함: 삭제된 메시지·시스템 메시지에는 신고 버튼이 없다', () => {
    render(<MessageItem message={dm({ sender_id: 'friend', content: '삭제된 메시지입니다', deleted_at: ago(0) })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    render(<CityMessageItem message={city({ author_id: 'other', content: '삭제된 메시지입니다', deleted_at: ago(0) })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    render(<MessageItem message={dm({ id: 'sys', sender_id: 'friend', content: '[SYSTEM] kim님이 나갔습니다' })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    expect(reportButton()).toBeNull()
  })

  it('막혀야 함: 비로그인(도시 채팅 읽기)에는 신고 버튼이 없다', () => {
    useAuth.setState({ user: null })
    render(<CityMessageItem message={city({ author_id: 'other' })} isOwn={false} onProfileClick={vi.fn()} onDelete={vi.fn()} />)
    render(<MessageItem message={dm({ id: 'm3', sender_id: 'friend' })} isOwn={false} isThemeAmber={false} onDelete={vi.fn()} />)
    expect(reportButton()).toBeNull()
  })
})
