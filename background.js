importScripts("adapters.js");

const pendingRefreshTimers = new Map();
const tabLastActivatedAt = new Map(); // tabId -> timestamp (for optional Autoplay Shield)
let autoEvalTimer = null;
let restoreGraceTimer = null;
let callResumeGraceTimer = null;
let spotifyResumeTimer = null;
let spotifyResumeAt = 0;
let autoEvalRunning = false;
let autoEvalPending = false;

const OMNI_RESTORE_GRACE_MS = 1500;
const OMNI_DUCK_DOWN_MS = 350;
const OMNI_DUCK_UP_MS = 600;

async function getPrefs() {
  try {
    const data = await chrome.storage.local.get(OMNI_PREFS_KEY);
    return { ...OMNI_DEFAULT_PREFS, ...(data[OMNI_PREFS_KEY] || {}) };
  } catch {
    return { ...OMNI_DEFAULT_PREFS };
  }
}

async function savePrefs(patch) {
  const next = { ...(await getPrefs()), ...patch };
  await chrome.storage.local.set({ [OMNI_PREFS_KEY]: next });
  return next;
}

async function getSessionState() {
  const data = await chrome.storage.session.get([
    OMNI_CACHE_KEY,
    OMNI_ACTIVE_KEY,
    OMNI_PAUSED_KEY,
    OMNI_DISMISSED_KEY,
    OMNI_LAST_KEY,
    OMNI_ACTIVITY_KEY,
    OMNI_DUCKED_KEY,
    OMNI_CALL_PAUSED_KEY,
    OMNI_AUTO_STATUS_KEY,
    "spotifyPauseDocuments",
  ]);
  return {
    spotifyPauseDocuments: data.spotifyPauseDocuments || {},
    cache: data[OMNI_CACHE_KEY] || {},
    activeIds: Array.isArray(data[OMNI_ACTIVE_KEY]) ? data[OMNI_ACTIVE_KEY] : [],
    pausedByBatch: Array.isArray(data[OMNI_PAUSED_KEY]) ? data[OMNI_PAUSED_KEY] : [],
    dismissedIds: Array.isArray(data[OMNI_DISMISSED_KEY]) ? data[OMNI_DISMISSED_KEY] : [],
    lastPlayedTabId: typeof data[OMNI_LAST_KEY] === "number" ? data[OMNI_LAST_KEY] : null,
    lastActiveAt:
      data[OMNI_ACTIVITY_KEY] && typeof data[OMNI_ACTIVITY_KEY] === "object"
        ? data[OMNI_ACTIVITY_KEY]
        : {},
    duckedTabIds: Array.isArray(data[OMNI_DUCKED_KEY]) ? data[OMNI_DUCKED_KEY] : [],
    pausedByCallIds: Array.isArray(data[OMNI_CALL_PAUSED_KEY]) ? data[OMNI_CALL_PAUSED_KEY] : [],
    autoStatusByTab:
      data[OMNI_AUTO_STATUS_KEY] && typeof data[OMNI_AUTO_STATUS_KEY] === "object"
        ? data[OMNI_AUTO_STATUS_KEY]
        : {},
  };
}

async function saveSessionState(patch) {
  const out = {};
  if ("cache" in patch) out[OMNI_CACHE_KEY] = patch.cache;
  if ("activeIds" in patch) out[OMNI_ACTIVE_KEY] = Array.from(new Set(patch.activeIds));
  if ("pausedByBatch" in patch) out[OMNI_PAUSED_KEY] = Array.from(new Set(patch.pausedByBatch));
  if ("dismissedIds" in patch) out[OMNI_DISMISSED_KEY] = Array.from(new Set(patch.dismissedIds));
  if ("lastPlayedTabId" in patch) out[OMNI_LAST_KEY] = patch.lastPlayedTabId;
  if ("lastActiveAt" in patch) out[OMNI_ACTIVITY_KEY] = patch.lastActiveAt;
  if ("duckedTabIds" in patch) out[OMNI_DUCKED_KEY] = Array.from(new Set(patch.duckedTabIds));
  if ("pausedByCallIds" in patch)
    out[OMNI_CALL_PAUSED_KEY] = Array.from(new Set(patch.pausedByCallIds));
  if ("autoStatusByTab" in patch) out[OMNI_AUTO_STATUS_KEY] = patch.autoStatusByTab;
  await chrome.storage.session.set(out);
}

async function saveCache(cache) {
  await saveSessionState({ cache });
}

async function savePausedByBatch(ids) {
  await saveSessionState({ pausedByBatch: ids });
}

async function updateBadgeFromTabs(tabsOpt) {
  try {
    const tabs = tabsOpt || (await chrome.tabs.query({}));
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
  } catch {
    // Ignore transient errors during shutdown/startup
  }
}

