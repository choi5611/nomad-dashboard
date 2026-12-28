import { test, expect } from '@playwright/test'
import { USERS } from './env'
import { collectPageErrors, login, mockExternal, selectCity, setup } from './helpers'

test.beforeEach(async ({ context }) => setup(context))

test('로그인해서 글을 올리고 댓글을 달면, 다른 사람에게도 보인다', async ({ page, browser }) => {
  const errors = collectPageErrors(page)
  await login(page, USERS.a.email)
  await selectCity(page, 'Seoul', '서울')

  const body = `e2e 글 ${Date.now()}`
  await page.getByTitle('새 게시글 작성').click()
  await page.getByPlaceholder(/에서의 특별한 경험을 공유해 주세요/).fill(body)
  await page.getByRole('button', { name: '게시물 올리기' }).click()
  await expect(page.getByText('게시글을 올렸어요!')).toBeVisible()
  const post = page.locator('article', { hasText: body })
  await expect(post).toBeVisible()

  await post.getByRole('button', { name: /^댓글 \d+$/ }).click()
  const comment = `e2e 댓글 ${Date.now()}`
  await post.getByPlaceholder('댓글을 입력하세요...').fill(comment)
  await post.getByRole('button', { name: '댓글 등록' }).click()
  await expect(post.getByText(comment)).toBeVisible()
  await expect(post.getByRole('button', { name: '댓글 1' })).toBeVisible()
  expect(errors).toEqual([])

  // 다른 계정(B)에게도 글·댓글이 보임 (RLS 읽기)
  const other = await browser.newContext()
  await mockExternal(other)
  const pageB = await other.newPage()
  await login(pageB, USERS.b.email)
  await selectCity(pageB, 'Seoul', '서울')
  const postB = pageB.locator('article', { hasText: body })
  await expect(postB).toBeVisible()
  await postB.getByRole('button', { name: '댓글 1' }).click()
  await expect(postB.getByText(comment)).toBeVisible()
  await other.close()
})
