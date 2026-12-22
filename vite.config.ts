/// <reference types="vitest/config" />
import path from "path"
import { defineConfig } from 'vite'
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
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      reporter: ['text-summary', 'html'],
      // 기준선(2026-12 기준 약 64/62/59/65%에서 1%p 여유). 떨어지면 npm run test:coverage(CI)가 실패, 오르면 같이 올린다
      thresholds: { statements: 62, branches: 60, functions: 58, lines: 63 },
    },
  },
})
