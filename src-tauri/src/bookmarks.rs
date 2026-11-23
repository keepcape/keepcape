//! Sandbox bookmarks for the Mac App Store.
//!
//! `tauri-plugin-scoped-bookmarks` only exposes JavaScript commands, and calling
//! `restore` again drops the previous access before starting a new one. Finder
//! delivers the opened file on the Rust event loop, so this module uses the same
//! author's `apple-scoped-bookmarks` crate directly: grant once, then restore an
//! id only when it is not already open.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};

#[cfg(target_os = "macos")]
use apple_scoped_bookmarks::{Bookmark, ScopedAccess};

#[derive(Default, Serialize, Deserialize)]
struct StoreFile {
    bookmarks: HashMap<String, Vec<u8>>,
}

pub struct BookmarkSet {
    file: PathBuf,
    stored: Mutex<HashMap<String, Vec<u8>>>,
    #[cfg(target_os = "macos")]
    open: Mutex<HashMap<String, ScopedAccess>>,
}

pub fn is_sandboxed() -> bool {
    std::env::var_os("APP_SANDBOX_CONTAINER_ID").is_some_and(|value| !value.is_empty())
}

pub fn normalize_path(path: &str) -> String {
    let mut normalized = path.replace('\\', "/");
    while normalized.len() > 1 && normalized.ends_with('/') {
        normalized.pop();
    }
    normalized
}

/// `grant` covers `path` when it is the path itself or a directory prefix.
/// `/Books` covers `/Books/a.epub` and does not cover `/Bookshelf`.
pub fn covers(grant: &str, path: &str) -> bool {
    if grant == path {
        return true;
    }
    path.starts_with(grant) && path.as_bytes().get(grant.len()) == Some(&b'/')
}

fn best_grant<'a>(stored: &'a HashMap<String, Vec<u8>>, path: &str) -> Option<&'a str> {
    stored
        .keys()
        .filter(|grant| covers(grant, path))
        .max_by_key(|grant| grant.len())
        .map(String::as_str)
}

impl BookmarkSet {
    fn load(file: PathBuf) -> Self {
        let stored = std::fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<StoreFile>(&bytes).ok())
            .map(|store| store.bookmarks)
            .unwrap_or_default();
        Self {
            file,
            stored: Mutex::new(stored),
            #[cfg(target_os = "macos")]
            open: Mutex::new(HashMap::new()),
        }
    }

    fn in_app_data(&self, path: &str) -> bool {
        let Some(root) = self.file.parent() else {
            return false;
        };
        Path::new(path).starts_with(root)
    }

    #[cfg(target_os = "macos")]
    fn persist(&self) -> Result<(), String> {
        let stored = self.stored.lock().map_err(|err| err.to_string())?;
        if let Some(parent) = self.file.parent() {
            std::fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        let file = StoreFile {
            bookmarks: stored.clone(),
        };
        let json = serde_json::to_vec_pretty(&file).map_err(|err| err.to_string())?;
        std::fs::write(&self.file, json).map_err(|err| err.to_string())
    }

    #[cfg(target_os = "macos")]
    fn restore_id(&self, id: &str) -> Result<(), String> {
        if self
            .open
            .lock()
            .map_err(|err| err.to_string())?
            .contains_key(id)
        {
            return Ok(());
        }
        let bytes = self
            .stored
            .lock()
            .map_err(|err| err.to_string())?
            .get(id)
            .cloned()
            .ok_or_else(|| format!("no bookmark stored for {id}"))?;
        let access = Bookmark::from_bytes(bytes)
            .resolve()
            .map_err(|err| err.to_string())?;
        if access.is_stale() {
            if let Ok(fresh) = Bookmark::create(access.path()) {
                self.stored
                    .lock()
                    .map_err(|err| err.to_string())?
                    .insert(id.to_string(), fresh.into_bytes());
                self.persist()?;
            }
        }
        self.open
            .lock()
            .map_err(|err| err.to_string())?
            .insert(id.to_string(), access);
        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    fn restore_id(&self, _id: &str) -> Result<(), String> {
        Ok(())
    }

    fn ensure_path(&self, path: &str) -> Result<(), String> {
        if !is_sandboxed() || self.in_app_data(path) {
            return Ok(());
        }
        let stored = self.stored.lock().map_err(|err| err.to_string())?;
        let Some(id) = best_grant(&stored, path).map(str::to_string) else {
            return Ok(());
        };
        drop(stored);
        self.restore_id(&id)
    }

    fn grant_path(&self, path: &str) -> Result<(), String> {
        if !is_sandboxed() {
            return Ok(());
        }
        let path = normalize_path(path);
        if path.is_empty() {
            return Ok(());
        }
        let ancestor = {
            let stored = self.stored.lock().map_err(|err| err.to_string())?;
            stored
                .keys()
                .filter(|grant| grant.as_str() != path && covers(grant, &path))
                .max_by_key(|grant| grant.len())
                .cloned()
        };
        if ancestor.is_some()
            || self
                .stored
                .lock()
                .map_err(|err| err.to_string())?
                .contains_key(&path)
        {
            return self.ensure_path(&path);
        }
        #[cfg(target_os = "macos")]
        {
            let bookmark = Bookmark::create(&path).map_err(|err| err.to_string())?;
            let access = Bookmark::from_bytes(bookmark.as_bytes().to_vec())
                .resolve()
                .map_err(|err| err.to_string())?;
            self.stored
                .lock()
                .map_err(|err| err.to_string())?
                .insert(path.clone(), bookmark.into_bytes());
            self.persist()?;
            self.open
                .lock()
                .map_err(|err| err.to_string())?
                .insert(path, access);
            Ok(())
        }
        #[cfg(not(target_os = "macos"))]
        {
            Ok(())
        }
    }
}

pub fn install(app: &AppHandle) {
    let dir = app
        .path()
        .app_data_dir()
        .unwrap_or_else(|_| std::env::temp_dir());
    app.manage(BookmarkSet::load(dir.join("scoped-bookmarks.json")));
}

pub fn remember_opened(app: &AppHandle, path: &str) {
    let Some(store) = app.try_state::<BookmarkSet>() else {
        return;
    };
    let _ = store.grant_path(path);
}

#[tauri::command]
pub fn is_app_sandboxed() -> bool {
    is_sandboxed()
}

#[tauri::command]
pub fn bookmark_grant(store: State<'_, BookmarkSet>, path: String) -> Result<(), String> {
    store.grant_path(&path)
}

#[tauri::command]
pub fn bookmark_ensure(store: State<'_, BookmarkSet>, path: String) -> Result<(), String> {
    store.ensure_path(&normalize_path(&path))
}

#[cfg(test)]
mod tests {
    use super::{covers, normalize_path};

    #[test]
    fn directory_grant_covers_a_nested_file() {
        assert!(covers("/Books", "/Books/novels/a.epub"));
    }

    #[test]
    fn directory_grant_does_not_cover_a_longer_sibling_name() {
        assert!(!covers("/Books", "/Bookshelf/a.epub"));
    }

    #[test]
    fn a_grant_covers_itself() {
        assert!(covers("/Books/a.epub", "/Books/a.epub"));
    }

    #[test]
    fn normalize_drops_a_trailing_separator() {
        assert_eq!(normalize_path("/Books/"), "/Books");
    }
}
