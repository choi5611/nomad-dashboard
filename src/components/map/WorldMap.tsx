import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Map as MapLibreMap, Marker, setWorkerUrl, type FilterSpecification, type MapGeoJSONFeature, type MapMouseEvent, type StyleSpecification } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { toast } from 'sonner'
import CityPin from './CityPin'
import NearbyCities from './NearbyCities'
import SuggestCityDialog from '@/components/dashboard/SuggestCityDialog'
import { angularDistance, hiddenByOverlap } from './visibility'
import { isSoftwareRenderer, isWeakDevice, lightStyle, mapPixelRatio, watchSlowFrames } from './lightMode'
import {
  BASE_STYLE_URL, CLICKABLE_PLACE_LAYER, FALLBACK_STYLE, LABEL_LAYER, OPEN_METEO_ATTRIBUTION, PLACE_LAYER, PRESSABLE_PLACE_LAYER, STRAY_CLICK_MS,
  buildStyle, fitZoom, isClickablePlace, labelField, withoutOurCities,
} from './mapStyle'
import { registeredNear, useStore, type City } from '@/store/useStore'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useVisitedSpots } from '@/hooks/useVisitedSpots'
import { findPlace } from '@/hooks/useGeocoding'
import { cityLabel, primaryNameLang, tileNames } from '@/utils/cityNames'
import { getT, useNameLocale } from '@/store/useLocale'
import type { LandmarkLayer } from './landmarks3d'

// 지도 작업자(worker) 파일: MapLibre는 자기 위치에서 이름을 조립해 찾으므로 Vite가 빌드에 넣지 않는다 → 주소를 직접 알려 줌
setWorkerUrl(workerUrl)

const CITY_ZOOM = 6.5 // 도시를 고르면: 그 지역의 도·주변 도시 이름이 보이는 정도
const NEAR_ZOOM = 1.6 // 이보다 가까우면 priority 2 도시까지 (휴대폰 시작 화면은 1 근처라 priority 1만)
const SPOT_ZOOM = 4 // 방문 기록이 있는 발견 도시(작은 핀) (UX-21)
const SPIN_DEG_PER_SEC = 3 // 자동 회전 (예전 지구본과 비슷한 빠르기)
const SPIN_MAX_ZOOM = 3 // 이보다 확대해 있으면 돌지 않음
// 지구본 가장자리(지평선) 근처 핀은 이름표가 우주로 삐져나와 보여서 숨김 (예전 지구본도 가장자리 조금 앞에서 숨김)
const LIMB_DEG = 72
const LIMB_MAX_ZOOM = 4 // 이보다 가까우면 화면 밖은 어차피 안 보여서 따지지 않음
const STYLE_TIMEOUT_MS = 8000 // 바탕 지도 서버가 응답하지 않으면 기다리지 않고 FALLBACK_STYLE로
// 데스크톱에서 오른쪽 패널이 열리면 그만큼 비켜서 도시를 가운데에 둔다 (CommunitySidebar md:w-96, ChatSidebar md:w-[400px])
const PANEL_PX = { community: 384, chat: 400 }

// MapLibre 6은 WebGL2만 씀. 없으면 지도를 만들다 비동기로 실패해 ErrorBoundary가 못 잡으므로 미리 확인해 그릴 때 던짐
// (App의 ErrorBoundary가 안내를 보임). 확인용 컨텍스트는 바로 놓음 (동시에 열 수 있는 수가 정해져 있음)
// 돌려주는 값은 그래픽카드 이름(약한 기기인지 보는 데 씀, 이름을 안 알려 주는 브라우저면 빈 글자), WebGL2가 없으면 null
function webgl2Renderer(): string | null {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return null
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '') : ''
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return name
}

