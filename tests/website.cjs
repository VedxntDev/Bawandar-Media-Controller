// Run against local files by default, or supply the deployed page as the first argument.
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
const { chromium } = require("playwright");

async function checkChangelog(page, home) {
  const q = (selector) => page.locator(selector);
  const nextToFAQ = q('#menu a[href="#faq"] + a');
  assert.equal(await nextToFAQ.textContent(), "Changelog");
  const blog = new URL("changelog.html", home).href;
  await q("#theme").click();
  await nextToFAQ.click();
  await page.waitForURL(blog);
  assert.equal(await q("html").getAttribute("data-theme"), "light");
  assert.equal(await q("#menu [aria-current='page']").textContent(), "Changelog");
  await q("#theme").click();
  await page.evaluate(() => document.fonts.ready);
  const releases = await q(".entries article").evaluateAll((nodes) => nodes.map((node) => node.id));
  assert.equal(releases[0], "dashboard-preview-3");
  // Check the published ZIP independently of the next extension build.
  const stable = await q(".release-index a").filter({ hasText: "Stable" }).getAttribute("href");
  assert.equal(stable, "#" + releases[1]);
  const [preview] = await Promise.all([page.waitForEvent("download"), q(".preview-download").click()]);
  assert.equal(preview.suggestedFilename(), "bawandar-dashboard-preview-3.zip");
  assert.equal(await preview.failure(), null);
  assert.deepEqual(releases.slice(-3), ["v1.2.1", "v1.2.0", "v1.1.0"]);
  assert.deepEqual(
    await q(".release-index a").evaluateAll((nodes) => nodes.map((node) => node.hash.slice(1))),
    releases,
  );
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    assert(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "changelog overflow at " + width,
    );
    assert(
      await q(".heading h1").evaluate(
        (el) => el.offsetHeight < 1.2 * parseFloat(getComputedStyle(el).fontSize),
      ),
    );
  }
  // Avoid overwriting the system clipboard while testing the share controls.
  await page.evaluate(() =>
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text) => {
          window.copied = text;
        },
      },
    }),
  );
  for (const version of releases) {
    const link = q('.release-index a[href="#' + version + '"]');
    await link.click();
    await page.waitForURL(blog + "#" + version);
    await page.waitForFunction(
      (id) => document.querySelector(".release-index [aria-current]")?.hash === "#" + id,
      version,
    );
    const post = q('article[id="' + version + '"]');
    assert(await post.locator("time").getAttribute("datetime"));
    await post.locator(".permalink").click();
    assert.equal(await page.evaluate(() => window.copied), blog + "#" + version);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(blog + "#v1.2.0");
  await page.reload();
  await page.waitForFunction(
    () => document.querySelector(".release-index [aria-current]")?.hash === "#v1.2.0",
  );
  await q('.release-index a[href="#dashboard-preview-3"]').click();
  await page.waitForURL(blog + "#dashboard-preview-3");
  assert(
    await q("article h2")
      .first()
      .evaluate(
        (el) =>
          el.getBoundingClientRect().top >
          document.querySelector(".release-index").getBoundingClientRect().bottom,
      ),
  );
  const install = q("header [data-install]");
  if (!(await install.getAttribute("href")).startsWith("https://chromewebstore.google.com/")) {
    await install.click();
    assert.equal(
      await q("#setup[open] [download]").getAttribute("href"),
      "bawandar-" + stable.slice(2) + ".zip",
    );
    await page.keyboard.press("Escape");
  }
  await q("#menu-toggle").click();
  await q('#menu a[href="index.html#faq"]').click();
  await page.waitForURL(new URL("index.html#faq", home).href);
  await q("#menu-toggle").click();
  await nextToFAQ.click();
  await page.waitForURL(blog);
  await q("header .brand").click();
  await page.waitForURL(new URL("index.html", home).href);
  assert.equal(await q("html").getAttribute("data-theme"), "dark");
}