async function inspectTab(tab) {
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
    // Fallback only if tab is genuinely audible right now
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

function shouldKeepInStack(item, tab, activeSet, pausedSet, dismissedSet) {
  if (!item || !tab) return false;
  const playingNow = Boolean(item.isPlaying || tab.audible);
  // Playing tabs always appear (and clear any prior dismiss)
  if (playingNow) return true;
  if (dismissedSet.has(tab.id)) return false;
  // Keep paused tabs ONLY if they were played in this session or paused by batch
  if (pausedSet.has(tab.id)) return true;
  if (activeSet.has(tab.id) && item.hasMedia) return true;
  return false;
}

async function refreshAllCandidateTabs() {
  const [rawState, tabs] = await Promise.all([getSessionState(), chrome.tabs.query({})]);
  await updateBadgeFromTabs(tabs);

  const now = Date.now();
  const tabMap = new Map(tabs.map((t) => [t.id, t]));
  const pruned = pruneExpiredFromMaps({ ...rawState, liveTabMap: tabMap, now });

  const activeSet = new Set(pruned.activeIds);
  const pausedSet = new Set(pruned.pausedByBatch);
  const dismissedSet = new Set(pruned.dismissedIds);
  const lastActiveAt = { ...pruned.lastActiveAt };
  let nextLastId = pruned.lastPlayedTabId;

  const trackedIds = new Set([
    ...Object.keys(pruned.cache).map(Number).filter((id) => activeSet.has(id) || pausedSet.has(id)),
    ...activeSet,
    ...pausedSet,
  ]);

  const candidates = tabs.filter((t) => isCandidateMediaTab(t, trackedIds) ||
    (trackedIds.has(t.id) && isSpotifyPlayer(t)));
  const nextCache = {};

  const results = await Promise.allSettled(candidates.map(async (tab) =>
    withSpotifySnapshot(tab, await inspectTab(tab), pruned.cache[tab.id], trackedIds.has(tab.id))
  ));
  for (const res of results) {
    if (res.status !== "fulfilled" || !res.value) continue;
    const item = res.value;
    const tab = tabMap.get(item.tabId);
    const key = String(item.tabId);
    if (item.isPlaying || tab?.audible) {
      activeSet.add(item.tabId);
      dismissedSet.delete(item.tabId);
      lastActiveAt[key] = now;
      if (!nextLastId) nextLastId = item.tabId;
    }
    if (shouldKeepInStack(item, tab, activeSet, pausedSet, dismissedSet)) {
      if (!Number.isFinite(Number(lastActiveAt[key]))) lastActiveAt[key] = now;
      if (
        !isTabIdleExpired(item.tabId, lastActiveAt, Boolean(item.isPlaying || tab?.audible), now, item)
      ) {
        nextCache[key] = item;
      } else {
        activeSet.delete(item.tabId);
        pausedSet.delete(item.tabId);
        delete lastActiveAt[key];
      }
    }
  }

  // Final pass enforces smart TTL + LRU paused cap (4 max)
  const finalState = pruneExpiredFromMaps({
    cache: nextCache,
    activeIds: Array.from(activeSet),
    pausedByBatch: Array.from(pausedSet),
    dismissedIds: Array.from(dismissedSet),
    lastActiveAt,
    lastPlayedTabId: nextLastId,
    liveTabMap: tabMap,
    now,
  });

  await saveSessionState({
    cache: finalState.cache,
    activeIds: finalState.activeIds,
    pausedByBatch: finalState.pausedByBatch,
    dismissedIds: finalState.dismissedIds,
    lastActiveAt: finalState.lastActiveAt,
    lastPlayedTabId: finalState.lastPlayedTabId,
  });
}

function scheduleTabRefresh(tabId, delayMs = 120) {
  const existing = pendingRefreshTimers.get(tabId);
  if (existing) clearTimeout(existing);

  const timer = setTimeout(async () => {
    pendingRefreshTimers.delete(tabId);
    try {
      const tab = await chrome.tabs.get(tabId);
      const fresh = await inspectTab(tab);
      // Read after the scan so another tab's pause during a slow scan isn't lost.
      const state = await getSessionState();
      const now = Date.now();
      const activeSet = new Set(state.activeIds);
      const pausedSet = new Set(state.pausedByBatch);
      const dismissedSet = new Set(state.dismissedIds);
      const lastActiveAt = { ...state.lastActiveAt };
      const key = String(tabId);

      const item = withSpotifySnapshot(tab, fresh, state.cache[key],
        activeSet.has(tabId) || pausedSet.has(tabId));
      const playingNow = Boolean(item && (item.isPlaying || tab.audible));
      const wasPlaying = Boolean(state.cache[key] && state.cache[key].isPlaying);

      if (playingNow) {
        activeSet.add(tabId);
        dismissedSet.delete(tabId);
        lastActiveAt[key] = now;
      } else if (wasPlaying && item) {
        // Reset smart TTL countdown when playback pauses
        lastActiveAt[key] = now;
      }

      const expired = isTabIdleExpired(tabId, lastActiveAt, playingNow, now, item || tab);
      if (expired) {
        delete state.cache[key];
        delete lastActiveAt[key];
        activeSet.delete(tabId);
        pausedSet.delete(tabId);
      } else if (item && shouldKeepInStack(item, tab, activeSet, pausedSet, dismissedSet)) {
        if (!Number.isFinite(Number(lastActiveAt[key]))) lastActiveAt[key] = now;
        state.cache[key] = item;
      } else {
        delete state.cache[key];
      }

      const finalState = pruneExpiredFromMaps({
        cache: state.cache,
        activeIds: Array.from(activeSet),
        pausedByBatch: Array.from(pausedSet),
        dismissedIds: Array.from(dismissedSet),
        lastActiveAt,
        lastPlayedTabId: state.lastPlayedTabId,
        now,
      });

      await saveSessionState({
        cache: finalState.cache,
        activeIds: finalState.activeIds,
        pausedByBatch: finalState.pausedByBatch,
        dismissedIds: finalState.dismissedIds,
        lastActiveAt: finalState.lastActiveAt,
        lastPlayedTabId: finalState.lastPlayedTabId,
      });
      await updateBadgeFromTabs();
    } catch {
      // Tab closed before timer fired
    }
  }, delayMs);

  pendingRefreshTimers.set(tabId, timer);
}

async function executeTabAction(tabId, action, value) {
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
  } catch {
    return null;
  }
}

