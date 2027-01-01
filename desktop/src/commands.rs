// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what the page can ask for. the work is in maqros-core, here are only its names for the window.
// (async) = not on the main thread, so the window never waits for the disk
use crate::audio;
use crate::catalogs::{Catalogs, Download, Page, catalog_of};
use crate::finder::{self, Finder};
use crate::languages::{LanguageInfo, Languages};
use crate::opened::Opened;
use crate::sources::Source;
use crate::translator::{Translator, Usage};
#[cfg(desktop)]
use crate::updates;
use crate::updates::{News, Updates};
#[cfg(desktop)]
use crate::voices::{VoiceInfo, Voices};
use base64::prelude::{BASE64_STANDARD, Engine};
use maqros_core::{
    Added, Article, Book, BookFile, CalibreBook, Catalog, Details, Dictionaries, Dictionary, Draft, Error, FoundBook,
    FromCalibre, Library, NewBook, NewFile, NewNote, NewWord, Note, NoteCard, OwnCopy, RecognizedPage, Restored,
    Result, ReviewCard, Search, Stats, Stroke, SyncInfo, Translation, TrashedBook, TrashedThing, Word, books_in,
    calibre_books, is_audio_name,
};
use percent_encoding::percent_decode_str;
use serde::Serialize;
#[cfg(any(target_os = "linux", mobile))]
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
#[cfg(desktop)]
use std::sync::Arc;
use std::sync::{Mutex, MutexGuard, PoisonError};
#[cfg(desktop)]
use tauri::ipc::Channel;
use tauri::ipc::{Invoke, InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, State, WebviewWindow, command};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

pub struct Shelf(Mutex<Library>);

impl Shelf {
    pub fn new(library: Library) -> Self {
        Shelf(Mutex::new(library))
    }

    // one failed command must not close the library for the others
    pub fn lock(&self) -> MutexGuard<'_, Library> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Has its own lock: the shelf and the reader don't wait while a book is being indexed.
pub struct Index(Mutex<Search>);

impl Index {
    pub fn new(search: Search) -> Self {
        Index(Mutex::new(search))
    }

    fn lock(&self) -> MutexGuard<'_, Search> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Has its own lock too: a big dictionary is read for half a minute.
pub struct Words(Mutex<Dictionaries>);

impl Words {
    pub fn new(dictionaries: Dictionaries) -> Self {
        Words(Mutex::new(dictionaries))
    }

    fn lock(&self) -> MutexGuard<'_, Dictionaries> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// The calibre library that the reader has chosen.
#[derive(Default)]
pub struct Calibre(Mutex<Vec<CalibreBook>>);

impl Calibre {
    fn lock(&self) -> MutexGuard<'_, Vec<CalibreBook>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn book(&self, number: usize) -> Result<CalibreBook> {
        self.lock().get(number).cloned().ok_or_else(|| Error::new(404, "this book was not chosen"))
    }
}

/// The books of a folder that the reader has chosen, to copy them all.
#[derive(Default)]
pub struct Found(Mutex<Vec<BookFile>>);

impl Found {
    fn lock(&self) -> MutexGuard<'_, Vec<BookFile>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn book(&self, number: usize) -> Result<BookFile> {
        self.lock().get(number).cloned().ok_or_else(|| Error::new(404, "this book was not chosen"))
    }
}

/// The last maqros:// link that the page did not open yet.
pub struct OpenedLink(Mutex<Option<String>>);

impl OpenedLink {
    pub fn new(link: Option<String>) -> Self {
        OpenedLink(Mutex::new(link))
    }

    pub fn set(&self, link: Option<String>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = link;
    }

    fn take(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

/// Files on their way from the page, by number. On Android a page can send only text, so a file comes in parts,
/// and then the command that needs it names its number.
#[derive(Default)]
pub struct Parcels(Mutex<HashMap<u32, Vec<u8>>>);

impl Parcels {
    fn lock(&self) -> MutexGuard<'_, HashMap<u32, Vec<u8>>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

#[command(async)]
fn add_part(parcels: State<Parcels>, parcel: u32, first: bool, base64: &str) -> Result<()> {
    let part = BASE64_STANDARD.decode(base64).map_err(|_| Error::new(400, "wrong base64"))?;
    let mut parcels = parcels.lock();
    let whole = parcels.entry(parcel).or_default();
    if first {
        whole.clear(); // an old one that nobody took
    }
    whole.extend(part);
    Ok(())
}

// files travel as plain bytes where it is possible, and what belongs to them in the headers
fn bytes<'a>(request: &'a Request, parcels: &Parcels) -> Result<Cow<'a, [u8]>> {
    if let InvokeBody::Raw(data) = request.body() {
        return Ok(Cow::Borrowed(data));
    }
    let parcel = header(request, "x-parcel")?.parse().ok().and_then(|number| parcels.lock().remove(&number));
    parcel.map(Cow::Owned).ok_or_else(|| Error::new(400, "bytes are expected"))
}

fn header(request: &Request, name: &str) -> Result<String> {
    let value = request.headers().get(name).and_then(|value| value.to_str().ok()).unwrap_or_default();
    let text = percent_decode_str(value).decode_utf8().map_err(|_| Error::new(400, format!("wrong {name}")))?;
    Ok(text.into_owned())
}

#[command(async)]
fn books(shelf: State<Shelf>) -> Result<Vec<Book>> {
    shelf.lock().books()
}

#[command(async)]
fn book(shelf: State<Shelf>, id: &str) -> Result<Book> {
    shelf.lock().book(id)
}

#[command(async)]
fn add_book(shelf: State<Shelf>, parcels: State<Parcels>, request: Request) -> Result<Book> {
    let new = NewBook {
        file_name: header(&request, "x-name")?,
        title: header(&request, "x-title")?,
        author: Some(header(&request, "x-author")?),
    };
    shelf.lock().add_book(new, &bytes(&request, &parcels)?)
}

#[derive(Serialize)]
struct PickedBook {
    number: usize,
    name: String,
    size: u64,
}

/// Android: the page can not send a big file fast, so the reader chooses the books here. The page gets only numbers.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn pick_books(app: AppHandle) -> Result<Vec<PickedBook>> {
    #[cfg(mobile)]
    {
        let books = app.state::<crate::system::System>().pick_books()?;
        let books = books.into_iter().enumerate();
        Ok(books.map(|(number, book)| PickedBook { number, name: book.name, size: book.size }).collect())
    }
    #[cfg(desktop)]
    Err(only_mobile())
}

/// Copies the book out of the other program. Gives its size.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn take_picked(app: AppHandle, number: usize) -> Result<u64> {
    #[cfg(mobile)]
    {
        let (path, _) = app.state::<crate::system::System>().take_book(&app, number)?;
        Ok(std::fs::metadata(path)?.len())
    }
    #[cfg(desktop)]
    Err(only_mobile())
}

/// A part of the taken book: the page finds the title and the cover in it.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn read_picked(app: AppHandle, number: usize, from: u64, to: u64) -> Result<Response> {
    #[cfg(mobile)]
    {
        let (path, _) = app.state::<crate::system::System>().picked_book(&app, number)?;
        maqros_core::read_bytes(&path, from, to).map(Response::new)
    }
    #[cfg(desktop)]
    Err(only_mobile())
}

