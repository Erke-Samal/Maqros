# Maqros API

Base url: `http://localhost:3000`. Bodies are JSON, only book files and covers are raw bytes.
An error looks like `{ "error": "text" }`, validation errors also have `fields` with a message per field.
Login is an HttpOnly cookie `maqros_session`. Ready requests: [docs/maqros.postman_collection.json](docs/maqros.postman_collection.json).

| Method | Path | Login | What it does | Codes |
| --- | --- | --- | --- | --- |
| GET | `/api/health` | no | server and database are alive | 200, 503 |
| POST | `/api/auth/register` | no | `{ email, password, name }` | 201, 400, 409 |
| POST | `/api/auth/login` | no | `{ email, password }` | 200, 400, 401 |
| POST | `/api/auth/logout` | no | deletes the cookie | 204 |
| GET | `/api/auth/me` | yes | who am I | 200, 401 |
| GET | `/api/ebooks` | yes | my library, last opened first | 200, 401 |
| POST | `/api/ebooks?name=&title=&author=` | yes | body = the file, up to 150 MB | 201, 400, 401, 409, 413 |
| GET | `/api/ebooks/:id` | owner | book info | 200, 400, 401, 403, 404 |
| PATCH | `/api/ebooks/:id` | owner | `{ title, author }` or `{ favorite }` | 200, 400, 401, 403, 404 |
| PATCH | `/api/ebooks/:id` | owner | `{ position, progress }`, sent while reading | 204, 400, 401, 403, 404 |
| DELETE | `/api/ebooks/:id` | owner | the book and its notes | 204, 401, 403, 404 |
| GET | `/api/ebooks/:id/file` | owner | the file | 200, 401, 403, 404 |
| GET | `/api/ebooks/:id/cover` | owner | small jpeg | 200, 401, 403, 404 |
| PUT | `/api/ebooks/:id/cover` | owner | body = jpeg, up to 500 KB | 204, 400, 401, 403, 404, 413 |
| GET | `/api/notes?ebookId=` | yes | my notes, all or from one book | 200, 400, 401 |
| POST | `/api/notes` | yes | `{ kind, ebookId?, position?, chapter?, quote?, text? }` | 201, 400, 401, 403, 404 |
| PATCH | `/api/notes/:id` | owner | `{ text }` | 200, 400, 401, 403, 404 |
| DELETE | `/api/notes/:id` | owner | delete a note | 204, 401, 403, 404 |

`kind` is `bookmark`, `highlight` or `thought`. 401 means the server doesn't know who you are, 403 means the
book or note belongs to somebody else. 409 is a taken email or a full library.
