import { test, expect, type Page } from '@playwright/test'

// 로그인 없이 읽기만 하는 스모크 테스트. .env의 운영 Supabase에 붙으므로 데이터를 쓰는 동작은 넣지 않는다.

// Supabase 말고 외부 API는 고정 응답으로 (실호출하면 그쪽 장애·속도 제한에 결과가 흔들림)
test.beforeEach(async ({ context }) => {
  await context.route('https://api.open-meteo.com/**', (route) =>
    route.fulfill({ json: { current_weather: { temperature: 21.5, weathercode: 1 } } }),
  )
  await context.route('https://api.frankfurter.dev/**', (route) => {
    const to = new URL(route.request().url()).searchParams.get('to') ?? 'KRW'
    return route.fulfill({ json: { rates: { [to]: 1234.5 } } })
  })
  await context.route('https://geocoding-api.open-meteo.com/**', (route) => route.fulfill({ json: { results: [] } }))
  await context.route('https://api.dicebear.com/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg"/>' }),
  )
  // 지도 타일 서버(OpenFreeMap·NASA·AWS)는 막는다: 바탕 지도 대신 위성 사진 스타일로 그려지고 핀은 그대로라, 막혀도 빈 화면이 아닌지도 같이 확인
  for (const host of ['https://tiles.openfreemap.org/**', 'https://gibs.earthdata.nasa.gov/**', 'https://s3.amazonaws.com/elevation-tiles-prod/**']) {
    await context.route(host, (route) => route.abort())
  }
})

function collectPageErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

// e2e는 한국어 브라우저로 고정(D-56)이라 검색 결과·피드 제목은 한국어 이름 (D-19)
async function selectCity(page: Page, query: string, label: string) {
  await page.getByPlaceholder(/어디로 떠날까요/).fill(query)
  await page.getByRole('button', { name: new RegExp(`^${label} .*등록된 도시`) }).click()
  await expect(page.getByRole('heading', { level: 2, name: label })).toBeVisible()
}

test.describe('desktop', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop 전용')

  test('앱이 뜨고 지도와 헤더가 보인다', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.goto('/')
    await expect(page).toHaveTitle(/Nomad Dashboard/)
    await expect(page.locator('canvas').first()).toBeVisible()
    await expect(page.getByText(/명 접속 중/)).toBeVisible()
    await expect(page.getByText('EQUATOR/MERIDIAN')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('도시를 검색해 고르면 그 도시 피드가 열린다', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.goto('/')
    await selectCity(page, 'Tokyo', '도쿄')
    await expect(page).toHaveTitle('도쿄 · Nomad Dashboard')
    await expect(page.getByText('게시글을 불러오는 중...')).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('지도 서버가 막혀도 도시 핀이 보이고, 핀을 누르면 그 도시 피드가 열린다', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.goto('/')
    await selectCity(page, 'Tokyo', '도쿄') // 도쿄로 확대해 날아감 (확대해 있으면 돌지 않아 핀이 멈춰 있음)
    const feed = page.getByPlaceholder('글·사용자·태그 검색') // 피드 패널에만 있음 (닫으면 화면 밖으로 밀려남)
    await page.getByRole('button', { name: '닫기', exact: true }).click()
    await expect(feed).not.toBeInViewport()
    await page.locator('.maplibregl-marker').getByRole('button', { name: '도쿄', exact: true }).click()
    await expect(feed).toBeInViewport()
    await expect(page.getByRole('heading', { level: 2, name: '도쿄' })).toBeVisible()
    expect(errors).toEqual([])
  })

  test('로그인 버튼을 누르면 로그인 모달이 열린다', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '로그인', exact: true }).click()
    await expect(page.getByText('반가워요, 여행자님!')).toBeVisible()
    await expect(page.getByPlaceholder('이메일 주소')).toBeVisible()
  })

  // 재설정 메일은 보내지 않음 (화면 전환·닫기만)
  test('로그인 창에서 비밀번호 찾기로 갈 수 있고, Esc로 닫힌다', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: '로그인', exact: true }).click()
    await page.getByRole('button', { name: '비밀번호를 잊으셨나요?' }).click()
    await expect(page.getByRole('dialog', { name: '비밀번호 찾기' })).toBeVisible()
    await expect(page.getByRole('button', { name: '재설정 링크 보내기' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  // 피드 사이드바(transform이 있음) 안에서 연 창도 사이드바가 아니라 화면 기준으로 뜬다 (UX-19). 순위는 읽기만
  test('피드의 리더보드 창은 화면 가운데에 뜨고, Esc로 닫으면 연 버튼으로 포커스가 돌아간다', async ({ page }) => {
    await page.goto('/')
    await selectCity(page, 'Tokyo', '도쿄')
    const opener = page.getByTitle('리더보드', { exact: true })
    await opener.click()
    const dialog = page.getByRole('dialog', { name: '노마드 리더보드' })
    await expect(dialog).toBeVisible()
    const box = (await dialog.boundingBox())!
    expect(Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(opener).toBeFocused()
  })

  test('채팅 터미널이 열리고 로그인 전에는 입력창 대신 로그인 버튼이 있다', async ({ page }) => {
    await page.goto('/')
    await selectCity(page, 'Seoul', '서울')
    await page.getByTitle('실시간 채팅').click()
    await expect(page.getByRole('heading', { name: '채팅', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: '도시', exact: true })).toBeVisible()
    await expect(page.getByPlaceholder('메시지를 입력하세요')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '로그인하고 대화에 참여하기' })).toBeVisible()
  })
})

