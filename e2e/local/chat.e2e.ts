import { test, expect, type Page } from '@playwright/test'
import { USERS } from './env'
import { collectPageErrors, login, mockExternal, selectCity, setup } from './helpers'

async function openChatTab(page: Page, tab: RegExp) {
  await page.getByRole('button', { name: '채팅', exact: true }).click()
  await page.getByRole('button', { name: tab }).first().click()
}

test.beforeEach(async ({ context }) => setup(context))

test('도시 채팅과 라운지 메시지가 다른 사람에게 실시간으로 보이고, 라운지 닉네임은 양쪽에서 같다', async ({ browser }) => {
  const ctxA = await browser.newContext()
  const ctxB = await browser.newContext()
  await mockExternal(ctxA)
  await mockExternal(ctxB)
  const a = await ctxA.newPage()
  const b = await ctxB.newPage()
  const errors = [...collectPageErrors(a), ...collectPageErrors(b)]
  for (const [page, user] of [[a, USERS.a], [b, USERS.b]] as const) {
    await login(page, user.email)
    await selectCity(page, 'Seoul', '서울')
    await openChatTab(page, /^도시/)
  }

  // 도시 채팅: 둘 다 서울 채팅을 보고 있을 때 A가 보낸 것이 B에게 바로
  // 두 줄: Shift+Enter로 줄을 바꾸고 Enter로 보냄 (데스크톱, D-05)
  const cityMsg = `서울 채팅 ${Date.now()}`
  const cityInput = a.getByPlaceholder('메시지를 입력하세요')
  await cityInput.fill(cityMsg)
  await cityInput.press('Shift+Enter')
  await cityInput.pressSequentially('둘째 줄')
  await cityInput.press('Enter')
  await expect(cityInput).toHaveValue('')
  await expect(a.getByText(`${cityMsg}\n둘째 줄`, { exact: true })).toBeVisible()
  await expect(b.getByText(`${cityMsg}\n둘째 줄`, { exact: true })).toBeVisible()

  // 라운지: A가 만들고, B가 목록에서 찾아 들어와 보낸 익명 메시지가 A에게 바로
  const lounge = `e2e${Date.now() % 100000}`
  await a.getByRole('button', { name: /^라운지/ }).first().click()
  await a.getByRole('button', { name: '라운지 만들기' }).click()
  await a.getByPlaceholder('예: 서울노마드').fill(lounge)
  await a.getByRole('button', { name: '만들기', exact: true }).click()
  await expect(a.getByText('채팅방을 만들었어요')).toBeVisible()

  await b.getByRole('button', { name: /^라운지/ }).first().click()
  await b.getByRole('button', { name: new RegExp(lounge) }).click()
  await b.getByRole('button', { name: '참여하기' }).click()
  const loungeMsg = `라운지 ${Date.now()}`
  await b.getByPlaceholder(/\(으\)로 메시지 보내기/).fill(loungeMsg)
  await b.getByRole('button', { name: '메시지 전송' }).click()
  await expect(b.getByText(loungeMsg, { exact: true })).toBeVisible()
  await expect(a.getByText(loungeMsg, { exact: true })).toBeVisible()
  // 익명 닉네임은 서버가 정함: B 머리에 보인 내 닉네임이 A 화면의 B 메시지 위에 그대로 (D-01)
  const header = await b.getByText(/^닉네임 \S+ \S+$/).textContent()
  const nick = header!.replace(/^닉네임 /, '')
  await expect(a.getByText(nick, { exact: true })).toBeVisible()

  // A가 그 닉네임의 글을 숨기면 뒤에 온 글도 접히고, 펼쳐서 풀 수 있음 (B에게는 아무 변화 없음)
  await a.getByText(loungeMsg, { exact: true }).hover()
  await a.getByRole('button', { name: '이 사람 글 숨기기' }).click()
  await expect(a.getByText(loungeMsg, { exact: true })).toBeHidden()
  await b.getByPlaceholder(/\(으\)로 메시지 보내기/).fill('숨긴 뒤 글')
  await b.getByRole('button', { name: '메시지 전송' }).click()
  await expect(a.getByText('숨긴 사람의 메시지')).toHaveCount(2)
  await expect(a.getByText('숨긴 뒤 글', { exact: true })).toBeHidden()
  await a.getByText('숨긴 사람의 메시지').first().click()
  await a.getByRole('button', { name: '숨김 풀기' }).click()
  await expect(a.getByText('숨긴 뒤 글', { exact: true })).toBeVisible()
  await expect(b.getByText(loungeMsg, { exact: true })).toBeVisible()

  expect(errors).toEqual([])
  await ctxA.close()
  await ctxB.close()
})
