import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/vercel',
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:5176',
    ...devices['Desktop Chrome'],
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build:front && npm run preview -w front -- --port 5176 --strictPort',
    url: 'http://127.0.0.1:5176',
    env: { VERCEL: '1', VITE_API_ORIGIN: 'https://api.vorka.example' },
    reuseExistingServer: false,
    timeout: 120000,
  },
});
