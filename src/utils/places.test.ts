import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nearestPlaces, parsePlaces, scriptOf, suggestPlaces, type Place } from './places'

// scripts/build-places.mjs가 만드는 모양 (칸마다 배열, 인구 많은 순)
const DATA = {
  regions: [['KR', ''], ['BR', ''], ['FR', ''], ['US', 'Texas'], ['PL', ''], ['ID', '']],
  id: [1835848, 3448439, 2988507, 4717560, 3093133, 7302529, 1838524],
  name: ['Seoul', 'São Paulo', 'Paris', 'Paris', 'Łódź', 'Canggu', 'Busan'],
  region: [0, 1, 2, 3, 4, 5, 0],
  lat: [376, -235, 489, 337, 518, -86, 351],
  lng: [1270, -466, 23, -956, 195, 1151, 1290],
  terms: [['경성', '서울', '한양', '서울시', '서울특별시'], ['상파울루'], ['파리'], [], ['Lodz', '우치'], ['창구', '짱구'], ['부산']],
}
const places = () => parsePlaces(DATA)
const ids = (s: { place: Place }[]) => s.map((x) => x.place.id)

describe('suggestPlaces (도시 사전 자동완성)', () => {
  it('한글 이름으로 찾고, 목록에는 맞은 이름(가장 짧은 것)을 보여 준다', () => {
    const [seoul] = suggestPlaces(places(), '서울')
    expect(seoul.place).toMatchObject({ id: 1835848, name: 'Seoul', countryCode: 'KR', lat: 37.6, lng: 127 })
    expect(seoul.label).toBe('서울')
    expect(suggestPlaces(places(), '한양')[0].label).toBe('한양') // 옛 이름도
  })

  it('영어는 대소문자 무시, 악센트·띄어쓰기 무시 (sao paulo → São Paulo), ASCII 이름(lodz → Łódź)', () => {
    expect(ids(suggestPlaces(places(), 'SEO'))).toEqual([1835848])
    const [sp] = suggestPlaces(places(), 'sao paulo')
    expect(sp).toMatchObject({ label: 'São Paulo', place: { id: 3448439 } })
    expect(ids(suggestPlaces(places(), 'saopau'))).toEqual([3448439])
    expect(suggestPlaces(places(), 'lodz')[0]).toMatchObject({ label: 'Lodz', place: { name: 'Łódź' } })
  })

  it('한글은 조합 중인 글자(서ㅇ)부터 맞는다', () => {
    expect(ids(suggestPlaces(places(), '서ㅇ'))).toEqual([1835848])
  })

  it('인구 많은 순(사전 순서) — 같은 이름이면 큰 도시가 먼저, 행정구역은 있는 것만', () => {
    const paris = suggestPlaces(places(), 'pa')
    expect(ids(paris)).toEqual([2988507, 4717560, 3448439]) // São Paulo는 중간에 들어 뒤로
    expect(paris.map((s) => s.place.admin1)).toEqual(['', 'Texas', ''])
  })

  it('별명(창구·짱구)으로도 찾는다', () => {
    expect(suggestPlaces(places(), '짱구')[0]).toMatchObject({ label: '짱구', place: { id: 7302529, name: 'Canggu' } })
  })

  it('최대 50개', () => {
    const many = parsePlaces({ ...DATA, regions: [['KR', '']], id: [...Array(60).keys()], name: Array(60).fill('Seoul'), region: Array(60).fill(0), lat: Array(60).fill(0), lng: Array(60).fill(0), terms: Array(60).fill([]) })
    expect(suggestPlaces(many, 'seo')).toHaveLength(50)
  })

  it('skip이 true인 장소는 빼고 다음 것으로 채운다 (등록 도시와 겹치는 것)', () => {
    expect(ids(suggestPlaces(places(), 'pa', (p) => p.id === 2988507))).toEqual([4717560, 3448439])
  })

  it('지도 앱처럼: 똑같은 이름, 검색어로 시작, 중간에 든 것 순 — 그 안에서는 큰 곳부터', () => {
    const list = parsePlaces({ ...DATA, regions: [['KR', '']], id: [1, 2, 3, 4], name: ['a', 'b', 'c', 'd'], region: [0, 0, 0, 0], lat: [0, 0, 0, 0], lng: [0, 0, 0, 0], terms: [['남여수'], ['여수동'], ['여수면'], ['여수시', '여수']] })
    expect(suggestPlaces(list, '여수').map((s) => s.label)).toEqual(['여수', '여수동', '여수면', '남여수'])
    expect(suggestPlaces(list, '여수동').map((s) => s.label)).toEqual(['여수동'])
    expect(ids(suggestPlaces(places(), 'aulo'))).toEqual([3448439])
  })

  it('막혀야 함: 없는 이름·빈 검색어·기호만은 찾지 않는다', () => {
    expect(suggestPlaces(places(), 'zzz')).toEqual([])
    expect(suggestPlaces(places(), '')).toEqual([])
    expect(suggestPlaces(places(), ' -. ')).toEqual([])
  })
})

