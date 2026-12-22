import { describe, it, expect } from 'vitest'

// 소스 문자열 검사 (A11Y-06): 글자는 최소 11px, 흰 글자는 50% 이상 (slate-900 위 50% ≈ 5.2:1, 40%는 3.8:1로 AA 4.5 미달)
// 예외: 아이콘 등 대문자 컴포넌트 줄(글자가 아님), aria-hidden 장식
const sources = import.meta.glob<string>('/src/components/**/*.tsx', { query: '?raw', import: 'default', eager: true })

const offending = (pattern: RegExp) =>
  Object.entries(sources)
    .filter(([file]) => !file.endsWith('.test.tsx'))
    .flatMap(([file, src]) =>
      src.split('\n').flatMap((line, i) =>
        pattern.test(line) && !/^\s*<[A-Z]/.test(line) && !line.includes('aria-hidden') ? [`${file}:${i + 1}`] : [],
      ),
    )

describe('읽을 수 있는 글자 (A11Y-06)', () => {
  it('7~10px 글자를 쓰지 않는다', () => {
    expect(offending(/text-\[(6|7|8|9|10)px\]/)).toEqual([])
  })

  it('흰 글자·입력 안내(placeholder)는 50% 미만으로 흐리게 하지 않는다', () => {
    expect(offending(/(^|[\s"'`])((hover|placeholder):)?text-white\/(5|10|15|20|25|30|35|40)\b/)).toEqual([])
  })

  it('검사가 실제로 소스를 읽는다 (glob이 비면 위 검사는 늘 통과)', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(30)
  })
})
