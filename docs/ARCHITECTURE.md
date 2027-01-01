# How Maqros works

## What it is for

I have technical books in many formats: C++ books in PDF and EPUB, math books scanned to DjVu, fiction in FB2. Every
format needed its own program, and notes stayed inside each of them. Maqros opens all of them in the browser with the
same buttons, the same search and one list of notes. It is a website and an app with the same pages. The interface
follows Foliate: few controls, and most of the window is the page.

## The parts

```mermaid
flowchart LR
  subgraph Browser
    UI[React pages] --> Hook[useBookView]
    Hook --> Engine[foliate-js, PDF.js, PDFium, djvu-rs]
    UI --> Client[api/http]
  end
  Client -- "JSON, files, cookie" --> Routes
  subgraph Server
    Routes --> Auth[requireAuth] --> Controllers --> Models
  end
  Models -- "SQL with $1, $2" --> DB[(PostgreSQL)]
```

The server stores files and notes. It never opens a book, all formats are decoded in the browser. That keeps the
server small, and a slow scan loads only the reader's computer.

## The app

```mermaid
flowchart LR
  subgraph Window [Window, Tauri]
    Pages[the same React pages] --> Local[api/local]
  end
  Local -- "commands, bytes of files" --> Commands[desktop, Rust]
  Commands --> Core[core, Rust]
  Core --> Sqlite[(SQLite)]
  Core --> Files[books and covers as files]
```

The pages don't know where they are: they import `#api/...`, and Vite takes `api/http` for the site or `api/local` for the
app. Both folders have the same functions, a test compares them. `core` doesn't know about Tauri, so other programs can
use it too.

An id of a book in the app is a UUID, because later the libraries of two devices have to be joined.

The books can also live in a folder of the reader (`core/src/folder.rs`). Then `books.file` is the path inside that folder.
While the library is open, the page asks every five seconds for files that are not in the database, reads the title with
the same code as for "Add books" and gives them back to the core. The page can only name files from the last answer, and
the folder itself is chosen in the window of the system, so a page can never read any other file. A renamed book is found
by its content. A deleted book moves to `.deleted` in the folder.

Several devices can share that folder (`core/src/sync.rs`). The app sends nothing itself: Syncthing or a cloud carries the
files. Every device writes all it knows into `maqros-sync/<device>.<table>.jsonl` and never touches the files of the others,
so there are no conflicts between files. Reading is a merge row by row: the newer `updated_at` wins, deleted rows stay as
marks, the longer reading time of a day wins, answers are only added. A change always gets a later time than the version it
replaces, so a wrong clock can't hide it. A file that is cut or damaged waits, and nothing from another device can name a
path outside the folder. If two devices change the same note without a connection, the later change stays, not both.
The app looks twice a minute, when its window gets the focus, and once more when it closes.
If the book is open here and a newer place further in the book comes from another device, the reader offers to go there
(`client/src/reader/useFurther.js`) and never moves the page by itself.

KOReader can be one more of these devices. The plugin in `koreader/maqros.koplugin` writes its own files with the same rules
(`rows.lua`). Maqros keeps a place as an EPUB CFI and KOReader as an xpointer, and they count spaces differently, so
`epub.lua` turns both into a section and a number of letters, and a highlight is taken only if its words are really there.
In PDF and DjVu a place is a page and the words of the quote. `desktop/tests/koreader.mjs` runs the app and a real KOReader
one after another; it needs `KOREADER`, the folder with `reader.lua`, and is skipped without it.

With a password (`core/src/lock.rs`) each of these files, the covers and the cut pictures too, is encrypted with
XChaCha20-Poly1305. The key is made from the password with Argon2id, and the name of the file is a part of the check, so
two files can't be swapped. The password itself isn't saved, only the key, in the library of the device.

A shelf is only a name in the row of a book, so it needs no table of its own and comes to other devices with the book. A
series is taken from the file while the book is being indexed, but never over what the reader wrote.