describe('parsePlaces (외부 파일이라 모양 확인)', () => {
  it('막혀야 함: 칸이 없거나 길이가 다르면 던진다 (자동완성 없이 Enter 검색으로)', () => {
    expect(() => parsePlaces(null)).toThrow()
    expect(() => parsePlaces({ ...DATA, lat: undefined })).toThrow()
    expect(() => parsePlaces({ ...DATA, name: DATA.name.slice(1) })).toThrow()
  })

  it('엣지: 값이 이상한 행(id가 글자, 없는 행정구역 번호)만 빼고 나머지는 쓴다', () => {
    const odd = parsePlaces({ ...DATA, id: ['x', ...DATA.id.slice(1)], region: [0, 99, ...DATA.region.slice(2)] })
    expect(odd.map((p) => p.id)).toEqual(DATA.id.slice(2))
  })
})

describe('loadPlaces (처음 검색창을 쓸 때 한 번만 받기)', () => {
  const ok = { ok: true, json: async () => DATA } as Response
  const fetchMock = vi.fn()
  const fresh = async () => {
    vi.resetModules() // 받아 둔 약속(모듈 변수)을 테스트마다 비움
    return (await import('./places')).loadPlaces
  }
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('여러 번 불러도(동시·나중) 같은 주소 /places.json을 한 번만 받는다', async () => {
    fetchMock.mockResolvedValue(ok)
    const loadPlaces = await fresh()
    const [a, b] = await Promise.all([loadPlaces(), loadPlaces()])
    const c = await loadPlaces()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/places.json')
    expect(a).toBe(b)
    expect(c).toBe(a)
    expect(a).toHaveLength(DATA.id.length)
  })

  it('실패(연결·404·모양)는 던지고, 다음에 부르면 다시 받는다', async () => {
    const loadPlaces = await fresh()
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(loadPlaces()).rejects.toThrow('Failed to fetch')
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({}) } as Response)
    await expect(loadPlaces()).rejects.toThrow('404')
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({ id: 'broken' }) } as Response)
    await expect(loadPlaces()).rejects.toThrow()
    fetchMock.mockResolvedValueOnce(ok)
    await expect(loadPlaces()).resolves.toHaveLength(DATA.id.length)
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})

