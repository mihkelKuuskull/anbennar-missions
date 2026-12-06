// EU4 Mission Tree Viewer: native shell around the web viewer in ../web.
// The webview asks Rust to list/read files inside the folders the user picked.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::ipc::Response;

/// Join a relative path onto root, refusing anything that would escape root.
fn safe_join(root: &str, rel: &str) -> Result<PathBuf, String> {
    let mut out = PathBuf::from(root);
    for c in Path::new(rel).components() {
        match c {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            _ => return Err(format!("invalid path: {rel}")),
        }
    }
    Ok(out)
}

fn walk(dir: &Path, base: &Path, recursive: bool, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        let p = e.path();
        if ft.is_dir() {
            if recursive {
                walk(&p, base, recursive, out);
            }
        } else if let Ok(rel) = p.strip_prefix(base) {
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
    let p = safe_join(&root, &path)?;
    fs::read(&p).map(Response::new).map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_folder(title: String, start: Option<String>) -> Option<String> {
    let mut dlg = rfd::AsyncFileDialog::new().set_title(&title);
    if let Some(s) = start.filter(|s| Path::new(s).is_dir()) {
        dlg = dlg.set_directory(s);
    }
    dlg.pick_folder().await.map(|h| h.path().to_string_lossy().into_owned())
}

#[tauri::command]
fn folder_exists(path: String) -> bool {
    Path::new(&path).is_dir()
}

/// Find the EU4 install through Steam (registry + library folders).
#[tauri::command]
fn detect_eu4() -> Option<String> {
    let mut steam_roots: Vec<PathBuf> = Vec::new();
    #[cfg(windows)]
    {
        use winreg::enums::*;
        use winreg::RegKey;
        if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey("Software\\Valve\\Steam") {
            if let Ok(p) = k.get_value::<String, _>("SteamPath") {
                steam_roots.push(PathBuf::from(p));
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
    for s in &steam_roots {
        if let Ok(vdf) = fs::read_to_string(s.join("steamapps").join("libraryfolders.vdf")) {
            for line in vdf.lines() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("\"path\"") {
                    let v = rest.trim().trim_matches('"').replace("\\\\", "\\");
                    libraries.push(PathBuf::from(v));
                }
            }
        }
    }
    libraries
        .into_iter()
        .map(|l| l.join("steamapps").join("common").join("Europa Universalis IV"))
        .find(|p| p.join("localisation").is_dir())
        .map(|p| p.to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![list_files, read_file, pick_folder, folder_exists, detect_eu4])
        .run(tauri::generate_context!())
        .expect("error while running EU4 Mission Tree Viewer");
}
