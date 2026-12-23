# Phone Pen for LearnHarness

Draw an answer on your phone instead of with the mouse or trackpad. Phone Pen works entirely on your own computer and Wi-Fi: no account, no API key, no hosted service, no session limits and no cost.

## How it works

1. In a lesson (teaching) or practice session, press **Draw with your phone** in the top bar. The Phone Pen side panel opens and starts a phone session. If no QR code is showing yet (for example after a failed start), press **Show QR code** in the panel.
2. Scan the QR code with your phone's camera. The phone opens an ordinary web page served by LearnHarness on your computer; there is no app to install. The link is printed under the code as well; **Copy link** puts it on the clipboard so you can open it in the phone's browser if the camera cannot scan. **New code** replaces the current code with a fresh session.
3. Sketch on the phone with Pen or Eraser, using Undo and Clear as needed. While you draw, a small live preview (JPEG) of the board appears in the panel under the QR code ("Live from the phone").
4. Press **Insert drawing** on the phone. The board on the phone is cleared, and the drawing appears in the panel under **Ready to send** and in the top-bar button, which shows how many drawings are waiting (for example "Draw with your phone (1 ready)"). Up to 4 drawings can wait at once; **Remove** deletes one that you do not want to send.
5. Send your message, working or written answer as usual. The waiting drawings are attached to it as PNG images. Until a submission is accepted by LearnHarness, the drawings stay under Ready to send; a failed or cancelled submission keeps them for the next try.

Phone Pen only adds images to the submission you already send. Your text, selected options, confidence and any other plugin's answer data are passed through unchanged.

## Nothing to set up

- No account, no sign-up, no API key, no internet connection, no paid sessions and no usage limits. Phone Pen itself is free.
- **Settings → Phone Pen** has nothing to configure. The settings page only explains how the phone reaches the computer and what leaves it.
- The one thing the computer may ask: if Windows shows a firewall prompt, allow LearnHarness on **Private networks**.

## How the local connection works

- The Phone Pen backend (Node.js, inside LearnHarness) runs a small HTTP server on `0.0.0.0` (all interfaces) on a random ephemeral port, and serves the bundled static page `phone.html` that ships with the plugin.
- The QR code encodes `http://<LAN IPv4>:<port>/?s=<session id>`. The session id is 32 hex characters (128 random bits) and is generated fresh for every session.
- The LAN address is chosen from the computer's non-internal IPv4 addresses. Phone Pen first asks the operating system which interface it routes through by default (a UDP `connect`, which sends no packet); if that is a private address it is used. Otherwise it falls back to the best-scored adapter. Link-local (`169.254.x.x`) and loopback addresses are never offered, and virtual adapters (Hyper-V, WSL, VirtualBox, VMware, Bluetooth, Docker, VPN tunnels and similar) score low so a real Wi-Fi or Ethernet adapter wins. If no LAN address exists at all, the QR code points to `127.0.0.1` and the panel warns that the code only works on the computer itself.
- The phone page only talks to the computer it was loaded from, using these endpoints:
  - `POST /api/session/<id>/hello` - the page introduces itself (a short device name such as "iPhone" or "Android phone"); the session becomes connected.
  - `POST /api/session/<id>/preview` - a small live preview, JPEG (or PNG), at most 512 KiB.
  - `POST /api/session/<id>/image` - the drawing as PNG, at most 8 MiB, at most 24 drawings per session.
  - `POST /api/session/<id>/leave` - sent when the phone page is hidden or closed; the session becomes disconnected until the phone comes back.
  - `GET /api/session/<id>/status` - the phone checks every few seconds whether the session still exists.
- The panel long-polls `session-poll` on the backend, which answers as soon as something changes (phone connected, preview updated, drawing inserted) or after at most 20 seconds (the panel asks for 15). A request for an unknown or closed session answers with status "ended", and malformed ids or requests are refused.
- A session lives up to 4 hours from the moment its code is shown. **Closing the panel ends it**, and the phone then shows "Session ended". **New code** closes the previous session and starts a new one. Drawings already under Ready to send stay there when a session ends.
- The session id in the QR link is the only thing that grants access. Anyone on the same LAN who has the link (for example by scanning the code) could send drawings while the session is active, so show the code only when you are ready to draw.

