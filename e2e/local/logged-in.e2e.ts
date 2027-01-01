import { test, expect, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { LOCAL, USERS } from './env'
import { collectPageErrors, login, selectCity, setup } from './helpers'

// 로그인한 화면의 막다른 곳 (읽기만 하는 운영 e2e로는 볼 수 없음)
test.beforeEach(async ({ context }) => setup(context))

async function openFriendsTab(page: Page) {
  await page.getByRole('button', { name: '채팅', exact: true }).click()
  await page.getByRole('button', { name: /^친구/ }).first().click()
}

const admin = createClient(LOCAL.url, LOCAL.serviceKey, { auth: { persistSession: false } })

// 서비스 키로 b → a 친구 관계를 바로 넣음 (요청·수락 화면은 friends-dm.e2e.ts)
async function addFriendship(status: 'pending' | 'accepted') {
  const { data, error } = await admin.from('profiles').select('id, username')
  if (error) throw error
  const id = (name: string) => data.find((p) => p.username === name)!.id
  const { error: e } = await admin.from('friendships').insert({ user_id: id(USERS.b.username), friend_id: id(USERS.a.username), status })
  if (e) throw e
}

test('친구가 없으면 "친구 찾기"로 피드 검색창에 바로 쓸 수 있다 (컴퓨터·휴대폰 폭)', async ({ page }) => {
  const errors = collectPageErrors(page)
  await login(page, USERS.a.email)
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await openFriendsTab(page)
    await page.getByRole('button', { name: '친구 찾기' }).click()
    const search = page.getByPlaceholder('글·사용자·태그 검색')
    await expect(search).toBeFocused()
    await expect(search).toBeInViewport()
    await page.keyboard.type(USERS.b.username)
    await expect(page.getByRole('button', { name: new RegExp(USERS.b.username) })).toBeVisible()
    await search.fill('')
    // 채팅을 닫아 다음 폭도 처음부터
    if (width === 1280) await page.getByRole('button', { name: '채팅', exact: true }).click()
  }
  expect(errors).toEqual([])
})

test('친구 줄은 이름이 아닌 빈 곳을 눌러도 대화가 열린다', async ({ page }) => {
  const errors = collectPageErrors(page)
  await addFriendship('accepted')
  await login(page, USERS.a.email)
  await openFriendsTab(page)
  // 이름 아래 "친구" 글자 높이, 메시지 버튼보다 왼쪽
  const name = (await page.getByRole('button', { name: USERS.b.username, exact: true }).boundingBox())!
  const message = (await page.getByRole('button', { name: '메시지 보내기' }).boundingBox())!
  await page.mouse.click(message.x - 30, name.y + name.height + 8)
  await expect(page.getByPlaceholder('메시지를 입력하세요')).toBeVisible()
  expect(errors).toEqual([])
})

test('지금 접속한 나라가 아닌 도시는 "인증 불가"를 누르면 까닭을 알려 준다', async ({ page }) => {
  const errors = collectPageErrors(page)
  // 로컬에는 접속 국가를 정해 주는 곳이 없어 비어 있음 (비면 "확인하지 못했어요")
  const { error } = await admin.from('profiles').update({ country_code: 'KR' }).eq('username', USERS.a.username)
  if (error) throw error
  await login(page, USERS.a.email)
  await selectCity(page, 'Tokyo', '도쿄')
  await page.getByRole('button', { name: '인증 불가' }).click()
  await expect(page.getByText('지금 접속한 나라의 도시만 방문 인증할 수 있어요')).toBeVisible()
  expect(errors).toEqual([])
})

test('작은 휴대폰에서도 프로필 창의 친구 요청·신고·차단 버튼이 잘리지 않는다', async ({ page }) => {
  const errors = collectPageErrors(page)
  // 접속 국가 줄까지 있는 가장 긴 창
  const { error } = await admin.from('profiles').update({ country_code: 'KR' }).eq('username', USERS.b.username)
  if (error) throw error
  await login(page, USERS.a.email)
  await page.setViewportSize({ width: 390, height: 844 })
  await openFriendsTab(page)
  await page.getByRole('button', { name: '친구 찾기' }).click()
  await page.keyboard.type(USERS.b.username)
  await page.getByRole('button', { name: new RegExp(USERS.b.username) }).click()
  for (const [width, height] of [[390, 844], [390, 760], [360, 640]]) {
    await page.setViewportSize({ width, height })
    for (const name of ['친구 요청 보내기', '신고하기', '차단하기'])
      await expect(page.getByRole('dialog').getByRole('button', { name })).toBeInViewport({ ratio: 1 })
  }
  await page.screenshot({ path: 'test-results/small.png' })
  expect(errors).toEqual([])
})
