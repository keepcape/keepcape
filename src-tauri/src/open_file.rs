use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, State};

const BOOK_EXTENSIONS: &[&str] = &[".epub", ".pdf", ".fb2", ".azw3", ".mobi", ".txt"];

pub struct OpenQueue {
    pending: Option<String>,
    listening: bool,
    last: Option<(String, Instant)>,
}

impl Default for OpenQueue {
    fn default() -> Self {
        Self {
            pending: None,
            listening: false,
            last: None,
        }
    }
}

pub fn book_path_from_args(args: &[String]) -> Option<String> {
    args.iter().rev().find_map(|arg| book_path(arg))
}

pub fn book_path(path: &str) -> Option<String> {
    let lower = path.to_lowercase();
    if BOOK_EXTENSIONS.iter().any(|ext| lower.ends_with(ext)) {
        Some(path.to_string())
    } else {
        None
    }
}

pub fn focus_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn deliver_open(app: &AppHandle, path: String) {
    focus_main(app);
    let queue = app.state::<Mutex<OpenQueue>>();
    let mut state = queue.lock().expect("open queue");
    if let Some((previous, at)) = &state.last {
        if previous == &path && at.elapsed() < Duration::from_millis(500) {
            return;
        }
    }
    state.last = Some((path.clone(), Instant::now()));
    if state.listening {
        drop(state);
        let _ = app.emit("open-external-file", path);
        return;
    }
    state.pending = Some(path);
}

#[tauri::command]
pub fn take_pending_open(queue: State<'_, Mutex<OpenQueue>>) -> Option<String> {
    let mut state = queue.lock().expect("open queue");
    state.listening = true;
    state.pending.take()
}
