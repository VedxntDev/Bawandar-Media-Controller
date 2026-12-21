// Paste the published Chrome Web Store listing URL here to switch every install link.
const STORE_URL = "";

const select = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];

const root = document.documentElement;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canAnimate = () => !reducedMotion.matches && !root.dataset.paused;
const themeButton = select("#theme");
const motionButton = select("#motion");

function savePreference(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* Private browsing can disable storage. */
  }
}
function describe(button, text) {
  button.title = text;
  button.setAttribute("aria-label", text);
}
function applyTheme(theme) {
  const dark = theme === "dark";
  root.dataset.theme = theme;
  select('meta[name="theme-color"]').content = dark ? "#0b0c0d" : "#faf9f4";
  describe(themeButton, dark ? "Switch to light mode" : "Switch to dark mode");
}
applyTheme(root.dataset.theme);
// Start loading the alternate print on intent so that the wipe reveals the artwork.
function prepareTheme() {
  const print = new Image();
  print.src = root.dataset.theme === "dark" ? "assets/storm.webp" : "assets/storm-night.webp";
  return print;
}
themeButton.addEventListener("pointerenter", prepareTheme);
themeButton.addEventListener("focus", prepareTheme);
themeButton.onclick = () => {
  const theme = root.dataset.theme === "dark" ? "light" : "dark";
  const change = () => {
    applyTheme(theme);
    savePreference("bawandar-theme", theme);
  };
  if (!canAnimate() || !document.startViewTransition) return change();
  const rect = themeButton.getBoundingClientRect();
  root.style.setProperty("--sun-x", rect.x + rect.width / 2 + "px");
  root.style.setProperty("--sun-y", rect.y + rect.height / 2 + "px");
  const print = prepareTheme();
  document.startViewTransition(async () => {
    change();
    // A failed image request should never prevent a palette change.
    await print.decode().catch(() => {});
  });
};
function updateMotionControl() {
  if (!canAnimate()) {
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

const menu = select("#menu");
const menuToggle = select("#menu-toggle");
function toggleMenu(open) {
  menu.classList.toggle("open", open);
  menuToggle.setAttribute("aria-expanded", String(open));
}
menuToggle.addEventListener("click", () => toggleMenu(!menu.classList.contains("open")));
document.addEventListener("click", (e) => {
  if (!menuToggle.contains(e.target)) toggleMenu(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && menu.classList.contains("open")) {
    toggleMenu(false);
    menuToggle.focus();
  }
});
for (const dialog of all("dialog")) {
  select(".close", dialog).onclick = () => dialog.close();
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)
      dialog.close();
  });
}
for (const link of all("[data-install]")) {
  if (STORE_URL) {
    link.href = STORE_URL;
  } else {
    link.setAttribute("aria-haspopup", "dialog");
    link.onclick = (event) => {
      event.preventDefault();
      select("#setup").showModal();
    };
  }
}
const demo = select("#demo");
const video = select("video", demo);
select(".watch").onclick = (event) => {
  event.preventDefault();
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
    ["Midnight Signal", "Northline", 220],
    ["Side A", "Sun Atlas", 191],
    ["Quiet Weather", "Northline", 284],
  ],
  index: 0,
  elapsed: 66,
  playing: true,
};
const clip = {
  site: "YouTube",
  tracks: [
    ["Lisbon in 30 seconds", "City Walks", 30],
    ["A day in Kyoto", "Field Notes", 112],
    ["Inside the studio", "Sun Atlas", 83],
  ],
  index: 0,
  elapsed: 5,
  playing: false,
};
const tabs = [music, clip];
const batch = select("#batch");
const clipButton = select("#clip");
const callButton = select("#call");
const level = select("#level");
const wave = select("#wave");
let onCall = false;
let pausedForCall = false;
let pausedTogether = [];
let restoreTimer;
let ducking = false;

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
  const volume = music.playing ? (ducking ? 18 : 74) : 0;
  level.textContent = music.playing ? volume + "%" : "Paused";
  Array.from(wave.children).forEach((bar, i) => bar.classList.toggle("quiet", i >= volume * 0.8));
}
function setIcon(button, playing) {
  select("use", button).setAttribute("href", playing ? "#pause" : "#play");
}
function time(seconds) {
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
    select(".meta span", node).textContent = artist + " · " + tab.site;
    node.classList.toggle("playing", tab.playing);
    const toggle = select("[data-toggle]", node);
    setIcon(toggle, tab.playing);
    toggle.setAttribute("aria-label", (tab.playing ? "Pause " : "Play ") + tab.site);
    renderTime(tab);
  }
  setIcon(recordButton, music.playing);
  select("span", recordButton).textContent = music.playing ? "Pause Spotify" : "Resume Spotify";
  select(".playlist").classList.toggle("stopped", !music.playing);
  const playing = tabs.filter((t) => t.playing).length;
  select(".batch span").textContent = playing ? playing + " playing" : "Paused";
  batch.textContent = playing ? "Pause all" : "Resume all";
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
}
function toggleTab(tab) {
  if (tab === music && onCall) {
    pausedForCall = false;
  }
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
    renderTime(tab);
  };
  select("[data-toggle]", tab.node).onclick = () => toggleTab(tab);
  for (const button of all("[data-step]", tab.node)) {
    const step = Number(button.dataset.step);
    button.setAttribute("aria-label", (step > 0 ? "Next " : "Previous ") + tab.site + " track");
    button.onclick = () => {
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
    };
  }
}
const recordButton = select("#record-toggle");
recordButton.onclick = () => toggleTab(music);
clipButton.onclick = () => toggleTab(clip);
callButton.onclick = () => {
  onCall = !onCall;
  if (onCall) {
    pausedForCall = music.playing;
    music.playing = false;
  } else if (pausedForCall) {
    music.playing = true;
    pausedForCall = false;
  }
  render();
};
batch.onclick = () => {
  const playing = tabs.filter((tab) => tab.playing);
  if (playing.length) {
    pausedTogether = playing;
    for (const tab of playing) tab.playing = false;
  } else {
    for (const tab of pausedTogether.length ? pausedTogether : tabs) {
      if (tab !== music || !onCall) tab.playing = true;
    }
    pausedTogether = [];
  }
  render();
};
render();
let clock;
new IntersectionObserver(([entry]) => {
  entry.target.classList.toggle("in-view", entry.isIntersecting);
  clearInterval(clock);
  if (entry.isIntersecting) {
    clock = setInterval(() => {
      if (document.hidden || select("dialog[open]")) return;
      for (const tab of tabs) {
        if (!tab.playing) continue;
        tab.elapsed++;
        if (tab.elapsed >= tab.tracks[tab.index][2]) {
          tab.elapsed = 0;
          if (tab === clip) toggleTab(clip);
        }
        renderTime(tab);
      }
    }, 1000);
  }
}).observe(select(".bento"));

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
  ".services li",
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
