// 도시 검색 자동완성용 사전(public/places.json)과 글자별 추가 사전(public/places-*.json, 맨 아래)을 GeoNames 자료로 만든다. 받은 원본은 커밋하지 않음
//   curl -O https://download.geonames.org/export/dump/cities15000.zip && unzip cities15000.zip
//   curl -O https://download.geonames.org/export/dump/admin1CodesASCII.txt
//   curl -O https://download.geonames.org/export/dump/KR.zip && unzip KR.zip KR.txt
//   curl -O https://download.geonames.org/export/dump/cities500.zip && unzip cities500.zip
//   node scripts/build-places.mjs cities15000.txt admin1CodesASCII.txt KR.txt cities500.txt
// GeoNames(https://www.geonames.org/) CC BY 4.0 — 지도 ⓘ에 출처 표시
//
// 모양: 칸마다 배열 하나(같은 칸끼리 모아야 gzip이 잘 줄어듦), i번째 장소 = 각 배열의 i번째, 인구 많은 순
//   { regions: [[나라 코드, 행정구역]…], id: [geonameid…], name: [이름…], region: [regions 번호…], lat: [위도×10…], lng: [경도×10…], terms: [[다른 검색어…]…] }
// 행정구역은 같은 나라에 같은 이름이 있을 때만(목록에서 구분용). 좌표는 소수 한 자리(약 10km, 등록 도시와 겹침 판정용)
// 시간대·통화·저장 이름은 고를 때 Open-Meteo /get?id=로 받으므로(Enter 검색과 같은 이름 = 같은 채팅방) 넣지 않는다
import { readFileSync, writeFileSync } from 'node:fs'

