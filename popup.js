// Bawandar — Instant Stale-While-Revalidate Popup UI

const cardsEl = document.getElementById("cards");
const emptyEl = document.getElementById("empty");
const footerEl = document.getElementById("footer");
const statusTextEl = document.getElementById("status-text");
const batchBtn = document.getElementById("batch-btn");

const itemsById = new Map(); // tabId -> MediaItem
let orderedIds = [];         // Stable order while popup stays open
let activeIds = new Set();   // Tabs played during this session
let pausedByBatch = [];      // tabIds paused via "Pause All" or Solo
let dismissedIds = new Set();// Manually dismissed tabs (re-appear if played again)
let lastPlayedTabId = null;  // Most recently played/toggled tab for Option+P
let lastActiveAt = {};       // tabId -> timestamp (ms) for smart TTL & LRU cap
let autoStatusByTab = {};    // tabId -> "Paused for Shorts" / "Ducked 18%" / etc.
let activeDrag = null;       // { tabId, ratio }
let hasInitialTabsCheck = false;

// ── Inline Monochrome SVG Icons ─────────────────────────────────────────────

const SVG_PREV = `<svg width="16" height="12" viewBox="0 0 18 12" fill="currentColor"><path d="M9 6l8-5v10L9 6zM1 6l8-5v10L1 6z"/></svg>`;
const SVG_NEXT = `<svg width="16" height="12" viewBox="0 0 18 12" fill="currentColor"><path d="M9 6L1 1v10l8-5zm8 0L9 1v10l8-5z"/></svg>`;
const SVG_PLAY = `<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><path d="M4.2 2.4l9.6 5.6-9.6 5.6V2.4z"/></svg>`;
const SVG_PAUSE = `<svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="2" width="3.5" height="12" rx="1"/><rect x="9.5" y="2" width="3.5" height="12" rx="1"/></svg>`;
const SVG_MUTED = `<svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor"><path d="M7.5 3L4 6H1.5a.5.5 0 0 0-.5.5v3a.5.5 0 0 0 .5.5H4l3.5 3a.5.5 0 0 0 .8-.4V3.4a.5.5 0 0 0-.8-.4zm6.4 2.4a.6.6 0 0 0-.9 0L11.5 7 10 5.4a.6.6 0 1 0-.9.9L10.6 7.9 9.1 9.4a.6.6 0 1 0 .9.9l1.5-1.5 1.5 1.5a.6.6 0 1 0 .9-.9l-1.5-1.5 1.5-1.6a.6.6 0 0 0 0-.9z"/></svg>`;
const SVG_NOTE = `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 18V6l11-2v12a3 3 0 1 1-2-2.83V7.28l-7 1.27V18a3 3 0 1 1-2-2.83z"/></svg>`;
const SVG_YT_ART = `<svg viewBox="0 0 24 17" fill="none"><rect width="24" height="17" rx="4" fill="rgba(255,255,255,0.22)"/><path d="M10 5l6 3.5-6 3.5V5z" fill="#fff"/></svg>`;
const SVG_SPOTIFY_DOT = `<svg viewBox="0 0 24 24" fill="#1DB954"><circle cx="12" cy="12" r="10"/><path d="M7.2 9.4c3.2-.9 6.6-.7 9.6.8" stroke="#121216" stroke-width="1.9" stroke-linecap="round" fill="none"/><path d="M8 12.6c2.6-.7 5.4-.5 7.8.7" stroke="#121216" stroke-width="1.7" stroke-linecap="round" fill="none"/><path d="M8.8 15.6c2-.5 4.2-.3 6 .6" stroke="#121216" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>`;
const SVG_YT_DOT = `<svg viewBox="0 0 24 17"><rect width="24" height="17" rx="4" fill="#FF3B30"/><path d="M10 5l6 3.5-6 3.5V5z" fill="#fff"/></svg>`;

// ── Time Formatting ─────────────────────────────────────────────────────────

function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  if (hrs > 0) return `${hrs}:${pad(mins)}:${pad(rem)}`;
  return `${pad(mins)}:${pad(rem)}`;
}

function getLivePosition(item) {
  if (!item || !Number.isFinite(item.currentTime)) return 0;
  let pos = item.currentTime;
  if (item.isPlaying && !item.isLive && item.fetchedAt) {
    pos += Math.max(0, (Date.now() - item.fetchedAt) / 1000);
  }
  if (item.duration > 0) {
    pos = Math.min(item.duration, Math.max(0, pos));
  }
  return Math.max(0, pos);
}

// ── Storage Helpers ─────────────────────────────────────────────────────────

function touchTabActivity(tabId, ts = Date.now()) {
  lastActiveAt[String(tabId)] = ts;
}