## Requirements

- LearnHarness 0.9.3 or newer.
- The phone and the computer on the same Wi-Fi or local network.
- Windows firewall: allow LearnHarness on **Private** networks. With the Public profile, Windows may block incoming connections from the phone to the local server.
- No STUN, TURN or relay server is needed: it is plain HTTP on the local network.
- The phone needs a modern browser with Pointer Events, `fetch`, Canvas 2D and `canvas.toBlob`. The page works on a plain `http://` address (for example `http://192.168.1.20:52341`) because it does not use `crypto.subtle`.

## What stays local, and what leaves the computer

- Nothing is sent to any external service. There is no sign-up, no key to paste and no analytics. The QR is drawn locally.
- Drawings are kept only in memory: waiting drawings in the LearnHarness window, and delivered images and the latest preview in the backend session on the computer. Phone Pen never writes a drawing, a setting or a credential file to disk.
- The phone sends its drawing directly to the computer across your local network over plain HTTP (it adds no TLS of its own), so it relies on your Wi-Fi's own security. Use it on a home or otherwise trusted network, not on public Wi-Fi.
- The live preview stays on the computer as well; the phone replaces it with each new preview and the panel hides it when a drawing arrives.
- After you send a submission, the image becomes part of your LearnHarness session like any other attached image and goes to the AI model that session uses (and wherever LearnHarness sends session content). Waiting drawings that you never send are discarded when the window is reloaded, LearnHarness restarts, or you press Remove.

## Limits and things to know

- One phone session at a time per panel. A QR link can be opened on more than one device, and each of them could send drawings to that session while it is active; the drawing board is not shared between devices.
- Drawings live in window memory until they are sent or removed. Reloading the window or restarting LearnHarness discards drawings that were not sent yet.
- Up to 4 waiting drawings per LearnHarness session, up to 24 drawings per phone session, and a drawing PNG up to 8 MiB (the page exports a 1600 x 1200 PNG with black ink on white).
- A drawing alone can be sent as a message, as working, or as a written (text) answer. For a multiple-choice question you still have to choose an option; the drawing is then attached to that answer. Drawings waiting in a session are also attached when you submit a plugin question or problem answer in that session.
- Your AI model must accept images. LearnHarness refuses an image submission for a text-only model and keeps your input.
- Not a signature tool. A drawing made with Phone Pen is not a verified or legally binding electronic signature.

## Install

Plugins are trusted local code: install only what you trust. The plugin id is `phone-pen`.

