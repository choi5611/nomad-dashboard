import { render, act, fireEvent, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import NotificationCenter from './NotificationCenter'
import { useLocale } from '@/store/useLocale'

// 채널을 호출마다 새 객체로 만들어, 어떤 이름의 채널이 정리됐는지 추적한다
// 조회는 목록(lists)·안 읽음 수(counts)·읽음 처리(updates)로 나눠 센다
const h = vi.hoisted(() => ({
  channels: [] as { name: string; cb?: () => void; status?: (s: string) => void }[],
  notifications: [] as Record<string, unknown>[],
  unread: 0,
  listError: null as null | { message: string },
  lists: 0,
  counts: 0,
  updates: [] as unknown[][],
  // 알림을 눌렀을 때 글 조회(from('posts')...maybeSingle()) 결과
  post: { data: null, error: null } as { data: { city_id: string } | null; error: { message: string } | null },
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

vi.mock('@/lib/supabase', () => {
  // 목록: select().eq().order().limit(), 안 읽음 수: select(_, { head: true }).eq().eq(), 읽음 처리: update().eq()...
  const query = () => {
    const ops: unknown[][] = []
    const q: Record<string, unknown> = {}
    for (const m of ['select', 'eq', 'order', 'limit', 'update']) {
      q[m] = (...args: unknown[]) => {
        ops.push([m, ...args])
        return q
      }
    }
    q.then = (resolve: (v: unknown) => void) => {
      if (ops[0][0] === 'update') {
        h.updates.push(ops)
        return resolve({ data: null, error: null })
      }
      if ((ops[0][2] as { head?: boolean } | undefined)?.head) {
        h.counts++
        return resolve({ count: h.unread, error: null })
      }
      h.lists++
      const limit = ops.find(([m]) => m === 'limit')?.[1] as number | undefined
      resolve(h.listError ? { data: null, error: h.listError } : { data: h.notifications.slice(0, limit), error: null })
    }
    q.maybeSingle = async () => h.post
    return q
  }
  return {
    supabase: {
      from: vi.fn(() => query()),
      channel: vi.fn((name: string) => {
        const ch: Record<string, unknown> = { name }
        ch.on = vi.fn((_type: string, _opts: unknown, cb: () => void) => {
          ch.cb = cb
          return ch
        })
        ch.subscribe = vi.fn((status?: (s: string) => void) => {
          ch.status = status
          return ch
        })
        h.channels.push(ch as (typeof h.channels)[number])
        return ch
      }),
      removeChannel: vi.fn(),
    },
  }
})

const me = { id: 'u1' } as User

// 테스트마다 새 캐시 (main.tsx와 같은 staleTime). 같은 테스트 안의 다시 마운트는 캐시를 같이 쓴다
let client: QueryClient
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } })
  h.unread = 0
  h.listError = null
  h.lists = 0
  h.counts = 0
  h.updates = []
})

// 첫 알림 조회가 화면에 반영될 때까지 act 안에서 끝낸다
async function mount() {
  let r!: ReturnType<typeof render>
  await act(async () => {
    r = render(
      <QueryClientProvider client={client}>
        <NotificationCenter />
      </QueryClientProvider>,
    )
    await new Promise((res) => setTimeout(res, 0))
  })
  return r
}
const bell = () => screen.getByRole('button', { name: /^알림( \(안 읽음 \d+\))?$/ })
// 실시간 콜백을 부르고 다시 받은 값이 반영될 때까지 기다린다
const tick = (fn: () => void) =>
  act(async () => {
    fn()
    await new Promise((res) => setTimeout(res, 0))
  })

describe('NotificationCenter 실시간 채널', () => {
  beforeEach(() => {
    h.channels = []
    h.notifications = []
    vi.mocked(supabase.channel).mockClear()
    vi.mocked(supabase.removeChannel).mockClear()
    useAuth.setState({ user: me })
  })

  it('언마운트하면 만든 채널을 정리하고, 다시 마운트하면 다른 이름의 채널을 만든다', async () => {
    const first = await mount()
    first.unmount()
    expect(supabase.removeChannel).toHaveBeenCalledWith(h.channels[0])

    await mount()
    expect(h.channels).toHaveLength(2)
    expect(h.channels[0].name).toMatch(/^notifications:u1/)
    // 닫히는 중인 같은 이름 채널을 돌려받지 않게 이름이 달라야 한다
    expect(h.channels[1].name).not.toBe(h.channels[0].name)
  })

  it('같은 사용자로 두 곳(데스크톱·모바일)에 동시에 마운트돼도 채널 이름이 겹치지 않는다', async () => {
    const a = await mount()
    await mount()
    expect(new Set(h.channels.map((c) => c.name)).size).toBe(2)

    // 한쪽을 닫아도 그쪽 채널만 정리된다
    a.unmount()
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1)
    expect(supabase.removeChannel).toHaveBeenCalledWith(h.channels[0])
  })

  it('로그인 안 했으면 채널을 만들지 않는다', async () => {
    useAuth.setState({ user: null })
    await mount()
    expect(supabase.channel).not.toHaveBeenCalled()
  })
})

