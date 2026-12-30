// The clipboard, in each engine. Chromium lets a page read it, once a context has the permission.
// WebKit knows no such permission, and Playwright refuses its name, so there it is read as a person
// would: by pasting into a box.
const clipboardPermissions = (browserName) => (browserName === 'chromium' ? ['clipboard-read', 'clipboard-write'] : []);

async function readClipboard(page) {
  if (page.context().browser().browserType().name() === 'chromium') return page.evaluate(() => navigator.clipboard.readText());
  await page.evaluate(() => {
    const box = document.createElement('textarea');
    box.id = 'paste-here';
    document.body.append(box);
    box.focus();
  });
  await page.keyboard.press('ControlOrMeta+V');
  const box = page.locator('#paste-here');
  const text = await box.inputValue();
  await box.evaluate((el) => el.remove());
  return text;
}

module.exports = { clipboardPermissions, readClipboard };