async function handlePauseResumeAll() {
  const [rawState, tabs] = await Promise.all([getSessionState(), chrome.tabs.query({})]);
  const now = Date.now();
  const tabMap = new Map(tabs.map((t) => [t.id, t]));
  const pruned = pruneExpiredFromMaps({ ...rawState, liveTabMap: tabMap, now });
  const trackedIds = new Set([
    ...Object.keys(pruned.cache).map(Number),
    ...pruned.activeIds,
    ...pruned.pausedByBatch,
  ]);
  const candidates = tabs.filter((t) => isCandidateMediaTab(t, trackedIds));
  const lastActiveAt = { ...pruned.lastActiveAt };

  // Detect currently playing tabs (check live tab state quickly in parallel)
  const inspected = await Promise.allSettled(candidates.map((t) => inspectTab(t)));
  const playingTabs = [];
  for (const r of inspected) {
    if (r.status === "fulfilled" && r.value && (r.value.isPlaying || tabMap.get(r.value.tabId)?.audible)) {
      playingTabs.push(r.value.tabId);
    }
  }

  if (playingTabs.length > 0) {
    await Promise.allSettled(playingTabs.map((id) => executeTabAction(id, "pause")));
    playingTabs.forEach((id) => {
      lastActiveAt[String(id)] = now;
    });
    await saveSessionState({
      cache: pruned.cache,
      activeIds: [...pruned.activeIds, ...playingTabs],
      pausedByBatch: playingTabs,
      dismissedIds: pruned.dismissedIds,
      lastActiveAt,
      lastPlayedTabId: pruned.lastPlayedTabId,
    });
    playingTabs.forEach((id) => scheduleTabRefresh(id, 220));
    return;
  }

  // Nothing currently playing → resume non-expired tabs remembered in pausedByBatch
  const validIds = pruned.pausedByBatch.filter((id) => tabMap.has(id));
  if (validIds.length > 0) {
    await Promise.allSettled(validIds.map((id) => executeTabAction(id, "play")));
    validIds.forEach((id) => {
      lastActiveAt[String(id)] = now;
    });
    await saveSessionState({
      cache: pruned.cache,
      activeIds: [...pruned.activeIds, ...validIds],
      pausedByBatch: [],
      dismissedIds: pruned.dismissedIds,
      lastActiveAt,
      lastPlayedTabId: pruned.lastPlayedTabId,
    });
    validIds.forEach((id) => scheduleTabRefresh(id, 220));
  } else {
    await saveSessionState({
      cache: pruned.cache,
      activeIds: pruned.activeIds,
      pausedByBatch: [],
      dismissedIds: pruned.dismissedIds,
      lastActiveAt,
      lastPlayedTabId: pruned.lastPlayedTabId,
    });
  }
}

async function handleLastPlayedToggle() {
  const [rawState, tabs] = await Promise.all([getSessionState(), chrome.tabs.query({})]);
  const now = Date.now();
  const tabMap = new Map(tabs.map((t) => [t.id, t]));
  const pruned = pruneExpiredFromMaps({ ...rawState, liveTabMap: tabMap, now });

  const validTab = (id) => {
    const t = tabMap.get(id);
    return t && !t.discarded && !isRestrictedUrl(t.url) ? t : null;
  };

  let target = pruned.lastPlayedTabId ? validTab(pruned.lastPlayedTabId) : null;
  if (!target) {
    target = tabs.find((t) => t.audible && !t.discarded && !isRestrictedUrl(t.url)) || null;
  }
  if (!target) {
    for (let i = pruned.activeIds.length - 1; i >= 0 && !target; i--) {
      target = validTab(pruned.activeIds[i]);
    }
  }
  if (!target) {
    for (let i = pruned.pausedByBatch.length - 1; i >= 0 && !target; i--) {
      target = validTab(pruned.pausedByBatch[i]);
    }
  }
  if (!target) {
    await saveSessionState({
      cache: pruned.cache,
      activeIds: pruned.activeIds,
      pausedByBatch: pruned.pausedByBatch,
      dismissedIds: pruned.dismissedIds,
      lastActiveAt: pruned.lastActiveAt,
      lastPlayedTabId: null,
    });
    return;
  }

  await executeTabAction(target.id, "toggle");
  const lastActiveAt = { ...pruned.lastActiveAt, [String(target.id)]: now };
  await saveSessionState({
    cache: pruned.cache,
    activeIds: [...pruned.activeIds.filter((id) => id !== target.id), target.id],
    pausedByBatch: pruned.pausedByBatch,
    dismissedIds: pruned.dismissedIds.filter((id) => id !== target.id),
    lastActiveAt,
    lastPlayedTabId: target.id,
  });
  scheduleTabRefresh(target.id, 220);
}

async function handleSiteToggle(targetSite) {
  const [state, tabs] = await Promise.all([getSessionState(), chrome.tabs.query({})]);
  const matches = tabs.filter((t) => {
    if (isRestrictedUrl(t.url) || t.discarded) return false;
    const site = getSiteKind(t.url);
    if (targetSite === "youtube") return site === "youtube" || site === "ytmusic";
    return site === targetSite;
  });
  if (matches.length === 0) return;

  // Prefer an audible tab, otherwise most recently active tab, else first
  const preferred =
    matches.find((t) => t.audible) ||
    matches.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];

  await executeTabAction(preferred.id, "toggle");
  const now = Date.now();
  await saveSessionState({
    activeIds: [...state.activeIds.filter((id) => id !== preferred.id), preferred.id],
    dismissedIds: state.dismissedIds.filter((id) => id !== preferred.id),
    lastActiveAt: { ...state.lastActiveAt, [String(preferred.id)]: now },
    lastPlayedTabId: preferred.id,
  });
  scheduleTabRefresh(preferred.id, 180);
}

// ── Smooth Volume Ducking, Call Auto-Pause, Ad Guard & Menus ───────────────

async function executeTabVolume(tabId, mode, targetLevel = 1, durationMs = 0) {
  try {
    const res = await withTimeout(
      chrome.scripting.executeScript({
        target: { tabId },
        world: "MAIN",
        func: omniSetTabVolume,
        args: [String(mode), Number(targetLevel) || 0, Number(durationMs) || 0],
      }),
      1200,
      null
    );
    return res && res[0] ? res[0].result : null;
  } catch {
    return null;
  }
}

async function restoreAllDuckedTabs(durationMs = OMNI_DUCK_UP_MS) {
  if (restoreGraceTimer) {
    clearTimeout(restoreGraceTimer);
    restoreGraceTimer = null;
  }
  const [{ duckedTabIds, autoStatusByTab }, tabs] = await Promise.all([getSessionState(), chrome.tabs.query({})]);
  const liveIds = new Set(tabs.filter((t) => !t.discarded && !isRestrictedUrl(t.url)).map((t) => t.id));
  const toRestore = duckedTabIds.filter((id) => liveIds.has(id));
  const results = await Promise.all(toRestore.map(id => executeTabVolume(id, "restore", 1, durationMs)));
  const remaining = toRestore.filter((id, i) => !results[i]?.ok);
  const nextStatus = { ...autoStatusByTab };
  for (const id of toRestore) {
    if (!remaining.includes(id) && String(nextStatus[String(id)] || "").startsWith("Ducked")) {
      delete nextStatus[String(id)];
    }
  }
  await saveSessionState({ duckedTabIds: remaining, autoStatusByTab: nextStatus });
}

