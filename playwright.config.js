import { defineConfig, devices } from '@playwright/test'

const port = process.env.SNOWPACK_WATCH ? 4179 : 4178
const baseURL = 'http://127.0.0.1:' + port + '/snowboard-checklist/'

export default defineConfig({
  testDir: './e2e',
  forbidOnly: true,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  timeout: 45000,
  use: { baseURL, locale: 'zh-CN', screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    ...(process.platform === 'darwin' ? [] : [{ name: 'firefox', use: { ...devices['Desktop Firefox'] } }]),
    { name: 'mobile-webkit', use: { ...devices['iPhone 13'] } }
  ],
  webServer: [{
    command: 'vite preview --base=/snowboard-checklist/ --host 127.0.0.1 --strictPort --port ' + port,
    url: baseURL
  }, {
    command: 'node apps/proxy/server.mjs',
    env: { AI_PROVIDER: 'mock', PROXY_PORT: '8788' },
    url: 'http://127.0.0.1:8788/health'
  }]
})
