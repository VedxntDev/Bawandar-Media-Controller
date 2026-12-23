// Keep the opening sky continuous behind the header until the reader scrolls.
const masthead = select(".home-header");
const sectionLinks = all('#menu a[href^="#"]').map((link) => ({ link, section: select(link.hash) }));
let activeLink;
function updateHeader() {
  const marker = masthead.offsetHeight + innerHeight * 0.2;
  const current = sectionLinks.find(({ section }) => {
    const { top, bottom } = section.getBoundingClientRect();
    return top <= marker && bottom > marker;
  })?.link;
  if (activeLink !== current) {
    activeLink?.removeAttribute("aria-current");
    current?.setAttribute("aria-current", "location");
    activeLink = current;
  }
  masthead.classList.toggle("scrolled", scrollY > 6);
}
window.addEventListener("scroll", updateHeader, { passive: true });
new ResizeObserver(updateHeader).observe(document.body);
updateHeader();

// Keep a single install action in view as the visitor scrolls past the introduction.
new IntersectionObserver(([entry]) => {
  masthead.classList.toggle("past-install", entry.boundingClientRect.bottom <= 0);
}).observe(select(".hero [data-install]"));

// Repeat the marks visually but announce each service just once.
const services = select(".services");
const serviceWindow = select(".service-window", services);
const serviceList = select("ul", services);
const serviceCopy = serviceList.cloneNode(true);
serviceCopy.setAttribute("aria-hidden", "true");
serviceList.after(serviceCopy);

let highlighted = null;
let releaseTap;
function holdServices(target) {
  clearTimeout(releaseTap);
  const item = target?.closest("li") ?? null;
  if (highlighted !== item) {
    highlighted?.classList.remove("highlight");
    highlighted = item;
    highlighted?.classList.add("highlight");
  }
  services.classList.toggle("holding", Boolean(target));
}
serviceWindow.addEventListener("pointerover", (event) => {
  if (event.pointerType !== "touch") holdServices(event.target);
});
serviceWindow.addEventListener("pointerleave", (event) => {
  if (event.pointerType !== "touch") holdServices(null);
});
serviceWindow.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "touch") holdServices(event.target);
});
serviceWindow.addEventListener("pointerup", (event) => {
  // On a tap, leave enough time for a full buffering pass before resuming.
  if (event.pointerType === "touch") releaseTap = setTimeout(() => holdServices(null), 2600);
});
serviceWindow.addEventListener("pointercancel", () => holdServices(null));

const motionButton = select("#motion");
function updateMotionControl() {
  services.classList.toggle("running", canAnimate());
  if (!canAnimate()) {
    holdServices(null);
    delete root.dataset.intro;
    for (const animation of document.getAnimations()) {
      if (animation.id === "entrance") animation.cancel();
    }
  }
  describe(motionButton, canAnimate() ? "Pause motion" : "Resume motion");
  setIcon(motionButton, canAnimate());
}
motionButton.onclick = () => {
  if (root.dataset.paused) delete root.dataset.paused;
  else root.dataset.paused = "true";
  savePreference("bawandar-motion", root.dataset.paused ? "paused" : "playing");
  updateMotionControl();
};
updateMotionControl();
reducedMotion.addEventListener("change", updateMotionControl);

const demo = select("#demo");
const video = select("video", demo);
select(".watch").onclick = (event) => {
  event.preventDefault();
  sessions.mute();
  demo.showModal();
  video.play().catch(() => {
    /* Native controls remain available. */
  });
};
demo.onclose = () => {
  video.pause();
  video.currentTime = 0;
};

