import type { ExpressionSpecification, FilterSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'

// 바탕 지도: OpenFreeMap(키·가입·한도 없음, OSM 데이터). 막히면 FALLBACK_STYLE로 그린다 (도시 핀은 DOM이라 그대로 보임)
export const BASE_STYLE_URL = 'https://tiles.openfreemap.org/styles/dark'
// 멀리서 보이는 위성 사진(NASA Blue Marble, 공공 저작물, z8까지)과 확대했을 때 고도 색·산 그림자용 고도 타일(AWS 공개 데이터)
const NASA_TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg'
const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
// 한 줄: 도시 검색 자동완성 사전(public/places.json)이 GeoNames 자료(CC BY 4.0). 설명 "(weather, places)"는 뺌 — 붙이면 1400px 화면에서 도시를 고른 뒤 출처가 두 줄로 늘어 날씨·환율 칸 밑으로 삐져나옴
export const OPEN_METEO_ATTRIBUTION = '<a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> · <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a>)'

// 지도 자체 지명 중 언어를 바꾸는 층 / 앱 핀과 이름이 겹치면 숨기는 층 / 누르면 그 도시 커뮤니티를 여는 층
export const LABEL_LAYER = /^(place_|water_name)/
export const PLACE_LAYER = /^place_(city|town|village)/
export const CLICKABLE_PLACE_LAYER = /^place_(city|town)/
// 누르면 핀 건의 창이 뜨는 작은 지명까지 (회색 이름, 사용자 01-01). 나라·도·바다 이름은 안 눌림
export const PRESSABLE_PLACE_LAYER = /^place_(city|town|village|suburb|other)/
// 커뮤니티가 열리는 것은 도시 단위까지만 (사용자 12-30 "시 까지만"). 한국의 읍·면은 지도 자료에서 외국 소도시(빠이·우붓)와 같은 town이라 현지 이름의 끝 글자로 뺌
const TOO_SMALL = ['읍', '면']
export const isClickablePlace = (localName: unknown) => !(typeof localName === 'string' && TOO_SMALL.includes(localName.slice(-1)))
const tooSmall: ExpressionSpecification = ['in', ['slice', ['coalesce', ['get', 'name'], ''], -1], ['literal', TOO_SMALL]]
// 길게 누른(근처 도시, NearbyCities) 손가락을 뗄 때 브라우저가 click을 보낼 수 있어, 그 사이 온 click은 지명 누르기로 치지 않음
export const STRAY_CLICK_MS = 700

// 앱 색(남색 바다·푸른 국경)으로: 원래 dark 스타일은 회색이고 바다가 땅보다 밝다
const COLORS: Record<string, [string, string]> = {
  background: ['background-color', '#15233b'],
  water: ['fill-color', '#06111f'],
  waterway: ['line-color', '#06111f'],
  landcover_wood: ['fill-color', '#182a44'],
  landuse_park: ['fill-color', '#182a44'],
  landuse_residential: ['fill-color', '#1b2d48'],
  'boundary_country_z0-4': ['line-color', 'rgba(56,189,248,0.55)'],
  'boundary_country_z5-': ['line-color', 'rgba(56,189,248,0.55)'],
  boundary_state: ['line-color', 'rgba(56,189,248,0.22)'],
  highway_minor: ['line-color', '#1f3150'],
  highway_major_subtle: ['line-color', '#2a3d5c'],
}

const SKY: StyleSpecification['sky'] = {
  'sky-color': '#020617',
  'horizon-color': '#1e3a8a',
  'fog-color': '#0f172a',
  'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0],
}

const SOURCES: StyleSpecification['sources'] = {
  nasa: { type: 'raster', tiles: [NASA_TILES], tileSize: 256, maxzoom: 8, attribution: 'Imagery © NASA EOSDIS GIBS' },
  dem: { type: 'raster-dem', tiles: [DEM_TILES], tileSize: 256, maxzoom: 12, encoding: 'terrarium', attribution: 'Terrain © Mapzen, AWS' },
}

// 멀리선 위성 사진, z4.5~7.5에서 흐려지며 고도 색(낮은 곳 초록 → 산 갈색 → 높은 곳 흰색)과 산 그림자로 넘어간다
const PHOTO: LayerSpecification = {
  id: 'photo', type: 'raster', source: 'nasa',
  paint: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 1, 7.5, 0] },
}
const RELIEF: LayerSpecification[] = [
  {
    id: 'relief', type: 'color-relief', source: 'dem', minzoom: 4,
    paint: {
      'color-relief-opacity': ['interpolate', ['linear'], ['zoom'], 4.5, 0, 7, 0.6],
      'color-relief-color': ['interpolate', ['linear'], ['elevation'],
        0, '#1f3d2c', 200, '#2b4a2c', 600, '#4a5531', 1200, '#5f4c33', 2500, '#7d6b58', 4000, '#e7e5e4'],
    },
  },
  {
    id: 'hills', type: 'hillshade', source: 'dem', minzoom: 4,
    paint: {
      'hillshade-shadow-color': '#020617',
      'hillshade-highlight-color': 'rgba(203,213,225,0.3)',
      'hillshade-accent-color': '#0f172a',
      'hillshade-exaggeration': 0.5,
    },
  },
]

