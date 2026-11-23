use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};

const MAX_CHUNK: u64 = 8 * 1024 * 1024;

fn map_err(err: impl std::fmt::Display) -> String {
    err.to_string()
}

fn percent_decode(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).map_err(map_err)?;
            let value = u8::from_str_radix(hex, 16).map_err(map_err)?;
            out.push(value);
            index += 3;
        } else if bytes[index] == b'+' {
            out.push(b' ');
            index += 1;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).map_err(map_err)
}

fn header_string(request: &Request<'_>, name: &str) -> Result<String, String> {
    request
        .headers()
        .get(name)
        .ok_or_else(|| format!("missing {name} header"))?
        .to_str()
        .map_err(map_err)
        .map(str::to_string)
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .and_then(|value| value.to_str())
        .map(|value| format!(".{}", value.to_lowercase()))
        .unwrap_or_default()
}

fn parse_extensions(extensions: &str) -> Vec<String> {
    extensions
        .split(',')
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| {
            let lower = value.to_lowercase();
            if lower.starts_with('.') {
                lower
            } else {
                format!(".{lower}")
            }
        })
        .collect()
}

fn extension_matches(path: &Path, extensions: &[String]) -> bool {
    if extensions.is_empty() {
        return true;
    }
    let extension = extension_of(path);
    extensions.iter().any(|candidate| candidate == &extension)
}

fn read_chunk(path: &str, offset: u64, len: u64) -> Result<Vec<u8>, String> {
    if len == 0 {
        return Ok(Vec::new());
    }
    if len > MAX_CHUNK {
        return Err(format!("chunk length {len} exceeds {MAX_CHUNK}"));
    }
    let mut file = File::open(path).map_err(map_err)?;
    file.seek(SeekFrom::Start(offset)).map_err(map_err)?;
    let mut buf = vec![0u8; len as usize];
    let read = file.read(&mut buf).map_err(map_err)?;
    buf.truncate(read);
    Ok(buf)
}

fn write_bytes(path: &str, bytes: &[u8], position: Option<u64>) -> Result<(), String> {
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(map_err)?;
        }
    }
    if let Some(offset) = position {
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(path)
            .map_err(map_err)?;
        file.seek(SeekFrom::Start(offset)).map_err(map_err)?;
        file.write_all(bytes).map_err(map_err)?;
        return Ok(());
    }
    fs::write(path, bytes).map_err(map_err)
}

#[derive(Clone, Serialize)]
struct CountingFiles {
    root: String,
    directory: String,
    #[serde(rename = "currentCount")]
    current_count: u64,
}

fn list_matching_files(directory: &Path, extensions: &[String]) -> Vec<String> {
    let mut files = Vec::new();
    let Ok(entries) = fs::read_dir(directory) else {
        return files;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_file() && meta.len() > 0 && extension_matches(&path, extensions) {
            files.push(path.to_string_lossy().to_string());
        }
    }
    files
}

fn count_directory(
    app: &AppHandle,
    root: &str,
    directory: &Path,
    include_subfolders: bool,
    extensions: &[String],
) -> u64 {
    let Ok(entries) = fs::read_dir(directory) else {
        return 0;
    };
    let mut current = 0u64;
    let mut children = Vec::<PathBuf>::new();
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_file() && meta.len() > 0 && extension_matches(&path, extensions) {
            current += 1;
        } else if meta.is_dir() {
            children.push(path);
        }
    }
    let _ = app.emit(
        "counting-files",
        CountingFiles {
            root: root.to_string(),
            directory: directory.to_string_lossy().to_string(),
            current_count: current,
        },
    );
    if !include_subfolders {
        return current;
    }
    children.into_iter().fold(current, |total, child| {
        total + count_directory(app, root, &child, true, extensions)
    })
}