Books can be copied out of a calibre library (`core/src/calibre.rs`). Its database is opened only for reading, and a path
from it that leads out of its folder is refused. The page gets a list and names a book only by its number in it.

The app goes to the internet in these places, and only when the reader asks for it.

- `desktop/src/catalogs.rs`: the OPDS catalogs that the reader has added. `core/src/opds.rs` reads the answers (OPDS 1 is
  XML, OPDS 2 is JSON) and has no network inside. The page never names an address: it gets numbers of links, and the app
  remembers what they mean. Every redirect is checked too. A link to another site, or to another port, goes on only after
  the reader agrees, a cover from another site is simply not shown, and a password goes only to the site it was written for.
- `desktop/src/free.rs`: free books from Project Gutenberg and Wikisource. For the code they are catalogs that nobody has added,
  so the same checks of addresses work here. The answers are put in order on the page (`client/src/utils/freeBooks.js`).
  `core/src/safety.rs` looks at every file from a catalog before it is added: a PDF must begin like a PDF, a zip must open,
  an EPUB must have its container file, and a program, alone or inside a zip, is refused. It is not an antivirus.
- `desktop/src/finder.rs`: covers and descriptions from Google Books, Apple Books, FantLab, AniList and Open Library, all
  without a key. `sources.rs` knows how each site is asked and what it answers, and has no network inside. The page asks the
  sites at the same time and joins the answers (`client/src/utils/foundBooks.js`). It never names an address: it gets names
  like `google:F6n4`, the app remembers what they mean, and a redirect can lead only to the same site.
- `desktop/src/translator.rs`: DeepL with the key of the reader. The page can write the key but never read it, and it doesn't
  go into the synced files. `core/src/translations.rs` keeps every translated paragraph under the hash of its text and
  language, so opening a chapter again costs nothing.
- `desktop/src/loads.rs`: voices (`voices.rs`) and languages (`languages.rs`), once, after a press of the button. The addresses,
  sizes and checksums are in the program, a file with another checksum is thrown away. No text of a book is sent.

A link `maqros://read/<id>?at=<place>` opens a book. If the app is open already, the second start gives the link to the
first window and ends. The window asks for the link itself, so it isn't lost while the page is still loading.

### On a phone

It is the same program: `core`, `desktop` and the pages. Only these things are different.

- What only Android can do is in `SystemPlugin.kt` (`desktop/gen/android`), `desktop/src/system.rs` calls it: the window for a
  folder, the window for books, the color around the page.
- A page on Android can't send bytes, only text, and that is slow. So the system copies a chosen book, the page gets it
  only for the title and the cover, and the core puts the copy into the library. The page knows only the number of a chosen book, not
  its address. Small things, like a cover, still go as text in parts.
- A phone gives a program little memory, so a book goes to the page in pieces. From a big PDF or CBZ the page asks only for
  the pieces it needs, not for the whole file.
- `client/src/reader/touch.js` decides what a finger means: a swipe, a tap at the side or in the middle, two fingers. It has
  no DOM inside, so it is tested without a phone.
- `useBack.js`: the Back button closes what was opened last, and only then leaves the page.
- Android may end the program at any moment, so the place is written when the program goes to the background, and half a
  second later it goes into the sync folder.

A book is somebody else's file. It is shown in an iframe without scripts, and the commands of the app are allowed only for
its own page. Before that `client/public/safe-page.js` takes everything out of the page that could run, so one mistake in
one of the two walls is not enough. `desktop/tests/security.mjs` tries to break both, together and one without the other.

The database is checked at every start. A damaged one is never deleted: it goes to the folder `damaged`, an empty library
opens, and the page offers the newest of the program's own copies. Before a new version changes the tables, the library is
copied to `backups` first.

## Stack