describe('글자별 추가 사전', () => {
  it('검색어의 글자로 사전을 고른다, 로마자·숫자는 기본만', () => {
    expect(['여수', 'ㅇ', '新宿', 'とうきょう', 'ปาย', 'Париж', 'دبي', 'Αθήνα', 'חיפה', 'दिल्ली', 'yeosu', '123', ''].map(scriptOf))
      .toEqual(['ko', 'ko', 'han', 'han', 'thai', 'cyrillic', 'arabic', 'greek', 'hebrew', 'devanagari', undefined, undefined, undefined])
  })

  it('같은 곳은 추가 사전 것으로 한 번만, 새 곳은 뒤에. 추가 사전이 실패하면 기본만, 기본이 실패하면 던짐', async () => {
    vi.resetModules()
    const { loadPlacesFor } = await import('./places')
    const extra = { regions: [['KR', '한글 주소'], ['KR', '경기도 > 성남시']], id: [1838524, 77], name: ['Busan', 'Yeosu-dong'], region: [0, 1], lat: [351, 374], lng: [1290, 1272], terms: [['부산'], ['여수동']] }
    let broken = true
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({ ok: url === '/places.json' || !broken, status: 503, json: async () => (url === '/places.json' ? DATA : extra) })))
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await loadPlacesFor('ko')).map((p) => p.id)).toEqual(DATA.id)
    expect(log).toHaveBeenCalledTimes(1)
    broken = false
    const list = await loadPlacesFor('ko')
    expect(list.map((p) => p.id)).toEqual([...DATA.id, 77])
    expect(list.find((p) => p.id === 1838524)?.admin1).toBe('한글 주소')
    expect(await loadPlacesFor()).toHaveLength(DATA.id.length)
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    vi.resetModules()
    await expect((await import('./places')).loadPlacesFor('ko')).rejects.toThrow('offline')
    vi.unstubAllGlobals()
    log.mockRestore()
  })
})

// 커밋된 실제 사전 파일 (scripts/build-places.mjs 출력)
const raw = import.meta.glob<string>('/public/places.json', { query: '?raw', import: 'default', eager: true })['/public/places.json']

describe('public/places.json (실제 사전)', () => {
  const real = parsePlaces(JSON.parse(raw))
  const top = (q: string) => suggestPlaces(real, q)[0]?.place.id

  it('모든 행을 읽었고 id가 겹치지 않는다', () => {
    expect(real.length).toBeGreaterThan(34000)
    expect(new Set(real.map((p) => p.id)).size).toBe(real.length)
  })

  it('흔한 외국 도시를 한글로 찾으면 모두 나온다 (GeoNames에 한글 이름이 없던 후쿠시마·후쿠이도)', () => {
    for (const q of '도쿄 오사카 삿포로 후쿠시마 후쿠오카 후쿠이 나고야 나가사키 가나자와 히로시마 센다이 다낭 나트랑 호이안 치앙마이 방콕 푸켓 세부 타이베이 가오슝 하노이 쿠알라룸푸르'.split(' ')) {
      expect(suggestPlaces(real, q).length, q).toBeGreaterThan(0)
    }
    expect(top('후쿠시마')).toBe(2112923)
  })

  it('한글·영어·악센트 없는 검색어로 큰 도시가 맨 위', () => {
    expect(top('서울')).toBe(1835848)
    expect(top('도쿄')).toBe(1850147)
    expect(top('tokyo')).toBe(1850147)
    expect(top('sao paulo')).toBe(3448439)
    expect(top('상파울루')).toBe(3448439)
    expect(top('치앙마이')).toBe(1153671) // GeoNames에 한글 이름이 이미 있음
  })

  it('한국의 시는 모두 한글로 찾는다 (제천·용인·서귀포 등 12곳이 빠져 있었음)', () => {
    const cities = '서울 부산 대구 인천 광주 대전 울산 세종 수원 성남 의정부 안양 부천 광명 평택 동두천 안산 고양 과천 구리 남양주 오산 시흥 군포 의왕 하남 용인 파주 이천 안성 김포 화성 양주 포천 여주 춘천 원주 강릉 동해 태백 속초 삼척 청주 충주 제천 천안 공주 보령 아산 서산 논산 계룡 당진 전주 군산 익산 정읍 남원 김제 목포 여수 순천 나주 광양 포항 경주 김천 안동 구미 영주 영천 상주 문경 경산 창원 진주 통영 사천 김해 밀양 거제 양산 제주 서귀포'.split(' ')
    expect(cities.filter((c) => !suggestPlaces(real, c).some((s) => s.place.countryCode === 'KR'))).toEqual([])
  })
  it('별명: cities15000에 없는 곳(발리·창구·코팡안)과 다른 이름(사이공·페낭)', () => {
    expect(top('발리')).toBe(1650534)
    expect(top('창구')).toBe(7302529)
    expect(top('canggu')).toBe(7302529)
    expect(top('우붓')).toBe(1622846)
    expect(top('코팡안')).toBe(1607830)
    expect(top('koh phangan')).toBe(1607830)
    expect(top('사이공')).toBe(1566083)
    expect(top('saigon')).toBe(1566083)
    expect(top('페낭')).toBe(1735106)
    expect(top('푸꾸옥')).toBe(12253704)
  })

  it('같은 나라 같은 이름(Portland)은 행정구역으로 구분된다', () => {
    const portland = suggestPlaces(real, 'portland').filter((s) => s.place.countryCode === 'US' && s.label === 'Portland')
    expect(portland.length).toBeGreaterThan(1)
    expect(portland.every((s) => s.place.admin1 !== '')).toBe(true)
  })
})

