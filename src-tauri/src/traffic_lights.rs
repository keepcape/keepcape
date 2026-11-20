//! Places the macOS traffic lights where Electron does.
//!
//! Electron `trafficLightPosition: { x: 10, y: 15 }` is the margin from the
//! top-left of the window to the top-left of the buttons. The title bar is
//! `buttonHeight + 2 * y`, so the buttons are centered in that band.
//!
//! Tao's `traffic_light_position` only grows the title bar by `y` and leaves
//! the buttons on the system baseline, which sits higher than Electron.
//!
//! The side follows `windowTitlebarLayoutDirection`, which is the title bar
//! AppKit actually uses for the close, minimize, and zoom buttons. The web
//! view's `dir` does not move them.

use objc2_app_kit::{NSUserInterfaceLayoutDirection, NSWindow, NSWindowButton};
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

pub fn caption_side(window: &WebviewWindow) -> &'static str {
    let Ok(ns_window) = window.ns_window() else {
        return "left";
    };
    if unsafe { is_rtl(&*ns_window.cast()) } {
        "right"
    } else {
        "left"
    }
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

unsafe fn is_rtl(window: &NSWindow) -> bool {
    window.windowTitlebarLayoutDirection() == NSUserInterfaceLayoutDirection::RightToLeft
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
    let Some(host) = close.superview() else {
        return;
    };
    let Some(container) = host.superview() else {
        return;
    };

    let close_frame = close.frame();
    let miniaturize_frame = miniaturize.frame();
    let button_height = close_frame.size.height;
    let button_width = close_frame.size.width;
    let pitch = (miniaturize_frame.origin.x - close_frame.origin.x).abs();
    if button_height < 1.0 || button_width < 1.0 || pitch <= 1.0 {
        return;
    }

    let rtl = is_rtl(window);
    let mut container_frame = container.frame();
    container_frame.size.height = button_height + 2.0 * TRAFFIC_LIGHT_Y;
    // Pin the title bar to the top of the window. Cocoa's origin is the bottom left.
    container_frame.origin.y = window.frame().size.height - container_frame.size.height;
    container.setFrame(container_frame);

    let host_width = host.frame().size.width;
    if let Some(origin_x) = cluster_origin_x(host_width, container_frame.size.width, rtl) {
        let mut host_frame = host.frame();
        host_frame.origin.x = origin_x;
        host.setFrame(host_frame);
    }

    let origin_y = (container_frame.size.height - button_height) / 2.0;
    let buttons = [close, miniaturize, zoom];
    for (index, button) in buttons.iter().enumerate() {
        button.setFrameOrigin(NSPoint::new(
            button_origin_x(index, pitch, button_width, host_width, rtl),
            origin_y,
        ));
    }
}

/// X of button `index` in its superview. Index 0 is the close button, on the outer edge.
fn button_origin_x(index: usize, pitch: f64, button_width: f64, host_width: f64, rtl: bool) -> f64 {
    if rtl {
        host_width - TRAFFIC_LIGHT_X - button_width - index as f64 * pitch
    } else {
        TRAFFIC_LIGHT_X + index as f64 * pitch
    }
}

/// Moves a button cluster that is narrower than the title bar to the right edge.
/// A full-width host already shares the title bar's coordinate space.
fn cluster_origin_x(host_width: f64, container_width: f64, rtl: bool) -> Option<f64> {
    if !rtl || host_width + 1.0 >= container_width {
        return None;
    }
    Some(container_width - host_width)
}

#[cfg(test)]
mod tests {
    use super::{button_origin_x, cluster_origin_x};

    #[test]
    fn places_the_close_button_on_the_left_for_ltr() {
        assert_eq!(button_origin_x(0, 20.0, 14.0, 800.0, false), 10.0);
        assert_eq!(button_origin_x(1, 20.0, 14.0, 800.0, false), 30.0);
        assert_eq!(button_origin_x(2, 20.0, 14.0, 800.0, false), 50.0);
    }

    #[test]
    fn places_the_close_button_on_the_outer_right_for_rtl() {
        assert_eq!(button_origin_x(0, 20.0, 14.0, 800.0, true), 776.0);
        assert_eq!(button_origin_x(1, 20.0, 14.0, 800.0, true), 756.0);
        assert_eq!(button_origin_x(2, 20.0, 14.0, 800.0, true), 736.0);
    }

    #[test]
    fn slides_a_narrow_cluster_to_the_right_edge() {
        assert_eq!(cluster_origin_x(70.0, 800.0, true), Some(730.0));
        assert_eq!(cluster_origin_x(70.0, 800.0, false), None);
        assert_eq!(cluster_origin_x(800.0, 800.0, true), None);
    }
}
