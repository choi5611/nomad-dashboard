import { describe, it, expect, vi, beforeEach } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { fetchSenderProfile } from './messageSenders'

// profiles 조회 횟수와 결과를 테스트가 정한다
const h = vi.hoisted(() => ({
  calls: [] as string[],
  selects: [] as string[],
  result: { data: { username: 'kim', avatar_url: null, country_code: 'KR' }, error: null } as { data: unknown; error: unknown },
}))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({
      select: (cols: string) => (h.selects.push(cols), {
        eq: (_col: string, id: string) => ({
          maybeSingle: async () => {
            h.calls.push(id)
            return h.result
          },
        }),
      }),
    }),
  },
}))

const client = () => new QueryClient({ defaultOptions: { queries: { retryDelay: 0 } } })

describe('fetchSenderProfile 실시간 메시지 보낸 사람 (RT-03)', () => {
  beforeEach(() => {
    h.calls = []
    h.selects = []
    h.result = { data: { username: 'kim', avatar_url: null, country_code: 'KR' }, error: null }
  })

  it('C28: 국기 옆 안내용 country_uncertain도 받는다 (실시간으로 온 도시 채팅 메시지)', async () => {
    await fetchSenderProfile(client(), 'u1')
    expect(h.selects).toEqual(['username, avatar_url, country_code, country_uncertain'])
  })

  it('같은 사람 메시지가 여러 번(동시에도) 와도 프로필은 한 번만 받는다', async () => {
    const qc = client()
    const [a, b] = await Promise.all([fetchSenderProfile(qc, 'u1'), fetchSenderProfile(qc, 'u1')])
    await fetchSenderProfile(qc, 'u1')
    expect(a).toEqual({ username: 'kim', avatar_url: null, country_code: 'KR' })
    expect(b).toEqual(a)
    expect(h.calls).toEqual(['u1'])
  })

  it('다른 사람은 따로 받는다', async () => {
    const qc = client()
    await fetchSenderProfile(qc, 'u1')
    await fetchSenderProfile(qc, 'u2')
    expect(h.calls).toEqual(['u1', 'u2'])
  })

  it('엣지: 5분이 지나면 다시 받는다 (이름·사진 변경 반영)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const qc = client()
      await fetchSenderProfile(qc, 'u1')
      vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1)
      await fetchSenderProfile(qc, 'u1')
      expect(h.calls).toEqual(['u1', 'u1'])
    } finally {
      vi.useRealTimers()
    }
  })

  it('막혀야 함: 조회가 (한 번 더 시도해도) 실패하면 null — 메시지는 보이고 실패는 캐시하지 않는다', async () => {
    h.result = { data: null, error: { message: 'boom' } }
    const qc = client()
    expect(await fetchSenderProfile(qc, 'u1')).toBeNull()
    expect(h.calls).toEqual(['u1', 'u1'])

    h.result = { data: { username: 'kim', avatar_url: null, country_code: null }, error: null }
    expect(await fetchSenderProfile(qc, 'u1')).toMatchObject({ username: 'kim' })
  })
})
