import { describe, it, expect } from 'vitest'

// D-21: 사실과 다른 화면 문구가 다시 들어오지 않게. 메시지는 종단 간 암호화가 아니고(HTTPS만), 국기는 IP로 추정한 접속 국가,
// XP는 하루 한도가 있어 글마다 오르지 않으며, 라운지 활동 여부·사용자 인증 여부는 화면이 알지 못함
const FORBIDDEN: [RegExp, string][] = [
  [/encrypt/i, '암호화 (종단 간 암호화 아님)'],
  [/\bsecure\b/i, '보안 연결·스트림 (특별한 보안 없음)'],
  [/IP-Trace|Location Verified/i, '위치 확인 (IP 추정일 뿐)'],
  [/Verified Since|Nomad Authenticated/i, '인증된 사용자 (인증 절차 없음)'],
  [/\+10 XP/, '글마다 +10 XP (하루 한도 있음)'],
  [/>\s*ACTIVE\s*</, '늘 ACTIVE (활동 여부를 모름)'],
]
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.{ts,tsx}', '!/src/test/**'], { query: '?raw', import: 'default', eager: true })

describe('사실과 다른 화면 문구 (D-21)', () => {
  it('소스를 읽었다', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
  })

  it.each(FORBIDDEN)('막혀야 함: %s', (re, why) => {
    const hits = Object.entries(sources).flatMap(([file, src]) =>
      src.split('\n').map((line, i) => ({ file, i, line })).filter(({ line }) => re.test(line)).map(({ file, i, line }) => `${file}:${i + 1} ${line.trim()}`),
    )
    expect(hits, why).toEqual([])
  })
})
