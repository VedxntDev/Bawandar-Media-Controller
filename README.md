# Bawandar

[Visit the website](https://vedxntdev.github.io/Bawandar-Media-Controller/) · [Changelog](https://vedxntdev.github.io/Bawandar-Media-Controller/changelog.html)

Tame the audio storm. Instant, ultra-minimal Chromium extension (Manifest V3) for managing simultaneous **Spotify Web Player**, **YouTube**, **YouTube Music**, and **HTML5** media tabs in **Dia / Chrome / Arc / Brave**.

## Next update · v1.3.0

The dashboard and audio tools from Dashboard Preview 3 are now included in the main extension. The public stable ZIP remains v1.2.1 pending release. Run `python3 scripts/package.py` to create the store ZIP in the parent directory. Pass a new output filename to rebuild without overwriting a previous upload. See the [update packet](CHROME_WEB_STORE.md).

Use the sliders icon at the top right. Each switch saves locally. **Done** returns to playback, and **Restore defaults** resets only the dashboard. You can hide Previous & next and the seek bar. Audio tools start hidden on new installs. Choose **Use mixer only** to stop Bawandar’s tab capture, hide its four capture tools and keep player volume controls. This choice is saved locally. You can re-enable the tools individually later.

- **Tab Volume** multiplies the selected tab’s output by 0–600%. Drag or enter a percentage and press Enter. Start low. Strong gain can distort audio. Peaks are softened, so 300% means 3× signal gain before peak control, not 3× perceived loudness. Reset to 100% leaves any selected EQ in place.
- **Bass Boost** adds a low shelf (+8 dB below the 240 Hz transition). Choose one of Default, Voice Clarity or Bass Boost. Default removes EQ without changing gain. Volume and EQ stay active after closing the popup. **Stop capture** clears all tab processing.
- **Audio Mixer** adds a 0–100% slider to each supported card. It changes the site's player volume. A manual adjustment during a fade replaces the pending restore. Some sites need a permission grant or do not expose a controllable player.
- **Volume Analyzer** measures the selected tab's live RMS level in dBFS. It stops when the popup closes.
- **Voice Clarity** uses a speech EQ, reducing low frequencies and emphasizing the speech range. It continues after closing the popup until you turn it off, remove it, reload or close that tab.
- On Chrome 116+, approve the extension permissions at installation or reload. Open Bawandar from the toolbar on the media tab to change Tab Volume, select a preset or start the analyzer. These tools share one audio source. Check the displayed hostname and select **Stop capture** before switching sources. Chrome can display a capture indicator. All processing is local and no audio is saved.

## New in 1.2.1

The most recently paused Spotify Web Player keeps a place in the popup for three hours in the same browser session. You can watch other videos without losing that card. If the browser unloads Spotify, press Play to open the tab and request playback once the player is ready. Spotify may require sign-in or lose its playback position after a reload. Closing the tab, leaving Spotify or dismissing the card removes it.

## New in 1.2

- The popup follows your system theme and shows the current Pause All shortcut when assigned.
- Right-click the toolbar icon to choose Adaptive (default), Subtle (30%), Balanced (18%) or Deep (8%). Levels cap volume and never raise a quieter starting volume.
- YouTube player changes trigger an ad check. Opening the popup or restarting the worker also checks for saved volume on surviving music pages. A full page reload can erase the original level.
- Site-specific metadata and controls cover Instagram, X, Apple Music, SoundCloud, Netflix and Prime Video. Skip and episode controls depend on the player exposing a usable button.
- On other HTTP(S) sites, use the card’s play/pause button to grant access for that site. Until then, tab focus and mute still work. Calls are recognized through tab audio status.
- [Watch the 15-second demo](docs/demo.mp4). The demo uses the extension with simulated player pages.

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
5. Pin the Bawandar icon to your toolbar.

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
- **Smart auto-cleanup (no UI clutter):** Keep up to **4 paused cards** (one slot prioritizes the most recent paused Spotify tab, the rest follow recency) and auto-expire by media type — **3 hr** for Spotify/YouTube Music, **45 min** for YouTube/HTML5 videos, and **10 min** for YouTube Shorts. Any play/interaction renews the timer.

## Automatic Audio Controls (Right-Click Toolbar Icon)
Right-click the Bawandar icon to toggle:
- **Smooth Volume Ducking** *(ON)* — Audible YouTube Shorts pause Spotify Web Player. After 1.5 seconds without a Short or call, Bawandar resumes only music it paused. Other videos lower music volume (18% for clips, 10% for longer videos in Adaptive mode) and restore the previous level when playback stops.
- **Call Auto-Pause** *(ON)* — Pauses music during audible Google Meet / Zoom / Teams / Discord calls and resumes when the call ends.
- **YouTube Ad Guard** *(ON)* — Skips ducking during YouTube ads.
- **Background Autoplay Shield** *(OFF by default)* — Mutes unexpected background autoplay from non-media tabs.
- **Restore All Volumes** — Instant one-click escape hatch if a tab ever stays quiet.

## Regression tests

Run `node tests/retention.cjs` to check the media timeouts and paused card limit. Run the browser tests from the repository root with Node.js and Playwright installed. Use `npm install --no-save --package-lock=false playwright`, `npx playwright install chromium`, then `node tests/chromium.cjs`. Chromium loads the unpacked extension in a disposable profile. Local player fixtures exercise tab audio events, mid-roll ads, volume recovery, presets, themes and site controls. The tests also check the landing page at phone and desktop widths. Live service layouts and authenticated playback can differ.

## Landing page

[Vercel](https://bawandar-sigma.vercel.app/) and [GitHub Pages](https://vedxntdev.github.io/Bawandar-Media-Controller/) serve `docs/` from `main` with no build step. Open `docs/index.html` to preview locally. The [design guide](WEBSITE_DESIGN.md) defines the layout and palette. The [artwork notes](WEBSITE_ART.md) cover the illustrations, fonts and service marks.

- The site starts in dark mode. The header toggles the palette, and the button on the artwork pauses motion. Both preferences stay in this browser. The site respects the system’s reduced motion setting.
- Select **Enable demo sound** in Features to load an original sample. Try **Play clip** and **Start call** to hear the transitions, then change the fade preset, seek, solo a player or try the keyboard controls below. All the controls share simulated tabs. The page never reads real tabs or connects to streaming services.
- Move the pointer to steer the ASCII tornado or tap it for a gust. Pausing the animation leaves a still frame in place. On HTTPS the wind and record highlights react to the audio through Web Audio. Opening the page from disk uses the native audio player and a timed beat instead.
- Until the store listing is published, the install buttons open manual setup instructions and offer the verified v1.2.1 ZIP. On phones the setup dialog also offers a link to copy to a desktop.
- At launch, set `STORE_URL` at the top of [docs/site.js](docs/site.js) to the Chrome Web Store listing URL. The homepage, privacy and changelog install buttons will link directly to the listing.
- For each extension release, add a dated article and a matching index link at the top of [the changelog](docs/changelog.html). Move the Latest label and update the setup download on all three pages. Keep older article IDs stable so shared links keep working.
- Run `node tests/website.cjs` after installing Playwright as above. Pass a URL as the first argument to check the deployed site instead.
