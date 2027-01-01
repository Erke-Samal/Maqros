// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Books to listen to: what the page can ask for them. A recording can be gigabytes, so nobody waits for its copy:
//! the shelf is locked only for a moment at the end.
use crate::commands::Shelf;
#[cfg(desktop)]
use crate::commands::pick_folder;
use crate::opened::Opened;
use crate::sound::Sound;
use maqros_core::{
    Audio, Book, Error, FoundAudio, Library, Result, audio_in, copy_audio, copy_audio_home, share_audio,
};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};
use tauri::ipc::Response;
use tauri::{AppHandle, Manager, State, command};
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;

const TELL_EVERY: Duration = Duration::from_millis(100);

#[derive(Default)]
pub struct Recordings {
    /// Everything that was chosen since the start, so a number never means another book.
    found: Mutex<Vec<FoundAudio>>,
    /// Grows when the reader stops the copying.
    stops: AtomicUsize,
    sound: Mutex<Option<Sound>>,
    sharing: AtomicBool,
    /// The reader goes to another folder now, nothing is moved into the old one.
    leaving: AtomicBool,
}

impl Recordings {
    fn found(&self) -> MutexGuard<'_, Vec<FoundAudio>> {
        self.found.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn keep(&self, books: Vec<FoundAudio>) -> Vec<FoundAudio> {
        let mut found = self.found();
        let first = found.len();
        for mut book in books {
            book.number = found.len();
            found.push(book);
        }
        found[first..].to_vec()
    }

    fn book(&self, number: usize) -> Result<FoundAudio> {
        self.found().get(number).cloned().ok_or_else(|| Error::new(404, "this book was not chosen"))
    }

    /// Says true until the reader stops what began now.
    fn until_stopped(&self) -> impl Fn() -> bool + '_ {
        let now = self.stops.load(Ordering::Relaxed);
        move || self.stops.load(Ordering::Relaxed) == now
    }
}

/// `tell` is called for every megabyte, its false stops the copying.
fn add(
    shelf: &Shelf,
    found: &FoundAudio,
    title: &str,
    author: Option<&str>,
    tell: impl FnMut(u64) -> bool,
) -> Result<Option<Book>> {
    let dir = shelf.lock().audio_dir_for_new();
    // the files that a phone has taken out of other programs are copies already
    match copy_audio(found, &dir, cfg!(desktop), tell) {
        Err(error) if error.status == 499 => Ok(None),
        copy => shelf.lock().add_audio(copy?, title, author).map(Some),
    }
}

/// The page hears how much is ready, but not for every megabyte.
struct Progress<'a> {
    app: &'a AppHandle,
    total: u64,
    last: Option<Instant>,
}

impl<'a> Progress<'a> {
    fn new(app: &'a AppHandle, total: u64) -> Self {
        Progress { app, total, last: None }
    }

    fn tell(&mut self, done: u64) {
        if done < self.total && self.last.is_some_and(|last| last.elapsed() < TELL_EVERY) {
            return;
        }
        self.last = Some(Instant::now());
        if let Some(window) = self.app.get_webview_window("main") {
            let detail = format!("{{ done: {done}, total: {} }}", self.total);
            drop(window.eval(format!("window.dispatchEvent(new CustomEvent('maqros-audio', {{ detail: {detail} }}))")));
        }
    }
}

#[cfg(desktop)]
fn choose(app: &AppHandle, folder: bool) -> Result<Option<Vec<PathBuf>>> {
    if folder {
        return Ok(pick_folder(app)?.map(|folder| vec![folder]));
    }
    // the window of the system can't be clicked from a test
    if let Some(file) = std::env::var_os("MAQROS_PICK_FILE") {
        return Ok(Some(vec![file.into()]));
    }
    let files = app.dialog().file().add_filter("M4B, M4A, MP3", &["m4b", "m4a", "mp3"]).blocking_pick_files();
    let path =
        |file: tauri_plugin_dialog::FilePath| file.into_path().map_err(|error| Error::new(400, error.to_string()));
    files.map(|files| files.into_iter().map(path).collect()).transpose()
}

/// The files of another program can not be read as files, so they are copied here first, and later only moved.
#[cfg(mobile)]
fn choose(app: &AppHandle, _folder: bool) -> Result<Option<Vec<PathBuf>>> {
    let recordings = app.state::<Recordings>();
    let goes_on = recordings.until_stopped();
    let mut progress = None;
    app.state::<crate::system::System>().pick_audio(app, |done, total| {
        progress.get_or_insert_with(|| Progress::new(app, total)).tell(done);
        goes_on()
    })
}

/// Where a recording stands inside its chapter, for the player of the system.
#[derive(Clone, Copy, serde::Serialize, serde::Deserialize)]
#[cfg_attr(not(any(target_os = "linux", mobile)), allow(dead_code))]
pub struct Place {
    pub seconds: f64,
    pub length: f64,
    pub rate: f64,
}

