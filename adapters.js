// Bawandar — shared helpers & MAIN-world media adapters.
// Loaded via importScripts() in background.js and <script> in popup.html.

const OMNI_CACHE_KEY = "mediaStateCacheV2";
const OMNI_ACTIVE_KEY = "activeMediaIds";
const OMNI_PAUSED_KEY = "pausedByBatch";
const OMNI_DISMISSED_KEY = "dismissedMediaIds";
const OMNI_LAST_KEY = "lastPlayedTabId";
const OMNI_ACTIVITY_KEY = "mediaLastActiveAt";
const OMNI_DUCKED_KEY = "duckedTabIds";
const OMNI_CALL_PAUSED_KEY = "pausedByCallIds";
const OMNI_AUTO_STATUS_KEY = "autoStatusByTab";
const OMNI_SITE_VOLUMES_KEY = "omniSiteVolumes";
const OMNI_PREFS_KEY = "omniPrefs";
const OMNI_MAX_PAUSED_CARDS = 4;
const OMNI_TTL_MUSIC_MS = 3 * 60 * 60 * 1000; // 3 hours (Spotify / YouTube Music)
const OMNI_TTL_VIDEO_MS = 45 * 60 * 1000;     // 45 minutes (YouTube / HTML5)
const OMNI_TTL_SHORTS_MS = 10 * 60 * 1000;    // 10 minutes (YouTube Shorts)
const OMNI_SCAN_TIMEOUT_MS = 280;

const OMNI_DEFAULT_PREFS = {
  duckingEnabled: true,
  duckLevel: 0, // Adaptive
  callAutoPauseEnabled: true,
  adGuardEnabled: true,
  autoplayShieldEnabled: false,
};

const OMNI_CALL_HOSTS = [
  "meet.google.com",
  "zoom.us",
  "app.zoom.us",
  "teams.microsoft.com",
  "teams.live.com",
  "whereby.com",
  "discord.com",
];

const OMNI_SHORT_CLIP_HOSTS = [
  "instagram.com",
  "x.com",
  "twitter.com",
  "tiktok.com",
  "reddit.com",
];

function isCallHost(url) {
  const host = getHostname(url);
  if (!host) return false;
  return OMNI_CALL_HOSTS.some((p) => host === p || host.endsWith("." + p));
}

function isMusicUrl(url) {
  const site = getSiteKind(url);
  return site === "spotify" || site === "ytmusic" || /(^|\.)soundcloud\.com$|^music\.apple\.com$/.test(getHostname(url));
}

function getDuckTargetForTrigger(tab, item) {
  const url = (tab && tab.url) || (item && item.url) || "";
  const host = getHostname(url);
  if (OMNI_SHORT_CLIP_HOSTS.some((p) => host === p || host.endsWith("." + p))) {
    return 0.18;
  }
  try {
    if (getSiteKind(url) === "youtube" && new URL(url).pathname.startsWith("/shorts/")) {
      return 0.18;
    }
  } catch {}
  if (item && Number.isFinite(item.duration) && item.duration > 0 && item.duration <= 180) {
    return 0.18;
  }
  return 0.1;
}

function getIdleTtlMs(itemOrTab) {
  const url = itemOrTab && itemOrTab.url ? String(itemOrTab.url) : "";
  const site = (itemOrTab && itemOrTab.site) || getSiteKind(url);
  if (site === "spotify" || site === "ytmusic") return OMNI_TTL_MUSIC_MS;
  if (site === "youtube") {
    try {
      if (new URL(url).pathname.startsWith("/shorts/")) return OMNI_TTL_SHORTS_MS;
    } catch {}
    return OMNI_TTL_VIDEO_MS;
  }
  return OMNI_TTL_VIDEO_MS;
}

function isTabIdleExpired(tabId, lastActiveMap, isPlayingNow, now = Date.now(), itemOrTab = null) {
  if (isPlayingNow) return false;
  const ts = lastActiveMap ? Number(lastActiveMap[String(tabId)]) : NaN;
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return now - ts > getIdleTtlMs(itemOrTab);
}

function isSpotifyPlayer(tab) {
  return tab?.url?.startsWith("https://open.spotify.com/");
}

// Keep a previously played Spotify tab controllable while its player is asleep,
// loading or temporarily missing metadata. Never discover a song from a URL alone.
function withSpotifySnapshot(tab, fresh, cached, tracked) {
  if (!tracked || !isSpotifyPlayer(tab) || tab.audible || fresh?.isPlaying || fresh?.hasMedia) {
    return fresh;
  }
  const previous = cached?.site === "spotify" ? cached : fallbackItemFromTab(tab);
  return {
    ...previous,
    url: tab.url,
    windowId: tab.windowId,
    muted: Boolean(tab.mutedInfo?.muted),
    hasMedia: true,
    isPlaying: false,
    isFallback: false,
    canSeek: Boolean(previous.canSeek && !tab.discarded && !tab.frozen),
    needsWake: Boolean(tab.discarded || tab.frozen),
  };
}

// Reserve one of the four paused slots for the most recent Spotify playlist.
// All other cards, including additional Spotify tabs, compete by recency.
function pausedEvictions(ids, activity, getItem) {
  if (ids.length <= OMNI_MAX_PAUSED_CARDS) return [];
  ids.sort((a, b) => (Number(activity[b]) || 0) - (Number(activity[a]) || 0));
  const index = ids.findIndex(id => isSpotifyPlayer(getItem(id)));
  if (index >= OMNI_MAX_PAUSED_CARDS) ids.unshift(...ids.splice(index, 1));
  return ids.slice(OMNI_MAX_PAUSED_CARDS);
}

