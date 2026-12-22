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
