import { render, screen, act, waitFor, fireEvent, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import UserProfileModal from './UserProfileModal'
import { formatDate } from '@/utils/formatDate'
import { defaultAvatar } from '@/utils/media'

type Call = [string, unknown[]]
type Res = { data: unknown; error: unknown }

// from(table)의 호출 체인을 기록하고, 응답은 h.respond(table, calls)가 정한다
// 실시간 채널은 on()에 넘긴 (조건, 콜백)을 모아 테스트가 이벤트를 흉내 낸다
const h = vi.hoisted(() => ({
  log: [] as { table: string; calls: Call[] }[],
  respond: (_table: string, _calls: Call[]): Promise<Res> => Promise.resolve({ data: null, error: null }),
  listeners: [] as { filter: Record<string, string>; cb: () => void }[],
  posts: {} as Record<string, unknown>,
}))

vi.mock('@/lib/supabase', () => {
  const from = (table: string) => {
    const entry = { table, calls: [] as Call[] }
    h.log.push(entry)
    const b: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'or', 'order', 'limit', 'insert', 'update', 'delete']) {
      b[m] = (...args: unknown[]) => {
        entry.calls.push([m, args])
        return b
      }
    }
    const run = () => h.respond(table, entry.calls)
    b.single = b.maybeSingle = run
    b.then = (ok: (v: Res) => unknown, fail: (e: unknown) => unknown) => run().then(ok, fail)
    return b
  }
  return {
    supabase: {
      from,
      channel: vi.fn(() => {
        const ch = {
          on: (_type: string, filter: Record<string, string>, cb: () => void) => {
            h.listeners.push({ filter, cb })
            return ch
          },
          subscribe: () => ch,
        }
        return ch
      }),
      removeChannel: vi.fn(),
    },
  }
})
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }))
vi.mock('./TravelLog', () => ({ default: ({ userId }: { userId: string }) => <p>travel-{userId}</p> }))
vi.mock('../dashboard/MedalCollection', () => ({ default: ({ userId }: { userId: string }) => <p>medals-{userId}</p> }))
vi.mock('./PostCard', () => ({ default: ({ post }: { post: { content: string } }) => <p>{post.content}</p> }))
vi.mock('@/hooks/useInfinitePosts', () => ({ useInfinitePosts: () => h.posts }))

const ME = 'me'
const profileRow = (id: string) => ({ id, username: `name-${id}`, xp: 60, country_code: 'KR', created_at: '2026-01-01T00:00:00Z', badges: [] })
const ops = (calls: Call[]) => calls.map(([m]) => m)
const fetchesOf = (table: string) => h.log.filter((e) => e.table === table && ops(e.calls).includes('select') && !ops(e.calls).some((m) => ['insert', 'update', 'delete'].includes(m)))

let friendship: { id: string; status: string; user_id: string } | null

// 기본 응답: 프로필은 바로, 친구 관계는 friendship 변수, 쓰기는 성공
function defaultRespond(table: string, calls: Call[]): Promise<Res> {
  if (table === 'user_blocks') return Promise.resolve({ data: [], error: null }) // 차단한 사람 없음
  if (table === 'profiles') {
    const id = calls.find(([m]) => m === 'eq')![1][1] as string
    return Promise.resolve({ data: profileRow(id), error: null })
  }
  const m = ops(calls)
  if (m.includes('update')) {
    friendship = friendship && { ...friendship, status: 'accepted' }
    return Promise.resolve({ data: friendship, error: null })
  }
  if (m.includes('delete')) {
    friendship = null
    return Promise.resolve({ data: null, error: null })
  }
  return Promise.resolve({ data: friendship, error: null })
}

function renderModal(userId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const onClose = vi.fn()
  const view = (id: string) => (
    <QueryClientProvider client={client}>
      <UserProfileModal userId={id} isOpen onClose={onClose} />
    </QueryClientProvider>
  )
  const r = render(view(userId))
  return { ...r, rerenderWith: (id: string) => r.rerender(view(id)), client, onClose }
}

beforeEach(() => {
  vi.clearAllMocks()
  h.log = []
  h.listeners = []
  h.respond = defaultRespond
  h.posts = { status: 'success', data: { pages: [[]] }, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn() }
  friendship = null
  useAuth.setState({ user: { id: ME } as User })
})

