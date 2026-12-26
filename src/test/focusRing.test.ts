import { describe, it, expect } from 'vitest'

// 소스 문자열 검사: jsdom은 :focus-visible 스타일을 계산하지 못해 클래스로 본다
const sources = import.meta.glob<string>('/src/components/**/*.tsx', { query: '?raw', import: 'default', eager: true })

describe('입력창 포커스 표시 (A11Y-08)', () => {
  it('기본 윤곽선을 끈(focus:outline-none) 곳은 같은 줄에 focus-visible:ring-2를 둔다 — 반투명 테두리만으로는 어디에 있는지 안 보임', () => {
    const missing = Object.entries(sources)
      .filter(([file]) => !file.endsWith('.test.tsx'))
      .flatMap(([file, src]) =>
        src.split('\n').flatMap((line, i) =>
          line.includes('focus:outline-none') && !line.includes('focus-visible:ring-2') ? [`${file}:${i + 1}`] : [],
        ),
      )
    expect(missing).toEqual([])
  })

  it('검사가 실제로 소스를 읽는다 (glob이 비면 위 검사는 늘 통과)', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(30)
  })
})

describe('화면 꾸밈에 남의 서버 이미지를 쓰지 않음', () => {
  it("클래스의 배경 이미지(bg-[url(...)])는 외부 주소가 아님 — 열 때마다 사용자 IP가 그 서버로 가고, 서버가 사라지면 깨짐", () => {
    const external = Object.entries(sources)
      .filter(([file]) => !file.endsWith('.test.tsx'))
      .flatMap(([file, src]) => (/bg-\[url\(['"]?(https?:)?\/\//.test(src) ? [file] : []))
    expect(external).toEqual([])
  })
})

