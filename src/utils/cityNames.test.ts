import { describe, it, expect, afterEach, vi } from 'vitest'
import { useLocale } from '@/store/useLocale'
import { cityLabel, cityMatches, countryLabel, primaryNameLang, textRecord, tileNames } from './cityNames'

const TOKYO = {
  name: 'Tokyo', countryCode: 'JP',
  names: { ko: '도쿄', en: 'Tokyo', ja: '東京', 'zh-Hans': '东京', 'zh-Hant': '東京', es: 'Tokio' },
  aliases: ['동경', '東京都'],
}
const SAO_PAULO = { name: 'Sao Paulo', countryCode: 'BR', names: { pt: 'São Paulo', ko: '상파울루' }, aliases: [] }
const VIENNA = { name: 'Vienna', countryCode: 'AT', names: { ko: '빈', de: 'Wien' }, aliases: ['비엔나'] }
const SPOT = { name: 'Suwon (팔달구, Gyeonggi)', countryCode: 'KR' } // 사용자가 등록한 도시: 이름 칸 없음

describe('cityLabel (D-19)', () => {
  it('되어야 함: 브라우저 언어 순서대로 첫 번째로 있는 이름', () => {
    expect(cityLabel(TOKYO, ['ko-KR', 'en'])).toBe('도쿄')
    expect(cityLabel(TOKYO, ['ja'])).toBe('東京')
    expect(cityLabel(TOKYO, ['it-IT', 'es-ES'])).toBe('Tokio') // 데이터 없는 언어는 건너뜀
  })
  it('되어야 함: 중국어는 지역·문자로 간체/번체', () => {
    expect(cityLabel(TOKYO, ['zh-CN'])).toBe('东京')
    expect(cityLabel(TOKYO, ['zh-TW'])).toBe('東京')
    expect(cityLabel(TOKYO, ['zh-Hant-HK'])).toBe('東京')
    expect(cityLabel(TOKYO, ['zh'])).toBe('东京')
  })
  it('엣지: 이름이 없거나 맞는 언어가 없으면 영어 이름(도시 id의 원본)', () => {
    expect(cityLabel(SPOT, ['ko'])).toBe('Suwon (팔달구, Gyeonggi)')
    expect(cityLabel(TOKYO, ['it'])).toBe('Tokyo')
    expect(cityLabel(TOKYO, [])).toBe('Tokyo')
  })
})

describe('cityMatches (D-19)', () => {
  it('되어야 함: 어느 언어 이름으로도 (부분 일치)', () => {
    for (const q of ['도쿄', '도', '東京', '东京', 'tokio', 'TOK']) expect(cityMatches(TOKYO, q, ['en'])).toBe(true)
  })
  it('되어야 함: 다른 표기(aliases)로도', () => {
    expect(cityMatches(TOKYO, '동경', ['en'])).toBe(true)
    expect(cityMatches(VIENNA, '비엔나', ['en'])).toBe(true)
    expect(cityMatches(VIENNA, '빈', ['en'])).toBe(true) // 한 글자 이름
  })
  it('되어야 함: 악센트·대소문자·띄어쓰기 무시', () => {
    expect(cityMatches(SAO_PAULO, 'são paulo', ['en'])).toBe(true)
    expect(cityMatches(SAO_PAULO, 'saopaulo', ['en'])).toBe(true)
    expect(cityMatches({ name: 'New York', countryCode: 'US' }, 'newyork', ['en'])).toBe(true)
  })
  it('되어야 함: 나라 이름은 브라우저 언어와 영어로', () => {
    expect(cityMatches(TOKYO, '일본', ['ko'])).toBe(true)
    expect(cityMatches(TOKYO, 'Japan', ['ko'])).toBe(true)
    expect(cityMatches(TOKYO, '日本', ['ja'])).toBe(true)
  })
  it('막혀야 함: 다른 도시·다른 언어의 나라 이름·빈 검색어', () => {
    expect(cityMatches(TOKYO, '서울', ['ko'])).toBe(false)
    expect(cityMatches(TOKYO, '日本', ['ko'])).toBe(false) // 일본어 나라 이름은 일본어 브라우저에서만
    expect(cityMatches(TOKYO, '   ', ['ko'])).toBe(false)
    expect(cityMatches(TOKYO, '', ['ko'])).toBe(false)
  })
  it('엣지: 이름 칸 없는 도시·이상한 나라 코드·잘못된 언어 태그에도 죽지 않음', () => {
    expect(cityMatches(SPOT, 'suwon', ['ko'])).toBe(true)
    expect(cityMatches({ name: 'X', countryCode: 'HANS' }, '한스', ['ko'])).toBe(false)
    expect(cityMatches(TOKYO, 'japan', ['not a lang!!'])).toBe(true)
  })
})