#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn add_picked(
    app: AppHandle,
    shelf: State<Shelf>,
    number: usize,
    title: String,
    author: Option<String>,
) -> Result<Book> {
    #[cfg(mobile)]
    {
        let (path, file_name) = app.state::<crate::system::System>().picked_book(&app, number)?;
        let added = shelf.lock().add_book_from(NewBook { file_name, title, author }, &path);
        drop(crate::system::forget_books(&app));
        added
    }
    #[cfg(desktop)]
    Err(only_mobile())
}

#[cfg(desktop)]
fn only_mobile() -> Error {
    Error::new(400, "only on a phone")
}

#[command(async)]
fn edit_book(shelf: State<Shelf>, id: &str, title: &str, author: Option<&str>) -> Result<Book> {
    shelf.lock().edit_book(id, title, author)
}

#[command(async)]
fn arrange_book(
    shelf: State<Shelf>,
    id: &str,
    series: Option<&str>,
    series_number: Option<f64>,
    shelves: Vec<String>,
) -> Result<Book> {
    shelf.lock().arrange_book(id, series, series_number, &shelves)
}

#[command(async)]
fn suggest_series(shelf: State<Shelf>, id: &str, series: &str, number: Option<f64>) -> Result<bool> {
    shelf.lock().suggest_series(id, series, number)
}

#[command(async)]
fn describe_book(shelf: State<Shelf>, id: &str, details: Details) -> Result<Book> {
    shelf.lock().describe_book(id, &details)
}

#[command(async)]
fn suggest_details(shelf: State<Shelf>, id: &str, details: Details) -> Result<Book> {
    shelf.lock().suggest_details(id, &details)
}

#[command(async)]
fn books_to_ask(shelf: State<Shelf>) -> Result<Vec<String>> {
    shelf.lock().books_to_ask()
}

#[command(async)]
fn about_book(shelf: State<Shelf>, id: &str) -> Result<Option<String>> {
    shelf.lock().about_book(id)
}

#[command(async)]
fn set_favorite(shelf: State<Shelf>, id: &str, on: bool) -> Result<Book> {
    shelf.lock().set_favorite(id, on)
}

#[command(async)]
fn set_finished(shelf: State<Shelf>, id: &str, on: bool) -> Result<Book> {
    shelf.lock().set_finished(id, on)
}

#[command(async)]
fn save_progress(shelf: State<Shelf>, id: &str, position: &str, progress: f64) -> Result<()> {
    shelf.lock().save_progress(id, position, progress)
}

#[command(async)]
fn delete_book(shelf: State<Shelf>, index: State<Index>, id: &str) -> Result<()> {
    shelf.lock().delete_book(id)?;
    index.lock().remove(id)
}

#[command(async)]
fn trash(shelf: State<Shelf>) -> Result<Vec<TrashedBook>> {
    shelf.lock().trash()
}

// the search reads the book again by itself, see books_to_index
#[command(async)]
fn restore_book(shelf: State<Shelf>, id: &str) -> Result<Book> {
    shelf.lock().restore_book(id)
}

#[command(async)]
fn forget_book(shelf: State<Shelf>, id: &str) -> Result<()> {
    shelf.lock().forget_book(id)
}

/// Notes, words and texts that were deleted.
#[command(async)]
fn trash_things(shelf: State<Shelf>) -> Result<Vec<TrashedThing>> {
    shelf.lock().trashed_things()
}

#[command(async)]
fn restore_thing(shelf: State<Shelf>, kind: &str, id: &str) -> Result<()> {
    shelf.lock().restore_thing(kind, id)
}

#[command(async)]
fn forget_thing(shelf: State<Shelf>, kind: &str, id: &str) -> Result<()> {
    shelf.lock().forget_thing(kind, id)
}

#[command(async)]
fn empty_trash(shelf: State<Shelf>) -> Result<()> {
    shelf.lock().empty_trash()
}

#[command(async)]
fn trash_days(shelf: State<Shelf>) -> Result<i64> {
    shelf.lock().trash_days()
}

#[command(async)]
fn set_trash_days(shelf: State<Shelf>, days: i64) -> Result<()> {
    shelf.lock().set_trash_days(days)
}

/// How many things were deleted forever by themselves since the last question.
#[command(async)]
fn trash_gone(shelf: State<Shelf>) -> usize {
    shelf.lock().take_gone()
}

#[command(async)]
fn books_to_index(shelf: State<Shelf>, index: State<Index>) -> Result<Vec<String>> {
    let books: Vec<String> =
        shelf.lock().books()?.into_iter().filter(|book| book.audio_seconds.is_none()).map(|book| book.id).collect();
    index.lock().missing(&books)
}

#[command(async)]
fn index_book(shelf: State<Shelf>, index: State<Index>, id: &str, lang: &str, sections: Vec<String>) -> Result<()> {
    shelf.lock().book(id)?; // it could be deleted while its text was read
    index.lock().add(id, lang, &sections)
}

#[command(async)]
fn recognized_pages(shelf: State<Shelf>, id: &str) -> Result<Vec<RecognizedPage>> {
    shelf.lock().recognized(id)
}

/// The book has new words, so it leaves the index and the shelf reads it again.
#[command(async)]
fn keep_recognized(shelf: State<Shelf>, index: State<Index>, id: &str, page: RecognizedPage) -> Result<()> {
    shelf.lock().keep_recognized(id, &page)?;
    index.lock().remove(id)
}

#[command(async)]
fn find_in_books(index: State<Index>, text: &str, book_id: Option<&str>, limit: usize) -> Result<Vec<FoundBook>> {
    index.lock().find(text, book_id, limit)
}

#[command(async)]
fn dictionaries(words: State<Words>) -> Result<Vec<Dictionary>> {
    words.lock().list()
}

#[cfg(desktop)]
pub fn pick_folder(app: &AppHandle) -> Result<Option<PathBuf>> {
    // the window of the system can't be clicked from a test
    if let Some(folder) = std::env::var_os("MAQROS_PICK_FOLDER") {
        return Ok(Some(folder.into()));
    }
    let folder = app.dialog().file().blocking_pick_folder();
    folder.map(|folder| folder.into_path().map_err(|error| Error::new(400, error.to_string()))).transpose()
}

#[cfg(mobile)]
pub fn pick_folder(app: &AppHandle) -> Result<Option<PathBuf>> {
    app.state::<crate::system::System>().pick_folder()
}

/// null = the reader closed the window without a folder.
#[command(async)]
fn add_dictionaries(app: AppHandle, words: State<Words>) -> Result<Option<Added>> {
    let Some(folder) = pick_folder(&app)? else { return Ok(None) };
    words.lock().add_folder(&folder).map(Some)
}

#[command(async)]
fn delete_dictionary(words: State<Words>, id: i64) -> Result<()> {
    words.lock().delete(id)
}

#[command(async)]
fn look_up(words: State<Words>, text: &str, lang: &str) -> Result<Vec<Article>> {
    words.lock().find(text, lang)
}