| Part | Technology | Why |
| --- | --- | --- |
| Interface | React 19, React Router | the same components in the library, reader and notes |
| Build | Vite | fast start, small config |
| Styles | plain CSS with variables | themes change a few variables, no ui library |
| Server | Node.js, Express 5 | one language for both sides, errors from async functions reach one handler |
| Database | PostgreSQL through `pg` | relations, checks and transactions |
| Local database | PGlite | the same PostgreSQL in wasm, nothing to install |
| Login | bcrypt, JWT in an HttpOnly cookie | scripts on the page can't read the token |
| App | Tauri 2, Rust | a small program, the system draws the window |
| Database of the app | SQLite | one file, no server |
| Tests | `node:test`, `cargo test` | built in |

## Database

```mermaid
erDiagram
  users ||--o{ ebooks : owns
  users ||--o{ notes : writes
  ebooks ||--o{ ebook_parts : "is stored in"
  ebooks |o--o{ notes : "has (optional)"
  users ||--o{ reading_days : reads
  users ||--o{ words : learns
  ebooks |o--o{ words : "comes from"
  ebooks ||--o{ reading_days : "is read on"
  users { int id PK
    text email UK
    text password_hash }
  ebooks { int id PK
    int user_id FK
    text title
    text format
    text position
    real progress
    bool favorite }
  ebook_parts { int ebook_id PK
    int part PK
    bytea data }
  notes { int id PK
    int user_id FK
    int ebook_id FK
    text kind
    text quote
    text color
    text text }
  words { int id PK
    int user_id FK
    int ebook_id FK
    text word
    text lang
    text translation
    text sentence }
  reading_days { int user_id PK
    int ebook_id PK
    date day PK
    int seconds }
```

A file is cut into parts of 4 MB in `ebook_parts`. The list of books never touches this table, and a download reads
one part at a time, so a book of 100 MB doesn't have to fit in memory when it is sent. Upload uses a transaction: if
one part fails, no half of a book is left. Deleting a book deletes its parts and notes (`ON DELETE CASCADE`).

`reading_days` has one row per user, book and day. While a book is open and the reader does something, the browser sends
the seconds about twice a minute, and `INSERT ... ON CONFLICT DO UPDATE` adds them to the row. The Reading time page is
counted by the database: `generate_series` gives the last 14 dates, `LEFT JOIN` keeps the empty ones, `SUM` and
`GROUP BY` give the time by book.

If a book is deleted, its words stay (`ON DELETE SET NULL`), because they are still being learned. A unique index on
the user, the language and `lower(word)` stops the same word from being saved twice.

New tables come in small files in `server/db/migrations`. At the start the server runs only the files that are not in
the table `migrations` yet, each one in a transaction. An old database gets the new tables and keeps its books.

## What happens on the server

Example: `PATCH /api/notes/7` with `{ "text": "now I see" }`.

1. `routes/notes.js` matches the path. `requireAuth` checks the signature of the cookie, without it the answer is 401.
2. `controllers/notesController.js` calls `findMine`. No such note is 404, somebody else's note is 403.
3. `validators/checkNote.js` checks the text, a bad one is 400 with a message for the field.
4. `models/notes.js` runs `UPDATE notes SET text = $1, color = $2 WHERE id = $3`. Values go separately from the SQL, so SQL
   injection doesn't work.
5. The updated note comes back as JSON with 200. Any thrown error goes to the last handler in `app.js`.

## How a book is opened

1. `getEbookFile` downloads the file and shows the progress. The browser caches it, so the second time is faster.
2. `public/foliate.js` looks at the first bytes. DjVu goes to `djvu-book.js`, the rest goes to foliate-js.
3. Both give the same kind of object: a list of sections, a table of contents and a cover.
4. `useBookView` puts the `<foliate-view>` element on the page and turns its events into React state.

