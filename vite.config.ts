/// <reference types="vitest/config" />
import path from "path"
import { defineConfig } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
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
