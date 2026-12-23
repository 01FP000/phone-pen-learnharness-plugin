# Phone Pen for LearnHarness

[![Version](https://img.shields.io/badge/version-1.0.0-blue)](https://github.com/01FP000/phone-pen-learnharness-plugin/releases/latest)
[![LearnHarness](https://img.shields.io/badge/LearnHarness-Plugin%20API%20v1-6366f1)](https://github.com/amosblomqvist/learnharness)
[![Network](https://img.shields.io/badge/network-local%20Wi--Fi%20only-22c55e)](#privacy)
[![License](https://img.shields.io/badge/license-AGPL--3.0--only-red)](LICENSE)

**Draw your answer on your phone instead of the trackpad.** Press *Draw with your phone*, scan a QR code with the phone's camera, sketch in the phone's browser, and the drawing is attached to your next LearnHarness submission as a PNG.

No account. No API key. No internet. No session limits. No cost. The phone talks only to your computer over your own Wi-Fi.

**[Download v1.0.0](https://github.com/01FP000/phone-pen-learnharness-plugin/releases/latest)** - **[Changelog](CHANGELOG.md)** - **[Third-party notices](THIRD-PARTY.md)** - **[License](LICENSE)**

> **Maintenance policy:** this repository is read-only. The maintainer updates it when and how they choose; issues are disabled and pull requests are not accepted. If you want to modify Phone Pen, **fork this repository** - see [Modifying Phone Pen](#modifying-phone-pen).

---

## Highlights

- **Nothing to install on the phone.** The QR code opens a self-contained web page served by LearnHarness on your computer.
- **Nothing to sign up for.** No account, no API key, no credentials file, no usage cap, no paid session.
- **Live preview.** While you draw, a small JPEG of the board appears in the side panel on the computer.
- **One tap to send.** *Insert drawing* clears the phone board and puts a crisp 1600 x 1200 PNG under **Ready to send**; up to four drawings can wait and each can be removed before sending.
- **Attached to the next answer.** Waiting drawings are added as PNG images to the next message, working or written answer you submit. Your text and choices are passed through unchanged.
- **Private by construction.** No external service, no DNS lookup, no STUN/TURN, no telemetry, no files written by the plugin.

## How it works

```mermaid
flowchart LR
    P["Phone browser<br/>phone.html"] -- "same Wi-Fi:<br/>hello, live preview, PNG" --> S["Local HTTP server<br/>inside LearnHarness"]
    S --> Q["Side panel:<br/>QR code, status, live preview, Ready to send"]
    Q -- "next submission" --> L["LearnHarness answer<br/>with PNG attached"]
```

1. Open a lesson (teaching) or practice session and press **Draw with your phone** in the top bar. The Phone Pen side panel opens.
2. Scan the QR code with the phone's camera (or use **Copy link** and paste it in the phone's browser). The phone and the computer must be on the same Wi-Fi.
3. Sketch on the phone with **Pen** or **Eraser**; **Undo** and **Clear** fix mistakes. The panel shows the board live.
4. Press **Insert drawing** on the phone. The drawing appears under **Ready to send** in the panel, and the top-bar button shows how many drawings are waiting (up to four).
5. Send your answer as usual. The drawings are attached as PNG images. A failed or cancelled submission keeps them for the next try.

**New code** closes the current session and shows a fresh QR code. Closing the panel ends the session; the phone then shows "Session ended".

## Install

Phone Pen needs **LearnHarness 0.9.3 or newer** (plugin API version 1). The plugin id is `phone-pen`.

### From the catalog

Open **Settings -> Community plugins** in LearnHarness, make sure Restricted mode is off, and use **Browse** to find **Phone Pen**. Install it, enable it, and restart LearnHarness when asked. The app downloads the release ZIP from this repository, verifies its SHA-256 and leaves new plugins disabled until you enable them.

The public catalog is generated from public GitHub repositories that carry the **`learnharness-plugin`** topic. A new listing appears in Browse after the catalog's daily discovery has checked the release and a maintainer has approved it; there is no form to fill in.

### From the release ZIP (manual)

1. Download `phone-pen-1.0.0.zip` from the [Releases page](https://github.com/01FP000/phone-pen-learnharness-plugin/releases).
2. Extract the ZIP so that `manifest.json`, `main.js`, `backend.cjs`, `styles.css` and the `assets/` folder sit in `<plugins>/phone-pen/dist/` (the folder name must be `phone-pen`; the ZIP already holds the contents of `dist/`, with no extra wrapper).
3. Refresh the plugin list, enable Phone Pen, and restart LearnHarness if it was already open.

`<plugins>` is the plugins directory shown in **Settings -> Community plugins**.

### From source

```sh
git clone https://github.com/01FP000/phone-pen-learnharness-plugin.git "<plugins>/phone-pen"
cd "<plugins>/phone-pen"
npm ci                 # the type-only LearnHarness SDK is included in .sdk/
npm run build          # writes dist/ only
```

Refresh the plugin list in LearnHarness and enable Phone Pen. Restart LearnHarness after changing already-loaded code. `npm run pack` stages `../phone-pen-1.0.0/phone-pen/dist` if you prefer copying the package layout by hand.

### Updating from the older hosted version

Version 0.1.x was a client of the hosted RemoteDraw service (account + API key) and used the plugin id `remotedraw-phone-pen`. It is a different plugin:

- Disable or uninstall the old Phone Pen (`remotedraw-phone-pen`) in **Settings -> Community plugins** and delete its folder `<plugins>/remotedraw-phone-pen/` if present (including any `data/credentials.json`).
- Install `phone-pen` as above. Nothing connects to RemoteDraw any more; you can revoke the old API key there.

### Update and remove

- **Update:** replace the contents of `<plugins>/phone-pen/dist/` with the new release and restart LearnHarness. Phone Pen keeps no data folder, so nothing needs to be preserved.
- **Remove:** disable Phone Pen, then delete `<plugins>/phone-pen/`. Nothing else on the computer is changed.

## Privacy

| Area | What Phone Pen does |
| --- | --- |
| Files | Reads one file: `dist/assets/phone.html`, loaded once when the local server starts. Writes nothing - no settings, no credentials, no logs, no cache. |
| Network | A small HTTP server inside the LearnHarness backend listens on `0.0.0.0` on a random ephemeral port (and answers on loopback). It makes no outbound requests. |
| Phone page | A single self-contained HTML file (inline CSS, JavaScript and SVG icons). It loads no external scripts, fonts, styles or images and talks only to the computer that served it. |
| Drawing delivery | The QR code carries `http://<computer LAN IPv4>:<port>/?s=<random 128-bit session id>`. Only a device on the same local network that has that link can send drawings while the session is active. |
| Your course data | Phone Pen does not read, store or send your text, transcripts or learning records. It only adds PNG images to a submission you send. After sending, the image is part of that LearnHarness submission like any other attached image. |
| LearnHarness registrations | One top-bar action ("Draw with your phone", in teaching and practice sessions; no default shortcut), one side panel ("Phone Pen"), one settings page (explanation only), one submission interceptor (id `phone-drawing`), and three backend handlers: `session-open`, `session-poll`, `session-close`. |
| Agents, prompts, models, telemetry | None. Phone Pen registers no agent tools and makes no model calls, no logs, no analytics and no crash reporting. |

**How the local connection works, briefly:** the backend serves `assets/phone.html` over HTTP/1.1 on the local network and keeps sessions in memory. The phone page calls `/api/session/<id>/hello`, `/preview` (JPEG, at most 512 KiB), `/image` (PNG, at most 8 MiB, 24 per session), `/leave` and `/status`. The panel long-polls the backend (`session-poll`, up to 20 s per request), which wakes immediately when the phone connects, draws or sends. The computer address is the interface the operating system routes through, skipping virtual switches (Hyper-V, WSL, Bluetooth) and link-local addresses. There is no WebRTC, STUN, TURN or WebCrypto dependency, so plain `http://192.168.x.x` links work in any modern browser.

## Limits and good to know

- Same Wi-Fi/LAN for the phone and the computer. Guest networks with client isolation will block the connection.
- On Windows, allow LearnHarness through the firewall on **Private** networks when asked; the **Public** profile may block incoming connections.
- At most 4 waiting drawings per LearnHarness session, at most 24 drawings per phone session, PNG up to 8 MiB (the phone exports 1600 x 1200, black ink on white).
- A drawing alone can be sent as a message, as working, or as a written answer. For a multiple-choice question you still choose an option; the drawing is then attached to that answer. Waiting drawings are also attached when you submit a plugin question or problem answer in that session.
- Your AI model must accept images; LearnHarness refuses an image submission for a text-only model and keeps your input.
- A phone session lives up to 4 hours from the moment its code is shown, unless you close the panel or press **New code** first. The phone link is the only key to a session: anyone on the same network who has it could send drawings while the session is active.
- The phone needs a current mobile browser (Pointer Events, Canvas, `fetch`, `canvas.toBlob`). Desktop browsers work too.
- Not a signature tool: a drawing made with Phone Pen is not a verified or legally binding electronic signature.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| The phone page says "Looking for your computer..." | Both devices must be on the same Wi-Fi. Allow LearnHarness on Private networks in Windows Firewall. Some routers isolate wireless clients from each other. |
| The QR code does not open | Press **Copy link** in the panel and paste the link into the phone's browser. The link starts with `http://192.168.` (or `10.` / `172.`); it only works on your local network. |
| "Phone Pen could not start its local connection" | Another security tool may block the app from listening on the local network; allow LearnHarness on Private networks and press **Try again**. |
| The QR code is missing in the panel | Press **Show QR code** (or **New code**). The phone page is part of the package: if Phone Pen reports that it is missing, reinstall the plugin and restart LearnHarness. |
| The phone shows "Session ended" | The panel was closed, **New code** was pressed, or the 4-hour session expired. Scan the new QR code. |

## What Phone Pen does not do

- It does not send anything to the internet or to any RemoteDraw service.
- It does not store your drawings beyond the current LearnHarness window (waiting drawings live in window memory; delivered images live in the local server session).
- It does not modify, replace or inspect your text, selected options, confidence or other plugins' answer data.

## Development

```sh
npm run typecheck   # TypeScript against the SDK types in .sdk/
npm test            # 42 unit tests (tsx + node:test); no network, no browser
npm run build       # writes dist/ only; refuses symlinked dist and stray files
npm run pack        # stages ../phone-pen-1.0.0/phone-pen/dist
npm run release     # build + phone-pen-1.0.0.zip + preflight of the exact archive
```

- The build bundles `src/main.ts` (frontend, ES module) and `src/backend.ts` (backend, CommonJS), extracts the phone page from `src/phone-page.ts` into `dist/assets/phone.html` unchanged, copies the license texts into `dist/assets/licenses/`, and fails if a bundle input comes from outside `src/` and `node_modules/` or if a bundle mentions the old hosted service. Copied text files are written with LF endings, so `npm run release` produces the same ZIP and SHA-256 on every platform.
- `npm run release` checks the archive exactly as the catalog does: single-volume ZIP, `dist/` contents at the ZIP root, stored or deflated, portable ASCII names, no duplicate or case-colliding paths, size limits, CRC and sizes, manifest identity, declared entries, no stray or private files.
- The repository includes the type-only LearnHarness SDK (`learnharness-plugin-api` 1.0.0) in `.sdk/`, so a fresh clone typechecks and tests without a LearnHarness checkout. `.sdk/`, `src/`, `tests/` and `scripts/` are development-only and never enter `dist/` or the release ZIP.
- `package-lock.json` lists build and test tooling (esbuild, TypeScript, tsx, type definitions) that is not shipped. `THIRD-PARTY.md` lists what is shipped: only `qrcode` and its dependency `dijkstrajs` (both MIT), bundled into `main.js`.

Tests (`tests/*.test.ts`):

| File | Covers |
| --- | --- |
| `panel.test.ts` | The side panel in a simulated DOM: auto-start, QR code and link, status, live preview, Ready to send and Remove, fifth-drawing alert, New code, ended view, closing the panel, outside a session, failed start with Try again. |
| `phone-server.test.ts` | LAN address choice (real Wi-Fi over virtual/link-local), the page having no external resources, the full HTTP session flow (hello, preview, image, leave, status), long-poll wake-up, refusal of bad or oversized requests, limits, missing page, port release. |
| `backend.test.ts` | Opening and closing sessions through the backend handlers, delivering a drawing, no files written, missing page, malformed requests, disabling the plugin. |
| `pending.test.ts` | Base64, storing drawings as PNG blocks, refusing non-PNG/oversized/fifth drawings, remove, clearance on acceptance. |
| `submission.test.ts` | Attaching waiting drawings to text, thinking, answer, plugin-question and plugin-problem submissions; clearing only on acceptance; readiness rules; session isolation; cancelled attempts; acceptance after disabling. |

### Publishing a release (maintainer)

1. Bump `version` in `manifest.json`, `package.json` and `package-lock.json`, update `CHANGELOG.md`, commit.
2. `npm run release` writes `phone-pen-<version>.zip` and prints its SHA-256. The ZIP is reproducible from the tagged commit (LF-normalized inputs).
3. Publish it as a GitHub Release, not a draft or prerelease, with the tag matching the version (`v1.0.0`) and **one** uploaded asset, the ZIP:

   ```sh
   git tag v1.0.0
   git push origin main v1.0.0
   gh release create v1.0.0 phone-pen-1.0.0.zip --title "Phone Pen 1.0.0" --notes-file CHANGELOG.md
   ```

4. Keep the `learnharness-plugin` topic on the repository and keep `README.md` at the tagged commit. Later versions keep the same repository and plugin id; keep older tags and assets unchanged so the catalog can verify them.

## Modifying Phone Pen

This repository is not open to contributions: issues are disabled, pull requests are not accepted, and the maintainer updates the code when they decide to. If you want different behaviour, a different UI or your own version:

1. **Fork** the repository on GitHub.
2. Make your changes in your fork.
3. Build it with `npm ci && npm run build` and install it into LearnHarness as described under [From source](#from-source).
4. Keep the `phone-pen` plugin id if you want LearnHarness to treat your build as the same plugin, or change `id` in `manifest.json` (and the folder name) to ship it as a separate plugin.

## What has and has not been tested

This release was checked with the 42 unit tests above, the release-ZIP preflight, a reproducible build from a fresh clone, and a headless-browser end-to-end run of the real phone page, backend and side panel (connection, live preview in under half a second, a 1600 x 1200 PNG delivered in a few tens of milliseconds, tray, remove, New code, session end, no external requests). Real phones, cameras, mobile browsers and home routers vary; they were not part of those checks. If scanning or connecting fails, start with the [Troubleshooting](#troubleshooting) table.

## License

Phone Pen is licensed under the GNU Affero General Public License, version 3 only (`LICENSE`). Third-party components and their licenses are listed in `THIRD-PARTY.md`; the license texts are also shipped in `dist/assets/licenses/`.
