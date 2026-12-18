# Dad Records

A phone app for recording bedtime stories in Dad's own voice, then making audio files ready to upload by hand to a Yoto Make Your Own (MYO) card. The app never connects to Yoto.

Status: **stage 1 of 3** (teleprompter, record, playback) **plus automatic cleanup** from stage 2. Still to come: chapters (stage 2), Yoto export and the full library (stage 3).

## Plan

**Platform: installable web app (PWA) for Chrome on Android.**
- Installs from a link onto the home screen and then runs with no connection at all.
- No Play Store, no sideloading. Fixes reach the phone the next time it opens with signal.
- Everything the brief needs works in Chrome on Android: microphone recording, on-phone storage, keeping the screen awake, audio processing, MP3 encoding, sharing files out.
- Trade-off: a web app can't keep recording through a phone call or with the screen locked the way a native app can. Dad Records keeps the screen awake while recording and writes audio to storage every second, so an interruption loses at most about a second and the take pauses, ready to continue.

**How audio is stored.** Recording is mono, 24 kHz, 16-bit, captured through an AudioWorklet and written to IndexedDB in ~1 second chunks as it goes. Nothing is held only in memory. Each take also stores paragraph marks (where in the audio each paragraph began), which power "Restart paragraph", "Redo the last paragraph", and later the chapter split.

