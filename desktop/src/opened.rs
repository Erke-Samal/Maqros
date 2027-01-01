// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
//! Books that came from other programs: "Open with" in a file manager, "Share" on a phone.
//! The page gets only their names and numbers. It asks when it starts and when it hears maqros-file.
use maqros_core::{BookFile, Error, Result};
#[cfg(desktop)]
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Default)]
struct Books {
    all: Vec<BookFile>, // a number stays the same until the program is closed
    given: usize,       // so many of them the page knows already
}

#[derive(Default)]
pub struct Opened(Mutex<Books>);

impl Opened {
    fn lock(&self) -> MutexGuard<'_, Books> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    #[cfg(desktop)]
    pub fn add(&self, files: Vec<PathBuf>) {
        let mut books = self.lock();
        for file in files {
            let number = books.all.len();
            if let Ok(book) = BookFile::new(number, None, file) {
                books.all.push(book);
            }
        }
    }

    /// `take` makes the file for this number and gives its name.
    #[cfg(mobile)]
    pub fn add(&self, take: impl FnOnce(usize) -> Result<(String, std::path::PathBuf)>) -> Result<()> {
        let mut books = self.lock();
        let number = books.all.len();
        let (name, file) = take(number)?;
        books.all.push(BookFile::new(number, Some(name), file)?);
        Ok(())
    }

    #[cfg(mobile)]
    pub fn is_waiting(&self) -> bool {
        let books = self.lock();
        books.given < books.all.len()
    }

    /// The books that the page did not get yet.
    pub fn take(&self) -> Vec<BookFile> {
        let mut books = self.lock();
        let new = books.all[books.given..].to_vec();
        books.given = books.all.len();
        new
    }

    pub fn book(&self, number: usize) -> Result<BookFile> {
        self.lock().all.get(number).cloned().ok_or_else(|| Error::new(404, "this book was not opened"))
    }
}

/// The files among the arguments of the program: paths, also from the folder where it was started, and file:// addresses.
#[cfg(desktop)]
pub fn files_in(args: impl IntoIterator<Item = String>, folder: &Path) -> Vec<PathBuf> {
    let file = |arg: String| match arg.strip_prefix("file:") {
        Some(_) => tauri::Url::parse(&arg).ok()?.to_file_path().ok(),
        None => Some(folder.join(arg)),
    };
    args.into_iter().skip(1).filter_map(file).filter(|path| path.is_file()).collect()
}

/// An installed program is known to the system already, an `AppImage` has to tell what it can open.
/// It only appears in "Open with", the program that opens these books now stays the first one.
#[cfg(target_os = "linux")]
pub fn tell_system(image: &str, applications: &Path) -> std::io::Result<()> {
    if image.chars().any(char::is_control) {
        return Ok(()); // a new line in the path would be a new line of the file
    }
    // first the rules for a text in quotes, then the rules for a line of this file
    let quoted: String = image
        .chars()
        .flat_map(|letter| match letter {
            '"' | '`' | '$' | '\\' => vec!['\\', letter],
            '%' => vec!['%', '%'],
            _ => vec![letter],
        })
        .collect();
    let text = format!(
        "[Desktop Entry]\nType=Application\nName=Maqros\nExec=\"{}\" %U\nTerminal=false\nNoDisplay=true\nMimeType={};\n",
        quoted.replace('\\', "\\\\"),
        BOOK_TYPES.join(";"),
    );
    let file = applications.join("maqros-books.desktop");
    if std::fs::read_to_string(&file).is_ok_and(|old| old == text) {
        return Ok(());
    }
    std::fs::create_dir_all(applications)?;
    std::fs::write(file, text)?;
    // without this program the file managers find it later by themselves
    drop(std::process::Command::new("update-desktop-database").arg(applications).status());
    Ok(())
}

/// The same as in tauri.conf.json, the config is not in the program.
#[cfg(target_os = "linux")]
const BOOK_TYPES: [&str; 15] = [
    "application/epub+zip",
    "application/pdf",
    "image/vnd.djvu",
    "application/x-fictionbook+xml",
    "application/x-zip-compressed-fb2",
    "application/x-mobipocket-ebook",
    "application/vnd.amazon.mobi8-ebook",
    "application/vnd.amazon.ebook",
    "application/vnd.comicbook+zip",
    "application/vnd.comicbook-rar",
    "application/x-cb7",
    "application/x-cbt",
    "audio/x-m4b",
    "application/vnd.ms-htmlhelp",
    "application/x-aportisdoc",
];

#[cfg(all(test, desktop))]
mod tests {
    use super::*;

    #[test]
    fn only_files_are_taken_from_the_arguments() {
        let folder = std::env::temp_dir().join(format!("maqros-opened-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let book = folder.join("Моя книга 100%.epub");
        std::fs::write(&book, "book").unwrap();
        let address = tauri::Url::from_file_path(&book).unwrap().to_string();
        assert!(address.contains('%'));
        let args = [
            "/bin/sh", // the program itself
            "Моя книга 100%.epub",
            book.to_str().unwrap(),
            &address,
            "maqros://read/1",
            "--flag",
            "https://example.com/a.epub",
            "file://other-computer/a.epub",
            "gone.epub",
            "",
            ".",
        ];
        let files = files_in(args.map(String::from), &folder);
        let opened = Opened::default();
        opened.add(files.clone());
        std::fs::remove_file(&book).unwrap();
        std::fs::remove_dir(&folder).unwrap();
        assert_eq!(files.len(), 3);
        assert!(files.iter().all(|file| *file == book));

        assert_eq!(opened.take().iter().map(|book| book.number).collect::<Vec<_>>(), [0, 1, 2]);
        assert!(opened.take().is_empty()); // the page gets every book once
        assert_eq!(opened.book(2).unwrap().name, "Моя книга 100%.epub");
        assert_eq!(opened.book(3).unwrap_err().status, 404);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_system_learns_the_same_types_as_the_installed_program() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let kinds = config["bundle"]["fileAssociations"].as_array().unwrap();
        assert_eq!(kinds.iter().map(|kind| kind["mimeType"].as_str().unwrap()).collect::<Vec<_>>(), BOOK_TYPES);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_path_of_an_appimage_is_written_safely() {
        let folder = std::env::temp_dir().join(format!("maqros-applications-{}", std::process::id()));
        tell_system("/home/me/a\nExec=evil", &folder).unwrap();
        assert!(!folder.exists());
        tell_system("/home/me/100% \"$x.AppImage", &folder).unwrap();
        let file = folder.join("maqros-books.desktop");
        let text = std::fs::read_to_string(&file).unwrap();
        for entry in std::fs::read_dir(&folder).unwrap() {
            std::fs::remove_file(entry.unwrap().path()).unwrap(); // also the list that the system makes
        }
        std::fs::remove_dir(&folder).unwrap();
        assert!(text.contains("\nExec=\"/home/me/100%% \\\\\"\\\\$x.AppImage\" %U\n"), "{text}");
        assert!(text.contains(";application/pdf;"));
    }
}