function persistCache() {
  const obj = {};
  for (const [id, item] of itemsById.entries()) {
    obj[String(id)] = item;
  }
  chrome.storage.session.set({
    [OMNI_CACHE_KEY]: obj,
    [OMNI_ACTIVE_KEY]: Array.from(activeIds),
    [OMNI_PAUSED_KEY]: Array.from(new Set(pausedByBatch)),
    [OMNI_DISMISSED_KEY]: Array.from(dismissedIds),
    [OMNI_LAST_KEY]: lastPlayedTabId,
    [OMNI_ACTIVITY_KEY]: lastActiveAt,
  });
}

function shouldKeepInStack(item, tab, now = Date.now()) {
  if (!item || !tab) return false;
  if (item.isPlaying || tab.audible) return true;
  if (dismissedIds.has(tab.id)) return false;
  if (isTabIdleExpired(tab.id, lastActiveAt, false, now, item || tab)) return false;
  if (pausedByBatch.includes(tab.id)) return true;
  if (activeIds.has(tab.id) && item.hasMedia) return true;
  return false;
}

function enforcePausedCap(now = Date.now()) {
  const paused = [];
  for (const [id, item] of itemsById.entries()) {
    if (!item || item.isPlaying) continue;
    if (isTabIdleExpired(id, lastActiveAt, false, now, item)) {
      evictTabFromPopup(id);
      continue;
    }
    paused.push(id);
  }
  const evictions = pausedEvictions(paused, lastActiveAt, id => itemsById.get(id));
  for (const id of evictions) evictTabFromPopup(id);
  return evictions.length > 0;
}

function evictTabFromPopup(tabId) {
  itemsById.delete(tabId);
  activeIds.delete(tabId);
  pausedByBatch = pausedByBatch.filter((pid) => pid !== tabId);
  delete lastActiveAt[String(tabId)];
  if (lastPlayedTabId === tabId) {
    const rest = Array.from(activeIds);
    lastPlayedTabId = rest.length > 0 ? rest[rest.length - 1] : null;
  }
  orderedIds = orderedIds.filter((oid) => oid !== tabId);
  const card = cardsEl.querySelector(`.card[data-tab-id="${tabId}"]`);
  if (card) card.remove();
}

async function updateBadgeQuick() {
  try {
    const tabs = await chrome.tabs.query({});
    const playingCount = tabs.filter((t) => t.audible && !t.mutedInfo?.muted).length;
    if (playingCount >= 2) {
      await chrome.action.setBadgeBackgroundColor({ color: "#0A84FF" });
      if (chrome.action.setBadgeTextColor) {
        await chrome.action.setBadgeTextColor({ color: "#FFFFFF" });
      }
      await chrome.action.setBadgeText({ text: String(playingCount) });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }
  } catch {}
}

// ── Tab Discovery & Direct Control (zero service-worker hop!) ───────────────

async function inspectTabFast(tab) {
  if (!tab || typeof tab.id !== "number" || isRestrictedUrl(tab.url) || tab.discarded) {
    return null;
  }
  const fallback = fallbackItemFromTab(tab);
  const execPromise = chrome.scripting
    .executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: omniMedia,
    })
    .then((res) => (res && res[0] ? res[0].result : null))
    .catch(() => null);

  const result = await withTimeout(execPromise, OMNI_SCAN_TIMEOUT_MS, null);
  if (!result) {
    return tab.audible ? fallback : null;
  }

  return {
    tabId: tab.id,
    windowId: tab.windowId,
    url: tab.url || "",
    favIconUrl: tab.favIconUrl || "",
    site: result.site || fallback.site,
    siteLabel: result.siteLabel || fallback.siteLabel,
    title: result.title || fallback.title,
    subtitle: result.subtitle || fallback.subtitle,
    artwork: result.artwork || fallback.artwork || "",
    isPlaying: Boolean(result.isPlaying),
    isAd: Boolean(result.isAd),
    isLive: Boolean(result.isLive),
    muted: Boolean(tab.mutedInfo && tab.mutedInfo.muted),
    currentTime: Number.isFinite(result.currentTime) ? result.currentTime : 0,
    duration: Number.isFinite(result.duration) ? result.duration : 0,
    canPrev: Boolean(result.canPrev),
    canNext: Boolean(result.canNext),
    canSeek: Boolean(result.canSeek),
    hasMedia: Boolean(result.hasMedia || tab.audible),
    fetchedAt: result.fetchedAt || Date.now(),
    isFallback: false,
  };
}

async function controlTabFast(tabId, action, value) {
  try {
    const res = await withTimeout(
      chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: omniMedia,
        args: value === undefined ? [action] : [action, value],
      }),
      1500,
      null
    );
    return res && res[0] ? res[0].result : null;
  } catch (err) {
    console.warn("[Bawandar] control failed:", action, err);
    return null;
  }
}

