function createSessions(music, render, renderTime, inCall) {
  const audio = select("#sample");
  const audition = select("#audition");
  const stop = select(".sound-stop");
  const status = select("#sound-status");
  let current = -1;
  let enabled = false;
  let level = 0.74;
  let graph, gain, analyser, levels;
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
    if (!window.AudioContext || location.protocol === "file:") return;
    if (!graph) {
      graph = new AudioContext();
      analyser = graph.createAnalyser();
      analyser.fftSize = 1024;
      levels = new Float32Array(analyser.fftSize);
      gain = graph.createGain();
      gain.gain.value = level;
      audio.volume = 1;
      graph.createMediaElementSource(audio).connect(gain).connect(analyser).connect(graph.destination);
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
    // Use post-fade RMS so softer passages and the volume presets affect the glow.
    analyser.getFloatTimeDomainData(levels);
    let power = 0;
    for (let i = 0; i < levels.length; i++) power += levels[i] * levels[i];
    return Math.min(1, Math.sqrt(power / levels.length) * 6);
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
