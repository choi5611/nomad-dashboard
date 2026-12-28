import { describe, it, expect } from 'vitest'
import { PROFILE_DETAIL_COLUMNS } from '@/components/community/UserProfileBioTab'

// D-27: 남의 프로필은 공개 칸만 읽게 설정 칸(스텔스·여행 기록 숨김·닉네임 바꾼 때·수정 시각)의 SELECT 권한을 줄일 예정
// → 그 뒤 select('*')나 설정 칸 선택은 운영에서 permission denied로 통째로 실패. 내 설정 칸은 get_my_profile 함수로
const PRIVATE = ['is_stealth_mode', 'is_private_log', 'username_updated_at', 'updated_at', 'locale'] // locale: 화면 언어 (D-56)
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/types/database.ts'], { query: '?raw', import: 'default', eager: true })

// .from('profiles')부터 다음 .from( · 세미콜론 · 빈 줄까지를 한 쿼리로, 다른 표에 붙인 profiles(...)·별칭:profiles!fk(...)는 괄호 안을 본다
const chains = Object.entries(sources).flatMap(([file, src]) =>
  [...src.matchAll(/\.from\(\s*['"]profiles['"]\s*\)[\s\S]*?(?=\.from\(|;|\n\s*\n)/g)].map((m) => ({ file, text: m[0] })),
)
const embeds = Object.entries(sources).flatMap(([file, src]) =>
  [...src.matchAll(/\bprofiles(?:![\w]+)?\s*\(([^)]*)\)/g)].filter((m) => !/\.from\(\s*$/.test(src.slice(0, m.index))).map((m) => ({ file, text: m[0] })),
)
const selectsPrivate = (cols: string) => /\*/.test(cols) || PRIVATE.some((c) => new RegExp(`\\b${c}\\b`).test(cols))

describe('profiles는 공개 칸만 이름을 적어 읽는다', () => {
  it('앱의 profiles 쿼리와 다른 표에 붙인 profiles를 찾았다', () => {
    expect(chains.length).toBeGreaterThanOrEqual(5) // 프로필 창·보낸 사람·방장 넘기기 + 수정 4곳 (검색·순위는 공개 칸만 있는 listed_profiles 뷰)
    expect(embeds.length).toBeGreaterThanOrEqual(6)
  })

  it("막혀야 함: from('profiles')에서 select('*')·빈 .select()·설정 칸 선택", () => {
    const bad = chains.filter(({ text }) => {
      const sel = [...text.matchAll(/\.select\(\s*([^)]*)\)/g)].map((m) => m[1])
      return sel.some((s) => s.trim() === '' || selectsPrivate(s))
    })
    expect(bad.map(({ file, text }) => `${file}: ${text.trim()}`)).toEqual([])
  })

  it('막혀야 함: 다른 표에 붙인 profiles(...)에서 * · 설정 칸', () => {
    expect(embeds.filter(({ text }) => selectsPrivate(text)).map(({ file, text }) => `${file}: ${text}`)).toEqual([])
  })

  it('막혀야 함: 프로필 창이 쓰는 칸 상수에 * · 설정 칸', () => {
    expect(selectsPrivate(PROFILE_DETAIL_COLUMNS)).toBe(false)
  })

  it('검사 자체 확인: 공개 칸은 통과, * · 설정 칸은 걸림', () => {
    expect(selectsPrivate('id, username, avatar_url, xp, badges, created_at, country_code')).toBe(false)
    expect(selectsPrivate('*')).toBe(true)
    expect(selectsPrivate('username, is_private_log')).toBe(true)
  })
})