async function inspectTrackedTab(tab) {
  const fresh = await inspectTabFast(tab);
  return withSpotifySnapshot(tab, fresh, itemsById.get(tab.id),
    activeIds.has(tab.id) || pausedByBatch.includes(tab.id));
}

async function refreshSingleTab(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    const item = await inspectTrackedTab(tab);
    const now = Date.now();
    if (item && (item.isPlaying || tab.audible)) {
      activeIds.add(tabId);
      dismissedIds.delete(tabId);
      touchTabActivity(tabId, now);
    }
    if (item && shouldKeepInStack(item, tab, now)) {
      if (!Number.isFinite(Number(lastActiveAt[String(tabId)]))) touchTabActivity(tabId, now);
      itemsById.set(tabId, item);
      if (!orderedIds.includes(tabId)) orderedIds.push(tabId);
      patchCard(item);
      if (enforcePausedCap(now)) renderAllCards();
      else updateFooter();
      persistCache();
    } else if (itemsById.has(tabId)) {
      removeItem(tabId);
    }
  } catch {
    if (itemsById.has(tabId)) removeItem(tabId);
  }
}

function scheduleTabResync(tabId, delays = [200]) {
  for (const ms of delays) {
    setTimeout(() => refreshSingleTab(tabId), ms);
  }
}

// ── DOM Rendering & In-Place Patching (zero artwork flicker!) ───────────────

function buildSiteDotHTML(item) {
  if (item.site === "spotify") return SVG_SPOTIFY_DOT;
  if (item.site === "youtube" || item.site === "ytmusic") return SVG_YT_DOT;
  if (item.favIconUrl && /^https?:\/\//i.test(item.favIconUrl)) {
    return `<img src="${escapeAttr(item.favIconUrl)}" alt="" />`;
  }
  return SVG_NOTE;
}

