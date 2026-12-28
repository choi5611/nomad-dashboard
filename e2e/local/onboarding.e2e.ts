import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { LOCAL, PASSWORD, USERS } from './env'
import { collectPageErrors, setup } from './helpers'

test.beforeEach(async ({ context }) => setup(context))

test('온보딩 전 계정은 로그인하면 닫을 수 없는 창, 닉네임·두 동의 뒤 시작하면 기록되고 다시 와도 안 뜬다', async ({ page }) => {
  const errors = collectPageErrors(page)
  // 새 가입자·이미 가입한 사람처럼 온보딩 전으로 (seed는 마친 상태로 만듦)
  const admin = createClient(LOCAL.url, LOCAL.serviceKey, { auth: { persistSession: false } })
  const { error } = await admin.from('profiles').update({ onboarded_at: null }).eq('username', USERS.a.username)
  expect(error).toBeNull()

  await page.goto('/')
  await page.getByRole('button', { name: '로그인', exact: true }).click()
  const login = page.getByRole('dialog', { name: '반가워요, 여행자님!' })
  await login.getByLabel('이메일 주소').fill(USERS.a.email)
  await login.getByLabel('비밀번호', { exact: true }).fill(PASSWORD)
  await login.getByRole('button', { name: '로그인', exact: true }).click()

  const dialog = page.getByRole('dialog', { name: '환영해요, 여행자님!' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()

  const nickname = dialog.getByLabel('닉네임')
  await expect(nickname).toHaveValue(USERS.a.username)
  await nickname.fill('e2e_onboarded')
  const start = dialog.getByRole('button', { name: '시작하기' })
  await dialog.getByRole('checkbox', { name: '이용약관과 개인정보 처리방침에 동의합니다 (필수)' }).check()
  await expect(start).toBeDisabled()
  await dialog.getByRole('checkbox', { name: '만 14세 이상입니다 (필수)' }).check()
  await start.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('e2e_onboarded', { exact: true })).toBeVisible() // 머리의 내 닉네임 = 다시 읽은 프로필

  const { data, error: re } = await admin.from('profiles').select('onboarded_at, age_confirmed_at, terms_accepted_at, terms_version').eq('username', 'e2e_onboarded').single()
  expect(re).toBeNull()
  expect(data?.onboarded_at && data.age_confirmed_at && data.terms_accepted_at && data.terms_version).toBeTruthy()

  // 다시 와도(프로필을 읽은 뒤) 창이 없음
  await page.reload()
  await expect(page.getByText('e2e_onboarded', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(errors).toEqual([])
})
