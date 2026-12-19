import { defineConfig } from '@playwright/test'

// Tests of the whole app: the built app runs in Electron, as a user would run it.
// `npm run test:e2e` builds the app into .tmp/e2e first.
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  outputDir: '.tmp/e2e-results',
  use: { trace: 'retain-on-failure' }
})