test('robots.txt를 준다', async ({ request }) => {
  const res = await request.get('/robots.txt')
  expect(res.ok()).toBe(true)
  expect(await res.text()).toContain('User-agent: *')
})

test.describe('service worker', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop에서 한 번만')

  test('오프라인 안내 페이지 말고는 캐시에 저장하지 않는다 (Supabase 응답, 배포마다 바뀌는 JS)', async ({ page }) => {
    await page.goto('/')
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null)
    await selectCity(page, 'Tokyo', '도쿄') // 서비스 워커가 제어하는 상태에서 Supabase·JS 요청 발생
    await expect(page.getByText('게시글을 불러오는 중...')).toHaveCount(0)

    const cachedUrls = await page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const req of await cache.keys()) urls.push(req.url)
      }
      return urls
    })
    expect(cachedUrls.map((u) => new URL(u).pathname)).toEqual(['/offline.html'])
  })

  test('오프라인에서 새로고침하면 오프라인 안내 페이지가 뜬다', async ({ page, context }) => {
    await page.goto('/')
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null)
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Connection Lost' })).toBeVisible()
  })

  test('오프라인에서 쿼리 붙은 주소로 열어도 오프라인 안내 페이지가 뜬다', async ({ page, context }) => {
    await page.goto('/')
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null)
    await context.setOffline(true)
    await page.goto('/?tab=chat')
    await expect(page.getByRole('heading', { name: 'Connection Lost' })).toBeVisible()
  })
})

test.describe('배포 뒤 옛 페이지', () => {
  test.skip(({ isMobile }) => isMobile, 'desktop에서 한 번만')
  // 서비스 워커가 페이지를 넘겨받는 시점에 따라 page.route가 요청을 못 잡을 수 있어 막는다 (여기선 앱 코드만 검사)
  test.use({ serviceWorkers: 'block' })

  test('지도 청크가 사라져 로드에 실패하면 한 번만 새로고침한다', async ({ page }) => {
    await page.route('**/assets/WorldMap-*.js', (route) => route.fulfill({ status: 404 }))
    let loads = 0
    page.on('load', () => loads++)
    await page.goto('/')
    await expect.poll(() => loads).toBe(2)
    // 새로고침한 페이지에서도 실패하지만 더 새로고침하지 않는다 (무한 새로고침 방지)
    await page.waitForTimeout(3_000)
    expect(loads).toBe(2)
  })

  test('탭으로 돌아왔을 때 새 배포가 있으면 새로고침 안내를 띄운다', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText(/명 접속 중/)).toBeVisible()
    const notice = page.locator('[data-sonner-toast]', { hasText: '새 버전이 있어요' })
    const backToTab = async () => {
      const checked = page.waitForResponse((r) => new URL(r.url()).pathname === '/' && r.request().resourceType() === 'fetch')
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await checked
    }

    // 같은 버전이면 안내 없음 (확인 응답 뒤 토스트가 뜰 틈을 준 다음 본다)
    await backToTab()
    await page.waitForTimeout(500)
    await expect(notice).toHaveCount(0)

    // index.html이 다른 진입 파일을 가리키면(새 배포) 안내 → 누르면 새로고침
    await page.route('/', (route) =>
      route.request().resourceType() === 'fetch'
        ? route.fulfill({ contentType: 'text/html', body: '<script type="module" src="/assets/index-NEW.js"></script>' })
        : route.fallback(),
    )
    await backToTab()
    await expect(notice).toBeVisible()
    await Promise.all([
      page.waitForRequest((r) => r.isNavigationRequest()),
      notice.getByRole('button', { name: '새로고침' }).click(),
    ])
  })
})

test.describe('mobile', () => {
  test.skip(({ isMobile }) => !isMobile, 'mobile 전용')

  test('하단 내비게이션으로 Chat / Me 화면을 오간다', async ({ page }) => {
    const errors = collectPageErrors(page)
    await page.goto('/')
    const nav = page.locator('nav')
    await nav.getByRole('button', { name: '채팅', exact: true }).click()
    await expect(page.getByRole('heading', { name: '채팅', exact: true })).toBeVisible()
    await nav.getByRole('button', { name: '내 정보', exact: true }).click()
    await expect(page.getByText('사용자 설정')).toBeVisible()
    await expect(page.getByText('로그인이 필요해요').first()).toBeVisible()
    expect(errors).toEqual([])
  })
})
