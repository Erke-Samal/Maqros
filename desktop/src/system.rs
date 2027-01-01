// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what only Android can do. the other half is SystemPlugin.kt in gen/android
use crate::opened::Opened;
use maqros_core::{Error, Result, is_audio_name};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};
use tauri::plugin::{Builder, PluginHandle, TauriPlugin};
use tauri::{AppHandle, Manager, Wry};

pub struct System {
    android: PluginHandle<Wry>,
    books: Mutex<Vec<PickedBook>>, // the last choice of the reader
}

#[derive(Clone, Deserialize)]
pub struct PickedBook {
    uri: String,
    pub name: String,
    pub size: u64,
}

#[derive(Deserialize)]
struct PickedBooks {
    books: Vec<PickedBook>,
}

#[derive(Serialize)]
struct Copy<'a> {
    uri: &'a str,
    to: &'a Path,
}

#[derive(Deserialize)]
struct Picked {
    path: Option<PathBuf>,
}

#[derive(Serialize)]
struct Bars<'a> {
    color: &'a str,
    foot: &'a str,
    dark: bool,
}

#[derive(Serialize)]
struct Words<'a> {
    text: &'a str,
}

#[derive(Serialize)]
struct Sent<'a> {
    path: &'a Path,
}

#[derive(Deserialize)]
struct Started {
    opened: bool,
}

#[derive(Serialize)]
struct Switch {
    on: bool,
}

#[derive(Serialize)]
struct Light {
    light: f32,
}

#[derive(Serialize)]
struct Turn<'a> {
    how: &'a str,
}

#[derive(Deserialize)]
struct Colors {
    colors: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct Speech<'a> {
    text: &'a str,
    lang: &'a str,
    rate: f64,
}

#[derive(Serialize)]
struct Playing<'a> {
    title: &'a str,
    author: &'a str,
    cover: Option<&'a Path>,
    color: &'a str,
    playing: bool,
    place: Option<crate::audio::Place>,
}

#[derive(Deserialize)]
struct Spoken {
    ended: bool,
}

impl System {
    /// None = the reader changed their mind, or did not let Maqros work with files.
    pub fn pick_folder(&self) -> Result<Option<PathBuf>> {
        self.ask::<Picked>("pick", ()).map(|picked| picked.path)
    }

    pub fn pick_books(&self) -> Result<Vec<PickedBook>> {
        let books = self.ask::<PickedBooks>("pickBooks", ())?.books;
        self.books.lock().unwrap_or_else(PoisonError::into_inner).clone_from(&books);
        Ok(books)
    }

    /// The copy of a chosen book and its name. There is one copy at a time, `take_book` makes it.
    pub fn picked_book(&self, app: &AppHandle, number: usize) -> Result<(PathBuf, String)> {
        let books = self.books.lock().unwrap_or_else(PoisonError::into_inner);
        let book = books.get(number).ok_or_else(|| Error::new(404, "no such chosen book"))?;
        Ok((picked_folder(app)?.join(number.to_string()), book.name.clone()))
    }

    pub fn take_book(&self, app: &AppHandle, number: usize) -> Result<(PathBuf, String)> {
        let (path, name) = self.picked_book(app, number)?;
        forget_books(app)?;
        fs::create_dir_all(picked_folder(app)?)?;
        let uri = self.books.lock().unwrap_or_else(PoisonError::into_inner)[number].uri.clone();
        self.ask::<serde_json::Value>("copyBook", Copy { uri: &uri, to: &path })?;
        Ok((path, name))
    }

