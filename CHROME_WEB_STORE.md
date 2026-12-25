# Chrome Web Store Submission Packet — Bawandar v1.3.2

Prepared for the next update. Leave the pending submission unchanged until review is complete.

---

## 1. Upload Package
- **ZIP file:** `/Users/vedantbaghel/Projects/bawandar-cws-v1.3.2.zip`
- **Contains only runtime files** (`manifest.json` at ZIP root, `adapters.js`, `background.js`, `audio.html`, `audio.js`, `dashboard.js`, `popup.html`, `popup.css`, `popup.js`, `icons/icon{16,32,48,128}.png`). No `.git`, `.DS_Store`, `README.md`, or dev files.

---

## 2. Store Listing Tab

- **Name:** `Bawandar - Volume Booster & Media Controller` *(44/45 chars)*
- **Summary:** `Control music and videos across tabs with automatic fades, up to 600% tab volume, Bass Boost and Voice Clarity.`
- **Category:** `Productivity` (or `Tools`)
- **Language:** `English`
- **Homepage:** `https://www.bawandar.site/`
- **Support:** `https://github.com/VedxntDev/Bawandar-Media-Controller/issues`
- **Privacy Policy URL:** `https://github.com/VedxntDev/Bawandar-Media-Controller/blob/main/PRIVACY.md`

### Detailed Description
```text
Control media across tabs from one compact popup. For websites outside the built-in list, grant access per site using the play/pause button.

Built for people who keep Spotify Web Player, YouTube, YouTube Shorts, YouTube Music, or other audio/video tabs open alongside dozens (or hundreds) of browser tabs.

NEW IN 1.3.0
• Customize the popup with the sliders icon. Show only the controls you use.
• Balance supported players with Audio Mixer, or adjust one tab from 0 to 600% on Chrome 116+. Start low. High gain can distort sound.
• Choose Bass Boost or Voice Clarity and check the live level with Volume Analyzer.
• Tab processing starts only when you use an audio tool. Closing the popup stops the meter. Choose Stop to clear gain and EQ, or reload or close the source tab.

KEY FEATURES
• Quick startup: Display cached media cards while checking playback in the background.
• Site controls for SoundCloud, Apple Music, Instagram Reels, X, Netflix and Prime Video use the metadata and playback buttons available on the page.
• Smart Tab Filtering: Only shows tabs actively playing audio or recently played in your session — never floods the popup with old paused background tabs.
• Spotify & YouTube Native Accuracy: Reads real track titles, artist/channel names, crisp album artwork, and true playback duration via Media Session and player DOM (no broken 7-second Spotify Canvas loops, and full YouTube Shorts support).
• Minimalist Stacked UI: Compact light or dark cards with centered Prev / Play-Pause / Next controls, live interactive scrubber bar, and hover-only Solo | Mute | Dismiss actions.
• Click Anywhere to Jump: Click a card's background, artwork, title, or subtitle to jump straight to that tab and window.
• Smooth Volume Ducking (ON by default) — Audible YouTube Shorts pause Spotify Web Player. After 1.5 seconds without a Short or call, Bawandar resumes only music it paused. Other videos lower music volume (18% for clips, 10% for longer videos in Adaptive mode) and restore the previous level when playback stops.
• Call Auto-Pause (ON by default): Pauses music during audible Google Meet, Zoom, Microsoft Teams, or Discord calls and resumes when the call ends.
• YouTube Ad Guard (ON by default): Skips volume ducking during YouTube ads.
• Background Autoplay Shield (optional, OFF by default): Mutes unexpected background autoplay from non-media tabs.
• Smart Auto-Cleanup: Keeps up to 4 paused cards and prioritizes your last paused Spotify tab for 3 hours. YouTube Music lasts 3 hours, regular videos 45 minutes and Shorts 10 minutes.
• Choose adaptive ducking or a fixed 30%, 18% or 8% level. The popup follows your system theme and displays your assigned batch shortcut.
• Right-Click Toolbar Menu: Toggle every automatic feature or hit Restore All Volumes without cluttering the popup.

KEYBOARD SHORTCUTS (Customizable at chrome://extensions/shortcuts)
• Alt+P (Mac: Option+P) — Play/Pause last played media tab
• Alt+Shift+P — Pause All / Resume All
• Alt+Shift+S — Toggle Spotify Play/Pause
• Alt+Shift+Y — Toggle YouTube Play/Pause

PRIVACY
Audio is processed locally and never recorded or uploaded. Settings stay in your browser. Artwork may load from the media site. No tracking or analytics.
```

