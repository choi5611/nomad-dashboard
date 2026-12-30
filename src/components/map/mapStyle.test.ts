import { describe, it, expect } from 'vitest'
import { createExpression, featureFilter, validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import type { FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
import { FALLBACK_STYLE, buildStyle, fitZoom, isClickablePlace, labelField, placeName, withoutOurCities } from './mapStyle'
import { hiddenByOverlap } from './visibility'

// OpenFreeMap dark 스타일의 줄인 모양 (2026-12-28 tiles.openfreemap.org/styles/dark 의 층 이름·종류 그대로)
const base = (): StyleSpecification => ({
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    ne2_shaded: { type: 'raster', tiles: ['https://tiles.openfreemap.org/natural_earth/ne2sr/{z}/{x}/{y}.png'], tileSize: 256 },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#000' } },
    { id: 'natural_earth', type: 'raster', source: 'ne2_shaded' },
    { id: 'landcover_wood', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover', paint: { 'fill-color': '#111' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#222' } },
    { id: 'boundary_country_z0-4', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary', paint: { 'line-color': '#333' } },
    { id: 'highway_name_motorway', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', layout: { 'text-field': '{ref}' } },
    { id: 'place_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', filter: ['==', ['get', 'class'], 'city'], layout: { 'text-field': '{name:latin}' } },
    { id: 'water_name', type: 'symbol', source: 'openmaptiles', 'source-layer': 'water_name', layout: { 'text-field': '{name:latin}' } },
  ],
})
const ids = (s: StyleSpecification) => s.layers.map((l) => l.id)
const layer = (s: StyleSpecification, id: string) => s.layers.find((l) => l.id === id) as LayerSpecification & { paint?: Record<string, unknown>; layout?: Record<string, unknown> }

describe('buildStyle', () => {
  it('MapLibre 스타일 규칙에 맞는다 (잘못된 칠 이름·값이면 지도가 그 층을 버림)', () => {
    expect(validateStyleMin(buildStyle(base(), 'ko'))).toEqual([])
    expect(validateStyleMin(FALLBACK_STYLE)).toEqual([])
  })

  it('앱 색으로 칠하고, 흐린 지형 사진 대신 위성 사진, 고도 색은 물 밑에, 사진은 도로·이름 아래에', () => {
    const s = buildStyle(base(), 'ko')
    expect(layer(s, 'water').paint?.['fill-color']).toBe('#06111f')
    expect(layer(s, 'landcover_wood').paint?.['fill-opacity']).toBe(0.35) // 고도 색이 비치게
    expect(ids(s)).toEqual(['background', 'landcover_wood', 'relief', 'hills', 'water', 'photo', 'boundary_country_z0-4', 'highway_name_motorway', 'place_city', 'water_name'])
    expect(s.projection).toEqual({ type: 'globe' })
    expect(Object.keys(s.sources)).toEqual(['openmaptiles', 'ne2_shaded', 'nasa', 'dem'])
  })

  it('지명 층만 고른 언어로, 도로 번호 같은 다른 글자는 그대로', () => {
    const s = buildStyle(base(), 'ko')
    expect(layer(s, 'place_city').layout?.['text-field']).toEqual(labelField('place_city', 'ko'))
    expect(layer(s, 'water_name').layout?.['text-field']).toEqual(placeName('ko'))
    expect(layer(s, 'highway_name_motorway').layout?.['text-field']).toBe('{ref}')
  })

  it('누르면 열리는 도시만 점 + 밝은 글자, 원래 흐린 점은 뺌. 나라·도·마을 이름은 원래 칠 그대로 (안 눌리는데 눌릴 것처럼 보이지 않게)', () => {
    const b = base()
    const place = (id: string): LayerSpecification => ({
      id, type: 'symbol', source: 'openmaptiles', 'source-layer': 'place',
      layout: { 'text-field': '{name}', 'icon-image': 'circle-11', 'text-anchor': 'center' }, paint: { 'text-color': '#656565' },
    })
    const clickable = ['place_city_large', 'place_town']
    const plain = ['place_country_major', 'place_state', 'place_suburb', 'place_village', 'place_other']
    b.layers.push(...[...clickable, ...plain].map(place))
    const s = buildStyle(b, 'ko')
    for (const id of clickable) {
      expect(layer(s, id).layout).not.toHaveProperty('icon-image')
      expect(layer(s, id).layout?.['text-anchor']).toBe('left') // 점이 도시 자리에
      const shown = (value: unknown, properties: Record<string, string>) => {
        const e = createExpression(value, 'test')
        if (e.result === 'error') throw e.value
        return String(e.value.evaluate({ zoom: 9 }, { type: 1, properties } as never))
      }
      const { layout, paint } = layer(s, id)
      for (const [name, open] of [['성남시', true], ['오산시', true], ['Pai', true], ['', true], ['가평읍', false], ['진위면', false]] as const) {
        expect(shown(layout?.['text-field'], { name })).toBe(open ? `● ${name}` : name)
        expect(shown(paint?.['text-color'], { name })).toBe(open ? '#e2e8f0' : '#656565')
        expect(isClickablePlace(name)).toBe(open) // 보이는 점과 실제로 눌리는 것이 같게
      }
    }
    for (const id of plain) {
      expect(layer(s, id).layout).toEqual({ 'text-field': placeName('ko'), 'icon-image': 'circle-11', 'text-anchor': 'center' })
      expect(layer(s, id).paint).toEqual({ 'text-color': '#656565' })
    }
    expect(validateStyleMin({ ...s, sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm' })).toEqual([])
  })

  it('받은 스타일 객체는 바꾸지 않는다 (언어를 바꿔 다시 만들 때 원본이 필요)', () => {
    const b = base()
    const before = JSON.stringify(b)
    buildStyle(b, 'ko')
    expect(JSON.stringify(b)).toBe(before)
  })

  it('엣지: 층 이름이 바뀌어 water·선·글자 층이 없어도 고도 색과 사진은 그린다', () => {
    const s = buildStyle({ ...base(), layers: [{ id: 'background', type: 'background' }] }, 'en')
    expect(ids(s)).toEqual(['background', 'relief', 'hills', 'photo'])
    expect(validateStyleMin(s)).toEqual([])
  })

  it('대신 쓰는 스타일은 글자 층이 없어 글꼴 서버가 없어도 된다', () => {
    expect(FALLBACK_STYLE.glyphs).toBeUndefined()
    expect(FALLBACK_STYLE.layers.some((l) => l.type === 'symbol')).toBe(false)
  })
})

describe('placeName (지도 지명 언어)', () => {
  const evaluate = (lang: string, props: Record<string, string>) => {
    // 고른 이름 → 로마자 → 현지 이름 순서: coalesce의 get 열쇠 목록으로 확인
    const keys = (placeName(lang).slice(1) as ['get', string][]).map((e) => e[1])
    return props[keys.find((k) => props[k]) ?? '']
  }
  const seoul = { 'name:ko': '서울', 'name:en': 'Seoul', name_en: 'Seoul', 'name:latin': 'Seoul', name: '서울' }

  it('한국어는 name:ko, 없으면 로마자 → 현지 이름', () => {
    expect(evaluate('ko', seoul)).toBe('서울')
    expect(evaluate('ko', { 'name:latin': 'Ubud', name: 'Ubud' })).toBe('Ubud')
    expect(evaluate('ko', { name: 'Ubud' })).toBe('Ubud')
  })

  it('영어는 name:en 다음 name_en (OpenMapTiles는 두 이름을 다 씀)', () => {
    expect(placeName('en').slice(1, 3)).toEqual([['get', 'name:en'], ['get', 'name_en']])
    expect(evaluate('en', { name_en: 'Busan', 'name:latin': 'Busan-si', name: '부산' })).toBe('Busan')
  })

  it('중국어 간체 이름이 없으면 그냥 중국어 이름 (zh-Hans → zh)', () => {
    expect(evaluate('zh-Hans', { 'name:zh': '首尔', name: '서울' })).toBe('首尔')
  })
})

describe('withoutOurCities (앱 핀이 있는 도시는 지도 쪽 이름을 숨김)', () => {
  const visible = (filter: FilterSpecification, properties: Record<string, string>) =>
    featureFilter(filter, 'filter').filter({ zoom: 5 }, { type: 1, properties, geometry: [] } as never)
  const ours = ['Seoul', '서울', 'London']

  it('영어 이름이나 현지 이름이 우리 도시면 숨기고, 아니면 원래 조건대로', () => {
    const f = withoutOurCities(['==', ['get', 'class'], 'city'], ours)
    expect(visible(f, { class: 'city', name_en: 'Seoul', name: '서울' })).toBe(false)
    expect(visible(f, { class: 'city', 'name:en': 'London', name: 'London' })).toBe(false)
    expect(visible(f, { class: 'city', name: '서울' })).toBe(false) // 영어 이름이 없는 타일
    expect(visible(f, { class: 'city', name_en: 'Busan', name: '부산' })).toBe(true)
    expect(visible(f, { class: 'town', name_en: 'Busan' })).toBe(false) // 원래 조건은 그대로 지킴
  })

  it('엣지: 원래 조건이 없는 층, 이름이 하나도 없는 지명, 우리 도시가 0개', () => {
    expect(visible(withoutOurCities(undefined, ours), { name_en: 'Seoul' })).toBe(false)
    expect(visible(withoutOurCities(undefined, ours), {})).toBe(true)
    expect(visible(withoutOurCities(undefined, []), { name_en: 'Seoul' })).toBe(true)
  })
})

describe('fitZoom (지구본이 화면 짧은 쪽의 75%)', () => {
  it('짧은 쪽 586.7px에서 1.5, 두 배마다 1씩', () => {
    expect(fitZoom(1200, 440 / 0.75)).toBeCloseTo(1.5)
    expect(fitZoom(1200, 880 / 0.75)).toBeCloseTo(2.5)
  })

  it('세로 화면은 폭 기준 (휴대폰에서 지구본 양옆이 잘리지 않게)', () => {
    expect(fitZoom(390, 844)).toBeCloseTo(fitZoom(844, 390))
    expect(fitZoom(390, 844)).toBeLessThan(1.5)
  })
})

describe('hiddenByOverlap (이름표끼리 겹치면 앞 순서만 남김)', () => {
  it('1px라도 겹치면 숨김, 맞닿기만 하면 아님, 크기 0 상자는 빼고, 숨긴 상자는 다른 상자를 숨기지 않음', () => {
    const b = (l: number, t = 0) => ({ left: l, top: t, right: l + 10, bottom: t + 10 })
    expect([...hiddenByOverlap([b(0), b(9)])]).toEqual([1])
    expect([...hiddenByOverlap([b(0), b(10)])]).toEqual([]) // 옆으로 맞닿음
    expect([...hiddenByOverlap([b(0), b(0, 10)])]).toEqual([]) // 위아래 맞닿음
    expect([...hiddenByOverlap([b(0), b(9, 9)])]).toEqual([1]) // 모서리 1px
    expect([...hiddenByOverlap([{ left: 0, top: 0, right: 0, bottom: 0 }, b(0)])]).toEqual([])
    expect([...hiddenByOverlap([b(0), b(9), b(18)])]).toEqual([1])
    expect([...hiddenByOverlap([])]).toEqual([])
  })
})
