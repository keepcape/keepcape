//! Places the macOS traffic lights where Electron does.
//!
//! Electron `trafficLightPosition: { x: 10, y: 15 }` is the margin from the
//! top-left of the window to the top-left of the buttons. The title bar is
//! `buttonHeight + 2 * y`, so the buttons are centered in that band.
//!
//! Tao's `traffic_light_position` only grows the title bar by `y` and leaves
//! the buttons on the system baseline, which sits higher than Electron.

use objc2_app_kit::{NSWindow, NSWindowButton};
use objc2_foundation::NSPoint;
use tauri::{WebviewWindow, WindowEvent};

/// Same values as Electron `trafficLightPosition` in `WindowLayout.ts`.
const TRAFFIC_LIGHT_X: f64 = 10.0;
const TRAFFIC_LIGHT_Y: f64 = 15.0;

pub fn install(window: &WebviewWindow) {
    place(window);
    let handle = window.clone();
    window.on_window_event(move |event| {
        if should_place(event) {
            place(&handle);
        }
    });
    // AppKit lays the buttons out again when the window is first shown.
    let later = window.clone();
    let _ = window.run_on_main_thread(move || place(&later));
}

fn should_place(event: &WindowEvent) -> bool {
    matches!(
        event,
        WindowEvent::Resized(_)
            | WindowEvent::ScaleFactorChanged { .. }
            | WindowEvent::ThemeChanged(_)
            | WindowEvent::Focused(true)
    )
}

fn place(window: &WebviewWindow) {
    if window.is_fullscreen().unwrap_or(false) {
        return;
    }
    let Ok(ns_window) = window.ns_window() else {
        return;
    };
    unsafe { place_buttons(&*ns_window.cast()) }
}

unsafe fn place_buttons(window: &NSWindow) {
    let Some(close) = window.standardWindowButton(NSWindowButton::CloseButton) else {
        return;
    };
    let Some(miniaturize) = window.standardWindowButton(NSWindowButton::MiniaturizeButton) else {
        return;
    };
    let Some(zoom) = window.standardWindowButton(NSWindowButton::ZoomButton) else {
        return;
    };
    let Some(container) = close.superview().and_then(|host| host.superview()) else {
        return;
    };

    let close_frame = close.frame();
    let miniaturize_frame = miniaturize.frame();
    let button_height = close_frame.size.height;
    let pitch = miniaturize_frame.origin.x - close_frame.origin.x;
    if button_height < 1.0 || pitch <= 1.0 {
        return;
    }

    let mut container_frame = container.frame();
    container_frame.size.height = button_height + 2.0 * TRAFFIC_LIGHT_Y;
    // Pin the title bar to the top of the window. Cocoa's origin is the bottom left.
    container_frame.origin.y = window.frame().size.height - container_frame.size.height;
    container.setFrame(container_frame);

    let origin_y = (container_frame.size.height - button_height) / 2.0;
    let buttons = [close, miniaturize, zoom];
    for (index, button) in buttons.iter().enumerate() {
        button.setFrameOrigin(NSPoint::new(
            TRAFFIC_LIGHT_X + index as f64 * pitch,
            origin_y,
        ));
    }
}
