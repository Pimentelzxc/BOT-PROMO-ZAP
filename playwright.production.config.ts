import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests/production',
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:5174', ...devices['Desktop Chrome'] },
  webServer: {
    command: 'npm run preview -w front -- --port 5174',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: !process.env.CI,
  },
});
