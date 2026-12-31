// 도시 랜드마크 모델: 파일 없이 단순한 도형으로 만들어 도시마다 하나로 합친다. 받침(반지름 0.42) 위에 서고 가장 높은 것이 1쯤
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, IcosahedronGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Part = BufferGeometry
const UP = new Vector3(0, 1, 0)

const paint = (g: BufferGeometry, color: string): Part => {
  const flat = g.index ? g.toNonIndexed() : g
  const c = new Color(color)
  const n = flat.attributes.position.count
  const data = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(data, i * 3)
  flat.setAttribute('color', new BufferAttribute(data, 3))
  flat.deleteAttribute('uv')
  flat.computeVertexNormals()
  return flat
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, turn = 0) =>
  paint(new BoxGeometry(w, h, d).rotateY(turn).translate(x, y + h / 2, z), color)
const tube = (top: number, bottom: number, h: number, x: number, y: number, z: number, color: string, sides = 16) =>
  paint(new CylinderGeometry(top, bottom, h, sides).translate(x, y + h / 2, z), color)
const cone = (r: number, h: number, x: number, y: number, z: number, color: string, sides = 7, turn = 0) =>
  paint(new ConeGeometry(r, h, sides).rotateY(turn).translate(x, y + h / 2, z), color)
const ball = (r: number, x: number, y: number, z: number, color: string) => paint(new IcosahedronGeometry(r, 1).translate(x, y, z), color)
const beam = (a: Vector3, b: Vector3, r: number, color: string) => {
  const dir = b.clone().sub(a)
  const g = new CylinderGeometry(r, r, dir.length(), 4)
  g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, dir.clone().normalize()))
  return paint(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color)
}
const around = (count: number, r: number, start = 0) =>
  Array.from({ length: count }, (_, i) => start + (i / count) * Math.PI * 2).map((a) => [Math.cos(a) * r, Math.sin(a) * r] as const)

const island = (top: string) => [tube(0.42, 0.42, 0.03, 0, 0, 0, top, 40), tube(0.42, 0.36, 0.05, 0, -0.05, 0, '#334155', 40), tube(0.435, 0.435, 0.012, 0, -0.004, 0, '#22d3ee', 40)]
const tree = (x: number, z: number, s: number, leaf: string, y = 0.03) => [tube(0.006 * s, 0.008 * s, 0.03 * s, x, y, z, '#78350f', 5), ball(0.026 * s, x, y + 0.045 * s, z, leaf)]
const pine = (x: number, z: number, y: number) => [cone(0.024, 0.06, x, y, z, '#166534'), cone(0.018, 0.045, x, y + 0.03, z, '#15803d')]

/** 네 다리가 위로 갈수록 모이는 철골 탑. half(t)는 높이 비율 t에서 중심까지의 거리 */
function lattice(y0: number, y1: number, levels: number, half: (t: number) => number, r: number, color: (t: number) => string) {
  const parts: Part[] = []
  const at = (i: number) => {
    const t = i / levels
    const h = half(t)
    return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, z]) => new Vector3(x * h, y0 + (y1 - y0) * t, z * h))
  }
  for (let i = 0; i < levels; i++) {
    const low = at(i)
    const high = at(i + 1)
    const c = color((i + 0.5) / levels)
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4
      parts.push(beam(low[k], high[k], r * 1.6, c), beam(low[k], high[n], r * 0.7, c), beam(low[n], high[k], r * 0.7, c), beam(high[k], high[n], r, c))
    }
  }
  return parts
}

function seoul() {
  const hanok = (x: number, z: number, turn: number) => [
    box(0.09, 0.03, 0.055, x, 0.03, z, '#f5f5f4', turn), box(0.115, 0.012, 0.08, x, 0.06, z, '#334155', turn),
    paint(new ConeGeometry(0.062, 0.03, 4).rotateY(Math.PI / 4).scale(1.15, 1, 0.75).rotateY(turn).translate(x, 0.087, z), '#1e293b'),
  ]
  const hill = paint(new SphereGeometry(0.27, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.03, 0), '#3f7d3a')
  return [
    ...island('#4d7c4a'), hill,
    ...around(9, 0.2, 0.2).flatMap(([x, z]) => pine(x, z, 0.12)), ...around(6, 0.12).flatMap(([x, z]) => pine(x, z, 0.165)),
    ...around(6, 0.345, 0.5).flatMap(([x, z], i) => hanok(x, z, -(0.5 + (i / 6) * Math.PI * 2) + Math.PI / 2)),
    tube(0.055, 0.065, 0.025, 0, 0.185, 0, '#e7e5e4'), tube(0.02, 0.03, 0.34, 0, 0.2, 0, '#f8fafc'),
    tube(0.055, 0.03, 0.035, 0, 0.52, 0, '#cbd5e1'), tube(0.062, 0.062, 0.03, 0, 0.555, 0, '#38bdf8'), tube(0.066, 0.066, 0.01, 0, 0.585, 0, '#f8fafc'),
    tube(0.052, 0.052, 0.028, 0, 0.595, 0, '#0ea5e9'), tube(0.03, 0.056, 0.03, 0, 0.623, 0, '#e2e8f0'),
    ...Array.from({ length: 7 }, (_, i) => tube(0.012 - i * 0.0012, 0.013 - i * 0.0012, 0.05, 0, 0.65 + i * 0.05, 0, i % 2 ? '#f8fafc' : '#ef4444', 8)),
  ]
}

function tokyo() {
  const tone = (t: number) => (Math.floor(t * 9) % 3 === 2 ? '#fff7ed' : '#f9501e')
  return [
    ...island('#475569'),
    ...lattice(0.03, 0.5, 6, (t) => 0.15 * (1 - t) ** 1.5 + 0.035, 0.0045, tone), box(0.11, 0.045, 0.11, 0, 0.42, 0, '#f8fafc'), box(0.114, 0.016, 0.114, 0, 0.434, 0, '#7dd3fc'),
    ...lattice(0.5, 0.82, 6, (t) => 0.035 - t * 0.023, 0.0035, tone), tube(0.03, 0.026, 0.03, 0, 0.68, 0, '#f8fafc', 12),
    tube(0.005, 0.009, 0.18, 0, 0.82, 0, '#f8fafc', 8), box(0.1, 0.05, 0.1, 0, 0.03, 0, '#cbd5e1'),
    ...around(8, 0.33, 0.25).flatMap(([x, z], i) => i % 2
      ? [box(0.07, 0.09 + (i % 3) * 0.05, 0.07, x, 0.03, z, '#94a3b8', i), box(0.072, 0.012, 0.072, x, 0.075, z, '#fde68a', i)]
      : [...tree(x, z, 1.35, '#f9a8d4'), ...tree(x * 0.8, z * 0.85, 1, '#fbcfe8')]),
  ]
}

function paris() {
  const iron = () => '#c58b52'
  const arches = [0, Math.PI / 2].flatMap((turn) => [-1, 1].map((side) =>
    paint(new TorusGeometry(0.1, 0.006, 4, 14, Math.PI).translate(0, 0.05, side * 0.135).rotateY(turn), '#d9a066')))
  const house = (x: number, z: number, turn: number) => [
    box(0.1, 0.06, 0.06, x, 0.03, z, '#f5e6c8', turn), box(0.094, 0.022, 0.054, x, 0.09, z, '#475569', turn), box(0.102, 0.008, 0.062, x, 0.056, z, '#fcd34d', turn),
  ]
  return [
    ...island('#5b8c51'), box(0.09, 0.006, 0.74, 0, 0.029, 0, '#d6c7a1'),
    ...lattice(0.03, 0.22, 3, (t) => 0.165 - 0.075 * t ** 0.8, 0.007, iron), ...arches, box(0.215, 0.018, 0.215, 0, 0.215, 0, '#e0b07a'),
    ...lattice(0.23, 0.4, 3, (t) => 0.088 - 0.037 * t, 0.0055, iron), box(0.13, 0.015, 0.13, 0, 0.395, 0, '#e0b07a'),
    ...lattice(0.41, 0.88, 9, (t) => 0.05 * (1 - t) ** 1.3 + 0.01, 0.0036, iron), box(0.036, 0.024, 0.036, 0, 0.875, 0, '#e0b07a'),
    tube(0.003, 0.006, 0.1, 0, 0.9, 0, '#fde68a', 8),
    ...around(6, 0.33, 0.52).flatMap(([x, z], i) => house(x, z, -(0.52 + (i / 6) * Math.PI * 2) + Math.PI / 2)),
    ...[-1, 1].flatMap((s) => [0.22, 0.29, 0.36].flatMap((z) => [...tree(s * 0.065, z, 0.8, '#4d7c0f'), ...tree(s * 0.065, -z, 0.8, '#65a30d')])),
  ]
}

// ── 여러 도시가 같이 쓰는 부품 ──
const STONE = '#e7d9b8'
const GOLD = '#fbbf24'
const WHITE = '#f8fafc'
const GRASS = '#4d7c4a'
const SEA = '#0e7490'
const SAND = '#d6b67a'
const PLAZA = '#475569'

const pyramid = (half: number, h: number, x: number, y: number, z: number, color: string) => cone(half * Math.SQRT2, h, x, y, z, color, 4, Math.PI / 4)
const dome = (r: number, x: number, y: number, z: number, color: string, tall = 1) =>
  paint(new SphereGeometry(r, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, tall, 1).translate(x, y, z), color)
/** 위로 갈수록 바뀌는 층: [반폭, 높이, 색] */
const stack = (tiers: [number, number, string][], x = 0, z = 0, y = 0.03, sides = 0) => {
  const parts: Part[] = []
  for (const [half, h, color] of tiers) {
    parts.push(sides ? tube(half, half, h, x, y, z, color, sides) : box(half * 2, h, half * 2, x, y, z, color))
    y += h
  }
  return parts
}
const spire = (r: number, h: number, x: number, y: number, z: number, color: string) => cone(r, h, x, y, z, color, 8)
const columns = (count: number, width: number, h: number, y: number, z: number, r: number, color: string) =>
  Array.from({ length: count }, (_, i) => tube(r, r, h, -width / 2 + (width * i) / (count - 1), y, z, color, 8))
