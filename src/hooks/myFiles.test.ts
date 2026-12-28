import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useLocale } from '@/store/useLocale'
import { STORAGE_LIMIT_MB, storageFullError } from './myFiles'

type Entry = { id: string | null; name: string; metadata: { size?: unknown } | null }
const h = vi.hoisted(() => ({
  files: {} as Record<string, { id: string | null; name: string; metadata: { size?: unknown } | null }[]>, // 버킷 → '<id>/' 아래 항목
  listError: null as null | { message: string },
  calls: [] as string[],
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => ({
        list: async (prefix: string, opts: { limit: number; offset: number }) => {
          h.calls.push(`list ${bucket} ${prefix} ${opts.offset}`)
          if (h.listError) return { data: null, error: h.listError }
          return { data: (h.files[bucket] ?? []).slice(opts.offset, opts.offset + opts.limit), error: null }
        },
      }),
    },
  },
}))

const MB = 1024 * 1024
const LIMIT = 300 * MB
const sized = (n: number, size: number): Entry[] => Array.from({ length: n }, (_, i) => ({ id: `f${i}`, name: `${i}.webp`, metadata: { size } }))

describe('storageFullError: 사용자별 300MB (세 버킷 합)', () => {
  beforeEach(() => {
    h.files = {}
    h.listError = null
    h.calls = []
  })

  it('한도 숫자는 300MB', () => {
    expect(STORAGE_LIMIT_MB).toBe(300)
  })

  it('세 버킷을 모두 끝까지(100개 넘으면 다음 쪽) 읽어 더함', async () => {
    h.files = { avatars: sized(1, MB), 'post-images': sized(150, MB), 'post-videos': sized(2, 50 * MB) } // 251MB
    expect(await storageFullError('me', 49 * MB)).toBeNull()
    expect(await storageFullError('me', 49 * MB + 1)).toMatch(/저장 공간\(300MB\)이 가득 찼어요/)
    expect(h.calls).toEqual(expect.arrayContaining(['list avatars me 0', 'list post-images me 0', 'list post-images me 100', 'list post-videos me 0']))
  })

  it('엣지: 더해서 딱 300MB면 통과, 1바이트 넘으면 막음', async () => {
    h.files = { 'post-videos': sized(1, LIMIT - 10) }
    expect(await storageFullError('me', 10)).toBeNull()
    expect(await storageFullError('me', 11)).not.toBeNull()
  })

  it('파일이 없어도 새 파일만으로 넘으면 막음', async () => {
    expect(await storageFullError('me', LIMIT)).toBeNull()
    expect(await storageFullError('me', LIMIT + 1)).not.toBeNull()
  })

  it('엣지: 폴더 항목(id 없음)·크기를 모르는 항목은 0으로 셈', async () => {
    h.files = { avatars: [{ id: null, name: 'sub', metadata: null }, { id: 'x', name: 'x.webp', metadata: {} }, { id: 'y', name: 'y.webp', metadata: { size: 'abc' } }] }
    expect(await storageFullError('me', LIMIT)).toBeNull()
  })

  it('영어 화면이면 영어 안내', async () => {
    await useLocale.getState().setLocale('en')
    expect(await storageFullError('me', LIMIT + 1)).toMatch(/storage \(300 MB\) is full/)
    await useLocale.getState().setLocale('ko')
  })

  it('막혀야 함: 목록을 못 읽으면 던짐 (모른 채 올리지 않음)', async () => {
    h.listError = { message: 'Failed to fetch' }
    await expect(storageFullError('me', 1)).rejects.toEqual(h.listError)
  })
})
