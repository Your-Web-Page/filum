# Building from source

Filum is a Rust stitch engine compiled to WebAssembly, a React + TypeScript editor, and a [Tauri 2](https://tauri.app) shell for the desktop.

## What you need

- **Rust** (stable) with the WebAssembly target. Install it with [rustup](https://rustup.rs):
  ```bash
  rustup target add wasm32-unknown-unknown
  ```
- **wasm-bindgen-cli 0.2.130**. It must match the `wasm-bindgen` version in `Cargo.lock`:
  ```bash
  cargo install wasm-bindgen-cli --version 0.2.130 --locked
  ```
- **Node.js 20** or newer
- For the **desktop app**, the system libraries Tauri needs ([Tauri prerequisites](https://tauri.app/start/prerequisites/)). For example:
  - Arch / CachyOS: `webkit2gtk-4.1 base-devel openssl libappindicator-gtk3 librsvg`
  - Debian / Ubuntu: `libwebkit2gtk-4.1-dev build-essential libssl-dev libayatana-appindicator3-dev librsvg2-dev`
  - macOS: Xcode command-line tools. Windows: Microsoft C++ Build Tools and WebView2.

## Build and run

```bash
npm install && npm --prefix ui install   # JavaScript dependencies
npm run wasm                             # Rust engine → ui/src/wasm/pkg
npm run dev                              # editor in the browser: http://localhost:1420
npm run desktop:dev                      # desktop app with live reload
npm run desktop:build                    # release build and installers
```

`npm run desktop:build` writes its output to `target/release/`:
- the app itself, `filum-desktop`
- the installers, under `bundle/`. On Linux these are `deb/`, `rpm/` and `appimage/`. To build the AppImage, Tauri downloads `linuxdeploy` the first time.

`npm run build:web` builds the browser version into `ui/dist`, ready for any static web host.

> **npm and install scripts:** recent npm versions block install scripts unless you allow them. Filum builds fine without them. npm will mention esbuild, protobufjs and tesseract.js, but their scripts are optional.

## Signed Windows portable build (CI)

The **Portable (signed)** workflow builds the portable Windows app and refuses to publish it unsigned:

- **Actions ▸ Portable (signed) ▸ Run workflow** builds `Filum.exe`, signs it with your code-signing certificate, verifies the signature with `signtool verify /pa`, checks the copy inside the packed ZIP, and uploads `Filum-<version>-windows-x64-portable.zip` with `SHA256SUMS.txt` to the run.
- A tag such as `v0.3.4` does the same and attaches both files to that GitHub Release. The tag must match the version in `src-tauri/tauri.conf.json`.
- A short preflight job checks the tag and the certificate before anything is built; the build job has no secrets, and the signing job uses the `release` environment (add required reviewers there to approve each signing; private repositories need a plan that supports that rule). The unsigned executable is handed between jobs as an internal artifact and is never published as the portable.

Add these repository secrets under **Settings ▸ Secrets and variables ▸ Actions**:

| Secret | What it is |
|---|---|
| `WINDOWS_CERT_PFX_BASE64` | Your Authenticode code-signing certificate (PFX), base64-encoded |
| `WINDOWS_CERT_PASSWORD` | The PFX password |

Optionally set the repository variable `WINDOWS_CERT_SUBJECT` to text that must appear in the certificate's subject (your company name); a different certificate then fails the run instead of publishing under the wrong name. Set `PORTABLE_ON_DEPLOY` to `true` to build the signed portable with every push to `main` (the Deploy workflow skips it otherwise).

To make the base64 value in PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("filum.pfx")) | Set-Clipboard
```

A missing or unusable certificate fails the preflight before anything is built, and a failed signature stops the run before the ZIP is written. Use an exportable PFX: certificates held on a hardware token cannot be read by the workflow. The ZIP needs Windows 10 or 11 with the WebView2 runtime (Windows 11 includes it). A standard code-signing certificate may still show a SmartScreen warning until the download has reputation; an EV certificate is recognised immediately.

## Tests

```bash
npm test
```

This runs:
- the Rust tests (`cargo test --workspace --exclude filum-desktop`);
- the format and lint checks (`npm run lint`): rustfmt and Prettier (`npm run format` lays the code out), ESLint on the UI with React's rules of hooks, and clippy on the engine, with no warnings allowed;
- the TypeScript type check;
- the UI logic checks (`ui/src/lib/*.test.ts`, including the check that nothing with a non-redistributable licence is bundled);
- the wording check (`scripts/check-wording.mjs`) and the design check (`ui/scripts/check-design.mjs`).

The repository stores text files with LF line endings (`.gitattributes`), and `.editorconfig` tells editors the same.

## Contributing

Pull requests are welcome. A few house rules:

- **Describe behaviour in Filum's own words.** Code comments, UI text and docs say what a feature does ("a light net sewn first under the design"), not which other program has something similar. The wording check in `npm test` flags names of other editors and digitizing programs. Machine and thread brands (for formats, hoops and charts), the projects Filum builds on (Ink/Stitch, pystitch …) and research papers are fine.
- **Keep attributions.** Ported code keeps its attribution headers, and new dependencies show up under Help ▸ Licences (`npm run licenses`).
- **Only bundle what everyone may share.** Content under non-commercial or unknown licences goes into an optional download (`ui/public/downloads/`), not into the app.

## Project layout

| Path | What's in it |
|---|---|
| `crates/core` | The engine: document model, geometry, stitch generators, plan assembly, optimiser, SVG, digitizer, I/O |
| `crates/formats` | Embroidery file readers and writers (std only, so it works in WASM) |
| `crates/wasm` | WebAssembly bindings, used by the editor's Web Worker |
| `crates/cli` | The `filum` [command-line tool](Command-Line.md) |
| `src-tauri` | The Tauri 2 desktop shell (and mobile scaffolding) |
| `ui` | The React + TypeScript editor |
| `ui/public` | Bundled embroidery fonts, thread charts, licences and AI models |
| `assets` | The app icon, and `assets/logo` with the logo's source |
| `docs` | The [implementation plan](../IMPLEMENTATION_PLAN.md), [algorithm research](../ALGORITHMS_RESEARCH.md), the [density model](../density-model.md) and this wiki |

## Refreshing bundled data

```bash
# the Ink/Stitch embroidery fonts: bundled when their licence allows it,
# the rest listed in ui/public/downloads/nc-fonts.json (pinned to the checkout's commit)
git clone --depth 1 https://github.com/inkstitch/embroidery-fonts ../embroidery-fonts
npm run fonts -- ../embroidery-fonts/src

# the licence list shown under Help → Licences
npm run licenses

# Ink/Stitch thread charts, meander tiles and command symbols, and the Embroidery Nerds
# download manifest (ui/public/downloads/embroiderynerd-charts.json); pin with
# INKSTITCH_SHA=<commit> EN_SHA=<commit> to rebuild from the same upstream commits
npm --prefix ui run inkstitch

# the digitizer's AI models (downloaded and cached, not committed; also runs before every build)
npm --prefix ui run models
```

## The logo

The logo is a lower-case "f" drawn as one thread: up the stem, over the hook, back down and round in a loop that makes the crossbar, then into the fabric as a single stitch. It is drawn on the same 24 px grid and stroke rules as the app's icons (`ui/src/icons/stitch.ts`). It's built with Grease Pencil in Blender (tested with 5.3) by `assets/logo/filum_logo.py`. That script is the single source of the logo: it holds the geometry, builds the Blender scene, renders the PNGs and writes the SVGs.

```bash
blender --background --python assets/logo/filum_logo.py
cp assets/logo/filum-icon.svg assets/icon.svg
cp assets/logo/filum-icon.svg ui/public/icon.svg
npx tauri icon assets/logo/filum-icon-1024.png -o src-tauri/icons
```

## The screenshots

The README and wiki screenshots come from `docs/tools/screenshots.mjs`. It drives the dev server with Playwright, so the pictures can be retaken whenever the UI changes:

```bash
npm run dev    # in one terminal
mkdir -p /tmp/shots && (cd /tmp/shots && npm i playwright@1 && npx playwright install chromium)
NODE_PATH=/tmp/shots/node_modules node docs/tools/screenshots.mjs            # all of them
NODE_PATH=/tmp/shots/node_modules node docs/tools/screenshots.mjs export     # just one
```

It needs ImageMagick (`magick`) and `rsvg-convert`. The digitizer shots use the test picture `docs/tools/cactus.svg`.

## Mobile

`npm run android:dev` and `npm run ios:dev` are wired up through Tauri. The mobile projects aren't generated yet, so mobile is experimental.