const ringOf = (count: number, r: number, make: (x: number, z: number, i: number) => Part[], start = 0) => around(count, r, start).flatMap(([x, z], i) => make(x, z, i))
const trees = (count: number, leaf = '#4d7c0f', r = 0.35, start = 0.3) => ringOf(count, r, (x, z) => tree(x, z, 1.1, leaf), start)
const palms = (count: number, r = 0.35) => ringOf(count, r, (x, z) => [tube(0.005, 0.008, 0.09, x, 0.03, z, '#92400e', 5), cone(0.045, 0.025, x, 0.11, z, '#16a34a', 6)], 0.4)
const blocks = (count: number, r: number, color: string, tall = 0.12) =>
  ringOf(count, r, (x, z, i) => [box(0.07, tall * (0.6 + ((i * 7) % 5) / 6), 0.07, x, 0.03, z, color, i)], 0.2)
const onion = (r: number, x: number, y: number, z: number, color: string) => [paint(new SphereGeometry(r, 10, 7).translate(x, y + r * 0.8, z), color), spire(r * 0.55, r * 1.5, x, y + r * 1.45, z, color)]
/** 처마가 있는 네모 지붕 층탑 */
const pagoda = (levels: number, half: number, step: number, wall: string, roof: string) => {
  const parts: Part[] = []
  for (let i = 0; i < levels; i++) {
    const w = half * (1 - (i / levels) * 0.45)
    const y = 0.05 + i * step
    parts.push(box(w * 1.3, step, w * 1.3, 0, y, 0, wall), pyramid(w * 1.25, step * 0.55, 0, y + step * 0.75, 0, roof))
  }
  return parts
}
const hill = (r: number, tall: number, color: string) => dome(r, 0, 0.03, 0, color, tall)