function pruneExpiredFromMaps({
  cache = {},
  activeIds = [],
  pausedByBatch = [],
  dismissedIds = [],
  lastActiveAt = {},
  lastPlayedTabId = null,
  liveTabMap = null,
  now = Date.now(),
}) {
  const nextCache = { ...cache };
  const nextLastActive = { ...lastActiveAt };
  const nextActive = [];
  const nextPaused = [];
  const nextDismissed = [];
  const expiredIds = new Set();
  const survivingPaused = [];

  const trackedIds = new Set([...activeIds, ...pausedByBatch]);
  const allTracked = new Set([...trackedIds, ...Object.keys(nextCache).map(Number)]);

  for (const id of allTracked) {
    if (!Number.isFinite(id)) continue;
    const key = String(id);
    const liveTab = liveTabMap ? liveTabMap.get(id) : null;
    const tracked = trackedIds.has(id) && !dismissedIds.includes(id);
    const keepSpotify = tracked && isSpotifyPlayer(liveTab);
    const leftSpotify = liveTab && nextCache[key]?.site === "spotify" && !isSpotifyPlayer(liveTab);
    if (liveTabMap && (!liveTab || (liveTab.discarded && !keepSpotify) ||
        isRestrictedUrl(liveTab.url) || (leftSpotify && !liveTab.audible))) {
      delete nextCache[key];
      delete nextLastActive[key];
      expiredIds.add(id);
      continue;
    }

    if (keepSpotify && !liveTab.audible &&
        (!nextCache[key] || liveTab.discarded || liveTab.frozen || nextCache[key].needsWake)) {
      nextCache[key] = withSpotifySnapshot(liveTab, null, nextCache[key], true);
    }
    const cachedItem = nextCache[key];
    // A missing cache entry tells us nothing about the site's timeout. Wait
    // for the live tab lookup instead of applying the 45-minute video default.
    if (!cachedItem && !liveTab) continue;
    const isPlayingNow = Boolean((liveTab && liveTab.audible) || (cachedItem && cachedItem.isPlaying));
    if (isPlayingNow) {
      nextLastActive[key] = now;
      continue;
    }

    // Backfill missing timestamp once so tabs tracked before TTL shipped don't vanish immediately
    if (!Number.isFinite(Number(nextLastActive[key])) || Number(nextLastActive[key]) <= 0) {
      nextLastActive[key] =
        cachedItem && Number.isFinite(cachedItem.fetchedAt) ? cachedItem.fetchedAt : now;
    }

    const meta = cachedItem || liveTab || null;
    if (isTabIdleExpired(id, nextLastActive, false, now, meta)) {
      delete nextCache[key];
      delete nextLastActive[key];
      expiredIds.add(id);
    } else if (!dismissedIds.includes(id)) {
      survivingPaused.push(id);
    }
  }

  for (const id of pausedEvictions(survivingPaused, nextLastActive, id => nextCache[id] || liveTabMap?.get(id))) {
    delete nextCache[id];
    delete nextLastActive[id];
    expiredIds.add(id);
  }

  for (const id of activeIds) {
    if (!expiredIds.has(id) && !nextActive.includes(id)) nextActive.push(id);
  }
  for (const id of pausedByBatch) {
    if (!expiredIds.has(id) && !nextPaused.includes(id)) nextPaused.push(id);
  }
  for (const id of dismissedIds) {
    if (liveTabMap && !liveTabMap.has(id)) {
      delete nextLastActive[String(id)];
      continue;
    }
    if (!nextDismissed.includes(id)) nextDismissed.push(id);
  }

  let nextLastPlayed = lastPlayedTabId;
  if (nextLastPlayed !== null && expiredIds.has(nextLastPlayed)) {
    nextLastPlayed = nextActive.length > 0 ? nextActive[nextActive.length - 1] : null;
  }

  return {
    cache: nextCache,
    activeIds: nextActive,
    pausedByBatch: nextPaused,
    dismissedIds: nextDismissed,
    lastActiveAt: nextLastActive,
    lastPlayedTabId: nextLastPlayed,
    expiredIds,
  };
}

const OMNI_KNOWN_HOST_PATTERNS = [
  "open.spotify.com",
  "music.youtube.com",
  "youtube.com",
  "soundcloud.com",
  "instagram.com", "x.com", "twitter.com",
  "twitch.tv",
  "open.tidal.com",
  "music.apple.com",
  "netflix.com",
  "primevideo.com",
];

function isRestrictedUrl(url) {
  if (!url) return true;
  return (
    url.startsWith("chrome://") ||
    url.startsWith("dia://") ||
    url.startsWith("edge://") ||
    url.startsWith("brave://") ||
    url.startsWith("arc://") ||
    url.startsWith("chrome-extension://") ||
    url.startsWith("about:") ||
    url.startsWith("view-source:") ||
    url.startsWith("https://chromewebstore.google.com") ||
    url.startsWith("https://chrome.google.com/webstore")
  );
}

function getHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function getSiteKind(url) {
  const host = getHostname(url);
  if (host === "open.spotify.com" || host.endsWith(".spotify.com")) return "spotify";
  if (host === "music.youtube.com") return "ytmusic";
  if (host === "youtube.com" || host.endsWith(".youtube.com")) return "youtube";
  return "html5";
}

function isKnownMediaHost(url) {
  const host = getHostname(url);
  if (!host) return false;
  return OMNI_KNOWN_HOST_PATTERNS.some((p) => host === p || host.endsWith("." + p));
}

function isCandidateMediaTab(tab, trackedTabIds) {
  if (!tab || typeof tab.id !== "number" || tab.discarded) return false;
  if (isRestrictedUrl(tab.url)) return false;
  // Always inspect audible tabs (actually playing audio right now)
  if (tab.audible) return true;
  // Inspect tabs already active in this media session (e.g. paused after playing)
  if (trackedTabIds && trackedTabIds.has(tab.id)) return true;
  // Also check only the currently focused tab on known media sites so pressing
  // Play is caught instantly even before Chrome flips tab.audible.
  if (tab.active && isKnownMediaHost(tab.url)) return true;
  return false;
}

function cleanPageTitle(title, site) {
  if (!title) return "";
  let t = title.trim();
  if (site === "youtube" || site === "ytmusic") {
    t = t.replace(/^\(\d+\)\s*/, "").replace(/\s*[-–|]\s*YouTube(\s+Music)?$/i, "");
  } else if (site === "spotify") {
    t = t.replace(/\s*[•|–-]\s*Spotify$/i, "").replace(/^Spotify\s*[–-]\s*/i, "");
  }
  return t.trim();
}