function scheduleAudioAutomation(delayMs = 240) {
  if (autoEvalTimer) clearTimeout(autoEvalTimer);
  autoEvalTimer = setTimeout(() => {
    autoEvalTimer = null;
    evaluateAudioAutomation();
  }, delayMs);
}

// Injected in the isolated world only for audible YouTube tabs.
function watchPlayer() {
  if (globalThis.bawandarWatcher) return;
  const selector = "#movie_player.ad-showing, #movie_player.ad-interrupting, .html5-video-player.ad-showing";
  let ad = !!document.querySelector(selector);
  function checkAd() {
    const next = !!document.querySelector(selector);
    if (next === ad) return;
    ad = next;
    if (chrome.runtime?.id) chrome.runtime.sendMessage("ad-change").catch(() => {});
    else observer.disconnect();
  }
  const observer = new MutationObserver(checkAd);
  function attach() {
    observer.disconnect();
    for (const player of document.querySelectorAll("#movie_player, #shorts-player, .html5-video-player")) {
      observer.observe(player, { attributes: true, attributeFilter: ["class"] });
    }
    checkAd();
  }
  globalThis.bawandarWatcher = observer;
  document.addEventListener("yt-navigate-finish", attach);
  document.addEventListener("playing", attach, true);
  attach();
}