describe('UserProfileModal', () => {
  it('BUG-24 막혀야 함: 빠르게 A → B를 열면 늦게 온 A의 응답이 B 화면을 덮지 않는다', async () => {
    const pending: Record<string, (v: Res) => void> = {}
    h.respond = (table, calls) => {
      if (table !== 'profiles') return defaultRespond(table, calls)
      const id = calls.find(([m]) => m === 'eq')![1][1] as string
      return new Promise((r) => { pending[id] = r })
    }
    const { rerenderWith } = renderModal('a')
    await waitFor(() => expect(pending.a).toBeDefined())

    rerenderWith('b')
    await waitFor(() => expect(pending.b).toBeDefined())
    await act(async () => pending.b({ data: profileRow('b'), error: null }))
    expect(await screen.findByText('name-b')).toBeInTheDocument()
    await act(async () => pending.a({ data: profileRow('a'), error: null }))
    await act(() => new Promise((r) => setTimeout(r, 20))) // A 응답이 화면에 반영될 시간을 준다

    expect(screen.getByText('name-b')).toBeInTheDocument()
    expect(screen.queryByText('name-a')).toBeNull()
  })

  it('BUG-24 엣지: 다른 사람으로 바꾸면 응답 전까지 앞사람 이름을 보여 주지 않는다', async () => {
    const { rerenderWith } = renderModal('a')
    expect(await screen.findByText('name-a')).toBeInTheDocument()
    h.respond = (table, calls) => (table === 'profiles' ? new Promise(() => {}) : defaultRespond(table, calls))

    rerenderWith('b')

    expect(screen.queryByText('name-a')).toBeNull()
  })

  it('막혀야 함: 프로필 조회가 실패하면 안내와 다시 시도 버튼, 다시 시도하면 보인다', async () => {
    let fail = true
    h.respond = (table, calls) =>
      table === 'profiles' && fail ? Promise.resolve({ data: null, error: { message: 'boom' } }) : defaultRespond(table, calls)
    renderModal('a')

    expect(await screen.findByText('프로필을 불러오지 못했어요.')).toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }))
    expect(await screen.findByText('name-a')).toBeInTheDocument()
  })

  describe('BUG-22 받은 친구 요청', () => {
    beforeEach(() => {
      friendship = { id: 'f1', status: 'pending', user_id: 'a' }
    })

    it('되어야 함: 수락·거절 버튼, 수락하면 status만 accepted로 바꾸고 DM 버튼으로', async () => {
      renderModal('a')
      await userEvent.click(await screen.findByRole('button', { name: '수락' }))

      const update = h.log.find((e) => ops(e.calls).includes('update'))!
      expect(update.table).toBe('friendships')
      expect(update.calls).toContainEqual(['update', [{ status: 'accepted' }]])
      expect(update.calls).toContainEqual(['eq', ['id', 'f1']])
      expect(toast.success).toHaveBeenCalledWith('친구 요청을 수락했어요!')
      expect(await screen.findByText('메시지 보내기')).toBeInTheDocument()
    })

    it('되어야 함: 거절하면 행을 지우고 요청 보내기 버튼으로', async () => {
      renderModal('a')
      await userEvent.click(await screen.findByRole('button', { name: '거절' }))

      const del = h.log.find((e) => ops(e.calls).includes('delete'))!
      expect(del.calls).toContainEqual(['eq', ['id', 'f1']])
      expect(toast.success).toHaveBeenCalledWith('요청을 거절했어요.')
      expect(await screen.findByText('친구 요청 보내기')).toBeInTheDocument()
    })

    it('막혀야 함: 수락이 실패하면 오류 안내, 버튼은 그대로 다시 누를 수 있다', async () => {
      h.respond = (table, calls) =>
        ops(calls).includes('update') ? Promise.resolve({ data: null, error: { code: '42501', message: 'denied' } }) : defaultRespond(table, calls)
      renderModal('a')
      await userEvent.click(await screen.findByRole('button', { name: '수락' }))

      expect(toast.error).toHaveBeenCalledWith('처리하지 못했어요. 이 작업을 할 권한이 없어요')
      expect(toast.success).not.toHaveBeenCalled()
      expect(await screen.findByRole('button', { name: '수락' })).toBeEnabled()
    })

    it('엣지: 누르기 전에 상대가 요청을 취소했으면(바뀐 행 없음) 성공이라 하지 않고 요청 보내기로', async () => {
      renderModal('a')
      await screen.findByRole('button', { name: '수락' })
      friendship = null // 상대가 취소
      h.respond = (table, calls) => (ops(calls).includes('update') ? Promise.resolve({ data: null, error: null }) : defaultRespond(table, calls))

      await userEvent.click(screen.getByRole('button', { name: '수락' }))

      expect(toast.success).not.toHaveBeenCalled()
      expect(toast.error).toHaveBeenCalledWith('처리하지 못했어요. 대상을 찾을 수 없어요. 그 사이 삭제됐을 수 있어요')
      expect(await screen.findByText('친구 요청 보내기')).toBeInTheDocument()
    })
  })

  it('보낸 요청은 대기 표시, 친구 요청을 보내면 서버가 돌려준 행으로 바로 대기 표시', async () => {
    h.respond = (table, calls) =>
      ops(calls).includes('insert')
        ? Promise.resolve({ data: { id: 'f9', status: 'pending', user_id: ME }, error: null })
        : defaultRespond(table, calls)
    renderModal('a')
    await userEvent.click(await screen.findByText('친구 요청 보내기'))

    const insert = h.log.find((e) => ops(e.calls).includes('insert'))!
    expect(insert.calls).toContainEqual(['insert', [{ user_id: ME, friend_id: 'a' }]])
    expect(await screen.findByText('수락 기다리는 중')).toBeInTheDocument()
  })

  describe('RT-08 친구 관계 실시간 변경', () => {
    it('되어야 함: 변경이 오면 스피너 없이 친구 상태만 다시 받는다 (프로필은 다시 받지 않음)', async () => {
      renderModal('a')
      expect(await screen.findByText('친구 요청 보내기')).toBeInTheDocument()
      const profileFetches = fetchesOf('profiles').length
      const friendshipFetches = fetchesOf('friendships').length

      friendship = { id: 'f1', status: 'pending', user_id: 'a' } // 상대가 요청을 보냄
      act(() => h.listeners.forEach((l) => l.cb()))

      expect(screen.getByText('name-a')).toBeInTheDocument() // 내용이 스피너로 바뀌지 않음
      expect(await screen.findByRole('button', { name: '수락' })).toBeInTheDocument()
      expect(fetchesOf('profiles')).toHaveLength(profileFetches)
      expect(fetchesOf('friendships').length).toBeGreaterThan(friendshipFetches)
    })

    it('INSERT·UPDATE는 내가 낀 행만 구독하고, 닫으면 채널을 정리한다', async () => {
      const { unmount } = renderModal('a')
      await screen.findByText('친구 요청 보내기')

      const filtered = h.listeners.map((l) => `${l.filter.event} ${l.filter.filter ?? '*'}`)
      expect(filtered).toEqual([
        `INSERT user_id=eq.${ME}`,
        `INSERT friend_id=eq.${ME}`,
        `UPDATE user_id=eq.${ME}`,
        `UPDATE friend_id=eq.${ME}`,
        'DELETE *',
      ])
      unmount()
      expect(supabase.removeChannel).toHaveBeenCalledTimes(1)
    })
  })

  describe('N22·BUG-34 아바타', () => {
    const withAvatar = (avatar_url: string | null) => {
      h.respond = (table, calls) =>
        table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), avatar_url }, error: null }) : defaultRespond(table, calls)
    }
    const avatar = () => screen.getByAltText('프로필').getAttribute('src')
    const DEFAULT_A = defaultAvatar('a')

    it('되어야 함: 허용된 주소(GitHub 프로필 사진)는 그대로', async () => {
      withAvatar('https://avatars.githubusercontent.com/u/1?v=4')
      renderModal('a')
      await screen.findByText('name-a')
      expect(avatar()).toBe('https://avatars.githubusercontent.com/u/1?v=4')
    })

    it('막혀야 함: 허용 목록 밖 주소·http는 띄우지 않고 사용자 id로 만든 기본 그림', async () => {
      withAvatar('https://tracker.example/pixel.png')
      const { rerenderWith } = renderModal('a')
      await screen.findByText('name-a')
      expect(avatar()).toBe(DEFAULT_A)

      withAvatar('http://avatars.githubusercontent.com/u/1')
      rerenderWith('b')
      rerenderWith('a')
      await waitFor(() => expect(avatar()).toBe(DEFAULT_A))
    })

    it('엣지: 응답 전에도 seed가 "undefined"가 아니라 그 사용자 id (다른 화면과 같은 기본 얼굴)', () => {
      h.respond = (table, calls) => (table === 'profiles' ? new Promise(() => {}) : defaultRespond(table, calls))
      renderModal('a')
      expect(avatar()).toBe(DEFAULT_A)
    })
  })

  it('엣지: 내 프로필이면 친구 버튼·친구 조회·구독이 없다', async () => {
    renderModal(ME)
    expect(await screen.findByText(`name-${ME}`)).toBeInTheDocument()
    expect(screen.queryByText('친구 요청 보내기')).toBeNull()
    expect(h.log.some((e) => e.table === 'friendships')).toBe(false)
    expect(supabase.channel).not.toHaveBeenCalled()
  })

  it('BUG-39: 가입일은 공통 날짜 표기', async () => {
    renderModal('a')
    await screen.findByText('name-a')
    expect(screen.getByText('가입일').nextElementSibling).toHaveTextContent(formatDate('2026-01-01T00:00:00Z'))
  })

  it('접속 국가: 국기와 "접속 국가: <나라> · <날짜>부터" (서버가 요청 IP로 정한 나라)', async () => {
    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), country_code: 'TH', country_since: '2026-12-20T03:00:00Z' }, error: null }) : defaultRespond(table, calls)
    renderModal('a')
    await screen.findByText('name-a')
    expect(screen.getByText(/접속 국가: 태국/)).toHaveTextContent(`🇹🇭 접속 국가: 태국 · ${formatDate('2026-12-20T03:00:00Z')}부터`)
  })

  it('C28 접속 국가: 서버가 확신하지 못하면(country_uncertain) 나라 뒤에 "정확하지 않을 수 있어요"', async () => {
    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), country_code: 'CN', country_since: null, country_uncertain: true }, error: null }) : defaultRespond(table, calls)
    const first = renderModal('a')
    await screen.findByText('name-a')
    expect(screen.getByText(/접속 국가/)).toHaveTextContent(/^🇨🇳 접속 국가: 중국 · 정확하지 않을 수 있어요$/)
    first.unmount()

    // 회귀: false면 예전 그대로
    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('b'), country_code: 'CN', country_since: null, country_uncertain: false }, error: null }) : defaultRespond(table, calls)
    renderModal('b')
    await screen.findByText('name-b')
    expect(screen.getByText(/접속 국가/)).toHaveTextContent(/^🇨🇳 접속 국가: 중국$/)
  })

  it('접속 국가 엣지: 시작 시각이 없으면 날짜 없이, 나라를 모르면 줄 자체가 없음', async () => {
    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), country_code: 'JP', country_since: null }, error: null }) : defaultRespond(table, calls)
    const first = renderModal('a')
    await screen.findByText('name-a')
    expect(screen.getByText(/접속 국가/)).toHaveTextContent(/^🇯🇵 접속 국가: 일본$/)
    first.unmount()

    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('b'), country_code: null }, error: null }) : defaultRespond(table, calls)
    renderModal('b')
    await screen.findByText('name-b')
    expect(screen.queryByText(/접속 국가/)).toBeNull()
  })

  it('BUG-39 막혀야 함: 가입일이 없으면 "Invalid Date" 대신 —', async () => {
    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), created_at: null }, error: null }) : defaultRespond(table, calls)
    renderModal('a')
    await screen.findByText('name-a')
    expect(screen.getByText('가입일').nextElementSibling).toHaveTextContent(/^—$/)
    expect(screen.queryByText(/Invalid Date/)).toBeNull()
  })

  it('A11Y-09: 보고 있는 탭만 aria-pressed=true, 누르면 옮겨 간다', async () => {
    renderModal('a')
    await screen.findByText('name-a')
    const tab = (name: string) => screen.getByRole('button', { name })
    expect(tab('소개')).toHaveAttribute('aria-pressed', 'true')
    expect(tab('활동')).toHaveAttribute('aria-pressed', 'false')

    await userEvent.click(tab('활동'))
    expect(tab('소개')).toHaveAttribute('aria-pressed', 'false')
    expect(tab('활동')).toHaveAttribute('aria-pressed', 'true')
  })

  describe('D-27 공개 칸만', () => {
    it('막혀야 함: 남의 프로필은 * · 설정 칸 없이 공개 칸 이름을 적어 읽는다', async () => {
      renderModal('a')
      await screen.findByText('name-a')
      const cols = String(fetchesOf('profiles')[0].calls.find(([m]) => m === 'select')![1][0])
      expect(cols).not.toMatch(/\*|is_stealth_mode|is_private_log|username_updated_at|updated_at/)
      for (const c of ['username', 'avatar_url', 'xp', 'badges', 'created_at', 'country_code', 'country_since', 'signup_country', 'country_changes', 'country_uncertain']) {
        expect(cols.split(/,\s*/)).toContain(c)
      }
    })

    it('막혀야 함: 숨김 설정 값이 응답에 섞여 와도 "비공개"라고 드러내지 않고 기록 화면 그대로 (방문은 서버가 숨김)', async () => {
      h.respond = (table, calls) =>
        table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), is_private_log: true }, error: null }) : defaultRespond(table, calls)
      renderModal('a')
      expect(await screen.findByText('medals-a')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '여행' }))
      expect(await screen.findByText('travel-a')).toBeInTheDocument()
      expect(screen.queryByText(/travel log is private|Signal Encrypted/)).toBeNull()
    })
  })

  it('D-68: 서버가 준 뱃지(profiles.badges)는 색으로, 못 받은 뱃지는 흐리게, 숨긴 인플루언서는 값이 있어도 안 보임', async () => {
    h.respond = (table, calls) =>
      table === 'profiles' ? Promise.resolve({ data: { ...profileRow('a'), badges: ['first_step', 'influencer'] }, error: null }) : defaultRespond(table, calls)
    renderModal('a')
    expect((await screen.findByText('첫 걸음')).closest('[title]')).not.toHaveClass('grayscale')
    for (const name of ['트래블러', '커넥터', '지구여행자']) expect(screen.getByText(name).closest('[title]')).toHaveClass('grayscale')
    expect(screen.queryByText('인플루언서')).toBeNull()
  })

  describe('BUG-23 활동 탭', () => {
    it('막혀야 함: 불러오는 중에는 "글 없음" 대신 로딩', async () => {
      h.posts = { status: 'pending' }
      renderModal('a')
      await screen.findByText('name-a')
      await userEvent.click(screen.getByText('활동'))

      expect(await screen.findByText('쓴 글')).toBeInTheDocument() // 활동 탭이 뜬 뒤
      expect(screen.queryByText('아직 쓴 글이 없어요.')).toBeNull()
    })

    it('되어야 함: 다음 페이지가 있으면 더 보기 버튼으로 이어서 불러온다', async () => {
      const fetchNextPage = vi.fn()
      h.posts = { status: 'success', data: { pages: [[{ id: 'p1', content: '첫 글' }]] }, hasNextPage: true, isFetchingNextPage: false, fetchNextPage }
      renderModal('a')
      await screen.findByText('name-a')
      await userEvent.click(screen.getByText('활동'))

      expect(await screen.findByText('첫 글')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '더 보기' }))
      expect(fetchNextPage).toHaveBeenCalled()
    })

    it('막혀야 함: 조회 실패는 "글 없음"이 아니라 실패 안내', async () => {
      h.posts = { status: 'error' }
      renderModal('a')
      await screen.findByText('name-a')
      await userEvent.click(screen.getByText('활동'))

      expect(await screen.findByText('글을 불러오지 못했어요.')).toBeInTheDocument()
      expect(screen.queryByText('아직 쓴 글이 없어요.')).toBeNull()
    })
  })
})

