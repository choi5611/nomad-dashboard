import { test, expect, type Page } from '@playwright/test'

// N12 회귀: 한 도시 글이 10개를 넘으면 피드 스크롤 영역이 화면 아래로 넘쳐 마지막 카드가 잘리고 다음 페이지를 안 불러오던 문제.
// 쓰기 없음: 피드 조회(searchable_posts)만 가짜 글 25개(10·10·5개 3페이지)로 바꿔 끼운다. 도시 목록 등 나머지는 운영 읽기.

const TOTAL = 25
const fakePosts = Array.from({ length: TOTAL }, (_, i) => ({
  id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
  content: `E2E 가짜 글 ${i + 1}`,
  category: 'experience',
  // 최신 글부터 1분 간격
  created_at: new Date(Date.UTC(2026, 0, 1) - i * 60_000).toISOString(),
  author_id: '00000000-0000-4000-8000-ffffffffffff',
  author_username: 'e2e',
  author_avatar_url: null,
  image_urls: null,
  likes_count: 0,
  comments_count: 0,
  city_id: 'tokyo',
}))

// 피드 조회를 커서(created_at=lt.…)·limit대로 잘라 돌려준다. 다음 페이지 요청(커서)을 모은다
async function fakeFeed(page: Page) {
  const cursors: string[] = []
  await page.route(/\/rest\/v1\/searchable_posts\?/, (route) => {
    const url = new URL(route.request().url())
    const before = url.searchParams.get('created_at')?.replace(/^lt\./, '')
    const limit = Number(url.searchParams.get('limit') ?? TOTAL)
    if (before) cursors.push(before)
    return route.fulfill({ json: fakePosts.filter((p) => !before || p.created_at < before).slice(0, limit) })
  })
  return cursors
}

test('피드: 스크롤 영역이 화면 안에서 끝나고, 끝까지 내리면 다음 페이지를 불러와 마지막 글까지 보인다 (N12)', async ({ page, isMobile }) => {
  test.setTimeout(120_000) // 지구본을 소프트웨어로 그려 느린 러너에서도 넉넉히
  // 첫 화면 나라 감지는 맞는 도시가 없는 나라로 (막기만 하면 브라우저 언어로 도시를 골라 테스트 중에 사이드바가 바뀜)
  await page.route(/ipapi\.co/, (r) => r.fulfill({ json: { country_code: 'AQ' } }))
  const cursors = await fakeFeed(page)
  await page.goto('/')
  if (isMobile) {
    await page.locator('nav').getByRole('button', { name: 'Feed', exact: true }).click()
  } else {
    await page.getByPlaceholder(/어디로 떠날까요/).fill('Tokyo')
    await page.getByRole('button', { name: /^Tokyo .*Activated/ }).click()
  }

  const sidebar = page.locator('div.fixed.z-50', { has: page.getByRole('heading', { level: 2 }) })
  const cards = sidebar.getByText(/^E2E 가짜 글 \d+$/)
  await expect(cards).toHaveCount(10, { timeout: 30_000 })

  const scroller = sidebar.locator('.overflow-y-auto').first()
  // 스크롤 영역·마지막 카드의 아래 끝과, 화면에서 실제로 보이는 아래 끝(모바일은 하단 내비게이션 위)
  const bottoms = () =>
    scroller.evaluate((el) => {
      const texts = [...el.querySelectorAll('p, span, div')].filter((e) => /^E2E 가짜 글 \d+$/.test(e.textContent ?? ''))
      const last = texts[texts.length - 1]
      return {
        scroller: el.getBoundingClientRect().bottom,
        lastCard: (last?.closest('.group') ?? last)?.getBoundingClientRect().bottom ?? Infinity,
        visible: document.querySelector('nav.fixed')?.getBoundingClientRect().top ?? window.innerHeight,
      }
    })
  const before = await bottoms()
  expect(before.scroller, '스크롤 영역 아래 끝이 화면 안').toBeLessThanOrEqual(before.visible + 1)

  // 끝까지 내릴 때마다 다음 페이지 (10 → 20 → 25)
  for (const count of [20, 25]) {
    await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(cards).toHaveCount(count, { timeout: 30_000 })
  }

  // 끝까지 내리면 마지막 글 카드가 잘리지 않고 다 보인다
  await scroller.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  const after = await bottoms()
  expect(after.lastCard, '마지막 카드 아래 끝').toBeLessThanOrEqual(Math.min(after.scroller, after.visible) + 1)

  // 2·3페이지를 한 번씩만 부르고, 5개짜리 마지막 페이지 뒤로는 더 부르지 않는다
  expect(cursors).toEqual([fakePosts[9].created_at, fakePosts[19].created_at])
})
