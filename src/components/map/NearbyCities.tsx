import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import { X } from 'lucide-react'
import CountryFlag from '@/components/common/CountryFlag'
import { useGeocoding } from '@/hooks/useGeocoding'
import { useStore } from '@/store/useStore'
import { useT } from '@/store/useLocale'
import { loadPlaces, nearestPlaces, type Place } from '@/utils/places'

const MAX_KM = 300
const LIMIT = 5
const GAP = 12 // 누른 곳과 목록 사이
const EDGE = 8 // 화면 가장자리와 목록 사이
const MOBILE_NAV = 88 // 휴대폰 아래 메뉴(72px) + 여유 — 목록이 그 밑으로 들어가지 않게

type List = { place: Place; km: number }[] | 'loading' | 'error'
interface Spot {
  x: number // 화면 좌표 (지도는 화면 전체를 덮음)
  y: number
  list: List
}

/** 지구본을 길게 누르거나(휴대폰 — MapLibre가 contextmenu로 알려 줌) 오른쪽 클릭(컴퓨터)한 곳의 근처 도시 (도시 사전 public/places.json).
 *  고르면 도시 검색에서 사전 후보를 고른 것과 같게 받아서(placeById) 약 15km 안 등록 도시는 그 도시로(selectFoundCity) */
export default function NearbyCities({ map }: { map: MapLibreMap }) {
  const t = useT()
  const { placeById } = useGeocoding()
  const [spot, setSpot] = useState<Spot | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const latest = useRef(0) // 닫거나 다시 누르면 늦게 온 사전 결과는 버림

  const close = useCallback(() => {
    latest.current++
    setSpot(null)
  }, [])

  useEffect(() => {
    const onPress = (e: MapMouseEvent) => {
      const { clientX: x, clientY: y } = e.originalEvent
      // 도시 핀 위면 열지 않음 — 손을 떼면 핀이 눌려 그 도시가 열리므로 (목록이 그 위에 겹쳐 남음)
      if (document.elementFromPoint?.(x, y)?.closest('.maplibregl-marker')) return
      const id = ++latest.current
      const { lat, lng } = e.lngLat
      setSpot({ x, y, list: 'loading' })
      const show = (list: List) => { if (id === latest.current) setSpot((s) => s && { ...s, list }) }
      loadPlaces().then(
        (places) => show(nearestPlaces(places, lat, lng, LIMIT, MAX_KM)),
        (error) => {
          console.error('City dictionary failed:', error)
          show('error')
        },
      )
    }
    const onMoveStart = (e: { originalEvent?: unknown }) => { if (e.originalEvent) close() } // 사용자가 끌거나 확대하면 (코드로 움직인 건 빼고)
    map.on('contextmenu', onPress)
    map.on('movestart', onMoveStart) // 휠 확대처럼 누르지 않고 움직일 때
    return () => {
      map.off('contextmenu', onPress)
      map.off('movestart', onMoveStart)
    }
  }, [map, close])

  const open = spot !== null
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    // 목록 밖을 누르면 닫음 (지도·아래 메뉴·검색창 등). 길게 누른 손가락을 뗄 때는 pointerdown이 없어 바로 닫히지 않음
    const onDown = (e: PointerEvent) => { if (!card.current?.contains(e.target as Node)) close() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onDown, true)
    // 여는 동안 지구본이 돌아 누른 곳이 목록에서 멀어지지 않게 (pauseRotation은 5초 뒤 다시 켜므로 켜질 때마다 다시 멈춤)
    useStore.getState().pauseRotation()
    const unsubscribe = useStore.subscribe((s) => { if (s.isAutoRotating) s.pauseRotation() })
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onDown, true)
      unsubscribe()
    }
  }, [open, close])

  if (!spot) return null

  const pick = async (place: Place) => {
    close()
    const city = await placeById(place.id) // 실패하면 훅이 알리고 null
    if (city) useStore.getState().selectFoundCity(city)
  }

  // 누른 곳 위·아래 중 넓은 쪽으로 펼치고, 넘치면 목록 안에서 스크롤
  const below = spot.y < window.innerHeight / 2
  const bottomLimit = window.innerHeight - (window.innerWidth < 768 ? MOBILE_NAV : EDGE)
  const style: CSSProperties = {
    left: Math.min(Math.max(spot.x - 120, EDGE), Math.max(window.innerWidth - 240 - EDGE, EDGE)),
    ...(below
      ? { top: spot.y + GAP, maxHeight: bottomLimit - spot.y - GAP }
      : { bottom: window.innerHeight - spot.y + GAP, maxHeight: spot.y - GAP - EDGE }),
  }
  const { list } = spot

  return createPortal(
    <>
      <span aria-hidden className="pointer-events-none fixed z-[90] h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-400 ring-4 ring-cyan-400/30" style={{ left: spot.x, top: spot.y }} />
      <div
        ref={card}
        role="dialog"
        aria-label={t.dashboard.nearbyTitle}
        className="fixed z-[90] flex w-[240px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-2xl bg-slate-950/95 text-white shadow-[0_0_20px_rgba(0,0,0,0.5)] ring-1 ring-cyan-500/30"
        style={style}
      >
        <div className="flex items-center justify-between px-4 pb-1 pt-3">
          <span className="text-xs font-semibold text-white/60">{t.dashboard.nearbyTitle}</span>
          <button type="button" aria-label={t.common.close} onClick={close} className="-m-1 rounded p-1 text-white/50 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500/50">
            <X className="h-4 w-4" />
          </button>
        </div>
        {list === 'loading' || list === 'error' || list.length === 0 ? (
          <p className="px-4 pb-3 pt-1 text-sm text-white/50">
            {list === 'loading' ? t.common.loading : list === 'error' ? t.dashboard.nearbyFailed : t.dashboard.nearbyEmpty(MAX_KM)}
          </p>
        ) : (
          <ul className="overflow-y-auto pb-2">
            {list.map(({ place, km }) => (
              <li key={place.id}>
                <button
                  type="button"
                  onClick={() => pick(place)}
                  className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm hover:bg-white/10 focus-visible:bg-white/10 focus-visible:outline-none"
                >
                  <CountryFlag code={place.countryCode} />
                  <span className="min-w-0 flex-1 truncate">
                    {place.name}
                    {place.admin1 && <span className="text-white/50">, {place.admin1}</span>}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-white/50">{t.dashboard.nearbyKm(Math.max(1, Math.round(km)))}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>,
    document.body,
  )
}
