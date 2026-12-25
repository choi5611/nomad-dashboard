import { describe, it, expect } from 'vitest'
import ko from './ko'
import en from './en'

// 사전 모양: 키 경로 → 값 종류 (함수는 인자 수까지)
function shape(node: unknown, path = ''): Record<string, string> {
  if (typeof node === 'function') return { [path]: `function/${node.length}` }
  if (node && typeof node === 'object') return Object.assign({}, ...Object.entries(node).map(([k, v]) => shape(v, path ? `${path}.${k}` : k)))
  return { [path]: typeof node }
}

// 사전의 모든 글자 (함수는 숫자 인자로 불러 본 결과)
function texts(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') return [[path, node]]
  if (typeof node === 'function') return [[path, String(node(...Array(node.length).fill(2)))]]
  if (node && typeof node === 'object') return Object.entries(node).flatMap(([k, v]) => texts(v, path ? `${path}.${k}` : k))
  return []
}

describe('화면 글자 사전 (D-56)', () => {
  it('영어 사전이 한국어 사전과 같은 키·같은 모양 (빠진 번역 없음)', () => {
    expect(shape(en)).toEqual(shape(ko))
  })

  it('막혀야 함: 영어 사전에 한글이 남음 (번역 안 하고 붙여 넣은 것)', () => {
    expect(texts(en).filter(([, s]) => /[가-힣]/.test(s))).toEqual([])
  })

  it('막혀야 함: 빈 글자', () => {
    expect([...texts(ko), ...texts(en)].filter(([, s]) => s.trim() === '')).toEqual([])
  })
})