// 한국 노마드가 부르는 이름. cities15000에 있으면 id와 검색어만, 없으면(인구 1.5만 미만·섬) GeoNames 행 값을 옮겨 적음.
// 2026-12-28 GeoNames 나라별 덤프(ID·TH·PH·MY·PT·ES·IN·EG.txt)와 Open-Meteo /v1/get?id=의 좌표가 같음을 확인했고,
// 같은 이름이 여럿이면 Open-Meteo Enter 검색이 먼저 보여 주는 것(같은 채팅방)을 골랐다
const NICKNAMES = [
  { id: 1650534, name: 'Bali', cc: 'ID', lat: -8.33333, lng: 115, pop: 4225384, terms: ['발리'] }, // 섬(ISL)
  { id: 7302529, name: 'Canggu', cc: 'ID', lat: -8.64009, lng: 115.14011, pop: 0, terms: ['창구', '짱구'] }, // 발리의 창구 (같은 이름 6곳)
  { id: 6693818, name: 'Seminyak', cc: 'ID', lat: -8.69206, lng: 115.16041, pop: 0, terms: ['스미냑', '세미냑'] },
  { id: 7838713, name: 'Gili Trawangan', cc: 'ID', lat: -8.34897, lng: 116.037, pop: 1500, terms: ['길리 트라왕안'] },
  { id: 7869837, name: 'Lombok Island', cc: 'ID', lat: -8.67697, lng: 116.33286, pop: 3311044, terms: ['롬복'] },
  { id: 1607830, name: 'Koh Phangan', cc: 'TH', lat: 9.74512, lng: 100.02489, pop: 10094, terms: ['코팡안', '꼬팡안', '팡안', 'Ko Phangan', 'Phangan'] }, // 섬
  { id: 6698659, name: 'Koh Tao', cc: 'TH', lat: 10.09808, lng: 99.83809, pop: 1382, terms: ['코따오', '꼬따오', '코타오', 'Ko Tao'] },
  { id: 1152670, name: 'Ko Lanta', cc: 'TH', lat: 7.53362, lng: 99.08647, pop: 6090, terms: ['코란타', '꼬란따', '란타', 'Koh Lanta'] },
  { id: 1151601, name: 'Pai', cc: 'TH', lat: 19.36168, lng: 98.43973, pop: 2284, terms: ['빠이'] },
  { id: 1120400, name: 'Ao Nang', cc: 'TH', lat: 8.0509, lng: 98.81567, pop: 0, terms: ['아오낭'] },
  { id: 7302402, name: 'Boracay Island', cc: 'PH', lat: 11.98013, lng: 121.91932, pop: 2300, terms: ['보라카이'] },
  { id: 1686882, name: 'Siargao Island', cc: 'PH', lat: 9.87083, lng: 126.05111, pop: 0, terms: ['시아르가오', '시아가오'] },
  { id: 1222461, name: 'Langkawi Islands', cc: 'MY', lat: 6.34567, lng: 99.86349, pop: 0, terms: ['랑카위'] },
  { id: 2266877, name: 'Madeira Islands', cc: 'PT', lat: 32.65871, lng: -16.92183, pop: 289000, terms: ['마데이라'] },
  { id: 2510529, name: 'Tenerife', cc: 'ES', lat: 28.32977, lng: -16.5097, pop: 906854, terms: ['테네리페'] },
  { id: 1271157, name: 'Goa', cc: 'IN', lat: 15.33333, lng: 74.08333, pop: 1458545, terms: ['고아'] }, // 주(ADM1)
  { id: 358245, name: 'Dahab', cc: 'EG', lat: 28.48208, lng: 34.49505, pop: 8000, terms: ['다합'] },
  { id: 1566083, terms: ['사이공', 'Saigon'] },
  { id: 1622846, terms: ['우붓'] },
  { id: 1639002, terms: ['꾸따', '쿠타'] },
  { id: 1152633, terms: ['크라비'] },
  { id: 1154689, terms: ['코사무이', '꼬사무이', '사무이', 'Koh Samui', 'Samui'] },
  { id: 1584071, terms: ['달랏'] },
  { id: 12253704, terms: ['푸꾸옥'] }, // 8531735(이름 Phu Quoc)는 Open-Meteo가 Koh Trol로 줌
  { id: 1572151, terms: ['나짱'] },
  { id: 1655087, terms: ['방비엥'] },
  { id: 1735106, terms: ['페낭', 'Penang'] },
  { id: 1734759, terms: ['말라카', 'Melaka'] },
  { id: 1621177, terms: ['족자카르타', '족자', 'Jogja', 'Jogjakarta'] },
  { id: 2515270, terms: ['라스팔마스'] },
  { id: 2735943, terms: ['포르투'] },
  { id: 3674962, terms: ['메데진'] },
  { id: 3515040, terms: ['툴룸'] },
  { id: 3201047, terms: ['두브로브니크'] },
  // 한국 도시인데 한글 이름이 없거나 cities15000에 없던 곳 (지도에서 눌러 여는 곳과 같은 id). 나머지 시·군은 아래에서 KR.txt로 채움
  { id: 6621166, terms: ['서귀포', '서귀포시'] },
  { id: 1840379, terms: ['남원', '남원시'] },
  { id: 1845020, terms: ['통영', '통영시'] },
  { id: 1840982, terms: ['무안', '무안군'] },
  { id: 1838722, terms: ['부안', '부안군'] },
  { id: 10914977, name: 'Yongin-si', cc: 'KR', lat: 37.3, lng: 127.08, pop: 1076369, terms: ['용인', '용인시'] },
  { id: 1897155, name: 'Pocheon-si', cc: 'KR', lat: 37.89444, lng: 127.19917, pop: 141825, terms: ['포천', '포천시'] },
  { id: 1846278, name: 'Jecheon', cc: 'KR', lat: 37.13611, lng: 128.21194, pop: 137147, terms: ['제천', '제천시'] },
  { id: 1834309, name: 'Dongducheon-si', cc: 'KR', lat: 37.911, lng: 127.0568, pop: 87099, terms: ['동두천', '동두천시'] },
  { id: 1841909, name: 'Gwacheon', cc: 'KR', lat: 37.42889, lng: 126.98917, pop: 85397, terms: ['과천', '과천시'] },
]

const [citiesPath, admin1Path, koreaPath, smallPath] = process.argv.slice(2)
if (!citiesPath || !admin1Path || !koreaPath || !smallPath) {
  console.error('사용법: node scripts/build-places.mjs <cities15000.txt> <admin1CodesASCII.txt> <KR.txt> <cities500.txt>')
  process.exit(1)
}