#[command(async)]
fn read_part(shelf: State<Shelf>, id: &str, from: u64, to: u64) -> Result<Response> {
    shelf.lock().read_part(id, from, to).map(Response::new)
}

#[command(async)]
fn book_cover(shelf: State<Shelf>, id: &str) -> Result<Response> {
    shelf.lock().cover(id).map(Response::new)
}

#[command(async)]
fn set_cover(shelf: State<Shelf>, parcels: State<Parcels>, request: Request) -> Result<()> {
    shelf.lock().set_cover(&header(&request, "x-id")?, &bytes(&request, &parcels)?)
}

fn folder_name(shelf: &Library) -> Option<String> {
    shelf.books_folder().map(|folder| folder.to_string_lossy().into_owned())
}

#[command(async)]
fn books_folder(shelf: State<Shelf>) -> Option<String> {
    folder_name(&shelf.lock())
}

/// The page can not name a folder, only the reader chooses it in the window of the system.
#[command(async)]
fn choose_books_folder(app: AppHandle, shelf: State<Shelf>) -> Result<Option<String>> {
    if let Some(folder) = pick_folder(&app)? {
        audio::change_books_folder(&app, Some(&folder))?;
    }
    Ok(folder_name(&shelf.lock()))
}

#[command(async)]
fn reset_books_folder(app: AppHandle) -> Result<()> {
    audio::change_books_folder(&app, None)
}

/// All its books, null = the reader closed the window without a folder.
#[command(async)]
fn choose_calibre(app: AppHandle, calibre: State<Calibre>) -> Result<Option<Vec<CalibreBook>>> {
    let Some(folder) = pick_folder(&app)? else { return Ok(None) };
    let books = calibre_books(&folder)?;
    calibre.lock().clone_from(&books);
    Ok(Some(books))
}

#[command(async)]
fn add_from_calibre(shelf: State<Shelf>, calibre: State<Calibre>, number: usize) -> Result<FromCalibre> {
    let book = calibre.book(number)?;
    shelf.lock().add_from_calibre(&book)
}

#[command(async)]
fn calibre_cover(calibre: State<Calibre>, number: usize) -> Result<Response> {
    calibre.book(number)?.cover().map(Response::new)
}

/// One list of the two, the other is null.
#[derive(Default, Serialize)]
struct ChosenFolder {
    calibre: Option<Vec<CalibreBook>>,
    files: Option<Vec<BookFile>>,
}

/// All books of a folder. calibre keeps one book in several formats, so its folder is read by its own rules.
#[command(async)]
fn choose_folder(app: AppHandle, calibre: State<Calibre>, found: State<Found>) -> Result<Option<ChosenFolder>> {
    let Some(folder) = pick_folder(&app)? else { return Ok(None) };
    if folder.join("metadata.db").is_file()
        && let Ok(books) = calibre_books(&folder)
    {
        calibre.lock().clone_from(&books);
        return Ok(Some(ChosenFolder { calibre: Some(books), files: None }));
    }
    let books = books_in(&folder)?;
    found.lock().clone_from(&books);
    Ok(Some(ChosenFolder { calibre: None, files: Some(books) }))
}

#[command(async)]
fn has_copy(shelf: State<Shelf>, found: State<Found>, number: usize) -> Result<bool> {
    let book = found.book(number)?;
    shelf.lock().has_copy(&book)
}

#[command(async)]
fn read_found(found: State<Found>, number: usize, from: u64, to: u64) -> Result<Response> {
    found.book(number)?.read(from, to).map(Response::new)
}

#[command(async)]
fn add_found(
    shelf: State<Shelf>,
    found: State<Found>,
    number: usize,
    title: &str,
    author: Option<&str>,
) -> Result<Book> {
    let book = found.book(number)?;
    shelf.lock().add_found(&book, title, author)
}

#[derive(Serialize)]
struct OpenedBook {
    #[serde(flatten)]
    book: BookFile,
    /// It goes another way: see `opened_audio`.
    audio: bool,
}

/// Books that another program gave to this one. Every book comes to the page once.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables, clippy::unnecessary_wraps))]
fn opened_books(app: AppHandle, opened: State<Opened>) -> Result<Vec<OpenedBook>> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().take_opened(&app, &opened)?;
    let books = opened.take().into_iter();
    Ok(books.map(|book| OpenedBook { audio: is_audio_name(&book.name), book }).collect())
}

/// The id of the same book in the library.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn opened_copy(app: AppHandle, shelf: State<Shelf>, opened: State<Opened>, number: usize) -> Result<Option<String>> {
    let copy = shelf.lock().copy_of(&opened.book(number)?)?;
    #[cfg(mobile)]
    if copy.is_some() {
        crate::system::forget_opened(&app, number);
    }
    Ok(copy.map(|book| book.id))
}

#[command(async)]
fn read_opened(opened: State<Opened>, number: usize, from: u64, to: u64) -> Result<Response> {
    opened.book(number)?.read(from, to).map(Response::new)
}

#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn add_opened(
    app: AppHandle,
    shelf: State<Shelf>,
    opened: State<Opened>,
    number: usize,
    title: &str,
    author: Option<&str>,
) -> Result<Book> {
    let book = shelf.lock().add_found(&opened.book(number)?, title, author)?;
    #[cfg(mobile)]
    crate::system::forget_opened(&app, number);
    Ok(book)
}

// another site can answer slowly, so its questions wait on threads that nobody else needs
async fn slowly<T: Send + 'static>(
    app: AppHandle,
    work: impl FnOnce(&AppHandle) -> Result<T> + Send + 'static,
) -> Result<T> {
    let done = tauri::async_runtime::spawn_blocking(move || work(&app));
    done.await.map_err(|error| Error::new(500, error.to_string()))?
}

#[command(async)]
fn catalogs(shelf: State<Shelf>) -> Result<Vec<Catalog>> {
    shelf.lock().catalogs()
}

/// It is saved only when there is a catalog at this address. `hosts` = other sites that the reader has allowed.
#[command]
async fn add_catalog(
    app: AppHandle,
    url: String,
    user: Option<String>,
    password: Option<String>,
    hosts: Vec<String>,
) -> Result<Catalog> {
    slowly(app, move |app| {
        let (catalogs, shelf) = (app.state::<Catalogs>(), app.state::<Shelf>());
        let new = catalogs.check(&url, user, password, &hosts)?;
        shelf.lock().add_catalog(&new.title, &new.url, new.user.as_deref(), new.password.as_deref())
    })
    .await
}

#[command(async)]
fn delete_catalog(shelf: State<Shelf>, id: &str) -> Result<()> {
    shelf.lock().delete_catalog(id)
}

/// The first page of a catalog, or the page behind a link that was on another one.
#[command]
async fn open_catalog(app: AppHandle, id: String, link: Option<usize>, hosts: Vec<String>) -> Result<Page> {
    slowly(app, move |app| {
        let (catalogs, shelf) = (app.state::<Catalogs>(), app.state::<Shelf>());
        let catalog = shelf.lock().catalog(&id)?;
        catalogs.open(&catalog, link, &hosts)
    })
    .await
}

