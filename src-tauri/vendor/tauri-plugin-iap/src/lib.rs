use tauri::{
    Manager, Runtime,
    plugin::{Builder, TauriPlugin},
};

pub use models::*;

// Windows ships without Microsoft Store IAP. Keep the plugin so capability
// files that mention `iap:default` still validate, and use the same stub as Linux.
#[cfg(any(target_os = "linux", target_os = "windows"))]
mod desktop;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(mobile)]
mod mobile;

pub(crate) mod commands;
mod error;
#[cfg(desktop)]
pub(crate) mod listeners;
mod models;

pub use error::{Error, Result};

#[cfg(any(target_os = "linux", target_os = "windows"))]
use desktop::Iap;
#[cfg(target_os = "macos")]
use macos::Iap;
#[cfg(mobile)]
use mobile::Iap;

/// Extensions to [`tauri::App`], [`tauri::AppHandle`] and [`tauri::Window`] to access the iap APIs.
pub trait IapExt<R: Runtime> {
    fn iap(&self) -> &Iap<R>;
}

impl<R: Runtime, T: Manager<R>> crate::IapExt<R> for T {
    fn iap(&self) -> &Iap<R> {
        self.state::<Iap<R>>().inner()
    }
}

/// Initializes the plugin.
#[must_use]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("iap")
        .invoke_handler(tauri::generate_handler![
            commands::initialize,
            commands::get_products,
            commands::purchase,
            commands::restore_purchases,
            commands::acknowledge_purchase,
            commands::consume_purchase,
            commands::get_product_status,
            #[cfg(desktop)]
            listeners::register_listener,
            #[cfg(desktop)]
            listeners::remove_listener,
        ])
        .setup(|app, api| {
            #[cfg(desktop)]
            listeners::init();
            #[cfg(target_os = "macos")]
            let iap = macos::init(app, &api)?;
            #[cfg(mobile)]
            let iap = mobile::init(app, &api)?;
            #[cfg(any(target_os = "linux", target_os = "windows"))]
            let iap = desktop::init(app, &api)?;
            app.manage(iap);
            Ok(())
        })
        .build()
}