    /// Copies the chosen files of one or more audiobooks. `tell` gets the bytes that are ready and all of them, its
    /// false stops it. None = nothing was chosen, or it was stopped.
    pub fn pick_audio(&self, app: &AppHandle, mut tell: impl FnMut(u64, u64) -> bool) -> Result<Option<Vec<PathBuf>>> {
        let files = self.ask::<PickedBooks>("pickBooks", ())?.books;
        let files: Vec<_> = files.into_iter().filter(|file| is_audio_name(&file.name)).collect();
        let Some(first) = files.first() else { return Ok(None) };
        let cache = cache_folder(app, "picked-audio")?;
        drop(fs::remove_dir_all(&cache));
        // without tags the folder is the name of the book
        let name = file_name(&first.name);
        let book = cache.join(Path::new(&name).file_stem().unwrap_or_default());
        let total = files.iter().map(|file| file.size).sum();
        let (mut paths, mut done) = (Vec::new(), 0);
        for file in &files {
            // 01.mp3 of the second disc must not take the place of 01.mp3 of the first one
            let mut discs = (1..).map(|disc| book.join(format!("CD {disc}")).join(file_name(&file.name)));
            let to = discs.find(|to| !to.exists()).ok_or_else(|| Error::new(500, "no name for the file"))?;
            fs::create_dir_all(to.parent().unwrap_or(&book))?;
            self.ask::<serde_json::Value>("copyBook", Copy { uri: &file.uri, to: &to })?;
            done += file.size;
            paths.push(to);
            if !tell(done, total) {
                drop(fs::remove_dir_all(&cache));
                return Ok(None);
            }
        }
        Ok(Some(paths))
    }

    /// Copies the books that other programs gave: they may be read only while this program is open.
    /// One that can't be read does not stop the others.
    pub fn take_opened(&self, app: &AppHandle, opened: &Opened) -> Result<()> {
        let folder = cache_folder(app, "opened")?;
        let mut failed = None;
        for book in self.ask::<PickedBooks>("openedBooks", ())?.books {
            fs::create_dir_all(&folder)?;
            let added = opened.add(|number| {
                let mut to = folder.join(number.to_string());
                if is_audio_name(&book.name) {
                    // the ending says what it is, and without tags the name is the title
                    to = folder.join(format!("audio-{number}"));
                    fs::create_dir_all(&to)?;
                    to.push(file_name(&book.name));
                }
                self.ask::<serde_json::Value>("copyBook", Copy { uri: &book.uri, to: &to })?;
                Ok((book.name.clone(), to))
            });
            failed = failed.or(added.err());
        }
        match failed {
            Some(error) if !opened.is_waiting() => Err(error),
            _ => Ok(()),
        }
    }

    pub fn paint_bars(&self, color: &str, foot: &str, dark: bool) -> Result<()> {
        self.ask::<serde_json::Value>("paintBars", Bars { color, foot, dark }).map(drop)
    }

    pub fn full_screen(&self, on: bool) -> Result<()> {
        self.ask::<serde_json::Value>("fullScreen", Switch { on }).map(drop)
    }

    /// false = this phone has no Google Translate.
    pub fn translate_text(&self, text: &str) -> Result<bool> {
        self.ask::<Started>("translateText", Words { text }).map(|answer| answer.opened)
    }

    /// The other program reads the file later, so the last one stays until the next.
    pub fn share_picture(&self, app: &AppHandle, name: &str, jpeg: &[u8]) -> Result<()> {
        let folder = cache_folder(app, "shared")?;
        if folder.exists() {
            fs::remove_dir_all(&folder)?;
        }
        fs::create_dir_all(&folder)?;
        // the name of a book must not lead out of the folder
        let name: String =
            name.chars().map(|one| if one.is_alphanumeric() || " .-_".contains(one) { one } else { ' ' }).collect();
        let name = name.trim().trim_matches('.');
        let path = folder.join(if name.is_empty() { "picture.jpg" } else { name });
        fs::write(&path, jpeg)?;
        self.ask::<serde_json::Value>("sharePicture", Sent { path: &path }).map(drop)
    }

    /// false = this phone has no Anki. It reads the file later, so the last one stays until the next.
    pub fn open_deck(&self, app: &AppHandle, deck: &[u8]) -> Result<bool> {
        let folder = cache_folder(app, "cards")?;
        fs::create_dir_all(&folder)?;
        let path = folder.join("cards.apkg");
        fs::write(&path, deck)?;
        self.ask::<Started>("openDeck", Sent { path: &path }).map(|answer| answer.opened)
    }

