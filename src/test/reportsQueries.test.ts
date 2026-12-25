import { describe, it, expect } from 'vitest'

// reports는 신고한 사람도 읽을 수 없다 (D-46) → insert에 .select()를 붙이면(RETURNING) 운영에서 42501로 신고가 통째로 실패
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true })

// .from('reports')부터 다음 .from( · 세미콜론 · 빈 줄까지를 한 쿼리로 본다
const chainsIn = (src: string) => [...src.matchAll(/\.from\(\s*['"]reports['"]\s*\)[\s\S]*?(?=\.from\(|;|\n\s*\n)/g)].map((m) => m[0])
const chains = Object.entries(sources).flatMap(([file, src]) => chainsIn(src).map((chain) => ({ file, chain })))
const selects = (chain: string) => /\.select\(/.test(chain)

describe('reports는 insert만 하고 돌려받지 않는다', () => {
  it('앱의 reports 쿼리를 찾았다 (신고 보내기)', () => {
    expect(chains.length).toBeGreaterThanOrEqual(1)
  })

  it('막혀야 함: reports 체인의 .select(', () => {
    expect(chains.filter(({ chain }) => selects(chain)).map(({ file, chain }) => `${file}: ${chain.trim()}`)).toEqual([])
  })

  it('검사 자체 확인: 저장소 모양(세미콜론 없음)으로 .select()를 붙이면 걸리고, insert만이면 통과', () => {
    const bad = 'const { error } = await supabase\n  .from("reports")\n  .insert({ reason })\n  .select()\nif (error) throw error\n\n'
    const good = 'const { error } = await supabase\n  .from("reports")\n  .insert({ reason })\nif (error) throw error\n\n'
    expect(chainsIn(bad).some(selects)).toBe(true)
    expect(chainsIn(good)).toHaveLength(1)
    expect(chainsIn(good).some(selects)).toBe(false)
  })
})