async function loadStyle(lang: string): Promise<StyleSpecification> {
  try {
    const res = await fetch(BASE_STYLE_URL, { signal: AbortSignal.timeout(STYLE_TIMEOUT_MS) })
    if (!res.ok) throw new Error(`map style ${res.status}`)
    return buildStyle(await res.json(), lang)
  } catch (error) {
    console.error('Map style failed, using fallback:', error)
    return FALLBACK_STYLE
  }
}

const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined)

const subscribeVisibility = (onChange: () => void) => {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

// 지도가 안 보이는 동안 자동 회전을 멈춤: 탭이 숨겨짐, 휴대폰에서 피드·채팅·설정이 전체 화면을 덮음,
// 로그인·설정·창(Dialog)이 화면 전체를 흐린 배경으로 덮음. 덮고 1초 뒤에 멈춰 패널이 밀려 들어오는 동안·도시로 날아가는 동안은 그대로
function useMapPaused(isMobile: boolean) {
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden)
  const covered = useStore((s) =>
    s.isLoginModalOpen || s.isSettingsOpen || s.coveringDialogs > 0 || (isMobile && (s.isSidebarOpen || s.isChatOpen))
  )
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    if (!covered) return
    const id = setTimeout(() => setSettled(true), 1000)
    return () => {
      clearTimeout(id)
      setSettled(false)
    }
  }, [covered])
  return hidden || (covered && settled)
}

