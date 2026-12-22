# Privacy Policy — Bawandar

**Last updated:** December 23, 2026

Bawandar is designed to work entirely on your device. We respect your privacy and do **not** collect, store, sell, or transmit any personal data.

## 1. Data Collected
**None.** Bawandar does not collect analytics, browsing history, personally identifiable information, authentication credentials, or audio/video content.

## 2. How Permissions Are Used Locally
All processing happens strictly inside your browser:

- **`tabs`**: Detects currently audible or active media tabs across windows, toggles tab-level mute, focuses a tab when you click its card, and reads basic playback tab state (`title`, `url`, `audible`, `mutedInfo`, `favIconUrl`).
- **`scripting` and site access**: Built-in access covers Spotify Web Player, YouTube, SoundCloud, Apple Music, Instagram, X/Twitter, Netflix and Prime Video. Other HTTP(S) sites require a per-site grant when you use playback controls. An isolated observer watches YouTube player classes for ad transitions. Bawandar injects lightweight, on-demand scripts into active media tabs (such as Spotify Web Player, YouTube, YouTube Shorts, YouTube Music, and HTML5 audio/video pages) only to read playback metadata (`navigator.mediaSession` title/artist/artwork/duration) and perform user-requested or automatic media actions (play/pause, skip, seek, manual volume, and smooth volume ducking/restore).
- **`storage`**:
  - `chrome.storage.session`: Temporarily caches active media tab states, timestamps for smart cleanup, and ducked/paused tab IDs in memory during the current browser session. Automatically cleared when the browser closes.
  - `chrome.storage.local`: Saves your dashboard layout and optional automation preferences (Smooth Volume Ducking and its target level, Call Auto-Pause, YouTube Ad Guard, Background Autoplay Shield).
- **`activeTab`, `tabCapture` and `offscreen`**: Version 1.3.0 and Dashboard Preview 3 declare these permissions at installation. When you adjust Tab Volume or start Volume Analyzer, Bass Boost or Voice Clarity, Bawandar processes the selected tab’s audio in a local browser document. It does not access your microphone, record, store or upload audio. The popup receives the source hostname, control state and a level reading. The meter stops when you close the popup. Gain and equalization continue until you stop them, disable them, reload or close the source tab.
- **`contextMenus`**: Adds quick right-click toggles to the extension's toolbar icon.

## 3. Third-Party Services & Network Requests
Bawandar makes **zero** network requests to any developer-owned server or third-party analytics/ad service. The only external URLs displayed in the popup are media artwork thumbnails provided directly by the site you are already viewing (for example, Spotify or YouTube album/video artwork).

## 4. Data Sharing & Retention
Artwork and favicons may load from external hosts. Bawandar sends no playback history to the developer. You can reset all saved preferences anytime by removing the extension or clearing extension storage in your browser settings.

## 5. Contact
For questions or issues, open an issue in the repository:  
https://github.com/VedxntDev/Bawandar-Media-Controller/issues