/** 지도 지명 글자: 고른 언어 이름 → 로마자 → 현지 이름 (lang은 cityNames의 이름 열쇠: ko, en, zh-Hans …) */
export function placeName(lang: string): ExpressionSpecification {
  const base = lang.split('-')[0]
  const keys = lang === 'en' ? ['name:en', 'name_en'] : base === lang ? [`name:${lang}`] : [`name:${lang}`, `name:${base}`]
  return ['coalesce', ...keys.map((k): ExpressionSpecification => ['get', k]), ['get', 'name:latin'], ['get', 'name']]
}

/** 지명 층의 글자. 누르면 커뮤니티가 열리는 도시는 이름 앞에 앱 색 점을 붙여, 안 눌리는 나라·도·읍·면·마을 이름과 구분한다
 *  (점이 글자의 일부라 이름이 겹쳐 숨으면 점도 같이 숨음 — 점만 흩어져 난잡해지지 않게) */
export function labelField(layerId: string, lang: string): ExpressionSpecification {
  if (!CLICKABLE_PLACE_LAYER.test(layerId)) return placeName(lang)
  return ['case', tooSmall, placeName(lang), ['format', '● ', { 'text-color': '#22d3ee', 'font-scale': 0.8 }, placeName(lang), {}]]
}

/** 앱 핀이 있는 도시는 지도 쪽 이름을 숨긴다 (안 그러면 '런던 런던'처럼 두 번 나옴). names: 우리 도시의 모든 언어 이름 */
export function withoutOurCities(filter: FilterSpecification | undefined, names: string[]): FilterSpecification {
  const list: ExpressionSpecification = ['literal', names]
  const notOurs: FilterSpecification = ['!', ['any',
    ['in', ['coalesce', ['get', 'name_en'], ['get', 'name:en'], ''], list],
    ['in', ['coalesce', ['get', 'name'], ''], list],
  ]]
  return filter ? ['all', filter as ExpressionSpecification, notOurs as ExpressionSpecification] : notOurs
}

/** OpenFreeMap 스타일을 앱 색·언어·위성 사진·고도 색으로 바꾼다. 받은 객체는 그대로 두고 새 객체를 돌려준다 */
export function buildStyle(base: StyleSpecification, lang: string): StyleSpecification {
  const layers = base.layers
    .filter((l) => l.id !== 'natural_earth') // 원래 스타일의 흐린 지형 사진 대신 PHOTO
    .map((l): LayerSpecification => {
      const color = COLORS[l.id]
      let layer = color ? ({ ...l, paint: { ...l.paint, [color[0]]: color[1] } } as LayerSpecification) : l
      if (/^(landcover_wood|landuse_park|landuse_residential)$/.test(l.id)) {
        layer = { ...layer, paint: { ...layer.paint, 'fill-opacity': 0.35 } } as LayerSpecification // 고도 색이 비치게
      }
      if (layer.type === 'symbol' && LABEL_LAYER.test(layer.id) && layer.layout?.['text-field']) {
        layer = { ...layer, layout: { ...layer.layout, 'text-field': labelField(layer.id, lang) } }
        if (CLICKABLE_PLACE_LAYER.test(layer.id)) {
          const { 'icon-image': _icon, ...layout } = layer.layout ?? {} // 원래 스타일의 흐린 점 대신 이름 앞의 점
          layer = {
            ...layer,
            layout: { ...layout, 'text-anchor': 'left', 'text-offset': [-0.4, 0] }, // 점이 도시 자리에 오게
            paint: { ...layer.paint, 'text-color': ['case', tooSmall, '#656565', '#e2e8f0'], 'text-halo-color': 'rgba(2,6,23,0.85)', 'text-halo-width': 1.4 },
          }
        }
      }
      return layer
    })
  // 고도 색은 물 밑에(호수·바다는 물 색 그대로), 사진은 땅·물 칠 위·도로와 이름 아래에. 층 이름이 바뀌어도 그리기는 하게 못 찾으면 맨 아래·맨 위 근처
  const water = layers.findIndex((l) => l.id === 'water')
  layers.splice(water >= 0 ? water : Math.min(1, layers.length), 0, ...RELIEF)
  const firstLine = layers.findIndex((l) => l.type === 'line' || l.type === 'symbol')
  layers.splice(firstLine >= 0 ? firstLine : layers.length, 0, PHOTO)
  return { ...base, sources: { ...base.sources, ...SOURCES }, layers, projection: { type: 'globe' }, sky: SKY }
}

/** 바탕 지도를 못 받았을 때: 위성 사진만 (사진도 막히면 남색 바탕). 글자 층이 없어 글꼴(glyphs)이 필요 없다 */
export const FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: { nasa: SOURCES.nasa },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#06111f' } },
    { id: 'photo', type: 'raster', source: 'nasa' },
  ],
  projection: { type: 'globe' },
  sky: SKY,
}

/** 지구본이 화면 짧은 쪽의 75%를 채우는 확대 값 (MapLibre 지구본은 z1.5에서 지름 약 440px, 확대 1마다 2배) */
export function fitZoom(width: number, height: number): number {
  return 1.5 + Math.log2((Math.min(width, height) * 0.75) / 440)
}