describe('UserProfileModal dialog (A11Y-01)', () => {
  it('받기 전에는 "프로필", 받으면 사용자 이름이 창 이름 (국기 포함), Esc로 닫힌다', async () => {
    h.respond = (table, calls) => (table === 'profiles' ? new Promise(() => {}) : defaultRespond(table, calls))
    const first = renderModal('a')
    expect(screen.getByRole('dialog', { name: '프로필' })).toBeInTheDocument()
    first.unmount()

    h.respond = defaultRespond
    const { onClose } = renderModal('b')
    expect(await screen.findByRole('dialog', { name: /^name-b/ })).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('UserProfileModal 차단 (D-44)', () => {
  // 내 차단 목록: 조회는 blocks, 넣기·지우기는 기록하고 목록을 바꾼다 (insertError가 있으면 실패)
  let blocks: { blocked_id: string; created_at: string; blocked: null }[]
  let insertError: unknown
  beforeEach(() => {
    blocks = []
    insertError = null
    h.respond = (table, calls) => {
      if (table !== 'user_blocks') return defaultRespond(table, calls)
      const m = ops(calls)
      if (m.includes('insert')) {
        if (insertError) return Promise.resolve({ data: null, error: insertError })
        const { blocked_id } = calls.find(([op]) => op === 'insert')![1][0] as { blocked_id: string }
        blocks = [{ blocked_id, created_at: '2026-12-24T00:00:00Z', blocked: null }]
        friendship = null // 서버가 친구 관계를 지움
        return Promise.resolve({ data: null, error: null })
      }
      if (m.includes('delete')) {
        blocks = []
        return Promise.resolve({ data: null, error: null })
      }
      return Promise.resolve({ data: blocks, error: null })
    }
  })
  const writes = (op: string) => h.log.filter((e) => e.table === 'user_blocks' && ops(e.calls).includes(op))

  it('되어야 함: 확인 창(알림 안 감·바뀌는 것)을 거쳐 차단하면 blocked_id만 보내고, 친구 버튼 대신 "차단한 사용자"', async () => {
    friendship = { id: 'f1', status: 'accepted', user_id: ME }
    renderModal('a')
    expect(await screen.findByText('메시지 보내기')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '차단하기' }))

    const confirm = screen.getByRole('dialog', { name: 'name-a님을 차단할까요?' })
    expect(confirm).toHaveTextContent('상대에게 알림이 가지 않아요')
    expect(confirm).toHaveTextContent('친구 관계가 끊기고')
    await userEvent.click(within(confirm).getByRole('button', { name: '차단하기' }))

    expect(writes('insert')[0].calls).toContainEqual(['insert', [{ blocked_id: 'a' }]])
    expect(toast.success).toHaveBeenCalledWith('name-a님을 차단했어요')
    expect(await screen.findByText('차단한 사용자')).toBeInTheDocument()
    expect(screen.queryByText('메시지 보내기')).toBeNull()
    expect(screen.queryByText('친구 요청 보내기')).toBeNull()
    expect(screen.getByRole('button', { name: '차단 해제' })).toBeInTheDocument()
  })

  it('막혀야 함: 확인 창에서 취소하면 아무것도 보내지 않는다', async () => {
    renderModal('a')
    await userEvent.click(await screen.findByRole('button', { name: '차단하기' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'name-a님을 차단할까요?' })).getByRole('button', { name: '취소' }))

    expect(writes('insert')).toEqual([])
    expect(screen.queryByText('차단한 사용자')).toBeNull()
  })

  it('막혀야 함: 차단이 실패하면 알리고 차단 전 화면 그대로', async () => {
    insertError = { code: '42501', message: 'rls' }
    renderModal('a')
    await userEvent.click(await screen.findByRole('button', { name: '차단하기' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'name-a님을 차단할까요?' })).getByRole('button', { name: '차단하기' }))

    expect(toast.error).toHaveBeenCalledWith('차단하지 못했어요: 이 작업을 할 권한이 없어요')
    expect(screen.queryByText('차단한 사용자')).toBeNull()
    expect(screen.getByText('친구 요청 보내기')).toBeInTheDocument()
  })

  it('되어야 함: 이미 차단한 사람은 해제 확인 후 내 행만 지우고, 친구 요청 버튼이 다시 보인다 (친구는 자동으로 안 돌아옴)', async () => {
    blocks = [{ blocked_id: 'a', created_at: '2026-12-24T00:00:00Z', blocked: null }]
    renderModal('a')
    expect(await screen.findByText('차단한 사용자')).toBeInTheDocument()
    expect(screen.queryByText('친구 요청 보내기')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: '차단 해제' }))

    const confirm = screen.getByRole('dialog', { name: 'name-a님 차단을 해제할까요?' })
    expect(confirm).toHaveTextContent('친구는 자동으로 돌아오지 않아요')
    await userEvent.click(within(confirm).getByRole('button', { name: '해제하기' }))

    expect(writes('delete')[0].calls).toEqual(expect.arrayContaining([['eq', ['blocker_id', ME]], ['eq', ['blocked_id', 'a']]]))
    expect(await screen.findByText('친구 요청 보내기')).toBeInTheDocument()
    expect(screen.queryByText('차단한 사용자')).toBeNull()
  })

  it('막혀야 함: 내 프로필에는 차단 버튼이 없다', async () => {
    renderModal(ME)
    await screen.findByText(`name-${ME}`)
    expect(screen.queryByRole('button', { name: '차단하기' })).toBeNull()
  })
})