#[command]
async fn search_catalog(app: AppHandle, id: String, link: usize, text: String, hosts: Vec<String>) -> Result<Page> {
    slowly(app, move |app| {
        let (catalogs, shelf) = (app.state::<Catalogs>(), app.state::<Shelf>());
        let catalog = shelf.lock().catalog(&id)?;
        catalogs.search(&catalog, link, &text, &hosts)
    })
    .await
}

/// Free books on the internet. `library` is one of the names in `free.rs`, only the words go there.
#[command]
async fn search_free(app: AppHandle, library: String, text: String) -> Result<Page> {
    slowly(app, move |app| app.state::<Catalogs>().search_free(&library, &text)).await
}

/// The file waits outside of the library until the page has looked into it.
#[command]
async fn download_book(app: AppHandle, id: String, link: usize, hosts: Vec<String>) -> Result<Download> {
    slowly(app, move |app| {
        let (catalogs, shelf) = (app.state::<Catalogs>(), app.state::<Shelf>());
        let catalog = catalog_of(&shelf, &id)?;
        catalogs.download(&catalog, link, &hosts)
    })
    .await
}

/// Books of one site with this title. Only the title and the author go there.
#[command]
async fn find_details(app: AppHandle, source: Source, title: String, author: String) -> Result<Vec<finder::Found>> {
    slowly(app, move |app| app.state::<Finder>().find(source, &title, &author)).await
}

#[command]
async fn found_about(app: AppHandle, id: String) -> Result<Option<String>> {
    slowly(app, move |app| app.state::<Finder>().about(&id)).await
}

#[command]
async fn found_cover(app: AppHandle, id: String, small: bool) -> Result<Response> {
    slowly(app, move |app| app.state::<Finder>().cover(&id, small)).await.map(Response::new)
}

#[command(async)]
fn has_translator(shelf: State<Shelf>) -> Result<bool> {
    Ok(shelf.lock().translator_key()?.is_some())
}

/// A wrong key is not kept. No key = forget the old one.
#[command]
async fn set_translator_key(app: AppHandle, key: Option<String>) -> Result<Option<Usage>> {
    slowly(app, move |app| {
        let shelf = app.state::<Shelf>();
        let Some(key) = key else {
            shelf.lock().set_translator_key(None)?;
            return Ok(None);
        };
        let key = maqros_core::translator_key(&key)?;
        let usage = app.state::<Translator>().usage(key)?;
        shelf.lock().set_translator_key(Some(key))?;
        Ok(Some(usage))
    })
    .await
}

#[command]
async fn translator_usage(app: AppHandle) -> Result<Option<Usage>> {
    slowly(app, move |app| {
        let key = app.state::<Shelf>().lock().translator_key()?;
        key.map(|key| app.state::<Translator>().usage(&key)).transpose()
    })
    .await
}

/// What this device has translated itself, it is slow and is not done twice. None = not translated yet.
#[command]
fn kept_translations(shelf: State<Shelf>, texts: Vec<String>, to: String) -> Result<Vec<Option<String>>> {
    let found = shelf.lock().translations(&texts, &format!("own {to}"))?;
    Ok(found.into_iter().map(|one| one.map(|done| done.text)).collect())
}

#[command]
fn keep_translations(shelf: State<Shelf>, pairs: Vec<(String, String)>, from: String, to: String) -> Result<()> {
    let done: Vec<_> =
        pairs.into_iter().map(|(text, answer)| (text, Translation { text: answer, lang: from.clone() })).collect();
    shelf.lock().keep_translations(&done, &format!("own {to}"))
}

/// A text that was translated before does not go to the translator again. 503 = there is no key.
#[command]
async fn translate(app: AppHandle, texts: Vec<String>, from: String, to: String) -> Result<Vec<Translation>> {
    slowly(app, move |app| {
        let shelf = app.state::<Shelf>();
        let mut found = shelf.lock().translations(&texts, &to)?;
        let mut missing: Vec<String> =
            texts.iter().zip(&found).filter(|(_, old)| old.is_none()).map(|(text, _)| text.clone()).collect();
        missing.sort();
        missing.dedup();
        if !missing.is_empty() {
            let key = shelf.lock().translator_key()?;
            let key = key.ok_or_else(|| Error::new(503, "there is no key for the translator"))?;
            app.state::<Translator>()
                .translate(&key, &missing, &from, &to, |done| shelf.lock().keep_translations(&done, &to))?;
            found = shelf.lock().translations(&texts, &to)?;
        }
        found.into_iter().collect::<Option<Vec<_>>>().ok_or_else(|| Error::new(500, "the translation is lost"))
    })
    .await
}

#[command(async)]
fn read_download(catalogs: State<Catalogs>, number: usize, from: u64, to: u64) -> Result<Response> {
    maqros_core::read_bytes(&catalogs.file(number)?, from, to).map(Response::new)
}

#[command(async)]
fn add_download(
    catalogs: State<Catalogs>,
    shelf: State<Shelf>,
    number: usize,
    name: String,
    title: String,
    author: Option<String>,
) -> Result<Book> {
    let file = catalogs.file(number)?;
    let added = shelf.lock().add_book_from(NewBook { file_name: name, title, author }, &file);
    drop(std::fs::remove_file(file)); // it is in the library now, or it was there before
    added
}

#[command(async)]
fn new_files(shelf: State<Shelf>) -> Result<Vec<NewFile>> {
    shelf.lock().new_files()
}

#[command(async)]
fn is_new_file(shelf: State<Shelf>, name: &str) -> Result<bool> {
    shelf.lock().is_new(name)
}

#[command(async)]
fn read_new_file(shelf: State<Shelf>, name: &str, from: u64, to: u64) -> Result<Response> {
    shelf.lock().read_new_file(name, from, to).map(Response::new)
}

#[command(async)]
fn add_file(shelf: State<Shelf>, name: &str, title: &str, author: Option<&str>) -> Result<Book> {
    shelf.lock().add_file(name, title, author)
}

#[command(async)]
fn notes(shelf: State<Shelf>, book_id: Option<&str>) -> Result<Vec<Note>> {
    shelf.lock().notes(book_id)
}

#[command(async)]
fn add_note(shelf: State<Shelf>, note: NewNote) -> Result<Note> {
    shelf.lock().add_note(note)
}

#[command(async)]
fn ink(shelf: State<Shelf>, book_id: &str) -> Result<Vec<Stroke>> {
    shelf.lock().ink(book_id)
}

#[command(async)]
fn add_stroke(shelf: State<Shelf>, book_id: &str, stroke: Stroke) -> Result<()> {
    shelf.lock().add_stroke(book_id, &stroke)
}

#[command(async)]
fn delete_stroke(shelf: State<Shelf>, id: &str) -> Result<()> {
    shelf.lock().delete_stroke(id)
}

/// A piece of a page as a jpeg, the rest of the note is json in the header.
#[command(async)]
fn add_picture(shelf: State<Shelf>, parcels: State<Parcels>, request: Request) -> Result<Note> {
    let note = serde_json::from_str(&header(&request, "x-note")?).map_err(|_| Error::new(400, "wrong note"))?;
    shelf.lock().add_picture(note, &bytes(&request, &parcels)?)
}

