import { renderHook, act } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useFriends } from './useFriends'

// 채널을 호출마다 새 객체로 만들어, 어떤 이름의 채널이 정리됐는지 추적한다
// 친구 목록 행(rows)은 테스트가 정하고, 마지막 채널의 변경 콜백(onChange)으로 실시간 갱신을 흉내 낸다
const h = vi.hoisted(() => ({ channels: [] as { name: string }[], rows: [] as unknown[], onChange: () => {} }))

vi.mock('@/lib/supabase', () => {
  // 친구 목록 조회: from().select().or() → { data: rows, error: null }
  const query: Record<string, unknown> = {}
  for (const m of ['select', 'or']) query[m] = () => query
  query.then = (resolve: (v: unknown) => void) => resolve({ data: h.rows, error: null })
  return {
    supabase: {
      from: vi.fn(() => query),
      channel: vi.fn((name: string) => {
        const ch = {
          name,
          on: vi.fn((_event: string, _filter: unknown, cb: () => void) => {
            h.onChange = cb
            return ch
          }),
          subscribe: vi.fn(() => ch),
        }
        h.channels.push(ch)
        return ch
      }),
      removeChannel: vi.fn(),
    },
  }
})

const me = { id: 'u1' } as User

// 첫 친구 목록 조회의 setState까지 act 안에서 끝낸다
async function mount(user: User | null = me) {
  let r!: ReturnType<typeof renderHook<ReturnType<typeof useFriends>, unknown>>
  await act(async () => {
    r = renderHook(() => useFriends(user, null))
  })
  return r
}

describe('useFriends 실시간 채널', () => {
  beforeEach(() => {
    h.channels = []
    h.rows = []
    vi.mocked(supabase.channel).mockClear()
    vi.mocked(supabase.removeChannel).mockClear()
  })

  it('언마운트하면 만든 채널을 정리하고, 다시 마운트하면 다른 이름의 채널을 만든다', async () => {
    const first = await mount()
    first.unmount()
    expect(supabase.removeChannel).toHaveBeenCalledWith(h.channels[0])

    await mount()
    expect(h.channels).toHaveLength(2)
    expect(h.channels[0].name).toMatch(/^friendships_changes/)
    // 닫히는 중인 같은 이름 채널을 돌려받지 않게 이름이 달라야 한다
    expect(h.channels[1].name).not.toBe(h.channels[0].name)
  })

  it('친구 목록과 DM 화면이 동시에 쓰여도 채널 이름이 겹치지 않고, 한쪽만 정리된다', async () => {
    const a = await mount()
    await mount()
    expect(new Set(h.channels.map((c) => c.name)).size).toBe(2)

    a.unmount()
    expect(supabase.removeChannel).toHaveBeenCalledTimes(1)
    expect(supabase.removeChannel).toHaveBeenCalledWith(h.channels[0])
  })

  it('로그인 안 했으면 채널을 만들지 않고 로딩을 끝낸다', async () => {
    const { result } = await mount(null)
    expect(supabase.channel).not.toHaveBeenCalled()
    expect(result.current.loading).toBe(false)
  })
})

// 나(u1)와의 친구 관계 행 (내가 보낸 요청 기준)
const row = (id: string, status = 'accepted') => ({
  id: `f-${id}`,
  status,
  user_id: 'u1',
  friend_id: id,
  requester: { id: 'u1', username: 'me', avatar_url: null },
  recipient: { id, username: id, avatar_url: null },
})

describe('useFriends 그룹 만들기 선택', () => {
  beforeEach(() => {
    h.rows = [row('bob'), row('carol')]
  })

  it('고른 친구가 목록에서 빠지면(친구 끊김) 선택에서도 빠지고, 남은 친구는 그대로', async () => {
    const { result } = await mount()
    act(() => {
      result.current.toggleSelection('bob')
      result.current.toggleSelection('carol')
    })
    expect(result.current.selectedIds).toEqual(['bob', 'carol'])

    h.rows = [row('carol')]
    await act(async () => h.onChange())
    expect(result.current.selectedIds).toEqual(['carol'])
  })

  it('막혀야 함: 수락 대기로 남은 관계도 선택에서 빠진다', async () => {
    const { result } = await mount()
    act(() => result.current.toggleSelection('bob'))

    h.rows = [row('bob', 'pending'), row('carol')]
    await act(async () => h.onChange())
    expect(result.current.selectedIds).toEqual([])
    expect(result.current.acceptedFriends.map((f) => f.id)).toEqual(['carol'])
  })
})
