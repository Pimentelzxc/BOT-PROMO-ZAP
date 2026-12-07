import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testIgnore: ['**/production/**', '**/vercel/**'],
  fullyParallel: true,
  timeout: 30000,
  use: { baseURL: 'http://127.0.0.1:5173', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60000,
    // O servidor de teste não utiliza as integrações privadas do .env local.
    env: {
      SUPABASE_URL: '',
      SUPABASE_ANON_KEY: '',
      SUPABASE_SERVICE_ROLE_KEY: '',
      ADMIN_EMAILS: '',
      EVOLUTION_API_URL: '',
      EVOLUTION_API_KEY: '',
      DISCOVERY_WORKER_ENABLED: 'false',
      RADAR_WORKER_ENABLED: 'false',
      TELEGRAM_NOTIFICATIONS_ENABLED: 'false',
    },
  },
});
