import { defineConfig, devices } from '@playwright/test'
import base, { TURNSTILE_TEST_KEY } from './playwright.config'
import { LOCAL } from './e2e/local/env'

// 로그인·쓰기 e2e (TEST-02): 로컬 Supabase에 붙인 빌드로 e2e/local/*.e2e.ts를 돌린다. 운영 DB는 건드리지 않음
// 먼저: supabase start --workdir e2e && bash e2e/local/db.sh   (실행: npm run test:e2e:local)
export default defineConfig({
  ...base,
  testDir: './e2e/local',
  testIgnore: [],
  // 두 계정이 차례로 로그인하는 흐름이라 테스트 하나가 길다. CI(GPU 없음)에선 친구·1:1이 72초 걸려서 두 배 넘게 여유
  timeout: 180_000,
  // 테스트마다 같은 DB를 비우고 새로 채우므로(seed.ts) 파일 사이에도 한 번에 하나씩
  workers: 1,
  fullyParallel: false,
  projects: [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    ...base.webServer,
    // 타입 검사는 checks job이 함. 운영 .env 대신 로컬 주소로 빌드 (이미 있는 환경 변수가 .env보다 우선)
    command: 'npx vite build && npm run preview -- --port 4173 --strictPort',
    env: { VITE_SUPABASE_URL: LOCAL.url, VITE_SUPABASE_ANON_KEY: LOCAL.anonKey, VITE_TURNSTILE_SITE_KEY: TURNSTILE_TEST_KEY },
    timeout: 180_000,
  },
})
