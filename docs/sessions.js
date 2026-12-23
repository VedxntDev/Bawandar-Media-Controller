function createSessions(music, render, renderTime, interrupted) {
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
  const stereo = select(".stereo");
  const dial = select(".dial input");
  const compare = select("#compare");
  const spectrum = select(".spectrum");
  const bars = Array.from({ length: 21 }, () => spectrum.appendChild(document.createElement("i")));
  const descriptions = {
    default: "Keeps the original tone.",
    bass: "Boosts low notes and kick drums.",
    voice: "Cuts rumble and brings speech forward.",
  };
  let savedMix = null;
  let frequencies;
  let visible = false;
  let playing = false;

  function updateLights() {
    const lit = visible && playing && enabled && !audio.muted && level > 0 && slider.valueAsNumber > 0;
    stereo.classList.toggle("lit", lit);
    if (!lit) stereo.style.removeProperty("--pulse");
  }
  for (const event of ["playing", "waiting", "pause", "emptied", "ended", "error"]) {
    audio.addEventListener(event, () => {
      playing = event === "playing";
      updateLights();
    });
  }
  audio.addEventListener("volumechange", updateLights);

  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updateLights();
    if (visible) {
      drawStereo();
      previewBeat();
    }
  }).observe(stereo);

  // Give a single visual cue when trying a preset without sound.
  function previewBeat() {
    if (!canAnimate() || !music.playing || enabled || !slider.valueAsNumber) return;
    const strength = tone === "bass" ? 1.09 : 1.045;
    for (const cone of all(".woofer", stereo)) {
      cone.animate(
        [{ scale: 1 }, { scale: strength, offset: 0.25 }, { scale: 1 }],
        { id: "entrance", duration: 380, easing: "ease-out" },
      );
    }
  }

  // The silent preview illustrates the preset. Once enabled, read the actual output spectrum.
  function drawStereo(live = false) {
    const percent = slider.valueAsNumber;
    const moving = music.playing && canAnimate();
    const measured = live && moving && percent > 0 && analyser && !audio.paused;
    if (measured) analyser.getByteFrequencyData(frequencies);
    let low = 0;
    bars.forEach((bar, i) => {
      let value = 0;
      if (measured) {
        const start = Math.floor(1.32 ** i);
        const end = Math.max(start + 1, Math.floor(1.32 ** (i + 1)));
        for (let j = start; j < end; j++) value = Math.max(value, frequencies[j] / 210);
      } else if (music.playing && percent) {
        const shape = tone === "bass" && i < 6 ? 1.7 : tone === "voice" ? (i < 9 ? 0.38 : 1.4) : 1;
        value = (0.48 + 0.22 * Math.sin(i * 1.43) + 0.14 * Math.cos(i * 0.58)) *
          shape * Math.sqrt(percent / 100) * level;
      }
      if (i < 5) low = Math.max(low, value);
      bar.style.setProperty("--height", Math.min(1, Math.max(0.045, value)));
    });
    stereo.style.setProperty("--beat", moving ? Math.min(low, 1) : 0);
  }
  function adjustSample() {
    const percent = slider.valueAsNumber;
    updateLights();
    select(".gain-head output").value = percent + "%";
    dial.value = percent;
    stereo.style.setProperty("--rotation", (percent * 0.45 - 135) + "deg");
    select("#stereo-mode").textContent = (savedMix ? "Original" : tone) + " " + percent + "%";
    compare.disabled = !savedMix && percent === 100 && tone === "default";
    compare.setAttribute("aria-pressed", String(Boolean(savedMix)));
    compare.textContent = savedMix ? "Back to mix" : "Try original";
    select("#tone-description").textContent = savedMix ? "Original at 100%." : descriptions[tone];
    slider.setAttribute("aria-valuetext", slider.value + "%");
    dial.setAttribute("aria-valuetext", percent + "%");
    for (const preset of presets) preset.setAttribute("aria-pressed", String(preset.dataset.tone === tone));
    drawStereo();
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
  function editMix() {
    savedMix = null;
    adjustSample();
  }
  compare.onclick = () => {
    if (savedMix) {
      slider.value = savedMix.volume;
      tone = savedMix.tone;
      savedMix = null;
    } else {
      savedMix = { volume: slider.value, tone };
      slider.value = 100;
      tone = "default";
    }
    adjustSample();
    previewBeat();
  };
  slider.oninput = editMix;
  dial.oninput = () => {
    slider.value = dial.value;
    editMix();
  };
  // Use relative drag so grabbing the knob never jumps straight to high gain.
  dial.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    dial.focus({ preventScroll: true });
    dial.setPointerCapture(event.pointerId);
    const start = dial.valueAsNumber;
    dial.onpointermove = (move) => {
      if (move.pointerId !== event.pointerId) return;
      slider.value = start + (move.clientX - event.clientX + event.clientY - move.clientY) * 2;
      editMix();
    };
  };
  dial.onlostpointercapture = () => (dial.onpointermove = null);
  select("#gain-reset").onclick = () => {
    slider.value = 100;
    editMix();
  };
  for (const preset of presets)
    preset.onclick = () => {
      tone = preset.dataset.tone;
      editMix();
      previewBeat();
    };
  adjustSample();
  function readMeter() {
    if (visible && canAnimate()) drawStereo(true);
    const db = Math.max(-60, Math.round(20 * Math.log10(rms())));
    if (stereo.classList.contains("lit") && canAnimate()) {
      // Compensate for boost so the glow still follows transients at 600%.
      const boost = 20 * Math.log10(Math.max(1, slider.valueAsNumber / 100));
      const pulse = Math.min(1, Math.max(0, (db - boost + 54) / 24));
      stereo.style.setProperty("--pulse", pulse.toFixed(3));
    }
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
    updateLights();
    drawStereo();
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
      frequencies = new Uint8Array(analyser.frequencyBinCount);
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
  audition.onclick = () => (enabled ? mute() : enable(!interrupted()));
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
