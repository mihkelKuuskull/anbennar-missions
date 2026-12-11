// EU4 Mission Tree Viewer: native shell around the web viewer in ../web.
// The webview asks Rust to list/read files inside the folders the user picked.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::ipc::Response;

/// Join a relative path onto root, refusing anything that would escape root.
fn safe_join(root: &str, rel: &str) -> Result<PathBuf, String> {
    let mut out = PathBuf::from(root);
    for component in Path::new(rel).components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            _ => return Err(format!("invalid path: {rel}")),
        }
    }
    Ok(out)
}

fn walk(dir: &Path, base: &Path, recursive: bool, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else { continue };
        let path = entry.path();
        if ft.is_dir() {
            if recursive {
                walk(&path, base, recursive, out);
            }
        } else if let Ok(rel) = path.strip_prefix(base) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

#[tauri::command]
async fn list_files(root: String, dir: String, recursive: bool) -> Result<Vec<String>, String> {
    let base = PathBuf::from(&root);
    let start = safe_join(&root, &dir)?;
    let mut out = Vec::new();
    if start.is_dir() {
        walk(&start, &base, recursive, &mut out);
    }
    Ok(out)
}

#[tauri::command]
async fn read_file(root: String, path: String) -> Result<Response, String> {
    let full_path = safe_join(&root, &path)?;
    fs::read(&full_path).map(Response::new).map_err(|error| error.to_string())
}

#[tauri::command]
async fn pick_folder(title: String, start: Option<String>) -> Option<String> {
    let mut dlg = rfd::AsyncFileDialog::new().set_title(&title);
    if let Some(dir) = start.filter(|dir| Path::new(dir).is_dir()) {
        dlg = dlg.set_directory(dir);
    }
    dlg.pick_folder().await.map(|handle| handle.path().to_string_lossy().into_owned())
}

#[tauri::command]
fn folder_exists(path: String) -> bool {
    Path::new(&path).is_dir()
}

/// Steam install folders plus every library folder listed in libraryfolders.vdf.
fn steam_libraries() -> Vec<PathBuf> {
    let mut steam_roots: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    {
        use winreg::enums::*;
        use winreg::RegKey;
        if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam") {
            if let Ok(steam_path) = key.get_value::<String, _>("SteamPath") {
                steam_roots.push(PathBuf::from(steam_path));
            }
        }
        steam_roots.push(PathBuf::from("C:\\Program Files (x86)\\Steam"));
    }
    #[cfg(not(windows))]
    {
        if let Some(home) = std::env::var_os("HOME") {
            steam_roots.push(PathBuf::from(&home).join(".steam/steam"));
            steam_roots.push(PathBuf::from(&home).join(".local/share/Steam"));
            steam_roots.push(PathBuf::from(&home).join("Library/Application Support/Steam"));
        }
    }
    let mut libraries = steam_roots.clone();
    for steam_root in &steam_roots {
        if let Ok(vdf) = fs::read_to_string(steam_root.join("steamapps").join("libraryfolders.vdf")) {
            for line in vdf.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("\"path\"") {
                    let library = rest.trim().trim_matches('"').replace("\\\\", "\\");
                    libraries.push(PathBuf::from(library));
                }
            }
        }
    }
    libraries
}

/// The first candidate folder that has `marker` as a subfolder.
fn first_with(candidates: impl IntoIterator<Item = PathBuf>, marker: &str) -> Option<String> {
    candidates
        .into_iter()
        .find(|dir| dir.join(marker).is_dir())
        .map(|dir| dir.to_string_lossy().into_owned())
}

/// Find the EU4 install through Steam (registry + library folders).
#[tauri::command]
fn detect_eu4() -> Option<String> {
    first_with(
        steam_libraries().into_iter().map(|library| library.join("steamapps").join("common").join("Europa Universalis IV")),
        "localisation",
    )
}

/// Steam Workshop id of "Anbennar: A Fantasy Total Conversion" (EU4's app id is 236850).
const ANBENNAR_WORKSHOP_ID: &str = "1385440355";

/// Find Anbennar: the Steam Workshop download first, then any launcher descriptor in
/// Documents/Paradox Interactive/Europa Universalis IV/mod whose name starts with "Anbennar".
#[tauri::command]
fn detect_anbennar() -> Option<String> {
    let workshop = steam_libraries().into_iter().map(|library| {
        library.join("steamapps").join("workshop").join("content").join("236850").join(ANBENNAR_WORKSHOP_ID)
    });
    if let Some(dir) = first_with(workshop, "missions") {
        return Some(dir);
    }
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    let mod_dir = PathBuf::from(home).join("Documents/Paradox Interactive/Europa Universalis IV/mod");
    let mut found = Vec::new();
    for entry in fs::read_dir(mod_dir).ok()?.flatten() {
        let Ok(text) = fs::read_to_string(entry.path()) else { continue };
        // `key = "value"` lines of the .mod descriptor
        let field = |key: &str| {
            text.lines()
                .filter_map(|line| line.trim().strip_prefix(key)?.trim_start().strip_prefix('='))
                .map(|value| value.trim().trim_matches('"').to_string())
                .next()
        };
        if field("name").is_some_and(|name| name.to_lowercase().starts_with("anbennar")) {
            found.extend(field("path").map(PathBuf::from));
        }
    }
    first_with(found, "missions")
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            list_files,
            read_file,
            pick_folder,
            folder_exists,
            detect_eu4,
            detect_anbennar
        ])
        .run(tauri::generate_context!())
        .expect("error while running EU4 Mission Tree Viewer");
}
