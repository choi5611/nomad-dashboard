import { test, expect, type Page } from '@playwright/test'
import { USERS } from './env'
import { collectPageErrors, login, mockExternal, selectCity, setup } from './helpers'

async function openFriendsTab(page: Page) {
  await page.getByTitle('실시간 채팅').click()
  await page.getByRole('button', { name: /^친구/ }).first().click()
}

test.beforeEach(async ({ context }) => setup(context))

test('친구 요청 → 수락 → 1:1 메시지가 실시간으로 오간다', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  await mockExternal(ctxA)
  await mockExternal(ctxB)
  const a = await ctxA.newPage()
  const b = await ctxB.newPage()
  const errors = [...collectPageErrors(a), ...collectPageErrors(b)]

  // A: 노마드 검색으로 B를 찾아 친구 요청
  await login(a, USERS.a.email)
  await selectCity(a, 'Seoul', '서울')
  await a.getByRole('button', { name: '노마드', exact: true }).click()
  await a.getByPlaceholder('글·사용자·태그 검색').fill(USERS.b.username)
  await a.getByRole('button', { name: new RegExp(USERS.b.username) }).click()
  await a.getByRole('button', { name: '친구 요청 보내기' }).click()
  await expect(a.getByText('친구 요청을 보냈어요!')).toBeVisible()
  await expect(a.getByText('수락 기다리는 중')).toBeVisible()
  await a.keyboard.press('Escape')

  // B: 받은 친구 요청을 수락하고 1:1 메시지
  await login(b, USERS.b.email)
  await selectCity(b, 'Seoul', '서울')
  await openFriendsTab(b)
  await expect(b.getByText('받은 친구 요청')).toBeVisible()
  await b.getByTitle('수락').click()
  await expect(b.getByText('친구 요청을 수락했어요!')).toBeVisible()
  await b.getByRole('button', { name: '메시지 보내기' }).click()
  const hello = `안녕 ${Date.now()}`
  await b.getByPlaceholder('메시지를 입력하세요').fill(hello)
  await b.getByRole('button', { name: '메시지 전송' }).click()
  await expect(b.getByText(hello, { exact: true })).toBeVisible()

  // A: 목록 줄에 B의 마지막 메시지(D-03)와 안 읽음 1이 보이고, 대화를 열면 B의 메시지 → 답장이 B에게 실시간으로
  await openFriendsTab(a)
  await expect(a.getByText(hello, { exact: true })).toBeVisible()
  await a.getByRole('button', { name: '메시지 보내기 (안 읽음 1)' }).click()
  await expect(a.getByText(hello, { exact: true })).toBeVisible()
  const reply = `반가워 ${Date.now()}`
  await a.getByPlaceholder('메시지를 입력하세요').fill(reply)
  await a.getByRole('button', { name: '메시지 전송' }).click()
  await expect(b.getByText(reply, { exact: true })).toBeVisible()

  expect(errors).toEqual([])
  await ctxA.close()
  await ctxB.close()
})
