import { afterEach, describe, expect, it, vi } from 'vitest'

// supabase.ts는 모듈을 읽을 때 환경 변수를 보므로 테스트마다 새로 읽는다
async function loadWith(url: string, key: string) {
  vi.stubEnv('VITE_SUPABASE_URL', url)
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', key)
  return import('./supabase')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('supabase 클라이언트 환경 변수', () => {
  it('둘 다 없어도 모듈을 읽다가 죽지 않고 설정 없음으로 알린다 (흰 화면 대신 안내 화면)', async () => {
    const mod = await loadWith('', '')
    expect(mod.isSupabaseConfigured).toBe(false)
    expect(mod.supabase).toBeDefined()
  })

  it('하나만 있으면 설정 없음', async () => {
    expect((await loadWith('https://example.supabase.co', '')).isSupabaseConfigured).toBe(false)
    vi.resetModules()
    expect((await loadWith('', 'anon-key')).isSupabaseConfigured).toBe(false)
  })

  it('둘 다 있으면 설정됨', async () => {
    const mod = await loadWith('https://example.supabase.co', 'anon-key')
    expect(mod.isSupabaseConfigured).toBe(true)
  })
})

describe('supabase Realtime 재연결 (UX-06)', () => {
  it('하트비트가 끊김(disconnected)을 알리면 재시도 간격을 기다리지 않고 바로 다시 연결한다', async () => {
    const { supabase } = await loadWith('https://example.supabase.co', 'anon-key')
    const connect = vi.spyOn(supabase.realtime, 'connect').mockImplementation(() => {})
    supabase.realtime.heartbeatCallback('disconnected')
    expect(connect).toHaveBeenCalledTimes(1)
  })

  it('막혀야 함: 정상(ok·sent)·시간 초과(timeout, realtime-js가 직접 다시 연결)에는 따로 연결하지 않는다', async () => {
    const { supabase } = await loadWith('https://example.supabase.co', 'anon-key')
    const connect = vi.spyOn(supabase.realtime, 'connect').mockImplementation(() => {})
    for (const s of ['ok', 'sent', 'timeout', 'error'] as const) supabase.realtime.heartbeatCallback(s)
    expect(connect).not.toHaveBeenCalled()
  })

  it('Worker가 있으면 하트비트를 Worker에서 보내고, 없으면(jsdom·옛 브라우저) 끄고도 클라이언트를 만든다', async () => {
    expect((await loadWith('https://example.supabase.co', 'anon-key')).supabase.realtime.worker).toBe(false)
    vi.resetModules()
    vi.stubGlobal('Worker', class {})
    try {
      expect((await loadWith('https://example.supabase.co', 'anon-key')).supabase.realtime.worker).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