describe('NotificationCenter 글 알림 누르기', () => {
  const city = (name: string) => ({ name, lat: 0, lng: 0, timezone: 'UTC', countryCode: 'KR', currencyCode: 'KRW' })

  beforeEach(() => {
    h.notifications = [{
      id: 'n1', type: 'comment', post_id: 'p1', comment_id: 'c1', sender_id: 's1', is_read: false,
      created_at: new Date().toISOString(), sender_profile: { username: '친구', avatar_url: '' },
    }]
    vi.mocked(toast.error).mockClear()
    useAuth.setState({ user: me })
    useStore.setState({ cities: [city('Seoul'), city('Busan')], selectedCity: city('Seoul'), navigationTarget: null, isSidebarOpen: false })
  })

  async function clickNotification() {
    await mount()
    fireEvent.click(bell())
    await act(async () => {
      fireEvent.click(screen.getByText('친구'))
    })
  }

  it('다른 도시 글의 댓글 알림: 그 도시로 바꾸고 그 글·댓글로 이동', async () => {
    h.post = { data: { city_id: 'busan' }, error: null }
    await clickNotification()
    const s = useStore.getState()
    expect(s.selectedCity?.name).toBe('Busan')
    expect(s.navigationTarget).toEqual({ postId: 'p1', commentId: 'c1' })
    expect(s.isSidebarOpen).toBe(true)
    expect(toast.error).not.toHaveBeenCalled()
  })

  it('A11Y-02: 알림 항목은 버튼 — 이름에 내용·안 읽음이 들어가고, 키보드(Enter)로 그 글로 이동', async () => {
    h.post = { data: { city_id: 'busan' }, error: null }
    await mount()
    fireEvent.click(bell())
    const item = screen.getByRole('button', { name: /친구.*댓글을 남겼어요/ })
    expect(item).toHaveAccessibleName(expect.stringMatching(/안 읽음$/))
    item.focus()
    await act(async () => {
      await userEvent.keyboard('{Enter}')
    })
    expect(useStore.getState().navigationTarget).toEqual({ postId: 'p1', commentId: 'c1' })
  })

  it('A11Y-02 엣지: 읽은 알림 이름에는 "안 읽음"이 없다', async () => {
    h.notifications = [{ ...h.notifications[0], is_read: true }]
    await mount()
    fireEvent.click(bell())
    expect(screen.getByRole('button', { name: /친구.*댓글을 남겼어요/ }).textContent).not.toMatch(/안 읽음/)
  })

  it('막혀야 함: 지워진 글이면 "삭제된 글이에요"만 띄우고 사이드바를 열지 않는다', async () => {
    h.post = { data: null, error: null }
    await clickNotification()
    expect(toast.error).toHaveBeenCalledWith('삭제된 글이에요')
    expect(useStore.getState()).toMatchObject({ navigationTarget: null, isSidebarOpen: false })
    expect(useStore.getState().selectedCity?.name).toBe('Seoul')
  })

  it('엣지: 글을 못 가져오면(네트워크 등) "글을 불러오지 못했어요", 이동하지 않는다', async () => {
    h.post = { data: null, error: { message: 'network' } }
    await clickNotification()
    expect(toast.error).toHaveBeenCalledWith('글을 불러오지 못했어요')
    expect(useStore.getState()).toMatchObject({ navigationTarget: null, isSidebarOpen: false })
  })
})

