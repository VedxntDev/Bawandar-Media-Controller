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
  for (const width of [320, 390, 430, 768, 960, 1024, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "overflow at " + width,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await q("#menu-toggle").click();
  await q("#menu a[href='#features']").click();
  assert(await q("#menu").isHidden());
  await q("#clip").click();
  assert.equal(await q("#level").textContent(), "18%");
  await q("#call").click();
  assert.equal(await q("#level").textContent(), "Paused");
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