// Activating an unloaded tab closes the popup. Finish that explicit Play
// request in the worker and stop if navigation or a tab switch supersedes it.
async function wakeSpotify(tabId) {
  const tab = await chrome.tabs.get(tabId);
  if (!isSpotifyPlayer(tab)) return;
  if (tab.discarded || tab.frozen) {
    await chrome.windows.update(tab.windowId, { focused: true });
    await chrome.tabs.update(tabId, { active: true });
  }
  for (const delay of [0, 250, 500, 1000, 2000, 4000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const current = await chrome.tabs.get(tabId);
    if (!isSpotifyPlayer(current) || !current.active || current.audible) return;
    if (current.discarded || current.status === "loading") continue;
    const result = await executeTabAction(tabId, "resumeSpotify");
    if (result?.ok) {
      scheduleTabRefresh(tabId, 350);
      return;
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "wakeSpotify" && sender.url === chrome.runtime.getURL("popup.html") &&
      Number.isInteger(message.tabId)) {
    wakeSpotify(message.tabId).catch(() => {}); // The user may close the tab while it loads.
  }
  if (message === "ad-change" && getSiteKind(sender.url) === "youtube") scheduleAudioAutomation(30);
  if (message === "recover" && sender.url === chrome.runtime.getURL("popup.html")) recoverVolumes();
});

async function recoverVolumes() {
  const tabs = await chrome.tabs.query({});
  const music = tabs.filter(t => !t.discarded && isMusicUrl(t.url));
  const states = await Promise.all(music.map(t => executeTabVolume(t.id, "get")));
  const lost = music.filter((t, i) => states[i]?.ducked);
  if (lost.length) {
    const { duckedTabIds } = await getSessionState();
    await saveSessionState({ duckedTabIds: [...duckedTabIds, ...lost.map(t => t.id)] });
  }
  scheduleAudioAutomation(30);
}

function isYouTubeShortsUrl(url) {
  if (getSiteKind(url) !== "youtube") return false;
  try {
    return new URL(url).pathname.startsWith("/shorts/");
  } catch {
    return false;
  }
}

// Calls and Shorts share ownership so ending one cannot resume over the other.
// Target the original document only, even if the same tab later loads a new player.
async function syncSpotifyPause(hold, documents, liveTabs, audibleMusic) {
  const owned = { ...documents };
  const newlyPaused = [];
  const resumed = [];
  for (const id of Object.keys(owned)) {
    const tab = liveTabs.get(Number(id));
    if (!isSpotifyPlayer(tab) || tab.discarded) delete owned[id];
  }

  if (hold) {
    clearTimeout(spotifyResumeTimer);
    spotifyResumeTimer = null;
    spotifyResumeAt = 0;
    await Promise.allSettled(audibleMusic.filter(isSpotifyPlayer).map(async ({ id }) => {
      const res = await withTimeout(
        chrome.scripting.executeScript({
          target: { tabId: id }, world: "MAIN", func: omniMedia, args: ["pauseSpotify"],
        }),
        1200,
        null
      );
      const injection = res?.[0];
      if (injection?.result?.ok) {
        owned[id] = injection.documentId || true;
        newlyPaused.push(id);
      }
    }));
  } else if (Object.keys(owned).length) {
    const remaining = spotifyResumeAt ? spotifyResumeAt - Date.now() : OMNI_RESTORE_GRACE_MS;
    if (!spotifyResumeAt || remaining > 0) {
      if (!spotifyResumeAt) spotifyResumeAt = Date.now() + OMNI_RESTORE_GRACE_MS;
      if (!spotifyResumeTimer) {
        // Recheck live triggers after swipe gaps, including when an evaluation is busy.
        spotifyResumeTimer = setTimeout(() => {
          spotifyResumeTimer = null;
          scheduleAudioAutomation(0);
        }, Math.max(10, remaining));
      }
    } else {
      spotifyResumeAt = 0;
      clearTimeout(spotifyResumeTimer);
      spotifyResumeTimer = null;
      await Promise.allSettled(Object.entries(owned).map(async ([id, documentId]) => {
        delete owned[id];
        resumed.push(Number(id));
        const tab = liveTabs.get(Number(id));
        if (!tab || tab.mutedInfo?.muted) return;
        const target = typeof documentId === "string"
          ? { tabId: Number(id), documentIds: [documentId] }
          : { tabId: Number(id) };
        await withTimeout(
          chrome.scripting.executeScript({
            target,
            world: "MAIN", func: omniMedia, args: ["resumeSpotify"],
          }),
          1200,
          null
        );
      }));
    }
  }
  if (JSON.stringify(owned) !== JSON.stringify(documents)) {
    await chrome.storage.session.set({ spotifyPauseDocuments: owned });
  }
  return { owned, newlyPaused, resumed };
}

async function evaluateAudioAutomation(graceExpired = false) {
  if (autoEvalRunning) {
    autoEvalPending = true;
    return;
  }
  autoEvalRunning = true;
  try {
    const [prefs, state, tabs] = await Promise.all([
      getPrefs(),
      getSessionState(),
      chrome.tabs.query({}),
    ]);

    const liveTabMap = new Map(tabs.map((t) => [t.id, t]));
    const audibleTabs = tabs.filter(
      (t) => t.audible && !t.mutedInfo?.muted && !t.discarded && !isRestrictedUrl(t.url)
    );
    const audibleCalls = audibleTabs.filter((t) => isCallHost(t.url));
    const audibleMusic = audibleTabs.filter((t) => isMusicUrl(t.url));

    // Clean stale IDs
    let duckedIds = state.duckedTabIds.filter((id) => liveTabMap.has(id));
    let callPausedIds = state.pausedByCallIds.filter((id) => liveTabMap.has(id));
    const nextStatus = {};
    for (const [k, v] of Object.entries(state.autoStatusByTab || {})) {
      const id = Number(k);
      if (!liveTabMap.has(id)) continue;
      if (duckedIds.includes(id) || callPausedIds.includes(id) || state.spotifyPauseDocuments[k]) {
        nextStatus[k] = v;
      }
    }

    // ── 1. Video Call Auto-Pause (Meet / Zoom / Teams / Discord) ───────────
    if (prefs.callAutoPauseEnabled && audibleCalls.length > 0) {
      if (callResumeGraceTimer) {
        clearTimeout(callResumeGraceTimer);
        callResumeGraceTimer = null;
      }
      const { owned } = await syncSpotifyPause(true, state.spotifyPauseDocuments, liveTabMap, audibleMusic);
      for (const id of Object.keys(owned)) nextStatus[String(id)] = "Paused for call";
      const musicIds = audibleMusic.filter(t => !isSpotifyPlayer(t)).map(t => t.id);
      if (musicIds.length > 0) {
        const results = await Promise.all(musicIds.map(id => executeTabAction(id, "pause")));
        const paused = musicIds.filter((id, i) => results[i]?.ok);
        for (const id of paused) nextStatus[String(id)] = "Paused for call";
        callPausedIds = Array.from(new Set([...callPausedIds, ...paused]));
        musicIds.forEach((id) => scheduleTabRefresh(id, 220));
      }
      await saveSessionState({ pausedByCallIds: callPausedIds, autoStatusByTab: nextStatus });
      // Don't layer ducking on top of a call pause
      if (duckedIds.length > 0) {
        await restoreAllDuckedTabs(200);
      }
      return;
    }

    // Call ended → smoothly resume music paused ONLY by the call (after grace delay)
    if (callPausedIds.length > 0 && audibleCalls.length === 0) {
      if (!callResumeGraceTimer) {
        callResumeGraceTimer = setTimeout(async () => {
          callResumeGraceTimer = null;
          const [curPrefs, curState, curTabs] = await Promise.all([
            getPrefs(),
            getSessionState(),
            chrome.tabs.query({}),
          ]);
          if (!curPrefs.callAutoPauseEnabled) {
            await saveSessionState({ pausedByCallIds: [] });
            return;
          }
          const stillInCall = curTabs.some(
            (t) => t.audible && !t.mutedInfo?.muted && isCallHost(t.url)
          );
          if (stillInCall) return;
          const liveSet = new Set(curTabs.filter((t) => !t.discarded).map((t) => t.id));
          const resumeIds = curState.pausedByCallIds.filter((id) => liveSet.has(id));
          const cleanedStatus = { ...(curState.autoStatusByTab || {}) };
          for (const id of curState.pausedByCallIds) {
            if (cleanedStatus[String(id)] === "Paused for call") delete cleanedStatus[String(id)];
          }
          await saveSessionState({ pausedByCallIds: [], autoStatusByTab: cleanedStatus });
          if (resumeIds.length > 0) {
            await Promise.allSettled(resumeIds.map((id) => executeTabAction(id, "play")));
            resumeIds.forEach((id) => scheduleTabRefresh(id, 240));
          }
        }, OMNI_RESTORE_GRACE_MS);
      }
    }

    // ── 2. Smooth Volume Ducking (+ Content-Aware & YouTube Ad Guard) ──────
    if (!prefs.duckingEnabled) {
      const { resumed } = await syncSpotifyPause(false, state.spotifyPauseDocuments, liveTabMap, audibleMusic);
      for (const id of resumed) delete nextStatus[String(id)];
      if (resumed.length > 0) await saveSessionState({ autoStatusByTab: nextStatus });
      if (duckedIds.length > 0) await restoreAllDuckedTabs(300);
      return;
    }

    const rawTriggers = audibleTabs.filter((t) => !isMusicUrl(t.url) && !isCallHost(t.url));
    const validTriggers = [];

    if (rawTriggers.length > 0) {
      const inspectedList = await Promise.allSettled(
        rawTriggers.map(async (t) => {
          const site = getSiteKind(t.url);
          if (site === "youtube" && prefs.adGuardEnabled) {
            chrome.scripting.executeScript({ target: { tabId: t.id }, func: watchPlayer }).catch(() => {});
          }
          if (site === "youtube" || state.cache[String(t.id)] == null) {
            return { tab: t, item: await inspectTab(t) };
          }
          return { tab: t, item: state.cache[String(t.id)] };
        })
      );

      for (const r of inspectedList) {
        if (r.status !== "fulfilled") continue;
        const { tab, item } = r.value;
        // YouTube Ad Guard: never duck music for a YouTube ad
        if (prefs.adGuardEnabled && item && item.site === "youtube" && item.isAd) {
          continue;
        }
        validTriggers.push({ tab, item });
      }
    }

    let shortsPlaying = validTriggers.some(({ tab }) => isYouTubeShortsUrl(tab.url));
    if (!shortsPlaying && Object.keys(state.spotifyPauseDocuments).length > 0) {
      const silentActiveShort = tabs.find(
        (t) => t.active && !t.mutedInfo?.muted && !t.discarded && isYouTubeShortsUrl(t.url)
      );
      if (silentActiveShort) {
        const info = await inspectTab(silentActiveShort);
        if (info?.isPlaying && !(prefs.adGuardEnabled && info.isAd)) {
          shortsPlaying = true;
        }
      }
    }
    const { owned: ownedSpotify, resumed: resumedSpotify } = await syncSpotifyPause(
      shortsPlaying,
      state.spotifyPauseDocuments,
      liveTabMap,
      audibleMusic
    );
    if (shortsPlaying) {
      for (const id of Object.keys(ownedSpotify)) nextStatus[String(id)] = "Paused for Shorts";
    }
    for (const id of resumedSpotify) {
      if (String(nextStatus[String(id)] || "").startsWith("Paused")) delete nextStatus[String(id)];
    }
    const duckTargets = audibleMusic.filter(t => !shortsPlaying || !isSpotifyPlayer(t) || !ownedSpotify[t.id]);
    if (validTriggers.length > 0 && duckTargets.length > 0) {
      // Cancel pending fade-up restore so rapid Shorts swiping never pumps volume
      if (restoreGraceTimer) {
        clearTimeout(restoreGraceTimer);
        restoreGraceTimer = null;
      }

      const targetLevel = prefs.duckLevel || Math.min(
        ...validTriggers.map(({ tab, item }) => getDuckTargetForTrigger(tab, item))
      );

      const duckResults = await Promise.allSettled(
        duckTargets.map((t) => executeTabVolume(t.id, "duck", targetLevel, OMNI_DUCK_DOWN_MS))
      );
      const nextDucked = new Set(duckedIds);
      duckResults.forEach((res, idx) => {
        if (res.status === "fulfilled" && res.value && res.value.ok && !res.value.skipped) {
          const id = duckTargets[idx].id;
          nextDucked.add(id);
          nextStatus[String(id)] = `Ducked ${Math.round(targetLevel * 100)}%`;
        }
      });
      await saveSessionState({ duckedTabIds: Array.from(nextDucked), autoStatusByTab: nextStatus });
      return;
    }

    if (JSON.stringify(nextStatus) !== JSON.stringify(state.autoStatusByTab)) {
      await saveSessionState({ autoStatusByTab: nextStatus });
    }

    // No active valid trigger → fade music back up after 1.5s anti-pumping grace delay
    if (duckedIds.length > 0 && validTriggers.length === 0) {
      if (graceExpired) {
        await restoreAllDuckedTabs();
      } else if (!restoreGraceTimer) {
        restoreGraceTimer = setTimeout(() => {
          restoreGraceTimer = null;
          evaluateAudioAutomation(true);
        }, OMNI_RESTORE_GRACE_MS);
      }
    }
  } finally {
    autoEvalRunning = false;
    if (autoEvalPending) {
      autoEvalPending = false;
      scheduleAudioAutomation(120);
    }
  }
}

async function buildContextMenus() {
  if (!chrome.contextMenus) return;
  const prefs = await getPrefs();
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "toggle-ducking",
      title: "Smooth Volume Ducking",
      type: "checkbox",
      checked: Boolean(prefs.duckingEnabled),
      contexts: ["action"],
    });
    chrome.contextMenus.create({ id: "level", title: "Duck level", contexts: ["action"] });
    for (const [level, title] of [[0, "Adaptive"], [30, "Subtle (30%)"], [18, "Balanced (18%)"], [8, "Deep (8%)"]]) {
      chrome.contextMenus.create({
        id: "level-" + level, parentId: "level", title, type: "radio",
        checked: prefs.duckLevel === level / 100, contexts: ["action"],
      });
    }
    chrome.contextMenus.create({
      id: "toggle-call-pause",
      title: "Call Auto-Pause (Meet / Zoom / Teams)",
      type: "checkbox",
      checked: Boolean(prefs.callAutoPauseEnabled),
      contexts: ["action"],
    });
    chrome.contextMenus.create({
      id: "toggle-ad-guard",
      title: "YouTube Ad Guard",
      type: "checkbox",
      checked: Boolean(prefs.adGuardEnabled),
      contexts: ["action"],
    });
    chrome.contextMenus.create({
      id: "toggle-autoplay-shield",
      title: "Background Autoplay Shield",
      type: "checkbox",
      checked: Boolean(prefs.autoplayShieldEnabled),
      contexts: ["action"],
    });
    chrome.contextMenus.create({
      id: "sep-actions",
      type: "separator",
      contexts: ["action"],
    });
    chrome.contextMenus.create({
      id: "action-restore-volumes",
      title: "Restore All Volumes",
      contexts: ["action"],
    });
    chrome.contextMenus.create({
      id: "action-pause-resume-all",
      title: "Pause / Resume All",
      contexts: ["action"],
    });
  });
}