async function checkSessions(page) {
  const q = (selector) => page.locator(selector);
  const isPlaying = () =>
    page.waitForFunction(() => {
      const audio = document.querySelector("#sample");
      return !audio.paused && audio.currentTime > 0;
    });
  const paused = () => q("#sample").evaluate((audio) => audio.paused);
  assert(await paused());
  assert.equal(await q("#sample").getAttribute("src"), null);
  // Both simulations work before someone opts into sound.
  await q("#clip").click();
  assert.equal(await q("#level").textContent(), "18%");
  await q("#call").click();
  assert.equal(await q("#level").textContent(), "Paused");
  await q("#call").click();
  await q("#clip").click();
  await page.waitForFunction(() => document.querySelector("#level").textContent === "74%");
  assert(await paused());
  assert.equal(await q("#sample").getAttribute("src"), null);
  await q("#demo-gain").fill("300");
  assert.equal(await q(".gain-head output").textContent(), "300%");
  await q('[data-tone="bass"]').click();
  await q("#compare").click();
  assert.equal(await q("#demo-gain").inputValue(), "100");
  assert.equal(await q("[data-tone=default]").getAttribute("aria-pressed"), "true");
  await q("#compare").click();
  assert.equal(await q(".dial input").inputValue(), "300");
  assert.equal(await q("#demo-gain").inputValue(), "300");
  await q(".dial input").press("ArrowUp");
  assert.equal(await q("#demo-gain").inputValue(), "301");
  await q("#gain-reset").click();
  assert.equal(await q("#demo-gain").inputValue(), "100");
  assert.equal(await q('[data-tone="bass"]').getAttribute("aria-pressed"), "true");
  assert(await paused());
  await q('[data-tone="default"]').click();
  await q("#audition").click();
  await isPlaying();
  assert.equal(await q(".woofer .light-ring").count(), 2);
  const checkRings = async (lit) => {
    await page.waitForFunction((lit) => {
      const rings = document.querySelectorAll(".light-ring");
      return [...rings].every((ring) => Number(getComputedStyle(ring).opacity) === Number(lit));
    }, lit);
  };
  await checkRings(true);
  assert.equal(await q(".light-ring").first().evaluate((ring) => getComputedStyle(ring).animationName), "none");
  await q("#demo-gain").fill("0");
  await checkRings(false);
  await q("#gain-reset").click();
  await checkRings(true);
  await q("#track-next").click();
  assert.equal(await q("#dock-track").textContent(), "Side A");
  await q("#track-prev").click();
  assert.equal(await q("#dock-track").textContent(), "Midnight Signal");
  await q(".reel-hit").click();
  assert(await paused());
  await checkRings(false);
  assert.equal(await q("#dock-state").textContent(), "Paused for Shorts");
  assert.equal(await q("#compact-state").textContent(), "Spotify paused");
  await q("#short-swipe").click();
  assert.equal(await q("#reel-title").textContent(), "Kyoto after dark");
  assert(await paused());
  await q("#short-prev").click();
  assert.equal(await q("#reel-title").textContent(), "Lisbon at sunset");
  await q("#short-toggle").click();
  assert.equal(await q(".shorts.resuming").count(), 1);
  await isPlaying();
  await q("#call").click();
  await q("#short-toggle").click();
  await q("#call").click();
  assert(await paused(), "Ending a call must respect a Short still playing");
  await q("#short-toggle").click();
  await isPlaying();
  await q(".vinyl-toggle").click();
  await q("#short-toggle").click();
  await q("#short-toggle").click();
  assert.equal(await q(".shorts.resuming").count(), 0, "Keep a manually paused record paused");
  assert(await paused());
  await q("#record-toggle").click();
  await isPlaying();
  if (page.url().startsWith("https:"))
    await page.waitForFunction(() => document.querySelector("#sample-db").textContent !== "— dB");
  await q("#clip").click();
  assert.equal(await q("#level").textContent(), "18%");
  // Let the simulated clip end naturally.
  await q(".player input")
    .last()
    .evaluate((input) => {
      input.value = Number(input.max) - 1;
      input.dispatchEvent(new Event("input"));
    });
  await page.waitForFunction(() => document.querySelector("#level").textContent === "74%");
  assert.equal(await q("#clip span").textContent(), "Play clip");
  await q("#clip").click();
  await q("#duck-level").selectOption("8");
  assert.equal(await q("#level").textContent(), "8%");
  await q("#call").click();
  assert(await paused());
  assert.equal(await q("#level").textContent(), "Paused");
  await q("#call").click();
  await isPlaying();
  assert.equal(await q("#level").textContent(), "8%");
  for (const [title, src] of [
    ["Side A", "side-a"],
    ["Quiet Weather", "weather"],
    ["Midnight Signal", "midnight"],
  ]) {
    await q(".player [data-step='1']").first().click();
    await isPlaying();
    assert.equal(await q("#sample").getAttribute("src"), "assets/" + src + ".mp3");
    assert.equal(await q(".player strong").first().textContent(), title);
  }
  await q(".player input").first().press("Home");
  await q(".player input").first().press("PageUp");
  await page.waitForFunction(() => document.querySelector("#sample").currentTime > 2);
  await q("[data-solo]").last().click();
  assert(await paused());
  assert.equal(await q("#batch").textContent(), "Resume all");
  await q("#batch").click();
  await isPlaying();
  assert.equal(await q(".player.playing").count(), 2);
  await q("footer").scrollIntoViewIfNeeded();
  assert(await q(".sound-stop").evaluate((el) => el.getBoundingClientRect().top >= 0));
  await q(".sound-stop").click();
  assert(await paused());
  assert.equal(await q("#audition").getAttribute("aria-pressed"), "false");
  await q("#audition").click();
  await isPlaying();
  await q("#audition").click();
  assert(await paused());
  await checkRings(false);

  if ((await q("header [data-install]").getAttribute("aria-haspopup")) === "dialog") {
    await page.evaluate(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: async (text) => {
            window.copied = text;
          },
        },
      }),
    );
    await q("header [data-install]").click();
    await q("#setup .desktop-link").click();
    const home = new URL(page.url());
    assert.equal(
      await page.evaluate(() => window.copied),
      home.protocol === "file:" ? "https://bawandar-sigma.vercel.app/" : new URL("./", home).href,
    );
    await page.keyboard.press("Escape");
  }
}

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
  const windMoved = () =>
    q("#wind").evaluate(async (canvas) => {
      const frame = () => canvas.toDataURL();
      const initial = frame();
      await new Promise((done) => setTimeout(done, 180));
      return frame() !== initial;
    });
  assert(await q("#motion").isHidden());
  assert(await q("#wind").isVisible());
  assert.equal(await windMoved(), false, "reduced motion keeps a still ASCII frame");
  assert(
    await q("#wind").evaluate((canvas) => {
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 150);
    }),
    "the still frame should contain visible glyphs",
  );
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
    const [left, right] = await q(".shorts .playback-bar").evaluateAll((bars) =>
      bars.map((bar) => {
        const { top, width, left } = bar.getBoundingClientRect();
        return { top, width, left, clipped: bar.scrollWidth > bar.clientWidth };
      }),
    );
    assert(!left.clipped && !right.clipped, "player controls overflow at " + width);
    assert(Math.abs(left.width - right.width) < 1);
    if (width > 760) assert(Math.abs(left.top - right.top) < 1);
    else assert(right.top > left.top && right.left === left.left);
  }
  for (const [width, height] of [
    [375, 667],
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
    if (width <= 768 || height > width) {
      assert(
        await q("#wind").evaluate(
          (canvas) =>
            canvas.getBoundingClientRect().bottom <=
            document.querySelector("#hero-title").getBoundingClientRect().top + 1,
        ),
        "the mobile tornado should clear the headline",
      );
    }
  }
  await checkChangelog(page, url);
  assert.equal(await q(".hero audio, .hero .watch, .hero .sampler").count(), 0);
  assert(await q("header [data-install]").isHidden());
  assert(await q(".hero [data-install]").isVisible());
  await checkSessions(page);
  await page.goto(url);
  await page.reload();
  await page.setViewportSize({ width: 390, height: 844 });
  await q("#menu-toggle").click();
  assert(
    await q("#menu a")
      .first()
      .evaluate((link) => link === document.activeElement),
  );
  await page.keyboard.press("Escape");
  assert.equal(await q("#menu-toggle").getAttribute("aria-expanded"), "false");
  assert(await q("#menu-toggle").evaluate((button) => button === document.activeElement));
  await page.keyboard.press("Enter");
  await q("#menu a[href='#features']").click();
  await q("#menu a[href='#features'][aria-current='location']").waitFor({ state: "attached" });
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
  const services = q(".services");
  await services.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector(".services").classList.contains("running"));
  const ticker = await services.evaluate(async (node) => {
    const track = node.querySelector(".service-track");
    const lists = [...node.querySelectorAll("ul")];
    const start = getComputedStyle(track).transform;
    await new Promise((done) => setTimeout(done, 250));
    const moved = getComputedStyle(track).transform;
    return {
      listCount: lists.length,
      hiddenCopy: lists[1]?.getAttribute("aria-hidden"),
      equalWidths:
        Math.abs(lists[0].getBoundingClientRect().width - lists[1].getBoundingClientRect().width) <= 1,
      moved: start !== moved,
    };
  });
  assert.equal(ticker.listCount, 2);
  assert.equal(ticker.hiddenCopy, "true");
  assert(ticker.equalWidths, "service lists must share one width for seamless looping");
  assert(ticker.moved, "the service ticker should scroll");
  const hoveredItem = q(".services ul").first().locator("li").nth(1);
  const itemBox = await hoveredItem.boundingBox();
  await page.mouse.move(itemBox.x + itemBox.width / 2, itemBox.y + itemBox.height / 2);
  await page.waitForFunction(() => document.querySelector(".services").classList.contains("holding"));
  const pausedState = await services.evaluate(async (node) => {
    const track = node.querySelector(".service-track");
    const active = node.querySelector("li.highlight");
    const before = getComputedStyle(track).transform;
    await new Promise((done) => setTimeout(done, 250));
    return {
      playState: getComputedStyle(track).animationPlayState,
      stayedPaused: before === getComputedStyle(track).transform,
      hasHighlight: Boolean(active),
      bufferAnim: active ? getComputedStyle(active, "::before").animationName : "",
    };
  });
  assert.equal(pausedState.playState, "paused");
  assert(pausedState.stayedPaused, "hovering should pause the ticker");
  assert(pausedState.hasHighlight && pausedState.bufferAnim === "service-buffer");
  await page.mouse.move(10, 10);
  await page.waitForFunction(() => !document.querySelector(".services").classList.contains("holding"));
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert(await q("#wind").isVisible());
  assert.equal(await windMoved(), false, "reduced motion keeps a still ASCII frame");
  await page.waitForFunction(() => !document.querySelector(".services").classList.contains("running"));
  assert(await q(".services ul[aria-hidden]").isHidden());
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
