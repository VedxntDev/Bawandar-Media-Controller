// Run against local files by default, or supply the deployed page as the first argument.
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { chromium } = require("playwright");

async function verify(browser) {
  const url = process.argv[2] || pathToFileURL(resolve(__dirname, "../docs/index.html")).href;
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.setDefaultTimeout(8000);
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  const q = (selector) => page.locator(selector);
  assert.equal(await q("html").getAttribute("data-theme"), "dark");
  assert(await q("#motion").isHidden());
  assert(await q("#wind").isHidden());
  await q("#theme").click();
  await page.reload();
  assert.equal(await q("html").getAttribute("data-theme"), "light");
  assert.equal(await q("#theme").getAttribute("aria-label"), "Switch to dark mode");
  await q("#theme").click();
  assert.equal(await q("html").getAttribute("data-theme"), "dark");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 390, 430, 768, 960, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "overflow at " + width,
    );
  }
  for (const [width, height] of [
    [390, 844],
    [768, 1024],
    [1024, 1366],
    [1366, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    await page.setViewportSize({ width, height });
    const bottom = await q(".hero").evaluate((e) => e.getBoundingClientRect().bottom);
    assert(Math.abs(bottom - height) < 12, "hero should fill the opening screen at " + width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await q("#menu-toggle").click();
  await q("#menu a[href='#features']").click();
  assert(await q("#menu").isHidden());
  await q("#record-toggle").click();
  assert.equal(await q(".playlist.stopped").count(), 1);
  assert.equal(await q("#level").textContent(), "Paused");
  assert.equal(await q(".player.playing").count(), 0);
  await q("#record-toggle").click();
  assert.equal(await q(".playlist.stopped").count(), 0);
  assert.equal(await q("#level").textContent(), "74%");
  await q("#clip").click();
  assert.equal(await q("#level").textContent(), "18%");
  await q("#call").click();
  assert.equal(await q("#level").textContent(), "Paused");
  assert.equal(await q("#record-toggle span").textContent(), "Resume Spotify");
  await q("#call").click();
  assert.equal(await q("#level").textContent(), "18%");
  await q("#clip").click();
  await page.waitForFunction(() => document.querySelector("#level").textContent === "74%");
  await q("#batch").click();
  assert.equal(await q(".playing").count(), 0);
  await q("#batch").click();
  assert.equal(await q(".playing").count(), 1);
  await q(".player [data-step='1']").first().click();
  assert.equal(await q(".player strong").first().textContent(), "Side A");
  await q(".player input").first().press("Home");
  assert.equal(await q(".player input").first().inputValue(), "0");
  await q("[data-platform='pc']").click();
  await q("[data-key='Y']").click();
  assert.equal(await q(".mod").textContent(), "Alt");
  assert.equal(await q(".letter").textContent(), "Y");
  await q("[data-platform='mac']").click();
  await q("[data-single]").click();
  assert.equal(await q(".mod").textContent(), "Option");
  assert.equal(await q(".key-stage.single").count(), 1);
  await q("summary").first().click();
  assert.equal(await q("details[open]").count(), 1);
  await q(".watch").click();
  await page.waitForFunction(() => document.querySelector("video").currentTime > 0);
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.querySelector("video").paused);
  for (const link of await q("[data-install]").all()) {
    if ((await link.getAttribute("href")).startsWith("https://chromewebstore.google.com/")) continue;
    await link.click();
    await q("#setup[open]").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), q("#setup [download]").click()]);
    assert.equal(await download.failure(), null);
    assert.match(download.suggestedFilename(), /bawandar-.*\.zip/);
    await q("#setup .close").click();
  }
  await q("footer").scrollIntoViewIfNeeded();
  await page.waitForFunction(() => [...document.images].every((i) => i.naturalWidth > 0));
  // Compare frames in the page so a failure does not dump a large canvas into the test log.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(url);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await q("#motion").waitFor();
  const windMoved = () =>
    q("#wind").evaluate(async (canvas) => {
      const frame = () => canvas.toDataURL();
      const initial = frame();
      await new Promise((done) => setTimeout(done, 180));
      return frame() !== initial;
    });
  await page.waitForFunction(() => document.querySelector("#wind").width > 400);
  assert(await windMoved(), "the wind should be animated");
  await q("#motion").click();
  assert.equal(await windMoved(), false);
  await page.reload();
  assert.equal(await q("#motion").getAttribute("aria-label"), "Resume motion");
  assert.equal(await windMoved(), false);
  await q(".watch").click();
  assert.equal(await q("#demo").evaluate((e) => getComputedStyle(e).opacity), "1");
  await page.keyboard.press("Escape");
  await q("#motion").click();
  assert(await windMoved());
  await q("#theme").click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === "light");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert(await q("#wind").isHidden());
  assert.deepEqual(errors, []);
  console.log("Website checks passed", url);
}

(async () => {
  const browser = await chromium.launch();
  try {
    await verify(browser);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
