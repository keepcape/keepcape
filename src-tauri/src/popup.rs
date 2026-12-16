use std::sync::atomic::{AtomicU64, Ordering};

use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_opener::OpenerExt;

static POPUP_IDS: AtomicU64 = AtomicU64::new(1);

fn opens_externally(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https" | "mailto" | "ms-windows-store")
}

fn popup_bounds(parent: &WebviewWindow) -> (f64, f64, f64, f64) {
    let mut scale = parent.scale_factor().unwrap_or(1.0);
    if !scale.is_finite() || scale <= 0.0 {
        scale = 1.0;
    }
    let size = parent.outer_size().unwrap_or(PhysicalSize::new(1280, 800));
    let position = parent
        .outer_position()
        .unwrap_or(PhysicalPosition::new(0, 0));
    let parent_width = size.width as f64 / scale;
    let parent_height = size.height as f64 / scale;
    let width = (parent_width * 0.7).min(1200.0);
    let height = (parent_height * 0.7).min(1200.0);
    let x = position.x as f64 / scale + (parent_width - width) / 2.0;
    let y = position.y as f64 / scale + (parent_height - height) / 2.0;
    (x, y, width, height)
}

fn install_open_handler<'a>(
    builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
    app: AppHandle,
    user_agent: String,
    owner_label: String,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    builder.on_new_window(move |url, features| {
        if opens_externally(&url) {
            let _ = app.opener().open_url(url.as_str(), None::<&str>);
            return NewWindowResponse::Deny;
        }
        let label = format!("app-popup-{}", POPUP_IDS.fetch_add(1, Ordering::Relaxed));
        let mut child = WebviewWindowBuilder::new(&app, &label, WebviewUrl::External(url))
            .title("Keepcape")
            .window_features(features)
            .focused(true);
        if !user_agent.is_empty() {
            child = child.user_agent(&user_agent);
        }
        let child = if let Some(parent) = app.get_webview_window(&owner_label) {
            let (x, y, width, height) = popup_bounds(&parent);
            let child = child.inner_size(width, height).position(x, y);
            match child.parent(&parent) {
                Ok(parented) => parented,
                Err(_) => return NewWindowResponse::Deny,
            }
        } else {
            child
        };
        let child = install_open_handler(child, app.clone(), user_agent.clone(), label);
        match child.build() {
            Ok(window) => NewWindowResponse::Create { window },
            Err(_) => NewWindowResponse::Deny,
        }
    })
}

pub fn open_main(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
        .ok_or("Main window config is missing")?;
    let user_agent = config.user_agent.clone().unwrap_or_default();
    let builder = WebviewWindowBuilder::from_config(app, &config)?;
    // Traffic lights are window decorations. Keep Windows and Linux frameless.
    // macOS position is applied after build. Tao's `traffic_light_position`
    // does not use the same y as Electron.
    #[cfg(target_os = "macos")]
    let builder = builder
        .decorations(true)
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    let builder = install_open_handler(builder, app.clone(), user_agent, "main".to_string());
    let window = builder.build()?;
    #[cfg(target_os = "macos")]
    crate::traffic_lights::install(&window);
    let _ = window;
    Ok(())
}