if (chrome.contextMenus) {
  chrome.contextMenus.onClicked.addListener(async (info) => {
    if (String(info.menuItemId).startsWith("level-")) {
      await savePrefs({ duckLevel: Number(info.menuItemId.slice(6)) / 100 });
      scheduleAudioAutomation(30);
    } else if (info.menuItemId === "toggle-ducking") {
      const next = await savePrefs({ duckingEnabled: Boolean(info.checked) });
      if (!next.duckingEnabled) await restoreAllDuckedTabs(300);
      scheduleAudioAutomation(80);
    } else if (info.menuItemId === "toggle-call-pause") {
      await savePrefs({ callAutoPauseEnabled: Boolean(info.checked) });
      scheduleAudioAutomation(80);
    } else if (info.menuItemId === "toggle-ad-guard") {
      await savePrefs({ adGuardEnabled: Boolean(info.checked) });
      scheduleAudioAutomation(80);
    } else if (info.menuItemId === "toggle-autoplay-shield") {
      await savePrefs({ autoplayShieldEnabled: Boolean(info.checked) });
    } else if (info.menuItemId === "action-restore-volumes") {
      await restoreAllDuckedTabs(300);
    } else if (info.menuItemId === "action-pause-resume-all") {
      await handlePauseResumeAll();
    }
  });
}

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[OMNI_PREFS_KEY]) return;
    const next = { ...OMNI_DEFAULT_PREFS, ...(changes[OMNI_PREFS_KEY].newValue || {}) };
    buildContextMenus();
    if (!next.duckingEnabled) restoreAllDuckedTabs(300);
    scheduleAudioAutomation(80);
  });
}