describe('nearestPlaces (지구본 길게 누르기 — 근처 도시)', () => {
  it('가까운 순, maxKm 안만, 최대 limit개', () => {
    // 서울(37.6, 127.0) 근처를 누름 → 서울(약 10km), 부산(약 320km)
    expect(nearestPlaces(places(), 37.5, 127.0, 5, 400).map(({ place, km }) => [place.name, Math.round(km)])).toEqual([['Seoul', 11], ['Busan', 321]])
    expect(nearestPlaces(places(), 37.5, 127.0, 5, 300).map(({ place }) => place.name)).toEqual(['Seoul'])
    expect(nearestPlaces(places(), 37.5, 127.0, 1, 20000).map(({ place }) => place.name)).toEqual(['Seoul'])
  })

  it('엣지: 날짜 변경선 건너편도 가깝게 (경도 179.9와 -179.9), 근처에 없으면 빈 목록', () => {
    const fiji = parsePlaces({ regions: [['FJ', '']], id: [1, 2], name: ['East', 'West'], region: [0, 0], lat: [-170, -170], lng: [1799, -1799], terms: [[], []] })
    expect(nearestPlaces(fiji, -17, 179.95, 5, 50).map(({ place }) => place.name)).toEqual(['East', 'West'])
    expect(nearestPlaces(places(), 0, -150, 5, 300)).toEqual([])
  })
})

describe('public/places-*.json (실제 추가 사전)', () => {
  const files = import.meta.glob<string>('/public/places-*.json', { query: '?raw', import: 'default', eager: true })
  const read = (script: string) => parsePlaces(JSON.parse(files[`/public/places-${script}.json`]))
  it('글자마다 파일이 있고 그 글자로 찾아진다', () => {
    expect(Object.keys(files)).toHaveLength(8)
    for (const q of ['東京', 'กรุงเทพ', 'Париж', 'دبي', 'Αθήνα', 'חיפה', 'दिल्ली']) expect(suggestPlaces(read(scriptOf(q)!), q).length, q).toBeGreaterThan(0)
  })
  it('여수 → 전남 여수가 먼저, 성남시 여수동도. 여수동 → 성남시 여수동. 주민센터 같은 관공서는 없음', () => {
    const ko = read('ko')
    const show = (q: string) => suggestPlaces(ko, q).map((s) => `${s.label} ${s.place.admin1}`)
    expect(show('여수')).toEqual(['여수 전라남도', '여수동 경기도 > 성남시'])
    expect(show('여수동')).toEqual(['여수동 경기도 > 성남시'])
    expect(show('중동').length).toBeGreaterThan(10)
    expect(ko.some((p) => p.names.some((n) => /사무소|주민센터/.test(n)))).toBe(false)
  })
})
