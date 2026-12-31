// 도시 랜드마크를 three.js로 MapLibre 지도 안에 그린다 (지도의 WebGL 화면·카메라를 같이 씀)
import { Camera, DirectionalLight, DoubleSide, HemisphereLight, Matrix4, Mesh, MeshLambertMaterial, Scene, Vector3, Vector4, WebGLRenderer, type BufferGeometry } from 'three'
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as MapLibreMap } from 'maplibre-gl'
import { LANDMARKS, landmarkKey } from './landmarkModels'
import { angularDistance, hiddenByOverlap } from './visibility'

const EARTH_M = 6371008.8
const REAL_M = 330 // 아주 가까이 가면 이 높이로 (멀리선 화면 크기 기준이라 훨씬 큼)
const FAR_ZOOM = 2.5 // 이보다 멀면 지구본 위에 작게
const FULL_ZOOM = 6
const VIEW_DEG = 54 // 지도를 바로 위에서 볼 때도 이만큼 비스듬히 보이게 모델을 화면 위쪽으로 눕힘
const HIDE_DEG = 62 // 멀리서 볼 때 지구본 가장자리는 안 그림 (지평선 너머는 beyondHorizon)
const MAX_SHOWN = 8 // 한 화면에 그리는 수
const MAX_SHOWN_LIGHT = 3 // 약한 기기에서
const PICK_MS = 200 // 무엇을 보일지 다시 고르는 간격 (이름표 겹침 판정과 같음)
const RISE_MS = 700
const SPIN_MS = 1400

/** 화면에서의 높이(px). 멀리선 작게, 도시로 가면 크게 */
export function landmarkPx(zoom: number, viewHeight: number) {
  const near = Math.min(Math.max((zoom - FAR_ZOOM) / (FULL_ZOOM - FAR_ZOOM), 0), 1)
  return Math.min(viewHeight * 0.34, 260) * (0.24 + 0.76 * near)
}

type Box = { left: number; top: number; right: number; bottom: number }
/** 앞 순서부터, 화면 안에 있고 앞의 것과 겹치지 않는 것만 max개까지 */
export function pickLandmarks(boxes: Box[], width: number, height: number, max = MAX_SHOWN): number[] {
  const onScreen = boxes.map((b, i) => ({ b, i })).filter(({ b }) => b.right > 0 && b.left < width && b.bottom > 0 && b.top < height)
  const hidden = hiddenByOverlap(onScreen.map(({ b }) => b))
  return onScreen.filter((_, n) => !hidden.has(n)).slice(0, max).map(({ i }) => i)
}

const easeOutBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2

/** 바닥이 (lng, lat)에 서는 자리: x 동쪽, y 위, z 남쪽, 길이 1 = 1m. 지도가 지구본일 때와 평면일 때 좌표가 다르다 */
function placeMatrix(lng: number, lat: number, globe: boolean) {
  if (!globe) {
    const p = MercatorCoordinate.fromLngLat([lng, lat])
    const s = p.meterInMercatorCoordinateUnits()
    return new Matrix4().set(s, 0, 0, p.x, 0, 0, s, p.y, 0, s, 0, 0, 0, 0, 0, 1)
  }
  const a = (lng * Math.PI) / 180
  const b = (lat * Math.PI) / 180
  const up = new Vector3(Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b))
  const east = new Vector3(Math.cos(a), 0, -Math.sin(a))
  const south = east.clone().cross(up)
  const s = 1 / EARTH_M
  return new Matrix4().makeBasis(east, up, south).scale(new Vector3(s, s, s)).setPosition(up)
}

/** 바닥이 지평선 너머(지구 뒤편)인지. 확대하거나 눕히면 보이는 땅이 훨씬 좁아져 각도(HIDE_DEG)로는 모름. plane은 지도가 주는 지평선 평면, 평면 지도에서는 모두 0 */
export function beyondHorizon(ground: { x: number; y: number; z: number }, plane: ArrayLike<number>) {
  return ground.x * plane[0] + ground.y * plane[1] + ground.z * plane[2] + plane[3] < 0
}

// 화면에서 누를 자리를 정하는 점: 받침 네 귀퉁이와 꼭대기
const CORNERS = [[-0.4, 0, -0.4], [0.4, 0, -0.4], [-0.4, 0, 0.4], [0.4, 0, 0.4], [0, 1, 0]]