const admin1 = new Map(readFileSync(admin1Path, 'utf8').split('\n').filter(Boolean).map((l) => l.split('\t').slice(0, 2)))
// 앱(utils/cityNames norm)과 같은 비교 모양: 악센트·대소문자·띄어쓰기 무시
const norm = (s) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[\s\-'’.·]/g, '')
// Enter 검색(useGeocoding isPlace)이 받는 장소만 — 다른 종류는 골라도 도시가 안 만들어짐
const isPlace = (code) => /^(PPL|ISL|ADM|PCL)/.test(code)

const places = []
for (const line of readFileSync(citiesPath, 'utf8').split('\n')) {
  const f = line.split('\t')
  if (f.length < 19 || !isPlace(f[7])) continue
  const [id, name, ascii, alternates, lat, lng] = f
  // 한글 이름 전부(서울·서울특별시·한양 …), 짧은 것부터 — 첫 번째로 맞는 이름을 목록에 보여 줌. '초안:멘타갑' 같은 편집 흔적은 뺌
  const ko = [...new Set(alternates.split(',').filter((a) => /[가-힣]/.test(a) && !a.includes(':')))].sort((a, b) => a.length - b.length)
  places.push({
    id: Number(id), name, cc: f[8], admin1: admin1.get(`${f[8]}.${f[10]}`) ?? '', lat: Number(lat), lng: Number(lng), pop: Number(f[14]),
    // Łódź처럼 악센트를 빼도 ASCII가 안 되는 이름은 ASCII 이름(Lodz)으로도 찾게
    terms: [...(norm(ascii) !== norm(name) ? [ascii] : []), ...ko],
  })
}
for (const n of NICKNAMES) {
  const found = places.find((p) => p.id === n.id)
  if (found) found.terms.push(...n.terms.filter((t) => !found.terms.includes(t)))
  else if (n.name) places.push({ admin1: '', ...n })
  else throw new Error(`별명 대상 ${n.id}가 cities15000에 없음 — 행 값을 적어 넣을 것`)
}
// 한국 시·군(ADM2) 중 한글로 못 찾는 곳: 사천·김제·영천처럼 cities15000에 없거나 일본식 이름(Eisen)만 있음 (2026-12-31, Open-Meteo /get이 모두 받음을 확인)
for (const line of readFileSync(koreaPath, 'utf8').split('\n')) {
  const f = line.split('\t')
  if (f[7] !== 'ADM2') continue
  const full = f[3].split(',').find((a) => /^[가-힣]+[시군]$/.test(a))
  if (!full) continue
  const [short, lat, lng] = [full.slice(0, -1), Number(f[4]), Number(f[5])]
  const near = (p) => p.cc === 'KR' && Math.abs(p.lat - lat) < 0.35 && Math.abs(p.lng - lng) < 0.35
  if (places.some((p) => near(p) && p.terms.some((t) => t.startsWith(short)))) continue
  places.push({ id: Number(f[0]), name: f[1], cc: 'KR', admin1: '', lat, lng, pop: Number(f[14]), terms: [short, full] })
}
places.sort((a, b) => b.pop - a.pop || a.id - b.id)

// GeoNames에 한글 이름이 없는 외국 도시(후쿠시마·후쿠이 등 약 2만 8천 곳)는 Wikidata의 한글 이름으로 (CC0, GeoNames 번호 P1566으로 이음)
const nameless = places.filter((p) => p.cc !== 'KR' && !p.terms.some((t) => /[가-힣]/.test(t)))
const byId = new Map(nameless.map((p) => [String(p.id), p]))
for (let i = 0; i < nameless.length; i += 1500) {
  const ids = nameless.slice(i, i + 1500).map((p) => `"${p.id}"`).join(' ')
  const query = `SELECT ?g ?l WHERE { VALUES ?g { ${ids} } ?i wdt:P1566 ?g . ?i rdfs:label ?l . FILTER(LANG(?l)="ko") } ORDER BY ?g ?l`
  const res = await fetch('https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'places-build/1.0' }, body: new URLSearchParams({ query }) })
  if (!res.ok) throw new Error(`Wikidata ${res.status}`) // 일부만 채운 사전을 쓰지 않게 멈춤
  for (const { g, l } of (await res.json()).results.bindings) if (/^[가-힣0-9 ·-]+$/.test(l.value)) byId.get(g.value).terms.push(l.value)
}

// 모양대로 파일에 씀. adminOf: 장소의 행정구역 글자
function write(file, places, adminOf) {
  const regions = []
  const regionIndex = new Map()
  const region = (p) => {
    const key = `${p.cc}\t${adminOf(p)}`
    if (!regionIndex.has(key)) regionIndex.set(key, regions.push(key.split('\t')) - 1)
    return regionIndex.get(key)
  }
  const column = (f) => places.map(f)
  const data = {
    id: column((p) => p.id), name: column((p) => p.name), region: column(region),
    lat: column((p) => Math.round(p.lat * 10)), lng: column((p) => Math.round(p.lng * 10)), terms: column((p) => p.terms),
  }
  const out = new URL(`../public/${file}`, import.meta.url)
  writeFileSync(out, JSON.stringify({ regions, ...data }))
  console.error(`${places.length} places → ${out.pathname}`)
}

const sameName = new Map()
for (const p of places) sameName.set(`${p.cc}\t${p.name}`, (sameName.get(`${p.cc}\t${p.name}`) ?? 0) + 1)
write('places.json', places, (p) => (sameName.get(`${p.cc}\t${p.name}`) > 1 ? p.admin1 : ''))

// ---- 글자별 추가 사전: 그 글자로 검색할 때만 받음 (utils/places SCRIPTS와 같은 이름). places.json에도 있는 곳은 그 글자의 주소·이름으로 바뀜 ----
const known = new Map(places.map((p) => [p.id, p]))
const pop = (a, b) => b.pop - a.pop || a.level - b.level || a.id - b.id

// 한글: 한국의 시·군·구·읍·면·동·리 (마을 이름만 있는 곳·관공서는 뺌). 행정구역은 '경기도 > 성남시 > 중원구'
const kr = readFileSync(koreaPath, 'utf8').split('\n').map((l) => l.split('\t')).filter((f) => f.length > 14)
const hangul = (f) => f[3].split(',').filter((a) => /^[가-힣0-9]+$/.test(a))
const fullName = (f, suffix) => hangul(f).filter((a) => suffix.test(a)).sort((a, b) => b.length - a.length)[0]
const areas = new Map()
for (const f of kr) {
  const depth = /^ADM([123])$/.exec(f[7])?.[1]
  const name = depth && fullName(f, /[도시군구읍면동]$/)
  if (name) areas.set(f.slice(10, 10 + Number(depth)).join('.'), name)
}
const chain = (f) => [areas.get(f[10]), areas.get(`${f[10]}.${f[11]}`), areas.get(`${f[10]}.${f[11]}.${f[12]}`)]
const korea = new Map()
for (const f of kr) {
  const p = known.get(Number(f[0]))
  if (p) korea.set(p.id, { ...p, level: 0, admin1: [...new Set(chain(f).slice(0, 2))].filter((a) => a && !p.terms.some((t) => a === t || a.replace(/[시군]$/, '') === t)).join(' > ') })
}
for (const f of kr) {
  if (!/^(ADM[1-4]|PPL[AX]?\d?)$/.test(f[7])) continue
  const full = fullName(f, /[도시군구읍면동리]$/)
  if (!full || full.length < 2 || (f[7].startsWith('PPL') && !/[구읍면동리]$/.test(full))) continue
  const [id, lat, lng] = [Number(f[0]), Number(f[4]), Number(f[5])]
  const short = /[시군구]$/.test(full) && full.length > 2 ? full.replace(/(특별자치|특별|광역)?[시군구]$/, '') : full
  const near = (p) => p.cc === 'KR' && Math.abs(p.lat - lat) < 0.35 && Math.abs(p.lng - lng) < 0.35
  if (known.has(id) || (/[시군]$/.test(full) && places.some((p) => near(p) && p.terms.some((t) => t.startsWith(short))))) continue
  // 역삼동이 '강남구 > 역삼1동' 아래처럼 행정동에 든 것은 구까지만
  const admin = chain(f).filter((a, i) => a && a !== full && !(i === 2 && /동$/.test(a)))
  const key = `${full} ${admin.join(' > ')}`
  const place = { id, name: f[1], cc: 'KR', admin1: [...new Set(admin)].join(' > '), lat, lng, pop: Number(f[14]), level: Number(/ADM(\d)/.exec(f[7])?.[1] ?? 5), terms: [...new Set([full, short, ...hangul(f)])] }
  if (!korea.has(key) || pop(place, korea.get(key)) < 0) korea.set(key, place)
}
write('places-ko.json', [...korea.values()].sort(pop), (p) => p.admin1)

// 그 밖의 글자: 인구 500명 이상인 곳 가운데 그 글자로 된 이름이 있는 곳. 받는 크기 때문에 큰 사전(2만 곳 넘음)은 5000명 이상만 (압축 뒤 1.0~2.0MB → 0.5~0.8MB)
const OTHER_SCRIPTS = { han: 'Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana', thai: 'Script=Thai', cyrillic: 'Script=Cyrillic', arabic: 'Script=Arabic', greek: 'Script=Greek', hebrew: 'Script=Hebrew', devanagari: 'Script=Devanagari' }
const small = readFileSync(smallPath, 'utf8').split('\n').map((l) => l.split('\t')).filter((f) => f.length > 14 && isPlace(f[7]))
for (const [script, property] of Object.entries(OTHER_SCRIPTS)) {
  const has = new RegExp(`[\\p{${property}}]`, 'u')
  const list = small.flatMap((f) => {
    const terms = [...new Set(f[3].split(',').filter((a) => has.test(a) && !a.includes(':')))].sort((a, b) => a.length - b.length)
    return terms.length ? [{ id: Number(f[0]), name: f[1], cc: f[8], admin1: admin1.get(`${f[8]}.${f[10]}`) ?? '', lat: Number(f[4]), lng: Number(f[5]), pop: Number(f[14]), level: 0, terms }] : []
  })
  write(`places-${script}.json`, list.filter((p) => list.length <= 20000 || p.pop >= 5000).sort(pop), (p) => p.admin1)
}