// These local examples never touch the visitor's actual tabs or audio.
const music = {
  site: "Spotify",
  tracks: [
    ["Midnight Signal", "Bawandar", 24, "midnight"],
    ["Side A", "Bawandar", 20, "side-a"],
    ["Quiet Weather", "Bawandar", 32, "weather"],
  ],
  index: 0,
  elapsed: 0,
  playing: true,
};
const clip = {
  site: "YouTube",
  tracks: [
    ["Lisbon in 30 seconds", "City Walks", 30],
    ["A day in Kyoto", "Field Notes", 112],
    ["Inside the studio", "Sun Atlas", 493],
  ],
  index: 0,
  elapsed: 5,
  playing: false,
};
const tabs = [music, clip];
const batch = select("#batch");
const clipButton = select("#clip");
const callButton = select("#call");
const shortButton = select("#short-toggle");
const shortSwipe = select("#short-swipe");
const reel = select(".reel-hit");
const shortReels = [
  ["Lisbon at sunset", "lisbon"],
  ["Kyoto after dark", "kyoto"],
  ["Alpine morning", "alps"],
];
let shortIndex = 0;
let onShort = false;
let resumeMusic = false;
let shortResumeTimer;
const level = select("#level");
const wave = select("#wave");
let onCall = false;
let pausedTogether = [];
let restoreTimer;
let ducking = false;
let lastPlayed = music;
const duckLevel = select("#duck-level");
let clock;
const bento = select(".bento");
const sessions = createSessions(music, render, renderTime, () => onCall || onShort || Boolean(shortResumeTimer));
duckLevel.onchange = () => {
  if (!clip.playing && !onCall) toggleTab(clip);
  else updateVolume();
};