async function applySiteVolumeMemory(tab) {
  if (!tab || tab.discarded || isRestrictedUrl(tab.url)) return;
  const host = getHostname(tab.url);
  if (!host) return;
  const [{ dashboard, [OMNI_SITE_VOLUMES_KEY]: siteVolumes }, state] = await Promise.all([
    chrome.storage.local.get(["dashboard", OMNI_SITE_VOLUMES_KEY]),
    getSessionState(),
  ]);
  if (!dashboard?.mixer || !siteVolumes || typeof siteVolumes[host] !== "number") return;
  if (state.duckedTabIds.includes(tab.id)) return;
  await executeTabVolume(tab.id, "applySaved", siteVolumes[host], 0);
}

// ── Event Listeners ─────────────────────────────────────────────────────────

chrome.tabs.onActivated.addListener(({ tabId }) => {
  tabLastActivatedAt.set(tabId, Date.now());
});

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.session.remove("mediaStateCache").catch(() => {});
  await buildContextMenus();
  await refreshAllCandidateTabs();
  scheduleAudioAutomation(300);
});

chrome.runtime.onStartup.addListener(async () => {
  await buildContextMenus();
  await refreshAllCandidateTabs();
  await recoverVolumes();
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const interesting =
    "audible" in changeInfo ||
    "mutedInfo" in changeInfo ||
    "title" in changeInfo ||
    "url" in changeInfo ||
    changeInfo.status === "complete";
  if (!interesting) return;

  if ("audible" in changeInfo && changeInfo.audible) {
    // Optional Background Autoplay Shield (OFF by default — opt-in via right-click menu)
    const prefs = await getPrefs();
    if (
      prefs.autoplayShieldEnabled &&
      !tab.active &&
      !isMusicUrl(tab.url) &&
      !isCallHost(tab.url) &&
      !isKnownMediaHost(tab.url)
    ) {
      const lastSeen = tabLastActivatedAt.get(tabId) || tab.lastAccessed || 0;
      if (Date.now() - lastSeen > 20_000) {
        chrome.tabs.update(tabId, { muted: true }).catch(() => {});
        return;
      }
    }
  }

  if ("audible" in changeInfo || "mutedInfo" in changeInfo) {
    updateBadgeFromTabs();
  }
  if ("audible" in changeInfo || "mutedInfo" in changeInfo || "url" in changeInfo) {
    scheduleAudioAutomation(220);
  }
  if (changeInfo.audible || changeInfo.status === "complete") {
    applySiteVolumeMemory(tab).catch(() => {});
  }

  const state = await getSessionState();
  const now = Date.now();
  const activeSet = new Set(state.activeIds);
  const pausedSet = new Set(state.pausedByBatch);
  const dismissedSet = new Set(state.dismissedIds);
  const lastActiveAt = { ...state.lastActiveAt };
  const trackedIds = new Set([...activeSet, ...pausedSet]);
  let nextLastId = state.lastPlayedTabId;

  // Immediately track/patch tabs that start or stop playing audio
  const key = String(tabId);
  let stateChanged = false;
  if ("audible" in changeInfo && changeInfo.audible) {
    activeSet.delete(tabId);
    activeSet.add(tabId); // move to most-recent end
    dismissedSet.delete(tabId);
    lastActiveAt[key] = now;
    nextLastId = tabId;
    stateChanged = true;
  } else if ("audible" in changeInfo && !changeInfo.audible && activeSet.has(tabId)) {
    // Playback paused/stopped → start the smart TTL countdown from now
    lastActiveAt[key] = now;
    stateChanged = true;
  }
  if (state.cache[key]) {
    if ("mutedInfo" in changeInfo) {
      state.cache[key].muted = Boolean(changeInfo.mutedInfo?.muted);
      stateChanged = true;
    }
    if ("audible" in changeInfo) {
      state.cache[key].isPlaying = Boolean(changeInfo.audible);
      state.cache[key].fetchedAt = now;
      stateChanged = true;
    }
    if (changeInfo.url) {
      if (state.cache[key].site === "spotify" && !isSpotifyPlayer(tab)) {
        delete state.cache[key];
        pausedSet.delete(tabId);
        if (!tab.audible) {
          activeSet.delete(tabId);
          delete lastActiveAt[key];
          if (nextLastId === tabId) nextLastId = null;
        }
      } else {
        state.cache[key].url = changeInfo.url;
      }
      stateChanged = true;
    }
  }
  if (stateChanged) {
    if (isSpotifyPlayer(tab) && activeSet.has(tabId) && !tab.audible && !state.cache[key]) {
      state.cache[key] = withSpotifySnapshot(tab, null, null, true);
    }
    await saveSessionState({
      cache: state.cache,
      ...(pausedSet.size !== state.pausedByBatch.length ? { pausedByBatch: [...pausedSet] } : {}),
      activeIds: Array.from(activeSet),
      dismissedIds: Array.from(dismissedSet),
      lastActiveAt,
      lastPlayedTabId: nextLastId,
    });
  }

  // Only refresh audible tabs or tabs already tracked in this session
  if (isCandidateMediaTab(tab, new Set([...trackedIds, ...activeSet]))) {
    scheduleTabRefresh(tabId, changeInfo.status === "complete" ? 250 : 120);
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const existing = pendingRefreshTimers.get(tabId);
  if (existing) {
    clearTimeout(existing);
    pendingRefreshTimers.delete(tabId);
  }
  tabLastActivatedAt.delete(tabId);

  const {
    cache,
    activeIds,
    pausedByBatch,
    dismissedIds,
    lastPlayedTabId,
    lastActiveAt,
    duckedTabIds,
    pausedByCallIds,
    autoStatusByTab,
  } = await getSessionState();
  const key = String(tabId);
  const hadCache = Boolean(cache[key]);
  if (hadCache) delete cache[key];
  delete lastActiveAt[key];
  delete autoStatusByTab[key];
  const nextActive = activeIds.filter((id) => id !== tabId);
  const nextLastId =
    lastPlayedTabId === tabId
      ? nextActive.length > 0
        ? nextActive[nextActive.length - 1]
        : null
      : lastPlayedTabId;

  await saveSessionState({
    cache,
    activeIds: nextActive,
    pausedByBatch: pausedByBatch.filter((id) => id !== tabId),
    dismissedIds: dismissedIds.filter((id) => id !== tabId),
    lastActiveAt,
    lastPlayedTabId: nextLastId,
    duckedTabIds: duckedTabIds.filter((id) => id !== tabId),
    pausedByCallIds: pausedByCallIds.filter((id) => id !== tabId),
    autoStatusByTab,
  });
  if (hadCache) updateBadgeFromTabs();
  // Trigger restore/resume immediately if a trigger/call tab was closed with Cmd+W
  scheduleAudioAutomation(120);
});

chrome.tabs.onReplaced.addListener(async (addedTabId, removedTabId) => {
  const {
    cache,
    activeIds,
    pausedByBatch,
    dismissedIds,
    lastPlayedTabId,
    lastActiveAt,
    duckedTabIds,
    pausedByCallIds,
  } = await getSessionState();
  if (cache[String(removedTabId)]) {
    cache[String(addedTabId)] = { ...cache[String(removedTabId)], tabId: addedTabId };
    delete cache[String(removedTabId)];
  }
  if (lastActiveAt[String(removedTabId)] !== undefined) {
    lastActiveAt[String(addedTabId)] = lastActiveAt[String(removedTabId)];
    delete lastActiveAt[String(removedTabId)];
  }
  const swap = (arr) => arr.map((id) => (id === removedTabId ? addedTabId : id));
  await saveSessionState({
    cache,
    activeIds: swap(activeIds),
    pausedByBatch: swap(pausedByBatch),
    dismissedIds: swap(dismissedIds),
    lastActiveAt,
    lastPlayedTabId: lastPlayedTabId === removedTabId ? addedTabId : lastPlayedTabId,
    duckedTabIds: swap(duckedTabIds),
    pausedByCallIds: swap(pausedByCallIds),
  });
  scheduleTabRefresh(addedTabId, 150);
  scheduleAudioAutomation(250);
});

chrome.commands.onCommand.addListener((command) => {
  if (command === "toggle-last-played") {
    handleLastPlayedToggle();
  } else if (command === "toggle-pause-all") {
    handlePauseResumeAll();
  } else if (command === "toggle-spotify") {
    handleSiteToggle("spotify");
  } else if (command === "toggle-youtube") {
    handleSiteToggle("youtube");
  }
});

// A worker can wake independently of browser startup.
recoverVolumes().catch(() => {});

// Optional audio tools use one user-selected tab, never a background scan.
const audioPage = chrome.runtime.getURL("audio.html");
async function hasAudioPage() {
  if (!chrome.runtime.getContexts) return false;
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [audioPage],
  });
  return contexts.length > 0;
}

