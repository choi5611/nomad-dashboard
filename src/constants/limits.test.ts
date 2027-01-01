import { describe, it, expect } from 'vitest'
import { TEXT_LIMITS } from './limits'
import missing from '../../supabase/migrations/20270101140000_missing_length_limits.sql?raw'
import migration from '../../supabase/migrations/20261215100100_rate_limit_and_length_limits.sql?raw'

// 앱 한도가 DB check 제약보다 크면 저장할 때 DB 오류가 그대로 뜸 (D-10) — 마이그레이션의 숫자와 맞춰 봄
const dbLimit = (constraint: string, column = 'content') => {
  const m = migration.match(new RegExp(`${constraint}\\s+check \\(.*?char_length\\(${column}\\) <= (\\d+)`))
  if (!m) throw new Error(`${constraint} 제약을 못 찾음`)
  return Number(m[1])
}

describe('TEXT_LIMITS는 DB 한도와 같거나 작다', () => {
  it('글·댓글·도시 채팅·1:1·방 메시지는 DB와 같다 (더 작으면 DB가 받아 줄 글을 앱이 막음)', () => {
    expect(TEXT_LIMITS.post).toBe(dbLimit('posts_len'))
    expect(TEXT_LIMITS.comment).toBe(dbLimit('comments_len'))
    expect(TEXT_LIMITS.cityChat).toBe(dbLimit('messages_len'))
    expect(TEXT_LIMITS.chat).toBe(dbLimit('dm_len'))
  })

  it('방 이름은 DB보다 짧게(목록에서 잘리지 않게), 설명·태그는 DB와 같다', () => {
    expect(TEXT_LIMITS.roomName).toBeLessThanOrEqual(dbLimit('rooms_len', 'name'))
    expect(TEXT_LIMITS.roomTags).toBe(Number(missing.match(/array_to_string\(tags, ',', ''\)\) <= (\d+)/)![1]))
    expect(TEXT_LIMITS.roomName).toBeLessThanOrEqual(Number(missing.match(/char_length\(custom_name\) <= (\d+)/)![1]))
    expect(TEXT_LIMITS.roomDescription).toBe(Number(migration.match(/char_length\(coalesce\(description, ''\)\) <= (\d+)/)![1]))
  })
})
