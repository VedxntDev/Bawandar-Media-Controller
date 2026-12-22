function createSessions(music, render, renderTime, inCall) {
  const audio = select("#sample");
  const audition = select("#audition");
  const stop = select(".sound-stop");
  const status = select("#sound-status");
  let current = -1;
  let enabled = false;
  let level = 0.74;
  let graph, gain, analyser, levels;
  const slider = select("#demo-gain");
  const presets = all("[data-tone]");
  const note = select("#gain-note");
  const meter = select(".sample-meter div");
  const readout = select("#sample-db");
  const webAudio = window.AudioContext && location.protocol !== "file:";
  let bass, presence, trim, meterTimer;
  let tone = "default";
  function adjustSample() {
    const percent = slider.valueAsNumber;
    select(".gain-head output").value = percent + "%";
    slider.setAttribute("aria-valuetext", percent + "%");
    for (const preset of presets) preset.setAttribute("aria-pressed", String(preset.dataset.tone === tone));
    if (!webAudio) {
      note.textContent = "Visual preview only. Open the live site in Chrome to hear these controls.";
      return;
    }
    note.textContent =
      percent > 200
        ? "High gain. Lower your device volume before listening."
        : "Start low. The demo uses a quieter sample to leave room for boost.";
    if (!graph) return;
    const now = graph.currentTime;
    const speech = tone === "voice";
    bass.gain.setTargetAtTime(speech ? -6 : tone === "bass" ? 8 : 0, now, 0.025);
    presence.gain.setTargetAtTime(speech ? 4 : 0, now, 0.025);
    // Reserve headroom for the full 6x gain and the bass shelf.
    trim.gain.setTargetAtTime(((speech ? 0.7 : 1) * percent) / 1600, now, 0.025);
  }
  slider.oninput = adjustSample;
  select("#gain-reset").onclick = () => {
    slider.value = 100;
    adjustSample();
  };
  for (const preset of presets)
    preset.onclick = () => {
      tone = preset.dataset.tone;
      adjustSample();
    };
  adjustSample();
  function readMeter() {
    const db = Math.max(-60, Math.round(20 * Math.log10(rms())));
    meter.style.setProperty("--db", ((db + 60) / 60) * 100 + "%");
    readout.textContent = db <= -60 ? "≤−60 dB" : db + " dB";
  }
  audio.addEventListener("playing", () => {
    clearInterval(meterTimer);
    if (analyser) meterTimer = setInterval(readMeter, 125);
  });
  audio.addEventListener("pause", () => {
    clearInterval(meterTimer);
    meter.style.removeProperty("--db");
    readout.textContent = "— dB";
  });
  let pending = 0;
  let timeout;
  function volume(percent) {
    level = percent / 100;
    if (!gain) {
      audio.volume = level;
      return;
    }
    gain.gain.setTargetAtTime(level, graph.currentTime, level < gain.gain.value ? 0.065 : 0.18);
  }
  function connect() {
    // file: pages may not feed local media into a Web Audio graph. Keep native playback there.
    if (!webAudio) return;
    if (!graph) {
      graph = new AudioContext();
      analyser = graph.createAnalyser();
      analyser.fftSize = 1024;
      levels = new Float32Array(analyser.fftSize);
      gain = graph.createGain();
      gain.gain.value = level;
      audio.volume = 1;
      bass = graph.createBiquadFilter();
      bass.type = "lowshelf";
      bass.frequency.value = 240;
      presence = graph.createBiquadFilter();
      presence.type = "peaking";
      presence.frequency.value = 2600;
      presence.Q.value = 0.85;
      trim = graph.createGain();
      trim.gain.value = 0;
      adjustSample();
      graph
        .createMediaElementSource(audio)
        .connect(gain)
        .connect(bass)
        .connect(presence)
        .connect(trim)
        .connect(analyser)
        .connect(graph.destination);
    }
    if (graph.state !== "running") graph.resume().catch(() => {});
  }
  // The wind renderer requests energy only when the artwork is on screen.
  function energy() {
    if (!enabled || audio.paused) return 0;
    if (!analyser)
      return (
        level * (0.65 + 0.35 * Math.cos((2 * Math.PI * audio.currentTime * 32) / music.tracks[current][2]))
      );
    return Math.min(1, rms() * 96);
  }
  function rms() {
    analyser.getFloatTimeDomainData(levels);
    let power = 0;
    for (let i = 0; i < levels.length; i++) power += levels[i] * levels[i];
    return Math.sqrt(power / levels.length);
  }
  function sync() {
    if (current !== music.index) {
      current = music.index;
      root.style.setProperty("--cover", "url(assets/" + music.tracks[current][3] + ".svg)");
    }
    const audible = enabled && music.playing;
    audition.setAttribute("aria-pressed", String(enabled));
    select("span", audition).textContent = enabled ? "Mute demo" : "Enable demo sound";
    stop.hidden = !enabled;
    const request = ++pending;
    if (!audible) {
      audio.pause();
      return;
    }
    const src = "assets/" + music.tracks[current][3] + ".mp3";
    if (audio.getAttribute("src") !== src) audio.src = src;
    if (!audio.paused && !audio.ended && audio.readyState) return;
    audio.currentTime = music.elapsed;
    audio.play().catch(() => {
      if (pending !== request) return;
      enabled = false;
      render();
      status.textContent = "Couldn’t play the sample. Enable demo sound to retry.";
      clearTimeout(timeout);
      timeout = setTimeout(() => (status.textContent = ""), 4200);
    });
  }
  function enable(play = true) {
    try {
      connect();
    } catch {
      audio.volume = level;
    }
    status.textContent = "";
    enabled = true;
    if (play) music.playing = true;
    render();
  }
  function mute() {
    if (!enabled) return;
    enabled = false;
    render();
  }
  audition.onclick = () => (enabled ? mute() : enable(!inCall()));
  stop.onclick = mute;
  function seek(position) {
    music.elapsed = position;
    if (enabled) audio.currentTime = position;
  }
  audio.ontimeupdate = () => {
    if (!enabled || audio.paused || !music.playing) return;
    music.elapsed = audio.currentTime;
    renderTime(music);
  };
  window.addEventListener("pagehide", mute);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && enabled) mute();
  });
  return {
    sync,
    seek,
    volume,
    mute,
    energy,
    get enabled() {
      return enabled;
    },
  };
}