| Format | Decoder | Notes |
| --- | --- | --- |
| EPUB, MOBI, AZW3 | foliate-js | text flows, font and size can change |
| FB2, FB2.ZIP | foliate-js | very long sections are split into chapters first, otherwise the layout takes half a minute |
| PDF | PDF.js opens it and gives the text, PDFium (WebAssembly, in Web Workers) draws | page picture with an invisible text layer |
| DjVu | djvu-rs, Rust compiled to WebAssembly, in a Web Worker | my adapter adds the text layer and draws the next pages in advance |
| CBZ | foliate-js | pictures in a zip |
| CHM | `chm.js` and `lzx.js`, written for Maqros | web pages in one packed file. Every page is a chapter, only the needed pieces are unpacked, and only the allowed tags get into the page |
| PDB | `palm.js` | text of old Palm computers, only the kind without protection |
| TXT, Markdown, HTML | `text-book.js`, marked for Markdown | only the allowed tags get into the page, nothing is loaded from the internet |

A `.txt` file says nothing about itself, so `public/plain-text.js` guesses: the encoding (UTF-8, Windows-1251, KOI8-R, DOS), where
a paragraph ends when every line is cut at 70 letters, and which lines are titles of chapters. Files of these three kinds in the
folder of the reader can be notes or licenses, so they don't become books by themselves, only when they are added by hand.

Long words are divided by `public/hyphenate.js`, because WebKitGTK can't do it. It puts soft hyphens into the text of a page
before the page is drawn. A saved place counts letters, so `foliate-js/epubcfi.js` does not count these hyphens. Search reads the
text without them, and copied text and notes have none.

`public/crop.js` finds the empty margins of PDF, DjVu and CBZ pages, only when the reader asks for it.

A PDF can be read as text. `public/pdf-text.js` makes a book of chapters from the pages, the engine shows it like an EPUB.
`public/pdf-layout.js` turns the letters and lines of a page into paragraphs: it finds columns, joins words divided by a hyphen,
drops page numbers and running titles. What is not simple text (formulas, fractions, roots, tables, pictures) is cut out of the
page as a picture. Places are the same in both views, a page of the PDF. A note is found again by its quote (`public/quote.js`).

A scan has no letters at all. `public/ocr.js` reads them from the pictures of the pages with Tesseract, compiled to WebAssembly,
in one or two Web Workers. The reader starts it with a button, the open page is first. Nobody has to choose a language: the first
page is read with all three, and the one where Tesseract is most sure of its words wins. The next pages keep it while it stays
sure. `core/src/recognized.rs` saves every page, so the work can be stopped and goes on another day. The words become an invisible
layer over the picture and the text for the search, and `pdf-text.js` takes them in place of the letters of the PDF.

A click on the number of a footnote shows its text in a small window next to it (`public/footnote.js`). Few books say which links
are notes, so a link also counts when it is a small raised mark after some words. A note with a picture or a long one opens as
an ordinary link.

The app also searches in the text of all books. The page reads the text (`public/book-text.js`, `reader/indexer.js`, one book at a
time and never while a book is open), the core keeps it in `search.db` (`core/src/search.rs`). The index has stems, not words, so
"rabbits" finds "rabbit". Kazakh has no stemmer, there the first five letters are compared. `search.db` can be deleted: it is made
again from the books. A result remembers the section and the letters, and `findMarks` finds the same letters in the opened book.

The app reads StarDict and dictd dictionaries (`core/src/dictionary.rs`). They are copied into `dictionaries.db`, a file of its
own, because they are big and can be added again. Articles are kept as plain text, so a dictionary can't put its own HTML into
the page. A word that is not in the dictionary is found by its stem ("rabbits" → "rabbit"), or by the longest common beginning.

The texts of the interface are in `client/src/i18n/`. The English text is the key: `t('{count} words', { count })`, so a text
without a translation is simply English. The core and the server answer in English, `message()` translates that on the page.
`client/test/i18n.test.js` fails if a page uses a text that Russian or Kazakh does not have.

