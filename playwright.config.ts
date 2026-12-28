import { defineConfig, devices } from '@playwright/test'

// e2e는 *.e2e.ts만 (vitest의 *.test/*.spec 패턴과 겹치지 않게)
// 배포와 같은 빌드 결과(vite preview)로 돌린다: 개발 서버와 번들·청크가 다르고, 서비스 워커는 운영 빌드에서만 등록된다
// CI 러너는 GPU가 없어 지구본을 소프트웨어로 그리므로 느리다. 브라우저 2개를 동시에 돌리면 CPU가 부족해
// supabase 인증 락 대기가 시간 초과로 중단(AbortError)되므로 CI에선 1개씩, 넉넉한 시간으로 돌린다.
const isCI = !!process.env.CI
const PORT = 4173

// Cloudflare가 공개한 테스트용 Turnstile site key(항상 통과). 실제 키는 운영 주소에서만 통해 localhost 빌드에선 로그인이 막힘 (CI는 ci.yml checks env)
export const TURNSTILE_TEST_KEY = '1x00000000000000000000AA'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  // e2e/local은 로컬 Supabase용 (playwright.local.config.ts)
  testIgnore: 'local/**',
  timeout: isCI ? 60_000 : 30_000,
  workers: isCI ? 1 : undefined,
  retries: isCI ? 1 : 0,
  expect: { timeout: 10_000 },
  // github: 재시도로 통과한 테스트(flaky)도 실패 주석으로 실행 화면에 남겨 숨지 않게
  reporter: isCI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // 화면 글자는 브라우저 언어를 따름(D-56) → 테스트는 한국어 화면으로 고정
    locale: 'ko-KR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    env: { VITE_TURNSTILE_SITE_KEY: TURNSTILE_TEST_KEY },
    // CI는 앞 단계에서 이미 빌드함. 포트를 다른 서버가 쓰고 있으면 그 서버로 돌지 않고 실패한다
    command: `${isCI ? '' : 'npm run build && '}npm run preview -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