// After a worker restart, check once for a surviving offscreen session.
let audioTab;
let openingAudio = false;
async function startAudio({ tabId, origin, meter, voice, bass, mono, volume = 100 }) {
  if (openingAudio || (!meter && !voice && !bass && !mono && volume === 100))
    return { error: "An audio request is already in progress." };
  openingAudio = true;
  try {
    const tab = await chrome.tabs.get(tabId);
    if (!tab.active || !/^https?:/.test(tab.url) || new URL(tab.url).origin !== origin)
      return { error: "Open Bawandar on the tab playing audio." };
    if (!chrome.tabCapture?.getMediaStreamId)
      return { error: "Tab audio permission missing. Reload or re-enable Bawandar in Extensions." };
    if (!chrome.offscreen?.createDocument || !chrome.runtime.getContexts)
      return { error: "This browser lacks background audio support. Try Chrome 116 or newer." };
    const host = new URL(tab.url).hostname;
    if (!(await hasAudioPage())) {
      await chrome.offscreen.createDocument({
        url: "audio.html",
        reasons: ["USER_MEDIA"],
        justification: "Process a selected tab locally for volume, bass, speech EQ and a live meter.",
      });
    } else {
      await chrome.runtime.sendMessage({ target: "audio", action: "stop" }).catch(() => null);
      audioTab = null;
    }
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    const result = await chrome.runtime.sendMessage({
      target: "audio",
      action: "start",
      tabId,
      host,
      streamId,
      bass,
      volume,
      meter,
      voice,
      mono: !!mono,
    });
    audioTab = result?.tabId ?? null;
    const current = await chrome.tabs.get(tabId).catch(() => null);
    if (current?.url !== tab.url) {
      await stopAudioTab(tabId);
      return { error: "The tab changed. Reopen Bawandar on your media tab." };
    }
    return result;
  } finally {
    openingAudio = false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.url === audioPage && msg?.type === "audioIdle" && !openingAudio) {
    audioTab = null;
    chrome.offscreen.closeDocument().catch(() => {});
    return;
  }
  if (sender.url !== chrome.runtime.getURL("popup.html") || msg?.type !== "startAudio") return;
  startAudio(msg).then(reply, (error) => reply({ error: error.message }));
  return true;
});
async function stopAudioTab(tabId) {
  if (audioTab !== undefined && audioTab !== tabId) return;
  if (await hasAudioPage()) {
    const result = await chrome.runtime
      .sendMessage({ target: "audio", action: "stop", tabId })
      .catch(() => null);
    if (!openingAudio) audioTab = result?.tabId ?? null;
  } else if (!openingAudio) audioTab = null;
}
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status === "loading") stopAudioTab(id);
});
chrome.tabs.onRemoved.addListener((id) => stopAudioTab(id));