#[command(async)]
fn edit_note(shelf: State<Shelf>, id: &str, text: Option<&str>, color: Option<&str>) -> Result<Note> {
    shelf.lock().edit_note(id, text, color)
}

#[command(async)]
fn style_note(shelf: State<Shelf>, id: &str, style: &str) -> Result<Note> {
    shelf.lock().style_note(id, style)
}

#[command(async)]
fn ask_note(shelf: State<Shelf>, id: &str, question: &str) -> Result<Note> {
    shelf.lock().ask_note(id, question)
}

#[command(async)]
fn link_notes(shelf: State<Shelf>, id: &str, other: &str, on: bool) -> Result<Note> {
    shelf.lock().link_notes(id, other, on)
}

#[command(async)]
fn notes_to_review(shelf: State<Shelf>, today: &str) -> Result<Vec<NoteCard>> {
    shelf.lock().notes_to_review(today)
}

#[command(async)]
fn review_note(shelf: State<Shelf>, id: &str, today: &str, rating: u8) -> Result<Option<NoteCard>> {
    shelf.lock().review_note(id, today, rating)
}

#[command(async)]
fn delete_note(shelf: State<Shelf>, id: &str) -> Result<()> {
    shelf.lock().delete_note(id)
}

#[command(async)]
fn words(shelf: State<Shelf>, book_id: Option<&str>) -> Result<Vec<Word>> {
    shelf.lock().words(book_id)
}

#[command(async)]
fn words_to_review(shelf: State<Shelf>, today: &str) -> Result<Vec<ReviewCard>> {
    shelf.lock().words_to_review(today)
}

#[command(async)]
fn review_word(shelf: State<Shelf>, id: &str, today: &str, rating: u8) -> Result<Option<ReviewCard>> {
    shelf.lock().review_word(id, today, rating)
}

#[command(async)]
fn add_word(shelf: State<Shelf>, word: NewWord) -> Result<Word> {
    shelf.lock().add_word(word)
}

#[command(async)]
fn edit_word(shelf: State<Shelf>, id: &str, translation: &str) -> Result<Word> {
    shelf.lock().edit_word(id, translation)
}

#[command(async)]
fn delete_word(shelf: State<Shelf>, id: &str) -> Result<()> {
    shelf.lock().delete_word(id)
}

#[command(async)]
fn drafts(shelf: State<Shelf>) -> Result<Vec<Draft>> {
    shelf.lock().drafts()
}

#[command(async)]
fn draft(shelf: State<Shelf>, id: &str) -> Result<Draft> {
    shelf.lock().draft(id)
}

#[command(async)]
fn save_draft(shelf: State<Shelf>, draft: Draft) -> Result<()> {
    shelf.lock().save_draft(&draft)
}

#[command(async)]
fn delete_draft(shelf: State<Shelf>, id: &str) -> Result<()> {
    shelf.lock().delete_draft(id)
}

#[command(async)]
fn add_time(shelf: State<Shelf>, book_id: &str, day: &str, seconds: u32) -> Result<()> {
    shelf.lock().add_time(book_id, day, seconds)
}

#[command(async)]
fn stats(shelf: State<Shelf>, today: &str) -> Result<Stats> {
    shelf.lock().stats(today)
}

#[command(async)]
fn quotes_deck(shelf: State<Shelf>, book_id: Option<&str>) -> Result<Response> {
    shelf.lock().quotes_deck(book_id).map(Response::new)
}

#[command(async)]
fn words_deck(shelf: State<Shelf>) -> Result<Response> {
    shelf.lock().words_deck().map(Response::new)
}

/// Gives one quote to Anki, or to another program that opens .apkg files.
#[cfg(desktop)]
#[command(async)]
fn open_card(app: AppHandle, shelf: State<Shelf>, note_id: &str) -> Result<()> {
    let card = shelf.lock().quote_card(note_id)?;
    let failed = |error: &dyn std::fmt::Display| Error::new(500, format!("Anki did not open: {error}"));
    // Anki reads the file later, so it stays here until the next card
    let dir = app.path().app_cache_dir().map_err(|error| failed(&error))?;
    std::fs::create_dir_all(&dir)?;
    let file = dir.join("card.apkg");
    std::fs::write(&file, card)?;
    // without KDE and GNOME xdg-open takes the card for a simple zip, gio looks at the name of the file
    #[cfg(target_os = "linux")]
    if std::process::Command::new("gio").arg("open").arg(&file).status().is_ok_and(|status| status.success()) {
        return Ok(());
    }
    app.opener().open_path(file.to_string_lossy(), None::<&str>).map_err(|error| failed(&error))
}

/// Without Anki on the phone the reader can still save the card.
#[cfg(mobile)]
#[command(async)]
fn open_card(app: AppHandle, shelf: State<Shelf>, note_id: &str) -> Result<()> {
    let card = shelf.lock().quote_card(note_id)?;
    if app.state::<crate::system::System>().open_deck(&app, &card)? {
        return Ok(());
    }
    save(&app, "card.apkg".into(), &card).map(drop)
}

/// false = there is no Anki here, then the page saves the file.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn open_deck(app: AppHandle, parcels: State<Parcels>, request: Request) -> Result<bool> {
    #[cfg(mobile)]
    return app.state::<crate::system::System>().open_deck(&app, &bytes(&request, &parcels)?);
    #[cfg(desktop)]
    Ok(false)
}

/// false = the reader changed their mind.
fn save(app: &AppHandle, name: String, data: &[u8]) -> Result<bool> {
    let Some(place) = app.dialog().file().set_file_name(name).blocking_save_file() else { return Ok(false) };
    #[cfg(desktop)]
    std::fs::write(place.into_path().map_err(|error| Error::new(400, error.to_string()))?, data)?;
    #[cfg(mobile)]
    {
        use std::io::Write;
        use tauri_plugin_fs::{FsExt, OpenOptions};
        app.fs().open(place, OpenOptions::new().write(true).truncate(true).clone())?.write_all(data)?;
    }
    Ok(true)
}

/// The reader chooses the program that gets the picture. A computer has the clipboard for it.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn share_picture(app: AppHandle, parcels: State<Parcels>, request: Request) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().share_picture(
        &app,
        &header(&request, "x-name")?,
        &bytes(&request, &parcels)?,
    )?;
    Ok(())
}

