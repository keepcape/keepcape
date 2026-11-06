import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: 0,
  timeout: 60_000,
  use: {
    channel: 'chrome',
    viewport: { width: 1280, height: 800 },
    baseURL: 'http://127.0.0.1:5151',
  },
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 5151',
    port: 5151,
    reuseExistingServer: true,
  },
})