for (let i = 0; i < 80; i++) {
  const bar = document.createElement("i");
  bar.style.height =
    12 + Math.abs(48 * Math.sin(i * 0.29) + 20 * Math.cos(i * 0.17) + 17 * Math.sin(i * 1.93)) + "%";
  bar.style.setProperty("--period", 0.35 + 0.36 * Math.abs(Math.sin(i * 0.13)) + "s");
  bar.style.setProperty("--offset", -i * 0.092 + "s");
  wave.append(bar);
}
function updateVolume() {
  wave.classList.toggle("silent", !music.playing);
  const limit = Number(duckLevel.value) || (clip.tracks[clip.index][2] <= 180 ? 18 : 10);
  const volume = music.playing ? (ducking ? limit : 74) : 0;
  sessions.volume(volume);
  select(".duck").classList.toggle("lowered", ducking && music.playing);
  select("#fade-state").textContent = !music.playing ? "Spotify" : !ducking ? "Music volume"
    : clip.playing ? "Music fades from 74% to" : "Returning to 74%…";
  level.textContent = music.playing ? volume + "%" : "Paused";
  Array.from(wave.children).forEach((bar, i) => bar.classList.toggle("quiet", i >= volume * 0.8));
}
function setIcon(button, playing) {
  select("use", button).setAttribute("href", playing ? "#pause" : "#play");
}
function time(seconds) {
  seconds = Math.floor(seconds);
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}
function renderTime(tab) {
  const duration = tab.tracks[tab.index][2];
  const input = select("input", tab.node);
  input.max = duration;
  input.value = tab.elapsed;
  input.style.setProperty("--time", (tab.elapsed / duration) * 100 + "%");
  input.setAttribute("aria-valuetext", time(tab.elapsed) + " of " + time(duration));
  select(".times span", tab.node).textContent = time(tab.elapsed);
  select(".times span:last-child", tab.node).textContent = "-" + time(duration - tab.elapsed);
}
function render() {
  for (const tab of tabs) {
    const [title, artist] = tab.tracks[tab.index];
    const node = tab.node;
    select("strong", node).textContent = title;
    select(".meta span", node).textContent = tab.site + " · " + artist;
    node.classList.toggle("playing", tab.playing);
    const toggle = select("[data-toggle]", node);
    setIcon(toggle, tab.playing);
    toggle.setAttribute("aria-label", (tab.playing ? "Pause " : "Play ") + tab.site);
    renderTime(tab);
  }
  setIcon(recordButton, music.playing);
  select("span", recordButton).textContent = music.playing ? "Pause Spotify" : "Resume Spotify";
  describe(select(".vinyl-toggle"), music.playing ? "Pause Spotify record" : "Resume Spotify record");
  select(".playlist").classList.toggle("stopped", !music.playing);
  const playing = tabs.filter((t) => t.playing).length;
  select(".batch span").textContent = playing ? playing + " playing" : "Paused";
  batch.textContent = playing && !pausedTogether.length ? "Pause all" : "Resume all";
  select("span", clipButton).textContent = clip.playing ? "Pause clip" : "Play clip";
  setIcon(clipButton, clip.playing);
  select("span", callButton).textContent = onCall ? "End call" : "Start call";
  callButton.setAttribute("aria-pressed", String(onCall));
  select(".calls").classList.toggle("on-call", onCall);
  const state = select(".call-state");
  if (onCall || state.textContent) {
    state.textContent =
      (onCall ? "Call active" : "Call ended") + (music.playing ? " · Music playing" : " · Music paused");
  }
  const shortsPanel = select(".shorts");
  shortsPanel.classList.toggle("on-short", onShort);
  shortsPanel.classList.toggle("resuming", Boolean(shortResumeTimer && resumeMusic && !onCall));
  setIcon(shortButton, onShort);
  setIcon(select(".reel-play"), onShort);
  const action = onShort ? "Stop Short" : "Play Short";
  select("span", shortButton).textContent = action;
  reel.setAttribute("aria-label", action);
  select("#reel-state").textContent = onShort ? "Short playing" : "YouTube Shorts";
  for (const side of all(".side-reel")) {
    const index = (shortIndex + Number(side.dataset.direction) + shortReels.length) % shortReels.length;
    side.dataset.scene = shortReels[index][1];
    side.setAttribute("aria-label", "Play " + shortReels[index][0]);
  }
  const [title, scene] = shortReels[shortIndex];
  select("#reel-title").textContent = title;
  select(".reel-card").dataset.scene = scene;
  select("#dock-track").textContent = music.tracks[music.index][0];
  const playback = music.playing ? "Spotify playing"
    : onCall ? "Paused for call"
    : !resumeMusic ? "Spotify paused"
    : onShort ? "Paused for Shorts"
    : "Resuming in 1.5s…";
  const status = select("#dock-state");
  if (status.textContent !== playback) status.textContent = playback;
  // In the stacked layout the other player can be below the viewport.
  select("#compact-state").textContent = onShort && !music.playing
    ? "Spotify paused"
    : shortResumeTimer && !onCall ? playback : "";
  if (clip.playing) {
    clearTimeout(restoreTimer);
    restoreTimer = null;
    ducking = true;
  } else if (ducking && !restoreTimer) {
    restoreTimer = setTimeout(() => {
      ducking = false;
      restoreTimer = null;
      updateVolume();
    }, 1500);
  }
  updateVolume();
  sessions.sync();
  updateClock();
  select(".key-feedback").textContent = tabs
    .map((tab) => tab.site + " " + (tab.playing ? "playing" : "paused"))
    .join(" · ");
}
// A call and a Short may overlap. Only restore music that the demo paused itself.
function cancelResume() {
  clearTimeout(shortResumeTimer);
  shortResumeTimer = null;
  resumeMusic = false;
}
function interruptMusic() {
  resumeMusic ||= music.playing;
  music.playing = false;
}
function restoreMusic() {
  if (!onCall && !onShort && !shortResumeTimer && resumeMusic) {
    music.playing = true;
    resumeMusic = false;
  }
}
function toggleTab(tab) {
  if (tab === music) cancelResume();
  lastPlayed = tab;
  tab.playing = !tab.playing;
  pausedTogether = [];
  render();
}
for (const tab of tabs) {
  tab.node = select("#player").content.firstElementChild.cloneNode(true);
  select(".batch").before(tab.node);
  select(".art img", tab.node).src = "assets/" + tab.site.toLowerCase() + "-icon.svg";
  select("input", tab.node).setAttribute("aria-label", "Seek " + tab.site);
  select("input", tab.node).oninput = (event) => {
    tab.elapsed = Number(event.target.value);
    if (tab === music) sessions.seek(tab.elapsed);
    renderTime(tab);
  };
  select("[data-toggle]", tab.node).onclick = () => toggleTab(tab);
  const solo = select("[data-solo]", tab.node);
  describe(solo, "Solo " + tab.site);
  solo.onclick = () => {
    lastPlayed = tab;
    pausedTogether = tabs.filter(
      (other) => other !== tab && (other.playing || pausedTogether.includes(other)),
    );
    for (const other of tabs) other.playing = other === tab;
    cancelResume();
    render();
  };
  for (const button of all("[data-step]", tab.node)) {
    const step = Number(button.dataset.step);
    button.setAttribute("aria-label", (step > 0 ? "Next " : "Previous ") + tab.site + " track");
    button.onclick = () => selectTrack(tab, step);
  }
}
function selectTrack(tab, step) {
  tab.index = (tab.index + tab.tracks.length + step) % tab.tracks.length;
  tab.elapsed = 0;
  render();
  if (canAnimate()) {
    select(".art", tab.node).animate(
      [
        { opacity: 0.3, transform: "rotateY(" + step * 90 + "deg)" },
        { opacity: 1, transform: "rotateY(0)" },
      ],
      { id: "entrance", duration: 350, easing: "ease-out" },
    );
    select(".meta strong", tab.node).animate(
      [
        { opacity: 0, transform: "translateX(" + step * 14 + "px)" },
        { opacity: 1, transform: "none" },
      ],
      { id: "entrance", duration: 300, easing: "ease-out" },
    );
  }
}
const recordButton = select("#record-toggle");
recordButton.onclick = () => toggleTab(music);
clipButton.onclick = () => toggleTab(clip);
select(".vinyl-toggle").onclick = recordButton.onclick;
select("#track-prev").onclick = () => selectTrack(music, -1);
select("#track-next").onclick = () => selectTrack(music, 1);
callButton.onclick = () => {
  onCall = !onCall;
  if (onCall) interruptMusic();
  else restoreMusic();
  render();
};
shortButton.onclick = () => {
  onShort = !onShort;
  if (onShort) {
    clearTimeout(shortResumeTimer);
    shortResumeTimer = null;
    interruptMusic();
  } else if (resumeMusic) {
    shortResumeTimer = setTimeout(() => {
      shortResumeTimer = null;
      restoreMusic();
      render();
    }, 1500);
  }
  render();
};
let swiped = false;
reel.onclick = (event) => {
  if (!swiped || event.detail === 0) shortButton.click();
};
let touchStart;
reel.onpointerdown = (event) => {
  if (!event.isPrimary || event.button !== 0) return;
  reel.setPointerCapture(event.pointerId);
  swiped = false;
  touchStart = event.clientY;
};
reel.onpointercancel = () => (touchStart = null);
reel.onpointerup = (event) => {
  if (!event.isPrimary || touchStart == null) return;
  swiped = touchStart - event.clientY > 32;
  touchStart = null;
  if (!swiped) return;
  changeShort(1, true);
};
shortSwipe.onclick = () => changeShort(1);
select("#short-prev").onclick = () => changeShort(-1);
for (const side of all(".side-reel")) {
  side.onclick = () => changeShort(Number(side.dataset.direction));
}
function changeShort(step, swipe = false) {
  shortIndex = (shortIndex + step + shortReels.length) % shortReels.length;
  if (!onShort) shortButton.click();
  else render();
  if (canAnimate()) {
    for (const animation of select(".reel-card").getAnimations({ subtree: true })) {
      if (["travel", "reel-seek"].includes(animation.animationName)) animation.currentTime = 0;
    }
    select(".scenery").animate(
      [
        { opacity: 0.4, transform: swipe ? "translateY(50%)" : "translateX(" + step * 35 + "%)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { id: "entrance", duration: 280, easing: "ease-out" },
    );
  }
}
batch.onclick = () => {
  cancelResume();
  const playing = tabs.filter((tab) => tab.playing);
  if (playing.length && !pausedTogether.length) {
    pausedTogether = playing;
    for (const tab of playing) tab.playing = false;
  } else {
    for (const tab of pausedTogether.length ? pausedTogether : tabs) {
      if (tab !== music || (!onCall && !onShort)) tab.playing = true;
    }
    pausedTogether = [];
  }
  render();
};
render();
// The hero can start a timed clip before the visitor reaches the feature cards.
function tick() {
  if (document.hidden || select("dialog[open]")) return;
  for (const tab of tabs) {
    if (!tab.playing || (tab === music && sessions.enabled)) continue;
    tab.elapsed = Math.floor(tab.elapsed) + 1;
    if (tab.elapsed >= tab.tracks[tab.index][2]) {
      tab.elapsed = 0;
      if (tab === clip) toggleTab(clip);
    }
    renderTime(tab);
  }
}
function updateClock() {
  const running = clip.playing || (bento.classList.contains("in-view") && music.playing && !sessions.enabled);
  if (running && !clock) clock = setInterval(tick, 1000);
  if (!running && clock) {
    clearInterval(clock);
    clock = null;
  }
}
new IntersectionObserver(([entry]) => {
  bento.classList.toggle("in-view", entry.isIntersecting);
  updateClock();
}).observe(bento);

// Keyboard illustration follows the selected action and operating system.
const commands = all("[data-key]");
const platforms = all("[data-platform]");
const stage = select(".key-stage");
function setPlatform(platform) {
  const modifier = platform === "mac" ? "Option" : "Alt";
  select(".mod", stage).textContent = modifier;
  for (const button of platforms)
    button.setAttribute("aria-pressed", String(button.dataset.platform === platform));
  for (const button of commands) {
    const keys = [modifier];
    if (!button.hasAttribute("data-single")) keys.push("Shift");
    keys.push(button.dataset.key);
    select("span", button).replaceChildren(
      ...keys.map((label) => {
        const key = document.createElement("kbd");
        key.textContent = label;
        return key;
      }),
    );
  }
}
setPlatform(/Win|Linux/.test(navigator.platform) ? "pc" : "mac");
for (const button of platforms) button.onclick = () => setPlatform(button.dataset.platform);
let release;
for (const button of commands) {
  button.onclick = () => {
    for (const row of commands) row.setAttribute("aria-pressed", String(button === row));
    stage.classList.toggle("single", button.hasAttribute("data-single"));
    select(".letter", stage).textContent = button.dataset.key;
    const single = button.hasAttribute("data-single");
    const target = single
      ? lastPlayed
      : button.dataset.key === "S"
        ? music
        : button.dataset.key === "Y"
          ? clip
          : null;
    if (target) toggleTab(target);
    else batch.click();

    if (canAnimate()) {
      select(".key-waves", stage).animate(
        [
          { transform: "scale(.68)", opacity: 1 },
          { transform: "scale(1.2)", opacity: 0 },
        ],
        { id: "entrance", duration: 550, easing: "ease-out" },
      );
    }
    stage.classList.add("pressed");
    clearTimeout(release);
    release = setTimeout(() => stage.classList.remove("pressed"), 180);
  };
}

// Animate on first entry only. All content is laid out and readable without JS.
const entrances = new IntersectionObserver(
  (entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      if (!canAnimate()) continue;
      const distance = target.matches(".key") ? 90 : 34;
      target.animate(
        [
          { opacity: 0.18, translate: "0 " + distance + "px" },
          { opacity: 1, translate: "0 0" },
        ],
        {
          id: "entrance",
          duration: 680,
          delay: Number(target.dataset.delay || 0),
          easing: "cubic-bezier(.19,1,.27,1)",
          fill: "backwards",
        },
      );
    }
  },
  { rootMargin: "0px 0px -5% 0px" },
);
for (const selector of [
  ".intro",
  ".panel",
  ".console",
  ".key-copy",
  ".key",
  ".command-list button",
  ".faq h2",
  "details",
  ".ending .wrap",
]) {
  all(selector).forEach((item, index) => {
    item.dataset.delay = String(index * 55);
    entrances.observe(item);
  });
}

const shortcuts = select("#shortcuts");
const keyboard = select(".keyboard");
shortcuts.addEventListener("pointermove", (event) => {
  if (!canAnimate() || event.pointerType !== "mouse") return;
  const box = stage.getBoundingClientRect();
  const tilt = (point, start, size) => Math.min(1, Math.max(-1, (2 * (point - start)) / size - 1));
  keyboard.style.setProperty("--rx", 38 - 11 * tilt(event.clientY, box.y, box.height) + "deg");
  keyboard.style.setProperty("--ry", 13 * tilt(event.clientX, box.x, box.width) + "deg");
});
shortcuts.addEventListener("pointerleave", () => {
  keyboard.style.removeProperty("--rx");
  keyboard.style.removeProperty("--ry");
});
