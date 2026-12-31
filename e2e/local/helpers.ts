import { expect, type BrowserContext, type Page } from '@playwright/test'
import { PASSWORD } from './env'
import { resetLocalDb } from './seed'

// 각 테스트 파일의 beforeEach: DB를 출발점으로 되돌리고 외부 API를 고정
export async function setup(context: BrowserContext) {
  await resetLocalDb()
  await mockExternal(context)
}

// Supabase 말고 외부 API는 고정 응답으로 (smoke.e2e.ts와 같은 이유)
export async function mockExternal(context: BrowserContext) {
  await context.route('https://api.open-meteo.com/**', (route) =>
    route.fulfill({ json: { current_weather: { temperature: 21.5, weathercode: 1 } } }),
  )
  await context.route('https://api.frankfurter.dev/**', (route) => {
    const to = new URL(route.request().url()).searchParams.get('to') ?? 'KRW'
    return route.fulfill({ json: { rates: { [to]: 1234.5 } } })
  })
  await context.route('https://geocoding-api.open-meteo.com/**', (route) => route.fulfill({ json: { results: [] } }))
  // 지도 타일 서버(OpenFreeMap·NASA·AWS)는 막는다: 바탕 지도 대신 위성 사진 스타일로 그려지고 핀은 그대로라, 막혀도 빈 화면이 아닌지도 같이 확인
  for (const host of ['https://tiles.openfreemap.org/**', 'https://gibs.earthdata.nasa.gov/**', 'https://s3.amazonaws.com/elevation-tiles-prod/**']) {
    await context.route(host, (route) => route.abort())
  }
}

// 첫 화면에서 피드가 자동으로 열리면 머리가 0.3초 동안 384px 비켜, 그 사이 누름·뗌이 다른 곳에 떨어지면 클릭이 빠짐(창 안 뜸) → 창이 뜰 때까지 다시 누름
export async function openLoginDialog(page: Page) {
  const dialog = page.getByRole('dialog')
  await expect(async () => {
    if (!(await dialog.isVisible())) await page.getByRole('button', { name: '로그인', exact: true }).click({ timeout: 2000 })
    await expect(dialog).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15_000 })
}

export async function login(page: Page, email: string) {
  await page.goto('/')
  await openLoginDialog(page)
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('이메일 주소').fill(email)
  await dialog.getByLabel('비밀번호', { exact: true }).fill(PASSWORD)
  await dialog.getByRole('button', { name: '로그인', exact: true }).click()
  await expect(page.getByText('로그인했어요.')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
}

export async function selectCity(page: Page, query: string, label: string) {
  await page.getByPlaceholder(/어디로 떠날까요/).fill(query)
  await page.getByRole('option', { name: new RegExp(`^${label} .*핀 있는 도시`) }).click()
  await expect(page.getByRole('heading', { level: 2, name: label })).toBeVisible()
}

export function collectPageErrors(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}
