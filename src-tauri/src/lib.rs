//! FileMaster desktop app: the website's pages in the system WebView2, plus
//! Rust for the work that's better done natively (Combine).
//!
//! File contents never go through IPC. Every tool except Combine reads the
//! files dropped or picked on the page straight from disk inside WebView2,
//! exactly as the website does, so its output is the same. Combine works on
//! file *paths*: the page asks WebView2 for the paths of its files (see
//! `file_bridge`), Rust registers them and hands back opaque ids, and the
//! commands below take those ids. The page can therefore only ever reach
//! files the user chose, and output is only written where the user picks in
//! a native Save dialog.

pub mod combine;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Manager, State, WebviewWindow};

use combine::{Failure, Kind};

/// Files the user has given the page, by id.
#[derive(Default)]
struct Files {
    next: Mutex<(u32, HashMap<u32, PathBuf>)>,
}

impl Files {
    fn register(&self, path: PathBuf) -> u32 {
        let mut guard = self.next.lock().expect("not poisoned");
        guard.0 += 1;
        let id = guard.0;
        guard.1.insert(id, path);
        id
    }

    fn path(&self, id: u32, index: Option<usize>) -> Result<PathBuf, Failure> {
        let guard = self.next.lock().expect("not poisoned");
        guard
            .1
            .get(&id)
            .cloned()
            .ok_or_else(|| Failure::new("This file is no longer available. Remove it and add it again.", index))
    }
}

/// Files this app has saved, which "Show in folder" may point at.
#[derive(Default)]
struct Saved(Mutex<HashSet<PathBuf>>);

#[derive(Serialize)]
struct SavedFile {
    path: String,
    /// Just the file's name, for display.
    name: String,
    count: usize,
    size: u64,
    warnings: Vec<String>,
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, Failure> + Send + 'static) -> Result<T, Failure> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .unwrap_or_else(|_| Err(Failure::new("Something went wrong while combining. Please try again.", None)))
}

/// Pages or slides in one file, or why it can't be combined.
#[tauri::command]
async fn combine_inspect(files: State<'_, Files>, kind: Kind, file: u32) -> Result<usize, Failure> {
    let path = files.path(file, None)?;
    blocking(move || kind.inspect(&path)).await
}

