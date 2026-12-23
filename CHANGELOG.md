# Changelog

## 1.0.0 - 2026-12-23

Phone Pen is now completely local. Nothing to sign up for, no API key, no paid sessions, no internet connection.

### Changed

- The phone talks to a small HTTP server that the plugin runs itself inside LearnHarness on the local network. The QR code carries `http://<LAN IPv4>:<port>/?s=<random 128-bit session id>`; drawings go straight from the phone to the computer over the same Wi-Fi.
- The phone page (`assets/phone.html`) is bundled and self-contained: no external scripts, fonts, styles or requests.
- The side panel renders the QR code locally, shows the link with a **Copy link** button, the phone connection status, a live preview of the board while drawing, the **Ready to send** tray and **New code**.
- **Insert drawing** on the phone clears the phone board and queues a 1600 x 1200 PNG for the next submission (up to 4 queued, each removable).
- Closing the panel ends the session; the phone shows "Session ended".
- The LAN address is chosen from the interface the operating system routes through, skipping virtual switches (Hyper-V, WSL, Bluetooth) and link-local addresses.
- The manifest id is `phone-pen` (the old hosted version used `remotedraw-phone-pen`). The two are separate plugins and share no data.
- The release ZIP is built from `dist/` contents at its root with LF-normalized text, so it is byte-for-byte reproducible from a fresh clone on any platform.

### Removed

- RemoteDraw account linking, API keys, `credentials.json`, usage caps and the hosted service entirely.
- The bundled RemoteDraw web components; the only runtime dependency is `qrcode` (MIT), with its dependency `dijkstrajs` (MIT).

### Compatibility

- LearnHarness 0.9.3 or newer, plugin API version 1.
- Phone and computer on the same Wi-Fi/LAN; any modern mobile browser (Pointer Events, Canvas, `fetch`).
- Verified with 42 unit tests, a release-ZIP preflight, a fresh-clone build and a headless-browser end-to-end run of the real phone page, backend and side panel. Real phones and home routers vary; allow LearnHarness through the firewall on **Private** networks.

## 0.1.0 - 2026-12-19

- First public release. Phone Pen was a client of the hosted RemoteDraw service; drawing on the phone required a RemoteDraw account and API key. Superseded by 1.0.0.
