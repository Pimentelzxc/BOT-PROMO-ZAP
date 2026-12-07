import { defineConfig, devices } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { parse } from 'dotenv';
const environment = parse(readFileSync(new URL('./.env', import.meta.url)));
export default defineConfig({
  testDir: './tests/production',
  testMatch: 'pwa.spec.ts',
  timeout: 30000,
  use: {
    baseURL:
      process.env.VORKA_DOCKER_TEST_URL || `http://127.0.0.1:${environment.VORKA_WEB_PORT || 8080}`,
    ...devices['Desktop Chrome'],
  },
});
