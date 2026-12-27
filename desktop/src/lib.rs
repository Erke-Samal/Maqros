// SPDX-License-Identifier: AGPL-3.0-or-later
mod commands;

use commands::Shelf;
use maqros_core::Library;
use std::path::PathBuf;
use std::time::Duration;
use tauri::{Manager, WebviewWindow, WindowEvent, http};

/// The last page is saved a moment after it was turned, so the page first sends what it still has
/// and then says goodbye. A page that hangs is closed anyway.
fn close(window: WebviewWindow) {
    if window.eval("window.dispatchEvent(new Event('maqros-close'))").is_err() {
        drop(window.destroy());
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(1));
        drop(window.destroy()); // already closed = nothing happens
    });
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(|app| {
            // the tests keep their books in another folder
            let dir = match std::env::var_os("MAQROS_DATA_DIR") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().app_data_dir()?,
            };
            app.manage(Shelf::new(Library::open(&dir)?));
            Ok(())
        })
        // <img src="cover://localhost/id">, on another thread because the window must not wait for the disk
        .register_asynchronous_uri_scheme_protocol("cover", |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let cover = app.state::<Shelf>().lock().cover(request.uri().path().trim_start_matches('/'));
                let answer = http::Response::builder().header("X-Content-Type-Options", "nosniff");
                responder.respond(
                    match cover {
                        // a book gets its cover once, when it is added
                        Ok(jpeg) => answer
                            .header("Content-Type", "image/jpeg")
                            .header("Cache-Control", "private, max-age=31536000, immutable")
                            .body(jpeg),
                        Err(error) => answer.status(error.status).body(Vec::new()),
                    }
                    .expect("a correct answer"),
                );
            });
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event
                && let Some(window) = window.get_webview_window(window.label())
            {
                api.prevent_close();
                close(window);
            }
        })
        .invoke_handler(commands::all())
        .run(tauri::generate_context!())
        .expect("the window did not open");
}