export default function WorldMap() {
  const [renderer] = useState(webgl2Renderer)
  if (renderer === null) throw new Error('WebGL2 unavailable')

  // 약한 기기(처음부터, 또는 쓰다가 느려짐): 랜드마크를 덜 그리고 지도를 눕히지 않음 (눕히면 멀리까지 그려 더 느림)
  const [weak] = useState(() => isWeakDevice(renderer))
  const light = useRef(weak)
  const landmarks = useRef<LandmarkLayer | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  // 스타일(층 목록)을 다 읽었는지. isStyleLoaded()는 타일을 받는 동안에도 false라 그것만 보면 지명 바꾸기를 놓침
  // 읽은 횟수(0이면 아직): 휴대폰이 그래픽 메모리를 거둬 가면 MapLibre가 스타일을 다시 읽는데, 직접 만든 층(랜드마크)은 안 돌려줘서 그때 다시 넣음
  const [styleReady, setStyleReady] = useState(0)
  // 만들 때 받은 스타일의 지명 층 (언어 바꾸기·우리 도시 이름 숨기기에 씀)
  const styleLayers = useRef<{ labels: string[]; places: Map<string, FilterSpecification | undefined> }>({ labels: [], places: new Map() })
  const isMobile = useMediaQuery('(max-width: 767px)')
  // '동작 줄이기'(A11Y-04): 자동 회전을 끄고 도시로 날아가는 이동은 바로 옮김
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
  const paused = useMapPaused(isMobile)
  const nameLocale = useNameLocale() // 화면 언어를 바꾸면 이름표·지도 지명을 다시 그림

  const cities = useStore((s) => s.cities)
  const selectedCity = useStore((s) => s.selectedCity)
  const setSelectedCity = useStore((s) => s.setSelectedCity)
  const isSidebarOpen = useStore((s) => s.isSidebarOpen)
  const isChatOpen = useStore((s) => s.isChatOpen)
  const visitedSpots = useVisitedSpots()

  // 0: 멀리(priority 1만) / 1: priority 2까지 / 2: 방문한 발견 도시까지. 고른 도시는 늘 보임. 경계를 지날 때만 다시 렌더링
  const [band, setBand] = useState(0)
  const selectedName = selectedCity?.name
  const visibleCities = useMemo(
    () => cities.filter((c) => {
      const p = c.priority || 3
      return p === 1 || (p === 2 && band >= 1) || (band >= 2 && visitedSpots.has(c.name)) || c.name === selectedName
    }),
    [cities, band, visitedSpots, selectedName]
  )

  // 1. 지도 만들기 (한 번). 바탕 지도를 못 받아도 FALLBACK_STYLE로 그려 핀은 보이고 눌림
  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let cancelled = false
    let created: MapLibreMap | null = null
    let unwatch = () => {}
    loadStyle(primaryNameLang()).then((full) => {
      if (cancelled) return
      const style = weak ? lightStyle(full) : full
      styleLayers.current = {
        labels: style.layers.filter((l) => l.type === 'symbol' && LABEL_LAYER.test(l.id) && l.layout?.['text-field']).map((l) => l.id),
        places: new Map(style.layers.filter((l) => PLACE_LAYER.test(l.id)).map((l) => [l.id, 'filter' in l ? l.filter : undefined])),
      }
      const width = container.clientWidth || window.innerWidth
      const height = container.clientHeight || window.innerHeight
      created = new MapLibreMap({
        container,
        style,
        center: [127, 25],
        zoom: fitZoom(width, height),
        pixelRatio: mapPixelRatio(weak),
        // 접힌 (i) 단추로: 펼친 긴 줄은 지도를 가림 (처음엔 펼쳐져 있다가 지도를 끌거나 5초가 지나면 접힘)
        attributionControl: { compact: true, customAttribution: OPEN_METEO_ATTRIBUTION },
      })
      created.on('style.load', () => setStyleReady((n) => n + 1))
      if (!weak) unwatch = watchSlowFrames(created, () => {
        light.current = true
        landmarks.current?.setLight(true)
      })
      setMap(created)
    })
    return () => {
      cancelled = true
      unwatch()
      created?.remove()
    }
  }, [weak])

  // 출처는 5초 보여 준 뒤 접음 (OpenStreetMap 안내가 허용하는 방식). MapLibre는 끌었을 때만 접어서, 도시를 골라 날아가면 펼친 채였음
  useEffect(() => {
    if (!map || !styleReady) return
    const timer = setTimeout(() => {
      map.getContainer().querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    }, 5000)
    return () => clearTimeout(timer)
  }, [map, styleReady])

  // 2. 확대 단계 (보일 도시 목록)
  useEffect(() => {
    if (!map) return
    const update = () => {
      const z = map.getZoom()
      setBand(z >= SPOT_ZOOM ? 2 : z >= NEAR_ZOOM ? 1 : 0)
    }
    update()
    map.on('zoom', update)
    return () => { map.off('zoom', update) }
  }, [map])

  // 핀이 서는 도시의 이름들. 핀이 안 보이는 작은 도시(priority 3, 방문 기록 없음)는 빼야 지도 이름이라도 남아 누를 수 있음
  // 글자열로 둬서 내용이 같으면 지명 층을 다시 거르지 않음
  const pinnedNames = useMemo(
    () => JSON.stringify(cities.filter((c) => (c.priority || 3) < 3 || visitedSpots.has(c.name) || c.name === selectedName).flatMap((c) => [c.name, ...Object.values(c.names ?? {})])),
    [cities, visitedSpots, selectedName]
  )
  // 3. 지도 지명 언어 + 앱 핀이 있는 도시의 지도 쪽 이름 숨기기 (스타일을 읽은 뒤에)
  useEffect(() => {
    if (!map || !styleReady) return
    const ourNames: string[] = JSON.parse(pinnedNames)
    const lang = primaryNameLang()
    for (const id of styleLayers.current.labels) if (map.getLayer(id)) map.setLayoutProperty(id, 'text-field', labelField(id, lang))
    for (const [id, filter] of styleLayers.current.places) if (map.getLayer(id)) map.setFilter(id, withoutOurCities(filter, ourNames))
  }, [map, styleReady, pinnedNames, nameLocale])

  // 4. 도시 핀: 보일 도시마다 Marker 하나, 그 안에 React로 CityPin을 그림 (createPortal)
  const markers = useRef(new Map<string, Marker>())
  const [pinElements, setPinElements] = useState<Map<string, HTMLElement>>(() => new Map())
  useEffect(() => {
    if (!map) return
    const keep = new Set(visibleCities.map((c) => c.name))
    for (const [name, marker] of markers.current) {
      if (!keep.has(name)) {
        marker.remove()
        markers.current.delete(name)
      }
    }
    const next = new Map<string, HTMLElement>()
    for (const city of visibleCities) {
      let marker = markers.current.get(city.name)
      if (!marker) {
        const element = document.createElement('div')
        // 지구 뒤편(가려진) 핀은 투명해질 뿐 남아 있으므로 누르지 못하게
        element.className = '[&.maplibregl-marker-covered]:pointer-events-none'
        // 좌표를 먼저 줘야 함 (addTo가 바로 자리를 계산하다 좌표가 없으면 던짐)
        marker = new Marker({ element, anchor: 'bottom', opacityWhenCovered: '0' }).setLngLat([city.lng, city.lat]).addTo(map)
        markers.current.set(city.name, marker)
      } else marker.setLngLat([city.lng, city.lat])
      next.set(city.name, marker.getElement())
    }
    setPinElements(next)
  }, [map, visibleCities])
  useEffect(() => {
    const all = markers.current
    return () => {
      all.forEach((m) => m.remove())
      all.clear()
    }
  }, [])

  // 5. 이름표끼리 겹치면 앞 순서(priority 높은 것)만 남기고 뒤는 흐리게 숨김 (핀 아이콘은 남음)
  const pills = useMemo(() => new Map<string, HTMLElement>(), [])
  // 도시마다 같은 ref 함수를 줌 (매 렌더마다 새 함수면 React가 다시 붙이며 이름표가 깜빡임)
  const pillRefs = useMemo(() => new Map(cities.map((c) => [c.name, (el: HTMLElement | null) => {
    if (!el) {
      pills.delete(c.name)
      return
    }
    el.style.opacity = '0' // 다음 겹침 계산에서 보일지 정해짐 (새로 나타나는 이름표는 서서히 보임)
    pills.set(c.name, el)
  }])), [cities, pills])
  const labelOrder = useMemo(
    () => [...visibleCities].sort((a, b) => (a.priority || 3) - (b.priority || 3)).map((c) => c.name),
    [visibleCities]
  )
  useEffect(() => {
    if (!map) return
    let last = 0
    const check = () => {
      last = performance.now()
      const center = map.getCenter()
      const far = map.getZoom() < LIMB_MAX_ZOOM
      // 지구 뒤편(MapLibre가 투명하게 함)·가장자리 근처 핀은 숨기고 겹침 판정에서도 뺌
      const els = labelOrder.flatMap((name) => {
        const marker = markers.current.get(name)
        const el = pills.get(name)
        if (!marker || !el) return []
        const pin = marker.getElement()
        const nearLimb = far && angularDistance(center, marker.getLngLat()) > LIMB_DEG
        pin.style.visibility = nearLimb ? 'hidden' : ''
        return nearLimb || pin.classList.contains('maplibregl-marker-covered') ? [] : [el]
      })
      const hidden = hiddenByOverlap(els.map((el) => el.getBoundingClientRect()))
      els.forEach((el, i) => { el.style.opacity = hidden.has(i) ? '0' : '1' })
    }
    // 움직이는 동안은 0.2초마다, 멈추면 마지막 자리로 한 번 더
    const onRender = () => { if (performance.now() - last > 200) check() }
    map.on('render', onRender)
    map.on('moveend', check)
    const first = requestAnimationFrame(check) // 새 핀이 붙은 직후 (지도가 멈춰 있으면 render가 안 옴)
    return () => {
      cancelAnimationFrame(first)
      map.off('render', onRender)
      map.off('moveend', check)
    }
  }, [map, labelOrder, pills, pinElements])

  // 3D 랜드마크 (three.js는 지도가 준비된 뒤 따로 받음). 보이는 동안 그 도시의 핀·이름표는 받침 아래로
  const [landmarksReady, setLandmarksReady] = useState(false)
  useEffect(() => {
    // 그래픽카드가 없으면 3D 층이 있는 것만으로 끌기가 10~20% 느려져 아예 받지 않음 (12-31 측정)
    if (!map || !styleReady || isSoftwareRenderer(renderer)) return
    let layer: LandmarkLayer | null = null
    let place = () => {}
    let cancelled = false
    import('./landmarks3d').then(({ createLandmarkLayer, landmarkPx }) => {
      if (cancelled) return
      place = () => {
        const size = landmarkPx(map.getZoom(), map.getCanvas().clientHeight)
        const down = 22 + size * 0.24
        // 고른 도시의 큰 랜드마크에 겹치는 이웃 도시 핀(수원의 서울)은 받침 옆으로 비켜 세움: 둘 다 보이고 눌리게
        const picked = useStore.getState().selectedCity
        const base = picked && landmarks.current?.isShown(picked.name) ? map.project([picked.lng, picked.lat]) : null
        const side = size * 0.46 + 28 // 받침 반지름 + 이름표 절반
        for (const [name, marker] of markers.current) {
          const shown = landmarks.current?.isShown(name)
          let x = 0
          if (base && !shown) {
            const p = map.project(marker.getLngLat())
            const dx = p.x - base.x
            if (Math.abs(dx) < side && p.y > base.y - size && p.y < base.y + down + 40) x = Math.round((dx < 0 ? -side : side) - dx)
          }
          const y = shown ? down : 0
          const now = marker.getOffset()
          if (now.x !== x || now.y !== y) marker.setOffset([x, y])
        }
      }
      layer = createLandmarkLayer(reducedMotion, place)
      layer.setLight(light.current)
      landmarks.current = layer
      map.addLayer(layer)
      map.on('zoom', place)
      map.on('moveend', place)
      setLandmarksReady(true)
    }).catch((error) => console.error('Landmarks failed:', error))
    return () => {
      cancelled = true
      landmarks.current = null
      setLandmarksReady(false)
      map.off('zoom', place)
      map.off('moveend', place)
      if (layer && map.style && map.getLayer(layer.id)) map.removeLayer(layer.id)
    }
  }, [map, styleReady, reducedMotion, renderer])
  useEffect(() => { landmarks.current?.setCities(visibleCities) }, [landmarksReady, visibleCities])
  useEffect(() => { landmarks.current?.setSelected(selectedCity?.name ?? null) }, [landmarksReady, selectedCity])

  // 6. 바탕 지도의 도시 이름(점이 붙은 것)을 누르면 그 장소를 도시 검색으로 찾아 커뮤니티를 연다 (등록 안 된 도시도)
  //    회색 작은 이름(읍·면·마을·동네)은 근처에 등록된 도시가 없으면 핀 건의 창
  const [suggesting, setSuggesting] = useState<City | null>(null)
  useEffect(() => {
    if (!map) return
    // 그래픽 메모리를 잃고 되찾는 사이에는 map.style이 없어 getLayer가 던짐
    const layers = () => (map.style ? styleLayers.current.labels.filter((id) => PRESSABLE_PLACE_LAYER.test(id) && map.getLayer(id)) : [])
    const isCity = (f: MapGeoJSONFeature) => CLICKABLE_PLACE_LAYER.test(f.layer.id) && isClickablePlace(f.properties.name)
    // 손가락으로도 누르기 쉽게 누른 곳 주변 8px까지. 도시와 작은 이름이 같이 걸리면 도시
    const placeAt = ({ point: p }: MapMouseEvent) => {
      const ids = layers()
      if (!ids.length) return undefined
      const features = map.queryRenderedFeatures([[p.x - 8, p.y - 8], [p.x + 8, p.y + 8]], { layers: ids })
      return features.find(isCity) ?? features[0]
    }
    let latest = 0
    let pressedAt = 0 // 길게 누르기(근처 도시)를 뗄 때 오는 click은 지명 누르기로 치지 않음
    const onPress = () => { pressedAt = Date.now() }
    const onClick = async (e: MapMouseEvent) => {
      if (Date.now() - pressedAt < STRAY_CLICK_MS) return
      const landmark = landmarks.current?.at(e.point)
      if (landmark) {
        landmarks.current?.spin(landmark)
        const city = useStore.getState().cities.find((c) => c.name === landmark)
        if (city) setSelectedCity(city)
        return
      }
      const feature = placeAt(e)
      if (!feature || feature.geometry.type !== 'Point') return
      const props = feature.properties
      const name = text(props['name:en']) ?? text(props.name_en) ?? text(props['name:latin']) ?? text(props.name)
      if (!name) return
      const [lng, lat] = feature.geometry.coordinates
      const id = ++latest
      try {
        const city = await findPlace(name, lat, lng)
        if (id !== latest) return // 빨리 두 번 누르면 마지막 것만
        if (city) {
          const found = { ...city, names: tileNames(props) }
          const { cities, selectFoundCity } = useStore.getState()
          if (isCity(feature) || registeredNear(cities, found)) selectFoundCity(found)
          else setSuggesting(found)
        } else toast(getT().dashboard.placeNotFound(text(props[`name:${primaryNameLang()}`]) ?? name))
      } catch (error) {
        console.error('Place lookup failed:', error)
        if (id === latest) toast.error(getT().dashboard.searchFailed)
      }
    }
    const onMove = (e: MapMouseEvent) => { map.getCanvas().style.cursor = landmarks.current?.at(e.point) || placeAt(e) ? 'pointer' : '' }
    map.on('contextmenu', onPress)
    map.on('click', onClick)
    map.on('mousemove', onMove)
    return () => {
      map.off('contextmenu', onPress)
      map.off('click', onClick)
      map.off('mousemove', onMove)
    }
  }, [map, setSelectedCity])

  // 7. 도시를 고르면 그 도시로 이동. 사용자가 고른 것은 지역이 보이게 확대, 처음 위치 잡기는 지구본만 돌림 (zoomToSelected).
  // 같은 도시에서 패널만 열리고 닫히면 가운데만 다시 맞춤
  const lastCityName = useRef<string | null>(null)
  const zoomedIn = useRef(false) // 처음 위치로 골라진 도시를 사용자가 직접 누르면 그때 날아가게
  const zoomToSelected = useStore((s) => s.zoomToSelected)
  // 날아가는 중의 목표 확대 값. 날아가는 곡선은 멀어졌다 다가가므로, 도중에 패널이 열리고 닫혀 이동을 새로 하면 지금(중간) 확대 값이 아니라 이 값으로
  const flightZoom = useRef<number | null>(null)
  useEffect(() => {
    if (!map) return
    const landed = () => { flightZoom.current = null } // 도착, 또는 사용자가 끌어서 멈춤
    map.on('moveend', landed)
    return () => { map.off('moveend', landed) }
  }, [map])
  useEffect(() => {
    if (!map || !selectedCity) return
    const panel = isMobile ? 0 : isChatOpen ? PANEL_PX.chat : isSidebarOpen ? PANEL_PX.community : 0
    const padding = { top: 0, bottom: 0, left: 0, right: panel }
    const center: [number, number] = [selectedCity.lng, selectedCity.lat]
    const zoomNow = flightZoom.current ?? map.getZoom()
    const fly = (zoom: number) => {
      // 랜드마크가 있는 도시는 비스듬히 봐야 입체로 보임
      const tilt = !light.current && zoom >= 4 && landmarks.current?.has(selectedCity.name) ? { pitch: 58, bearing: -20 } : { pitch: 0, bearing: 0 }
      if (reducedMotion) return map.jumpTo({ center, padding, zoom, ...tilt })
      map.flyTo({ center, padding, zoom, ...tilt, duration: 2000, essential: true })
      flightZoom.current = zoom
    }
    if (lastCityName.current !== selectedCity.name || (zoomToSelected && !zoomedIn.current)) {
      lastCityName.current = selectedCity.name
      zoomedIn.current = zoomToSelected
      // 이미 더 가까이 보고 있으면(지도에서 옆 동네를 누름) 멀어지지 않게
      fly(zoomToSelected ? Math.max(CITY_ZOOM, zoomNow) : zoomNow)
      useStore.getState().pauseRotation()
    } else if (flightZoom.current !== null) {
      fly(flightZoom.current)
    } else {
      map.easeTo({ center, padding, duration: reducedMotion ? 0 : 300 })
    }
  }, [map, selectedCity, zoomToSelected, isSidebarOpen, isChatOpen, isMobile, reducedMotion])

  // 8. 멀리서 보고 있으면 천천히 돌기. 사용자가 손대면 멈추고(pauseRotation이 몇 초 뒤 다시 켬), 덮여 있거나 '동작 줄이기'면 안 돎
  useEffect(() => {
    if (!map) return
    const pause = () => useStore.getState().pauseRotation()
    const onMoveStart = (e: { originalEvent?: unknown }) => { if (e.originalEvent) pause() } // 코드로 움직인 건 빼고
    map.on('movestart', onMoveStart)
    map.on('mousedown', pause)
    map.on('touchstart', pause)
    return () => {
      map.off('movestart', onMoveStart)
      map.off('mousedown', pause)
      map.off('touchstart', pause)
    }
  }, [map])
  useEffect(() => {
    if (!map || reducedMotion || paused) return
    let frame = 0
    let prev = performance.now()
    const tick = (now: number) => {
      const dt = Math.min(now - prev, 100) / 1000
      prev = now
      if (useStore.getState().isAutoRotating && map.getZoom() < SPIN_MAX_ZOOM && !map.isMoving()) {
        const c = map.getCenter()
        map.setCenter([c.lng + SPIN_DEG_PER_SEC * dt, c.lat])
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [map, reducedMotion, paused])

  const byName = useMemo(() => new Map(cities.map((c): [string, City] => [c.name, c])), [cities])

  return (
    // 지도 요소는 MapLibre CSS가 position: relative로 바꾸므로 자리는 바깥 div가 잡음
    <div className="absolute inset-0 z-0 bg-[#020617]">
    <div
      ref={containerRef}
      // 출처 표시(오른쪽 아래)가 휴대폰 아래 메뉴(72px)·데스크톱 오른쪽 패널에 가리지 않게, 앱 색에 맞춰 어둡게
      className={`h-full w-full [&_.maplibregl-ctrl-bottom-right]:mb-[calc(72px+env(safe-area-inset-bottom))] md:[&_.maplibregl-ctrl-bottom-right]:mb-0 [&_.maplibregl-ctrl-attrib]:!bg-slate-900/70 [&_.maplibregl-ctrl-attrib]:text-white/60 [&_.maplibregl-ctrl-attrib_a]:!text-white/70 ${
        isChatOpen ? 'md:[&_.maplibregl-ctrl-bottom-right]:mr-[400px]' : isSidebarOpen ? 'md:[&_.maplibregl-ctrl-bottom-right]:mr-96' : ''
      }`}
    >
      {[...pinElements].map(([name, element]) => {
        const city = byName.get(name)
        if (!city) return null
        return createPortal(
          <CityPin
            label={cityLabel(city)}
            small={(city.priority || 3) === 3}
            onSelect={() => setSelectedCity(city)}
            pillRef={pillRefs.get(city.name)}
          />,
          element,
          name
        )
      })}
    </div>
    {map && <NearbyCities map={map} />}
    {suggesting && <SuggestCityDialog city={suggesting} onClose={() => setSuggesting(null)} />}
    </div>
  )
}
