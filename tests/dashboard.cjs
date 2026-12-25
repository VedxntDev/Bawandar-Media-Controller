const assert = require("node:assert/strict");

module.exports = async function dashboardTest({ ctx, w, music, popup, url }) {
  const q = (s) => popup.locator(s);
  const openSettings = () => q("#customize").click();
  const toggle = (key) => q('#preferences input[name="' + key + '"]').click();
  const ready = async () => {
    await q(".card").first().waitFor();
    await popup.waitForFunction(() => !document.querySelector("#customize").disabled);
  };
  await ready();
  assert(await q("#audio-tools").isHidden());
  assert.equal(await q(".volume-row").count(), 0);
  await openSettings();
  assert(await q("#cards").isHidden());
  for (const key of ["skip", "seek", "meter", "voice", "mixer", "boost", "bass"]) await toggle(key);
  await openSettings();
  await q(".volume-row input").waitFor();
  // The extension page itself is not an eligible audio source.
  assert(await q("#audio-tools").isHidden());
  await music.bringToFront();
  await popup.reload();
  await ready();
  assert(await q(".progress-wrap").first().isHidden());
  assert(await q('[data-action="prev"]').first().isHidden());
  assert(await q("#voice").isVisible());
  assert(await q("#meter").isVisible());
  assert.equal(await w.evaluate(() => hasAudioPage()), false);
  const slider = q(".volume-row input").first();
  await slider.waitFor();
  assert.equal(await slider.inputValue(), "74");
  await slider.press("ArrowLeft");
  await music.waitForFunction(() => document.querySelector("audio").volume === 0.73);
  await slider.press("ArrowRight");
  await music.waitForFunction(() => document.querySelector("audio").volume === 0.74);

  // Separately from the real toolbar test, exercise the extension’s
  // audio graph and messaging using a local oscillator in place of that source.
  const audio = await ctx.newPage();
  await audio.goto(url.replace("popup.html", "audio.html"));
  await audio.evaluate(() => {
    const ctx = new AudioContext();
    const oscillator = ctx.createOscillator();
    oscillator.frequency.value = 120;
    const stream = ctx.createMediaStreamDestination();
    oscillator.connect(stream);
    oscillator.start();
    navigator.mediaDevices.getUserMedia = async () => stream.stream;
  });
  const id = await w.evaluate(
    async () => (await chrome.tabs.query({ url: "https://open.spotify.com/*" }))[0].id,
  );
  const start = await popup.evaluate(
    (tabId) =>
      chrome.runtime.sendMessage({
        target: "audio",
        action: "start",
        tabId,
        host: "open.spotify.com",
        meter: true,
        voice: false,
      }),
    id,
  );
  assert.equal(start.tabId, id);
  await popup.reload();
  await popup.waitForFunction(() => document.querySelector("#level").value > -15);
  await q("#voice").click();
  await audio.waitForFunction(() => session.voice && session.low.gain.value < -5);
  await popup.waitForFunction(() => document.querySelector("#level").value < -9);
  await q("#boost").fill("300");
  await audio.waitForFunction(() => session.volume === 300);
  await popup.goto("about:blank");
  await audio.waitForFunction(() => !session.meter && session.voice);
  await popup.goto(url);
  await ready();
  assert.equal(await q("#voice").getAttribute("aria-pressed"), "true");
  await openSettings();
  assert.equal(await q("#boost").inputValue(), "300");
  await toggle("boost");
  await audio.waitForFunction(() => session.volume === 100 && session.voice);
  await toggle("voice");
  await audio.waitForFunction(() => session === null);
  await q("#defaults").click();
  await openSettings();
  await popup.reload();
  await ready();
  assert(await q("#audio-tools").isHidden());
  assert(await q(".progress-wrap").first().isVisible());
  assert(await q('[data-action="prev"]').first().isVisible());
  assert.equal(await q(".volume-row").count(), 0);
  await audio.close();
  console.log("Dashboard preferences, mixer, local audio graph and cleanup passed");
};
