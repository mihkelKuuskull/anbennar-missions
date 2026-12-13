# EU4 Mission Tree Viewer

A mission tree viewer for Europa Universalis IV mods, inspired by [mati-k/EMV](https://github.com/mati-k/EMV) but focused on one job:
showing mission trees with **requirements and rewards written in plain English** instead of raw script.

## Download and run
1. Download `EU4-Mission-Tree-Viewer.exe` from the [Releases](../../releases) page. It's a single file; nothing to install.
2. Run it. EU4 is found automatically through Steam.
3. Click **Mod folder…** and pick the mod's root folder (the one containing `missions` and `localisation`).
   Folders are remembered for next time.

The exe is not code-signed, so Windows may show "Windows protected your PC" the first time:
click **More info → Run anyway**. On PCs with Smart App Control turned on, a new version can be blocked
until Microsoft has seen enough downloads of it.

Needs Windows 10 or 11 (it uses the Edge WebView2 runtime that ships with Windows).

## Using it
Pick a **file** or a **country** on the left. Hover a mission for its description, requirements and rewards.
Hover the small corner icons for just requirements or just rewards. Click a mission to pin details on the right,
highlight what it needs (gold) and what it unlocks (green), and jump between linked missions.

- Triggers and effects become sentences: "Army size as % of force limit is at least 80%", "Every province in Beepeck area: we gain a permanent claim".
- Scripted triggers/effects are expanded with their arguments, so their custom tooltips show like in game.
- Modifier rewards list their actual bonuses ("Local Autonomy: -5%") from `common/event_modifiers`.
- Events show their title, provinces and countries show their names, `custom_tooltip`s show their text.
- Country view: every series whose `potential` names a tag, gathered across all files.
- Country header (Anbennar): the nation's race (from its starting primary culture), the magic schools the missions ask for (highest mastery needed, e.g. Legendary), and whether the tree unlocks or needs artificery. Hover a chip to see which missions.
- Search across files, countries and mission titles (press `/`).
- Options: show hidden effects, show the original script, mark scripted lines. Export the tree as PNG.
- Respects the mod's `replace_path` (e.g. Anbennar replaces vanilla missions and events).

## Making a release
The exe is built on GitHub (`.github/workflows/build.yml`), so nothing needs to compile on your PC.
- Every push to `main` builds the exe; download it from the run's **Artifacts** to test.
- To publish a version, bump `version` in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, then push a tag:
  ```
  git tag v1.0.1
  git push origin v1.0.1
  ```
  The workflow attaches `EU4-Mission-Tree-Viewer.exe` to a new release.

## Code
It's a [Tauri](https://tauri.app) app: a small Rust program (`src-tauri/`) that shows the screen in `web/`
(a [Svelte](https://svelte.dev) app built with [Vite](https://vite.dev)) in a window and gives it access to the folders you pick.
- `web/src/App.svelte`: the window: folder bar, wiring between the parts
- `web/src/Sidebar.svelte`, `TreeView.svelte`, `Details.svelte`, `Tooltip.svelte`: country list, mission tree, details panel, hover tooltip
- `web/src/lib/parser.ts`: Paradox script parser
- `web/src/lib/describe/`: script → English. `walk.ts` hands each node to the handlers in `handlers/`; simple keys are in `tables/`, block-shaped ones in `special/`
- `web/src/lib/localisation/`: loads the English text and formats it; `names.ts` finds what the game calls a script key
- `web/src/lib/data/`: loads the game and mod files. `index.ts` runs the loaders in `loaders/` and `missions/` into the `Data` store; `event-targets.ts` finds who saves each global event target
- `web/src/lib/missions.ts`: country index, required/unlocked missions, tooltip text
- `web/src/lib/img/images.ts`, `img/textures.ts`, `img/sprites.ts`: DDS/TGA decoding, textures and sprites as canvases, sprites as image URLs
- `web/src/lib/fs.ts`: asks the Rust side to list and read files
- `src-tauri/src/main.rs`: desktop shell (file access, folder dialog, finding EU4 through Steam)

### Building on your PC
Needs [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) (LTS).
```
npm install
npm run build
cd src-tauri
cargo build --release
```
`npm run build` writes the frontend to `dist/`, which `cargo build` puts inside the exe.
The frontend is TypeScript; `npm run check` type-checks it (Vite's build only strips the types).

While working on the UI, run the Vite dev server and an app that loads from it, so changes show up without rebuilding:
```
npm run dev
cd src-tauri
cargo run --no-default-features
```
Rollup is swapped for its WebAssembly build (`overrides` in `package.json`) because Windows Smart App Control
blocks the unsigned native one.