/// Asks where to save, then merges the files into it. None if the user cancelled.
#[tauri::command]
async fn combine_merge(
    window: WebviewWindow,
    files: State<'_, Files>,
    saved: State<'_, Saved>,
    kind: Kind,
    ids: Vec<u32>,
    name: String,
) -> Result<Option<SavedFile>, Failure> {
    let inputs = ids
        .iter()
        .enumerate()
        .map(|(i, &id)| files.path(id, Some(i)))
        .collect::<Result<Vec<_>, _>>()?;

    let ext = kind.extension();
    let (label, fallback) = match kind {
        Kind::Pdf => ("PDF", "combined.pdf"),
        Kind::Pptx => ("PowerPoint presentation", "combined.pptx"),
    };
    // Only a suggestion for the dialog; the user has the final say.
    let suggested: String = name.chars().filter(|c| !r#"\/:*?"<>|"#.contains(*c) && !c.is_control()).collect();
    let suggested = if suggested.trim().is_empty() { fallback.to_string() } else { suggested };
    let Some(choice) = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save combined file")
        .set_file_name(&suggested)
        .add_filter(label, &[ext])
        .save_file()
        .await
    else {
        return Ok(None);
    };
    let mut out = choice.path().to_path_buf();
    if out.extension().map(|e| e.to_ascii_lowercase()) != Some(ext.into()) {
        let mut with_ext = out.into_os_string();
        with_ext.push(format!(".{ext}"));
        out = with_ext.into();
    }
    if inputs.iter().any(|input| same_file(input, &out)) {
        return Err(Failure::new(
            "That's one of the files being combined. Choose a different name or folder.",
            None,
        ));
    }

    let target = out.clone();
    let merged = blocking(move || {
        let refs: Vec<&Path> = inputs.iter().map(PathBuf::as_path).collect();
        kind.merge(&refs, &target)
    })
    .await?;
    let size = std::fs::metadata(&out).map_or(0, |m| m.len());
    saved.0.lock().expect("not poisoned").insert(out.clone());
    Ok(Some(SavedFile {
        name: out.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned()),
        path: out.to_string_lossy().into_owned(),
        count: merged.count,
        size,
        warnings: merged.warnings,
    }))
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

/// Opens File Explorer with a file this app saved selected.
#[tauri::command]
fn show_in_folder(saved: State<'_, Saved>, path: String) {
    let path = PathBuf::from(path);
    if !saved.0.lock().expect("not poisoned").contains(&path) {
        return;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn();
    }
}

pub fn run() {
    tauri::Builder::default()
        .manage(Files::default())
        .manage(Saved::default())
        .invoke_handler(tauri::generate_handler![combine_inspect, combine_merge, show_in_folder])
        .setup(|app| {
            #[cfg(windows)]
            if let Some(window) = app.get_webview_window("main") {
                file_bridge::install(&window);
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running FileMaster");
}

/// Lets the page find out where its files are on disk, without sending
/// their contents anywhere.
///
/// The page calls `chrome.webview.postMessageWithAdditionalObjects` with
/// `"filemaster-files:<request id>"` and its `File` objects. WebView2
/// hands them to us as `ICoreWebView2File`s, which know their path. We
/// register each path and emit `filemaster://file-ids` with
/// `{ request, ids }` (null for anything that isn't a file on disk).
///
/// It must be a string: Tauri's own handler runs first and fails on any
/// other message, which stops WebView2 passing it on to us. Tauri then logs
/// a harmless "JSON error" in the developer console, as it isn't a command.
#[cfg(windows)]
mod file_bridge {
    use serde::Serialize;
    use tauri::{Emitter, Manager, WebviewWindow};
    use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2File, ICoreWebView2WebMessageReceivedEventArgs2};
    use webview2_com::{take_pwstr, WebMessageReceivedEventHandler};
    use windows_core::{Interface, PWSTR};

    use super::Files;

    #[derive(Serialize, Clone)]
    struct FileIds {
        request: String,
        ids: Vec<Option<u32>>,
    }

    /// The request id from the message `"filemaster-files:..."` (as JSON), if that's what this is.
    fn request_id(json: &str) -> Option<String> {
        let rest = json.trim().strip_prefix("\"filemaster-files:")?;
        let id = rest.strip_suffix('"')?;
        id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-').then(|| id.to_string())
    }

    pub fn install(window: &WebviewWindow) {
        let app = window.app_handle().clone();
        let label = window.label().to_string();
        let _ = window.with_webview(move |webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else { return };
            let handler = WebMessageReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut json = PWSTR::null();
                args.WebMessageAsJson(&mut json)?;
                let Some(request) = request_id(&take_pwstr(json)) else { return Ok(()) };

                let mut ids = Vec::new();
                if let Ok(objects) = args.cast::<ICoreWebView2WebMessageReceivedEventArgs2>().and_then(|a| a.AdditionalObjects()) {
                    let mut count = 0u32;
                    objects.Count(&mut count)?;
                    let files = app.state::<Files>();
                    for i in 0..count {
                        let path = objects.GetValueAtIndex(i).ok().and_then(|o| o.cast::<ICoreWebView2File>().ok()).and_then(|f| {
                            let mut path = PWSTR::null();
                            f.Path(&mut path).ok()?;
                            Some(take_pwstr(path))
                        });
                        ids.push(path.filter(|p| !p.is_empty()).map(|p| files.register(p.into())));
                    }
                }
                let _ = app.emit_to(label.as_str(), "filemaster://file-ids", FileIds { request, ids });
                Ok(())
            }));
            let mut token = 0i64;
            let _ = core.add_WebMessageReceived(&handler, &mut token);
        });
    }

    #[cfg(test)]
    mod tests {
        #[test]
        fn parses_only_our_requests() {
            assert_eq!(super::request_id(r#""filemaster-files:abc-123""#).as_deref(), Some("abc-123"));
            assert_eq!(super::request_id(r#""filemaster-files:a\"b""#), None);
            assert_eq!(super::request_id(r#"{"cmd":"x"}"#), None);
        }
    }
}