describe('NotificationCenter 운영 처리 알림', () => {
  // 보낸 사람 없음, detail에 무엇을 했는지 (DB 20261230150000)
  const mod = (detail: string) => ({
    id: 'm-' + detail, type: 'moderation', detail, sender_id: null, sender_profile: null, post_id: null, comment_id: null, is_read: false,
    created_at: new Date().toISOString(),
  })
  beforeEach(() => {
    useAuth.setState({ user: me })
    useStore.setState({ isSettingsOpen: false, isSidebarOpen: false, isChatOpen: false, navigationTarget: null })
    vi.mocked(supabase.from).mockClear()
  })
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })
  async function openItem(name: RegExp) {
    await mount()
    fireEvent.click(bell())
    return screen.getByRole('button', { name })
  }

  it.each([
    ['nickname', '내 닉네임을 기본 이름으로 바꿨어요. 설정에서 바로 새로 고를 수 있어요.'],
    ['profile', '내 프로필 사진·소개를 지웠어요.'],
    ['profile_nickname', '내 프로필 사진·소개를 지우고 닉네임을 기본 이름으로 바꿨어요.'],
    ['suspended', '계정을 이용 정지했어요. 기간·사유는 설정에서 볼 수 있어요.'],
  ])('%s: 방패 + "운영팀이 …" + 이의 연락처, 보낸 사람 사진·이름 없음, 누르면 설정이 열림', async (detail, text) => {
    h.notifications = [mod(detail)]
    const item = await openItem(new RegExp('^운영팀\\s*이 신고를 확인해 ' + text.replace(/[.()]/g, '\\$&')))
    expect(item).toHaveTextContent('이의 제기: 157350@naver.com')
    expect(item.querySelector('img')).toBeNull()
    expect(item).not.toHaveTextContent(/누군가|친구 요청/)
    await act(async () => {
      fireEvent.click(item)
    })
    expect(useStore.getState()).toMatchObject({ isSettingsOpen: true, isChatOpen: false, navigationTarget: null })
    expect(h.updates).toHaveLength(1) // 읽음 표시
  })

  it.each([
    ['post', '내 글을 지웠어요.'],
    ['comment', '내 댓글을 지웠어요.'],
    ['city_message', '내 도시 채팅 메시지를 지웠어요.'],
    ['direct_message', '내 메시지를 지웠어요.'],
    ['city', '내가 등록한 도시를 지웠어요.'],
  ])('%s 지움: 문구만 — 누르면 글 조회·설정·채팅 없이 닫고 읽음 표시', async (detail, text) => {
    h.notifications = [mod(detail)]
    const item = await openItem(new RegExp('^운영팀\\s*이 신고를 확인해 ' + text.replace('.', '\\.')))
    await act(async () => {
      fireEvent.click(item)
    })
    expect(supabase.from).not.toHaveBeenCalledWith('posts')
    expect(useStore.getState()).toMatchObject({ isSettingsOpen: false, isChatOpen: false, isSidebarOpen: false, navigationTarget: null })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(h.updates).toHaveLength(1)
  })

  it('영어: "Moderators …" + 이의 연락처', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    h.notifications = [mod('suspended')]
    await mount()
    fireEvent.click(await screen.findByRole('button', { name: /^Notifications/ }))
    const item = screen.getByRole('button', { name: /^Moderators\s*suspended your account after a report\./ })
    expect(item).toHaveTextContent('To appeal: 157350@naver.com')
  })

  it('회귀: 같은 목록의 일반 알림은 전처럼 보낸 사람 이름·사진', async () => {
    h.notifications = [mod('post'), {
      id: 'n1', type: 'like', post_id: 'p1', sender_id: 's1', is_read: false,
      created_at: new Date().toISOString(), sender_profile: { username: 'mina', avatar_url: '' },
    }]
    const item = await openItem(/^mina\s*님이 내 글을 좋아해요\./)
    expect(item.querySelector('img')).not.toBeNull()
    expect(screen.getByRole('button', { name: /^운영팀/ })).not.toHaveTextContent('mina')
  })
})

describe('NotificationCenter 화면 언어 (D-56)', () => {
  beforeEach(() => {
    h.notifications = [{
      id: 'n1', type: 'like', post_id: 'p1', sender_id: 's1', is_read: false,
      created_at: new Date(Date.now() - 5 * 60_000).toISOString(), sender_profile: { username: 'mina', avatar_url: '' },
    }]
    h.unread = 1
    useAuth.setState({ user: me })
  })
  afterEach(async () => {
    await act(() => useLocale.getState().setLocale('ko'))
  })

  it('되어야 함: 영어로 바꾸면 제목·알림 문장·상대 시간이 영어 (이름이 문장 앞)', async () => {
    await act(() => useLocale.getState().setLocale('en'))
    await mount()
    fireEvent.click(await screen.findByRole('button', { name: 'Notifications (1 unread)' }))
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
    const item = screen.getByRole('button', { name: /^mina\s*liked your post\./ })
    expect(item).toHaveTextContent('5 minutes ago')
    expect(item).toHaveAccessibleName(expect.stringMatching(/Unread$/))
  })

  it('엣지: 한국어는 상대 시간도 한국어', async () => {
    await mount()
    fireEvent.click(bell())
    expect(screen.getByRole('button', { name: /^mina\s*님이 내 글을 좋아해요\./ })).toHaveTextContent('5분 전')
  })
})

