import { test, expect } from '@playwright/test'
import { USERS } from './env'
import { collectPageErrors, login, setup } from './helpers'

test.beforeEach(async ({ context }) => setup(context))

// 설정 사이드바(transform이 있음) 안에서 연 창도 사이드바가 아니라 화면 기준으로 뜬다 (UX-19). 리더보드는 로그인한 사람의 랭크 카드에 있어 로그인 e2e로
test('랭크 카드의 리더보드 창은 화면 가운데에 뜨고, Esc로 닫으면 연 버튼으로 포커스가 돌아간다', async ({ page }) => {
  const errors = collectPageErrors(page)
  await login(page, USERS.a.email)
  await page.getByRole('button', { name: USERS.a.username }).click()
  const opener = page.locator('.group\\/rank').getByRole('button', { name: '랭킹', exact: true })
  await opener.click()
  const dialog = page.getByRole('dialog', { name: '노마드 랭킹' })
  await expect(dialog).toBeVisible()
  const box = (await dialog.boundingBox())!
  expect(Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2)).toBeLessThan(2)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(opener).toBeFocused()
  expect(errors).toEqual([])
})