const london = () => [
  ...island(GRASS), ...stack([[0.075, 0.5, '#d9b77a'], [0.083, 0.02, '#8a6a3b'], [0.08, 0.13, '#e8cc96'], [0.086, 0.02, '#8a6a3b'], [0.065, 0.05, '#d9b77a']]),
  ...[0, 1, 2, 3].map((k) => paint(new CylinderGeometry(0.056, 0.056, 0.008, 20).rotateX(Math.PI / 2).translate(0, 0.615, 0.083).rotateY((k * Math.PI) / 2), WHITE)),
  pyramid(0.075, 0.2, 0, 0.75, 0, '#3f6b5a'), spire(0.01, 0.07, 0, 0.93, 0, GOLD),
  box(0.3, 0.13, 0.11, -0.22, 0.03, 0, '#d9b77a'), box(0.31, 0.02, 0.12, -0.22, 0.16, 0, '#64748b'),
  box(0.09, 0.05, 0.035, 0.2, 0.035, 0.22, '#dc2626', 0.4), ...trees(4),
]
const rome = () => {
  const ring = (r: number, y: number, count: number, h: number) => ringOf(count, r, (x, z, i) => [box(0.028, h, 0.05, x, y, z, STONE, -((i / count) * Math.PI * 2))])
  const band = (r: number, y: number) => paint(new TorusGeometry(r, 0.017, 4, 36).rotateX(Math.PI / 2).translate(0, y, 0), '#c9b283')
  return [
    ...island(SAND), tube(0.29, 0.29, 0.012, 0, 0.03, 0, '#b08d57', 30), tube(0.17, 0.17, 0.02, 0, 0.032, 0, '#e8cf9a', 30), tube(0.26, 0.19, 0.0, 0, 0.1, 0, STONE, 30),
    ...ring(0.28, 0.03, 26, 0.13), band(0.28, 0.165), ...ring(0.28, 0.17, 26, 0.12), band(0.28, 0.295),
    ...ring(0.28, 0.3, 26, 0.11).slice(0, 15), ...trees(5, '#3f6212', 0.38),
  ]
}
const athens = () => [
  ...island('#a8a26a'), hill(0.38, 0.22, '#b8a878'), box(0.52, 0.03, 0.3, 0, 0.1, 0, STONE), box(0.48, 0.02, 0.27, 0, 0.13, 0, WHITE),
  ...columns(8, 0.42, 0.2, 0.15, 0.11, 0.015, WHITE), ...columns(8, 0.42, 0.2, 0.15, -0.11, 0.015, WHITE), box(0.32, 0.18, 0.12, 0, 0.15, 0, '#d6c7a1'),
  box(0.48, 0.035, 0.27, 0, 0.35, 0, STONE), paint(new ConeGeometry(0.19, 0.1, 4).rotateY(Math.PI / 4).scale(1.8, 1, 1).translate(0, 0.435, 0), '#f1e6cc'),
]
const istanbul = () => [
  ...island(PLAZA), box(0.36, 0.16, 0.36, 0, 0.03, 0, '#e2c7a6'), dome(0.16, 0, 0.22, 0, '#7c93a8', 0.85), tube(0.16, 0.17, 0.04, 0, 0.19, 0, '#e2c7a6'), spire(0.01, 0.07, 0, 0.35, 0, GOLD),
  ...ringOf(4, 0.17, (x, z) => [dome(0.075, x, 0.18, z, '#8ba1b5')]), ...ringOf(4, 0.21, (x, z) => [dome(0.05, x, 0.17, z, '#8ba1b5')], Math.PI / 4),
  ...ringOf(4, 0.32, (x, z) => [tube(0.014, 0.017, 0.5, x, 0.03, z, WHITE, 8), tube(0.024, 0.02, 0.015, x, 0.36, z, STONE, 8), spire(0.02, 0.12, x, 0.53, z, '#64748b')], Math.PI / 4),
]
const moscow = () => [
  ...island('#7f1d1d'), box(0.3, 0.1, 0.3, 0, 0.03, 0, '#b4502f'), tube(0.05, 0.075, 0.42, 0, 0.1, 0, '#c2410c', 8), cone(0.06, 0.26, 0, 0.52, 0, '#f1f5f9', 8), ...onion(0.03, 0, 0.76, 0, GOLD),
  ...ringOf(8, 0.15, (x, z, i) => {
    const h = i % 2 ? 0.2 : 0.3
    return [tube(0.036, 0.04, h, x, 0.1, z, i % 2 ? '#f5f5f4' : '#dc2626', 8), ...onion(0.05, x, 0.1 + h, z, ['#2563eb', '#16a34a', '#f59e0b', '#e11d48', '#0ea5e9', '#65a30d', '#f97316', '#7c3aed'][i])]
  }),
]
const cairo = () => [
  ...island(SAND), pyramid(0.19, 0.3, 0.04, 0.03, -0.08, '#e3bd72'), pyramid(0.045, 0.07, 0.04, 0.262, -0.08, '#f5e3b3'), pyramid(0.13, 0.2, -0.2, 0.03, 0.09, '#d9ae5f'), pyramid(0.075, 0.12, -0.02, 0.03, 0.25, '#cf9f50'),
  box(0.13, 0.04, 0.05, 0.23, 0.03, 0.2, '#c99a4b'), box(0.045, 0.06, 0.045, 0.29, 0.05, 0.2, '#d9ae5f'), ...palms(4, 0.37),
]
const dubai = () => [
  ...island(SAND), ...[0, 1, 2].flatMap((k) => Array.from({ length: 5 }, (_, i) => {
    const a = (k * Math.PI * 2) / 3
    const r = 0.09 - i * 0.017
    return tube(0.034, 0.036, 0.2 + i * 0.11 + k * 0.03, Math.cos(a) * r, 0.03, Math.sin(a) * r, i % 2 ? '#9cc3dd' : '#c8dcea', 8)
  })), tube(0.028, 0.045, 0.72, 0, 0.03, 0, '#e0edf5', 8), tube(0.004, 0.02, 0.24, 0, 0.75, 0, WHITE, 6), ...blocks(7, 0.3, '#cbd5e1', 0.17), ...palms(5, 0.38),
]
const newYork = () => [
  ...island(PLAZA), ...stack([[0.13, 0.1, '#c9b79c'], [0.1, 0.12, '#d6c6ac'], [0.075, 0.38, '#dccdb4'], [0.055, 0.07, '#c9b79c'], [0.035, 0.06, '#94a3b8']]), tube(0.004, 0.016, 0.2, 0, 0.76, 0, WHITE, 8),
  ...[-0.04, 0, 0.04].flatMap((x) => [box(0.012, 0.48, 0.153, x, 0.13, 0, '#6b7a8f')]), ...blocks(10, 0.29, '#94a3b8', 0.3), box(0.05, 0.02, 0.024, 0.19, 0.03, 0.12, GOLD),
]
const sanFrancisco = () => {
  const red = '#d9381e'
  const cable = (x: number) => 0.13 + 0.36 * Math.min(((Math.abs(x) - 0.0) / 0.19) ** 2, 1)
  const xs = Array.from({ length: 13 }, (_, i) => -0.19 + (i * 0.38) / 12)
  return [
    ...island(SEA), box(0.8, 0.018, 0.07, 0, 0.13, 0, red),
    ...[-0.19, 0.19].flatMap((x) => [box(0.022, 0.48, 0.018, x, 0.03, 0.035, red), box(0.022, 0.48, 0.018, x, 0.03, -0.035, red), ...[0.24, 0.34, 0.44].map((y) => box(0.018, 0.022, 0.07, x, y, 0, red))]),
    ...[0.035, -0.035].flatMap((z) => [
      ...xs.slice(1).map((x, i) => beam(new Vector3(xs[i], cable(xs[i]), z), new Vector3(x, cable(x), z), 0.005, red)),
      ...xs.map((x) => beam(new Vector3(x, 0.13, z), new Vector3(x, cable(x) + 0.001, z), 0.002, '#f87171')),
      ...[-1, 1].map((s) => beam(new Vector3(s * 0.19, 0.49, z), new Vector3(s * 0.39, 0.14, z), 0.005, red)),
    ]), ...[-1, 1].map((s) => paint(new SphereGeometry(0.09, 9, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(s * 0.31, 0.03, 0.1), '#65803a')),
  ]
}
/** 오페라하우스 지붕 한 장: 뒤에서 앞으로 솟는 등줄기에서 양옆 아래 한 점으로 모이는 조개껍데기. dir -1이면 뒤를 봄 */
const sail = (x: number, z: number, h: number, dir = 1) => {
  const at = (u: number, v: number, side: number) => {
    const ridgeY = h * Math.sin((u * Math.PI) / 2)
    const ridgeZ = h * (-0.55 + 1.05 * u ** 1.5)
    const bulge = Math.sin(v * Math.PI) * h * 0.13
    return [x + side * (h * 0.42 * v + bulge), 0.085 + ridgeY * (1 - v) + bulge * 0.6, z + dir * (ridgeZ * (1 - v) - h * 0.12 * v)]
  }
  const N = 6
  const xyz: number[] = []
  for (const side of [-1, 1]) for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
    const [p, q, s, t] = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b + 1]].map(([u, v]) => at(u / N, v / N, side))
    xyz.push(...p, ...q, ...s, ...p, ...s, ...t)
  }
  return paint(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(xyz), 3)), WHITE)
}
const sydney = () => [
  ...island(SEA), box(0.52, 0.055, 0.56, 0, 0.03, 0, '#c4a484'),
  ...[[-0.125, 1], [0.13, 0.82]].flatMap(([x, k]) => [sail(x, 0.13, 0.33 * k), sail(x, 0.0, 0.26 * k), sail(x, -0.1, 0.19 * k), sail(x, -0.17, 0.17 * k, -1)]),
]
const rio = () => [
  ...island('#15803d'), hill(0.3, 1.3, '#3f7d3a'), dome(0.13, 0.24, 0.03, 0.16, '#4d8a46', 1.5), box(0.08, 0.06, 0.08, 0, 0.4, 0, '#94a3b8'),
  tube(0.028, 0.045, 0.3, 0, 0.46, 0, WHITE, 8), box(0.4, 0.045, 0.04, 0, 0.66, 0, WHITE), ball(0.034, 0, 0.79, 0, WHITE), ...trees(6, '#16a34a', 0.36),
]
const beijing = () => [
  ...island(PLAZA), ...stack([[0.32, 0.025, WHITE], [0.27, 0.025, '#e2e8f0'], [0.22, 0.025, WHITE]], 0, 0, 0.03, 32),
  ...[[0.15, 0.13, 0.2], [0.115, 0.27, 0.155], [0.08, 0.39, 0.115]].flatMap(([wall, y, roof]) => [tube(wall, wall, 0.11, 0, y - 0.025, 0, '#b91c1c', 20), tube(wall + 0.003, wall + 0.003, 0.02, 0, y + 0.06, 0, '#15803d', 20), cone(roof, 0.085, 0, y + 0.08, 0, '#1d4ed8', 24)]),
  ball(0.022, 0, 0.56, 0, GOLD), ...trees(6, '#3f6212', 0.38),
]
const bangkok = () => {
  const prang = (x: number, z: number, s: number) => [
    ...stack([[0.16 * s, 0.05 * s, '#e5d5b5'], [0.13 * s, 0.05 * s, '#cbb68c'], [0.1 * s, 0.06 * s, '#e5d5b5'], [0.075 * s, 0.06 * s, '#cbb68c']], x, z),
    tube(0.034 * s, 0.062 * s, 0.36 * s, x, 0.03 + 0.22 * s, z, '#f3e6c8', 10), dome(0.034 * s, x, 0.03 + 0.58 * s, z, GOLD, 1.6), spire(0.008 * s, 0.1 * s, x, 0.03 + 0.62 * s, z, GOLD),
  ]
  return [...island(PLAZA), ...prang(0, 0, 1.15), ...ringOf(4, 0.28, (x, z) => prang(x, z, 0.45), Math.PI / 4), ...palms(4, 0.38)]
}
const singapore = () => [
  ...island(SEA), box(0.6, 0.03, 0.2, 0, 0.03, 0, '#cbd5e1'), ...[-0.19, 0, 0.19].flatMap((x) => [box(0.085, 0.42, 0.045, x, 0.06, 0.03, '#a5c8dd'), box(0.085, 0.42, 0.045, x, 0.06, -0.03, '#e2e8f0')]),
  paint(new CylinderGeometry(0.075, 0.055, 0.035, 20).scale(4.4, 1, 1).translate(0.02, 0.497, 0), WHITE), ...[-0.2, -0.1, 0, 0.1, 0.2].map((x) => ball(0.02, x, 0.525, 0, '#22c55e')),
  paint(new SphereGeometry(0.07, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0.05, 0.03, 0.25), '#f1f5f9'), ...palms(4),
]
const kualaLumpur = () => [
  ...island(GRASS), ...[-0.095, 0.095].flatMap((x) => [
    ...stack([[0.07, 0.42, '#b8c7d6'], [0.06, 0.12, '#d5e0ea'], [0.048, 0.09, '#b8c7d6'], [0.034, 0.07, '#d5e0ea']], x, 0, 0.03, 10), spire(0.024, 0.2, x, 0.73, 0, WHITE),
    ...[0.12, 0.22, 0.32].map((y) => tube(0.073, 0.073, 0.012, x, y, 0, '#64748b', 10)),
  ]), box(0.14, 0.025, 0.035, 0, 0.32, 0, WHITE), ...trees(7, '#16a34a'),
]
const taipei = () => [
  ...island(PLAZA), ...stack([[0.095, 0.13, '#5f9e94']]), ...Array.from({ length: 8 }, (_, i) => paint(new CylinderGeometry(0.115, 0.085, 0.066, 4).rotateY(Math.PI / 4).translate(0, 0.195 + i * 0.07, 0), i % 2 ? '#6db5a8' : '#86c9bc')),
  ...stack([[0.045, 0.06, '#5f9e94'], [0.028, 0.04, '#86c9bc']], 0, 0, 0.72), spire(0.012, 0.16, 0, 0.82, 0, WHITE), ...blocks(8, 0.29, '#94a3b8'),
]
const shanghai = () => [
  ...island(PLAZA), ...ringOf(3, 0.15, (x, z) => [beam(new Vector3(x, 0.03, z), new Vector3(x * 0.25, 0.27, z * 0.25), 0.014, '#cbd5e1')]), tube(0.03, 0.036, 0.55, 0, 0.1, 0, '#cbd5e1', 10),
  paint(new SphereGeometry(0.1, 14, 9).translate(0, 0.27, 0), '#db2777'), paint(new SphereGeometry(0.068, 12, 8).translate(0, 0.6, 0), '#db2777'), paint(new SphereGeometry(0.03, 10, 7).translate(0, 0.75, 0), '#ec4899'),
  tube(0.004, 0.014, 0.22, 0, 0.76, 0, WHITE, 8), ...blocks(9, 0.31, '#7dd3fc', 0.26),
]
const archGate = (w: number, h: number, d: number, color: string, trim: string) => [
  box(w * 0.32, h * 0.7, d, -w * 0.34, 0.05, 0, color), box(w * 0.32, h * 0.7, d, w * 0.34, 0.05, 0, color), box(w, h * 0.24, d, 0, 0.05 + h * 0.7, 0, color), box(w * 1.06, h * 0.05, d * 1.15, 0, 0.05 + h * 0.68, 0, trim),
]
const delhi = () => [...island(GRASS), box(0.4, 0.02, 0.28, 0, 0.03, 0, '#d6b67a'), ...archGate(0.32, 0.55, 0.13, '#e2ba7d', '#b98a4a'), box(0.2, 0.04, 0.1, 0, 0.57, 0, '#d6a862'), dome(0.04, 0, 0.61, 0, '#b98a4a', 0.6), ...trees(8, '#4d7c0f')]
const berlin = () => [
  ...island(PLAZA), box(0.62, 0.02, 0.2, 0, 0.03, 0, '#cbb68c'), ...columns(6, 0.46, 0.27, 0.05, 0.06, 0.02, STONE), ...columns(6, 0.46, 0.27, 0.05, -0.06, 0.02, STONE), box(0.56, 0.06, 0.18, 0, 0.32, 0, STONE), box(0.28, 0.05, 0.15, 0, 0.38, 0, '#d6c7a1'),
  ...[-0.045, -0.015, 0.015, 0.045].map((x) => box(0.014, 0.045, 0.06, x, 0.43, 0.02, '#4d9078')), box(0.02, 0.09, 0.02, 0, 0.43, -0.04, '#4d9078'), ...trees(6, '#4d7c0f', 0.36),
]
const kyoto = () => [...island('#5b8c51'), box(0.32, 0.03, 0.32, 0, 0.03, 0, '#a8a29e'), ...pagoda(5, 0.16, 0.14, '#b4532a', '#374151'), tube(0.004, 0.01, 0.2, 0, 0.77, 0, GOLD, 6), ...trees(5, '#f9a8d4'), ...trees(4, '#dc2626', 0.32, 1)]
const barcelona = () => [
  ...island(GRASS), box(0.24, 0.17, 0.36, 0, 0.03, 0, '#cfae7c'), ...[-0.095, -0.035, 0.035, 0.095].flatMap((x, i) => [-0.17, 0.17].map((z) => tube(0.007, 0.03, i % 3 ? 0.52 : 0.42, x, 0.03, z, '#d9bb8b', 9))),
  ...[-0.095, -0.035, 0.035, 0.095].flatMap((x, i) => [-0.17, 0.17].map((z) => ball(0.014, x, i % 3 ? 0.56 : 0.46, z, GOLD))), tube(0.01, 0.065, 0.72, 0, 0.1, 0, '#e2c799', 9), ball(0.022, 0, 0.84, 0, WHITE), ...trees(6),
]
const amsterdam = () => [
  ...island('#65a30d'), box(0.66, 0.006, 0.1, 0, 0.029, 0.22, '#38bdf8'), tube(0.07, 0.115, 0.36, 0, 0.03, 0, '#92603a', 8), tube(0.13, 0.13, 0.015, 0, 0.16, 0, '#f5f5f4', 8), dome(0.078, 0, 0.39, 0, '#3f3f46', 1.1),
  ...[0, 1, 2, 3].map((k) => paint(new BoxGeometry(0.06, 0.33, 0.008).translate(0.02, 0.19, 0.115).rotateZ(0.4 + (k * Math.PI) / 2).translate(0, 0.42, 0), WHITE)), tube(0.012, 0.012, 0.02, 0, 0.41, 0.115, '#dc2626'),
  ...ringOf(12, 0.34, (x, z, i) => [ball(0.017, x, 0.045, z, ['#ef4444', '#facc15', '#f472b6'][i % 3])]),
]
const venice = () => [
  ...island(SEA), box(0.42, 0.02, 0.3, -0.05, 0.03, -0.06, '#d6c7a1'), ...stack([[0.05, 0.5, '#b45332'], [0.055, 0.08, WHITE], [0.045, 0.04, '#b45332']]), pyramid(0.05, 0.16, 0, 0.67, 0, '#4d9078'), ball(0.012, 0, 0.84, 0, GOLD),
  box(0.2, 0.1, 0.14, -0.17, 0.05, -0.08, WHITE), ...[-0.23, -0.17, -0.11].map((x) => dome(0.036, x, 0.15, -0.08, '#94a3b8')), ...[[0.17, 0.2], [-0.12, 0.27]].map(([x, z]) => box(0.12, 0.014, 0.022, x, 0.034, z, '#1c1917', 0.5)),
]
const lisbon = () => [
  ...island(SEA), box(0.3, 0.07, 0.22, 0.03, 0.03, 0.08, '#e7dcc3'), ...stack([[0.095, 0.3, '#efe5cd'], [0.11, 0.025, '#d6c7a1'], [0.075, 0.1, '#efe5cd'], [0.082, 0.02, '#d6c7a1']], 0, -0.06),
  ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [tube(0.018, 0.018, 0.05, x * 0.1, 0.33, -0.06 + z * 0.1, WHITE, 8), dome(0.02, x * 0.1, 0.38, -0.06 + z * 0.1, '#d6c7a1')])),
]
const wheel = (r: number, rim: string, cabin: string, pods: number) => [
  paint(new TorusGeometry(r, 0.009, 5, 36).translate(0, r + 0.09, 0.03), rim), paint(new TorusGeometry(r, 0.009, 5, 36).translate(0, r + 0.09, -0.03), rim),
  ...around(pods, r).flatMap(([x, y]) => [beam(new Vector3(0, r + 0.09, 0), new Vector3(x, y + r + 0.09, 0), 0.003, '#cbd5e1'), box(0.045, 0.036, 0.05, x, y + r + 0.07, 0, cabin)]),
  ...[-1, 1].flatMap((s) => [-1, 1].map((z) => beam(new Vector3(s * 0.15, 0.03, z * 0.07), new Vector3(0, r + 0.09, z * 0.05), 0.011, '#64748b'))),
]
const vienna = () => [...island(GRASS), ...wheel(0.31, '#94a3b8', '#dc2626', 14), ...trees(6)]
const prague = () => [
  ...island(PLAZA), box(0.26, 0.2, 0.2, 0, 0.03, -0.05, '#c9b79c'), box(0.27, 0.07, 0.1, 0, 0.23, -0.05, '#b4532a'),
  ...[-0.12, 0.12].flatMap((x) => [...stack([[0.05, 0.44, '#d6c6ac']], x, 0.07), pyramid(0.052, 0.24, x, 0.47, 0.07, '#334155'), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => spire(0.012, 0.1, x + a * 0.045, 0.47, 0.07 + b * 0.045, '#334155'))), ball(0.01, x, 0.72, 0.07, GOLD)]),
  ...ringOf(7, 0.33, (x, z, i) => [box(0.08, 0.08, 0.08, x, 0.03, z, ['#fde68a', '#fbcfe8', '#bfdbfe'][i % 3], i), pyramid(0.05, 0.05, x, 0.11, z, '#c2410c')]),
]
const reykjavik = () => [
  ...island('#64748b'), ...stack([[0.05, 0.62, '#e2e8f0']]), pyramid(0.05, 0.14, 0, 0.65, 0, '#cbd5e1'), box(0.1, 0.22, 0.3, 0, 0.03, -0.18, '#e2e8f0'),
  ...Array.from({ length: 7 }, (_, i) => [-1, 1].map((s) => box(0.026, 0.48 - i * 0.063, 0.05, s * (0.062 + i * 0.027), 0.03, 0, i % 2 ? '#f1f5f9' : '#cbd5e1'))).flat(), ...ringOf(5, 0.34, (x, z, i) => [box(0.06, 0.05, 0.06, x, 0.03, z, ['#ef4444', '#3b82f6', '#facc15'][i % 3], i)], 0.9),
]
const towerWithPod = (podY: number, shaft: string, pod: string, podR: number, top: number) => [
  tube(0.018, 0.045, podY, 0, 0.03, 0, shaft, 8), tube(podR, podR * 0.5, 0.04, 0, podY, 0, pod, 20), tube(podR * 0.85, podR, 0.035, 0, podY + 0.04, 0, WHITE, 20), tube(0.013, 0.02, 0.12, 0, podY + 0.075, 0, shaft, 8), tube(0.003, 0.01, top - podY - 0.19, 0, podY + 0.19, 0, WHITE, 6),
]
const toronto = () => [...island(PLAZA), ...towerWithPod(0.62, '#cbd5e1', '#64748b', 0.075, 1), dome(0.12, 0.19, 0.05, 0.1, WHITE, 0.6), tube(0.12, 0.12, 0.02, 0.19, 0.03, 0.1, '#94a3b8'), ...blocks(8, 0.32, '#7dd3fc', 0.22)]
const auckland = () => [...island(GRASS), ...towerWithPod(0.55, '#e2e8f0', '#0ea5e9', 0.062, 0.95), dome(0.14, -0.2, 0.03, 0.14, '#65a30d', 0.7), ...blocks(6, 0.33, '#cbd5e1', 0.14)]
const seattle = () => [
  ...island(GRASS), ...ringOf(3, 0.11, (x, z) => [beam(new Vector3(x, 0.03, z), new Vector3(x * 0.25, 0.42, z * 0.25), 0.012, WHITE), beam(new Vector3(x * 0.25, 0.42, z * 0.25), new Vector3(x * 0.7, 0.62, z * 0.7), 0.012, WHITE)]),
  tube(0.014, 0.014, 0.6, 0, 0.03, 0, '#cbd5e1', 6), tube(0.16, 0.1, 0.03, 0, 0.62, 0, WHITE, 24), tube(0.1, 0.13, 0.03, 0, 0.65, 0, '#38bdf8', 24), cone(0.12, 0.05, 0, 0.68, 0, '#f97316', 24), tube(0.003, 0.012, 0.17, 0, 0.73, 0, WHITE, 6), ...ringOf(8, 0.35, (x, z) => pine(x, z, 0.03)),
]
const chicago = () => [
  ...island(PLAZA), ...[[-1, -1, 0.42], [1, 1, 0.42], [-1, 1, 0.58], [1, -1, 0.58], [0, -1, 0.7], [0, 1, 0.7], [1, 0, 0.7], [-1, 0, 0.82], [0, 0, 0.82]].map(([x, z, h]) => box(0.058, h, 0.058, x * 0.058, 0.03, z * 0.058, (x + z) % 2 ? '#334155' : '#475569')),
  ...[-0.058, 0].map((x) => tube(0.004, 0.007, 0.15, x, 0.85, 0, WHITE, 6)), ...blocks(9, 0.3, '#94a3b8', 0.28), paint(new SphereGeometry(0.045, 12, 8).scale(1.5, 0.8, 1).translate(0.12, 0.065, 0.3), '#e2e8f0'),
]
const mexicoCity = () => [...island(PLAZA), ...stack([[0.17, 0.03, STONE], [0.13, 0.03, '#d6c7a1'], [0.08, 0.08, STONE]]), tube(0.026, 0.03, 0.46, 0, 0.17, 0, '#efe5cd', 12), box(0.07, 0.03, 0.07, 0, 0.63, 0, STONE), tube(0.012, 0.022, 0.1, 0, 0.66, 0, GOLD, 8), ball(0.017, 0, 0.77, 0, GOLD), ...[-1, 1].map((s) => paint(new BoxGeometry(0.08, 0.03, 0.01).rotateZ(s * 0.6).translate(s * 0.045, 0.745, 0), GOLD)), ...trees(8, '#7e22ce')]
const cancun = () => [
  ...island('#4d7c0f'), ...stack(Array.from({ length: 8 }, (_, i): [number, number, string] => [0.25 - i * 0.024, 0.042, i % 2 ? '#cfc4a5' : '#e0d6ba'])), box(0.13, 0.08, 0.13, 0, 0.366, 0, '#e0d6ba'), box(0.045, 0.055, 0.135, 0, 0.366, 0, '#44403c'),
  ...[0, 1, 2, 3].map((k) => paint(new BoxGeometry(0.07, 0.012, 0.39).rotateX(1.05).translate(0, 0.2, 0.175).rotateY((k * Math.PI) / 2), '#f1e9d2')), ...palms(7, 0.37),
]
const buenosAires = () => [...island(PLAZA), ...stack([[0.1, 0.03, '#cbd5e1']]), paint(new CylinderGeometry(0.043, 0.066, 0.66, 4).rotateY(Math.PI / 4).translate(0, 0.39, 0), WHITE), pyramid(0.031, 0.06, 0, 0.72, 0, '#e2e8f0'), ...trees(8, '#8b5cf6'), ...blocks(4, 0.24, '#cbd5e1')]
const capeTown = () => [
  ...island(SEA), paint(new CylinderGeometry(0.24, 0.33, 0.3, 11).scale(1.15, 1, 0.62).translate(0, 0.18, -0.08), '#6b7a5a'), paint(new CylinderGeometry(0.235, 0.24, 0.03, 11).scale(1.15, 1, 0.62).translate(0, 0.345, -0.08), '#a3a38a'),
  cone(0.1, 0.24, 0.28, 0.03, 0.03, '#7c8a63', 7), ...ringOf(6, 0.27, (x, z, i) => (z > 0.05 ? [box(0.06, 0.05, 0.06, x, 0.03, z, ['#fde047', '#f472b6', '#38bdf8'][i % 3], i)] : []), 0.3), ...[-0.1, 0.04].map((x) => paint(new IcosahedronGeometry(0.05, 1).scale(1.8, 0.5, 1).translate(x, 0.4, -0.06), WHITE)),
]
const casablanca = () => [
  ...island(SEA), box(0.5, 0.03, 0.36, 0, 0.03, 0, '#e2e8f0'), box(0.26, 0.15, 0.2, 0.06, 0.06, 0, '#f3e6c8'), paint(new ConeGeometry(0.15, 0.06, 4).rotateY(Math.PI / 4).scale(1.3, 1, 1).translate(0.06, 0.24, 0), '#15803d'),
  ...stack([[0.05, 0.5, '#f3e6c8'], [0.054, 0.05, '#0f766e'], [0.03, 0.09, '#f3e6c8']], -0.15, 0, 0.06), pyramid(0.032, 0.06, -0.15, 0.7, 0, '#15803d'), ball(0.01, -0.15, 0.775, 0, GOLD), ...palms(5, 0.37),
]
const riyadh = () => [
  ...island(SAND), box(0.2, 0.52, 0.08, 0, 0.03, 0, '#9cc3dd'), ...[-1, 1].map((s) => beam(new Vector3(s * 0.085, 0.55, 0), new Vector3(s * 0.06, 0.8, 0), 0.028, '#9cc3dd')), box(0.15, 0.03, 0.05, 0, 0.79, 0, '#cfe4f0'),
  ...blocks(8, 0.3, '#e7d9b8', 0.13), ...palms(6, 0.38),
]
const bali = () => [
  ...island('#4d7c0f'), ...[-1, 1].flatMap((s) => Array.from({ length: 7 }, (_, i) => box(0.15 - i * 0.019, 0.085, 0.13 - i * 0.012, s * (0.045 + (0.15 - i * 0.019) / 2), 0.05 + i * 0.085, 0, i % 2 ? '#8b8378' : '#a89f91'))),
  box(0.42, 0.02, 0.24, 0, 0.03, 0, '#78716c'), ...[-1, 1].map((s) => box(0.03, 0.06, 0.03, s * 0.062, 0.645, 0, '#b45332')), ...palms(7),
]
const chiangMai = () => [...island(GRASS), ...stack([[0.2, 0.05, '#f5f5f4'], [0.16, 0.05, '#dc2626'], [0.13, 0.05, GOLD]]), tube(0.09, 0.12, 0.1, 0, 0.18, 0, GOLD, 12), dome(0.09, 0, 0.28, 0, '#f59e0b', 1.4), cone(0.04, 0.32, 0, 0.38, 0, GOLD, 10), ...ringOf(4, 0.27, (x, z) => [cone(0.03, 0.16, x, 0.03, z, '#f59e0b', 8)], Math.PI / 4), ...trees(6, '#166534', 0.37)]
const jeju = () => {
  const rock = '#57534e'
  return [
    ...island('#65a30d'), tube(0.095, 0.12, 0.36, 0, 0.03, 0, rock, 12), paint(new SphereGeometry(0.115, 12, 8).scale(1, 1.15, 1).translate(0, 0.49, 0), '#67625c'), tube(0.125, 0.135, 0.03, 0, 0.57, 0, rock, 14), dome(0.1, 0, 0.6, 0, rock, 0.75),
    ...[-0.045, 0.045].map((x) => ball(0.027, x, 0.515, 0.1, '#292524')), box(0.03, 0.08, 0.04, 0, 0.44, 0.11, '#78716c'), box(0.12, 0.035, 0.05, -0.05, 0.27, 0.1, '#78716c'), box(0.12, 0.035, 0.05, 0.05, 0.19, 0.105, '#78716c'),
    ...ringOf(9, 0.33, (x, z, i) => (i % 2 ? tree(x, z, 1.2, '#166534') : [ball(0.024, x, 0.05, z, '#f97316')])),
  ]
}
const santorini = () => [
  ...island(SEA), paint(new CylinderGeometry(0.24, 0.35, 0.16, 9).translate(0, 0.11, 0), '#8a6f5a'),
  ...ringOf(8, 0.2, (x, z, i) => [box(0.1, 0.08 + (i % 3) * 0.03, 0.09, x, 0.18, z, WHITE, i), ...(i % 2 ? [dome(0.045, x, 0.26 + (i % 3) * 0.03, z, '#2563eb')] : [])]), box(0.15, 0.17, 0.15, 0, 0.18, 0, WHITE), dome(0.08, 0, 0.35, 0, '#1d4ed8', 1.05), box(0.008, 0.05, 0.008, 0, 0.43, 0, WHITE),
]
const zurich = () => [
  ...island('#4d7c4a'), cone(0.22, 0.52, 0, 0.03, -0.06, '#64748b', 5), cone(0.095, 0.225, 0, 0.327, -0.06, WHITE, 5), cone(0.15, 0.3, -0.21, 0.03, 0.02, '#71809a', 5, 0.6), cone(0.06, 0.12, -0.21, 0.212, 0.02, WHITE, 5, 0.6), cone(0.13, 0.24, 0.22, 0.03, 0, '#71809a', 5, 1),
  box(0.1, 0.06, 0.08, 0.03, 0.03, 0.24, '#92400e'), pyramid(0.07, 0.05, 0.03, 0.09, 0.24, '#451a03'), ...ringOf(9, 0.35, (x, z) => (z > -0.1 ? pine(x, z, 0.03) : [])),
]

