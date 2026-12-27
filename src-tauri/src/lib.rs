use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, UNIX_EPOCH};

use notify_debouncer_mini::{new_debouncer, notify::RecursiveMode, DebounceEventResult, Debouncer};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

const MAX_FILES: usize = 20_000;
const SKIP_DIRS: &[&str] = &[
    "node_modules", "target", "dist", "build", ".git", ".next", ".nuxt", "venv", ".venv",
    "__pycache__", "AppData", "$RECYCLE.BIN", "bin", "obj",
];

#[derive(Default)]
struct AppState {
    initial_file: Mutex<Option<String>>,
    watcher: Mutex<Option<Debouncer<notify_debouncer_mini::notify::RecommendedWatcher>>>,
}

#[derive(Serialize)]
struct MdEntry {
    path: String,
    rel: String,
    mtime: u64,
}

fn is_markdown(p: &Path) -> bool {
    matches!(
        p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(),
        Some("md" | "markdown" | "mdx" | "mdown" | "mkd")
    )
}

/// First command-line argument that points at an existing file.
fn file_from_args<I: IntoIterator<Item = String>>(args: I) -> Option<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(PathBuf::from)
        .find(|p| p.is_file())
        .map(|p| std::fs::canonicalize(&p).unwrap_or(p))
        .map(|p| clean(&p))
}

/// Strip the `\\?\` prefix canonicalize adds on Windows.
fn clean(p: &Path) -> String {
    let s = p.to_string_lossy().to_string();
    s.strip_prefix(r"\\?\").map(|s| s.to_string()).unwrap_or(s)
}

#[tauri::command]
fn initial_file(state: State<AppState>) -> Option<String> {
    state.initial_file.lock().unwrap().take()
}

#[tauri::command]
fn read_text(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
fn write_text(path: String, content: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    let tmp = target.with_extension("folio-tmp");
    std::fs::write(&tmp, content.as_bytes()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &target).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

#[tauri::command]
fn write_bytes(path: String, bytes: Vec<u8>) -> Result<(), String> {
    if let Some(dir) = Path::new(&path).parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_file(path: String, content: String) -> Result<String, String> {
    let mut target = PathBuf::from(&path);
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    // Never overwrite: pick "Name 2.md", "Name 3.md", ...
    let stem = target.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let ext = target.extension().map(|s| s.to_string_lossy().to_string()).unwrap_or("md".into());
    let mut n = 2;
    while target.exists() {
        target.set_file_name(format!("{stem} {n}.{ext}"));
        n += 1;
    }
    std::fs::write(&target, content).map_err(|e| e.to_string())?;
    Ok(clean(&target))
}

#[tauri::command]
fn rename_file(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).exists() {
        return Err("A file with that name already exists".into());
    }
    std::fs::rename(&from, &to).map_err(|e| e.to_string())
}

/// The folder the sidebar shows: the nearest enclosing git repo (up to 8 levels),
/// otherwise the file's own folder.
#[tauri::command]
fn find_root(path: String) -> String {
    let p = PathBuf::from(&path);
    let start = if p.is_dir() { p.clone() } else { p.parent().map(Path::to_path_buf).unwrap_or(p.clone()) };
    let mut cur = Some(start.as_path());
    for _ in 0..8 {
        match cur {
            Some(dir) => {
                if dir.join(".git").exists() {
                    return clean(dir);
                }
                cur = dir.parent();
            }
            None => break,
        }
    }
    clean(&start)
}

#[tauri::command]
async fn list_markdown(root: String) -> Result<Vec<MdEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root_path = PathBuf::from(&root);
        let mut out = Vec::new();
        let walker = ignore::WalkBuilder::new(&root_path)
            .hidden(true)
            .git_ignore(true)
            .git_global(false)
            .max_depth(Some(12))
            .filter_entry(|e| {
                !(e.file_type().map(|t| t.is_dir()).unwrap_or(false)
                    && SKIP_DIRS.iter().any(|s| e.file_name().eq_ignore_ascii_case(s)))
            })
            .build();
        for entry in walker.flatten() {
            if out.len() >= MAX_FILES {
                break;
            }
            let p = entry.path();
            if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) || !is_markdown(p) {
                continue;
            }
            let rel = p.strip_prefix(&root_path).unwrap_or(p).to_string_lossy().replace('\\', "/");
            let mtime = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            out.push(MdEntry { path: clean(p), rel, mtime });
        }
        out.sort_by(|a, b| a.rel.to_lowercase().cmp(&b.rel.to_lowercase()));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Watch `root` recursively; emits `fs-change` with the changed markdown paths.
#[tauri::command]
fn watch(app: AppHandle, state: State<AppState>, root: String) -> Result<(), String> {
    let handle = app.clone();
    let mut debouncer = new_debouncer(Duration::from_millis(250), move |res: DebounceEventResult| {
        let events = match res {
            Ok(notify_debouncer_mini::DebouncedEventBatch::Events(ev)) => ev,
            Ok(_) => {
                // Watcher lost track: ask the UI to rescan everything.
                let _ = handle.emit("fs-change", Vec::<String>::new());
                return;
            }
            Err(_) => return,
        };
        {
            let paths: Vec<String> = events
                .into_iter()
                .filter(|e| is_markdown(&e.path))
                .filter(|e| !e.path.components().any(|c| c.as_os_str() == "node_modules" || c.as_os_str() == ".git"))
                .map(|e| clean(&e.path))
                .collect();
            if !paths.is_empty() {
                let _ = handle.emit("fs-change", paths);
            }
        }
    })
    .map_err(|e| e.to_string())?;
    debouncer
        .watcher()
        .watch(Path::new(&root), RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;
    *state.watcher.lock().unwrap() = Some(debouncer);
    Ok(())
}

#[tauri::command]
fn reveal(path: String) {
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer").arg(format!("/select,{path}")).spawn();
    }
    #[cfg(not(windows))]
    let _ = path;
}

#[tauri::command]
fn open_default_apps() {
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("explorer").arg("ms-settings:defaultapps").spawn();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            if let Some(file) = file_from_args(args) {
                let _ = app.emit("open-file", file);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            initial_file: Mutex::new(file_from_args(std::env::args())),
            watcher: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            initial_file,
            read_text,
            write_text,
            write_bytes,
            create_file,
            rename_file,
            find_root,
            list_markdown,
            watch,
            reveal,
            open_default_apps
        ])
        .run(tauri::generate_context!())
        .expect("error while running Folio");
}