The look of the program (`client/src/theme.js`) is a few CSS variables on `<html>`: `--accent-hue`, `--zoom`, `--ui-font`, `--picture`.
The look of a book is `client/src/reader/settings.js`, a text style there is only a set of the usual settings. Both stay in
localStorage of the device, the picture and own fonts in IndexedDB. `client/test/theme.test.js` counts the contrast of every paper
and color, so a new one that is hard to read does not pass.

Words come again in "Review" (`core/src/review.rs`), the days are counted by FSRS (`rs-fsrs`). Only the answers are saved, a row
is never changed, and the next day is counted from all of them. So the answers of two devices can be put together later.
Only whole days are counted: an answer late in the evening and the next one in the morning are one day apart.

In EPUB the place is saved as a CFI, an address inside the document. It stays correct after the text size changes. PDF
and DjVu save the page, and a highlight is found again by its text and painted with the CSS Highlight API
(`reader/pageText.js`).

Reading aloud (`client/src/reader/useReadAloud.js`) cuts the open part of the book into sentences with `Intl.Segmenter`,
gives them to a voice one at a time and marks the spoken one with a CSS highlight, so the page itself isn't changed.
WebKitGTK has no voice, so on Linux `desktop/src/voice.rs` starts `spd-say` or `espeak-ng`, on Android the plugin asks
the system, elsewhere it is `speechSynthesis`. The language is chosen by the letters of the sentence and the language of
the book. `desktop/tests/aloud.mjs` puts a silent script in the place of `spd-say`.

A downloaded voice (`desktop/src/voices.rs`, only on a computer) comes before all of these. The list of voices with their
checksums is in the program, the page knows only the names. espeak-ng turns a sentence into sounds, a Piper model in
sherpa-onnx turns them into speech, `rodio` plays it. The page also says which sentence comes next, and it is made while
this one sounds. The full models are used and not the int8 ones: on an ordinary processor they are two to four times
faster, a sentence is ready in 0.09–0.14 of its own length. After two quiet minutes the model leaves the memory.
`MAQROS_TEST_SOUND` writes down what would be played, so the tests are silent.

Audiobooks (`client/src/listen`, `core/src/audio*.rs`) are only in the app. A book is one M4B or a folder of files, and its
place is the number of a file and a second in it, so a wrong length of one MP3 does not move the others. Chapters come from
the file (`audio_file.rs`, the sound itself is never read) or from the names of the files. The copy goes on without locking
the library, and a folder that was not finished is deleted.

The sound is an ordinary `<audio>` that belongs to no page, so it plays on while the reader looks at other books. It gets the
file from `desktop/src/sound.rs`, a small server on 127.0.0.1 with a secret in the address: the protocol of Tauri would hold
a whole recording in memory. Web Audio is used only for a recording that is made louder. WebKit would show its own player
in the panel next to ours, `QuietPage` in `desktop/src/player.rs` explains how it is kept away from it.

With sync the place, the speed and the bookmarks always go, the recordings only if the reader allows it on that device.

Lines of a pen (`core/src/ink.rs`, `client/src/reader/ink.js`) are kept only for pages that do not flow. A row is one line, and its
points are in parts of the page width, so zoom and another screen do not move it. The lines are an svg inside the document of the
page. With sync every book has its own file of lines, and the lines of two devices come together because nobody ever changes one,
only adds or deletes it.

The search in the library (`client/src/utils/bookSearch.js`, `spelling.js`) first looks for the words as they are written. If
nothing is found, it tries the other keyboard layout, Latin letters for Russian and Kazakh ones, and words with one or two
wrong letters. The page says which words it has used. Titles are not translated into other languages.

Turning a page (`client/src/reader/turns.js`, `turns.css`): a page that slides to the side is moved by the engine and
follows the finger. For the other kinds the browser takes a picture of the old page and of the new one (a view transition),
and CSS moves the pictures. They start when the swipe ends.