describe('UserProfileModal 신고 (D-46)', () => {
  const reportWrites = () => h.log.filter((e) => e.table === 'reports')

  it('되어야 함: 남의 프로필 아래 신고하기 → 사용자 신고 창 → 사유를 고르고 보내면 user로 그 사람 id만 보낸다', async () => {
    renderModal('a')
    await userEvent.click(await screen.findByRole('button', { name: '신고하기' }))
    const dialog = screen.getByRole('dialog', { name: '사용자 신고' })
    await userEvent.click(within(dialog).getByRole('radio', { name: '사칭' }))
    await userEvent.click(within(dialog).getByRole('button', { name: '신고하기' }))

    expect(reportWrites().map((e) => e.calls)).toStrictEqual([[['insert', [{ target_type: 'user', target_id: 'a', reason: 'impersonation' }]]]])
    expect(toast.success).toHaveBeenCalledWith('신고가 접수됐어요. 운영자가 확인할게요')
    expect(screen.queryByRole('dialog', { name: '사용자 신고' })).toBeNull()
    expect(screen.getByRole('dialog', { name: /^name-a/ })).toBeInTheDocument() // 프로필 창은 그대로
  })

  it('막혀야 함: 내 프로필에는 신고 버튼이 없다', async () => {
    renderModal(ME)
    await screen.findByText(`name-${ME}`)
    expect(screen.queryByRole('button', { name: '신고하기' })).toBeNull()
  })
})