function fallbackItemFromTab(tab) {
  const site = getSiteKind(tab.url);
  const host = getHostname(tab.url);
  const siteLabel =
    site === "spotify"
      ? "Spotify"
      : site === "ytmusic"
      ? "YouTube Music"
      : site === "youtube"
      ? "YouTube"
      : host || "Web Media";
  let artwork = "";
  if (site === "youtube" && tab.url) {
    try {
      const u = new URL(tab.url);
      let vid = u.searchParams.get("v");
      if (!vid) {
        const m = u.pathname.match(/\/(?:shorts|live|embed)\/([^/?#]+)/);
        if (m) vid = m[1];
      }
      if (vid) artwork = `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;
    } catch {}
  }
  return {
    tabId: tab.id,
    windowId: tab.windowId,
    url: tab.url || "",
    favIconUrl: tab.favIconUrl || "",
    site,
    siteLabel,
    title: cleanPageTitle(tab.title, site) || siteLabel,
    subtitle: siteLabel,
    artwork,
    isPlaying: Boolean(tab.audible),
    isLive: false,
    muted: Boolean(tab.mutedInfo && tab.mutedInfo.muted),
    currentTime: 0,
    duration: 0,
    canPrev: site === "spotify" || site === "ytmusic",
    canNext: site === "spotify" || site === "ytmusic" || site === "youtube",
    canSeek: false,
    hasMedia: Boolean(tab.audible || isKnownMediaHost(tab.url)),
    fetchedAt: Date.now(),
    isFallback: true,
  };
}

function withTimeout(promise, ms, fallback) {
  let timer;
  const timeoutPromise = new Promise((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    timeoutPromise,
  ]);
}

// ---------------------------------------------------------------------------
// Self-contained function executed in target tab's MAIN world.
// IMPORTANT: Must NOT reference any outer variables.
// ---------------------------------------------------------------------------
function omniMedia(action, value) {
  const host = location.hostname.replace(/^www\./, "").toLowerCase();
  const isSpotify = host === "open.spotify.com" || host.endsWith(".spotify.com");
  const isYTMusic = host === "music.youtube.com";
  const isYouTube = !isYTMusic && (host === "youtube.com" || host.endsWith(".youtube.com"));


  const matches = domain => host === domain || host.endsWith("." + domain);
  const social = matches("instagram.com") || matches("x.com") || matches("twitter.com");

  function siteControls(el) {
    const result = { label: host || "Web Media" };
    const text = selector => document.querySelector(selector)?.textContent?.trim();
    const button = selector => Array.from(document.querySelectorAll(selector))
      .find(b => !b.disabled && b.getAttribute("aria-disabled") !== "true" && b.getClientRects().length);
    if (social) {
      const instagram = matches("instagram.com");
      const post = el?.closest("article");
      result.label = instagram ? "Instagram Reels" : "X";
      result.title = post?.querySelector(instagram ? "h1, [dir=auto] > span" : '[data-testid="tweetText"]')?.textContent?.trim();
      result.artist = post?.querySelector(instagram ? "header a" : '[data-testid="User-Name"]')?.textContent?.trim();
    } else if (matches("soundcloud.com")) {
      result.label = "SoundCloud";
      result.title = text(".playbackSoundBadge__titleLink");
      result.artist = text(".playbackSoundBadge__lightLink");
      result.next = button(".skipControl__next");
      result.prev = button(".skipControl__previous");
    } else if (host === "music.apple.com") {
      result.label = "Apple Music";
      result.title = text(".web-chrome-playback-lcd__song-name");
      result.artist = text(".web-chrome-playback-lcd__sub-copy");
      result.next = button('button[data-testid="next-button"], button[aria-label="Next"]');
      result.prev = button('button[data-testid="previous-button"], button[aria-label="Previous"]');
    } else if (matches("netflix.com")) {
      result.label = "Netflix";
      result.title = text('[data-uia="video-title"]');
      result.next = button('[data-uia="control-next"], [data-uia="next-episode-seamless-button"]');
    } else if (matches("primevideo.com")) {
      result.label = "Prime Video";
      result.title = text(".atvwebplayersdk-title-text");
      result.artist = text(".atvwebplayersdk-subtitle-text");
      result.next = button('.atvwebplayersdk-nextupcard-button, button[aria-label="Next episode" i]');
    }
    if (result.label !== host) result.artwork = document.querySelector('meta[property="og:image"]')?.content;
    return result;
  }

  function activeMedia() {
    const mediaEls = Array.from(document.querySelectorAll("video, audio")).filter((el) => {
      const dur = el.duration;
      if (!el.paused && !el.ended) return true;
      if (Number.isFinite(dur) && dur > 5 && el.currentTime > 0) return true;
      return false;
    });

    // Prioritize playing elements, then longest/largest
    mediaEls.sort((a, b) => {
      const aPlay = !a.paused && !a.ended ? 1 : 0;
      const bPlay = !b.paused && !b.ended ? 1 : 0;
      if (aPlay !== bPlay) return bPlay - aPlay;
      const aDur = Number.isFinite(a.duration) ? a.duration : 0;
      const bDur = Number.isFinite(b.duration) ? b.duration : 0;
      if (!social && Math.abs(bDur - aDur) > 5) return bDur - aDur;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const area = r => Math.max(0, Math.min(innerHeight, r.bottom) - Math.max(0, r.top)) * r.width;
      return area(rb) - area(ra);
    });

    return mediaEls[0] || document.querySelector("video, audio");
  }

  const isVisible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 10 && r.height > 10;
  };
  const hasRealMedia = (v) =>
    Boolean(
      v &&
        (v.currentSrc ||
          v.src ||
          v.readyState >= 1 ||
          (Number.isFinite(v.duration) && v.duration > 0))
    );

  function findYouTubeActiveVideo(isShorts) {
    const allVideos = Array.from(document.querySelectorAll("video"));

    // 1. Playing visible video wins (critical on Shorts where a hidden
    //    watch-player <video.html5-main-video> sits paused earlier in DOM).
    const playingVisible = allVideos.find(
      (v) => !v.paused && !v.ended && isVisible(v) && hasRealMedia(v)
    );
    if (playingVisible) return playingVisible;

    // 2. Any playing video with real media
    const playingAny = allVideos.find((v) => !v.paused && !v.ended && hasRealMedia(v));
    if (playingAny) return playingAny;

    // 3. Active Shorts reel video
    if (isShorts) {
      const activeReelVideo =
        document.querySelector("ytd-reel-video-renderer[is-active] video") ||
        document.querySelector("#shorts-player video.html5-main-video") ||
        document.querySelector("#shorts-player video");
      if (activeReelVideo && hasRealMedia(activeReelVideo)) return activeReelVideo;
    }

    // 4. Visible standard watch player video
    const watchVideo = document.querySelector("#movie_player video.html5-main-video");
    if (watchVideo && isVisible(watchVideo) && hasRealMedia(watchVideo)) return watchVideo;

    // 5. Largest visible video with real media
    const visibleCandidates = allVideos
      .filter((v) => isVisible(v) && hasRealMedia(v))
      .sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return rb.width * rb.height - ra.width * ra.height;
      });
    if (visibleCandidates[0]) return visibleCandidates[0];

    // 6. Any video with real media
    const withMedia = allVideos.find(hasRealMedia);
    if (withMedia) return withMedia;

    return document.querySelector("video.html5-main-video") || allVideos[0] || null;
  }

  if (!action) {
    function parseClock(raw) {
      if (!raw || typeof raw !== "string") return { sec: NaN, negative: false };
      const trimmed = raw.trim();
      const negative = trimmed.startsWith("-") || trimmed.startsWith("−");
      const cleaned = trimmed.replace(/^[-−]\s*/, "");
      const parts = cleaned.split(":").map((n) => Number(n));
      if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
        return { sec: NaN, negative };
      }
      let sec = 0;
      for (const p of parts) sec = sec * 60 + p;
      return { sec, negative };
    }

    function pickArtwork(meta) {
      if (!meta || !Array.isArray(meta.artwork) || meta.artwork.length === 0) return "";
      let best = "";
      let bestScore = -1;
      for (const item of meta.artwork) {
        if (!item || !item.src) continue;
        let score = 100;
        if (typeof item.sizes === "string") {
          const m = item.sizes.match(/(\d+)x(\d+)/i);
          if (m) score = Number(m[1]);
        }
        // Prefer reasonably crisp square/medium art (~240-640px) without huge downloads
        const adjusted = score >= 160 && score <= 640 ? 1000 + score : score;
        if (adjusted > bestScore) {
          bestScore = adjusted;
          best = item.src;
        }
      }
      return best;
    }

    function cleanTitle(t, site) {
      if (!t) return "";
      let s = String(t).trim();
      if (site === "youtube" || site === "ytmusic") {
        s = s.replace(/^\(\d+\)\s*/, "").replace(/\s*[-–|]\s*YouTube(\s+Music)?$/i, "");
      } else if (site === "spotify") {
        s = s.replace(/\s*[•|–-]\s*Spotify$/i, "").replace(/^Spotify\s*[–-]\s*/i, "");
      }
      return s.trim();
    }

    function isDisabled(btn) {
      if (!btn) return true;
      return Boolean(btn.disabled || btn.getAttribute("aria-disabled") === "true");
    }

    const ms = navigator.mediaSession || null;
    const meta = ms && ms.metadata ? ms.metadata : null;
    const msState = ms ? ms.playbackState : "none";

    // ── 1. SPOTIFY WEB PLAYER ADAPTER ─────────────────────────────────────────
    // Never read <video>/<audio> duration on Spotify (avoids 7s looping Canvas bug).
    if (isSpotify) {
      const playBtn = findSpotifyPlayButton();
      const nextBtn = document.querySelector('[data-testid="control-button-skip-forward"]');
      const prevBtn = document.querySelector('[data-testid="control-button-skip-back"]');

      const domTitle =
        document.querySelector('[data-testid="context-item-info-title"]')?.textContent?.trim() || "";
      const domArtists = Array.from(
        document.querySelectorAll(
          '[data-testid="context-item-info-subtitles"] a, [data-testid="context-item-info-artist"]'
        )
      )
        .map((el) => el.textContent?.trim())
        .filter(Boolean)
        .join(", ");
      const domCover = document.querySelector('[data-testid="cover-art-image"]')?.src || "";

      const title = (meta && meta.title) || domTitle || cleanTitle(document.title, "spotify");
      const artist = (meta && meta.artist) || domArtists || "";
      const album = (meta && meta.album) || "";
      const subtitle = artist
        ? album && album !== title && album !== artist
          ? `${artist} — ${album}`
          : `${artist} — Spotify`
        : "Spotify";
      const artwork = pickArtwork(meta) || domCover || "";

      // Reliable playing state: play/pause aria-label -> mediaSession.playbackState
      let isPlaying = false;
      const label = (playBtn?.getAttribute("aria-label") || "").toLowerCase();
      if (label.includes("pause")) {
        isPlaying = true;
      } else if (label.includes("play")) {
        isPlaying = false;
      } else if (msState === "playing") {
        isPlaying = true;
      }

      // Reliable real track position & duration (handles Spotify's "-1:49" remaining toggle!)
      const posRaw = document.querySelector('[data-testid="playback-position"]')?.textContent || "";
      const durRaw = document.querySelector('[data-testid="playback-duration"]')?.textContent || "";
      const posParsed = parseClock(posRaw);
      const durParsed = parseClock(durRaw);

      let currentTime = Number.isFinite(posParsed.sec) ? posParsed.sec : 0;
      let duration = 0;
      if (Number.isFinite(durParsed.sec)) {
        duration = durParsed.negative ? currentTime + durParsed.sec : durParsed.sec;
      }
      if (duration > 0 && currentTime > duration) currentTime = duration;

      const progressEl =
        document.querySelector('[data-testid="playback-progressbar"]') ||
        document.querySelector('[data-testid="progress-bar-background"]');

      return {
        site: "spotify",
        siteLabel: "Spotify",
        title: title || "Spotify",
        subtitle,
        artwork,
        isPlaying,
        isLive: false,
        currentTime,
        duration,
        canPrev: !isDisabled(prevBtn),
        canNext: !isDisabled(nextBtn),
        canSeek: Boolean(progressEl && duration > 0),
        hasMedia: Boolean(playBtn && (domTitle || (meta && meta.title) || duration > 0)),
        fetchedAt: Date.now(),
      };
    }

    // ── 2. YOUTUBE MUSIC ADAPTER ──────────────────────────────────────────────
    if (isYTMusic) {
      const playBtn = document.querySelector("#play-pause-button");
      const nextBtn = document.querySelector(".next-button");
      const prevBtn = document.querySelector(".previous-button");
      const video = document.querySelector("video.html5-main-video") || document.querySelector("video");

      const domTitle = document.querySelector("ytmusic-player-bar .title")?.textContent?.trim() || "";
      const domByline =
        document.querySelector("ytmusic-player-bar .byline")?.textContent?.trim() || "";
      const domCover = document.querySelector("ytmusic-player-bar img.image")?.src || "";

      const title = (meta && meta.title) || domTitle || cleanTitle(document.title, "ytmusic");
      const artist = (meta && meta.artist) || "";
      const subtitle = artist
        ? `${artist} — YouTube Music`
        : domByline
        ? domByline.replace(/\s+/g, " ")
        : "YouTube Music";
      const artwork = pickArtwork(meta) || domCover || "";

      let isPlaying = false;
      if (video) {
        isPlaying = !video.paused && !video.ended;
      } else if (msState === "playing") {
        isPlaying = true;
      }

      const currentTime = video && Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const duration = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

      return {
        site: "ytmusic",
        siteLabel: "YouTube Music",
        title: title || "YouTube Music",
        subtitle,
        artwork,
        isPlaying,
        isLive: false,
        currentTime,
        duration,
        canPrev: !isDisabled(prevBtn) || currentTime > 2,
        canNext: !isDisabled(nextBtn),
        canSeek: Boolean(video && duration > 0),
        hasMedia: Boolean(playBtn && (domTitle || (meta && meta.title) || (video && duration > 0))),
        fetchedAt: Date.now(),
      };
    }

    // ── 3. YOUTUBE ADAPTER ────────────────────────────────────────────────────
    if (isYouTube) {
      const isShorts = location.pathname.startsWith("/shorts/");
      const mainVideo = findYouTubeActiveVideo(isShorts);

      let videoId = "";
      try {
        const u = new URL(location.href);
        videoId = u.searchParams.get("v") || "";
        if (!videoId) {
          const m = u.pathname.match(/\/(?:shorts|live|embed)\/([^/?#]+)/);
          if (m) videoId = m[1];
        }
      } catch {}

      const domTitle = isShorts
        ? document.querySelector("ytd-reel-video-renderer[is-active] h2.title")?.textContent?.trim() ||
          document.querySelector("ytd-shorts-video-title-view-model h2")?.textContent?.trim() ||
          ""
        : document.querySelector("ytd-watch-metadata h1 yt-formatted-string")?.textContent?.trim() ||
          document.querySelector("h1.ytd-watch-metadata")?.textContent?.trim() ||
          document.querySelector("#info-contents h1")?.textContent?.trim() ||
          "";
      const domChannel = isShorts
        ? document.querySelector("ytd-reel-video-renderer[is-active] #channel-name a")?.textContent?.trim() ||
          document.querySelector("ytd-reel-video-renderer[is-active] .ytReelChannelBarViewModelChannelName")?.textContent?.trim() ||
          ""
        : document.querySelector("#owner #channel-name a")?.textContent?.trim() ||
          document.querySelector("ytd-video-owner-renderer #channel-name a")?.textContent?.trim() ||
          "";

      const title = (meta && meta.title) || domTitle || cleanTitle(document.title, "youtube");
      const channel = (meta && meta.artist) || domChannel || "";
      const subtitle = channel ? `${channel} — YouTube` : "YouTube";
      const artwork =
        pickArtwork(meta) || (videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : "");

      const isPlaying = Boolean(mainVideo && !mainVideo.paused && !mainVideo.ended);
      const rawDur = mainVideo ? mainVideo.duration : 0;
      const isAd = Boolean(
        document.querySelector(
          "#movie_player.ad-showing, #movie_player.ad-interrupting, .html5-video-player.ad-showing"
        )
      );
      const liveBadge = document.querySelector("#movie_player .ytp-live-badge[aria-disabled='true']");
      const isLive = Boolean(
        mainVideo && (rawDur === Infinity || Boolean(liveBadge && isVisible(liveBadge)))
      );
      const duration = !isLive && Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
      const currentTime =
        mainVideo && Number.isFinite(mainVideo.currentTime) ? mainVideo.currentTime : 0;

      const nextBtn = isShorts
        ? document.querySelector("#navigation-button-down button, ytd-reel-player-overlay-renderer button[aria-label*='Next' i]")
        : document.querySelector(".ytp-next-button");
      const prevBtn = isShorts
        ? document.querySelector("#navigation-button-up button, ytd-reel-player-overlay-renderer button[aria-label*='Previous' i]")
        : document.querySelector(".ytp-prev-button");
      const hasPrevBtn = Boolean(
        prevBtn && (isShorts || prevBtn.offsetParent !== null) && !isDisabled(prevBtn)
      );
      const hasNextBtn = Boolean(nextBtn && !isDisabled(nextBtn));

      const hasMedia = Boolean(
        mainVideo && (mainVideo.currentSrc || mainVideo.src || mainVideo.readyState >= 1 || videoId)
      );

      return {
        site: "youtube",
        siteLabel: "YouTube",
        title: title || "YouTube",
        subtitle,
        artwork,
        isPlaying,
        isLive,
        isAd,
        currentTime,
        duration,
        canPrev: hasPrevBtn || currentTime > 2,
        canNext: hasNextBtn,
        canSeek: Boolean(mainVideo && !isLive && duration > 0),
        hasMedia,
        fetchedAt: Date.now(),
      };
    }

    // ── 4. GENERIC HTML5 <video>/<audio> FALLBACK ─────────────────────────────
    const active = activeMedia();
    const details = siteControls(active);
    const hasRealMedia = Boolean((active && (!active.paused || active.currentTime > 0)) || (meta?.title && msState === "playing"));
    if (!hasRealMedia) {
      return {
        site: "html5",
        siteLabel: details.label,
        title: cleanTitle(document.title, "html5") || host || "Web Media",
        subtitle: host || "Web Media",
        artwork: pickArtwork(meta) || "",
        isPlaying: msState === "playing",
        isLive: false,
        currentTime: 0,
        duration: 0,
        canPrev: false,
        canNext: false,
        canSeek: false,
        hasMedia: false,
        fetchedAt: Date.now(),
      };
    }

    const isPlaying = active ? !active.paused && !active.ended : msState === "playing";
    const rawDur = active ? active.duration : 0;
    const isLive = Boolean(active && rawDur === Infinity && isPlaying);
    const duration = !isLive && Number.isFinite(rawDur) && rawDur > 0 ? rawDur : 0;
    const currentTime = active && Number.isFinite(active.currentTime) ? active.currentTime : 0;

    const title = details.title || (meta && meta.title) || cleanTitle(document.title, "html5") || host || "Web Media";
    const artist = details.artist || meta?.artist;
    const subtitle = artist ? `${artist} — ${details.label}` : details.label;
    const poster = active && active.tagName === "VIDEO" ? active.poster || "" : "";

    return {
      site: "html5",
      siteLabel: details.label,
      title,
      subtitle,
      artwork: poster || pickArtwork(meta) || details.artwork || "",
      isPlaying,
      isLive,
      currentTime,
      duration,
      canPrev: Boolean(details.prev || (active && currentTime > 2)),
      canNext: Boolean(details.next),
      canSeek: Boolean(active && !isLive && duration > 0),
      hasMedia: true,
      fetchedAt: Date.now(),
    };
  }

  function findSpotifyPlayButton() {
    const selectors = [
      '[data-testid="control-button-playpause"]',
      '[data-testid="player-controls"] button[aria-label*="Pause" i]',
      '[data-testid="player-controls"] button[aria-label*="Play" i]',
      'footer button[aria-label*="Pause" i]',
      'footer button[aria-label*="Play" i]',
      '[data-testid="now-playing-bar"] button[aria-label*="Pause" i]',
      '[data-testid="now-playing-bar"] button[aria-label*="Play" i]',
      'button[data-testid="play-button"][aria-label*="Pause" i]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function isSpotifyPlaying(btn) {
    const label = (btn?.getAttribute("aria-label") || "").toLowerCase();
    if (label.includes("pause")) return true;
    if (label.includes("play")) return false;
    return navigator.mediaSession?.playbackState === "playing";
  }

  function dispatchSpacebarToggle() {
    const active = document.activeElement;
    const isTyping =
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.isContentEditable);
    if (isTyping) return false;
    const opts = {
      key: " ",
      code: "Space",
      keyCode: 32,
      which: 32,
      bubbles: true,
      cancelable: true,
    };
    document.dispatchEvent(new KeyboardEvent("keydown", opts));
    document.dispatchEvent(new KeyboardEvent("keyup", opts));
    return true;
  }

  function clickRatioOnEl(el, ratio) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (!rect || rect.width <= 0) return false;
    const clamped = Math.max(0.001, Math.min(0.999, Number(ratio) || 0));
    const clientX = rect.left + rect.width * clamped;
    const clientY = rect.top + rect.height / 2;
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX,
      clientY,
      button: 0,
      buttons: 1,
    };
    try {
      el.dispatchEvent(new PointerEvent("pointerdown", { ...opts, pointerType: "mouse", isPrimary: true }));
    } catch {}
    el.dispatchEvent(new MouseEvent("mousedown", opts));
    try {
      el.dispatchEvent(new PointerEvent("pointerup", { ...opts, buttons: 0, pointerType: "mouse", isPrimary: true }));
    } catch {}
    el.dispatchEvent(new MouseEvent("mouseup", { ...opts, buttons: 0 }));
    el.dispatchEvent(new MouseEvent("click", { ...opts, buttons: 0 }));
    return true;
  }

  function parseClock(raw) {
    if (!raw || typeof raw !== "string") return { sec: NaN, negative: false };
    const trimmed = raw.trim();
    const negative = trimmed.startsWith("-") || trimmed.startsWith("−");
    const parts = trimmed
      .replace(/^[-−]\s*/, "")
      .split(":")
      .map((n) => Number(n));
    if (parts.length < 2 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
      return { sec: NaN, negative };
    }
    let sec = 0;
    for (const p of parts) sec = sec * 60 + p;
    return { sec, negative };
  }

  // ── 1. SPOTIFY ────────────────────────────────────────────────────────────
  if (isSpotify) {
    const playBtn = findSpotifyPlayButton();
    const nextBtn = document.querySelector('[data-testid="control-button-skip-forward"]');
    const prevBtn = document.querySelector('[data-testid="control-button-skip-back"]');

    if (action === "toggle") {
      if (playBtn) {
        const wasPlaying = isSpotifyPlaying(playBtn);
        playBtn.click();
        return { ok: true, isPlaying: !wasPlaying, via: "button" };
      }
      const ok = dispatchSpacebarToggle();
      const wasPlaying = navigator.mediaSession?.playbackState === "playing";
      return { ok, isPlaying: !wasPlaying, via: "space" };
    }
    if (action === "pauseSpotify") {
      // Chrome can still report audible after a manual pause. Only claim a real click.
      if (location.hostname !== "open.spotify.com" || !playBtn || playBtn.disabled ||
          playBtn.getAttribute("aria-disabled") === "true" || !isSpotifyPlaying(playBtn)) {
        return { ok: false };
      }
      playBtn.click();
      return { ok: true };
    }
    if (action === "resumeSpotify") {
      // After a discarded tab reloads, wait for the actual transport control.
      // Never send a blind toggle that could pause an already resumed song.
      if (location.hostname !== "open.spotify.com" || !playBtn || playBtn.disabled ||
          playBtn.getAttribute("aria-disabled") === "true") return { ok: false };
      if (!isSpotifyPlaying(playBtn)) playBtn.click();
      return { ok: true };
    }
    if (action === "play") {
      if (isSpotifyPlaying(playBtn)) return { ok: true, isPlaying: true };
      if (playBtn) {
        playBtn.click();
        return { ok: true, isPlaying: true, via: "button" };
      }
      return { ok: dispatchSpacebarToggle(), isPlaying: true, via: "space" };
    }
    if (action === "pause") {
      if (!isSpotifyPlaying(playBtn)) return { ok: true, isPlaying: false };
      if (playBtn) {
        playBtn.click();
        return { ok: true, isPlaying: false, via: "button" };
      }
      return { ok: dispatchSpacebarToggle(), isPlaying: false, via: "space" };
    }
    if (action === "next") {
      if (!nextBtn) return { ok: false };
      nextBtn.click();
      return { ok: true };
    }
    if (action === "prev") {
      if (!prevBtn) return { ok: false };
      prevBtn.click();
      return { ok: true };
    }
    if (action === "seek") {
      const progressBar = document.querySelector('[data-testid="playback-progressbar"]');
      const rangeInput = progressBar ? progressBar.querySelector('input[type="range"]') : null;
      const ratio = Math.max(0, Math.min(1, Number(value) || 0));

      if (rangeInput) {
        const min = Number(rangeInput.min) || 0;
        const max = Number(rangeInput.max) || 0;
        if (max > min) {
          const targetVal = Math.round(min + (max - min) * ratio);
          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
          if (setter) setter.call(rangeInput, String(targetVal));
          else rangeInput.value = String(targetVal);
          rangeInput.dispatchEvent(new Event("input", { bubbles: true }));
          rangeInput.dispatchEvent(new Event("change", { bubbles: true }));
          return { ok: true };
        }
      }

      const track =
        progressBar?.querySelector('[data-testid="progress-bar-background"]') ||
        progressBar ||
        document.querySelector('[data-testid="progress-bar-background"]');
      if (clickRatioOnEl(track, ratio)) {
        const pos = parseClock(document.querySelector('[data-testid="playback-position"]')?.textContent || "");
        const dur = parseClock(document.querySelector('[data-testid="playback-duration"]')?.textContent || "");
        const total = Number.isFinite(dur.sec) ? (dur.negative ? pos.sec + dur.sec : dur.sec) : 0;
        return { ok: true, currentTime: total > 0 ? total * ratio : undefined };
      }
      return { ok: false };
    }
    return { ok: false };
  }

  // ── 2. YOUTUBE / YOUTUBE MUSIC ────────────────────────────────────────────
  if (isYouTube || isYTMusic) {
    const isShorts = isYouTube && location.pathname.startsWith("/shorts/");
    const allVideos = Array.from(document.querySelectorAll("video"));
    const video = findYouTubeActiveVideo(isShorts);
    const playBtn = isYTMusic ? document.querySelector("#play-pause-button") : null;
    const nextBtn = isYTMusic
      ? document.querySelector(".next-button")
      : isShorts
      ? document.querySelector("#navigation-button-down button, ytd-reel-player-overlay-renderer button[aria-label*='Next' i]")
      : document.querySelector(".ytp-next-button");
    const prevBtn = isYTMusic
      ? document.querySelector(".previous-button")
      : isShorts
      ? document.querySelector("#navigation-button-up button, ytd-reel-player-overlay-renderer button[aria-label*='Previous' i]")
      : document.querySelector(".ytp-prev-button");

    if (action === "toggle") {
      const playingVideos = allVideos.filter((v) => !v.paused && !v.ended && hasRealMedia(v));
      if (playingVideos.length > 0) {
        // Pause every playing video in this YouTube tab so Shorts transitions never leak audio
        playingVideos.forEach((v) => v.pause());
        return { ok: true, isPlaying: false, via: "video-pause" };
      }
      if (video) {
        video.play().catch(() => {});
        return { ok: true, isPlaying: true, via: "video-play" };
      }
      if (playBtn) {
        playBtn.click();
        return { ok: true, via: "button" };
      }
      return { ok: false };
    }
    if (action === "play") {
      if (video) {
        video.play().catch(() => {});
        return { ok: true, isPlaying: true, via: "video-play" };
      }
      if (playBtn && navigator.mediaSession?.playbackState !== "playing") playBtn.click();
      return { ok: true, isPlaying: true, via: "button" };
    }
    if (action === "pause") {
      const playingVideos = allVideos.filter((v) => !v.paused && !v.ended && hasRealMedia(v));
      if (playingVideos.length > 0) {
        playingVideos.forEach((v) => v.pause());
        return { ok: true, isPlaying: false, via: "video-pause" };
      }
      if (video) {
        video.pause();
        return { ok: true, isPlaying: false, via: "video-pause" };
      }
      if (playBtn && navigator.mediaSession?.playbackState === "playing") playBtn.click();
      return { ok: true, isPlaying: false, via: "button" };
    }
    if (action === "next") {
      if (nextBtn) {
        nextBtn.click();
        return { ok: true };
      }
      return { ok: false };
    }
    if (action === "prev") {
      const usablePrev =
        prevBtn &&
        (isShorts || prevBtn.offsetParent !== null) &&
        !prevBtn.disabled &&
        prevBtn.getAttribute("aria-disabled") !== "true";
      if (usablePrev) {
        prevBtn.click();
        return { ok: true };
      }
      if (video && Number.isFinite(video.duration)) {
        video.currentTime = 0;
        return { ok: true, currentTime: 0 };
      }
      return { ok: false };
    }
    if (action === "seek") {
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        const ratio = Math.max(0, Math.min(1, Number(value) || 0));
        video.currentTime = ratio * video.duration;
        return { ok: true, currentTime: video.currentTime };
      }
      return { ok: false };
    }
    return { ok: false };
  }

  // ── 3. GENERIC HTML5 ──────────────────────────────────────────────────────
  const el = activeMedia();
  const button = siteControls(el)[action];
  if (button instanceof HTMLElement) {
    button.click();
    return { ok: true };
  }
  if (!el) return { ok: false };

  if (action === "toggle") {
    if (el.paused) {
      el.play().catch(() => {});
      return { ok: true, isPlaying: true };
    }
    el.pause();
    return { ok: true, isPlaying: false };
  }
  if (action === "play") {
    el.play().catch(() => {});
    return { ok: true, isPlaying: true };
  }
  if (action === "pause") {
    el.pause();
    return { ok: true, isPlaying: false };
  }
  if (action === "prev") {
    el.currentTime = 0;
    return { ok: true, currentTime: 0 };
  }
  if (action === "seek") {
    if (Number.isFinite(el.duration) && el.duration > 0) {
      const ratio = Math.max(0, Math.min(1, Number(value) || 0));
      el.currentTime = ratio * el.duration;
      return { ok: true, currentTime: el.currentTime };
    }
    return { ok: false };
  }
  return { ok: false };
}

// ---------------------------------------------------------------------------
// Self-contained smooth volume ducking / restore helper (MAIN world).
// Uses setInterval so fades run smoothly even in throttled background tabs.
// IMPORTANT: Must NOT reference any outer variables.
// ---------------------------------------------------------------------------
function omniSetTabVolume(mode, targetLevel, durationMs) {
  const host = location.hostname.replace(/^www\./, "").toLowerCase();
  const isSpotify = host === "open.spotify.com" || host.endsWith(".spotify.com");

  function findSpotifyVolumeInput() {
    return (
      document.querySelector('[data-testid="volume-bar"] input[type="range"]') ||
      document.querySelector('input[type="range"][aria-label*="volume" i]') ||
      document.querySelector('[data-testid="volume-bar-toggle-mute-button"]')?.parentElement?.querySelector('input[type="range"]') ||
      null
    );
  }

  function findActiveMediaEls() {
    return Array.from(document.querySelectorAll("video, audio")).filter((el) => {
      try {
        return !el.muted && (el.currentSrc || el.src || el.readyState >= 1);
      } catch {
        return false;
      }
    });
  }

  function readVolume() {
    if (isSpotify) {
      const input = findSpotifyVolumeInput();
      if (!input) return null;
      const min = Number(input.min) || 0;
      const max = Number(input.max) || 1;
      const cur = Number(input.value);
      if (!Number.isFinite(cur) || max <= min) return null;
      return Math.max(0, Math.min(1, (cur - min) / (max - min)));
    }
    const els = findActiveMediaEls();
    const playing = els.find((el) => !el.paused && !el.ended) || els[0];
    if (!playing || !Number.isFinite(playing.volume)) return null;
    return Math.max(0, Math.min(1, playing.volume));
  }

  function writeVolume(norm) {
    const clamped = Math.max(0, Math.min(1, norm));
    if (isSpotify) {
      const input = findSpotifyVolumeInput();
      if (input) {
        const min = Number(input.min) || 0;
        const max = Number(input.max) || 1;
        const rawVal = min + (max - min) * clamped;
        const step = Number(input.step);
        const finalVal =
          Number.isFinite(step) && step > 0
            ? Math.round(rawVal / step) * step
            : Number(rawVal.toFixed(3));
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        if (setter) setter.call(input, String(finalVal));
        else input.value = String(finalVal);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      }
      // Fallback: click Spotify volume bar track ratio
      const track = document.querySelector('[data-testid="volume-bar"] [data-testid="progress-bar-background"]');
      if (track) {
        const rect = track.getBoundingClientRect();
        if (rect.width > 0) {
          const clientX = rect.left + rect.width * Math.max(0.01, Math.min(0.99, clamped));
          const clientY = rect.top + rect.height / 2;
          const opts = { bubbles: true, cancelable: true, view: window, clientX, clientY, button: 0 };
          track.dispatchEvent(new MouseEvent("mousedown", opts));
          track.dispatchEvent(new MouseEvent("mouseup", opts));
          track.dispatchEvent(new MouseEvent("click", opts));
          return true;
        }
      }
      return false;
    }

    const els = findActiveMediaEls();
    if (els.length === 0) return false;
    for (const el of els) {
      try {
        el.volume = clamped;
      } catch {}
    }
    return true;
  }

  function stopActiveFade() {
    if (window.__omniDuckFadeTimer) {
      clearInterval(window.__omniDuckFadeTimer);
      window.__omniDuckFadeTimer = null;
    }
  }

  function fadeTo(dest, ms, easeType, onDone) {
    stopActiveFade();
    const startVol = readVolume();
    if (startVol === null) {
      return { ok: false, reason: "no-volume-control" };
    }
    const clampedDest = Math.max(0, Math.min(1, Number(dest) || 0));
    const totalMs = Math.max(0, Number(ms) || 0);
    if (totalMs <= 0 || Math.abs(startVol - clampedDest) < 0.01) {
      const ok = writeVolume(clampedDest);
      if (typeof onDone === "function") onDone();
      return { ok, from: startVol, to: clampedDest };
    }

    const startAt = Date.now();
    window.__omniDuckFadeTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - startAt) / totalMs);
      // easeOutCubic for quick, soft duck down; easeInOutQuad for gentle restore up
      const eased =
        easeType === "down"
          ? 1 - Math.pow(1 - t, 3)
          : t < 0.5
          ? 2 * t * t
          : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const cur = startVol + (clampedDest - startVol) * eased;
      writeVolume(cur);
      if (t >= 1) {
        stopActiveFade();
        writeVolume(clampedDest);
        if (typeof onDone === "function") onDone();
      }
    }, 25);

    return { ok: true, from: startVol, to: clampedDest, fading: true };
  }

  if (mode === "get") {
    const v = readVolume();
    return { ok: v !== null, volume: v, ducked: typeof window.__omniSavedVolume === "number" };
  }

  if (mode === "duck") {
    const cur = readVolume();
    if (cur === null) return { ok: false, reason: "no-volume-control" };
    const dest = Math.max(0, Math.min(1, Number(targetLevel) || 0.18));

    // Record original volume ONLY on initial transition into ducked state
    if (typeof window.__omniSavedVolume !== "number") {
      // Never boost volume upward if user already set it quieter than target
      if (cur <= dest + 0.01) {
        return { ok: true, skipped: true, volume: cur };
      }
      window.__omniSavedVolume = cur;
    }

    const effectiveDest = Math.min(dest, window.__omniSavedVolume);
    return fadeTo(effectiveDest, durationMs || 350, "down");
  }

  if (mode === "restore") {
    if (typeof window.__omniSavedVolume !== "number") {
      stopActiveFade();
      return { ok: true, skipped: true };
    }
    const cur = readVolume();
    if (cur === null || cur <= 0.005) {
      stopActiveFade();
      window.__omniSavedVolume = undefined;
      return { ok: true, skipped: true };
    }
    const saved = window.__omniSavedVolume;
    return fadeTo(saved, durationMs || 600, "up", () => { window.__omniSavedVolume = undefined; });
  }

  if (mode === "mix") {
    // A manual adjustment supersedes the pending automatic restore.
    const ok = writeVolume(Number(targetLevel));
    if (ok) {
      stopActiveFade();
      window.__omniSavedVolume = undefined;
      window.__omniMemoryApplied = true;
    }
    return { ok };
  }

  if (mode === "applySaved") {
    if (typeof window.__omniSavedVolume === "number" || window.__omniMemoryApplied) {
      return { ok: true, skipped: true };
    }
    const cur = readVolume();
    const target = Math.max(0, Math.min(1, Number(targetLevel)));
    if (cur === null || !Number.isFinite(target)) return { ok: false };
    window.__omniMemoryApplied = true;
    if (Math.abs(cur - target) < 0.02) return { ok: true, skipped: true };
    return { ok: writeVolume(target) };
  }

  if (mode === "set") {
    stopActiveFade();
    const ok = writeVolume(Number(targetLevel));
    return { ok };
  }

  return { ok: false, reason: "unknown-mode" };
}
