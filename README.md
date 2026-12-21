# OmniMedia Controller

Instant, ultra-minimal macOS Now Playing–style Chromium extension (Manifest V3) for managing simultaneous **Spotify Web Player**, **YouTube**, **YouTube Music**, and **HTML5** media tabs in **Dia / Chrome / Arc / Brave**.

## Why It Opens Instantly (Zero 2-Second Lag)
- **Stale-while-revalidate cache:** `background.js` keeps candidate media tabs pre-warmed in `chrome.storage.session`.
- **Direct popup rendering (no service-worker cold start):** On open, `popup.js` reads cached cards + `chrome.tabs.query` in parallel and paints immediately.
- **Scoped parallel refresh:** Only `audible` tabs or known media hosts (`open.spotify.com`, `youtube.com`, etc.) are queried in parallel with a `280ms` timeout per tab.
- **No Spotify 7-second Canvas bug:** Spotify metadata and real track duration come from `navigator.mediaSession` (`world: "MAIN"`) and Spotify's player DOM (`playback-position`, `playback-duration`), never from looping Canvas `<video>` tags.

## Load in Dia / Chrome (Zero Build Step)
1. Open `dia://extensions` (or `chrome://extensions` in Chrome).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder: `~/Projects/omnimedia-controller`.
5. Pin the circular play icon to your toolbar.

> Already-open Spotify/YouTube tabs work immediately — no page reload required.

## Keyboard Shortcuts
Default shortcuts:
- **`⌥P` (`Option+P` / `Alt+P`)** — Play / Pause the **last played** media tab
- **`⌥⇧P` (`Alt+Shift+P`)** — Pause All / Resume All
- **`⌥⇧S` (`Alt+Shift+S`)** — Toggle Spotify Play/Pause
- **`⌥⇧Y` (`Alt+Shift+Y`)** — Toggle YouTube Play/Pause

To make shortcuts work even when Dia/Chrome is unfocused:
1. Open `dia://extensions/shortcuts` (or `chrome://extensions/shortcuts`).
2. Change **In Dia / In Chrome** → **Global** next to each shortcut.
3. *(Optional macOS tip)* If `Option+Shift+...` types symbols in text fields while global, rebind them to `Control+Shift+P / S / Y`.

## Controls
- **Click anywhere on a card (background, artwork, title, or subtitle):** Jump straight to that tab & window (clicking playback controls, `Solo`/`Mute`/`×`, or the seek bar won't switch tabs).
- **Prev / Play-Pause / Next:** Control playback without leaving your current tab.
- **Progress bar:** Click or drag to seek.
- **Hover card → `Solo | Mute`:** `Solo` plays only that tab and pauses all others (`Resume All` restores them); `Mute` toggles tab-level mute.
- **2+ playing tabs:** Toolbar badge shows the playing count and a subtle `Pause All` / `Resume All` footer appears.
- **Smart auto-cleanup (no UI clutter):** Paused cards cap at the **4 most recent** (LRU; playing tabs are never capped) and auto-expire by media type — **3 hr** for Spotify/YouTube Music, **45 min** for YouTube/HTML5 videos, and **10 min** for YouTube Shorts. Any play/interaction renews the timer.

## Automatic Audio Controls (Right-Click Toolbar Icon)
No extra buttons inside the popup — right-click the circular play icon to toggle:
- **Smooth Volume Ducking** *(ON)* — Fades Spotify/YouTube Music smoothly down when another video plays (`18%` for Shorts/clips, `10%` for longer videos), remembers your exact original volume, waits `1.5s` before fading back up so swiping/seeking never pumps volume, and auto-restores when the video pauses or closes.
- **Call Auto-Pause** *(ON)* — Pauses music during audible Google Meet / Zoom / Teams / Discord calls and resumes when the call ends.
- **YouTube Ad Guard** *(ON)* — Skips ducking during YouTube ads.
- **Background Autoplay Shield** *(OFF by default)* — Mutes unexpected background autoplay from non-media tabs.
- **Restore All Volumes** — Instant one-click escape hatch if a tab ever stays quiet.