/// null = the reader closed the window.
#[command(async)]
pub fn choose_audio(app: AppHandle, recordings: State<Recordings>, folder: bool) -> Result<Option<Vec<FoundAudio>>> {
    let Some(chosen) = choose(&app, folder)? else { return Ok(None) };
    Ok(Some(recordings.keep(audio_in(&chosen)?)))
}

/// Files from another program, see `opened_books`.
#[command(async)]
pub fn opened_audio(
    opened: State<Opened>,
    recordings: State<Recordings>,
    numbers: Vec<usize>,
) -> Result<Vec<FoundAudio>> {
    let files: Result<Vec<_>> =
        numbers.into_iter().map(|number| Ok(opened.book(number)?.path().to_path_buf())).collect();
    Ok(recordings.keep(audio_in(&files?)?))
}

/// Empty = it has no picture.
#[command(async)]
pub fn found_audio_cover(recordings: State<Recordings>, number: usize) -> Result<Response> {
    Ok(Response::new(recordings.book(number)?.cover()?.unwrap_or_default()))
}

/// null = the reader stopped it.
#[command(async)]
pub fn add_audio(
    app: AppHandle,
    shelf: State<Shelf>,
    recordings: State<Recordings>,
    number: usize,
    title: &str,
    author: Option<&str>,
) -> Result<Option<Book>> {
    let found = recordings.book(number)?;
    let goes_on = recordings.until_stopped();
    let mut progress = Progress::new(&app, found.size);
    let book = add(&shelf, &found, title, author, |done| {
        progress.tell(done);
        goes_on()
    })?;
    share_in_background(&app);
    Ok(book)
}

#[command]
pub fn cancel_audio(recordings: State<Recordings>) {
    recordings.stops.fetch_add(1, Ordering::Relaxed);
}

#[command(async)]
pub fn audio(shelf: State<Shelf>, id: &str) -> Result<Audio> {
    shelf.lock().audio(id)
}

/// The address of a part for <audio>. The first question starts the server, who never listens has none.
#[command(async)]
pub fn audio_url(
    app: AppHandle,
    shelf: State<Shelf>,
    recordings: State<Recordings>,
    id: &str,
    part: usize,
) -> Result<String> {
    shelf.lock().audio_part(id, part)?; // the page hears why it can not play
    let mut sound = recordings.sound.lock().unwrap_or_else(PoisonError::into_inner);
    if sound.is_none() {
        let find = move |id: &str, part| app.state::<Shelf>().lock().audio_part(id, part).ok();
        *sound = Some(Sound::start(find)?);
    }
    let sound = sound.as_ref().ok_or_else(|| Error::new(500, "no sound"))?;
    Ok(sound.address(id, part))
}

#[command(async)]
pub fn set_audio_speed(shelf: State<Shelf>, id: &str, speed: f64) -> Result<()> {
    shelf.lock().set_audio_speed(id, speed)
}

#[command(async)]
pub fn set_part_seconds(shelf: State<Shelf>, id: &str, part: usize, seconds: f64) -> Result<()> {
    shelf.lock().set_part_seconds(id, part, seconds)
}

#[command(async)]
pub fn add_listening(shelf: State<Shelf>, id: &str, day: &str, seconds: u32) -> Result<()> {
    shelf.lock().add_listening(id, day, seconds)
}

#[command(async)]
pub fn audio_size(shelf: State<Shelf>) -> Result<u64> {
    shelf.lock().audio_size()
}

#[command(async)]
pub fn audio_sync(shelf: State<Shelf>) -> Result<bool> {
    shelf.lock().audio_sync()
}

#[command(async)]
pub fn set_audio_sync(app: AppHandle, shelf: State<Shelf>, on: bool) -> Result<()> {
    shelf.lock().set_audio_sync(on)?;
    share_in_background(&app);
    Ok(())
}

/// Moves the recordings to the folder that the devices share, if the reader wants it. It can take many minutes, so it
/// has its own thread. What failed is tried again after the next look at the folder.
pub fn share_in_background(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let recordings = app.state::<Recordings>();
        if recordings.sharing.swap(true, Ordering::Acquire) {
            return;
        }
        let shelf = app.state::<Shelf>();
        share_all(&shelf, &recordings.leaving);
        recordings.sharing.store(false, Ordering::Release);
    });
}

