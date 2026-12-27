// SPDX-License-Identifier: AGPL-3.0-or-later
// what the page can ask for. the work is in maqros-core, here are only its names for the window.
// (async) = not on the main thread, so the window never waits for the disk
use maqros_core::{
    Added, Article, Book, Dictionaries, Dictionary, Error, FoundBook, Library, NewBook, NewFile, NewNote, NewWord,
    Note, Result, ReviewCard, Search, Stats, SyncInfo, Word,
};
use percent_encoding::percent_decode_str;
use std::sync::{Mutex, MutexGuard, PoisonError};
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

// files travel as plain bytes, and what belongs to them in the headers
fn bytes<'a>(request: &'a Request) -> Result<&'a [u8]> {
    match request.body() {
        InvokeBody::Raw(data) => Ok(data),
        InvokeBody::Json(_) => Err(Error::new(400, "bytes are expected")),
    }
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
fn add_book(shelf: State<Shelf>, request: Request) -> Result<Book> {
    let new = NewBook {
        file_name: header(&request, "x-name")?,
        title: header(&request, "x-title")?,
        author: Some(header(&request, "x-author")?),
    };
    shelf.lock().add_book(new, bytes(&request)?)
}

#[command(async)]
fn edit_book(shelf: State<Shelf>, id: &str, title: &str, author: Option<&str>) -> Result<Book> {
    shelf.lock().edit_book(id, title, author)
}

#[command(async)]
fn set_favorite(shelf: State<Shelf>, id: &str, on: bool) -> Result<Book> {
    shelf.lock().set_favorite(id, on)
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
fn books_to_index(shelf: State<Shelf>, index: State<Index>) -> Result<Vec<String>> {
    let books: Vec<String> = shelf.lock().books()?.into_iter().map(|book| book.id).collect();
    index.lock().missing(&books)
}

#[command(async)]
fn index_book(shelf: State<Shelf>, index: State<Index>, id: &str, lang: &str, sections: Vec<String>) -> Result<()> {
    shelf.lock().book(id)?; // it could be deleted while its text was read
    index.lock().add(id, lang, &sections)
}

#[command(async)]
fn find_in_books(index: State<Index>, text: &str, book_id: Option<&str>, limit: usize) -> Result<Vec<FoundBook>> {
    index.lock().find(text, book_id, limit)
}

#[command(async)]
fn dictionaries(words: State<Words>) -> Result<Vec<Dictionary>> {
    words.lock().list()
}

/// null = the reader closed the window without a folder.
#[command(async)]
fn add_dictionaries(app: AppHandle, words: State<Words>) -> Result<Option<Added>> {
    let Some(folder) = app.dialog().file().blocking_pick_folder() else { return Ok(None) };
    let folder = folder.into_path().map_err(|error| Error::new(400, error.to_string()))?;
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
fn set_cover(shelf: State<Shelf>, request: Request) -> Result<()> {
    shelf.lock().set_cover(&header(&request, "x-id")?, bytes(&request)?)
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
    if let Some(folder) = app.dialog().file().blocking_pick_folder() {
        let folder = folder.into_path().map_err(|error| Error::new(400, error.to_string()))?;
        shelf.lock().set_books_folder(Some(&folder))?;
    }
    Ok(folder_name(&shelf.lock()))
}

#[command(async)]
fn reset_books_folder(shelf: State<Shelf>) -> Result<()> {
    shelf.lock().set_books_folder(None)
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
fn read_new_file(shelf: State<Shelf>, name: &str) -> Result<Response> {
    shelf.lock().read_new_file(name).map(Response::new)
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
fn edit_note(shelf: State<Shelf>, id: &str, text: Option<&str>, color: Option<&str>) -> Result<Note> {
    shelf.lock().edit_note(id, text, color)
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

/// The page only offers a name, the place is chosen by the reader. false = the reader changed their mind.
#[command(async)]
fn save_file(app: AppHandle, request: Request) -> Result<bool> {
    let data = bytes(&request)?;
    let Some(place) = app.dialog().file().set_file_name(header(&request, "x-name")?).blocking_save_file() else {
        return Ok(false);
    };
    let place = place.into_path().map_err(|error| Error::new(400, error.to_string()))?;
    std::fs::write(place, data)?;
    Ok(true)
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

#[command]
fn opened_link(link: State<OpenedLink>) -> Option<String> {
    link.take()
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
        add_book,
        edit_book,
        set_favorite,
        save_progress,
        delete_book,
        books_to_index,
        index_book,
        find_in_books,
        dictionaries,
        add_dictionaries,
        delete_dictionary,
        look_up,
        read_part,
        set_cover,
        books_folder,
        choose_books_folder,
        reset_books_folder,
        sync_now,
        set_sync,
        new_files,
        is_new_file,
        read_new_file,
        add_file,
        notes,
        add_note,
        edit_note,
        delete_note,
        words,
        words_to_review,
        review_word,
        add_word,
        edit_word,
        delete_word,
        add_time,
        stats,
        quotes_deck,
        words_deck,
        open_card,
        save_file,
        open_url,
        copy_text,
        opened_link,
        close_window,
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
