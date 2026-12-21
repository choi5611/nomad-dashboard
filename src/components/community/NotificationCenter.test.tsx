import { render, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/store/useAuth'
import NotificationCenter from './NotificationCenter'

// 채널을 호출마다 새 객체로 만들어, 어떤 이름의 채널이 정리됐는지 추적한다
const h = vi.hoisted(() => ({ channels: [] as { name: string }[] }))

vi.mock('@/lib/supabase', () => {
  // 알림 목록 조회: from().select().eq().order().limit() → { data: [], error: null }
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit']) query[m] = () => query
  query.then = (resolve: (v: unknown) => void) => resolve({ data: [], error: null })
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
