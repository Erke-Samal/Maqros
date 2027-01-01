// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what sounds as a player of the system, a voice or an audiobook: the keys of a keyboard and of headphones, the panel of the desktop and its
// lock screen talk to it (MPRIS). the page hears maqros-player and decides itself. Android has PlayerService.kt
use crate::audio::Place;
use maqros_core::{Error, Result};
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};
use std::time::Instant;
use tauri::{AppHandle, Manager};
use zbus::blocking::{Connection, connection::Builder};
use zbus::object_server::SignalEmitter;
use zbus::zvariant::{ObjectPath, Value};
use zbus::{block_on, interface};

const NAME: &str = "org.mpris.MediaPlayer2.maqros";
const PATH: &str = "/org/mpris/MediaPlayer2";

pub struct Playing {
    pub title: String,
    pub author: String,
    pub cover: Option<PathBuf>,
    pub playing: bool,
    /// Inside the chapter. A voice has none.
    pub place: Option<Place>,
}

/// It is on the bus only while a book is open for listening, or an empty player would stay in the panel.
#[derive(Default)]
pub struct Player(Mutex<Option<Connection>>);

impl Player {
    pub fn show(&self, app: &AppHandle, now: Playing) -> Result<()> {
        let mut bus = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(bus) = &*bus {
            return change(bus, now).map_err(failed);
        }
        let controls = Controls { app: app.clone(), now, since: Instant::now(), track: 1 };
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
    let to = shown.signal_emitter();
    let expected = controls.seconds();
    let length = |playing: &Playing| playing.place.map(|place| place.length);
    let is_new = controls.now.title != now.title || length(&controls.now) != length(&now);
    let had_place = controls.now.place.is_some();
    controls.now = now;
    controls.since = Instant::now();
    controls.track += u32::from(is_new);
    let jumped = is_new || (controls.seconds() - expected).abs() > 1.0;
    block_on(async {
        controls.metadata_changed(to).await?;
        controls.rate_changed(to).await?;
        controls.minimum_rate_changed(to).await?;
        controls.maximum_rate_changed(to).await?;
        if had_place != controls.now.place.is_some() {
            controls.can_seek_changed(to).await?;
        }
        controls.playback_status_changed(to).await?;
        // the panel counts the seconds itself and hears only about jumps
        if jumped && controls.now.place.is_some() { Controls::seeked(to, controls.position()).await } else { Ok(()) }
    })
}

#[allow(clippy::needless_pass_by_value)] // for map_err
fn failed(error: zbus::Error) -> Error {
    Error::new(500, error.to_string())
}

/// WebKit shows its own player for every `<audio>`: a second one, without the slider. No setting switches it off,
/// but only the process of the page does it. So that process starts with an address of the bus that leads nowhere,
/// and Maqros gets the right one back as soon as the window is there.
pub struct QuietPage(Option<OsString>);

const BUS: &str = "DBUS_SESSION_BUS_ADDRESS";

impl QuietPage {
    pub fn start() -> Self {
        // the window asks for the bus too, for a screen reader for example. glib keeps one connection for everybody
        if let Ok(bus) = gio::bus_get_sync(gio::BusType::Session, gio::Cancellable::NONE) {
            std::mem::forget(bus);
        }
        let before = std::env::var_os(BUS);
        // SAFETY: the program is only starting: between start and end nothing but the window is made, and that on
        // this thread. The plugins have read the address already
        unsafe { std::env::set_var(BUS, "unix:path=/dev/null") };
        Self(before)
    }

    pub fn end(self) {
        // SAFETY: as in start
        unsafe {
            match self.0 {
                Some(address) => std::env::set_var(BUS, address),
                None => std::env::remove_var(BUS),
            }
        }
    }
}

#[allow(clippy::cast_possible_truncation)]
fn micro(seconds: f64) -> i64 {
    (seconds * MICRO) as i64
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

const MICRO: f64 = 1_000_000.0;

struct Controls {
    app: AppHandle,
    now: Playing,
    /// When `now` was told.
    since: Instant,
    /// Grows with every chapter: an order from the bus can be late.
    track: u32,
}

impl Controls {
    fn tell(&self, what: &str) {
        self.order(what, None);
    }

    /// `what` is always one of the words below, never something from the bus.
    fn order(&self, what: &str, seconds: Option<f64>) {
        let detail = serde_json::json!({ "what": what, "seconds": seconds });
        if let Some(window) = self.app.get_webview_window("main") {
            drop(
                window.eval(format!("window.dispatchEvent(new CustomEvent('maqros-player', {{ detail: {detail} }}))")),
            );
        }
    }

    fn seconds(&self) -> f64 {
        let Some(Place { seconds, length, rate }) = self.now.place else { return 0.0 };
        let passed = if self.now.playing { self.since.elapsed().as_secs_f64() * rate } else { 0.0 };
        (seconds + passed).min(length)
    }

    fn track(&self) -> ObjectPath<'static> {
        ObjectPath::from_string_unchecked(format!("/app/maqros/reader/track/{}", self.track))
    }
}

/// One step is a sentence or some seconds, the page knows. A voice has no length and no place in seconds.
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

    /// Also over the ends of the chapter.
    #[allow(clippy::cast_precision_loss)]
    fn seek(&self, offset: i64) {
        if self.now.place.is_some() {
            self.order("by", Some(offset as f64 / MICRO));
        }
    }

    #[allow(clippy::needless_pass_by_value, clippy::cast_precision_loss)]
    fn set_position(&self, track: ObjectPath<'_>, position: i64) {
        let seconds = position as f64 / MICRO;
        if track == self.track() && self.now.place.is_some_and(|place| (0.0..=place.length).contains(&seconds)) {
            self.order("to", Some(seconds));
        }
    }

    #[zbus(signal)]
    async fn seeked(to: &SignalEmitter<'_>, position: i64) -> zbus::Result<()>;

    fn open_uri(&self, _uri: &str) {}

    #[zbus(property)]
    fn playback_status(&self) -> &'static str {
        if self.now.playing { "Playing" } else { "Paused" }
    }

    #[zbus(property)]
    fn metadata(&self) -> HashMap<&'static str, Value<'_>> {
        let mut about = HashMap::from([
            ("mpris:trackid", self.track().into()),
            ("xesam:title", Value::from(self.now.title.as_str())),
        ]);
        if let Some(place) = self.now.place {
            about.insert("mpris:length", micro(place.length).into());
        }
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
        self.now.place.map_or(1.0, |place| place.rate)
    }

    /// The same as the rate = it is changed only in Maqros.
    #[zbus(property)]
    fn minimum_rate(&self) -> f64 {
        self.rate()
    }

    #[zbus(property)]
    fn maximum_rate(&self) -> f64 {
        self.rate()
    }

    #[zbus(property)]
    fn volume(&self) -> f64 {
        1.0
    }

    #[zbus(property(emits_changed_signal = "false"))]
    fn position(&self) -> i64 {
        micro(self.seconds())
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
        self.now.place.is_some()
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn can_control(&self) -> bool {
        true
    }
}