    pub fn keep_screen(&self, on: bool) -> Result<()> {
        self.ask::<serde_json::Value>("keepScreen", Switch { on }).map(drop)
    }

    /// Selected text gets only the menu of the page.
    pub fn own_menu(&self, on: bool) -> Result<()> {
        self.ask::<serde_json::Value>("ownMenu", Switch { on }).map(drop)
    }

    pub fn turn_screen(&self, how: &str) -> Result<()> {
        self.ask::<serde_json::Value>("turnScreen", Turn { how }).map(drop)
    }

    /// From 0 to 1, -1 = as bright as the phone wants. Only the window of Maqros, the phone keeps its own light.
    pub fn screen_light(&self, light: f32) -> Result<()> {
        self.ask::<serde_json::Value>("screenLight", Light { light }).map(drop)
    }

    /// The page hears maqros-volume instead of a change of the sound.
    pub fn take_volume_keys(&self, on: bool) -> Result<()> {
        self.ask::<serde_json::Value>("takeVolumeKeys", Switch { on }).map(drop)
    }

    /// The colors of the wallpaper. None = this Android is older than 12.
    pub fn colors(&self) -> Result<Option<serde_json::Value>> {
        self.ask::<Colors>("colors", ()).map(|answer| answer.colors)
    }

    /// Waits for the end of the sentence. false = it was stopped before the end.
    pub fn say(&self, text: &str, lang: &str, rate: f64) -> Result<bool> {
        self.ask::<Spoken>("say", Speech { text, lang, rate }).map(|spoken| spoken.ended)
    }

    pub fn hush(&self) -> Result<()> {
        self.ask::<serde_json::Value>("hush", ()).map(drop)
    }

    /// On the lock screen, see PlayerService.kt. The page hears maqros-player.
    pub fn show_player(
        &self,
        title: &str,
        author: &str,
        cover: Option<&Path>,
        color: &str,
        playing: bool,
        place: Option<crate::audio::Place>,
    ) -> Result<()> {
        self.ask::<serde_json::Value>("showPlayer", Playing { title, author, cover, color, playing, place }).map(drop)
    }

    pub fn hide_player(&self) -> Result<()> {
        self.ask::<serde_json::Value>("hidePlayer", ()).map(drop)
    }

    fn ask<T: serde::de::DeserializeOwned>(&self, command: &str, args: impl Serialize) -> Result<T> {
        self.android.run_mobile_plugin(command, args).map_err(|error| Error::new(400, error.to_string()))
    }
}

/// A name from another program is not a path.
fn file_name(name: &str) -> String {
    let name: String = name.chars().map(|c| if c == '/' || c.is_control() { '_' } else { c }).collect();
    let extra = name.chars().count().saturating_sub(80); // the ending is at the end
    name.chars().skip(extra).collect()
}

fn cache_folder(app: &AppHandle, name: &str) -> Result<PathBuf> {
    Ok(app.path().app_cache_dir().map_err(|error| Error::new(500, error.to_string()))?.join(name))
}

fn picked_folder(app: &AppHandle) -> Result<PathBuf> {
    cache_folder(app, "picked")
}

/// The book is in the library now, its copy in the cache is not needed.
pub fn forget_opened(app: &AppHandle, number: usize) {
    if let Ok(folder) = cache_folder(app, "opened") {
        drop(fs::remove_file(folder.join(number.to_string())));
    }
}

/// The copies in the cache are not needed after the book is added.
pub fn forget_books(app: &AppHandle) -> Result<()> {
    let folder = picked_folder(app)?;
    if folder.is_dir() { Ok(fs::remove_dir_all(folder)?) } else { Ok(()) }
}

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("system")
        .setup(|app, api| {
            let android = api.register_android_plugin("app.maqros.reader", "SystemPlugin")?;
            app.manage(System { android, books: Mutex::default() });
            // the program was closed while it added a book
            drop(forget_books(app));
            drop(cache_folder(app, "opened").map(fs::remove_dir_all));
            drop(cache_folder(app, "picked-audio").map(fs::remove_dir_all));
            Ok(())
        })
        .build()
}
