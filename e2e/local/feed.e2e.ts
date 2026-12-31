import { test, expect } from '@playwright/test'
import { USERS } from './env'
import { collectPageErrors, login, mockExternal, selectCity, setup } from './helpers'

test.beforeEach(async ({ context }) => setup(context))

test('글과 댓글을 올리고 고치고 지우면 다른 사람에게도 그대로 보이고, 댓글을 지워도 남의 답글은 남는다', async ({ page, browser }) => {
  const errors = collectPageErrors(page)
  await login(page, USERS.a.email)
  await selectCity(page, 'Seoul', '서울')

  const body = `e2e 글 ${Date.now()}`
  await page.getByRole('button', { name: '글쓰기' }).click()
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
  await expect(postB.getByRole('button', { name: '게시글 수정' })).toHaveCount(0) // 남의 글은 못 고침

  // B가 답글을 단 뒤 A가 댓글을 고치고 지움 → 답글은 '삭제된 댓글' 아래에 남음
  const reply = `e2e 답글 ${Date.now()}`
  await postB.getByText(comment).hover()
  await postB.getByRole('button', { name: '답글', exact: true }).click()
  await postB.getByPlaceholder('댓글을 입력하세요...').fill(reply)
  await postB.getByRole('button', { name: '댓글 등록' }).click()
  await expect(postB.getByText(reply)).toBeVisible()
  await post.getByText(comment).hover()
  await post.getByRole('button', { name: '수정', exact: true }).click()
  await page.getByRole('dialog').getByLabel('내용').fill(`${comment} 고침`)
  await page.getByRole('dialog').getByRole('button', { name: '저장' }).click()
  await expect(post.getByText(`${comment} 고침`)).toBeVisible()
  await expect(post.getByText(/· 수정됨/)).toBeVisible()
  await post.getByText(comment).hover()
  await post.getByRole('button', { name: '삭제', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
  await expect(page.getByText('댓글을 삭제했어요.')).toBeVisible()
  await expect(post.getByText(comment)).toHaveCount(0)
  await expect(post.getByText('삭제된 댓글이에요.')).toBeVisible()
  await expect(post.getByText(reply)).toBeVisible()

  // 글쓴이가 고치면 '수정됨'이 붙고, 새로고침한 B에게도 보임
  const edited = `${body} 고침`
  await post.hover()
  await post.getByRole('button', { name: '게시글 수정' }).click()
  await page.getByRole('dialog').getByLabel('내용').fill(edited)
  await page.getByRole('dialog').getByRole('button', { name: '카페' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '저장' }).click()
  await expect(page.getByText('게시글을 수정했어요.')).toBeVisible()
  await expect(post.getByText(edited)).toBeVisible()
  await expect(post.getByText(/· 수정됨/)).toBeVisible()
  await expect(post.getByText('카페', { exact: true })).toBeVisible()
  await pageB.reload()
  await selectCity(pageB, 'Seoul', '서울')
  await expect(postB.getByText(edited)).toBeVisible()
  await expect(postB.getByText(/· 수정됨/)).toBeVisible()

  // 지우면 둘 다에게서 사라짐
  await post.hover()
  await post.getByRole('button', { name: '게시글 삭제' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '확인' }).click()
  await expect(page.getByText('게시글을 삭제했어요.')).toBeVisible()
  await expect(post).toHaveCount(0)
  await pageB.reload()
  await selectCity(pageB, 'Seoul', '서울')
  await expect(pageB.getByText('아직 게시글이 없어요.')).toBeVisible() // 피드를 다 불러온 뒤에 없는지 봄
  await expect(postB).toHaveCount(0)
  expect(errors).toEqual([])
  await other.close()
})