function escapeAttr(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function createCardElement(item) {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.tabId = String(item.tabId);

  card.innerHTML = `
    <div class="hover-actions">
      <button class="mini-btn" data-action="solo" type="button" title="Play only this tab">Solo</button>
      <span class="mini-sep" aria-hidden="true"></span>
      <button class="mini-btn" data-action="mute" type="button" title="Toggle tab mute">Mute</button>
      <span class="mini-sep" aria-hidden="true"></span>
      <button class="mini-btn" data-action="dismiss" type="button" aria-label="Remove from list" title="Hide card">×</button>
    </div>

    <div class="card-top">
      <button class="art-btn" data-action="focus" type="button" title="Jump to tab">
        <div class="art-fallback ${escapeAttr(item.site)}">
          ${item.site === "youtube" || item.site === "ytmusic" ? SVG_YT_ART : SVG_NOTE}
        </div>
        <img class="art-img hidden" alt="" referrerpolicy="no-referrer" />
        <span class="site-dot" aria-hidden="true"></span>
      </button>

      <div class="meta">
        <div>
          <div class="title-row">
            <button class="title-btn" data-action="focus" type="button" title="Jump to tab"></button>
            <div class="status-icons" aria-hidden="true">
              <span class="muted-badge hidden" title="Muted">${SVG_MUTED}</span>
              <div class="eq"><span></span><span></span><span></span><span></span><span></span></div>
            </div>
          </div>
          <div class="subtitle"></div>
        </div>

        <div class="controls">
          <button class="ctrl-btn" data-action="prev" type="button" aria-label="Previous track" title="Previous">${SVG_PREV}</button>
          <button class="ctrl-btn" data-action="toggle" type="button" aria-label="Play or pause" title="Play / Pause">${SVG_PLAY}</button>
          <button class="ctrl-btn" data-action="next" type="button" aria-label="Next track" title="Next">${SVG_NEXT}</button>
        </div>
      </div>
    </div>

    <div class="progress-wrap">
      <div class="progress-hit" data-action="seek-track">
        <div class="bar"><div class="bar-fill"></div></div>
      </div>
      <div class="times">
        <span class="time-elapsed">00:00</span>
        <span class="time-remaining">--:--</span>
      </div>
    </div>
  `;

  // Wire image fallback gracefully
  const img = card.querySelector(".art-img");
  const fb = card.querySelector(".art-fallback");
  img.addEventListener("error", () => {
    img.classList.add("hidden");
    img.dataset.src = "";
    fb.classList.remove("hidden");
  });

  // Wire card button clicks + clicking anywhere on card background to jump to tab
  card.addEventListener("click", (e) => {
    const tabId = Number(card.dataset.tabId);
    const btn = e.target.closest("button[data-action]");
    if (btn) {
      handleCardAction(tabId, btn.dataset.action);
      return;
    }
    if (e.target.closest("button, .volume-row, .controls, .hover-actions, .progress-hit, .progress-wrap")) {
      return;
    }
    handleCardAction(tabId, "focus");
  });

  // Wire interactive progress scrubbing
  const hit = card.querySelector(".progress-hit");
  hit.addEventListener("pointerdown", (e) => {
    const tabId = Number(card.dataset.tabId);
    const current = itemsById.get(tabId);
    if (!current || !current.canSeek || current.isLive || current.duration <= 0) return;

    e.preventDefault();
    hit.setPointerCapture(e.pointerId);
    hit.classList.add("dragging");

    const computeRatio = (clientX) => {
      const rect = hit.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };

    const ratio = computeRatio(e.clientX);
    activeDrag = { tabId, ratio };
    updateProgressOnly(card, current, current.duration * ratio);

    const onMove = (ev) => {
      const r = computeRatio(ev.clientX);
      activeDrag = { tabId, ratio: r };
      updateProgressOnly(card, current, current.duration * r);
    };

    const onUp = async (ev) => {
      hit.removeEventListener("pointermove", onMove);
      hit.removeEventListener("pointerup", onUp);
      hit.removeEventListener("pointercancel", onUp);
      hit.classList.remove("dragging");

      const finalRatio = computeRatio(ev.clientX);
      activeDrag = null;

      // Optimistic update + renew the media timeout
      const now = Date.now();
      current.currentTime = current.duration * finalRatio;
      current.fetchedAt = now;
      touchTabActivity(tabId, now);
      updateProgressOnly(card, current, current.currentTime);
      persistCache();

      await controlTabFast(tabId, "seek", finalRatio);
      scheduleTabResync(tabId, [220]);
    };

    hit.addEventListener("pointermove", onMove);
    hit.addEventListener("pointerup", onUp);
    hit.addEventListener("pointercancel", onUp);
  });

  return card;
}

function updateProgressOnly(card, item, overridePosSec) {
  const wrap = card.querySelector(".progress-wrap");
  const hit = card.querySelector(".progress-hit");
  const bar = card.querySelector(".bar");
  const fill = card.querySelector(".bar-fill");
  const elapsedEl = card.querySelector(".time-elapsed");
  const remainingEl = card.querySelector(".time-remaining");

  if (item.isLive) {
    wrap.classList.remove("hidden");
    hit.classList.remove("seekable");
    bar.classList.add("is-live");
    fill.style.width = "100%";
    elapsedEl.innerHTML = `<span class="live-label"><span class="live-dot"></span>LIVE</span>`;
    remainingEl.textContent = "";
    return;
  }

  bar.classList.remove("is-live");
  if (item.duration > 0) {
    wrap.classList.remove("hidden");
    hit.classList.toggle("seekable", Boolean(item.canSeek));
    const pos =
      typeof overridePosSec === "number"
        ? Math.max(0, Math.min(item.duration, overridePosSec))
        : getLivePosition(item);
    const pct = Math.max(0, Math.min(100, (pos / item.duration) * 100));
    fill.style.width = `${pct.toFixed(2)}%`;
    elapsedEl.textContent = formatTime(pos);
    remainingEl.textContent = `-${formatTime(Math.max(0, item.duration - pos))}`;
  } else {
    // Keep layout tidy when duration is genuinely unknown (e.g. live radio stream)
    wrap.classList.remove("hidden");
    hit.classList.remove("seekable");
    fill.style.width = item.isPlaying ? "100%" : "0%";
    fill.style.opacity = item.isPlaying ? "0.3" : "0.15";
    elapsedEl.textContent = item.isPlaying ? "Playing" : "Paused";
    remainingEl.textContent = "";
    return;
  }
  fill.style.opacity = "1";
}

function patchCard(item) {
  let card = cardsEl.querySelector(`.card[data-tab-id="${item.tabId}"]`);
  if (!card) {
    card = createCardElement(item);
    cardsEl.appendChild(card);
  }

  card.classList.toggle("is-playing", Boolean(item.isPlaying));
  card.classList.toggle("is-muted", Boolean(item.muted));

  // Artwork (never touch src if unchanged → zero blink)
  const img = card.querySelector(".art-img");
  const fb = card.querySelector(".art-fallback");
  if (item.artwork) {
    if (img.dataset.src !== item.artwork) {
      img.dataset.src = item.artwork;
      img.src = item.artwork;
    }
    img.classList.remove("hidden");
    fb.classList.add("hidden");
  } else {
    img.dataset.src = "";
    img.classList.add("hidden");
    fb.classList.remove("hidden");
  }

  const dot = card.querySelector(".site-dot");
  const nextDot = buildSiteDotHTML(item);
  if (dot.dataset.sig !== nextDot) {
    dot.dataset.sig = nextDot;
    dot.innerHTML = nextDot;
  }

  // Title & subtitle
  const titleBtn = card.querySelector(".title-btn");
  if (titleBtn.textContent !== item.title) {
    titleBtn.textContent = item.title;
    titleBtn.title = `${item.title} — Click to jump to tab`;
  }
  const subEl = card.querySelector(".subtitle");
  const autoReason = autoStatusByTab[String(item.tabId)] || "";
  card.classList.toggle("is-auto", Boolean(autoReason && !item.needsWake));
  const nextSub = autoReason ? `${item.subtitle} · ${autoReason}` : item.subtitle;
  if (subEl.textContent !== nextSub) {
    subEl.textContent = nextSub;
  }

  // Muted indicator & hover action label
  card.querySelector(".muted-badge").classList.toggle("hidden", !item.muted);
  const muteBtn = card.querySelector('button[data-action="mute"]');
  muteBtn.textContent = item.muted ? "Unmute" : "Mute";
  muteBtn.classList.toggle("active", Boolean(item.muted));

  // Transport buttons
  const prevBtn = card.querySelector('button[data-action="prev"]');
  const toggleBtn = card.querySelector('button[data-action="toggle"]');
  const nextBtn = card.querySelector('button[data-action="next"]');

  prevBtn.disabled = !item.canPrev;
  nextBtn.disabled = !item.canNext;

  const desiredIcon = item.isPlaying ? SVG_PAUSE : SVG_PLAY;
  if (toggleBtn.dataset.icon !== (item.isPlaying ? "pause" : "play")) {
    toggleBtn.dataset.icon = item.isPlaying ? "pause" : "play";
    toggleBtn.innerHTML = desiredIcon;
  }
  toggleBtn.title = item.isPlaying ? "Pause" : "Play";

  if (item.needsWake) {
    toggleBtn.title = "Reopen Spotify and resume";
    subEl.textContent = "Spotify · Play to wake tab";
    prevBtn.disabled = nextBtn.disabled = true;
  } else if (item.isFallback) {
    toggleBtn.title = "Allow playback control on " + getHostname(item.url);
    subEl.textContent = item.siteLabel + " · Click play/pause to allow";
  }

  // Progress bar (skip if user is currently dragging this card)
  if (!activeDrag || activeDrag.tabId !== item.tabId) {
    updateProgressOnly(card, item);
  }
}

function renderAllCards() {
  const validIds = orderedIds.filter((id) => itemsById.has(id));
  orderedIds = validIds;

  // Remove cards that are gone
  for (const el of Array.from(cardsEl.querySelectorAll(".card"))) {
    const id = Number(el.dataset.tabId);
    if (!itemsById.has(id)) el.remove();
  }

  // Append/order cards in place
  for (const [index, id] of orderedIds.entries()) {
    const item = itemsById.get(id);
    patchCard(item);
    const el = cardsEl.querySelector(`.card[data-tab-id="${id}"]`);
    if (el) {
      dashboard.attach(el, item);
      if (cardsEl.children[index] !== el) cardsEl.insertBefore(el, cardsEl.children[index]);
    }
  }

  const count = orderedIds.length;
  if (count === 0) {
    if (hasInitialTabsCheck) {
      emptyEl.classList.remove("hidden");
      cardsEl.classList.add("hidden");
    }
  } else {
    emptyEl.classList.add("hidden");
    cardsEl.classList.remove("hidden");
  }

  updateFooter();
}

function removeItem(tabId) {
  itemsById.delete(tabId);
  orderedIds = orderedIds.filter((id) => id !== tabId);
  const el = cardsEl.querySelector(`.card[data-tab-id="${tabId}"]`);
  if (el) el.remove();
  renderAllCards();
  persistCache();
}

function updateFooter() {
  const items = orderedIds.map((id) => itemsById.get(id)).filter(Boolean);
  if (items.length < 2) {
    footerEl.classList.add("hidden");
    return;
  }

  footerEl.classList.remove("hidden");
  const playingCount = items.filter((i) => i.isPlaying).length;
  const hasResumable = pausedByBatch.some((id) => itemsById.has(id));

  if (playingCount > 0) {
    statusTextEl.textContent = `${playingCount} playing${shortcutHint}`;
    batchBtn.textContent = "Pause All";
    batchBtn.dataset.mode = "pause";
  } else if (hasResumable) {
    statusTextEl.textContent = `Paused${shortcutHint}`;
    batchBtn.textContent = "Resume All";
    batchBtn.dataset.mode = "resume";
  } else {
    statusTextEl.textContent = `${items.length} ready${shortcutHint}`;
    batchBtn.textContent = "Resume All";
    batchBtn.dataset.mode = "resume";
  }
}

// ── Actions ─────────────────────────────────────────────────────────────────

async function handleCardAction(tabId, action) {
  const item = itemsById.get(tabId);
  if (!item) return;

  if (action === "focus") {
    touchTabActivity(tabId);
    persistCache();
    try {
      await chrome.windows.update(item.windowId, { focused: true });
      await chrome.tabs.update(tabId, { active: true });
      window.close();
    } catch {
      removeItem(tabId);
    }
    return;
  }

  if (action === "mute") {
    const nextMuted = !item.muted;
    item.muted = nextMuted;
    touchTabActivity(tabId);
    patchCard(item);
    persistCache();
    try {
      await chrome.tabs.update(tabId, { muted: nextMuted });
      updateBadgeQuick();
    } catch {}
    return;
  }

  if (action === "dismiss") {
    dismissedIds.add(tabId);
    activeIds.delete(tabId);
    pausedByBatch = pausedByBatch.filter((id) => id !== tabId);
    delete lastActiveAt[String(tabId)];
    if (lastPlayedTabId === tabId) {
      const rest = Array.from(activeIds);
      lastPlayedTabId = rest.length > 0 ? rest[rest.length - 1] : null;
    }
    removeItem(tabId);
    return;
  }

  if (action === "toggle" && item.needsWake) {
    await chrome.runtime.sendMessage({ type: "wakeSpotify", tabId }).catch(() => {});
    return;
  }

  if (action === "toggle" && item.isFallback && /^https?:/.test(item.url)) {
    const url = new URL(item.url);
    const origins = [url.protocol + "//" + url.hostname + "/*"];
    const granted = await chrome.permissions.request({ origins }).catch(() => false);
    if (!granted) return;
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (tab?.url !== item.url) return;
  }

  if (action === "toggle") {
    // Optimistic instant flip + renew the media timeout
    const now = Date.now();
    const pos = getLivePosition(item);
    item.currentTime = pos;
    item.isPlaying = !item.isPlaying;
    item.fetchedAt = now;
    activeIds.delete(tabId);
    activeIds.add(tabId);
    dismissedIds.delete(tabId);
    touchTabActivity(tabId, now);
    lastPlayedTabId = tabId;
    patchCard(item);
    updateFooter();
    persistCache();

    await controlTabFast(tabId, "toggle");
    scheduleTabResync(tabId, [450, 1200]);
    updateBadgeQuick();
    return;
  }

  if (action === "prev" || action === "next") {
    touchTabActivity(tabId);
    persistCache();
    await controlTabFast(tabId, action);
    scheduleTabResync(tabId, [240, 800]);
    return;
  }

  if (action === "solo") {
    const now = Date.now();
    const othersToPause = [];
    for (const [otherId, otherItem] of itemsById.entries()) {
      if (otherId === tabId) continue;
      if (otherItem.isPlaying) {
        othersToPause.push(otherId);
        otherItem.currentTime = getLivePosition(otherItem);
        otherItem.isPlaying = false;
        otherItem.fetchedAt = now;
        touchTabActivity(otherId, now);
        patchCard(otherItem);
      }
    }

    if (!item.isPlaying) {
      item.currentTime = getLivePosition(item);
      item.isPlaying = true;
      item.fetchedAt = now;
      patchCard(item);
    }

    if (othersToPause.length > 0) pausedByBatch = othersToPause;
    touchTabActivity(tabId, now);
    lastPlayedTabId = tabId;
    updateFooter();
    persistCache();

    await Promise.allSettled([
      controlTabFast(tabId, "play"),
      ...othersToPause.map((id) => controlTabFast(id, "pause")),
    ]);
    scheduleTabResync(tabId, [240]);
    othersToPause.forEach((id) => scheduleTabResync(id, [240]));
    updateBadgeQuick();
  }
}

batchBtn.addEventListener("click", async () => {
  const mode = batchBtn.dataset.mode;
  const items = orderedIds.map((id) => itemsById.get(id)).filter(Boolean);
  const now = Date.now();

  if (mode === "pause") {
    const playingIds = items.filter((i) => i.isPlaying).map((i) => i.tabId);
    if (playingIds.length === 0) return;

    pausedByBatch = playingIds;
    for (const id of playingIds) {
      const it = itemsById.get(id);
      if (it) {
        it.currentTime = getLivePosition(it);
        it.isPlaying = false;
        it.fetchedAt = now;
        touchTabActivity(id, now);
        patchCard(it);
      }
    }
    updateFooter();
    persistCache();

    await Promise.allSettled(playingIds.map((id) => controlTabFast(id, "pause")));
    playingIds.forEach((id) => scheduleTabResync(id, [240]));
    updateBadgeQuick();
    return;
  }

  // Resume mode
  const targetIds = pausedByBatch.filter((id) => itemsById.has(id));
  const resumeIds = targetIds.length > 0 ? targetIds : items.map((i) => i.tabId);
  pausedByBatch = [];

  for (const id of resumeIds) {
    const it = itemsById.get(id);
    if (it) {
      it.currentTime = getLivePosition(it);
      it.isPlaying = true;
      it.fetchedAt = now;
      touchTabActivity(id, now);
      patchCard(it);
    }
  }
  updateFooter();
  persistCache();

  await Promise.allSettled(resumeIds.map((id) => controlTabFast(id, "play")));
  resumeIds.forEach((id) => scheduleTabResync(id, [240]));
  updateBadgeQuick();
});

// ── Live 1s Progress Ticker + Idle Timeout Sweep ──────────────────────────

setInterval(() => {
  const now = Date.now();
  let removedAny = false;
  for (const id of Array.from(orderedIds)) {
    const item = itemsById.get(id);
    if (!item) continue;
    if (item.isPlaying) {
      touchTabActivity(id, now);
      if (!item.isLive && (!activeDrag || activeDrag.tabId !== id)) {
        const card = cardsEl.querySelector(`.card[data-tab-id="${id}"]`);
        if (card) updateProgressOnly(card, item);
      }
    } else if (isTabIdleExpired(id, lastActiveAt, false, now, item)) {
      evictTabFromPopup(id);
      removedAny = true;
    }
  }
  if (enforcePausedCap(now)) removedAny = true;
  if (removedAny) {
    renderAllCards();
    persistCache();
  }
}, 1000);

// ── Instant Startup Sequence (Stale-While-Revalidate) ───────────────────────

function sortInitialOrder(items) {
  const rank = (it) => {
    if (it.isPlaying && !it.muted) return 0;
    if (it.isPlaying) return 1;
    if (it.site === "spotify") return 2;
    if (it.site === "youtube" || it.site === "ytmusic") return 3;
    return 4;
  };
  return items.sort((a, b) => rank(a) - rank(b));
}

let shortcutHint = "";
async function init() {
  chrome.runtime.sendMessage("recover").catch(() => {});
  chrome.commands.getAll().then(commands => {
    const key = commands.find(c => c.name === "toggle-pause-all")?.shortcut;
    shortcutHint = key ? " • " + key : "";
    updateFooter();
  }).catch(() => {});
  // Fire both reads in parallel immediately on open
  const storagePromise = chrome.storage.session
    .get([
      OMNI_CACHE_KEY,
      OMNI_ACTIVE_KEY,
      OMNI_PAUSED_KEY,
      OMNI_DISMISSED_KEY,
      OMNI_LAST_KEY,
      OMNI_ACTIVITY_KEY,
      OMNI_AUTO_STATUS_KEY,
    ])
    .catch(() => ({}));
  const tabsPromise = chrome.tabs.query({}).catch(() => []);

  // PHASE 1: Instant paint from pre-warmed session cache (~3-15ms), dropping expired cards
  const stored = await storagePromise;
  autoStatusByTab =
    stored[OMNI_AUTO_STATUS_KEY] && typeof stored[OMNI_AUTO_STATUS_KEY] === "object"
      ? stored[OMNI_AUTO_STATUS_KEY]
      : {};
  const now = Date.now();
  const initialPruned = pruneExpiredFromMaps({
    cache: stored[OMNI_CACHE_KEY] || {},
    activeIds: Array.isArray(stored[OMNI_ACTIVE_KEY]) ? stored[OMNI_ACTIVE_KEY] : [],
    pausedByBatch: Array.isArray(stored[OMNI_PAUSED_KEY]) ? stored[OMNI_PAUSED_KEY] : [],
    dismissedIds: Array.isArray(stored[OMNI_DISMISSED_KEY]) ? stored[OMNI_DISMISSED_KEY] : [],
    lastActiveAt:
      stored[OMNI_ACTIVITY_KEY] && typeof stored[OMNI_ACTIVITY_KEY] === "object"
        ? stored[OMNI_ACTIVITY_KEY]
        : {},
    lastPlayedTabId: typeof stored[OMNI_LAST_KEY] === "number" ? stored[OMNI_LAST_KEY] : null,
    now,
  });

  activeIds = new Set(initialPruned.activeIds);
  pausedByBatch = initialPruned.pausedByBatch;
  dismissedIds = new Set(initialPruned.dismissedIds);
  lastActiveAt = initialPruned.lastActiveAt;
  lastPlayedTabId = initialPruned.lastPlayedTabId;

  const cachedList = Object.values(initialPruned.cache).filter(
    (it) => it && (it.isPlaying || activeIds.has(it.tabId) || pausedByBatch.includes(it.tabId))
  );
  if (cachedList.length > 0) {
    sortInitialOrder(cachedList);
    orderedIds = cachedList.map((it) => it.tabId);
    for (const it of cachedList) itemsById.set(it.tabId, it);
    renderAllCards();
  }

  // PHASE 2: Reconcile against live tab list (~5-10ms)
  const tabs = await tabsPromise;
  hasInitialTabsCheck = true;

  const liveTabMap = new Map(tabs.map((t) => [t.id, t]));
  const phase2Now = Date.now();
  const live = pruneExpiredFromMaps({
    cache: Object.fromEntries(itemsById),
    activeIds: [...activeIds],
    pausedByBatch,
    dismissedIds: [...dismissedIds],
    lastActiveAt,
    lastPlayedTabId,
    liveTabMap,
    now: phase2Now,
  });
  activeIds = new Set(live.activeIds);
  pausedByBatch = live.pausedByBatch;
  dismissedIds = new Set(live.dismissedIds);
  lastActiveAt = live.lastActiveAt;
  lastPlayedTabId = live.lastPlayedTabId;
  itemsById.clear();
  for (const item of Object.values(live.cache)) {
    const tab = liveTabMap.get(item.tabId);
    if (!tab || (!tab.audible && !activeIds.has(tab.id) && !pausedByBatch.includes(tab.id))) continue;
    item.muted = Boolean(tab.mutedInfo?.muted);
    item.windowId = tab.windowId;
    itemsById.set(tab.id, item);
    if (!orderedIds.includes(tab.id)) orderedIds.push(tab.id);
  }

  const trackedIds = new Set([...activeIds, ...pausedByBatch]);
  const candidates = tabs.filter((t) => isCandidateMediaTab(t, trackedIds));

  // Show ONLY genuinely audible tabs immediately with fallback info (no spam!)
  for (const tab of candidates) {
    if (tab.audible && !itemsById.has(tab.id)) {
      activeIds.add(tab.id);
      dismissedIds.delete(tab.id);
      touchTabActivity(tab.id, phase2Now);
      const fb = fallbackItemFromTab(tab);
      itemsById.set(tab.id, fb);
      orderedIds.push(tab.id);
    }
  }

  // Sort only on initial load so cards don't jump under cursor while interacting
  if (cachedList.length === 0 && itemsById.size > 0) {
    const sorted = sortInitialOrder(Array.from(itemsById.values()));
    orderedIds = sorted.map((it) => it.tabId);
  }
  renderAllCards();

  // PHASE 3: Parallel background refresh of ONLY audible / session-active / focused media tab
  await Promise.allSettled(
    candidates.map(async (tab) => {
      const fresh = await inspectTrackedTab(tab);
      const checkNow = Date.now();
      if (fresh && (fresh.isPlaying || tab.audible)) {
        activeIds.add(tab.id);
        dismissedIds.delete(tab.id);
        touchTabActivity(tab.id, checkNow);
      }
      if (fresh && shouldKeepInStack(fresh, tab, checkNow)) {
        if (!Number.isFinite(Number(lastActiveAt[String(tab.id)]))) touchTabActivity(tab.id, checkNow);
        itemsById.set(tab.id, fresh);
        if (!orderedIds.includes(tab.id)) orderedIds.push(tab.id);
        patchCard(fresh);
        updateFooter();
      } else if (itemsById.has(tab.id)) {
        itemsById.delete(tab.id);
        activeIds.delete(tab.id);
        pausedByBatch = pausedByBatch.filter((id) => id !== tab.id);
        delete lastActiveAt[String(tab.id)];
        orderedIds = orderedIds.filter((id) => id !== tab.id);
        const el = cardsEl.querySelector(`.card[data-tab-id="${tab.id}"]`);
        if (el) el.remove();
        renderAllCards();
      }
    })
  );

  enforcePausedCap(Date.now());
  renderAllCards();
  persistCache();
  updateBadgeQuick();
}

chrome.storage?.session?.onChanged?.addListener((changes) => {
  if (!changes[OMNI_AUTO_STATUS_KEY]) return;
  autoStatusByTab = changes[OMNI_AUTO_STATUS_KEY].newValue || {};
  for (const item of itemsById.values()) patchCard(item);
});

chrome.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (!("audible" in changeInfo || "mutedInfo" in changeInfo || "title" in changeInfo || "url" in changeInfo)) return;
  if (itemsById.has(tabId) || (tab?.audible && !tab.mutedInfo?.muted)) {
    refreshSingleTab(tabId);
  }
});

chrome.tabs?.onRemoved?.addListener((tabId) => {
  if (itemsById.has(tabId)) removeItem(tabId);
});

init();
