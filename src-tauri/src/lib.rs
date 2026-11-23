mod bookmarks;
mod fs;
mod google_drive;
mod http;
mod open_file;
mod popup;
#[cfg(target_os = "macos")]
mod traffic_lights;
mod tts;

use std::sync::Mutex;

#[cfg(target_os = "macos")]
use open_file::book_path;
use open_file::{book_path_from_args, deliver_open, focus_main, OpenQueue};

#[tauri::command]
fn is_microsoft_store() -> bool {
    cfg!(feature = "microsoft-store")
}

#[cfg(target_os = "macos")]
#[tauri::command]
fn caption_side(window: tauri::WebviewWindow) -> &'static str {
    traffic_lights::caption_side(&window)
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
fn caption_side() -> &'static str {
    "left"
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            focus_main(&app);
            if let Some(path) = book_path_from_args(&args) {
                bookmarks::remember_opened(&app, &path);
                deliver_open(&app, path);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init());

    #[cfg(not(feature = "mas"))]
    let builder = builder.plugin(tauri_plugin_process::init());

    #[cfg(not(any(feature = "microsoft-store", feature = "mas")))]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    #[cfg(feature = "mas")]
    let builder = builder.plugin(tauri_plugin_iap::init());

    builder
        .manage(Mutex::new(OpenQueue::default()))
        .invoke_handler(tauri::generate_handler![
            is_microsoft_store,
            caption_side,
            bookmarks::is_app_sandboxed,
            bookmarks::bookmark_grant,
            bookmarks::bookmark_ensure,
            fs::read_file_chunk,
            fs::read_file,
            fs::write_file,
            fs::file_len,
            fs::exists_file,
            fs::is_directory,
            fs::rename_path,
            fs::remove_file,
            fs::mkdir,
            fs::remove_dir,
            fs::list_files,
            fs::list_directories,
            fs::file_count,
            fs::check_contain_files,
            fs::dir_size,
            fs::user_picture_directory,
            open_file::take_pending_open,
            http::http_get_value,
            http::http_get_bytes,
            http::http_post_value,
            http::http_post_bytes,
            http::http_get_range,
            http::take_http_range_meta,
            http::http_abort,
            tts::tts_get_voices,
            tts::tts_synthesize,
            google_drive::open_google_drive_picker,
        ])
        .setup(|app| {
            bookmarks::install(app.handle());
            popup::open_main(app.handle())?;
            let args: Vec<String> = std::env::args().skip(1).collect();
            if let Some(path) = book_path_from_args(&args) {
                bookmarks::remember_opened(app.handle(), &path);
                deliver_open(app.handle(), path);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                for url in urls {
                    let Ok(path) = url.to_file_path() else {
                        continue;
                    };
                    if let Some(book) = book_path(&path.to_string_lossy()) {
                        bookmarks::remember_opened(app, &book);
                        deliver_open(app, book);
                    }
                }
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}