fn directory_size(directory: &Path) -> u64 {
    let Ok(entries) = fs::read_dir(directory) else {
        return 0;
    };
    let mut total = 0u64;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.is_file() {
            total += meta.len();
        } else if meta.is_dir() {
            total += directory_size(&path);
        }
    }
    total
}

#[tauri::command]
pub async fn read_file_chunk(path: String, offset: u64, len: u64) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || read_chunk(&path, offset, len))
        .await
        .map_err(map_err)?
        .map(Response::new)
}

#[tauri::command]
pub async fn read_file(path: String) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || fs::read(&path).map_err(map_err))
        .await
        .map_err(map_err)?
        .map(Response::new)
}

#[tauri::command]
pub async fn write_file(request: Request<'_>) -> Result<(), String> {
    let bytes = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(_) => return Err("expected raw body".into()),
    };
    let path = percent_decode(&header_string(&request, "path")?)?;
    let position = request
        .headers()
        .get("position")
        .and_then(|value| value.to_str().ok())
        .filter(|value| !value.is_empty())
        .map(|value| value.parse::<u64>().map_err(map_err))
        .transpose()?;
    tauri::async_runtime::spawn_blocking(move || write_bytes(&path, &bytes, position))
        .await
        .map_err(map_err)?
}

#[tauri::command]
pub fn file_len(path: String) -> u64 {
    fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0)
}

#[tauri::command]
pub fn exists_file(path: String) -> bool {
    fs::metadata(&path)
        .map(|meta| meta.is_file())
        .unwrap_or(false)
}

#[tauri::command]
pub fn is_directory(path: String) -> bool {
    fs::metadata(&path)
        .map(|meta| meta.is_dir())
        .unwrap_or(false)
}

#[tauri::command]
pub fn rename_path(from: String, to: String) -> bool {
    if let Some(parent) = Path::new(&to).parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    fs::rename(from, to).is_ok()
}

#[tauri::command]
pub fn remove_file(path: String) {
    let _ = fs::remove_file(path);
}

#[tauri::command]
pub fn mkdir(path: String) -> Result<(), String> {
    fs::create_dir_all(path).map_err(map_err)
}

#[tauri::command]
pub fn remove_dir(path: String) -> Result<(), String> {
    fs::remove_dir_all(path).map_err(map_err)
}

#[tauri::command]
pub fn list_files(directory: String, extensions: String) -> Vec<String> {
    list_matching_files(Path::new(&directory), &parse_extensions(&extensions))
}

#[tauri::command]
pub fn list_directories(directory: String) -> Vec<String> {
    let Ok(entries) = fs::read_dir(&directory) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|entry| {
            let path = entry.path();
            entry
                .metadata()
                .ok()
                .filter(|meta| meta.is_dir())
                .map(|_| path.to_string_lossy().to_string())
        })
        .collect()
}

#[tauri::command]
pub async fn file_count(
    app: AppHandle,
    directory: String,
    include_subfolders: bool,
    extensions: String,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let parsed = parse_extensions(&extensions);
        count_directory(
            &app,
            &directory,
            Path::new(&directory),
            include_subfolders,
            &parsed,
        )
    })
    .await
    .map_err(map_err)
}

#[tauri::command]
pub fn check_contain_files(directory: String, extensions: String) -> bool {
    !list_matching_files(Path::new(&directory), &parse_extensions(&extensions)).is_empty()
}

#[tauri::command]
pub fn user_picture_directory(app: AppHandle) -> String {
    let resolver = app.path();
    if let Ok(dir) = resolver.picture_dir() {
        let text = dir.to_string_lossy().to_string();
        if !text.is_empty() {
            return text;
        }
    }
    if let Ok(home) = resolver.home_dir() {
        return home.join("Pictures").to_string_lossy().to_string();
    }
    String::new()
}

#[tauri::command]
pub fn dir_size(path: String) -> u64 {
    let file = Path::new(&path);
    if file.is_file() {
        return fs::metadata(file).map(|meta| meta.len()).unwrap_or(0);
    }
    directory_size(file)
}