describe('textRecord (DB의 names 모양 확인)', () => {
  it('글자 값만 남기고 객체가 아니면 빈 객체', () => {
    expect(textRecord({ ko: '도쿄', en: 1, ja: '', fr: null })).toEqual({ ko: '도쿄' })
    expect(textRecord(['도쿄'])).toEqual({})
    expect(textRecord(null)).toEqual({})
    expect(textRecord('도쿄')).toEqual({})
  })
})

describe('primaryNameLang (지도 바탕 지명 언어)', () => {
  afterEach(() => vi.restoreAllMocks())
  it('브라우저 첫 언어를 도시 이름 열쇠로 (중국어는 간체·번체, 옛 인도네시아어 코드)', () => {
    for (const [langs, key] of [[['ko-KR', 'en'], 'ko'], [['zh-TW'], 'zh-Hant'], [['zh-CN'], 'zh-Hans'], [['in-ID'], 'id']] as const) {
      vi.spyOn(navigator, 'languages', 'get').mockReturnValue([...langs])
      expect(primaryNameLang()).toBe(key)
    }
  })
  it('엣지: 언어 목록이 비면 navigator.language, 그것도 없으면 영어', () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([])
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('ja-JP')
    expect(primaryNameLang()).toBe('ja')
    vi.spyOn(navigator, 'language', 'get').mockReturnValue('')
    expect(primaryNameLang()).toBe('en')
  })
})

describe('도시 이름 언어 순서 (D-56: 고른 화면 언어 먼저)', () => {
  const tokyo = { name: 'Tokyo', names: { ko: '도쿄', en: 'Tokyo', ja: '東京' } }
  afterEach(async () => {
    vi.restoreAllMocks()
    await useLocale.getState().setLocale('ko')
  })

  it('되어야 함: 화면 언어를 직접 고르면 그 언어 이름 (브라우저가 한국어여도)', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ko-KR'])
    await useLocale.getState().setLocale('en', true)
    expect(cityLabel(tokyo)).toBe('Tokyo')
    expect(primaryNameLang()).toBe('en') // 지도 지명도 같은 언어
  })

  it('엣지: 고르지 않았으면 브라우저 언어 (지원 안 하는 일본어 브라우저는 화면이 영어여도 東京)', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['ja-JP'])
    await useLocale.getState().setLocale('en', false)
    expect(cityLabel(tokyo)).toBe('東京')
    expect(primaryNameLang()).toBe('ja')
  })
})

describe('tileNames (지도 이름표의 여러 언어 이름)', () => {
  it('name:언어 칸만 옮기고, 중국어는 간체·번체 열쇠로', () => {
    expect(tileNames({ class: 'city', rank: 7, name: '성남시', name_en: 'Seongnam', 'name:ko': '성남시', 'name:ja': '城南市', 'name:latin': 'Seongnam', 'name:nonlatin': '성남시', 'name:zh-Hant': '城南市', 'name:zh': '城南', 'name:fr': '', 'name:de': 3 }))
      .toEqual({ ko: '성남시', ja: '城南市', 'zh-Hant': '城南市', zh: '城南', 'zh-Hans': '城南' })
    expect(tileNames({ 'name:zh': '首爾', 'name:zh-Hans': '首尔' })['zh-Hans']).toBe('首尔')
    expect(tileNames({ name: '성남시' })).toEqual({})
  })
})

describe('countryLabel', () => {
  it('화면 언어의 나라 이름, 소문자 코드도 되고, 모르는·잘못된 코드는 그대로', () => {
    useLocale.setState({ locale: 'ko', explicit: true })
    expect([countryLabel('KR'), countryLabel('jp')]).toEqual(['대한민국', '일본'])
    useLocale.setState({ locale: 'en', explicit: true })
    expect(countryLabel('KR')).toBe('South Korea')
    expect([countryLabel('ZZZZ'), countryLabel('')]).toEqual(['ZZZZ', ''])
  })
})
