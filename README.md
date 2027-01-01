<div align="center">

<img src="client/public/book.svg" width="72" alt="">

# Maqros

A reader for EPUB, PDF, DjVu, FB2, MOBI, DOCX, comics and audiobooks, with notes for Obsidian and cards for Anki.
An app for Linux and Android that works without internet, and a website

![React 19](https://img.shields.io/badge/React_19-20232a?logo=react)
![Express 5](https://img.shields.io/badge/Express_5-333?logo=express)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-336791?logo=postgresql&logoColor=white)
![Node 22+](https://img.shields.io/badge/Node_22+-5fa04e?logo=nodedotjs&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-000?logo=rust)
![Tauri 2](https://img.shields.io/badge/Tauri_2-24c8d8?logo=tauri&logoColor=white)

[App](#app) · [Website](#website) · [Screenshots](#screenshots) · [Architecture](docs/ARCHITECTURE.md) · [API](API.md)

Made by [Erke-Samal](https://github.com/Erke-Samal)

<img src="docs/screenshots/library.png" width="850" alt="Library with one book of every format">

</div>

## Why

I read in [Foliate](https://johnfactotum.github.io/foliate/) and like how clean it is. But it is made mainly for
EPUB, and my C++ and math books are mostly PDF and DjVu. So I made a website that looks and feels like Foliate, opens
all these formats and keeps the notes in one place. Now it is an app too: the books stay on my computer, and nothing
has to be hosted.

## Features

| | |
| --- | --- |
| Formats | EPUB, PDF, DjVu, FB2, MOBI, AZW3, DOCX, ODT, RTF, CHM, PDB (Palm), TXT, Markdown, HTML, comics in CBZ, CBR, CB7 and CBT, up to 150 MB per book on the site |
| Quiet reading | `F` hides everything except the page |
| Long reading | paper that changes with the time of day, a quiet reminder to rest, a goal for a day, a reading ruler (`R`), a book that moves by itself (`A`), reading aloud with the sentence marked (`S`), a sleep timer and the media keys of the system |
| Audiobooks | only in the app. An M4B, or a folder with MP3 files as one book: chapters, a speed for every book, a sleep timer that fades out, bookmarks, a list of the places where you stopped, louder sound for a quiet recording. After a pause it goes back a little, and it plays on while you look at other books |
| Two books | side by side in one window, also the same book twice, to look at the notes at its end without losing the place. More (the three dots), “Another book beside” |
| Electronic ink | black on white, bigger buttons, nothing moves, one switch in the settings |
| Turning pages | five ways: the page slides, turns like a leaf of paper, goes off the next one, melts into it, or changes at once. To the side or up and down, slower or faster |
| Page | eight papers from white to black, or your own two colors. Five text styles, five fonts that also have the Kazakh letters, your own TTF and OTF fonts. Own settings for a book, text size, line spacing, one or two pages, zoom for scans |
| Look | sixteen themes, each one light and dark, or your own colors. The library can be a shelf, a showcase or a table |
| First start | a short setup: language, theme, the look of the library, which hand holds the phone. Then a lesson with small moving pictures, it can be skipped and seen again in the settings |
| Settings | all in one place: language, theme, background or your own picture, the font and the size of the program, and what to hide |
| PDF as text | the text of a PDF fits the screen, with your font and size. Formulas and tables stay pictures |
| Marks | bookmarks, comments, highlights in ten colors, also as a line, a wave or struck through. On the site only a marker in four colors |
| Footnotes | in a small window next to the number, the page stays |
| Languages | translation of a word or a paragraph next to the text, saved words with their sentence. In the app a whole chapter can be read next to its translation: without internet between English and Russian, or with your own key of DeepL |
| Search | inside the book, also in PDF and in DjVu with a text layer. In the app also in the text of all books, with other forms of the word |
| Scans | the app reads the words from the pictures of a PDF or DjVu scan, in Russian, Kazakh and English, without the internet. After that the scan can be searched, highlighted, read aloud and, if it is a PDF, fitted to the screen |
| Finding a book | words of the title, author, series or genre in any order, and fields: `author:tolkien year:1950-1970 -genre:fantasy is:unread`, also with Russian and Kazakh names. A slip, the wrong keyboard layout or Russian words in Latin letters are understood too. A search can be saved, then it stands among the shelves |
| Shelves | in the app a book can stand on several own shelves, books of a series go in their order. A calibre library can be imported |
| Many books | in the app a whole folder is copied at once. The language, year and genres come from the files, so the library is sorted by category, language or author, and shows books that are there twice. The author, series, language and genres can be changed for several books at once |
| Books from the internet | the app looks for free books in Project Gutenberg and Wikisource and adds them to the library. It also opens OPDS catalogs that you add, for example your calibre at home |
| Covers | the app can find a cover, the author and a description of one book or of many. It asks Google Books, Apple Books, FantLab, AniList and Open Library at once and puts their answers together |
| Margins | empty edges of PDF, DjVu and comic pages can be cut |
| Comics and manga | from left to right or from right to left, wide pictures stand alone, or one long strip for webtoons. `ComicInfo.xml` is read, and the choice is remembered for the whole series |
| Notes | one page for all of them, as a list or as a map: books, chapters, notes and curves between the linked ones, export to Obsidian, Markdown or Anki, a quote can be copied with its author, title and page. In the app a note can have a question, then it comes again in the review, and notes of different books can be linked |
| Reading time | minutes today, days in a row, last 14 days |
| Speed | big PDFs open before they are downloaded, the last 5 books stay on the device until logout |
| Library | drag and drop, a menu of actions on a long press, favorites, "Reading now", "Finished", the last page is remembered |

Keys in the reader: `←` `→` `Space` turn pages, `Ctrl F` search, `+` `-` size, `B` bookmark, `H` highlight with the last color, `F` only the book. `Ctrl K` anywhere: jump to a book or a page.

## Screenshots

| Notes next to the text | Only the book |
| --- | --- |
| ![Reader](docs/screenshots/reader-epub.png) | ![Focus mode](docs/screenshots/focus.png) |
| **PDF with formulas** | **A DjVu scan** |
| ![PDF](docs/screenshots/reader-pdf.png) | ![DjVu](docs/screenshots/reader-djvu.png) |
| **Showcase in a dark theme** | **Reading time** |
| ![Dark](docs/screenshots/library-dark.png) | ![Reading time](docs/screenshots/stats.png) |
| **A book** | **All notes in one place** |
| ![Book](docs/screenshots/book.png) | ![Notes](docs/screenshots/notes.png) |

## App

The same interface in its own window. Books are normal files in a folder, notes and words are in a SQLite database next
to them. There is no account and no server. Words are looked up in your own dictionaries, without internet, and a link opens
Google Translate.

You need [Rust](https://rustup.rs) 1.101 or newer, Node.js 22.13 or newer and the
[system libraries of Tauri](https://tauri.app/start/prerequisites/#linux).

```bash
cargo install tauri-cli --locked
npm run setup
cargo tauri build
```

The AppImage and the `.deb` are in `target/release/bundle`. On a new system like Arch add `NO_STRIP=true` before the last
command.

Before you give a build to people, run `npm run check:private -- <file>` with the program, the `.apk` or a whole folder. It finds the
name of your user and your folders in it. An AppImage and a `.deb` are packed, so check the folder `target/release/bundle` instead.

| | |
| --- | --- |
| Your books | `~/.local/share/app.maqros.reader`, copy this folder to have a backup |
| Books folder | the folder button in the library: the books become ordinary files with readable names in a folder you choose, and every book you put there is added. The notes stay in the folder above |
| Several devices | turn on “Sync between devices” in the same window and carry the whole folder with [Syncthing](https://syncthing.net) or a cloud. On the other device choose the same folder and turn it on too. Notes, words, places and reading time go into `maqros-sync` next to the books. These files can be put under a password: set the same one on every device. The books themselves stay ordinary files, and a cloud may keep old copies from before the password |
| Drawing with a pen (`P`) | on the pages of a PDF, DjVu or comic, only in the app. After the first touch of a real pen a finger moves the page and draws nothing. A picture cut out for a card has no lines on it |
| Reading aloud | Settings → Voices for reading aloud: voices for Kazakh, Russian and English, 25–65 MB each, only on a computer. A voice is downloaded once from GitHub, then it reads without internet and the text stays on this device. Without them the voice of the system reads: on Linux it needs `speech-dispatcher` (the app uses the voice chosen there) or `espeak-ng`, Windows, Android and browsers have their own |
| Audiobooks | the plus in the library → Audiobook: files or Audiobook: folder. The recordings are copied into the library, and a free place on the disk is checked first. They are big, so they go to other devices only if you allow it next to “Sync between devices”; the place, the speed and the bookmarks go always. On Linux the sound needs GStreamer: `gst-plugins-good` for MP3 and `gst-libav` for M4B |
| KOReader | copy `koreader/maqros.koplugin` into the `plugins` folder of KOReader and open a book from the books folder. The reading place, highlights and bookmarks go both ways, words go from KOReader to Maqros. It works by itself when a book is opened and closed, or from Tools → Maqros. Places work in EPUB, PDF and DjVu, in other formats only words. It cannot read files under a password |
| Free books | Find books in the side bar. The words of your search go to Project Gutenberg and Wikisource, only when you press the button. Before a file is added, Maqros checks that a book has come and there are no programs inside. This does not replace an antivirus |
| Catalogs | Find books → Add a catalog: the address of an OPDS catalog. If a link leads to another site, it asks you first. A password of a catalog is kept on this device as ordinary text |
| New versions | Settings → About. A build that was given an address reads one small file there once a day, and nothing about you is sent. A dot shows that a new version is out, an AppImage then replaces itself, and only with a signed file. The check can be switched off |
| Covers and descriptions | Edit a book → Find the cover and the description, or Select → Find covers for many books. Only the title and the author are sent, to Google Books, Apple Books, FantLab, AniList and Open Library, and only when you press the button. Many books at once fill only the empty places |
| Translation | Settings → Translation. 57 languages, from any of them to any other: a pair is downloaded once from Mozilla (20–60 MB for each language, between two foreign ones the text goes through English), then words and chapters are translated without internet and the text stays on this device. The button is also in the card of a translation. For Kazakh and other languages that are not there, and for a better translation: a key of the [DeepL API](https://www.deepl.com/pro-api), a free one is enough. Then More (the three dots), “Translation of the chapter”: the text changes on the page itself. With DeepL only the page that is open and a little after it are sent, and a paragraph is never paid for twice. A downloaded language comes before DeepL, with both you choose in the settings. The key is kept on this device as ordinary text |
| Dictionaries | Words → Dictionaries: choose a folder with StarDict (`.ifo`) or dictd (`.index`) dictionaries. Free ones are on [freedict.org](https://freedict.org/downloads/) |
| Learning words | Review in the side bar: the saved words come again just before you forget them (FSRS, as in Anki), at most 20 new ones a day. `Space` shows the answer, `1`–`4` answer |
| Learning from books | Question under a note, or Card in the menu of a selection: the question comes in the same review, the quote is the answer. The cut button in the reader takes a formula or a drawing from the page, then the picture is the answer. Link under a note joins it with notes of other books |
| Language | English, Қазақша or Русский, in Settings. At first it is the language of the system |
| Links | "Open in the book" in the notes for Obsidian opens the app at that place |
| `Ctrl Q` | closes the app |

To move a library from the site: stop the server, copy the folder `server/.data`, then

```bash
node server/scripts/export.js <copy of .data> <new folder> --email <your email>
cargo run --release -p maqros-core --bin maqros-import -- <new folder> ~/.local/share/app.maqros.reader
```

### Android

The same app for Android 7 and newer with a fresh Android System WebView. It needs the Android SDK and NDK, see
[the Tauri guide](https://tauri.app/start/prerequisites/#android):

```bash
rustup target add aarch64-linux-android
cargo tauri android build --apk --target aarch64
```

To sign the apk, put the path of your key and its password (`storeFile`, `password`, alias `maqros`) into
`desktop/gen/android/keystore.properties`. This file and the key never go to git.

| | |
| --- | --- |
| Turn the page | swipe, or touch the left or the right side |
| Only the book | touch the middle, once more brings the bars back |
| Size | two fingers: bigger letters in a book with text, zoom in PDF, DjVu and comics |
| Mark, translate | hold a word |
| Books folder, sync | Android asks for access to all files, only when you choose a folder. Without a folder it is not needed |

Tests: `cargo test` for the core. The files in `desktop/tests` press the buttons in the real window, they need
`cargo install tauri-driver` and WebKitWebDriver:

```bash
npm run build:app && cargo build -p maqros --features tauri/custom-protocol
node --test desktop/tests/library.mjs      # also reader, link, security, catalogs, free-books, finder, turns, scan, voices, languages
node desktop/tests/speed.mjs
```

## Website

You need Node.js 22.13 or newer.

```bash
npm run setup
npm run build
npm start          # http://localhost:3000
```

Demo login: `demo@maqros.app` / `maqros123`. The first start creates the database and adds one free book of every
format from [samples](samples).

For development run `npm run dev:server` and `npm run dev:client` in two terminals and open http://localhost:5173.
`npm run check` looks for known holes in the packages and in the bundled libraries, it needs `cargo install cargo-audit`.
`npm test` runs the API tests on an empty database in memory. `npm run db:reset` returns the demo data, stop the
server first.

Without settings the database is PGlite, saved in `server/.data`. To use Neon or a local PostgreSQL, copy
`server/.env.example` to `server/.env` and fill in the values:

| Variable | |
| --- | --- |
| `DATABASE_URL` | PostgreSQL url, empty means PGlite |
| `JWT_SECRET` | signs the login cookie, required in production |
| `PORT` | 3000 by default |
| `LIBRARY_MB` | space per user, 1000 by default |
| `CLIENT_ORIGIN` | only if the client is on another domain |
| `DEEPL_KEY` or `LIBRETRANSLATE_URL` | translation on the server, optional |

## Tech stack

React 19, React Router and Vite on the client, Node.js with Express 5 on the server, PostgreSQL with SQL written by
hand, bcrypt and JWT for login. Books are opened by [foliate-js](https://github.com/johnfactotum/foliate-js),
[PDF.js](https://mozilla.github.io/pdf.js/), [PDFium](https://pdfium.googlesource.com/pdfium/) and [djvu-rs](https://github.com/matyushkin/djvu-rs).

The app has the same React pages in a [Tauri](https://tauri.app) window. Instead of the server it has a library in Rust
with SQLite.

How the parts work together and why I chose them: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## API of the site

| Method | Path | Login | |
| --- | --- | --- | --- |
| POST | `/api/auth/register`, `/login`, `/logout` | no | account |
| GET | `/api/auth/me` | yes | who am I |
| GET, POST | `/api/ebooks` | yes | my library, upload |
| GET, PATCH, DELETE | `/api/ebooks/:id` | owner | one book |
| GET | `/api/ebooks/:id/file` | owner | the file |
| GET, PUT | `/api/ebooks/:id/cover` | owner | the cover |
| GET, POST | `/api/notes` | yes | bookmarks, comments, thoughts |
| PATCH, DELETE | `/api/notes/:id` | owner | one note |
| GET | `/api/notes/anki` | yes | Anki deck from my quotes |
| GET, POST | `/api/words` | yes | saved words |
| PATCH, DELETE | `/api/words/:id` | owner | one word |
| GET | `/api/words/anki` | yes | Anki deck from my words |
| POST | `/api/translate` | yes | translate a text |
| POST | `/api/stats/time` | owner | add reading time |
| GET | `/api/stats` | yes | reading time by day and by book |

Bodies and status codes are in [API.md](API.md), Postman requests in [docs](docs/maqros.postman_collection.json).

## Export

The Export button asks where the notes should go.

- **Obsidian on this computer.** Maqros uses an `obsidian://` link, no plugin is needed. The browser asks once if it
  may open the app. The notes go to the folder `Maqros` in the vault you opened last, or in the vault you name.
- **Markdown.** The same text as a `.md` file.
- **Anki.** An `.apkg` file, open it with a double click. Every book becomes a deck. Write a question to a
  quote (on the site, as its comment), and the quote becomes the answer. Saved words have their own deck on the Words page: the word with its
  sentence, and the sentence with a gap. A second import updates the cards and keeps your progress in Anki.

## Translation

Select a word and press Translate. The site tries these one after another:

1. the translator inside Chrome on a computer, nothing to set up
2. the server, if `server/.env` has `DEEPL_KEY` or the address of your own LibreTranslate in `LIBRETRANSLATE_URL`
3. a link to Google Translate

With DeepL the selected text is sent to DeepL. A translated text is saved in the database, so the same word is not
sent twice.

## Deploy

One service is enough, Express serves the API and the built client. Create a database on [Neon](https://neon.tech),
then in Render choose New, Blueprint and this repository, and paste the database url into `DATABASE_URL`.

## Known limits

- a scan without a text layer gets its words only in the app, about 2 to 5 seconds for a page. On the site it can be read, but not searched
- highlights in PDF and DjVu are found again by their text, so a repeated phrase is marked in its first place
- a PDF as text has no links inside the text, and complex tables and pages full of formulas can lose their order. The usual view is one click away
- books with DRM don't open
- the Android version was tested only on one real phone (Android 10) and on a virtual one
- there is no email confirmation and no limit of login attempts yet

## AI help

The idea, the requirements and the choice of features are mine. An AI assistant helped to write the code, tests and
documentation.

## License

Copyright (C) 2026 [Erke-Samal](https://github.com/Erke-Samal), the author of Maqros.

[AGPL-3.0-or-later](LICENSE): you may use, change and share Maqros. If you give your version to others, also as a website,
it must stay open under the same license.

A version of yours must also say where it comes from, with a link to the original:

> Based on Maqros by Erke-Samal, https://github.com/Erke-Samal/Maqros

It needs its own name and logo: the license gives no right to the name Maqros or its logo. The exact terms are in [NOTICE](NOTICE).

Improvements go both ways. Your version is under the same license, so what you change in Maqros and share may be taken back into
Maqros, with your name kept. Code that you send here, for example in a pull request, comes under the license of Maqros too.

Third-party code keeps its own license: foliate-js is MIT, PDF.js is Apache 2.0, PDFium is BSD and Apache 2.0, djvu-rs and marked are MIT,
Tesseract with its language files is Apache 2.0,
libarchive (with zlib, bzip2 and liblzma, all of them free to use) and mammoth are BSD (folders `ocr`, `foliate-js`, `pdfium`, `djvu`, `marked`, `archive` and `mammoth` in `client/public`). The rules for hyphens are from [hyph-utf8](https://github.com/hyphenation/tex-hyphen),
the license is at the top of every file in `client/public/hyphen`. The fonts Literata, Lora, PT Serif, Inter and Golos Text are under the SIL
Open Font License, the texts are in `client/public/fonts-license`. The table of Chinese signs `core/src/han.txt` is made from
[OpenCC](https://github.com/BYVoid/OpenCC), Apache 2.0.

Translation without internet uses [bergamot-translator](https://github.com/browsermt/bergamot-translator) of the Firefox translations,
Mozilla Public License 2.0 (folder `client/public/bergamot`, `SOURCE.md` there tells where it is from). The models are not a part of
the program, they have the same license.

Reading aloud on a computer uses [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0) and piper-phonemize with
[espeak-ng](https://github.com/espeak-ng/espeak-ng) (GPL-3.0-or-later). The voices are not a part of the program: Raya and Iseke are
trained on [Kazakh TTS](https://github.com/IS2AI/Kazakh_TTS) of ISSAI (CC BY 4.0), Denis and Dmitri on recordings under CC0,
Linda and Norman on recordings in the public domain.
