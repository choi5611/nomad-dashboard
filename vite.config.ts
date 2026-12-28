import path from "path"
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // 공개 저장소라 소스맵을 공개해도 새로 드러나는 것이 없음. Sentry가 받아 가서 오류 위치를 원본 코드 줄로 보여 줌
  build: { sourcemap: true },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
    // .claude/worktrees 안의 작업 복사본까지 테스트로 잡지 않게
    exclude: [...configDefaults.exclude, '.claude/**'],
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary', 'html'],
      // 기준선(2026-12-22 dev 기준 약 78/75/73/78%에서 1%p 여유). 떨어지면 npm run test:coverage(CI)가 실패, 오르면 같이 올린다
      thresholds: { statements: 77, branches: 74, functions: 72, lines: 77 },
    },
  },
})
