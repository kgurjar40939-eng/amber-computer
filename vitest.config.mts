import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// Unit tests only; the Playwright specs in e2e/ are run by `npm run test:e2e`.
export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared') } },
  test: { include: ['tests/**/*.test.ts'] },
})
