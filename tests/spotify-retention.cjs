const assert = require("node:assert/strict");

// The Chromium test supplies an already playing Spotify tab and a real MV3 worker.
// Move only the recorded pause time back so the tests don't need a three-hour wait.
module.exports = async function testSpotifyRetention({ ctx, w, music, popup, url }) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  let id = await w.evaluate(
    async () => (await chrome.tabs.query({ url: "https://open.spotify.com/*" }))[0].id,
  );
  const card = popup.locator(".card").filter({ has: popup.locator(".art-fallback.spotify") });
  const play = card.locator('[data-action="toggle"]');
  const open = async () => {
    await popup.goto(url);
    await wait(500); // Include the asynchronous player scan, not just the cache paint.
  };
  const age = async (minutes, dropCache = false) => {
    await popup.goto("about:blank");
    return w.evaluate(
      async ({ id, minutes, dropCache }) => {
        const state = await getSessionState();
        const pausedAt = Date.now() - minutes * 60000;
        state.lastActiveAt[id] = pausedAt;
        if (dropCache) delete state.cache[id];
        await saveSessionState(state);
        return pausedAt;
      },
      { id, minutes, dropCache },
    );
  };
  const snapshot = () =>
    w.evaluate(async (id) => {
      const state = await getSessionState();
      return {
        tracked: state.activeIds.includes(id),
        pausedAt: state.lastActiveAt[id],
        card: state.cache[id],
      };
    }, id);

  await open();
  await music.evaluate(() => {
    const audio = document.querySelector("audio");
    const btn = document.querySelector("button");
    btn.onclick = () => {
      if (audio.paused) audio.play();
      else audio.pause();
      btn.setAttribute("aria-label", audio.paused ? "Play" : "Pause");
    };
  });
  await play.click();
  await music.waitForFunction(() => document.querySelector("audio").paused);
  await popup.goto("about:blank");
  const waitForPause = async () => {
    for (let i = 0; i < 50; i++) {
      const paused = await w.evaluate(async (id) => {
        const tab = await chrome.tabs.get(id);
        const state = await getSessionState();
        return !tab.audible && state.cache[id]?.isPlaying === false;
      }, id);
      if (paused) {
        await wait(400);
        return;
      }
      await wait(150);
    }
    assert.fail("Spotify pause was not recorded");
  };
  await waitForPause();
  const yt = await ctx.newPage();
  await yt.goto("https://www.youtube.com/watch?v=long");
  await yt.setContent('<title>Long film - YouTube</title><video autoplay loop src="/tone.wav"></video>');
  await wait(800);
  // Simulate Spotify retaining transport controls but dropping playback metadata.
  await music.evaluate(() => document.querySelectorAll("div,span").forEach((el) => el.remove()));
  const pausedAt = await age(179);
  await w.evaluate(() => refreshAllCandidateTabs());
  await open();
  assert.match(await card.innerText(), /Midnight Signal/);
  assert.equal((await snapshot()).pausedAt, pausedAt);
  await play.click();
  await music.waitForFunction(() => !document.querySelector("audio").paused);
  await wait(850);
  assert.equal((await snapshot()).card.isPlaying, true);
  console.log("Spotify kept its track and resumed at 2h59 with YouTube playing");

  await play.click();
  await music.waitForFunction(() => document.querySelector("audio").paused);
  await popup.goto("about:blank");
  await yt.close();
  await waitForPause();
  await age(125, true);
  await open();
  assert.equal(await card.count(), 1);
  assert.equal((await snapshot()).card.site, "spotify");

  // Actually discard the tab. On the restored page mount Spotify's button late.
  await ctx.route("https://open.spotify.com/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<script>setTimeout(()=>{
      const button=document.createElement('button');
      button.dataset.testid='control-button-playpause';
      button.setAttribute('aria-label','Play');
      button.onclick=()=>button.setAttribute('aria-label','Pause');
      document.body.append(button);
    },400)</script>`,
    }),
  );
  await popup.bringToFront();
  const unloaded = await w.evaluate(async (id) => await chrome.tabs.discard(id), id);
  assert(unloaded.discarded);
  id = unloaded.id;
  await wait(500);
  await w.evaluate(() => refreshAllCandidateTabs());
  await open();
  assert.equal(await play.getAttribute("title", { timeout: 1200 }), "Reopen Spotify and resume");
  // Wait for the replacement tab to load instead of using the discarded page handle.
  await play.click();
  for (let i = 0; i < 50 && !ctx.pages().some((p) => p.url() === "https://open.spotify.com/"); i++)
    await wait(100);
  const restored = ctx.pages().find((page) => page.url() === "https://open.spotify.com/");
  assert(restored);
  await restored.waitForSelector('button[aria-label="Pause"]', { state: "attached", timeout: 5000 });
  console.log("Discarded Spotify tab restored and resumed");
  await restored.evaluate(() => document.querySelector("button").setAttribute("aria-label", "Play"));
  await wait(900);
  await w.evaluate(() => refreshAllCandidateTabs());
  await age(181);
  await open();
  assert.equal(await card.count(), 0);
  assert.equal((await snapshot()).tracked, false);
  console.log("Spotify expired after 3 hours");
};