**From the catalog (easiest):** in LearnHarness open **Settings → Community plugins**, make sure Restricted mode is off, and use **Browse** to find **Phone Pen** (`phone-pen`). Install it, then enable it and restart LearnHarness when asked. The app downloads the release ZIP from this repository, verifies it and leaves new plugins disabled until you enable them. If Phone Pen does not show up in Browse yet, see [Publishing a release](#publishing-a-release): new listings wait for the catalog maintainers to review the release.

**From the release ZIP (manual):** download `phone-pen-0.2.0.zip` from the [Releases page](https://github.com/01FP000/phone-pen-learnharness-plugin/releases) and put the files at the ZIP root into `<plugins>/phone-pen/dist/`, with `manifest.json` directly inside `dist/` (no extra `dist/` wrapper: the ZIP already holds the built `dist/` contents). `<plugins>` is the plugins directory shown in **Settings → Community plugins**; the folder name must be `phone-pen`. Refresh the list, enable the plugin and restart LearnHarness if it was already open.

**From source** (clone into the plugin folder so LearnHarness can load the build directly):

```sh
git clone https://github.com/01FP000/phone-pen-learnharness-plugin.git "<plugins>/phone-pen"
cd "<plugins>/phone-pen"
npm ci                   # the type-only SDK is included in .sdk/
npm run build            # writes dist/ only
```

`npm run build` produces `dist/` with `main.js`, `backend.cjs`, `styles.css`, `manifest.json`, `README.md`, `THIRD-PARTY.md`, `LICENSE` and `assets/` (`assets/phone.html` served to the phone and `assets/licenses/`). In the LearnHarness list, refresh and enable the plugin; restart LearnHarness after changing already-loaded code. `npm run pack` stages `../phone-pen-0.2.0/phone-pen/dist` if you prefer copying the package layout by hand.

### Updating from the older hosted version

The manifest id changed from `remotedraw-phone-pen` (version 0.1.x, which used a RemoteDraw account and API key) to `phone-pen`. The two are separate plugins:

- Disable or uninstall the old Phone Pen (id `remotedraw-phone-pen`) in **Settings → Community plugins**.
- Delete the old plugin folder `<plugins>/remotedraw-phone-pen/` if it is still there. If it contains a `data/` folder with `data/credentials.json` from the previous version, that folder goes with it: Phone Pen no longer reads or writes any credentials file. You can also revoke the old API key at RemoteDraw, since nothing uses it any more.
- Install `phone-pen` as described above and restart LearnHarness.

### Update and remove

- **Update:** replace the contents of `<plugins>/phone-pen/dist/` with the new release and restart LearnHarness. There is no data folder to keep: Phone Pen writes nothing.
- **Remove:** disable Phone Pen in **Settings → Community plugins**, then delete `<plugins>/phone-pen/`. Nothing else on the computer is changed by Phone Pen.

## What Phone Pen does on your computer

| Area | What Phone Pen does |
| --- | --- |
| Files | Reads one file: `dist/assets/phone.html`, loaded once when the local server starts. Writes nothing - no settings, no credentials, no logs, no cache. |
| Network | Runs a local HTTP server in the LearnHarness backend, listening on `0.0.0.0` on a random ephemeral port and answering on loopback too. It makes no outbound requests. |
| Phone page | Serves a self-contained `phone.html` (inline CSS, inline JavaScript, inline SVG icons) with no external scripts, fonts, styles or images. The page talks only to the computer that served it. |
| Your lessons and answers | Adds PNG images to a submission you send. It does not read, store or send your text, transcripts or learning records. |
| LearnHarness registrations | One top-bar action ("Draw with your phone", in teaching and practice sessions; unbound by default, a key can be assigned in LearnHarness's keyboard settings), one side panel ("Phone Pen"), one settings page (explanation only), one submission interceptor (id `phone-drawing`). Three backend handlers: `session-open`, `session-poll`, `session-close`. |
| Agents, prompts, models | None. Phone Pen registers no agent tools, changes no prompts and makes no model calls. |
| Logs and telemetry | None. Phone Pen does not log, and has no analytics or crash reporting. |

## Development

```sh
npm run typecheck   # TypeScript against the SDK types in .sdk/
npm test            # unit tests (tsx + node:test), no network and no browser needed
npm run build       # writes dist/ only; refuses symlinked dist and stray files
npm run pack        # stages ../phone-pen-0.2.0/phone-pen/dist
npm run release     # build + phone-pen-0.2.0.zip + preflight of the exact archive
```

The build bundles `src/main.ts` (frontend, ESM) and `src/backend.ts` (backend, CommonJS), extracts the phone page literal from `src/phone-page.ts` into `dist/assets/phone.html` unchanged, copies the license texts into `dist/assets/licenses/`, and fails if any bundle input comes from outside `src/` and `node_modules/` or if a bundle mentions the old hosted service.

The repository ships the type-only LearnHarness plugin SDK (`learnharness-plugin-api` 1.0.0 from the authoring skill) in `.sdk/`, so `npm ci`, `npm run typecheck` and `npm test` work on a fresh clone without a LearnHarness checkout. `.sdk/`, `src/` and `tests/` are development-only and never enter `dist/` or the release ZIP.

### Publishing a release

The public catalog at `learnharness.ai/community-plugins.json` discovers plugins from public GitHub repositories that carry the **`learnharness-plugin`** topic. Each release must be a GitHub Release (not a draft or prerelease) whose tag matches the manifest version (`v0.2.0` or `0.2.0`, one spelling) and whose only uploaded asset is a ZIP of the built `dist/` contents. There is no upload form: the catalog's daily topic discovery selects the release, static checks verify the exact ZIP and manifest, and a maintainer approves the first listing before it appears in Browse.

1. Bump `version` in `manifest.json` and `package.json` (and `package-lock.json`), commit.
2. `npm run release` builds, writes `phone-pen-<version>.zip` (deterministic, `dist/` contents at the ZIP root, license texts under `assets/licenses/`), re-reads the archive and checks its CRCs, sizes, manifest identity, built entries and limits. `*.zip` is gitignored; only the asset is uploaded.
3. Tag and publish:

   ```sh
   git tag v0.2.0
   git push origin main v0.2.0
   gh release create v0.2.0 phone-pen-0.2.0.zip --title "Phone Pen 0.2.0" --notes-file CHANGELOG.md
   ```

4. Keep the `learnharness-plugin` topic on the repository and keep the tagged commit's `README.md` in place. For later versions keep the same repository and plugin id; a newer stable release can usually be listed by the hourly check without another human screen, as long as the earlier tag and ZIP stay unchanged.

`package-lock.json` lists build and test tooling (esbuild, TypeScript, tsx, type definitions) that is not part of the built package. `THIRD-PARTY.md` lists what is.

Tests (`npm test` runs every file in `tests/`):

- `tests/panel.test.ts`: the side panel in a simulated DOM: opening it in a session starts a phone session automatically and shows the QR code, link and waiting status; a connected poll with a preview shows the phone status and the live preview; an inserted drawing goes to Ready to send, hides the preview and can be removed; a fifth drawing is refused with a plain alert while polling continues; New code closes the old session and opens a fresh one; an ended poll switches to the ended view; closing the panel closes the session and stops polling; outside a session nothing starts; a failed start shows a plain alert whose Try again button retries.
- `tests/phone-server.test.ts` (6): LAN address selection prefers the real Wi-Fi adapter over virtual switches and link-local addresses; the phone page is plain text with no external resources and its inline script parses; serving the page and a full session (hello, preview, image, leave, status); a long poll wakes as soon as the phone says hello and closing ends the session; unknown, malformed and over-limit requests are refused without crashing (404, 410, 413, 400, 429, 24-image cap); without `phone.html` the server does not listen and stopping releases the port.
- `tests/backend.test.ts` (3): opening a session with a QR link, delivering a drawing and closing it without writing any file; a missing phone page and malformed requests; disabling stops the server and refuses further calls.
- `tests/pending.test.ts` (5): base64 encoding; storing a drawing as a native PNG image block and notifying listeners; refusing non-PNG, too-large and fifth drawings; removing by id; acceptance clearing exactly the captured drawings once.
- `tests/submission.test.ts` (13): drawings are appended to text, thinking, answer, plugin-question-answer and plugin-problem-submission submissions without touching the learner's values; a waiting drawing is attached to the next submission and cleared only on acceptance; readiness is reported only where a drawing alone is a valid submission (not for selection answers, not for other sessions); sessions stay apart and drawings inserted during an attempt wait for the next one; cancelled attempts are skipped and acceptance after disabling is ignored.

## What has and has not been tested

Unit tests and a headless-browser integration check were run for this version: the local server, the panel with a simulated phone, and a drawing attached to a submission. Real phones in the camera, browser and Wi-Fi combinations people actually use were not part of those checks, and phone browsers and home networks vary; if scanning or connecting fails on your phone, check first that both devices are on the same Wi-Fi, that the firewall allows LearnHarness on Private networks, and that the QR link opens in the phone's browser.

## License

Phone Pen is licensed under the GNU Affero General Public License, version 3 only (`LICENSE`). Third-party components and their licenses are listed in `THIRD-PARTY.md`.