/// The page only offers a name, the place is chosen by the reader.
#[command(async)]
fn save_file(app: AppHandle, parcels: State<Parcels>, request: Request) -> Result<bool> {
    save(&app, header(&request, "x-name")?, &bytes(&request, &parcels)?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Backups {
    own: Vec<OwnCopy>,
    /// The week is over.
    due: bool,
    /// When the library before the last restore was put away.
    before: Option<i64>,
    /// The library could not be read, so an empty one was opened.
    damaged: bool,
}

#[command(async)]
fn backups(shelf: State<Shelf>) -> Result<Backups> {
    let shelf = shelf.lock();
    Ok(Backups {
        own: shelf.own_copies()?,
        due: shelf.own_copy_is_due()?,
        before: shelf.before_restore(),
        damaged: shelf.was_damaged(),
    })
}

#[command]
fn forget_damage(shelf: State<Shelf>) -> Result<()> {
    shelf.lock().forget_damage()
}

/// A file of this program for a moment: on a phone the chosen place is not a path.
#[cfg(mobile)]
struct Passing(PathBuf);

#[cfg(mobile)]
impl Passing {
    fn new(app: &AppHandle) -> Result<Self> {
        let dir = app.path().app_cache_dir().map_err(|error| Error::new(500, error.to_string()))?;
        std::fs::create_dir_all(&dir)?;
        Ok(Passing(dir.join("backup.zip")))
    }
}

#[cfg(mobile)]
impl Drop for Passing {
    fn drop(&mut self) {
        drop(std::fs::remove_file(&self.0));
    }
}

/// The reader chooses the place. The body is what the page keeps by itself. Gives the number of books without a file,
/// null = the reader changed their mind.
#[command(async)]
fn save_backup(
    app: AppHandle,
    shelf: State<Shelf>,
    parcels: State<Parcels>,
    request: Request,
) -> Result<Option<usize>> {
    let name = header(&request, "x-name")?;
    let (with_books, with_audio) = (header(&request, "x-books")? == "true", header(&request, "x-audio")? == "true");
    let page = bytes(&request, &parcels)?;
    #[cfg(desktop)]
    {
        // the window of the system can't be clicked from a test
        let place = match std::env::var_os("MAQROS_SAVE_FILE") {
            Some(place) => PathBuf::from(place),
            None => match app.dialog().file().set_file_name(name).add_filter("ZIP", &["zip"]).blocking_save_file() {
                Some(place) => place.into_path().map_err(|error| Error::new(400, error.to_string()))?,
                None => return Ok(None),
            },
        };
        let backup = shelf.lock().backup(with_books, with_audio)?;
        backup.write(&place, &page).map(Some)
    }
    #[cfg(mobile)]
    {
        use tauri_plugin_fs::{FsExt, OpenOptions};
        let Some(place) = app.dialog().file().set_file_name(name).blocking_save_file() else { return Ok(None) };
        let file = Passing::new(&app)?;
        let backup = shelf.lock().backup(with_books, with_audio)?;
        let missing = backup.write(&file.0, &page)?;
        let mut to = app.fs().open(place, OpenOptions::new().write(true).truncate(true).clone())?;
        std::io::copy(&mut std::fs::File::open(&file.0)?, &mut to)?;
        Ok(Some(missing))
    }
}

/// Once a week the page sends its settings here and the program makes a copy by itself.
#[command(async)]
fn keep_own_copy(shelf: State<Shelf>, parcels: State<Parcels>, request: Request) -> Result<()> {
    let page = bytes(&request, &parcels)?;
    let (backup, place) = {
        let shelf = shelf.lock();
        if !shelf.own_copy_is_due()? {
            return Ok(());
        }
        (shelf.backup(false, false)?, shelf.new_own_copy()?)
    };
    backup.write(&place, &page)?;
    shelf.lock().forget_old_copies()
}

/// x-copy = the time of an own copy, empty = the reader chooses a file. null = the reader changed their mind.
#[command(async)]
fn restore_backup(
    app: AppHandle,
    shelf: State<Shelf>,
    parcels: State<Parcels>,
    request: Request,
) -> Result<Option<Restored>> {
    let copy = header(&request, "x-copy")?;
    let page = bytes(&request, &parcels)?;
    let restore = |from: &Path| shelf.lock().restore(from, &page).map(Some);
    if !copy.is_empty() {
        let time = copy.parse().map_err(|_| Error::new(400, "wrong x-copy"))?;
        let from = shelf.lock().own_copy_path(time);
        return restore(&from);
    }
    #[cfg(desktop)]
    {
        if let Some(from) = std::env::var_os("MAQROS_PICK_FILE") {
            return restore(Path::new(&from));
        }
        let Some(from) = app.dialog().file().add_filter("ZIP", &["zip"]).blocking_pick_file() else { return Ok(None) };
        restore(&from.into_path().map_err(|error| Error::new(400, error.to_string()))?)
    }
    #[cfg(mobile)]
    {
        use tauri_plugin_fs::{FsExt, OpenOptions};
        let picked = app.dialog().file().add_filter("ZIP", &["application/zip"]).blocking_pick_file();
        let Some(from) = picked else { return Ok(None) };
        let file = Passing::new(&app)?;
        let mut from = app.fs().open(from, OpenOptions::new().read(true).clone())?;
        std::io::copy(&mut from, &mut std::fs::File::create(&file.0)?)?;
        restore(&file.0)
    }
}

#[command(async)]
fn undo_restore(shelf: State<Shelf>, parcels: State<Parcels>, request: Request) -> Result<()> {
    shelf.lock().undo_restore(&bytes(&request, &parcels)?)
}

/// The settings of the page out of a backup, a part at a time. Empty = there is nothing more.
#[command(async)]
fn restored_page(shelf: State<Shelf>, from: usize, to: usize) -> Result<Response> {
    let page = shelf.lock().restored_page()?.unwrap_or_default();
    let to = to.min(page.len());
    Ok(Response::new(page.get(from..to).unwrap_or_default().to_vec()))
}

#[command(async)]
fn forget_restored_page(shelf: State<Shelf>) -> Result<()> {
    shelf.lock().forget_restored_page()
}

// a book can contain any link, also file:///home/..., and it must not start programs
fn is_allowed(url: &str) -> bool {
    tauri::Url::parse(url).is_ok_and(|url| ["https", "http", "mailto", "obsidian"].contains(&url.scheme()))
}

#[command(async)]
fn open_url(app: AppHandle, url: &str) -> Result<()> {
    if !is_allowed(url) {
        return Err(Error::new(400, "this link can't be opened"));
    }
    app.opener().open_url(url, None::<&str>).map_err(|error| Error::new(500, error.to_string()))
}

#[command(async)]
fn copy_text(app: AppHandle, text: String) -> Result<()> {
    app.clipboard().write_text(text).map_err(|error| Error::new(500, error.to_string()))
}

/// Four bytes for every point: red, green, blue and how much can be seen through it.
#[command(async)]
#[cfg_attr(mobile, allow(unused_variables))]
fn copy_picture(app: AppHandle, parcels: State<Parcels>, request: Request) -> Result<()> {
    #[cfg(desktop)]
    {
        let side = |name| header(&request, name)?.parse::<u32>().map_err(|_| Error::new(400, "a wrong size"));
        let (width, height) = (side("x-width")?, side("x-height")?);
        let points = bytes(&request, &parcels)?;
        if width == 0 || u64::from(width) * u64::from(height) * 4 != points.len() as u64 {
            return Err(Error::new(400, "a wrong size"));
        }
        let picture = tauri::image::Image::new(&points, width, height);
        app.clipboard().write_image(&picture).map_err(|error| Error::new(500, error.to_string()))
    }
    #[cfg(mobile)]
    Err(Error::new(400, "only on a computer"))
}

#[command]
fn opened_link(link: State<OpenedLink>) -> Option<String> {
    link.take()
}

/// The bars of a phone around the page: over it and under it (foot). On a computer the window has none.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn paint_bars(app: AppHandle, color: &str, foot: &str, dark: bool) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().paint_bars(color, foot, dark)?;
    Ok(())
}

/// The page takes the whole screen of a phone. On a computer the page asks for it itself.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn full_screen(app: AppHandle, on: bool) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().full_screen(on)?;
    Ok(())
}

