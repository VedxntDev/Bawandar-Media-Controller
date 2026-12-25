const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
// A local PCM tone drives Chromium's real audible-tab events without speaker output.
const tone = Buffer.alloc(44 + 8000 * 2 * 30);
tone.write("RIFF");
tone.writeUInt32LE(tone.length - 8, 4);
tone.write("WAVEfmt ", 8);
tone.writeUInt32LE(16, 16);
tone.writeUInt16LE(1, 20);
tone.writeUInt16LE(1, 22);
tone.writeUInt32LE(8000, 24);
tone.writeUInt32LE(16000, 28);
tone.writeUInt16LE(2, 32);
tone.writeUInt16LE(16, 34);
tone.write("data", 36);
tone.writeUInt32LE(tone.length - 44, 40);
for (let i = 44; i < tone.length; i += 2)
  tone.writeInt16LE(Math.round(4096 * Math.sin((i * Math.PI * 220) / 8000)), i);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const dir = require("node:path").resolve(process.argv[2] || process.cwd()),
    ctx = await chromium.launchPersistentContext("", {
      channel: "chromium",
      headless: true,
      ignoreDefaultArgs: ["--mute-audio"],
      args: [
        "--disable-audio-output",
        "--disable-extensions-except=" + dir,
        "--load-extension=" + dir,
        "--autoplay-policy=no-user-gesture-required",
        "--disable-background-timer-throttling",
      ],
    });
  try {
    let w =
      ctx.serviceWorkers()[0] ||
      (await ctx.waitForEvent("serviceworker", { timeout: 6000 }));
    const url = w.url().replace("background.js", "popup.html");
    const errors = [];
    ctx.on("weberror", (e) => errors.push(e.error()));
    await ctx.route(/^https:/, (route) =>
      route.request().url().endsWith("tone.wav")
        ? route.fulfill({ body: tone, contentType: "audio/wav" })
        : route.fulfill({
            contentType: "text/html",
            body: "<html><body></body></html>",
          }),
    );
    const music = await ctx.newPage(),
      yt = await ctx.newPage();
    music.on("requestfailed", (r) => console.log(r.url(), r.failure()));
    await music.goto("https://open.spotify.com/");
    await music.setContent(
      '<button data-testid="control-button-playpause" aria-label="Pause"></button><div data-testid="context-item-info-title">Midnight Signal</div><div data-testid="context-item-info-artist">Northline</div><span data-testid="playback-position">1:06</span><span data-testid="playback-duration">3:40</span><input type=range aria-label="Volume" min=0 max=1 step=.01 value=.74 oninput="document.querySelector(\'audio\').volume=this.value"><audio autoplay loop src="/tone.wav"></audio>',
    );
    await music.evaluate(() => (document.querySelector("audio").volume = 0.74));
    const popup = await ctx.newPage();
    const shot = async (name, theme = "dark") => {
      await popup.emulateMedia({ colorScheme: theme });
      await popup.goto(url);
      await wait(450);
      assert.match(await popup.locator("body").innerText(), /Midnight Signal/);
      if (name === "duck" || name === "light")
        assert.equal(await popup.locator(".card").count(), 2);
      assert.equal(
        await popup.evaluate(
          () => getComputedStyle(document.body).backgroundColor,
        ),
        theme === "light" ? "rgb(236, 238, 242)" : "rgb(24, 24, 27)",
      );
    };
    await wait(850);
    await shot("start");
    await require("./dashboard.cjs")({ ctx, w, music, popup, url });
    await require("./toolbar-audio.cjs")({ ctx, w, music, url });
    // Shorts pause Spotify, while regular clips exercise volume ducking.
    await music.evaluate(() => {
      const button = document.querySelector("button");
      const player = document.querySelector("audio");
      button.onclick = () => {
        if (player.paused) player.play();
        else player.pause();
        button.setAttribute("aria-label", player.paused ? "Play" : "Pause");
      };
    });
    await yt.goto("https://www.youtube.com/shorts/demo");
    await yt.setContent('<video autoplay loop src="/tone.wav"></video>');
    await music.waitForFunction(() => document.querySelector("audio").paused, null, { timeout: 5000 });
    await yt.goto("about:blank");
    await music.waitForFunction(() => !document.querySelector("audio").paused, null, { timeout: 7000 });
    assert(await w.evaluate(async () => (await chrome.tabCapture.getCapturedTabs())
      .every((tab) => tab.status === "stopped")));
    console.log("Spotify paused and resumed for Shorts without capture");
    await yt.goto("https://www.youtube.com/watch?v=demo");
    await yt.setContent(
      '<title>Lisbon in 30 seconds - YouTube</title><div id="movie_player"><video class="html5-main-video" autoplay loop src="/tone.wav"></video></div>',
    );
    const volume = async (target) => {
      await music.waitForFunction(
        (t) => Math.abs(document.querySelector("audio").volume - t) < 0.005,
        target,
        { timeout: 5000 },
      );
      console.log("volume", target);
    };
    await volume(0.18);
    await shot("duck");
    await shot("light", "light");
    await yt.evaluate(
      () => (document.querySelector("#movie_player").className = "ad-showing"),
    );
    await volume(0.74);
    await yt.evaluate(
      () => (document.querySelector("#movie_player").className = ""),
    );
    await volume(0.18);
    await w.evaluate(async () => {
      await savePrefs({ duckLevel: 0.08 });
      await evaluateAudioAutomation();
    });
    await volume(0.08);
    await w.evaluate(async () => {
      await savePrefs({ duckLevel: 0.3 });
      await evaluateAudioAutomation();
    });
    await volume(0.3);
    await yt.close();
    await volume(0.74);
    await music.evaluate(() => {
      window.__omniSavedVolume = 0.74;
      document.querySelector("input").value = 0.08;
      document.querySelector("audio").volume = 0.08;
    });
    await shot("restored");
    await volume(0.74);
    for (const [domain, selector, label] of [
      ["www.netflix.com", 'data-uia="control-next"', "Netflix"],
      ["www.primevideo.com", 'aria-label="Next episode"', "Prime Video"],
      ["music.apple.com", 'aria-label="Next"', "Apple Music"],
      ["soundcloud.com", 'class="skipControl__next"', "SoundCloud"],
      ["x.com", "", "X"],
      ["www.instagram.com", "", "Instagram Reels"],
    ]) {
      const p = await ctx.newPage();
      await p.goto("https://" + domain + "/");
      await p.setContent(
        '<article><video muted autoplay src="/tone.wav"></video><button ' +
          selector +
          ' onclick="window.clicked=true">Next</button></article>',
      );
      await wait(180);
      const result = await w.evaluate(async (domain) => {
        const tab = (await chrome.tabs.query({})).find((t) =>
          t.url.includes(domain),
        );
        return [await inspectTab(tab), await executeTabAction(tab.id, "next")];
      }, domain);
      assert.equal(result[0].siteLabel, label);
      if (selector) assert(await p.evaluate(() => window.clicked));
      await p.close();
    }
    await require("./spotify-retention.cjs")({ ctx, w, music, popup, url });
    assert.deepEqual(errors, []);
    const landing = await ctx.newPage();
    for (const width of [390, 1280]) {
      await landing.setViewportSize({ width, height: 800 });
      await landing.goto(
        require("url").pathToFileURL(require("node:path").resolve(__dirname, "../docs/index.html")).href,
      );
      assert(
        await landing.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    }
    console.log("PASS");
  } finally {
    await ctx.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