describe('NotificationCenter 안 읽음 수·새 알림·재연결', () => {
  const notif = (id: string, is_read = false) => ({
    id, type: 'like', post_id: null, comment_id: null, sender_id: 's1', is_read,
    created_at: new Date().toISOString(), sender_profile: { username: '보낸이' + id, avatar_url: '' },
  })

  beforeEach(() => {
    h.channels = []
    useAuth.setState({ user: me })
  })

  it('안 읽음 수는 최근 20개 안이 아니라 전체를 센다 (25개면 25)', async () => {
    h.notifications = Array.from({ length: 20 }, (_, i) => notif('n' + i))
    h.unread = 25
    await mount()
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 25)'))
    expect(bell()).toHaveTextContent('9+')
  })

  it('20개를 넘으면 더 보기로 다음 20개를 이어 보여 주고, 끝까지 보면 버튼이 없다 (BUG-20)', async () => {
    h.notifications = Array.from({ length: 45 }, (_, i) => notif('n' + i))
    h.unread = 45
    await mount()
    fireEvent.click(bell())
    const shown = () => screen.getAllByText(/^보낸이n\d+$/).length
    await waitFor(() => expect(shown()).toBe(20))

    fireEvent.click(screen.getByText('더 보기', { selector: 'button' }))
    await waitFor(() => expect(shown()).toBe(40))
    expect(screen.getByText('보낸이n39')).toBeInTheDocument()

    fireEvent.click(screen.getByText('더 보기', { selector: 'button' }))
    await waitFor(() => expect(shown()).toBe(45))
    expect(screen.queryByText('더 보기', { selector: 'button' })).toBeNull()
  })

  it('막혀야 함: 딱 20개면 더 볼 것이 없으므로 더 보기 버튼이 없다 (BUG-20)', async () => {
    h.notifications = Array.from({ length: 20 }, (_, i) => notif('n' + i))
    await mount()
    fireEvent.click(bell())
    await waitFor(() => expect(screen.getAllByText(/^보낸이n\d+$/)).toHaveLength(20))
    expect(screen.queryByText('더 보기', { selector: 'button' })).toBeNull()
  })

  it('엣지: 더 본 뒤 새 알림이 오면 늘린 개수 그대로 다시 받는다 (20개로 줄지 않음)', async () => {
    h.notifications = Array.from({ length: 30 }, (_, i) => notif('n' + i))
    await mount()
    fireEvent.click(bell())
    fireEvent.click(await screen.findByText('더 보기', { selector: 'button' }))
    await waitFor(() => expect(screen.getAllByText(/^보낸이n\d+$/)).toHaveLength(30))

    h.notifications = [notif('new'), ...h.notifications]
    await tick(() => h.channels.at(-1)!.cb!())
    await waitFor(() => expect(screen.getAllByText(/^보낸이(n\d+|new)$/)).toHaveLength(31))
  })

  it('새 알림이 오면 목록·수를 다시 받는다 (보낸 사람 프로필을 알림마다 따로 조회하지 않음)', async () => {
    h.notifications = [notif('n1', true)]
    await mount()
    expect(supabase.from).not.toHaveBeenCalledWith('profiles')
    const before = { lists: h.lists, counts: h.counts }

    h.notifications = [notif('n2'), notif('n1', true)]
    h.unread = 1
    await tick(() => h.channels[0].cb!())

    await waitFor(() => expect(h.lists).toBe(before.lists + 1))
    await waitFor(() => expect(h.counts).toBe(before.counts + 1))
    expect(supabase.from).not.toHaveBeenCalledWith('profiles')
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 1)'))
    // 스크린리더가 읽는 알림 수
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('안 읽은 알림 1개'))
  })

  it('연결될 때마다(처음·끊겼다 다시) 그 사이 온 알림을 받는다, 끊길 때는 받지 않는다', async () => {
    await mount()
    const reads = h.lists
    h.unread = 1
    await tick(() => h.channels[0].status!('SUBSCRIBED'))
    await waitFor(() => expect(h.lists).toBe(reads + 1))
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 1)'))

    await tick(() => h.channels[0].status!('CHANNEL_ERROR'))
    await tick(() => h.channels[0].status!('TIMED_OUT'))
    await new Promise((res) => setTimeout(res, 50)) // 잘못 다시 받는다면 끝날 시간
    expect(h.lists).toBe(reads + 1)
    h.unread = 2
    await tick(() => h.channels[0].status!('SUBSCRIBED'))
    await waitFor(() => expect(h.lists).toBe(reads + 2))
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 2)'))
  })

  it('엣지: 캐시가 있어 다시 마운트 때 조회를 건너뛰어도, 구독이 붙으면 비어 있던 동안의 알림을 받는다', async () => {
    const first = await mount()
    first.unmount()
    const reads = h.lists
    await mount()
    expect(h.lists).toBe(reads)
    h.unread = 4
    await tick(() => h.channels[1].status!('SUBSCRIBED'))
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 4)'))
  })

  it('다시 마운트돼도(화면 폭이 바뀜) 수가 0으로 깜빡이지 않는다', async () => {
    h.unread = 3
    const first = await mount()
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 3)'))
    first.unmount()

    render(
      <QueryClientProvider client={client}>
        <NotificationCenter />
      </QueryClientProvider>,
    )
    // 조회가 끝나기 전 첫 화면부터 캐시의 수
    expect(bell()).toHaveAccessibleName('알림 (안 읽음 3)')
  })

  it('이미 읽은 알림을 누르면 읽음 요청도, 수 빼기도 하지 않는다', async () => {
    h.notifications = [notif('n1', true)]
    h.unread = 1
    await mount()
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 1)'))
    fireEvent.click(bell())
    await tick(() => fireEvent.click(screen.getByText('보낸이n1')))
    expect(h.updates).toEqual([])
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 1)'))
  })

  it('안 읽은 알림을 누르면 그 알림만 읽음으로, 수가 하나 준다', async () => {
    h.notifications = [notif('n1')]
    h.unread = 2
    await mount()
    fireEvent.click(bell())
    h.unread = 1
    await tick(() => fireEvent.click(screen.getByText('보낸이n1')))
    expect(h.updates).toEqual([[['update', { is_read: true }], ['eq', 'id', 'n1']]])
    await waitFor(() => expect(bell()).toHaveAccessibleName('알림 (안 읽음 1)'))
  })

  it('막혀야 함: 목록 조회가 실패하면 "없음" 문구 대신 오류 카드, 다시 시도하면 목록', async () => {
    h.listError = { message: 'Failed to fetch' }
    await mount()
    fireEvent.click(bell())
    expect(screen.getByRole('alert')).toHaveTextContent('알림을 불러오지 못했어요')
    expect(screen.queryByText(/아직 알림이 없어요/)).not.toBeInTheDocument()

    h.listError = null
    h.notifications = [notif('n1')]
    await tick(() => fireEvent.click(screen.getByRole('button', { name: /다시 시도/ })))
    expect(await screen.findByText('보낸이n1')).toBeInTheDocument()
  })

  it('알림이 없으면 오류 카드 없이 빈 문구', async () => {
    h.notifications = []
    await mount()
    fireEvent.click(bell())
    expect(screen.getByText(/아직 알림이 없어요/)).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('')
  })
})