export interface LandmarkLayer extends CustomLayerInterface {
  setCities(cities: { name: string; lng: number; lat: number }[]): void
  /** 고른 도시는 늘 맨 앞 */
  setSelected(cityName: string | null): void
  /** 약한 기기: 한 화면에 덜 그림 */
  setLight(light: boolean): void
  has(cityName: string): boolean
  isShown(cityName: string): boolean
  /** 화면의 이 자리에 있는 랜드마크의 도시 이름 */
  at(point: { x: number; y: number }): string | null
  spin(cityName: string): void
}

interface Item {
  model: (typeof LANDMARKS)[number]
  city: string
  lng: number
  lat: number
  ground: Vector3 // 지구본(반지름 1) 위의 자리
  globe: Matrix4
  flat: Matrix4
  geometry: BufferGeometry | null
  shown: boolean
  grown: number // 0(없음) ~ 1(다 자람)
  spunAt: number
  rect: Box
}

/** onChange: 보이는 랜드마크가 바뀜 (핀을 받침 아래로 옮기는 데 씀) */
export function createLandmarkLayer(reducedMotion: boolean, onChange: () => void): LandmarkLayer {
  let map: MapLibreMap | null = null
  let renderer: WebGLRenderer
  let items: Item[] = []
  let selected: string | null = null
  let max = MAX_SHOWN
  let pickedAt = -Infinity
  let last = 0
  const material = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, flatShading: true })
  const mesh = new Mesh<BufferGeometry, MeshLambertMaterial>(undefined, material)
  mesh.frustumCulled = false
  const sun = new DirectionalLight('#fff3d6', 2.6)
  sun.position.set(-1, 1.6, 1.2)
  const scene = new Scene().add(mesh, sun, new HemisphereLight('#bae6fd', '#1e293b', 1.9))
  const camera = new Camera()
  // 매 프레임 새로 만들지 않고 다시 씀
  const view = new Matrix4()
  const lean = new Matrix4()
  const axis = new Vector3()
  const scale = new Vector3()
  const point = new Vector4()
  const upright = new Matrix4()

  const repick = () => {
    pickedAt = -Infinity
    map?.triggerRepaint()
  }

  return {
    id: 'landmarks-3d',
    type: 'custom',
    renderingMode: '3d',
    onAdd(m, gl) {
      map = m
      renderer = new WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true })
      renderer.autoClear = false
    },
    onRemove() {
      items.forEach((i) => i.geometry?.dispose())
      material.dispose()
      renderer.dispose()
      map = null
    },
    setCities(cities) {
      const byKey = new Map(cities.map((c) => [landmarkKey(c.name), c]))
      const old = new Map(items.map((i) => [i.model.key, i]))
      items = LANDMARKS.flatMap((model): Item[] => {
        const c = byKey.get(model.key)
        if (!c) return []
        const kept = old.get(model.key)
        if (kept && kept.city === c.name && kept.lng === c.lng && kept.lat === c.lat) return [kept]
        kept?.geometry?.dispose()
        const globe = placeMatrix(c.lng, c.lat, true)
        return [{
          model, city: c.name, lng: c.lng, lat: c.lat, ground: new Vector3().setFromMatrixPosition(globe), globe, flat: placeMatrix(c.lng, c.lat, false),
          geometry: null, shown: false, grown: 0, spunAt: -Infinity, rect: { left: 0, top: 0, right: 0, bottom: 0 },
        }]
      })
      repick()
    },
    setSelected(name) {
      selected = name
      repick()
    },
    setLight(light) {
      max = light ? MAX_SHOWN_LIGHT : MAX_SHOWN
      repick()
    },
    render(_gl, input: CustomRenderMethodInput) {
      if (!map) return
      const zoom = map.getZoom()
      const now = performance.now()
      const step = reducedMotion ? 1 : Math.min(now - last, 100) / RISE_MS
      last = now
      const center = map.getCenter()
      const { clientWidth: w, clientHeight: h } = map.getCanvas()
      const globe = input.shaderData.variantName.includes('globe')
      const horizon = input.defaultProjectionData.clippingPlane
      const px = landmarkPx(zoom, h)
      const bearing = (map.getBearing() * Math.PI) / 180
      view.fromArray(input.defaultProjectionData.mainMatrix as unknown as number[])
      lean.makeRotationAxis(axis.set(-Math.cos(bearing), 0, -Math.sin(bearing)), (Math.max(VIEW_DEG - map.getPitch(), 0) * Math.PI) / 180)

      // 지구본에서는 모두 화면 가운데와 같은 방향으로 세움 (둥근 면을 따라 세우면 가장자리로 갈수록 눕거나 뒤집혀 보임)
      if (globe) upright.copy(placeMatrix(center.lng, center.lat, true))

      const project = (i: Item) => {
        const metersPerPx = (78271.5 * Math.cos((i.lat * Math.PI) / 180)) / 2 ** zoom
        camera.projectionMatrix.multiplyMatrices(view, globe ? upright.copyPosition(i.globe) : i.flat).scale(scale.setScalar(Math.max(px * metersPerPx, REAL_M))).multiply(lean)
        const r = i.rect
        r.left = r.top = Infinity
        r.right = r.bottom = -Infinity
        for (const [x, y, z] of CORNERS) {
          point.set(x, y, z, 1).applyMatrix4(camera.projectionMatrix)
          if (point.w <= 0) continue // 카메라 뒤
          const sx = ((point.x / point.w + 1) / 2) * w
          const sy = ((1 - point.y / point.w) / 2) * h
          r.left = Math.min(r.left, sx)
          r.right = Math.max(r.right, sx)
          r.top = Math.min(r.top, sy)
          r.bottom = Math.max(r.bottom, sy)
        }
      }

      if (now - pickedAt > PICK_MS) {
        pickedAt = now
        const candidates = items.filter((i) => (zoom >= i.model.minZoom || i.city === selected) && angularDistance(center, i) < HIDE_DEG && !beyondHorizon(i.ground, horizon))
        candidates.sort((a, b) => Number(b.city === selected) - Number(a.city === selected)) // 나머지는 목록 순서 그대로
        candidates.forEach(project)
        const picked = new Set(pickLandmarks(candidates.map((i) => i.rect), w, h, max).map((n) => candidates[n]))
        let changed = false
        for (const i of items) {
          changed ||= i.shown !== picked.has(i)
          i.shown = picked.has(i)
        }
        if (changed) onChange()
      }

      let moving = false
      let built = false
      let cleared = false
      for (const i of items) {
        if (i.shown && !i.geometry) {
          // 처음 보일 때 만듦. 한 프레임에 하나씩이라 한꺼번에 멈추지 않음
          if (built) {
            moving = true
            continue
          }
          i.geometry = i.model.build()
          built = true
        }
        i.grown = Math.min(Math.max(i.grown + (i.shown ? step : -step * 2), 0), 1)
        if (beyondHorizon(i.ground, horizon)) i.grown = 0 // 지도를 돌려 막 넘어간 것도 작아지는 동안 비치지 않게 바로
        if (!i.geometry || i.grown === 0) continue
        const turn = reducedMotion ? 1 : Math.min((now - i.spunAt) / SPIN_MS, 1)
        moving ||= i.grown < 1 || turn < 1
        const grow = Math.max(easeOutBack(i.grown), 0.001)
        mesh.geometry = i.geometry
        mesh.scale.set(Math.min(grow, 1), grow, Math.min(grow, 1))
        mesh.rotation.y = (1 - (1 - turn) ** 3) * Math.PI * 2
        mesh.position.y = 0.05 + Math.sin(turn * Math.PI) * 0.12
        project(i)
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
        if (!cleared) {
          renderer.resetState()
          renderer.clearDepth()
          cleared = true
        }
        renderer.render(scene, camera)
      }
      if (cleared) renderer.resetState()
      if (moving) map.triggerRepaint()
    },
    has: (name) => items.some((i) => i.city === name),
    isShown: (name) => items.some((i) => i.city === name && i.shown),
    at({ x, y }) {
      return items.find(({ shown, rect: r }) => shown && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)?.city ?? null
    },
    spin(name) {
      const item = items.find((i) => i.city === name)
      if (item) item.spunAt = performance.now()
      map?.triggerRepaint()
    },
  }
}