/// While a big book goes, the reader can turn it off or choose another folder, so the library is asked again for every
/// book, and once more before its files change their place.
fn share_all(shelf: &Shelf, leaving: &AtomicBool) {
    let mut tried = HashSet::new();
    let pairs = |library: &Library| {
        if leaving.load(Ordering::SeqCst) { Vec::new() } else { library.audio_to_share().unwrap_or_default() }
    };
    loop {
        let next = pairs(&shelf.lock()).into_iter().find(|pair| !tried.contains(pair));
        let Some(pair) = next else { break };
        let wanted = || {
            let library = shelf.lock();
            pairs(&library).contains(&pair).then_some(library)
        };
        drop(share_audio(&pair.0, &pair.1, |_| {}, wanted));
        tried.insert(pair);
    }
}

/// Gigabytes of recordings from the common folder are copied first, so the library is free meanwhile.
pub fn change_books_folder(app: &AppHandle, folder: Option<&Path>) -> Result<()> {
    let recordings = app.state::<Recordings>();
    recordings.leaving.store(true, Ordering::SeqCst);
    let result = change_folder(&app.state::<Shelf>(), folder);
    recordings.leaving.store(false, Ordering::SeqCst);
    share_in_background(app);
    result
}

fn change_folder(shelf: &Shelf, folder: Option<&Path>) -> Result<()> {
    let recordings = shelf.lock().audio_to_take_home(folder)?;
    copy_audio_home(&recordings)?;
    shelf.lock().set_books_folder(folder)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../core/tests/files/audio").join(name)
    }

    #[test]
    fn the_shelf_is_free_while_a_book_is_copied() {
        let dir = tempfile::tempdir().unwrap();
        let shelf = Shelf::new(Library::open(dir.path()).unwrap());
        let found = audio_in(&[sample("chapters.m4b")]).unwrap().remove(0);
        let mut asked = 0;
        let book = std::thread::scope(|scope| {
            add(&shelf, &found, "Дюна", None, |_| {
                let (answer, answers) = std::sync::mpsc::channel();
                let shelf = &shelf;
                scope.spawn(move || answer.send(shelf.lock().books().unwrap().len()));
                asked += 1;
                answers.recv_timeout(Duration::from_secs(2)) == Ok(0)
            })
        });
        assert_eq!(book.unwrap().expect("nobody stopped it").title, "Дюна");
        assert!(asked > 0);
        assert_eq!(shelf.lock().books().unwrap().len(), 1);
    }

    #[test]
    fn a_stopped_copy_leaves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let shelf = Shelf::new(Library::open(dir.path()).unwrap());
        let found = audio_in(&[sample("chapters.m4b")]).unwrap().remove(0);
        assert!(add(&shelf, &found, "Дюна", None, |_| false).unwrap().is_none());
        assert!(shelf.lock().books().unwrap().is_empty());
        assert_eq!(std::fs::read_dir(dir.path().join("audio")).unwrap().count(), 0);
    }

    #[test]
    fn a_number_never_means_another_book() {
        let recordings = Recordings::default();
        let choose = |name| recordings.keep(audio_in(&[sample(name)]).unwrap())[0].number;
        assert_eq!([choose("chapters.m4b"), choose("bare.mp3")], [0, 1]);
        assert_eq!(recordings.book(0).unwrap().title, audio_in(&[sample("chapters.m4b")]).unwrap()[0].title);
        assert_eq!(recordings.book(2).unwrap_err().status, 404);
    }

    #[test]
    fn a_stop_is_only_for_what_runs_now() {
        let recordings = Recordings::default();
        let first = recordings.until_stopped();
        assert!(first());
        recordings.stops.fetch_add(1, Ordering::Relaxed);
        assert!(!first());
        assert!(recordings.until_stopped()());
    }

    #[test]
    fn recordings_go_only_to_the_folder_of_now() {
        let [dir, first, second] = [(); 3].map(|()| tempfile::tempdir().unwrap());
        let shelf = Shelf::new(Library::open(dir.path()).unwrap());
        shelf.lock().set_books_folder(Some(first.path())).unwrap();
        shelf.lock().set_sync(true).unwrap();
        shelf.lock().set_audio_sync(true).unwrap();
        for name in ["chapters.m4b", "track.m4b"] {
            let found = audio_in(&[sample(name)]).unwrap().remove(0);
            add(&shelf, &found, name, None, |_| true).unwrap().unwrap();
        }
        let shared = |folder: &Path| std::fs::read_dir(folder.join("maqros-sync/audio")).map_or(0, Iterator::count);

        share_all(&shelf, &AtomicBool::new(true)); // the reader chooses another folder now
        assert_eq!(shared(first.path()), 0);
        share_all(&shelf, &AtomicBool::new(false));
        assert_eq!((shared(first.path()), shared(dir.path())), (2, 0));

        change_folder(&shelf, Some(second.path())).unwrap();
        let books = shelf.lock().books().unwrap();
        assert!(books.iter().all(|book| shelf.lock().audio(&book.id).unwrap().here));
        share_all(&shelf, &AtomicBool::new(false));
        assert_eq!((shared(first.path()), shared(second.path())), (2, 2));
    }
}
