// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// reading aloud as a player of the system: the keys of a keyboard and of headphones, the panel of the desktop and its
// lock screen talk to it (MPRIS). the page hears maqros-player and decides itself. Android has PlayerService.kt
use maqros_core::{Error, Result};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};
use tauri::{AppHandle, Manager};
use zbus::blocking::{Connection, connection::Builder};
use zbus::zvariant::{ObjectPath, Value};
use zbus::{block_on, interface};

const NAME: &str = "org.mpris.MediaPlayer2.maqros";
const PATH: &str = "/org/mpris/MediaPlayer2";

pub struct Playing {
    pub title: String,
    pub author: String,
    pub cover: Option<PathBuf>,
    pub playing: bool,
}

/// It is on the bus only while a book is read aloud, or an empty player would stay in the panel.
#[derive(Default)]
pub struct Player(Mutex<Option<Connection>>);

impl Player {
    pub fn show(&self, app: &AppHandle, now: Playing) -> Result<()> {
        let mut bus = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(bus) = &*bus {
            return change(bus, now).map_err(failed);
        }
        let controls = Controls { app: app.clone(), now };
        let new = || -> zbus::Result<Connection> {
            Builder::session()?
                .serve_at(PATH, Program { app: app.clone() })?
                .serve_at(PATH, controls)?
                .name(NAME)?
                .build()
        };
        *bus = Some(new().map_err(failed)?);
        Ok(())
    }

    pub fn hide(&self) {
        let bus = self.0.lock().unwrap_or_else(PoisonError::into_inner).take();
        if let Some(bus) = bus {
            drop(bus.release_name(NAME)); // at once, the next book may want it
        }
    }
}

fn change(bus: &Connection, now: Playing) -> zbus::Result<()> {
    let shown = bus.object_server().interface::<_, Controls>(PATH)?;
    let mut controls = shown.get_mut();
    controls.now = now;
    block_on(async {
        controls.metadata_changed(shown.signal_emitter()).await?;
        controls.playback_status_changed(shown.signal_emitter()).await
    })
}

#[allow(clippy::needless_pass_by_value)] // for map_err
fn failed(error: zbus::Error) -> Error {
    Error::new(500, error.to_string())
}

struct Program {
    app: AppHandle,
}

#[interface(name = "org.mpris.MediaPlayer2")]
#[allow(clippy::unused_self)]
impl Program {
    fn raise(&self) {
        crate::show(&self.app);
    }

    fn quit(&self) {}

    #[zbus(property)]
    fn can_quit(&self) -> bool {
        false
    }

    #[zbus(property)]
    fn can_raise(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn has_track_list(&self) -> bool {
        false
    }

    #[zbus(property)]
    fn identity(&self) -> &'static str {
        "Maqros"
    }

    /// The name of its file in the menu, for the icon.
    #[zbus(property)]
    fn desktop_entry(&self) -> &'static str {
        "Maqros"
    }

    #[zbus(property)]
    fn supported_uri_schemes(&self) -> Vec<String> {
        Vec::new()
    }

    #[zbus(property)]
    fn supported_mime_types(&self) -> Vec<String> {
        Vec::new()
    }
}

struct Controls {
    app: AppHandle,
    now: Playing,
}

impl Controls {
    /// `what` is always one of the words below, never something from the bus.
    fn tell(&self, what: &str) {
        if let Some(window) = self.app.get_webview_window("main") {
            drop(
                window.eval(format!("window.dispatchEvent(new CustomEvent('maqros-player', {{ detail: '{what}' }}))")),
            );
        }
    }
}

/// One sentence is one step. A voice has no length and no place in seconds.
#[interface(name = "org.mpris.MediaPlayer2.Player")]
#[allow(clippy::unused_self)]
impl Controls {
    fn play(&self) {
        self.tell("play");
    }

    fn pause(&self) {
        self.tell("pause");
    }

    fn play_pause(&self) {
        self.tell("toggle");
    }

    fn stop(&self) {
        self.tell("stop");
    }

    fn next(&self) {
        self.tell("next");
    }

    fn previous(&self) {
        self.tell("previous");
    }

    fn seek(&self, _offset: i64) {}

    fn set_position(&self, _track: ObjectPath<'_>, _position: i64) {}

    fn open_uri(&self, _uri: &str) {}

    #[zbus(property)]
    fn playback_status(&self) -> &'static str {
        if self.now.playing { "Playing" } else { "Paused" }
    }

    #[zbus(property)]
    fn metadata(&self) -> HashMap<&'static str, Value<'_>> {
        let mut about = HashMap::from([
            ("mpris:trackid", ObjectPath::from_static_str_unchecked("/app/maqros/reader/book").into()),
            ("xesam:title", Value::from(self.now.title.as_str())),
        ]);
        if !self.now.author.is_empty() {
            about.insert("xesam:artist", vec![self.now.author.as_str()].into());
        }
        if let Some(cover) = self.now.cover.as_ref().and_then(|path| tauri::Url::from_file_path(path).ok()) {
            about.insert("mpris:artUrl", cover.to_string().into());
        }
        about
    }

    #[zbus(property)]
    fn rate(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn minimum_rate(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn maximum_rate(&self) -> f64 {
        1.0
    }

    #[zbus(property)]
    fn volume(&self) -> f64 {
        1.0
    }

    #[zbus(property(emits_changed_signal = "false"))]
    fn position(&self) -> i64 {
        0
    }

    #[zbus(property)]
    fn can_go_next(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_go_previous(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_play(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_pause(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_seek(&self) -> bool {
        false
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn can_control(&self) -> bool {
        true
    }
}
