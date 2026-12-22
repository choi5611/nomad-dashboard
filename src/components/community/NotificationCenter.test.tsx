import { render, act, fireEvent, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import { useStore } from '@/store/useStore'
import NotificationCenter from './NotificationCenter'

// 채널을 호출마다 새 객체로 만들어, 어떤 이름의 채널이 정리됐는지 추적한다
const h = vi.hoisted(() => ({
  channels: [] as { name: string }[],
  notifications: [] as Record<string, unknown>[],
  // 알림을 눌렀을 때 글 조회(from('posts')...maybeSingle()) 결과
  post: { data: null, error: null } as { data: { city_id: string } | null; error: { message: string } | null },
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }))

vi.mock('@/lib/supabase', () => {
  // 알림 목록 조회: from().select().eq().order().limit() → { data: 알림, error: null } (읽음 처리 update도 같은 체인)
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit', 'update']) query[m] = () => query
  query.then = (resolve: (v: unknown) => void) => resolve({ data: h.notifications, error: null })
  query.maybeSingle = async () => h.post
  return {
    supabase: {
      from: vi.fn(() => query),
      channel: vi.fn((name: string) => {
        const ch = { name, on: vi.fn(() => ch), subscribe: vi.fn(() => ch) }
        h.channels.push(ch)
        return ch
      }),
      removeChannel: vi.fn(),
    },
  }
})

const me = { id: 'u1' } as User

// 첫 알림 조회의 setState까지 act 안에서 끝낸다
async function mount() {
  let r!: ReturnType<typeof render>
  await act(async () => {
    r = render(<NotificationCenter />)
  })
  return r
}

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
    fireEvent.click(screen.getByLabelText('알림'))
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
