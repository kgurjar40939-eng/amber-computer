import { defineConfig } from '@playwright/test'

// Manual checks against real services (e.g. e2e/real-model.check.ts): npx playwright test --config e2e/check.config.ts
export default defineConfig({ testDir: '.', testMatch: '*.check.ts', timeout: 600_000, workers: 1, reporter: 'list', outputDir: '../out/checks' })