describe('NotificationCenter 알림 창 dialog (A11Y-01)', () => {
  beforeEach(() => {
    useAuth.setState({ user: me })
  })

  it('벨 바로 아래(오른쪽 끝을 벨에 맞춤)에 이름이 붙은 dialog로 열리고, Esc로 닫으면 벨로 포커스가 돌아간다', async () => {
    const width = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1000)
    await mount()
    vi.spyOn(bell(), 'getBoundingClientRect').mockReturnValue({ bottom: 40, right: 900 } as DOMRect)
    bell().focus()
    fireEvent.click(bell())

    const dialog = screen.getByRole('dialog', { name: '알림' })
    expect(dialog).toHaveFocus()
    expect(dialog).toHaveStyle({ top: '52px', right: '100px' })

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bell()).toHaveFocus()
    width.mockRestore()
  })

  it('바깥(투명 배경)을 누르면 닫히고, 창 안을 누르면 닫히지 않는다', async () => {
    await mount()
    fireEvent.click(bell())
    fireEvent.pointerDown(screen.getByText('알림'))
    fireEvent.click(screen.getByText('알림'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    const backdrop = screen.getByTestId('dialog-backdrop')
    fireEvent.pointerDown(backdrop)
    fireEvent.click(backdrop)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('막혀야 함: 뒤 화면이 보이는 드롭다운이라 열려 있어도 지구본 멈춤(가리는 창 수)에 세지 않는다 (N23)', async () => {
    await mount()
    fireEvent.click(bell())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(useStore.getState().coveringDialogs).toBe(0)
  })
})
