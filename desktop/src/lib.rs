// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
mod audio;
mod catalogs;
mod commands;
mod finder;
mod free;
mod language_files;
mod languages;
mod loads;
mod opened;
#[cfg(target_os = "linux")]
mod player;
mod sound;
mod sources;
#[cfg(mobile)]
mod system;
mod translator;
mod updates;
#[cfg(desktop)]
mod voice;
#[cfg(desktop)]
mod voices;

use catalogs::Catalogs;
use commands::{Calibre, Found, Index, OpenedLink, Parcels, Shelf, Words};
use finder::Finder;
use languages::Languages;
use maqros_core::{Dictionaries, Library, Search};
use opened::Opened;
use std::path::PathBuf;
#[cfg(desktop)]
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow, WindowEvent, http};
use tauri_plugin_deep_link::DeepLinkExt;
use translator::Translator;
use updates::Updates;

const SYNC_EVERY: Duration = Duration::from_secs(30);
const PAGE_SAVES: Duration = Duration::from_millis(500);

/// The last page is saved a moment after it was turned, so the page first sends what it still has
/// and then says goodbye. A page that hangs is closed anyway.
fn close(window: WebviewWindow) {
    #[cfg(desktop)]
    {
        window.state::<voice::Voice>().hush();
        window.state::<Arc<voices::Voices>>().hush();
        #[cfg(target_os = "linux")]
        window.state::<player::Player>().hide();
    }
    if window.eval("window.dispatchEvent(new Event('maqros-close'))").is_err() {
        drop(window.destroy());
        return;
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(1));
        drop(window.destroy()); // already closed = nothing happens
    });
}

/// The program was started again, with a link or without it: the window that is already open comes forward.
#[cfg(desktop)]
fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        drop(window.unminimize());
        drop(window.set_focus());
    }
}

/// Started again with books: "Open with" in a file manager.
#[cfg(desktop)]
fn open_files(app: &AppHandle, args: Vec<String>, folder: &str) {
    let files = opened::files_in(args, folder.as_ref());
    if files.is_empty() {
        return; // only a link, or nothing
    }
    app.state::<Opened>().add(files);
    if let Some(window) = app.get_webview_window("main") {
        drop(window.eval("window.dispatchEvent(new Event('maqros-file'))"));
    }
}

/// The books of the first start.
#[cfg(desktop)]
fn first_files() -> Opened {
    let opened = Opened::default();
    let args = std::env::args_os().map(|arg| arg.into_string().unwrap_or_default());
    opened.add(opened::files_in(args, &std::env::current_dir().unwrap_or_default()));
    opened
}

/// The books folder is compared with the library twice a minute, and at once when the reader
/// comes to the window or leaves it: a phone may stop the app soon after that.
struct Look(Mutex<Sender<()>>);

fn sync_in_background(app: &AppHandle) {
    let (look, looks) = mpsc::channel();
    app.manage(Look(Mutex::new(look)));
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            // an error is shown in the window about the folder, and here it is simply tried again
            if app.state::<Shelf>().lock().sync().is_ok_and(|changed| changed)
                && let Some(window) = app.get_webview_window("main")
            {
                drop(window.eval("window.dispatchEvent(new Event('maqros-sync'))"));
            }
            audio::share_in_background(&app);
            match looks.recv_timeout(SYNC_EVERY) {
                Ok(()) => std::thread::sleep(PAGE_SAVES), // the place of the page that the reader leaves goes along
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    });
}

