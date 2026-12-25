import { describe, it, expect } from 'vitest'

// posts는 필요한 칸만 이름을 적어 읽는다 — 공유 링크(D-52)는 id·city_id만
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true })

// .from('posts')부터 다음 .from( · 세미콜론 · 빈 줄까지를 한 쿼리로 본다
const chainsIn = (src: string) => [...src.matchAll(/\.from\(\s*['"]posts['"]\s*\)[\s\S]*?(?=\.from\(|;|\n\s*\n)/g)].map((m) => m[0])
const chains = Object.entries(sources).flatMap(([file, src]) => chainsIn(src).map((chain) => ({ file, chain })))
const selectsAll = (chain: string) => [...chain.matchAll(/\.select\(\s*([^)]*)\)/g)].some((m) => m[1].trim() === '' || m[1].includes('*'))

describe('posts 조회는 칸 이름을 적는다', () => {
  it('공유 링크가 posts에서 id, city_id만 읽는다', () => {
    const link = chains.filter(({ file }) => file.endsWith('/useSharedPostLink.ts'))
    expect(link).toHaveLength(1)
    expect(link[0].chain).toMatch(/\.select\(\s*['"]id, city_id['"]\s*\)/)
  })

  it("막혀야 함: from('posts')에서 select('*')·빈 .select()", () => {
    expect(chains.filter(({ chain }) => selectsAll(chain)).map(({ file, chain }) => `${file}: ${chain.trim()}`)).toEqual([])
  })

  it('검사 자체 확인: * · 빈 select는 걸리고 칸 이름은 통과', () => {
    expect(selectsAll(chainsIn('supabase\n  .from("posts")\n  .select("*")\n  .eq("id", id)\n\n')[0])).toBe(true)
    expect(selectsAll(chainsIn("supabase.from('posts').select()\n\n")[0])).toBe(true)
    expect(selectsAll(chainsIn("supabase.from('posts').select('id, city_id').eq('id', id)\n\n")[0])).toBe(false)
  })
})