/** 네모 지붕 (가운데가 한 점으로 모임): 폭·높이·깊이 */
const hip = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
  paint(new ConeGeometry(w * Math.SQRT1_2, h, 4).rotateY(Math.PI / 4).scale(1, 1, d / w).translate(x, y + h / 2, z), color)
const peak = (r: number, h: number, x: number, z: number, color: string, turn = 0) => [cone(r, h, x, 0.03, z, color, 6, turn), cone(r * 0.36, h * 0.36, x, 0.032 + h * 0.64, z, WHITE, 6, turn)]
const boat = (x: number, z: number, color: string, turn = 0) => [box(0.12, 0.018, 0.034, x, 0.032, z, color, turn), box(0.045, 0.022, 0.026, x, 0.05, z, WHITE, turn)]
const cross = (x: number, y: number, z: number, h: number, color: string) => [box(h * 0.16, h, h * 0.16, x, y, z, color), box(h * 0.62, h * 0.16, h * 0.16, x, y + h * 0.58, z, color)]

const almaty = () => [
  ...island(GRASS), ...peak(0.2, 0.5, 0, -0.19, '#64748b'), ...peak(0.15, 0.36, -0.22, -0.13, '#71809a', 0.5), ...peak(0.15, 0.4, 0.21, -0.12, '#71809a', 1),
  box(0.32, 0.12, 0.13, 0, 0.03, 0.13, '#fbbf24'), box(0.13, 0.12, 0.2, 0, 0.03, 0.13, '#fde68a'), box(0.33, 0.014, 0.14, 0, 0.15, 0.13, '#15803d'),
  tube(0.05, 0.055, 0.09, 0, 0.16, 0.13, '#fde68a', 8), ...onion(0.05, 0, 0.25, 0.13, '#16a34a'), ...[-0.12, 0.12].flatMap((x) => [tube(0.026, 0.028, 0.07, x, 0.16, 0.13, '#fde68a', 8), ...onion(0.028, x, 0.23, 0.13, '#2563eb')]),
  ...ringOf(9, 0.36, (x, z) => (z > 0 ? pine(x, z, 0.03) : [])),
]
const bogota = () => [
  ...island('#4d7c0f'), hill(0.32, 1.45, '#3f7d3a'), dome(0.17, 0.2, 0.03, 0.12, '#4d8a46', 1.3), box(0.2, 0.03, 0.12, 0, 0.475, 0, '#a8a29e'),
  box(0.11, 0.09, 0.08, 0.03, 0.5, 0, WHITE), hip(0.13, 0.04, 0.1, 0.03, 0.59, 0, '#b4532a'), box(0.045, 0.18, 0.045, -0.055, 0.5, 0, WHITE), pyramid(0.027, 0.06, -0.055, 0.68, 0, '#b4532a'), ...cross(-0.055, 0.74, 0, 0.05, GOLD),
  beam(new Vector3(-0.09, 0.56, 0.03), new Vector3(-0.34, 0.12, 0.17), 0.003, '#cbd5e1'), box(0.05, 0.04, 0.035, -0.22, 0.28, 0.105, '#dc2626'), box(0.07, 0.09, 0.07, -0.34, 0.03, 0.17, '#fde68a'), ...trees(8, '#166534', 0.37),
]
const hoChiMinh = () => [
  ...island(GRASS), box(0.17, 0.2, 0.34, 0, 0.03, -0.1, '#c2562f'), hip(0.19, 0.09, 0.36, 0, 0.23, -0.1, '#7c2d12'), box(0.26, 0.24, 0.07, 0, 0.03, 0.09, '#cf6339'), box(0.07, 0.1, 0.075, 0, 0.03, 0.092, '#451a03'),
  paint(new CylinderGeometry(0.036, 0.036, 0.01, 14).rotateX(Math.PI / 2).translate(0, 0.2, 0.128), '#fef3c7'),
  ...[-0.11, 0.11].flatMap((x) => [...stack([[0.05, 0.36, '#cf6339'], [0.055, 0.015, '#fef3c7'], [0.042, 0.1, '#c2562f']], x, 0.09), pyramid(0.044, 0.24, x, 0.505, 0.09, '#94a3b8'), ...cross(x, 0.73, 0.09, 0.05, WHITE)]),
  ...palms(6, 0.36),
]
const hongKong = () => {
  const tri = (h: number, turn: number) => paint(new CylinderGeometry(0.095, 0.095, h, 3).scale(1, 1, 0.8).rotateY(turn).translate(Math.sin(turn) * 0.05, 0.03 + h / 2, -0.12 + Math.cos(turn) * 0.05), turn % Math.PI ? '#7fb3d0' : '#a5cfe3')
  return [
    ...island(SEA), box(0.62, 0.02, 0.22, 0, 0.03, -0.13, PLAZA), tri(0.8, 0), tri(0.62, Math.PI / 2), tri(0.48, Math.PI), tri(0.34, -Math.PI / 2), ...[-0.02, 0.03].map((x) => tube(0.003, 0.005, 0.16, x, 0.82, -0.07, WHITE, 6)),
    ...[[-0.25, 0.4], [-0.17, 0.3], [0.19, 0.46], [0.27, 0.32]].map(([x, h], i) => box(0.065, h, 0.07, x, 0.05, -0.14, i % 2 ? '#94a3b8' : '#cbd5e1')),
    box(0.26, 0.035, 0.07, 0, 0.032, 0.2, '#78350f'), ...[[-0.08, 0.2], [0.02, 0.27], [0.1, 0.16]].flatMap(([x, h]) => [box(0.006, h + 0.03, 0.006, x, 0.06, 0.2, '#451a03'), box(0.075, h * 0.8, 0.007, x + 0.01, 0.085, 0.2, '#dc2626')]),
  ]
}
const lima = () => [
  ...island(PLAZA), box(0.5, 0.03, 0.34, 0, 0.03, -0.05, '#d6c7a1'), box(0.3, 0.2, 0.26, 0, 0.06, -0.07, '#f5d98b'), box(0.13, 0.26, 0.03, 0, 0.06, 0.07, '#e7dcc3'), box(0.05, 0.11, 0.035, 0, 0.06, 0.072, '#78350f'),
  ...[-0.18, 0.18].flatMap((x) => [...stack([[0.06, 0.26, '#f5d98b'], [0.066, 0.02, WHITE], [0.05, 0.13, '#f9e3a4'], [0.055, 0.016, WHITE], [0.036, 0.06, '#64748b']], x, 0.02, 0.06), spire(0.03, 0.14, x, 0.546, 0.02, '#475569')]),
  tube(0.045, 0.055, 0.03, 0, 0.03, 0.25, '#94a3b8'), tube(0.008, 0.014, 0.09, 0, 0.06, 0.25, '#94a3b8', 8), tube(0.035, 0.012, 0.014, 0, 0.12, 0.25, '#7dd3fc'), ...palms(7, 0.37),
]
const madrid = () => [
  ...island(GRASS), box(0.72, 0.02, 0.24, 0, 0.03, 0, '#cbd5e1'), ...[-0.3, -0.18, -0.065, 0.065, 0.18, 0.3].map((x) => box(0.055, 0.23, 0.11, x, 0.05, 0, '#e2e8f0')),
  box(0.66, 0.06, 0.12, 0, 0.28, 0, '#e2e8f0'), box(0.7, 0.02, 0.14, 0, 0.34, 0, STONE), box(0.23, 0.11, 0.11, 0, 0.36, 0, '#e2e8f0'), hip(0.26, 0.05, 0.13, 0, 0.47, 0, STONE), ...cross(0, 0.5, 0, 0.055, '#94a3b8'),
  ...[-0.24, -0.16, 0.16, 0.24].map((x) => ball(0.022, x, 0.378, 0, WHITE)), ...ringOf(16, 0.3, (x, z, i) => (Math.abs(z) > 0.17 ? [ball(0.017, x, 0.045, z, i % 2 ? '#dc2626' : '#facc15')] : [])), ...trees(6, '#4d7c0f', 0.37),
]
const male = () => {
  const hut = (x: number, z: number) => [
    ...[-1, 1].flatMap((a) => [-1, 1].map((b) => tube(0.005, 0.005, 0.07, x + a * 0.045, 0.02, z + b * 0.045, '#78350f', 5))), box(0.14, 0.012, 0.14, x, 0.085, z, '#a16207'), box(0.1, 0.07, 0.1, x, 0.095, z, '#fde8c4'), hip(0.16, 0.12, 0.16, x, 0.16, z, '#a3763d'),
  ]
  return [
    ...island('#22b8cf'), dome(0.17, -0.17, 0.02, -0.12, '#f5e3b3', 0.28), box(0.5, 0.012, 0.035, 0.11, 0.085, 0.02, '#a16207'), ...hut(0.08, 0.16), ...hut(0.28, 0.14), ...hut(0.1, -0.13), ...hut(0.29, -0.12),
    ...[[-0.21, -0.17, 0.3], [-0.12, -0.07, 0.24], [-0.24, -0.05, 0.2]].flatMap(([x, z, h]) => [tube(0.008, 0.013, h, x, 0.05, z, '#92400e', 6), cone(0.09, 0.05, x, 0.04 + h, z, '#16a34a', 7)]), ...boat(-0.16, 0.24, '#f97316', 0.5),
  ]
}
const manila = () => [
  ...island(GRASS), ...stack([[0.1, 0.03, STONE], [0.075, 0.05, '#a8a29e']], 0, -0.19), paint(new CylinderGeometry(0.016, 0.036, 0.42, 4).rotateY(Math.PI / 4).translate(0, 0.32, -0.19), '#d6d3d1'), ball(0.018, 0, 0.545, -0.19, GOLD),
  box(0.42, 0.09, 0.15, 0.03, 0.09, 0.12, '#dc2626'), box(0.42, 0.025, 0.156, 0.03, 0.125, 0.12, GOLD), ...[-0.13, -0.05, 0.03, 0.11, 0.19].flatMap((x) => [0.05, 0.19].map((z) => box(0.012, 0.08, 0.01, x, 0.18, z, '#e2e8f0'))),
  box(0.42, 0.025, 0.17, 0.03, 0.26, 0.12, '#2563eb'), box(0.3, 0.02, 0.12, 0.05, 0.285, 0.12, '#facc15'), box(0.11, 0.07, 0.12, -0.23, 0.09, 0.12, '#e2e8f0'), box(0.012, 0.05, 0.1, -0.29, 0.095, 0.12, '#64748b'),
  ...[-0.22, 0.15].flatMap((x) => [0.05, 0.19].map((z) => paint(new CylinderGeometry(0.045, 0.045, 0.03, 14).rotateX(Math.PI / 2).translate(x, 0.075, z), '#1c1917'))), ...palms(6, 0.37),
]
const mumbai = () => [
  ...island(SEA), box(0.6, 0.03, 0.34, 0, 0.03, 0, '#c9b283'), ...[-1, 1].flatMap((s) => [box(0.12, 0.29, 0.17, s * 0.115, 0.06, 0, '#d9b36c'), box(0.09, 0.22, 0.15, s * 0.22, 0.06, 0, '#cfa65b')]), box(0.36, 0.09, 0.17, 0, 0.33, 0, '#d9b36c'), box(0.38, 0.016, 0.19, 0, 0.42, 0, '#b98a4a'),
  dome(0.1, 0, 0.43, 0, '#cfa65b', 0.5), ...[-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [tube(0.024, 0.026, 0.13, a * 0.155, 0.43, b * 0.07, '#e2c07f', 8), dome(0.028, a * 0.155, 0.56, b * 0.07, '#b98a4a', 1.1)])), ...boat(-0.2, 0.28, '#dc2626', 0.2), ...boat(0.16, 0.31, '#facc15', -0.3),
]
const nairobi = () => {
  const acacia = (x: number, z: number, s: number) => [tube(0.007 * s, 0.011 * s, 0.13 * s, x, 0.03, z, '#78350f', 5), tube(0.05 * s, 0.09 * s, 0.03 * s, x, 0.03 + 0.12 * s, z, '#4d7c0f', 9)]
  return [
    ...island('#b7a24c'), tube(0.075, 0.075, 0.58, 0, 0.03, -0.06, '#d9a77a', 18), ...Array.from({ length: 9 }, (_, i) => tube(0.078, 0.078, 0.014, 0, 0.09 + i * 0.06, -0.06, '#8a5a3b', 18)),
    tube(0.115, 0.075, 0.05, 0, 0.61, -0.06, '#c08457', 18), tube(0.1, 0.115, 0.03, 0, 0.66, -0.06, '#e7c9a5', 18), tube(0.004, 0.012, 0.15, 0, 0.69, -0.06, WHITE, 6), cone(0.12, 0.17, 0.2, 0.03, -0.05, '#c08457', 9), ...acacia(-0.26, 0.05, 1.4), ...acacia(0.26, 0.2, 1.1), ...acacia(-0.2, -0.25, 1),
    ...[[-0.045, 0.2], [0.045, 0.2], [-0.045, 0.24], [0.045, 0.24]].map(([x, z]) => box(0.012, 0.12, 0.012, x, 0.03, z, '#eab308')), box(0.12, 0.055, 0.055, 0, 0.145, 0.22, '#eab308'), beam(new Vector3(0.05, 0.18, 0.22), new Vector3(0.1, 0.36, 0.22), 0.014, '#eab308'), box(0.055, 0.03, 0.03, 0.115, 0.35, 0.22, '#ca8a04'),
  ]
}
const santiago = () => [
  ...island(PLAZA), ...peak(0.18, 0.4, -0.18, -0.17, '#78716c'), ...peak(0.2, 0.5, 0.04, -0.21, '#6b7280', 0.4), ...peak(0.15, 0.36, 0.24, -0.14, '#78716c', 0.8),
  paint(new CylinderGeometry(0.052, 0.085, 0.8, 4).rotateY(Math.PI / 4).translate(0, 0.43, 0.08), '#8fc1dc'), ...stack([[0.034, 0.03, '#e2e8f0'], [0.02, 0.05, '#cbd5e1']], 0, 0.08, 0.83), ...[0.2, 0.4, 0.6].map((y) => box(0.12 - y * 0.055, 0.012, 0.12 - y * 0.055, 0, y, 0.08, '#e0f2fe')),
  ...ringOf(10, 0.3, (x, z, i) => (z > 0 ? [box(0.065, 0.1 + (i % 3) * 0.07, 0.065, x, 0.03, z, '#cbd5e1', i)] : [])), ...ringOf(9, 0.38, (x, z) => (z > 0 ? tree(x, z, 1, '#4d7c0f') : [])),
]
const saoPaulo = () => {
  const legs = [-1, 1].map((s) => beam(new Vector3(s * 0.17, 0.03, 0), new Vector3(-s * 0.13, 0.76, 0), 0.02, '#cbd5e1'))
  const cables = [-1, 1].flatMap((side) => Array.from({ length: 9 }, (_, i) => beam(new Vector3(-side * 0.05 - side * i * 0.009, 0.45 + i * 0.034, 0), new Vector3(side * 0.09, 0.19, side * (0.08 + i * 0.034)), 0.003, '#facc15')))
  const back = [-1, 1].flatMap((side) => Array.from({ length: 9 }, (_, i) => beam(new Vector3(-side * 0.05 - side * i * 0.009, 0.45 + i * 0.034, 0), new Vector3(side * 0.09, 0.19, -side * (0.08 + i * 0.034)), 0.003, '#facc15')))
  return [...island(PLAZA), box(0.13, 0.006, 0.78, 0, 0.029, 0, '#38bdf8', Math.PI / 2), ...legs, box(0.07, 0.022, 0.74, 0.085, 0.17, 0, '#e2e8f0'), box(0.07, 0.022, 0.74, -0.085, 0.17, 0, '#e2e8f0'), ...cables, ...back, ...ringOf(8, 0.32, (x, z, i) => (Math.abs(x) > 0.17 && Math.abs(z) > 0.1 ? [box(0.075, 0.16 + (i % 3) * 0.08, 0.075, x, 0.03, z, i % 2 ? '#94a3b8' : '#cbd5e1')] : []), 0.4)]
}
const stockholm = () => [
  ...island(SEA), box(0.56, 0.03, 0.36, 0, 0.03, -0.04, '#a8a29e'), box(0.36, 0.15, 0.24, 0.05, 0.06, -0.06, '#a8432a'), box(0.38, 0.03, 0.26, 0.05, 0.21, -0.06, '#4d9078'), box(0.17, 0.02, 0.12, 0.05, 0.235, -0.06, '#a8a29e'),
  ...stack([[0.062, 0.52, '#a8432a'], [0.066, 0.02, STONE], [0.044, 0.09, '#4d9078']], -0.19, 0.06, 0.06), dome(0.044, -0.19, 0.69, 0.06, '#4d9078', 1.2), tube(0.005, 0.008, 0.09, -0.19, 0.74, 0.06, GOLD, 6), ...[-0.028, 0, 0.028].map((x) => ball(0.014, -0.19 + x, 0.83 + (x ? 0 : 0.02), 0.06, GOLD)),
  ...[0, 0.07, 0.14, 0.21].map((x) => box(0.022, 0.07, 0.01, x - 0.05, 0.1, 0.063, '#1e293b')), ...boat(0.08, 0.27, WHITE, 0.1), ...boat(0.24, 0.2, '#2563eb', 0.6),
]
const telAviv = () => [
  ...island(SAND), tube(0.085, 0.085, 0.56, -0.15, 0.03, -0.05, '#a5c8dd', 24), paint(new CylinderGeometry(0.1, 0.1, 0.5, 3).translate(0.03, 0.28, -0.14), '#cfe4f0'), box(0.125, 0.44, 0.125, 0.17, 0.03, 0, '#8fb4cc'),
  ...Array.from({ length: 7 }, (_, i) => tube(0.087, 0.087, 0.01, -0.15, 0.09 + i * 0.068, -0.05, WHITE, 24)), ...Array.from({ length: 5 }, (_, i) => box(0.129, 0.01, 0.129, 0.17, 0.09 + i * 0.074, 0, WHITE)), box(0.5, 0.05, 0.2, 0, 0.03, -0.05, '#e2e8f0'),
  box(0.6, 0.006, 0.1, 0, 0.029, 0.3, '#38bdf8'), ...[-0.15, 0, 0.15].flatMap((x, i) => [tube(0.003, 0.003, 0.07, x, 0.03, 0.2, WHITE, 5), cone(0.045, 0.025, x, 0.09, 0.2, ['#ef4444', '#facc15', '#38bdf8'][i], 8)]), ...palms(5, 0.36),
]
const cebu = () => [
  ...island(GRASS), tube(0.24, 0.26, 0.04, 0, 0.03, 0, '#d6d3d1', 8), ...ringOf(8, 0.19, (x, z) => [tube(0.016, 0.018, 0.21, x, 0.07, z, STONE, 8)], Math.PI / 8), tube(0.22, 0.22, 0.025, 0, 0.28, 0, STONE, 8), cone(0.27, 0.17, 0, 0.3, 0, '#b4532a', 8), tube(0.06, 0.07, 0.05, 0, 0.42, 0, STONE, 8), cone(0.08, 0.08, 0, 0.47, 0, '#b4532a', 8), ...cross(0, 0.54, 0, 0.08, WHITE),
  ...cross(0, 0.07, 0, 0.19, '#78350f'), ...palms(8, 0.36),
]
const daNang = () => {
  const spine = Array.from({ length: 25 }, (_, i) => new Vector3(-0.37 + i * 0.0295, 0.17 + Math.abs(Math.sin((i / 24) * Math.PI * 3)) * 0.17, 0))
  const head = spine[24]
  return [
    ...island(SEA), box(0.8, 0.02, 0.15, 0, 0.13, 0, '#e2e8f0'), ...[-0.25, 0, 0.25].map((x) => box(0.035, 0.1, 0.12, x, 0.03, 0, '#94a3b8')), ...spine.slice(1).map((p, i) => beam(spine[i], p, 0.024, i % 2 ? '#f59e0b' : GOLD)), ...spine.filter((_, i) => i % 2).map((p) => cone(0.013, 0.045, p.x, p.y + 0.015, 0, '#ea580c', 4)),
    box(0.07, 0.055, 0.06, head.x + 0.02, head.y + 0.04, 0, GOLD), box(0.045, 0.02, 0.045, head.x + 0.065, head.y + 0.045, 0, '#f59e0b'), beam(head, new Vector3(head.x + 0.02, head.y + 0.06, 0), 0.026, GOLD), ...[-1, 1].flatMap((z) => [beam(new Vector3(head.x + 0.01, head.y + 0.09, z * 0.02), new Vector3(head.x - 0.05, head.y + 0.16, z * 0.045), 0.007, '#fde68a'), ball(0.01, head.x + 0.045, head.y + 0.095, z * 0.026, '#dc2626')]),
    ...boat(-0.12, 0.27, '#dc2626', 0.2), ...boat(0.15, 0.3, '#16a34a', -0.2),
  ]
}
const LETTERS: Record<string, string> = { H: '101101111101101', O: '111101101101111', L: '100100100100111', Y: '101101010010010', W: '101101101111101', D: '110101101101110' }
const losAngeles = () => [
  ...island(SAND), paint(new SphereGeometry(0.36, 16, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 1, 0.62).translate(0, 0.03, -0.12), '#8a7a45'), paint(new SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 0.8).translate(0.17, 0.03, -0.02), '#79703f'),
  ...[...'HOLLYWOOD'].flatMap((ch, n) => [...LETTERS[ch]].flatMap((on, i) => (on === '1' ? [box(0.0205, 0.0245, 0.016, -0.355 + n * 0.0825 + (i % 3) * 0.02, 0.33 - Math.floor(i / 3) * 0.024 + (n % 2) * 0.012, 0.135, WHITE)] : []))),
  ...Array.from({ length: 9 }, (_, n) => box(0.006, 0.2, 0.006, -0.335 + n * 0.0825, 0.05, 0.125, '#78716c')), ...ringOf(9, 0.36, (x, z) => (z > 0.12 ? [tube(0.005, 0.008, 0.15, x, 0.03, z, '#92400e', 5), cone(0.045, 0.025, x, 0.17, z, '#16a34a', 6)] : []), 0.2),
]
const melbourne = () => [
  ...island(PLAZA), box(0.6, 0.15, 0.15, -0.02, 0.03, -0.08, '#e5b04c'), box(0.62, 0.018, 0.17, -0.02, 0.18, -0.08, '#fef3c7'), ...Array.from({ length: 9 }, (_, i) => box(0.028, 0.06, 0.156, -0.27 + i * 0.062, 0.09, -0.08, '#7c2d12')),
  box(0.19, 0.24, 0.19, 0, 0.03, -0.05, '#eab95a'), box(0.09, 0.12, 0.2, 0, 0.03, -0.045, '#451a03'), box(0.2, 0.02, 0.2, 0, 0.27, -0.05, '#fef3c7'), tube(0.075, 0.08, 0.05, 0, 0.29, -0.05, '#e5b04c'), dome(0.085, 0, 0.34, -0.05, '#4d9078', 1.1), tube(0.018, 0.022, 0.05, 0, 0.425, -0.05, '#fef3c7', 8), spire(0.02, 0.06, 0, 0.475, -0.05, '#4d9078'),
  ...stack([[0.045, 0.32, '#e5b04c'], [0.05, 0.015, '#fef3c7']], 0.27, -0.08), dome(0.045, 0.27, 0.365, -0.08, '#4d9078', 1.2), box(0.66, 0.004, 0.012, 0, 0.03, 0.17, '#cbd5e1'), box(0.24, 0.075, 0.065, -0.06, 0.04, 0.18, '#15803d'), box(0.23, 0.03, 0.068, -0.06, 0.075, 0.18, '#fef3c7'), box(0.24, 0.014, 0.07, -0.06, 0.115, 0.18, '#a3a3a3'), ...trees(5, '#4d7c0f', 0.37),
]
const miami = () => [
  ...island(SAND), box(0.34, 0.3, 0.16, 0, 0.03, -0.1, '#f9a8d4'), box(0.22, 0.06, 0.15, 0, 0.33, -0.1, '#fbcfe8'), ...[0, 1, 2].flatMap((i) => [box(0.36, 0.014, 0.18, 0, 0.115 + i * 0.085, -0.1, WHITE), box(0.28, 0.035, 0.166, 0, 0.07 + i * 0.085, -0.1, '#0e7490')]),
  box(0.045, 0.52, 0.045, 0, 0.03, -0.005, '#5eead4'), box(0.02, 0.44, 0.05, 0, 0.15, -0.002, WHITE), ball(0.022, 0, 0.57, -0.005, '#f472b6'), box(0.13, 0.16, 0.13, -0.26, 0.03, -0.07, '#a7f3d0'), box(0.13, 0.2, 0.13, 0.26, 0.03, -0.07, '#fde68a'),
  box(0.6, 0.006, 0.09, 0, 0.029, 0.32, '#22b8cf'), box(0.09, 0.02, 0.09, 0.13, 0.075, 0.17, '#f97316'), ...[-1, 1].flatMap((a) => [-1, 1].map((b) => tube(0.004, 0.004, 0.05, 0.13 + a * 0.035, 0.03, 0.17 + b * 0.035, WHITE, 5))), box(0.065, 0.055, 0.065, 0.13, 0.095, 0.17, '#facc15'), hip(0.095, 0.035, 0.095, 0.13, 0.15, 0.17, '#0ea5e9'),
  ...[[-0.2, 0.14], [-0.08, 0.19], [0.27, 0.12]].flatMap(([x, z]) => [tube(0.006, 0.01, 0.2, x, 0.03, z, '#92400e', 5), cone(0.065, 0.035, x, 0.22, z, '#16a34a', 7)]),
]
const vancouver = () => [
  ...island(SEA), ...peak(0.17, 0.4, -0.15, -0.21, '#475569'), ...peak(0.18, 0.46, 0.1, -0.22, '#52627a', 0.5), ...ringOf(16, 0.35, (x, z) => (z < -0.02 ? pine(x, z, 0.03) : [])), box(0.64, 0.06, 0.2, 0, 0.03, 0.07, '#cbd5e1'), box(0.65, 0.015, 0.21, 0, 0.09, 0.07, '#64748b'),
  ...[-0.24, -0.12, 0, 0.12, 0.24].flatMap((x) => [cone(0.082, 0.21, x, 0.1, 0.07, WHITE, 4, Math.PI / 4), tube(0.003, 0.004, 0.06, x, 0.29, 0.07, '#94a3b8', 5)]), box(0.05, 0.03, 0.004, 0.33, 0.2, 0.12, '#dc2626'), tube(0.003, 0.003, 0.15, 0.305, 0.09, 0.12, WHITE, 5), ...boat(-0.05, 0.28, '#dc2626', 0.1),
]
const honolulu = () => [
  ...island('#22b8cf'), dome(0.27, -0.06, 0.02, -0.1, '#f5e3b3', 0.12), paint(new CylinderGeometry(0.17, 0.27, 0.27, 11, 1, true).scale(1.15, 1, 0.75).translate(-0.04, 0.165, -0.13), '#6b8e4e'), paint(new CylinderGeometry(0.17, 0.05, 0.12, 11, 1, true).scale(1.15, 1, 0.75).translate(-0.04, 0.24, -0.13), '#8a9a5b'), cone(0.08, 0.13, 0.1, 0.24, -0.15, '#6b8e4e', 6),
  ...[['#f97316', -0.12], ['#facc15', -0.03], ['#ec4899', 0.06]].map(([c, x]) => paint(new SphereGeometry(0.15, 9, 8).scale(0.24, 1, 0.07).translate(Number(x), 0.19, 0.17), String(c))),
  ...[[0.2, 0.08, 0.3], [0.28, 0, 0.22], [-0.25, 0.1, 0.26]].flatMap(([x, z, h]) => [tube(0.007, 0.012, h, x, 0.03, z, '#92400e', 6), cone(0.08, 0.045, x, 0.02 + h, z, '#16a34a', 7)]), paint(new TorusGeometry(0.075, 0.022, 6, 14, Math.PI * 1.25).rotateY(0.5).translate(0.21, 0.06, 0.24), '#e0f7fa'),
]
const ibiza = () => [
  ...island('#1497b8'), tube(0.27, 0.33, 0.13, 0, 0.03, 0, '#c9a878', 9), tube(0.285, 0.275, 0.02, 0, 0.16, 0, '#b08d57', 9),
  ...ringOf(9, 0.2, (x, z, i) => [box(0.095, 0.09 + (i % 3) * 0.035, 0.085, x, 0.17, z, i % 4 === 3 ? '#fde8c4' : WHITE, i), box(0.02, 0.03, 0.09, x, 0.2, z, '#2563eb', i)]), tube(0.13, 0.17, 0.12, 0, 0.17, 0, '#c9a878', 9),
  box(0.17, 0.1, 0.09, 0.02, 0.29, 0, '#efe0bf'), ...stack([[0.034, 0.24, '#efe0bf'], [0.038, 0.012, '#b08d57'], [0.024, 0.05, '#efe0bf']], -0.07, 0, 0.29), pyramid(0.026, 0.06, -0.07, 0.592, 0, '#b4532a'), ...boat(0.05, 0.37, WHITE, 0.1), ...ringOf(6, 0.36, (x, z) => (z < 0.2 ? tree(x, z, 1, '#166534') : [])),
]
const phuket = () => {
  const karst = (x: number, z: number, h: number, r0: number) => [tube(r0 * 1.15, r0 * 0.62, h * 0.55, x, 0.02, z, '#a8a29e', 8), tube(r0 * 0.85, r0 * 1.15, h * 0.35, x, 0.02 + h * 0.55, z, '#8f8a83', 8), dome(r0 * 0.95, x, 0.02 + h * 0.86, z, '#3f7d3a', 0.8), ball(r0 * 0.45, x + r0 * 0.7, 0.02 + h * 0.62, z + r0 * 0.4, '#4d8a46')]
  return [
    ...island('#0fa3a3'), ...karst(0, -0.08, 0.6, 0.095), ...karst(-0.23, -0.12, 0.36, 0.09), ...karst(0.23, -0.1, 0.44, 0.085), box(0.32, 0.028, 0.055, 0, 0.032, 0.2, '#92400e'), beam(new Vector3(0.15, 0.045, 0.2), new Vector3(0.24, 0.17, 0.2), 0.012, '#92400e'), beam(new Vector3(-0.15, 0.045, 0.2), new Vector3(-0.2, 0.1, 0.2), 0.012, '#92400e'),
    ...[['#ec4899', 0.2], ['#facc15', 0.212], ['#22c55e', 0.224]].map(([c, x], i) => box(0.026, 0.02, 0.03, Number(x), 0.1 + i * 0.018, 0.2, String(c))), box(0.15, 0.012, 0.07, -0.02, 0.13, 0.2, '#2563eb'), ...[-0.08, 0.04].flatMap((x) => [0.175, 0.225].map((z) => box(0.006, 0.08, 0.006, x, 0.055, z, '#fef3c7'))), dome(0.12, -0.2, 0.015, 0.1, '#f5e3b3', 0.2),
  ]
}
const suwon = () => {
  const roof = (w: number, y: number) => [box(w * 1.06, 0.014, w * 0.56, 0, y, -0.03, '#15803d'), hip(w * 1.16, 0.085, w * 0.62, 0, y + 0.012, -0.03, '#374151'), box(w * 0.5, 0.022, 0.022, 0, y + 0.06, -0.03, '#1f2937')]
  return [
    ...island(GRASS), ...archGate(0.4, 0.27, 0.22, '#a8a29e', '#d6d3d1').map((g) => g.translate(0, 0, -0.03)), box(0.34, 0.09, 0.15, 0, 0.32, -0.03, '#b91c1c'), ...roof(0.4, 0.4), box(0.25, 0.07, 0.11, 0, 0.47, -0.03, '#b91c1c'), ...roof(0.31, 0.535),
    ...Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * Math.PI; return a > 1.3 && a < 1.85 ? [] : [box(0.075, 0.13, 0.035, Math.cos(a) * 0.21, 0.03, 0.08 + Math.sin(a) * 0.17, '#bfb8ae', Math.PI / 2 - a), box(0.03, 0.025, 0.036, Math.cos(a) * 0.21, 0.16, 0.08 + Math.sin(a) * 0.17, '#8f8a83', Math.PI / 2 - a)] }).flat(),
    ...[-1, 1].map((s) => box(0.16, 0.13, 0.05, s * 0.28, 0.03, -0.05, '#bfb8ae')), ...[-0.12, 0.12].flatMap((x, i) => [tube(0.003, 0.003, 0.14, x, 0.18, 0.2, '#78350f', 5), box(0.045, 0.045, 0.004, x + 0.024, 0.27, 0.2, i ? '#2563eb' : '#facc15')]), ...ringOf(9, 0.36, (x, z) => (z < 0.1 && Math.abs(x) < 0.33 ? pine(x, z, 0.03) : [])),
  ]
}
const tulum = () => [
  ...island('#22b8cf'), paint(new CylinderGeometry(0.3, 0.33, 0.17, 9).scale(1.05, 1, 0.72).translate(0, 0.115, -0.09), '#b9ad93'), paint(new CylinderGeometry(0.298, 0.3, 0.014, 9).scale(1.05, 1, 0.72).translate(0, 0.205, -0.09), '#65a30d'),
  ...stack([[0.13, 0.05, '#cfc4a5'], [0.11, 0.05, '#e0d6ba'], [0.09, 0.05, '#cfc4a5']], 0, -0.09, 0.21), box(0.15, 0.1, 0.11, 0, 0.36, -0.09, '#e0d6ba'), box(0.17, 0.02, 0.13, 0, 0.46, -0.09, '#cfc4a5'), ...[-0.045, 0, 0.045].map((x) => box(0.022, 0.06, 0.113, x, 0.36, -0.088, '#44403c')), paint(new BoxGeometry(0.075, 0.012, 0.24).rotateX(0.78).translate(0, 0.285, 0.06), '#f1e9d2'),
  ...[-0.21, 0.21].flatMap((x) => [box(0.09, 0.07, 0.08, x, 0.21, -0.1, '#d6cbad'), box(0.1, 0.014, 0.09, x, 0.28, -0.1, '#cfc4a5')]), dome(0.2, 0.02, 0.015, 0.21, '#f5e3b3', 0.12), ...[[-0.17, 0.2, 0.17], [0.19, 0.19, 0.2]].flatMap(([x, z, h]) => [tube(0.006, 0.01, h, x, 0.03, z, '#92400e', 5), cone(0.065, 0.035, x, 0.02 + h, z, '#16a34a', 7)]),
]

