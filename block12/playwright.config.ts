import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:5182',
    launchOptions: process.env.BLOCK12_CHROMIUM ? { executablePath: process.env.BLOCK12_CHROMIUM } : {},
  },
  webServer: {
    command: 'npm run dev:web',
    url: 'http://127.0.0.1:5182',
    reuseExistingServer: false,
  },
});
