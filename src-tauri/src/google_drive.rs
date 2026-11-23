use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

use crate::open_file::focus_main;

const EDGE_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 Edg/144.0.0.0";
const PICKER_LABEL: &str = "google-drive";

static POPUP_IDS: AtomicU64 = AtomicU64::new(1);

type CallbackSlot = Arc<Mutex<Option<tokio::sync::oneshot::Sender<Option<String>>>>>;

fn is_picker_label(label: &str) -> bool {
    label == PICKER_LABEL || label.starts_with("google-drive-pop-")
}

fn is_drive_callback(url: &Url) -> bool {
    url.scheme().eq_ignore_ascii_case("keepcape-app")
        && url
            .host_str()
            .is_some_and(|host| host.eq_ignore_ascii_case("google-drive"))
}

fn callback_matches(url: &Url, state: &str) -> bool {
    is_drive_callback(url)
        && url
            .query_pairs()
            .any(|(key, value)| key == "state" && value == state)
}

fn picker_windows(app: &AppHandle) -> Vec<WebviewWindow> {
    app.webview_windows()
        .into_iter()
        .filter(|(label, _)| is_picker_label(label))
        .map(|(_, window)| window)
        .collect()
}

fn restore_main(app: &AppHandle) {
    focus_main(app);
    #[cfg(target_os = "windows")]
    if let Some(main) = app.get_webview_window("main") {
        let _ = main.set_always_on_top(true);
        let _ = main.set_always_on_top(false);
        let _ = main.set_focus();
    }
}

fn finish(app: &AppHandle, slot: &CallbackSlot, url: Option<String>) {
    let Some(sender) = slot.lock().expect("google drive picker").take() else {
        return;
    };
    for window in picker_windows(app) {
        let _ = window.hide();
    }
    restore_main(app);
    let _ = sender.send(url);
    for window in picker_windows(app) {
        let _ = window.close();
    }
}

fn picker_bounds(main: &WebviewWindow) -> (f64, f64, f64, f64) {
    let mut scale = main.scale_factor().unwrap_or(1.0);
    if !scale.is_finite() || scale <= 0.0 {
        scale = 1.0;
    }
    let size = main.outer_size().unwrap_or(PhysicalSize::new(1280, 800));
    let position = main.outer_position().unwrap_or(PhysicalPosition::new(0, 0));
    let parent_width = size.width as f64 / scale;
    let parent_height = size.height as f64 / scale;
    let width = (parent_width * 0.7).clamp(720.0, 960.0);
    let height = (parent_height * 0.75).clamp(640.0, 820.0);
    let x = position.x as f64 / scale + (parent_width - width) / 2.0;
    let y = position.y as f64 / scale + (parent_height - height) / 2.0;
    (x, y, width, height)
}

fn install_hooks<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
    app: AppHandle,
    slot: CallbackSlot,
    state: String,
    owner_label: String,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let app_navigation = app.clone();
    let slot_navigation = slot.clone();
    let state_navigation = state.clone();
    let app_open = app.clone();
    let slot_open = slot.clone();
    let state_open = state;
    builder
        .user_agent(EDGE_USER_AGENT)
        .on_navigation(move |url| {
            if !url.scheme().eq_ignore_ascii_case("keepcape-app") {
                return true;
            }
            if callback_matches(url, &state_navigation) {
                finish(&app_navigation, &slot_navigation, Some(url.to_string()));
            }
            false
        })
        .on_new_window(move |url, features| {
            if url.scheme().eq_ignore_ascii_case("keepcape-app") {
                if callback_matches(&url, &state_open) {
                    finish(&app_open, &slot_open, Some(url.to_string()));
                }
                return NewWindowResponse::Deny;
            }
            let label = format!(
                "google-drive-pop-{}",
                POPUP_IDS.fetch_add(1, Ordering::Relaxed)
            );
            let child = WebviewWindowBuilder::new(&app_open, &label, WebviewUrl::External(url))
                .title("Google Drive")
                .window_features(features);
            let child = if let Some(parent) = app_open.get_webview_window(&owner_label) {
                match child.parent(&parent) {
                    Ok(parented) => parented,
                    Err(_) => return NewWindowResponse::Deny,
                }
            } else {
                child
            };
            let child = install_hooks(
                child,
                app_open.clone(),
                slot_open.clone(),
                state_open.clone(),
                label,
            );
            match child.build() {
                Ok(window) => NewWindowResponse::Create { window },
                Err(_) => NewWindowResponse::Deny,
            }
        })
}

#[tauri::command]
pub async fn open_google_drive_picker(
    app: AppHandle,
    url: String,
    state: String,
) -> Result<Option<String>, String> {
    let parsed = Url::parse(&url).map_err(|error| error.to_string())?;
    let main = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window is not open".to_string())?;
    if let Some(existing) = app.get_webview_window(PICKER_LABEL) {
        let _ = existing.close();
    }
    let (x, y, width, height) = picker_bounds(&main);
    let (sender, receiver) = tokio::sync::oneshot::channel();
    let slot = Arc::new(Mutex::new(Some(sender)));
    let builder = WebviewWindowBuilder::new(&app, PICKER_LABEL, WebviewUrl::External(parsed))
        .title("Google Drive")
        .inner_size(width, height)
        .min_inner_size(720.0, 640.0)
        .max_inner_size(960.0, 820.0)
        .position(x, y)
        .focused(true)
        .parent(&main)
        .map_err(|error| error.to_string())?;
    let builder = install_hooks(
        builder,
        app.clone(),
        slot.clone(),
        state,
        PICKER_LABEL.to_string(),
    );
    let window = builder.build().map_err(|error| error.to_string())?;
    let app_closed = app.clone();
    let slot_closed = slot;
    window.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            finish(&app_closed, &slot_closed, None);
        }
    });
    Ok(receiver.await.ok().flatten())
}
