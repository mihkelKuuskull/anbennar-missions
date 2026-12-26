# Developing Anbennar Mission Viewer

A [Tauri 2](https://tauri.app) desktop app: a small Rust program (`src-tauri/`) opens a window that shows the frontend in `web/`,
a [Svelte 5](https://svelte.dev) + TypeScript app built with [Vite](https://vite.dev).
The Rust side only reads files from the folders the user picks, opens the folder dialog and finds EU4 through Steam;
all parsing and rendering happens in the frontend.

Inspired by [mati-k/EMV](https://github.com/mati-k/EMV).

## Project structure
```
src-tauri/                 Rust desktop shell
  src/main.rs              file access, folder dialog, finding EU4 through Steam
  tauri.conf.json          window, app name, version, dev URL
  Cargo.toml               Rust dependencies, version
web/                       frontend (Vite root)
  index.html
  src/
    main.ts                entry point
    App.svelte             the window: folder bar, wiring between the parts
    components/            Sidebar (country/file list), TreeView (mission tree),
                           Details (pinned panel), EventWindow (an event, opened
                           from Details), MapView (start page map), MapWindow
                           (places lit up on the map, opened from Details),
                           MissionMap (every province its missions want taken,
                           opened from the country header),
                           MapCanvas (the zoomable map they all use), Tooltip (hover), Sprite
    styles/                global and describe (script → English) styles
    lib/
      parser.ts            Paradox script parser
      fs.ts                asks the Rust side to list and read files
      missions.ts          country index, required/unlocked missions, tooltip text
      mission-provinces.ts which provinces a mission wants taken
      data/                loads game and mod files into the Data store
        index.ts           runs the loaders below
        loaders/           cultures, events, governments, history, localisation, map, scripted, sprites
        missions/          mission file loading, parsing, tag origins
        event-detail.ts    reads a whole event (text, picture, options) when it's opened
        political-map.ts   the political map at the start, drawn from the map files
        map-highlight.ts   the provinces a place link names, and the layer that lights them up
        event-targets.ts   finds who saves each global event target
      describe/            script → English
        walk.ts            hands each node to a handler
        handlers/          control flow, scopes, iterators, logic, scripted, tooltips…
        tables/            simple keys (effects, triggers, scopes)
        special/           block-shaped effects, triggers, variables
      localisation/        loads the English text and formats it; names.ts finds what the game calls a key
      img/                 DDS/TGA decoding, textures and sprites as canvases / image URLs
.github/workflows/build.yml   CI: type-check, lint, build the exe, publish releases
```

## Requirements
- [Node.js](https://nodejs.org) (LTS)
- [Rust](https://rustup.rs) (stable), only needed to run or build the desktop app
- Windows 10/11 (uses the Edge WebView2 runtime)
- EU4 installed through Steam, plus a mod folder to point it at (e.g. Anbennar)

## Run locally
```powershell
npm install
```

Start the Vite dev server (http://localhost:5173, with hot reload):
```powershell
npm run dev
```

In a second terminal, start the desktop app pointed at that dev server:
```powershell
cd src-tauri; cargo run --no-default-features
```
`--no-default-features` turns off the embedded frontend so the app loads from `localhost:5173`; UI changes show up without rebuilding Rust.
Only re-run `cargo run` when you change `src-tauri/`.

The page at `localhost:5173` alone won't load game files in a normal browser, because file access goes through Tauri.

## Checks
```powershell
npm run check
```
```powershell
npm run lint
```
`check` type-checks with svelte-check (Vite's build only strips types); `lint` runs ESLint (`npm run lint:fix` fixes what it can). CI runs both.

## Build the exe locally
```powershell
npm run build
```
```powershell
cd src-tauri; cargo build --release
```
`npm run build` writes the frontend to `dist/`, which `cargo build` embeds into `src-tauri/target/release/anbennar-mission-viewer.exe`. No separate Tauri CLI is needed.

## Releases
GitHub Actions builds the exe on every push to `main` and every pull request; download it from the run's **Artifacts** to test.

To publish a version, bump `version` in both `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, commit, then push a tag:
```powershell
git tag v1.5.1
```
```powershell
git push origin v1.5.1
```
The workflow attaches `anbennar-mission-viewer.exe` to a new release on the Releases page.

## Notes
- Rollup is swapped for its WebAssembly build (`overrides` in `package.json`) because Windows Smart App Control blocks the unsigned native one.
- The exe isn't code-signed, so Windows SmartScreen warns on first run.
- `web/_real-test.html` loads the app in a plain browser with a fake Tauri bridge that reads files from a local file server on `127.0.0.1:5199` (not included in the repo).
