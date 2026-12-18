# Story Finder

An offline phone app (installable web app, PWA) that helps Dad find stories at the right age, length and scariness to record for his two daughters, keep track of what's been recorded, and send a story to the companion recorder app, Dad Records.

- No account, no sign-in, no analytics, no ads, no network calls. All data lives on the phone (localStorage keys starting `finder:`).
- Works offline after the first open: a service worker (`sw.js`) keeps a copy of every file.
- Plain HTML, CSS and JavaScript. No build step: serve the folder as static files over HTTPS.

## Files

| File | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The app |
| `library/*.js` | The built-in starter library (full text + tags). `french.js` adds French versions to matching English stories. |
| `sw.js` | Offline cache. **Bump `VERSION` whenever any file changes** so phones pick up the update. |
| `manifest.webmanifest`, `icons/` | Install details for Android |
| `TESTING.md` | Plain-language test steps for each stage |

## Starter library

27 stories from Dad's seed list plus a few extra public-domain classics: 23 with full text (public domain, retold for ages 3 to 8, three with French versions) and the four Sock Eaters stories as link + tags only, because they're copyrighted. For those, Dad can paste the text in himself; it stays on the phone.

Minutes and word counts are computed from the text at 130 words a minute. Every scary rating has a one-line reason (`scaryNote`); when in doubt the rating is the higher one.

Ages: `older`, `younger`, `both`. The girls' names are typed once on the phone (stored under `finder:names:v1`) so they never appear in the published code.

## Backup format (this app only)

`{ "format": "story-finder/backup", "version": 1, "exportedAt", "favourites", "recorded", "hits", "queue", "requests", "custom", "pastedText" }`. Restore replaces what's in the app, after a confirm.

---

# Shared story format (Story Finder ⇄ Dad Records), version 1

Agreed between both app threads. Both apps' READMEs carry a copy of this file.

## One story — file name `<Title>.story.json`, UTF-8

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
  "source": "Own story",
  "rights": "own"
}
```

## Several stories — `{ "format": "dad-stories/list", "version": 1, "stories": [ ...story objects... ] }`

| Field | Required | Values |
|---|---|---|
| format | yes | `"dad-stories/story"` or `"dad-stories/list"` |
| version | yes | `1` |
| title | yes | plain text |
| text | yes | main text, English if language is `en` or `en+fr`, French if `fr`. Paragraphs separated by one blank line (`\n\n`). No markup. |
| id | no | stable slug or uuid |
| ageFit | no | `older` (the older girl), `younger` (the younger girl), `both` |
| minutes | no | integer, read-aloud at 130 wpm, rounded up |
| wordCount | no | integer |
| language | no | `en`, `fr`, `en+fr` |
| theme | no | array of `animals`, `machines`, `winter`, `bedtime`, `funny`, `family`, `adventure`, `other` |
| scary | no | `none`, `mild`, `skip-bedtime` |
| scaryNote | no | why it got that rating |
| readingLevel | no | `simple`, `medium` |
| summary | no | one line |
| textFr | no | French version when language is `en+fr`, same paragraph rule |
| source | no | e.g. "Public domain, retold", "Own story" |
| author | no | e.g. "Aesop", "David A. Miller" |
| series | no | series name, e.g. "The Sock Eaters" |
| order | no | integer, position in the series |
| rights | no | `pd` (public domain), `link` (copyrighted: text not bundled), `own` (his own story) |
| link | no | URL where the story can be read, for `link` stories |

Rules: importers ignore unknown fields; missing optional fields mean "unknown". The recorder also accepts a bare `{title, text}` object or an array of them, for hand-made files.

Delivery: Story Finder's share sheet sends `<Title>.story.txt` typed text/plain with the same JSON inside (Chrome's Web Share does not allow .json); its plain download stays `<Title>.story.json`. Dad Records registers as a Web Share Target accepting text/plain and .json files (and shared text), and also has a file-picker import and a paste box.
