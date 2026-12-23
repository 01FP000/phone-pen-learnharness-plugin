# Third-party notices

Phone Pen's own source code is licensed under the GNU Affero General Public License, version 3 only (AGPL-3.0-only); the full text is in `LICENSE`. Everything in this package is original code of this project except the two components listed below.

## Components in the built package

| Component | Version | License | Copyright | Where it is used | License text |
| --- | --- | --- | --- | --- | --- |
| `qrcode` | 1.5.4 | MIT | Copyright (c) 2012 Ryan Day | Bundled into `main.js` (the LearnHarness window); renders the session link as a QR code image | `assets/licenses/qrcode-LICENSE` in `dist/`; source copy in `third-party-licenses/qrcode-LICENSE` |
| `dijkstrajs` | 1.0.3 | MIT | Copyright (c) 2008 Wyatt Baldwin | Dependency of `qrcode`, bundled into `main.js` through it | `assets/licenses/dijkstrajs-LICENSE.md` in `dist/` |

The build copies both license texts from the installed packages into `dist/assets/licenses/` and fails if either is missing, so every release package carries them. No other third-party code is shipped. The dev dependencies (esbuild, TypeScript, tsx, `@types/*`) and the type-only LearnHarness plugin SDK in `.sdk/` are used for building, type checking and tests only; none of their code is in `dist/`.

## Phone page

The phone page (`dist/assets/phone.html`) is self-contained and contains no third-party runtime code: its CSS, JavaScript and SVG icons are written for this project and inlined in the single HTML file. It loads no external scripts, fonts, styles or images, and makes no network request other than to the computer that served it.

## Other files

- The manifest names the icon `smartphone`. It is an icon name from LearnHarness's own icon set; the icon is drawn by LearnHarness and is not part of this package.
- There is no other bundled runtime dependency: the earlier hosted version's elements/components are gone, and its license folder was removed with them.
