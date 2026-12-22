import { describe, it, expect } from 'vitest'

// chat_rooms.created_by는 anon·authenticated가 못 읽는다 (익명 라운지 방장 보호, 마이그레이션 20261222100000)
// → select('*')·빈 .select()(RETURNING *)·created_by 선택은 운영에서 permission denied. 방장 여부는 is_room_owner·my_room_owners로
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true })

// .from('chat_rooms')부터 다음 .from( · 세미콜론 · 빈 줄까지를 한 쿼리로 본다
const chains = Object.entries(sources).flatMap(([file, src]) =>
  [...src.matchAll(/\.from\(\s*['"]chat_rooms['"]\s*\)[\s\S]*?(?=\.from\(|;|\n\s*\n)/g)].map((m) => ({ file, chain: m[0] })),
)

describe('chat_rooms 조회는 created_by 없이 컬럼을 적는다', () => {
  it('앱의 chat_rooms 쿼리를 찾았다', () => {
    // 라운지 목록·만들기는 함수(search_open_rooms·create_chat_room)로 옮겨 4곳 (20261222140000)
    expect(chains.length).toBeGreaterThanOrEqual(4)
  })

  it("막혀야 함: select('*'), 빈 .select(), created_by 선택", () => {
    const bad = chains.filter(({ chain }) => /\.select\(\s*(\)|['"`][^'"`]*(\*|created_by))/.test(chain)).map(({ file, chain }) => `${file}: ${chain.trim()}`)
    expect(bad).toEqual([])
  })
})
