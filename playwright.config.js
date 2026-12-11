// Playwright e2e config for the Neel Hugo theme.
// Drives the bundled exampleSite via `hugo server` and asserts rendered behaviour
// (templates, taxonomy wiring, the Topics feature, the archive's topic sidebar, responsive).
// Run: `npm test`  (browsers: `npx playwright install chromium`).
const { defineConfig, devices } = require('@playwright/test');

const PORT = Number(process.env.HUGO_TEST_PORT || 1314);
const baseURL = `http://localhost:${PORT}`;

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    // Escape hatch for sandboxes that ship a pre-installed Chromium whose build
    // number doesn't match this Playwright release (where `playwright install`
    // isn't available). Unset → Playwright resolves its own browser as usual.
    ...(process.env.NEEL_CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.NEEL_CHROMIUM_PATH } }
      : {}),
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  // Hugo serves exampleSite from memory; the theme resolves via exampleSite/themes/neel.
  webServer: {
    command: `hugo server --port ${PORT} --bind 127.0.0.1 --disableFastRender --renderToMemory`,
    cwd: 'exampleSite',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
