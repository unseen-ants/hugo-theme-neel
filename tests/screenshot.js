// page.screenshot(), taken again when Chromium hands back an empty frame.
//
// Page.captureScreenshot fails with "Unable to capture screenshot" when its copy of the rendered frame
// comes back empty. On GitHub's runner (2 CPUs, no GPU, two test workers and a Hugo server) that
// happened once in some fourteen runs of focus.spec's ring tests, and never in 180 runs of them here.
// The page is as it was, so the capture is taken again, after two animation frames, up to three times in
// all. Any other error, and a third empty frame, still fails the test.
async function screenshot(page, options) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await page.screenshot(options);
    } catch (err) {
      if (attempt >= 3 || !/Unable to capture screenshot/.test(err.message)) throw err;
      await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    }
  }
}

module.exports = { screenshot };