/// The words go to Google Translate on the phone, the reader has pressed its button. false = it is not there.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn translate_text(app: AppHandle, text: &str) -> Result<bool> {
    #[cfg(mobile)]
    return app.state::<crate::system::System>().translate_text(text);
    #[cfg(desktop)]
    Ok(false)
}

/// The screen of a phone does not go out. On a computer the page asks for it itself.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn keep_screen(app: AppHandle, on: bool) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().keep_screen(on)?;
    Ok(())
}

/// While a book is open, the menu of Android does not lie over its text. A computer has no such menu.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn own_menu(app: AppHandle, on: bool) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().own_menu(on)?;
    Ok(())
}

/// "up", "side" or "free": how the screen of a phone turns. The window of a computer has no sides.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn turn_screen(app: AppHandle, how: &str) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().turn_screen(how)?;
    Ok(())
}

/// How bright the screen of a phone is while a book is open. A computer has its own buttons for that.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn screen_light(app: AppHandle, light: f32) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().screen_light(light)?;
    Ok(())
}

/// The volume buttons of a phone turn pages. On a computer they always belong to the system.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables))]
fn take_volume_keys(app: AppHandle, on: bool) -> Result<()> {
    #[cfg(mobile)]
    app.state::<crate::system::System>().take_volume_keys(on)?;
    Ok(())
}

/// The cover on the color of the theme, drawn by the page. The name follows from what is in it: a panel keeps a
/// picture with a known name and would show the former book.
#[cfg(any(target_os = "linux", mobile))]
fn player_art(app: &AppHandle, art: &str) -> Result<PathBuf> {
    let art = BASE64_STANDARD.decode(art).map_err(|_| Error::new(400, "wrong base64"))?;
    let dir = app.path().app_cache_dir().map_err(|error| Error::new(500, error.to_string()))?.join("player");
    let name: String = Sha256::digest(&art).iter().take(8).map(|byte| format!("{byte:02x}")).collect();
    let file = dir.join(format!("{name}.jpg"));
    if !file.exists() {
        std::fs::create_dir_all(&dir)?;
        for old in std::fs::read_dir(&dir)?.flatten() {
            drop(std::fs::remove_file(old.path())); // only the picture of one book is needed
        }
        std::fs::write(&file, art)?;
    }
    Ok(file)
}

/// What sounds, in the player of the system. Windows has none yet. Without `art` it is the cover from the library.
#[command(async)]
#[allow(clippy::too_many_arguments)] // they are the names of one object of the page
#[cfg_attr(not(mobile), allow(unused_variables))] // the color is only for Android
fn show_player(
    app: AppHandle,
    id: &str,
    title: String,
    author: String,
    playing: bool,
    place: Option<crate::audio::Place>,
    color: &str,
    art: Option<&str>,
) -> Result<()> {
    #[cfg(any(target_os = "linux", mobile))]
    {
        let cover = match art {
            Some(art) => Some(player_art(&app, art)?),
            None => app.state::<Shelf>().lock().cover_file(id)?,
        };
        #[cfg(target_os = "linux")]
        app.state::<crate::player::Player>()
            .show(&app, crate::player::Playing { title, author, cover, playing, place })?;
        #[cfg(mobile)]
        app.state::<crate::system::System>().show_player(&title, &author, cover.as_deref(), color, playing, place)?;
    }
    Ok(())
}

#[command(async)]
#[cfg_attr(not(any(target_os = "linux", mobile)), allow(unused_variables))]
fn hide_player(app: AppHandle) -> Result<()> {
    #[cfg(target_os = "linux")]
    app.state::<crate::player::Player>().hide();
    #[cfg(mobile)]
    app.state::<crate::system::System>().hide_player()?;
    Ok(())
}

/// The colors that Android makes from the wallpaper. A computer has none.
#[command(async)]
#[cfg_attr(desktop, allow(unused_variables, clippy::unnecessary_wraps))]
fn system_colors(app: AppHandle) -> Result<Option<serde_json::Value>> {
    #[cfg(mobile)]
    return app.state::<crate::system::System>().colors();
    #[cfg(desktop)]
    Ok(None)
}

/// Voices that can be downloaded, only on a computer: a phone has good ones of its own.
#[command(async)]
#[cfg(desktop)]
fn voices(own: State<Arc<Voices>>) -> Result<Vec<VoiceInfo>> {
    Ok(own.list())
}

#[command(async)]
#[cfg(mobile)]
fn voices() -> Result<Vec<String>> {
    Ok(Vec::new())
}

/// Comes back when the voice is ready. false = the reader has cancelled it.
#[command]
async fn download_voice(app: AppHandle, id: String) -> Result<bool> {
    slowly(app, move |app| {
        #[cfg(desktop)]
        return app.state::<Arc<Voices>>().download(&id);
        #[cfg(mobile)]
        {
            drop((app, id));
            return Err(Error::new(404, "there is no such voice"));
        }
    })
    .await
}

#[command(async)]
fn cancel_voice(app: AppHandle) -> Result<()> {
    #[cfg(desktop)]
    app.state::<Arc<Voices>>().cancel();
    #[cfg(mobile)]
    drop(app);
    Ok(())
}

#[command]
async fn delete_voice(app: AppHandle, id: String) -> Result<()> {
    slowly(app, move |app| {
        #[cfg(desktop)]
        return app.state::<Arc<Voices>>().delete(&id);
        #[cfg(mobile)]
        {
            drop((app, id));
            return Err(Error::new(404, "there is no such voice"));
        }
    })
    .await
}

/// Languages that can be downloaded to translate on this device.
#[command(async)]
fn languages(own: State<Languages>) -> Result<Vec<LanguageInfo>> {
    Ok(own.list())
}

/// Comes back when the language is ready. false = the reader has cancelled it.
#[command]
async fn download_language(app: AppHandle, id: String) -> Result<bool> {
    slowly(app, move |app| app.state::<Languages>().download(&id)).await
}

#[command(async)]
fn cancel_language(own: State<Languages>) -> Result<()> {
    own.cancel();
    Ok(())
}

#[command(async)]
fn delete_language(own: State<Languages>, id: &str) -> Result<()> {
    own.delete(id)
}

#[command(async)]
fn read_language(own: State<Languages>, id: &str, name: &str, from: u64, to: u64) -> Result<Response> {
    own.read(id, name, from, to).map(Response::new)
}