## Speed

- A PDF over 4 MB is opened with `Range` requests: PDF.js asks for the bytes of the page it needs, the server reads only
  the parts of `ebook_parts` where they are and answers 206. The rest is downloaded in the background.
- PDF.js draws the first page of a PDF. In the meantime PDFium starts in two workers, then it draws the pages and the next
  two in advance (`pdf-pages.js`). A page with a font that is not in the file, or with form fields and drawings on it,
  stays with PDF.js, and so does the whole book when it is over 150 MB.
- Two Web Workers decode DjVu, so both pages of a spread are ready together.
- The last 5 books are kept in the Cache Storage of the browser. Logout deletes them, because books are private.
- JSON, JS and CSS are sent with gzip or brotli. Book files are compressed already and are sent as they are.
- Files in `/assets` have a hash in the name, so the browser may keep them for a year.

## Translation

`reader/translator.js` first asks the translator inside Chrome. If the browser doesn't have one, the text goes to
`POST /api/translate`. The server looks into the table `translations`, where the id is a hash of the languages and the
text, and only then asks DeepL or LibreTranslate. The key stays on the server: in the browser everybody could read it,
and the Content-Security-Policy forbids requests to other sites. One user can ask for 30 new texts in a minute.

In the app a downloaded language comes before all of these (`reader/ownTranslator.js`). `client/public/bergamot` is the
engine of the Firefox translations in wasm, it works in a Web Worker (`worker.js`). One worker holds one direction: a second
model in the same engine breaks it. An open model takes about 300 MB, so there is never more than one, and it leaves the
memory after two quiet minutes. A chapter is translated paragraph by paragraph, and a page that was turned to goes before
the rest of the old one. On the computer of the author the first paragraph is ready in about 2 seconds with the start of the
model, a page of 1400 letters in 6.5. If the model fails, the reader sees that: the text is not sent to DeepL instead.

## Export

| Where | How |
| --- | --- |
| Obsidian | the browser opens `obsidian://new?file=...&content=...`, long texts go through the clipboard |
| Markdown | the same text saved as a file, made in the browser |
| Anki | `server/src/ankiDeck.js` makes the `.apkg`: a zip with a small SQLite database, built with `node:sqlite` |

A page can't ask if Obsidian is installed. It waits 2.5 seconds: if the page didn't lose focus, no app opened, and the
site suggests Markdown. Every Anki card keeps the same id, so a second import updates it.

## Security

- bcrypt hash instead of the password, and the hash never leaves the server
- the cookie is HttpOnly, SameSite=Lax and Secure in production
- an EPUB can contain JavaScript. The Content-Security-Policy header allows only scripts of the site itself
- the server checks the first bytes of a file, its name can lie
- every book and note is checked for its owner

## Folders

```
client/src/pages        library, reader, notes, login, about
client/src/reader       book engine, search, reader settings
client/src/components   buttons, cards, dialogs
client/src/api/http     all requests to the server
client/src/api/local    the same functions for the app, `#api` in package.json chooses the folder
client/test             tests of the client
client/public           foliate-js, the DjVu decoder and my adapter for it
client/djvu-wasm        Rust source of the DjVu decoder, build.sh makes the wasm
server/src              routes, controllers, models, validators, middleware
server/db               schema.sql, seed.sql, migrations
core                    the library of the app in Rust: SQLite, files, Anki decks, import
desktop                 the window of the app (Tauri), its commands and tests
desktop/gen/android     the same for Android
koreader                the plugin for KOReader, in Lua
samples                 one free book per format
```

## Decisions I can explain

Files are in the database and not on the disk, because free hosting deletes the disk on every deploy. The price is a
bigger database, so there is a limit per user.

The login token is in a cookie and not in localStorage, because any script on the page can read localStorage.

The book engine is copied into the project, because its author publishes it only on GitHub. The npm package with this
name was uploaded by someone else.
