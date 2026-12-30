// Playwright e2e config for the Neel Hugo theme.
// Drives the bundled exampleSite via `hugo server` and asserts rendered behaviour
// (templates, taxonomy wiring, the Topics feature, the archive's topic sidebar, responsive).
// Run: `npm test`  (browsers: `npx playwright install chromium`).
const { defineConfig, devices } = require('@playwright/test');

const PORT = Number(process.env.HUGO_TEST_PORT || 1314);
const baseURL = `http://localhost:${PORT}`;
// The same demo with its homepage on the Taj skin (tests/taj-home), whose homepage is a design of its
// own: the next port up. Specs reach it as process.env.NEEL_TAJ_HOME.
const TAJ_PORT = PORT + 1;
process.env.NEEL_TAJ_HOME = `http://localhost:${TAJ_PORT}`;

// Hugo serves exampleSite from memory; the theme resolves via exampleSite/themes/neel.
const serve = (port, args = '') => ({
  command: `hugo server --port ${port} --bind 127.0.0.1 --disableFastRender --renderToMemory${args}`,
  cwd: 'exampleSite',
  url: `http://localhost:${port}`,
  reuseExistingServer: !process.env.CI,
  timeout: 60_000,
});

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
    // Safari's engine, for what is most likely to differ there: the copy button (@clipboard) and the
    // homepage's tiles (@safari). Asked for by name, as it needs a browser of its own: NEEL_WEBKIT=1 npx playwright test --project=webkit
    ...(process.env.NEEL_WEBKIT
      ? [{ name: 'webkit', use: { ...devices['Desktop Safari'] }, grep: /@clipboard|@safari/ }]
      : []),
  ],
  webServer: [serve(PORT), serve(TAJ_PORT, ' --config ../tests/taj-home/hugo.toml,hugo.toml')],
});
