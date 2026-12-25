const assert = require("node:assert/strict");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Trigger the actual toolbar action so Chromium grants capture on the local
// fixture tab. A popup opened by URL alone never gets that permission.
module.exports = async function testToolbarAudio({ ctx, w, music, url }) {
  await music.bringToFront();
  await w.evaluate(() =>
    chrome.storage.local.set({ dashboard: { meter: true, voice: true, mixer: true, boost: true, bass: true } }),
  );
  const browser = await ctx.browser().newBrowserCDPSession();
  const targets = async (filter) => (await browser.send("Target.getTargets", { filter })).targetInfos;
  const tab = (await targets([{ type: "tab" }])).find((t) => t.url === music.url());
  await browser.send("Extensions.triggerAction", { id: new URL(url).host, targetId: tab.targetId });
  let popup;
  for (let i = 0; i < 40 && !popup; i++) {
    await wait(100);
    popup = (await targets()).find((t) => t.url === url && !t.attached);
  }
  assert(popup, "Toolbar popup should open");
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId: popup.targetId });
  let serial = 0;
  function run(expression) {
    return new Promise((resolve, reject) => {
      const id = ++serial;
      function finish(error, value) {
        clearTimeout(timer);
        browser.off("Target.receivedMessageFromTarget", onMessage);
        if (error) reject(error);
        else resolve(value);
      }
      const timer = setTimeout(() => finish(Error("Popup did not respond")), 5000);
      function onMessage(event) {
        if (event.sessionId !== sessionId) return;
        const msg = JSON.parse(event.message);
        if (msg.id !== id) return;
        if (msg.error || msg.result.exceptionDetails) return finish(Error(JSON.stringify(msg)));
        finish(null, msg.result.result.value);
      }
      browser.on("Target.receivedMessageFromTarget", onMessage);
      browser
        .send("Target.sendMessageToTarget", {
          sessionId,
          message: JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: { expression, userGesture: true, returnByValue: true },
          }),
        })
        .catch(finish);
    });
  }
  async function until(expression) {
    for (let i = 0; i < 60; i++) {
      if (await run(expression)) return;
      await wait(100);
    }
    assert.fail(expression + " — " + (await run("document.body.innerText")));
  }
  await until('document.querySelector("#meter")?.offsetWidth > 0');
  await run('document.querySelector("#meter").click()');
  await until('document.querySelector("#level").value > -27');
  const before = await run('document.querySelector("#level").value');
  await run('document.querySelector("#voice").click()');
  await until(
    'document.querySelector("#voice").getAttribute("aria-pressed")==="true" && document.querySelector("#level").value < ' +
      (before - 3) +
      ' && document.querySelector("#level").value > -50',
  );
  await run('document.querySelector("#bass").click()');
  await until(
    'document.querySelector("#voice").getAttribute("aria-pressed")==="false" && document.querySelector("#level").value > ' +
      (before + 3),
  );
  const bass = await run('document.querySelector("#level").value');
  await run('document.querySelector("#neutral").click()');
  await until('document.querySelector("#level").value === ' + before);
  async function setVolume(values) {
    await run(
      "for(const v of " +
        JSON.stringify(values) +
        '){const s=document.querySelector("#boost");s.value=v;s.dispatchEvent(new Event("input"))}',
    );
  }
  await setVolume([120, 175, 255, 300]);
  await until(
    'document.querySelector("#level").value >= ' +
      (before + 8) +
      ' && document.querySelector("#boost").value==="300"',
  );
  const boosted = await run('document.querySelector("#level").value');
  await setVolume([600]);
  await until('document.querySelector("#level").value >= ' + (before + 14));
  const max = await run('document.querySelector("#level").value');
  await setVolume([0]);
  await until('document.querySelector("#level").value === -60');
  await run('document.querySelector("#reset-volume").click()');
  await until(
    'document.querySelector("#level").value === ' +
      before +
      ' && document.querySelector("#boost").value==="100"',
  );
  console.log("Measured dBFS", { before, bass, boosted, max });
  await run('document.querySelector("#stop-audio").click()');
  await until('document.querySelector("#stop-audio").hidden');
  await wait(300);
  assert(
    !(await w.evaluate(() => chrome.tabCapture.getCapturedTabs())).some((t) => t.status === "active"),
  );
  // Start from gain alone, without the meter or a preset.
  await run(
    'const input=document.querySelector("#boost-value"); input.focus();input.value="300";input.blur()',
  );
  await until(
    '!document.querySelector("#stop-audio").hidden && !document.querySelector("#meter").disabled',
  );
  await run('document.querySelector("#meter").click()');
  await until('document.querySelector("#level").value >= ' + (before + 8));
  await run('document.querySelector("#meter").click()');
  await until('document.querySelector("#meter").getAttribute("aria-pressed")==="false"');
  await run('document.querySelector("#reset-volume").click()');
  await until(
    'document.querySelector("#stop-audio").hidden && document.querySelector("#boost-value").value==="100"',
  );
  await wait(300);
  await run('document.querySelector("#bass").click()');
  await until('document.querySelector("#bass").getAttribute("aria-pressed")==="true"');
  await run('document.querySelector("#neutral").click()');
  await until('document.querySelector("#stop-audio").hidden');
  await wait(300);
  await run('document.querySelector("#bass").click()');
  await until('document.querySelector("#bass").getAttribute("aria-pressed")==="true"');
  await run('document.querySelector("#customize").click()');
  await run('document.querySelector("#mixer-only").click()');
  await until('document.querySelector("#stop-audio").hidden && document.querySelector("#audio-tools").hidden');
  await wait(300);
  const prefs = await w.evaluate(async () => (await chrome.storage.local.get("dashboard")).dashboard);
  assert(prefs.mixer && !prefs.bass && !prefs.voice && !prefs.boost && !prefs.meter);
  // Chromium can retain the last entry with status "stopped".
  const captureStopped = () => w.evaluate(async () =>
    (await chrome.tabCapture.getCapturedTabs()).every((tab) => tab.status === "stopped"),
  );
  assert(await captureStopped());
  await run('document.querySelector("#customize").click()');
  await until('document.querySelector(".volume-row input")?.offsetWidth > 0');
  await run('const mix=document.querySelector(".volume-row input");mix.value=65;mix.dispatchEvent(new Event("input"))');
  await music.waitForFunction(() => document.querySelector("audio").volume === 0.65);
  await run('mix.value=74;mix.dispatchEvent(new Event("input"))');
  await music.waitForFunction(() => document.querySelector("audio").volume === 0.74);
  assert(await captureStopped());
  console.log("Mixer only released capture and adjusted Spotify volume without a new stream");
  await browser.send("Target.closeTarget", { targetId: popup.targetId });
  await browser.detach();
  await w.evaluate(() => chrome.storage.local.remove("dashboard"));
  console.log("Real toolbar grant, tab capture, live level, voice EQ and stop passed");
};