/** 랜드마크가 있는 도시(처음부터 있던 도시 70곳 모두). 앞에 있을수록 먼저 보이고, far는 지구본에서도, mid는 나라 크기부터, near는 더 가까이서 보임 */
const MODELS = {
  far: {
    paris, seoul, 'new york': newYork, cairo, tokyo, 'rio de janeiro': rio, sydney, dubai, moscow, 'cape town': capeTown, 'san francisco': sanFrancisco, delhi, singapore, 'mexico city': mexicoCity, london, beijing,
  },
  mid: {
    rome, istanbul, bangkok, barcelona, shanghai, taipei, 'kuala lumpur': kualaLumpur, athens, berlin, toronto, 'buenos aires': buenosAires, casablanca, reykjavik, bali, auckland, riyadh, chicago, seattle, amsterdam, cancun,
    'hong kong': hongKong, mumbai, nairobi, 'los angeles': losAngeles, honolulu, 'sao paulo': saoPaulo, lima, bogota, santiago, madrid, stockholm, 'ho chi minh': hoChiMinh, manila, 'tel aviv': telAviv, almaty, male, miami, vancouver, melbourne,
  },
  near: { kyoto, lisbon, venice, vienna, prague, zurich, santorini, 'chiang mai': chiangMai, jeju, 'da nang': daNang, cebu, phuket, suwon, tulum, ibiza },
}
const MIN_ZOOM = { far: 0, mid: 2.4, near: 4 }

export interface LandmarkModel { key: string; minZoom: number; build: () => BufferGeometry }
export const LANDMARKS: LandmarkModel[] = (['far', 'mid', 'near'] as const).flatMap((tier) =>
  Object.entries(MODELS[tier]).map(([key, parts]: [string, () => Part[]]) => ({
    key,
    minZoom: MIN_ZOOM[tier],
    build: () => {
      const list = parts()
      const merged = mergeGeometries(list)
      list.forEach((p) => p.dispose())
      return merged
    },
  }))
)
/** 도시 이름('Seoul, South Korea', 'Suwon (팔달구, Gyeonggi)') → 랜드마크 열쇠 */
export const landmarkKey = (cityName: string) => cityName.toLowerCase().split(/[,(]/)[0].trim()
