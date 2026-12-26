# Maqros

A web reader for all my books: EPUB, PDF, DjVu, FB2, MOBI, AZW3 and CBZ.

I read in [Foliate](https://johnfactotum.github.io/foliate/) and like how clean it is. But it is made mainly for
EPUB, and my C++ and math books are mostly PDF and DjVu. So I made a website that looks and feels like Foliate, opens
all these formats and keeps the notes in one place.

![Library](docs/screenshots/library.png)

| Only the book (press F) | Notes next to the text |
| --- | --- |
| ![Focus mode](docs/screenshots/focus.png) | ![Reader](docs/screenshots/reader-epub.png) |
| **Search in a DjVu scan** | **Dark paper** |
| ![DjVu](docs/screenshots/reader-djvu.png) | ![Dark](docs/screenshots/reader-dark.png) |
| **PDF with formulas** | **All notes in one place** |
| ![PDF](docs/screenshots/reader-pdf.png) | ![Notes](docs/screenshots/notes.png) |

## Features

- upload books from the computer, up to 150 MB each, only the owner can open them
- focus mode hides every button and leaves the page
- light, sepia and dark paper, text size and font, pages or scroll, zoom for PDF and DjVu
- search inside a book, table of contents, page number, "Return" after a jump
- bookmarks, highlighted quotes with comments, and a separate page for thoughts
- notes go to Obsidian with one click or download as `.md`
- the last page is remembered, favorites, "Reading now" and "Finished" shelves

## Run

You need Node.js 22 or newer.

```bash
npm run setup
npm run build
npm start          # http://localhost:3000
```

Demo login: `demo@maqros.app` / `maqros123`. The first start creates the database and adds one free book of every
format from [samples](samples).

For development run `npm run dev:server` and `npm run dev:client` in two terminals and open http://localhost:5173.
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

## Tech stack

React 19, React Router and Vite on the client, Node.js with Express 5 on the server, PostgreSQL with SQL written by
hand, bcrypt and JWT for login. Books are opened by [foliate-js](https://github.com/johnfactotum/foliate-js),
[PDF.js](https://mozilla.github.io/pdf.js/) and [DjVu.js](https://github.com/RussCoder/djvujs).

How the parts work together and why I chose them: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## API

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

Bodies and status codes are in [API.md](API.md), Postman requests in [docs](docs/maqros.postman_collection.json).

## Deploy

One service is enough, Express serves the API and the built client. Create a database on [Neon](https://neon.tech),
then in Render choose New, Blueprint and this repository, and paste the database url into `DATABASE_URL`.

## Known limits

- a scan without a text layer can be read, but not searched or highlighted
- highlights in PDF and DjVu are found again by their text, so a repeated phrase is marked in its first place
- books with DRM don't open
- there is no email confirmation and no limit of login attempts yet

## Licenses

Third-party code keeps its own license: foliate-js is MIT, PDF.js is Apache 2.0, DjVu.js is GPL v2 or later
(`client/public/foliate-js`, `client/public/djvu`).
