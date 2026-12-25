import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { detectLocale, isLocale, LOCALE_STORAGE_KEY, useLocale, getT, getLocale } from './useLocale'

const languages = (list: string[], primary = list[0] ?? '') => {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(list)
  vi.spyOn(navigator, 'language', 'get').mockReturnValue(primary)
}

beforeEach(() => localStorage.clear())
afterEach(async () => {
  vi.restoreAllMocks()
  await useLocale.getState().setLocale('ko')
})

describe('detectLocale (D-56 처음 화면 언어)', () => {
  it('되어야 함: 브라우저 언어 순서대로 지원하는 첫 언어', () => {
    languages(['ko-KR', 'en-US'])
    expect(detectLocale()).toBe('ko')
    languages(['ja-JP', 'en-GB', 'ko'])
    expect(detectLocale()).toBe('en')
  })

  it('되어야 함: 이 기기에서 고른 값이 브라우저 언어보다 먼저', () => {
    languages(['ko-KR'])
    localStorage.setItem(LOCALE_STORAGE_KEY, 'en')
    expect(detectLocale()).toBe('en')
  })

  it('엣지: 지원하지 않는 언어만 있으면 영어', () => {
    languages(['ja-JP', 'zh-CN'])
    expect(detectLocale()).toBe('en')
  })

  it('엣지: languages가 비면 navigator.language로', () => {
    languages([], 'ko-KR')
    expect(detectLocale()).toBe('ko')
  })

  it('막혀야 함: 저장된 값이 깨졌으면(지원 안 함·대문자) 무시하고 브라우저 언어', () => {
    languages(['ko-KR'])
    for (const bad of ['fr', 'EN', '', '{"x":1}']) {
      localStorage.setItem(LOCALE_STORAGE_KEY, bad)
      expect(detectLocale()).toBe('ko')
    }
  })

  it('엣지: 저장소를 못 쓰는 브라우저도 브라우저 언어로 (오류로 멈추지 않음)', () => {
    languages(['en-US'])
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(detectLocale()).toBe('en')
  })
})

describe('setLocale', () => {
  it('되어야 함: 영어 사전을 받아 바꾸고 <html lang>도 따라감, 다시 한국어로', async () => {
    expect(getT().common.close).toBe('닫기')
    await useLocale.getState().setLocale('en')
    expect(getLocale()).toBe('en')
    expect(getT().common.close).toBe('Close')
    expect(document.documentElement.lang).toBe('en')

    await useLocale.getState().setLocale('ko')
    expect(getT().common.close).toBe('닫기')
    expect(document.documentElement.lang).toBe('ko')
  })

  it('경쟁: 빨리 두 번 바꾸면 늦게 온 앞의 사전이 마지막 선택을 덮지 않음', async () => {
    const en = useLocale.getState().setLocale('en') // 따로 받는 파일이라 늦게 옴
    const ko = useLocale.getState().setLocale('ko')
    await Promise.all([en, ko])
    expect(getLocale()).toBe('ko')
    expect(getT().common.close).toBe('닫기')
  })
})

describe('isLocale', () => {
  it('지원 목록만', () => {
    expect(isLocale('ko')).toBe(true)
    expect(isLocale('en')).toBe(true)
    for (const v of ['KO', 'fr', '', null, undefined, 1]) expect(isLocale(v)).toBe(false)
  })
})
