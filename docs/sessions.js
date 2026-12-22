const envelopes = [
  "skeffjmd6tkdeflld6ujcefmlb5uleefmle7skeefimd6tkddflld6ujddfllb5uldefmme7",
  "snldkgpd5smicjgogcumjbkgpe6umkckgphdrmkbjgpe6smickgogbumjbjgpe6umkbjgohb",
  "tkcdajmc6tkcdakmf8ukddaklb5tkdeakme8tlcdakmc6tlcdakmf7ulddaklb5tjddajme9",
];

// The three bar envelopes describe the RMS levels of the original loops.
// Rendering them locally leaves the audio files unloaded until a listener opts in.
function createSessions(music, selectTrack, render, renderTime, inCall) {
  const audio = select("#sample");
  const panel = select(".sampler");
  const progress = select(".scrubber input");
  const waveform = select(".signal");
  const listen = select("#listen");
  const audition = select("#audition");
  const stop = select(".sound-stop");
  const status = select("#sound-status");
  const covers = [
    "url(assets/storm.webp) 80% center",
    "url(assets/sessions-night.webp) 12% center",
    "url(assets/calm.webp) 90% center",
  ];
  let current = -1;
  let enabled = false;
  let level = 0.74;
  let graph, gain, analyser, levels;
  let pending = 0;
  let timeout;
  function drawSignal() {
    const bars = Array.from(envelopes[current], (n, i) => {
      const h = parseInt(n, 32);
      return '<rect x="' + 4 * i + '" y="' + (16 - h / 2) + '" width="2.2" rx="1" height="' + h + '"/>';
    }).join("");
    const mask =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 288 32" preserveAspectRatio="none">' +
      bars +
      "</svg>";
    waveform.style.setProperty("--waveform", 'url("data:image/svg+xml,' + encodeURIComponent(mask) + '")');
  }
  function showProgress() {
    const duration = music.tracks[current][2];
    progress.value = music.elapsed;
    progress.setAttribute("aria-valuetext", time(music.elapsed) + " of " + time(duration));
    select("#elapsed").textContent = time(music.elapsed);
    waveform.style.setProperty("--position", (music.elapsed / duration) * 100 + "%");
  }
  function cue() {
    if (current === music.index) return;
    current = music.index;
    const [title, , duration] = music.tracks[current];
    select(".sample-title strong").textContent = title;
    root.style.setProperty("--cover", covers[current]);
    progress.max = duration;
    select("#duration").textContent = time(duration);
    drawSignal();
    if (canAnimate())
      select(".cover div").animate([{ transform: "rotateY(78deg)" }, { transform: "rotateY(0deg)" }], {
        duration: 380,
        easing: "ease-out",
        id: "entrance",
      });
  }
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
    cue();
    showProgress();
    const audible = enabled && music.playing;
    describe(listen, audible ? "Pause music sample" : "Play music sample");
    setIcon(listen, audible);
    panel.classList.toggle("sounding", audible);
    select(".scenarios").hidden = !enabled;
    listen.setAttribute("aria-expanded", String(enabled));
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
      status.textContent = "Couldn’t play the sample. Press Play to retry.";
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
  listen.onclick = () => {
    if (enabled && music.playing) {
      music.playing = false;
      enabled = false;
      render();
    } else enable();
  };
  for (const button of all("[data-skip]"))
    button.onclick = () => selectTrack(music, Number(button.dataset.skip));
  function seek(position) {
    music.elapsed = position;
    if (enabled) audio.currentTime = position;
    showProgress();
  }
  progress.oninput = () => {
    seek(Number(progress.value));
    renderTime(music);
  };
  audio.ontimeupdate = () => {
    if (!enabled || audio.paused || !music.playing) return;
    music.elapsed = audio.currentTime;
    showProgress();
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