---

## 3. Store Graphics (Ready in `store-assets/`)
- **Store Icon (`128×128` PNG):** `store-assets/store-icon-128x128.png`
- **Screenshot 1 (`1280×800` RGB PNG, no alpha):** `store-assets/screenshot-1280x800.png`
- **Screenshot 2 (1280×800):** `store-assets/screenshot-ducking-1280x800.png`
- **Demo (15s, local player fixtures):** `docs/demo.mp4`
- **Small Promo Tile (`440×280` RGB PNG, no alpha):** `store-assets/promo-small-440x280.png`

---

## 4. Privacy Practices Tab (Copy-Paste Justifications)

### Single Purpose Description
```text
Discover and control active media tabs (play/pause, skip, seek, mute, solo, tab jump, and volume control, sound presets, level monitoring, automatic volume ducking and call auto-pause) from one compact browser popup and keyboard shortcuts.
```

### Permission Justifications
- **`activeTab`** — Targets the web tab where the user invokes Bawandar to process audio.
- **`tabCapture`** — Streams only the selected tab’s audio to local Web Audio processing for Tab Volume, Voice Clarity, Bass Boost and Volume Analyzer. No video, microphone, recording or upload.
- **`offscreen`** — Hosts the audio graph outside the popup so playback and user-selected effects continue when the popup closes. The document is released after processing stops.
- **`tabs`**:
  ```text
  Used to detect open tabs currently playing audio (audible/mutedInfo), jump to a tab when the user clicks its media card, toggle tab-level mute, detect when media tabs close so ducked volumes restore automatically, and show the playing-count badge when 2+ tabs play audio.
  ```
- **`scripting`**:
  ```text
  Used on demand to inspect playback metadata (title, artist, artwork, duration, ad state) in the page's MAIN world and execute user-triggered or automatic media actions (play/pause, skip, seek, manual player volume, and smooth volume ducking/restore) on Spotify Web Player, YouTube, YouTube Shorts, YouTube Music, and HTML5 media elements.
  ```
- **`storage`**:
  ```text
  Uses chrome.storage.session to keep an in-memory cache of active media cards, smart-cleanup timestamps, and paused/ducked tab IDs for instant popup startup during the current browser session. Uses chrome.storage.local strictly to store the user's dashboard layout, duck level and toggles for Smooth Volume Ducking, Call Auto-Pause, YouTube Ad Guard, and Background Autoplay Shield.
  ```
- **`contextMenus`**:
  ```text
  Used to add quick right-click toggles (Smooth Volume Ducking, Call Auto-Pause, YouTube Ad Guard, Background Autoplay Shield, Restore All Volumes, Pause/Resume All) on the extension toolbar icon without adding visual clutter to the popup.
  ```
- **Required and optional host access**
  Built-in access to Spotify Web Player, YouTube, SoundCloud, Apple Music, Instagram, X/Twitter, Netflix and Prime Video supports playback metadata and controls. YouTube player class changes signal ad transitions. Other HTTP(S) hosts are optional and requested individually from playback or mixer controls. Call detection uses tab audio status.

### Remote Code
- **Are you using remote code?** → **`No, I am not using remote code.`**

### Data Usage Disclosures
Review the dashboard questions against the current [privacy policy](PRIVACY.md), including local tab audio processing, per-site access and remote artwork. Confirm the disclosures and certifications before submission.

## 5. Update the existing listing

1. After the pending review is complete, open Bawandar in the [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
2. From Package, upload the v1.3.0 ZIP to the existing item. Confirm the item ID, version and permissions.
3. Update the listing and privacy justifications. The current screenshots show the earlier player controls.
4. Submit when ready. Follow the [Chrome Web Store update guide](https://developer.chrome.com/docs/webstore/update).
