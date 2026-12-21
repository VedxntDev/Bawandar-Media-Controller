# Chrome Web Store Submission Packet — OmniMedia Controller v1.1.0

Everything below is formatted to copy-paste directly into the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Upload Package
- **ZIP file:** `/Users/vedantbaghel/Projects/omnimedia-controller-cws-v1.1.0.zip`
- **Contains only runtime files** (`manifest.json` at ZIP root, `adapters.js`, `background.js`, `popup.html`, `popup.css`, `popup.js`, `icons/icon{16,32,48,128}.png`). No `.git`, `.DS_Store`, `README.md`, or dev files.

---

## 2. Store Listing Tab

- **Name:** `OmniMedia Controller` *(20/45 chars)*
- **Summary:** `Instant, minimal macOS-style controller for simultaneous Spotify, YouTube, and HTML5 media tabs.` *(96/132 chars)*
- **Category:** `Productivity` (or `Tools`)
- **Language:** `English`
- **Homepage / Support URL:** `https://github.com/VedxntDev/Media-Controller`
- **Privacy Policy URL:** `https://github.com/VedxntDev/Media-Controller/blob/main/PRIVACY.md`

### Detailed Description
```text
Control multiple simultaneous media tabs from one sleek, ultra-minimal macOS Now Playing–style popup — with zero lag and zero clutter.

Built for people who keep Spotify Web Player, YouTube, YouTube Shorts, YouTube Music, or other audio/video tabs open alongside dozens (or hundreds) of browser tabs.

KEY FEATURES
• Instant Startup (<50ms feel): Pre-warmed session cache paints your active media cards immediately — no 2-second scanning spinner.
• Smart Tab Filtering: Only shows tabs actively playing audio or recently played in your session — never floods the popup with old paused background tabs.
• Spotify & YouTube Native Accuracy: Reads real track titles, artist/channel names, crisp album artwork, and true playback duration via Media Session and player DOM (no broken 7-second Spotify Canvas loops, and full YouTube Shorts support).
• Minimalist Stacked UI: Compact dark cards with centered Prev / Play-Pause / Next controls, live interactive scrubber bar, and hover-only Solo | Mute | Dismiss actions.
• Click Anywhere to Jump: Click a card's background, artwork, title, or subtitle to jump straight to that tab and window.
• Smooth Volume Ducking (ON by default): Automatically fades Spotify/YouTube Music down smoothly when a video plays (18% for Shorts/clips, 10% for longer videos), keeps your exact original volume, waits 1.5s before restoring so swiping never pumps volume, and restores when the video pauses or closes.
• Call Auto-Pause (ON by default): Pauses music during audible Google Meet, Zoom, Microsoft Teams, or Discord calls and resumes when the call ends.
• YouTube Ad Guard (ON by default): Skips volume ducking during YouTube ads.
• Background Autoplay Shield (optional, OFF by default): Mutes unexpected background autoplay from non-media tabs.
• Smart Auto-Cleanup: Caps paused cards at the 4 most recent (LRU; playing tabs are never capped) and expires idle paused cards invisibly (3h music, 45m videos, 10m Shorts).
• Right-Click Toolbar Menu: Toggle every automatic feature or hit Restore All Volumes without cluttering the popup.

KEYBOARD SHORTCUTS (Customizable at chrome://extensions/shortcuts)
• Alt+P (Mac: Option+P) — Play/Pause last played media tab
• Alt+Shift+P — Pause All / Resume All
• Alt+Shift+S — Toggle Spotify Play/Pause
• Alt+Shift+Y — Toggle YouTube Play/Pause

PRIVACY
100% local. Zero tracking, zero analytics, zero external servers.
```

---

## 3. Store Graphics (Ready in `store-assets/`)
- **Store Icon (`128×128` PNG):** `store-assets/store-icon-128x128.png`
- **Screenshot 1 (`1280×800` RGB PNG, no alpha):** `store-assets/screenshot-1280x800.png`
- **Small Promo Tile (`440×280` RGB PNG, no alpha):** `store-assets/promo-small-440x280.png`

---

## 4. Privacy Practices Tab (Copy-Paste Justifications)

### Single Purpose Description
```text
Discover and control active media tabs (play/pause, skip, seek, mute, solo, tab jump, and automatic volume ducking/call auto-pause) from one compact browser popup and keyboard shortcuts.
```

### Permission Justifications
- **`tabs`**:
  ```text
  Used to detect open tabs currently playing audio (audible/mutedInfo), jump to a tab when the user clicks its media card, toggle tab-level mute, detect when media tabs close so ducked volumes restore automatically, and show the playing-count badge when 2+ tabs play audio.
  ```
- **`scripting`**:
  ```text
  Used on demand to inspect playback metadata (title, artist, artwork, duration, ad state) in the page's MAIN world and execute user-triggered or automatic media actions (play/pause, skip, seek, and smooth volume ducking/restore) on Spotify Web Player, YouTube, YouTube Shorts, YouTube Music, and HTML5 media elements.
  ```
- **`storage`**:
  ```text
  Uses chrome.storage.session to keep an in-memory cache of active media cards, smart-cleanup timestamps, and paused/ducked tab IDs for instant popup startup during the current browser session. Uses chrome.storage.local strictly to store the user's on/off toggles for Smooth Volume Ducking, Call Auto-Pause, YouTube Ad Guard, and Background Autoplay Shield.
  ```
- **`contextMenus`**:
  ```text
  Used to add quick right-click toggles (Smooth Volume Ducking, Call Auto-Pause, YouTube Ad Guard, Background Autoplay Shield, Restore All Volumes, Pause/Resume All) on the extension toolbar icon without adding visual clutter to the popup.
  ```
- **Host Permission (`<all_urls>`)**:
  ```text
  Required so the extension can detect and control any website playing HTML5 <video> or <audio> (not only Spotify and YouTube), mute unexpected background autoplay when the user enables Autoplay Shield, and detect audible web calls on Meet, Zoom, Teams, or Discord. No browsing content is collected or transmitted.
  ```

### Remote Code
- **Are you using remote code?** → **`No, I am not using remote code.`**

### Data Usage Disclosures
- Check **none** of the data collection boxes (0 data collected).
- Certify all 3 Limited Use / Developer Program policy checkboxes.

---

## 5. Submission Steps
1. Open [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (requires one-time $5 Google developer registration if not yet created).
2. Click **New Item** → upload `/Users/vedantbaghel/Projects/omnimedia-controller-cws-v1.1.0.zip`.
3. Fill in **Store Listing** from Section 2 and upload graphics from `store-assets/`.
4. Fill in **Privacy** from Section 4 (paste the GitHub `PRIVACY.md` URL).
5. Under **Distribution**, choose **Unlisted** (private link for testing) or **Public**.
6. Click **Submit for review**.
