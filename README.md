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
- Search across files, countries and mission titles (press `/`).
- Options: show hidden effects, show the original script, mark scripted lines. Export the tree as PNG.
- Respects the mod's `replace_path` (e.g. Anbennar replaces vanilla missions and events).

## Without the exe
The viewer is plain HTML/JS in `web/`. Double-click **`Start Viewer.bat`** to run it in your browser:
it serves `web/` and your mod/EU4 folders on `localhost` only (browsers refuse to open folders under `Program Files`
by themselves). Folder choices are saved in `settings.json`.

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
- `web/js/parser.js`: Paradox script parser
- `web/js/describe.js`: script → English
- `web/js/data.js`: loads missions, localisation, sprites, scripted triggers/effects, modifiers, events
- `web/js/images.js`: DDS/TGA decoding
- `web/js/app.js`: UI
- `src-tauri/src/main.rs`: desktop shell (file access, folder dialog, finding EU4 through Steam)
