const dashboard = (() => {
  const $ = (selector) => document.querySelector(selector);
  const app = $("#app");
  const settings = $("#preferences");
  const customize = $("#customize");
  const icon = customize.firstElementChild;
  const defaults = {
    skip: true,
    seek: true,
    mixer: false,
    meter: false,
    voice: false,
    boost: false,
    bass: false,
  };
  const storageKey = "dashboard";
  let prefs = { ...defaults };
  let audio = {};
  // Some browsers host extension popups in a separate window. Bind controls
  // to the foreground browser tab, never to the popup or a background card.
  const source = chrome.windows
    .getLastFocused({ windowTypes: ["normal"] })
    .then((win) => chrome.tabs.query({ windowId: win.id, active: true }))
    .then(([tab]) => (tab && /^https?:/.test(tab.url) ? tab : null))
    .catch(() => null);
  let sourceName = "Current tab";
  source.then((tab) => {
    sourceName = tab ? new URL(tab.url).hostname : "No web tab selected";
    if (!audio.tabId) $("#audio-source").textContent = sourceName;
  });
  let timer;
  let busy = false;
  let revision = 0;

  function editing(open) {
    app.classList.toggle("editing", open);
    settings.hidden = !open;
    customize.setAttribute("aria-expanded", String(open));
    customize.title = open ? "Done" : "Customize dashboard";
    customize.setAttribute("aria-label", customize.title);
    customize.replaceChildren(open ? "Done" : icon);
    $("#dash-title").textContent = open ? "Customize dashboard" : "Bawandar";
    if (!open) customize.focus();
  }
  customize.onclick = () => editing(settings.hidden);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !settings.hidden) {
      event.preventDefault();
      editing(false);
    }
  });

  function attach(card, item) {
    if (!prefs.mixer || card.querySelector(".volume-row")) return;
    const row = document.createElement("div");
    row.className = "volume-row";
    row.textContent = "Reading volume…";
    card.append(row);
    const apply = async (mode, level = 0) => {
      try {
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId: item.tabId },
          world: "MAIN",
          func: omniSetTabVolume,
          args: [mode, level, 0],
        });
        return frame?.result;
      } catch {
        return null;
      }
    };
    async function load() {
      const current = await apply("get");
      if (!current?.ok) {
        row.textContent = "Player volume unavailable";
        if (!current && /^https?:/.test(item.url)) {
          const grant = document.createElement("button");
          grant.textContent = "Allow site";
          grant.onclick = async () => {
            const origin = new URL(item.url).origin + "/*";
            if (await chrome.permissions.request({ origins: [origin] }).catch(() => false)) load();
          };
          row.append(grant);
        }
        return;
      }
      row.innerHTML = '<span>Player</span><input type="range" min="0" max="100"><output></output>';
      const input = row.querySelector("input");
      const output = row.querySelector("output");
      input.setAttribute("aria-label", "Volume for " + item.title);
      input.value = Math.round(current.volume * 100);
      output.value = input.value + "%";
      let pending;
      let writing = false;
      input.oninput = async () => {
        output.value = input.value + "%";
        pending = Number(input.value) / 100;
        if (writing) return;
        writing = true;
        while (pending !== undefined) {
          const level = pending;
          pending = undefined;
          const result = await apply("mix", level);
          if (!result?.ok) output.value = "Failed";
        }
        writing = false;
      };
    }
    load();
  }

  function drawLevel() {
    $("#level").value = audio.db ?? -60;
    $("#reading").textContent = audio.meter ? (audio.db <= -60 ? "≤−60" : audio.db) + " dB" : "— dB";
  }
  let queuedVolume;
  const slider = $("#boost");
  const exact = $("#boost-value");
  exact.onfocus = () => exact.select();
  exact.onkeydown = (event) => {
    if (event.key === "Enter") exact.blur();
    if (event.key === "Escape") {
      event.preventDefault();
      exact.value = slider.value;
      exact.blur();
    }
  };
  exact.onblur = () => {
    const value = Number.isFinite(exact.valueAsNumber)
      ? Math.max(0, Math.min(600, Math.round(exact.valueAsNumber)))
      : slider.valueAsNumber;
    exact.value = value;
    if (value !== slider.valueAsNumber) change({ volume: value });
  };
  function showVolume(value) {
    slider.value = value;
    slider.setAttribute("aria-valuetext", value + "%");
    if (document.activeElement !== exact) exact.value = value;
    const note = $("#audio-note");
    note.classList.toggle("warning", value > 200);
    note.textContent =
      value > 200
        ? "High gain. Lower your device volume first."
        : audio.voice || audio.bass || value !== 100
          ? "Stays on for this tab until stopped or reloaded."
          : audio.meter
            ? "Meter stops when the popup closes."
            : prefs.boost
              ? "Start low. Above 100% amplifies tab audio."
              : "Processes tab audio locally. No recording.";
  }
  function draw() {
    const running = !!audio.tabId;
    customize.disabled = busy;
    $("#stop-audio").disabled = busy;
    for (const field of settings.querySelectorAll("fieldset,button")) field.disabled = busy;
    $("#audio-tools").hidden = !(prefs.voice || prefs.bass || prefs.boost || prefs.meter || running);
    $("#boost-row").hidden = !prefs.boost;
    $("#tone-row").hidden = !(prefs.voice || prefs.bass);
    $("#voice").hidden = !prefs.voice;
    $("#bass").hidden = !prefs.bass;
    $("#neutral").setAttribute("aria-pressed", String(!audio.voice && !audio.bass));
    $("#neutral").disabled = busy;
    $("#meter-row").hidden = !prefs.meter;

    $("#audio-source").textContent = audio.host || sourceName;
    $("#stop-audio").hidden = !running;
    $("#meter").textContent = audio.meter ? "Pause meter" : "Analyze";

    for (const key of ["meter", "voice", "bass"]) {
      $("#" + key).setAttribute("aria-pressed", String(!!audio[key]));
      $("#" + key).disabled = busy;
    }
    drawLevel();
    showVolume(queuedVolume ?? audio.volume ?? 100);
  }

  const send = (action, flags = {}) =>
    chrome.runtime.sendMessage({ target: "audio", action, tabId: audio.tabId, ...flags });
  function refresh() {
    clearTimeout(timer);
    draw();
    scheduleRead();
  }
  function scheduleRead() {
    if (audio.tabId)
      timer = setTimeout(
        async () => {
          const id = revision;
          const state = await send("read").catch(() => null);
          if (id === revision && !busy) {
            if (
              state?.tabId &&
              state.meter &&
              audio.meter &&
              state.voice === audio.voice &&
              state.volume === audio.volume &&
              state.bass === audio.bass
            ) {
              audio = state;
              drawLevel();
              scheduleRead();
              return;
            }
            audio = state || {};
            refresh();
          }
        },
        audio.meter ? 100 : 1000,
      );
  }
  async function change(patch) {
    if (busy) {
      if (patch.volume !== undefined) {
        queuedVolume = patch.volume;
        showVolume(queuedVolume);
      }
      return;
    }
    const flags = {
      meter: !!audio.meter,
      voice: !!audio.voice,
      bass: !!audio.bass,
      volume: audio.volume ?? 100,
      ...patch,
    };
    if (!audio.tabId && !flags.meter && !flags.voice && !flags.bass && flags.volume === 100) {
      showVolume(100);
      return;
    }
    busy = true;
    revision++;
    $("#dash-error").textContent = "";
    draw();
    showVolume(flags.volume);
    try {
      let next;
      if (audio.tabId) next = await send("configure", flags);
      else {
        const tab = await source;
        if (!tab || !/^https?:/.test(tab.url))
          throw Error("Open Bawandar from the toolbar on the tab playing audio.");
        next = await chrome.runtime.sendMessage({
          type: "startAudio",
          tabId: tab.id,
          origin: new URL(tab.url).origin,
          ...flags,
        });
      }
      if (!next || next.error)
        throw Error(next?.error || "Audio session unavailable. Reopen Bawandar on the media tab.");
      audio = next;
    } catch (error) {
      queuedVolume = undefined;
      audio = (await send("state").catch(() => null)) || {};
      $("#dash-error").textContent = /not been invoked|activeTab|chrome pages/i.test(error.message)
        ? "Switch to the playing tab and reopen Bawandar from its toolbar. If capture is still blocked, try Chrome."
        : error.message;
    } finally {
      busy = false;
      const volume = queuedVolume;
      queuedVolume = undefined;
      if (volume !== undefined && volume !== (audio.volume ?? 100)) await change({ volume });
      else refresh();
    }
  }
  $("#meter").onclick = () => change({ meter: !audio.meter });
  $("#voice").onclick = () => change({ voice: !audio.voice, bass: false });
  $("#bass").onclick = () => change({ bass: !audio.bass, voice: false });
  $("#neutral").onclick = () => change({ bass: false, voice: false });
  $("#stop-audio").onclick = () => change({ meter: false, voice: false, bass: false, volume: 100 });
  slider.oninput = () => change({ volume: slider.valueAsNumber });
  $("#reset-volume").onclick = slider.ondblclick = () => change({ volume: 100 });

  function render() {
    for (const input of settings.querySelectorAll("input")) input.checked = !!prefs[input.name];
    app.classList.toggle("no-skip", !prefs.skip);
    app.classList.toggle("no-seek", !prefs.seek);
    for (const card of document.querySelectorAll(".card")) {
      if (!prefs.mixer) card.querySelector(".volume-row")?.remove();
      else attach(card, itemsById.get(Number(card.dataset.tabId)));
    }
    draw();
  }
  async function save(next) {
    prefs = next;
    $("#dash-error").textContent = "";
    if (
      (audio.voice && !prefs.voice) ||
      (audio.bass && !prefs.bass) ||
      (audio.meter && !prefs.meter) ||
      (audio.volume !== undefined && audio.volume !== 100 && !prefs.boost)
    ) {
      await change({
        meter: !!audio.meter && prefs.meter,
        voice: !!audio.voice && prefs.voice,
        bass: !!audio.bass && prefs.bass,
        volume: prefs.boost ? (audio.volume ?? 100) : 100,
      });
    }
    render();
    await chrome.storage.local.set({ [storageKey]: prefs }).catch(() => {
      $("#dash-error").textContent = "Could not save settings.";
    });
  }
  settings.onchange = (e) => save({ ...prefs, [e.target.name]: e.target.checked });
  $("#defaults").onclick = () => save({ ...defaults });
  window.addEventListener("pagehide", () => {
    if (audio.meter) send("hideMeter").catch(() => {});
  });
  customize.disabled = true;
  chrome.storage.local
    .get(storageKey)
    .then(async (result) => {
      const saved = result[storageKey] || {};
      // Existing audio preview users get the matching controls. New installs stay minimal.
      prefs = { ...defaults, boost: !!saved.mixer, bass: !!saved.voice, ...saved };
      if (prefs.meter || prefs.voice || prefs.bass || prefs.boost)
        audio = (await send("state").catch(() => null)) || {};
      render();
      refresh();
    })
    .finally(() => (customize.disabled = false));
  return { attach };
})();