/// Reads one sentence aloud and answers at its end. false = it was stopped. `lang` = "ru", "en".
/// `voice` = a downloaded one instead of the voice of the system, `next` = what it will read after this.
#[command]
async fn say(
    app: AppHandle,
    text: String,
    lang: String,
    rate: f64,
    voice: Option<String>,
    next: Option<String>,
) -> Result<bool> {
    let long = |text: &str| text.len() > 20_000;
    if long(&text)
        || next.as_deref().is_some_and(long)
        || !(2..=8).contains(&lang.len())
        || !lang.bytes().all(|letter| letter.is_ascii_alphabetic())
    {
        return Err(Error::new(400, "this text can't be read aloud"));
    }
    let spoken = tauri::async_runtime::spawn_blocking(move || {
        #[cfg(desktop)]
        {
            let (system, own) = (app.state::<crate::voice::Voice>(), app.state::<Arc<Voices>>());
            if let Some(voice) = voice {
                system.hush();
                return own.say(&voice, &text, rate, next.as_deref());
            }
            own.hush();
            system.say(&text, &lang, rate)
        }
        #[cfg(mobile)]
        {
            drop(voice); // a phone has only its own voices
            app.state::<crate::system::System>().say(&text, &lang, rate)
        }
    });
    spoken.await.map_err(|error| Error::new(500, error.to_string()))?
}

#[command(async)]
fn hush(app: AppHandle) -> Result<()> {
    #[cfg(desktop)]
    {
        app.state::<crate::voice::Voice>().hush();
        app.state::<Arc<Voices>>().hush();
    }
    #[cfg(mobile)]
    app.state::<crate::system::System>().hush()?;
    Ok(())
}

/// Ctrl+Q, the same as the cross of the window.
#[command(async)]
fn close_window(window: WebviewWindow) -> Result<()> {
    window.close().map_err(|error| Error::new(500, error.to_string()))
}

#[command(async)]
fn sync_now(shelf: State<Shelf>) -> Result<SyncInfo> {
    shelf.lock().sync_now()
}

#[command(async)]
fn set_sync(shelf: State<Shelf>, on: bool) -> Result<SyncInfo> {
    let mut library = shelf.lock();
    library.set_sync(on)?;
    library.sync_now()
}

/// None = the files are ordinary texts again.
#[command(async)]
fn set_sync_password(shelf: State<Shelf>, password: Option<String>) -> Result<SyncInfo> {
    let mut library = shelf.lock();
    library.set_sync_password(password.as_deref())?;
    library.sync_now()
}

#[derive(Serialize)]
struct Version {
    version: &'static str,
    /// This build knows where to ask about a new one.
    asks: bool,
}

#[command]
fn updates(updates: State<Updates>) -> Version {
    Version { version: env!("CARGO_PKG_VERSION"), asks: updates.address().is_some() }
}

#[command]
async fn look_for_update(app: AppHandle) -> Result<Option<News>> {
    slowly(app, |app| app.state::<Updates>().look()).await
}

#[cfg(desktop)]
#[command]
async fn install_update(app: AppHandle, progress: Channel<u8>) -> Result<()> {
    let address = app.state::<Updates>().address().cloned();
    let address = address.ok_or_else(|| Error::new(404, "this build does not look for new versions"))?;
    updates::install(&app, address, |percent| drop(progress.send(percent))).await
}

/// The system of a phone installs a package itself.
#[cfg(mobile)]
#[command]
fn install_update() -> Result<()> {
    Err(Error::new(400, "the new version could not be written in the place of this one"))
}

/// The new version is in its place already, the page saved everything.
#[command(async)]
fn restart(app: AppHandle, shelf: State<Shelf>) {
    drop(shelf.lock().sync());
    app.request_restart();
}

/// The page saved everything, see `close` in lib.rs.
#[command(async)]
fn goodbye(window: WebviewWindow, shelf: State<Shelf>) -> Result<()> {
    drop(shelf.lock().sync()); // the last page goes to the other devices too. if not now, then at the next start
    window.destroy().map_err(|error| Error::new(500, error.to_string()))
}

/// The same names are in build.rs and in capabilities/main.json.
pub fn all() -> impl Fn(Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        books,
        book,
        add_part,
        add_book,
        pick_books,
        take_picked,
        read_picked,
        add_picked,
        edit_book,
        arrange_book,
        suggest_series,
        describe_book,
        suggest_details,
        books_to_ask,
        about_book,
        set_favorite,
        set_finished,
        save_progress,
        delete_book,
        trash,
        restore_book,
        forget_book,
        trash_things,
        restore_thing,
        forget_thing,
        empty_trash,
        trash_days,
        set_trash_days,
        trash_gone,
        backups,
        forget_damage,
        save_backup,
        keep_own_copy,
        restore_backup,
        undo_restore,
        restored_page,
        forget_restored_page,
        books_to_index,
        index_book,
        find_in_books,
        dictionaries,
        add_dictionaries,
        delete_dictionary,
        look_up,
        read_part,
        book_cover,
        set_cover,
        books_folder,
        choose_books_folder,
        reset_books_folder,
        sync_now,
        set_sync,
        set_sync_password,
        choose_calibre,
        add_from_calibre,
        calibre_cover,
        choose_folder,
        has_copy,
        read_found,
        add_found,
        audio::choose_audio,
        audio::opened_audio,
        audio::found_audio_cover,
        audio::add_audio,
        audio::cancel_audio,
        audio::audio,
        audio::audio_url,
        audio::set_audio_speed,
        audio::set_part_seconds,
        audio::add_listening,
        audio::audio_size,
        audio::audio_sync,
        audio::set_audio_sync,
        catalogs,
        add_catalog,
        delete_catalog,
        open_catalog,
        search_catalog,
        search_free,
        find_details,
        found_about,
        found_cover,
        has_translator,
        set_translator_key,
        translator_usage,
        kept_translations,
        keep_translations,
        translate,
        recognized_pages,
        keep_recognized,
        download_book,
        read_download,
        add_download,
        new_files,
        is_new_file,
        read_new_file,
        add_file,
        notes,
        add_note,
        ink,
        add_stroke,
        delete_stroke,
        add_picture,
        edit_note,
        style_note,
        delete_note,
        ask_note,
        link_notes,
        notes_to_review,
        review_note,
        words,
        words_to_review,
        review_word,
        add_word,
        edit_word,
        delete_word,
        drafts,
        draft,
        save_draft,
        delete_draft,
        add_time,
        stats,
        quotes_deck,
        words_deck,
        open_card,
        open_deck,
        save_file,
        open_url,
        copy_text,
        copy_picture,
        opened_books,
        opened_copy,
        read_opened,
        add_opened,
        opened_link,
        paint_bars,
        full_screen,
        translate_text,
        share_picture,
        keep_screen,
        own_menu,
        turn_screen,
        screen_light,
        take_volume_keys,
        show_player,
        hide_player,
        system_colors,
        say,
        hush,
        voices,
        download_voice,
        cancel_voice,
        delete_voice,
        languages,
        download_language,
        cancel_language,
        delete_language,
        read_language,
        close_window,
        updates,
        look_for_update,
        install_update,
        restart,
        goodbye
    ]
}

#[cfg(test)]
mod tests {
    use super::is_allowed;

    #[test]
    fn a_link_from_a_book_opens_only_the_web_and_obsidian() {
        for url in ["https://example.com/a?b=1", "http://example.com", "obsidian://new?file=a", "HTTPS://EXAMPLE.COM"] {
            assert!(is_allowed(url), "{url}");
        }
        for url in
            ["file:///etc/passwd", "javascript:alert(1)", "data:text/html,a", "smb://pc/x", "/bin/sh", "", " file:///a"]
        {
            assert!(!is_allowed(url), "{url}");
        }
    }
}
