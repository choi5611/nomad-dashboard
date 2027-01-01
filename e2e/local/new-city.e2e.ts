import { test, expect } from '@playwright/test'
import { USERS } from './env'
import { collectPageErrors, login, setup } from './helpers'

const GANGNEUNG = { id: 1843137, name: 'Gangneung', latitude: 37.75266, longitude: 128.87239, feature_code: 'PPLA2', country_code: 'KR', country: 'South Korea', admin1: 'Gangwon-do', timezone: 'Asia/Seoul', population: 180611 }

test.beforeEach(async ({ context }) => {
  await setup(context)
  await context.route('https://geocoding-api.open-meteo.com/**', (route) =>
    route.fulfill({ json: route.request().url().includes('/get?') ? GANGNEUNG : { results: [GANGNEUNG] } }),
  )
})

test('핀이 없는 도시(강릉)를 검색해 고르면 건의가 아니라 커뮤니티가 열리고 바로 글을 쓸 수 있다', async ({ page }) => {
  const errors = collectPageErrors(page)
  await login(page, USERS.a.email)
  await page.getByPlaceholder(/어디로 떠날까요/).fill('Gangneung')
  await page.getByRole('option', { name: /Gangneung/ }).first().click()
  await expect(page.getByRole('heading', { level: 2, name: /강릉|Gangneung/ })).toBeVisible() // 서울 피드가 아닌지
  await expect(page.getByText(/아직 게시글이 없어요/)).toBeVisible()
  await expect(page.getByRole('button', { name: '핀 건의하기' })).toHaveCount(0)

  const body = `e2e 첫 글 ${Date.now()}`
  await page.getByRole('button', { name: '글쓰기' }).click()
  await page.getByPlaceholder(/에서의 특별한 경험을 공유해 주세요/).fill(body)
  await page.getByRole('button', { name: '게시물 올리기' }).click()
  await expect(page.getByText('게시글을 올렸어요!')).toBeVisible()
  await expect(page.locator('article', { hasText: body })).toBeVisible()
  expect(errors).toEqual([])
})
