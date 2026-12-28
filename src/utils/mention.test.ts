import { describe, it, expect } from 'vitest'
import { isMentionStart, MENTION_SUFFIX, splitMention } from './mention'
import migration from '../../supabase/migrations/20261228120000_korean_suffix_mentions.sql?raw'

describe('splitMention (멘션 뒤 한글 호칭·조사, D-81)', () => {
  it('호칭(님·씨)과 그 뒤 조사를 뗌', () => {
    expect(splitMention('minho님')).toEqual(['minho', '님'])
    expect(splitMention('민호씨')).toEqual(['민호', '씨'])
    expect(splitMention('민호님이')).toEqual(['민호', '님이'])
    expect(splitMention('minho님께서')).toEqual(['minho', '님께서'])
  })

  it('회귀: 조사 글자로 끝나는 흔한 닉네임은 자르지 않음 (조사만 붙은 멘션도 통째로 강조, 알림은 서버가 가림)', () => {
    expect(splitMention('고양이')).toEqual(['고양이', ''])
    expect(splitMention('김지아')).toEqual(['김지아', ''])
    expect(splitMention('서하은')).toEqual(['서하은', ''])
    expect(splitMention('민호야')).toEqual(['민호야', ''])
    expect(splitMention('도도는')).toEqual(['도도는', ''])
  })

  it('막혀야 함: 정해진 글자가 아니면 통째로 이름 ("@notion"을 "no"로 자르지 않음)', () => {
    expect(splitMention('notion')).toEqual(['notion', ''])
    expect(splitMention('민호네집')).toEqual(['민호네집', ''])
    expect(splitMention('minho')).toEqual(['minho', ''])
  })

  it('엣지: 닉네임은 2자부터 ("가가"는 "가"+"가"가 아님)', () => {
    expect(splitMention('가가')).toEqual(['가가', ''])
    expect(splitMention('no님')).toEqual(['no', '님'])
  })

  it('회귀: 호칭·조사 목록이 서버(마이그레이션)와 같음', () => {
    const server = migration.match(/substr\(tok, k \+ 1\) ~ '([^']+)'/)?.[1]
    expect(server).toBe(MENTION_SUFFIX.source)
  })
})

describe('isMentionStart (@ 바로 앞 글자, 서버 notify_on_comment의 lookbehind와 같음)', () => {
  it('되어야 함: 글 처음·띄어쓰기·문장부호·괄호 뒤의 @는 멘션', () => {
    for (const before of ['', ' ', '\n', '(', '.', '「', '#']) expect(isMentionStart(before)).toBe(true)
  })

  it('막혀야 함: 어느 나라든 글자·0-9·_·결합 부호 바로 뒤의 @는 멘션 아님 (me@example.com, x@名前)', () => {
    for (const before of ['x', 'É', 'ア', '名', 'ㅋ', '가', 'я', 'ก', '\u0E49', '\u094D', '1', '_', '\u{20000}']) expect(isMentionStart(before)).toBe(false)
  })
})