**Yoto requirements (checked 18 Dec 2026, Yoto support site and yoto.dev):**
- Per MYO card: up to 100 tracks, each track up to 100 MB or 60 minutes, whole card up to 500 MB or 5 hours. ([source](https://support.yotoplay.com/en_gb/how-much-audio-fits-on-a-make-your-own-card-r1ssdFimfl.md))
- MP3 is accepted (Yoto's phone upload guide names MP3, MP4 and voice memos; Yoto converts files on its side). ([source](https://support.yotoplay.com/en_gb/how-to-add-files-to-a-yoto-playlist-from-your-phone-HJShOtimGx.md))
- A card is linked to a playlist; a playlist holds chapters, each chapter holds tracks. ([source](https://yoto.dev/myo/how-playlists-work/))
- From a phone: Yoto app → Make Your Own → New Playlist opens my.yotoplay.com in the browser, where you pick files from the phone's storage. ([source](https://support.yotoplay.com/en_gb/how-to-add-your-own-mp3-files-to-a-yoto-card-rJl2utiQfe.md))

**Export decision (stage 3):** MP3, mono, 64 kbps. About 0.5 MB per minute, so an 8-minute story is about 4 MB, well inside every Yoto limit and quick on hotel Wi-Fi. One file per chapter plus one single-file version, named `Story Title - 01 - Chapter Name.mp3`.

## Shared story format

Shared with the Story Finder app; this copy must match `story-format.md` in the shared folder.

One story, file `<Title>.story.json` (or `<Title>.story.txt` when sent through Android's share sheet, same JSON inside):

```json
{
  "format": "dad-stories/story",
  "version": 1,
  "id": "snowplow-and-the-cat",
  "title": "The Snowplow and the Cat",
  "ageFit": "both",
  "minutes": 5,
  "wordCount": 620,
  "language": "en",
  "theme": ["animals", "winter"],
  "scary": "none",
  "scaryNote": "",
  "readingLevel": "simple",
  "summary": "A snowplow driver finds a cat who needs a warm ride home.",
  "text": "First paragraph.\n\nSecond paragraph.",
  "textFr": "",
  "source": "Own story"
}
```

Several stories: `{ "format": "dad-stories/list", "version": 1, "stories": [ ...story objects... ] }`

Required: `format`, `version`, `title`, `text`. Everything else is optional. Paragraphs are separated by a blank line. `ageFit`: `older`, `younger`, `both` (which daughter; names are never stored in the code). `language`: `en`, `fr`, `en+fr` (French in `textFr`). `scary`: `none`, `mild`, `skip-bedtime`. `readingLevel`: `simple`, `medium`. `theme`: any of `animals`, `machines`, `winter`, `bedtime`, `funny`, `family`, `adventure`, `other`. Optional extras Story Finder may add (`author`, `series`, `order`, `rights`, `link`, `scaryNote`, `wordCount`, `source`) are kept or ignored. Unknown fields are ignored.

Dad Records also accepts, for hand-made files: a bare `{ "title", "text" }` object, an array of them, or plain text where each story starts with a line `# Title`.

Ways in: Import tab → "Choose a story file"; Import tab → paste; or Android share sheet → Dad Records (it registers as a share target for text and .txt/.json files).

## Stage 1 test steps (on the Android phone, in Chrome)

1. **Open and install.** Open the app's link in Chrome. Tap ⋮ → "Add to Home screen" (or "Install app"). A Dad Records icon (orange circle, microphone) appears. Open it from there.
2. **Pick a story.** Tap **Record a story**. You should see six starter stories with minutes. Tap **The Three Little Pigs** → **Record this story**.
3. **Teleprompter.** Big text on a dark screen with a small orange arrow and dashed line on the left. Tap the words: the text starts scrolling slowly. Tap again: it stops. **Slower/Faster** change the speed; **A−/A+** change the text size.
4. **Record.** Tap the red **Record** button. Allow the microphone the first time. You'll see 3, 2, 1, then the timer turns red, the green bar moves when you speak, and the text scrolls. Read a paragraph or two.
5. **Restart paragraph.** Mid-paragraph, stumble on purpose, then tap **↺ Restart paragraph**. The text jumps back to the start of that paragraph, the timer goes back, 3-2-1 counts again, and you carry on. The flub should be gone when you play it back.
6. **Interruption.** While recording, press the phone's power button. Turn it back on and open the app. It should say it paused and saved. Tap **Continue recording** to carry on. Also try: swipe the app away completely while recording, reopen it, and the home screen shows "Unfinished: …". Tap it → **Continue where I stopped**.
7. **Finish and play back.** Tap **✓ Finished**. The playback screen opens. Tap **▶ Play**: you hear your voice, the whole take, with the flubbed bit cut out. ⟲/⟳ jump 10 seconds.
8. **Offline.** Turn on airplane mode, close the app, open it again. Everything still works, including recording.
9. **Paste and import.** Record a story → **Paste** tab: paste any story text with a title → **Use this story**. **Import** tab: paste
   ```
   # Test story one
   First paragraph.

   Second paragraph.
   ```
   → **Add these stories**. It appears under "My stories".

## Automatic cleanup (runs on the phone when you tap Finished)

`cleanup-worker.js`, in order: 80 Hz high-pass (hum, rumble) → spectral noise reduction learned from the quietest moments (steady fan/AC/hiss turned down by up to ~18 dB) → trim silence at both ends (keeps 0.35 s) → pauses over 2.5 s shortened to 1 s → volume leveling (slow, ±10 dB, so leaning away from the phone is evened out) → every story brought to the same speech loudness (−20 dBFS RMS) → look-ahead peak limiter at −1 dBFS. The original is kept; the playback screen has a Tidied up / Original switch.

**Test:** record a minute with a fan on, speaking close to the phone for half and arm's length for the other half, with one long pause. Tap ✓ Finished. You'll see "Tidying up your recording…", then "Tidied up: 1:00 → 0:5x". Play "Tidied up": the fan is much quieter, both halves sound equally loud, and the long pause is short. Switch to "Original" to compare.

## Files

- `index.html`, `styles.css`, `app.js`: screens and flow
- `db.js`: on-phone storage (IndexedDB database `dad-records`; localStorage keys prefixed `recorder:`)
- `cleanup-worker.js`: automatic cleanup
- `audio.js`, `recorder-worklet.js`: recording, crash-safe chunk writes, playback, pause detection
- `stories.js`: starter library (classic public-domain tales, retold)
- `sw.js`, `manifest.webmanifest`: offline support, install, share target

No build step. Serve the folder over HTTPS from any static host.