/// maqros://read/<id>?at=<place>. The page takes the link itself: when it starts, and when it hears maqros-link.
fn listen_to_links(app: &AppHandle) -> Result<(), tauri_plugin_deep_link::Error> {
    let first = app.deep_link().get_current()?.unwrap_or_default();
    app.manage(OpenedLink::new(first.first().map(ToString::to_string)));
    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        handle.state::<OpenedLink>().set(event.urls().first().map(ToString::to_string));
        if let Some(window) = handle.get_webview_window("main") {
            drop(window.eval("window.dispatchEvent(new Event('maqros-link'))"));
        }
    });
    // an installed program is known to the system already, an AppImage has to tell where it is
    #[cfg(target_os = "linux")]
    if let Some(image) = std::env::var_os("APPIMAGE") {
        let handle = app.clone();
        std::thread::spawn(move || {
            drop(handle.deep_link().register_all());
            if let (Some(image), Ok(data)) = (image.to_str(), handle.path().data_dir()) {
                drop(opened::tell_system(image, &data.join("applications")));
            }
        });
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)] // a release changes nothing here
    let mut context = tauri::generate_context!();
    // the test of the second wall against code in a book takes the first one away
    #[cfg(debug_assertions)]
    if std::env::var_os("MAQROS_TEST_WITHOUT_CSP").is_some() {
        context.config_mut().app.security.csp = None;
    }
    let builder = tauri::Builder::default();
    // before everything else: a second start can bring a book while this one is still at its beginning
    #[cfg(desktop)]
    let builder = builder.manage(first_files());
    #[cfg(mobile)]
    let builder = builder.manage(Opened::default());
    // the first plugin, so a second start ends before it opens anything
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
        open_files(app, args, &folder);
        show(app);
    }));
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().pubkey(updates::key()).build());
    #[cfg(mobile)]
    let builder = builder.plugin(tauri_plugin_fs::init()).plugin(system::init());
    #[cfg(target_os = "linux")]
    let quiet = Arc::new(Mutex::new(None::<player::QuietPage>));
    #[cfg(target_os = "linux")]
    let made = quiet.clone();
    let app = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .setup(move |app| {
            // the window is here already
            #[cfg(target_os = "linux")]
            if let Some(quiet) = made.lock().ok().and_then(|mut quiet| quiet.take()) {
                quiet.end();
            }
            // the tests keep their books in another folder
            let dir = match std::env::var_os("MAQROS_DATA_DIR") {
                Some(dir) => PathBuf::from(dir),
                None => app.path().app_data_dir()?,
            };
            app.manage(Shelf::new(Library::open(&dir)?));
            app.manage(Parcels::default());
            app.manage(Calibre::default());
            app.manage(Found::default());
            app.manage(audio::Recordings::default());
            #[cfg(desktop)]
            {
                app.manage(voice::Voice::default());
                app.manage(Arc::new(voices::Voices::new(dir.join("voices"))));
            }
            #[cfg(target_os = "linux")]
            app.manage(player::Player::default());
            app.manage(Catalogs::new(app.path().app_cache_dir()?.join("downloads")));
            app.manage(Finder::new());
            app.manage(Translator::new());
            app.manage(Updates::new());
            app.manage(Languages::new(dir.join("languages")));
            app.manage(Index::new(Search::open(&dir)?));
            app.manage(Words::new(Dictionaries::open(&dir)?));
            listen_to_links(app.handle())?;
            sync_in_background(app.handle());
            Ok(())
        })
        // <img src="cover://localhost/id">, on another thread because the window must not wait for the disk
        .register_asynchronous_uri_scheme_protocol("cover", |context, request, responder| {
            let app = context.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let answer = http::Response::builder().header("X-Content-Type-Options", "nosniff");
                let id = request.uri().path().trim_start_matches('/');
                // catalog-12 = a picture from a catalog. the numbers begin again with every start, so it is not kept
                if let Some(link) = id.strip_prefix("catalog-") {
                    let cover = app.state::<Catalogs>().cover(&app.state::<Shelf>(), link);
                    let answer = answer.header("Cache-Control", "no-store");
                    responder.respond(
                        match cover {
                            Ok((kind, picture)) => answer.header("Content-Type", kind).body(picture),
                            Err(error) => answer.status(error.status).body(Vec::new()),
                        }
                        .expect("a correct answer"),
                    );
                    return;
                }
                // note-<id> = a picture cut out of a page
                let shelf = app.state::<Shelf>();
                let cover = match id.strip_prefix("note-") {
                    Some(note) => shelf.lock().picture(note),
                    None => shelf.lock().cover(id),
                };
                responder.respond(
                    match cover {
                        // a picture never changes, but a book can get another cover
                        Ok(jpeg) => answer
                            .header("Content-Type", "image/jpeg")
                            .header(
                                "Cache-Control",
                                if id.starts_with("note-") {
                                    "private, max-age=31536000, immutable"
                                } else {
                                    "no-cache"
                                },
                            )
                            .body(jpeg),
                        Err(error) => answer.status(error.status).body(Vec::new()),
                    }
                    .expect("a correct answer"),
                );
            });
        })
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                if let Some(window) = window.get_webview_window(window.label()) {
                    api.prevent_close();
                    close(window);
                }
            }
            WindowEvent::Focused(_) => {
                if let Some(look) = window.try_state::<Look>() {
                    drop(look.0.lock().map(|look| look.send(())));
                }
            }
            _ => {}
        })
        .invoke_handler(commands::all())
        .build(context)
        .expect("the window did not open");
    #[cfg(target_os = "linux")]
    if let Ok(mut quiet) = quiet.lock() {
        *quiet = Some(player::QuietPage::start());
    }
    app.run(|_, _| {});
}