describe('UserProfileModal 최근 글 쓴 도시 보기 (D-12: 검색 결과를 누르면 프로필만 열림)', () => {
  const city = (name: string) => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'JP', currencyCode: 'JPY' })
  const withLatestPost = (res: Res) => {
    h.respond = (table, calls) => (table === 'posts' ? Promise.resolve(res) : defaultRespond(table, calls))
  }
  beforeEach(() => {
    useStore.setState({ selectedCity: city('Seoul'), cities: [city('Seoul'), city('Tokyo')] })
  })
  const press = async () => fireEvent.click(await screen.findByRole('button', { name: '최근 글 쓴 도시 보기' }))

  it('그 사람이 마지막으로 글을 쓴 도시로 옮기고 창을 닫는다 (도시 id 대소문자 무시)', async () => {
    withLatestPost({ data: { city_id: 'tokyo' }, error: null })
    const { onClose } = renderModal('u1')
    await press()
    await waitFor(() => expect(useStore.getState().selectedCity?.name).toBe('Tokyo'))
    expect(onClose).toHaveBeenCalledTimes(1)
    const q = h.log.find((e) => e.table === 'posts')!.calls
    expect(q).toContainEqual(['eq', ['author_id', 'u1']])
    expect(q).toContainEqual(['order', ['created_at', { ascending: false }]])
  })

  it('막혀야 함: 글이 없으면 안내만 — 도시 그대로, 창도 그대로', async () => {
    withLatestPost({ data: null, error: null })
    const { onClose } = renderModal('u1')
    await press()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('아직 글을 쓴 도시가 없어요.'))
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('엣지: 글의 도시가 지구본 목록에 없으면(지워진 도시 등) 글이 없을 때와 같이', async () => {
    withLatestPost({ data: { city_id: 'atlantis' }, error: null })
    const { onClose } = renderModal('u1')
    await press()
    await waitFor(() => expect(toast).toHaveBeenCalledWith('아직 글을 쓴 도시가 없어요.'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('막혀야 함: 조회가 실패하면 오류 안내, 다시 누를 수 있음', async () => {
    withLatestPost({ data: null, error: { message: 'boom' } })
    const { onClose } = renderModal('u1')
    await press()
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('도시를 찾지 못했어요. 다시 시도해 주세요.'))
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '최근 글 쓴 도시 보기' })).toBeEnabled()
  })
})

