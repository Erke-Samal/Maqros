// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// Maqros API
// builds the express app but does not start it, so the tests can use it too
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import compression from "compression";
import { dbKind, query } from "./db.js";
import { HttpError } from "./HttpError.js";
import authRouter from "./routes/auth.js";
import ebooksRouter from "./routes/ebooks.js";
import notesRouter from "./routes/notes.js";
import statsRouter from "./routes/stats.js";
import translateRouter from "./routes/translate.js";
import wordsRouter from "./routes/words.js";

export const app = express();

// in development react is on :5173 and the api on :3000, for the browser that's another origin.
// credentials: true = the browser may send the login cookie, and then "*" is not allowed
const allowed = ["http://localhost:5173", "http://127.0.0.1:5173"];
if (process.env.CLIENT_ORIGIN) allowed.push(process.env.CLIENT_ORIGIN);
app.use(cors({ origin: allowed, credentials: true }));

// an EPUB is html inside and can carry somebody's JavaScript. script-src 'self' = the browser runs
// only my own files, so a bad book can't use the api with the reader's cookie
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'", // wasm: pdf.js image decoders
  "style-src 'self' 'unsafe-inline' blob:",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "frame-src blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
].join("; ");
app.use((_req, res, next) => {
  res.set({ "Content-Security-Policy": CSP, "X-Content-Type-Options": "nosniff" });
  next();
});

// gzip or brotli for json, js and css. a book file is packed inside already, and Range counts its real bytes
const isBook = (res) => res.getHeader("Content-Type") === "application/octet-stream";
app.use(compression({ filter: (req, res) => !isBook(res) && compression.filter(req, res) }));
app.use(cookieParser()); // Cookie header -> req.cookies
app.use(express.json()); // json body -> req.body

// logger, prints after the answer is sent so the status is known
app.use((req, res, next) => {
  if (process.env.NODE_ENV === "test" || !req.path.startsWith("/api")) return next();
  const { method, originalUrl } = req;
  const started = Date.now();
  res.on("finish", () => console.log(method, originalUrl, res.statusCode, `${Date.now() - started}ms`));
  next();
});

app.get("/api/health", async (_req, res) => {
  try {
    await query("SELECT 1");
    res.json({ ok: true, service: "maqros-api", db: dbKind });
  } catch (err) {
    console.error("health:", err.message);
    res.status(503).json({ ok: false, service: "maqros-api", db: "down" });
  }
});

app.use("/api/auth", authRouter);
app.use("/api/ebooks", ebooksRouter);
app.use("/api/notes", notesRouter);
app.use("/api/stats", statsRouter);
app.use("/api/words", wordsRouter);
app.use("/api/translate", translateRouter);
app.use("/api", (req) => {
  throw new HttpError(404, `no route ${req.method} ${req.originalUrl}`);
});

// after `npm run build` the same server also gives the react files: one url, no CORS, one deploy
const dist = fileURLToPath(new URL("../../client/dist", import.meta.url));
if (fs.existsSync(dist)) {
  // vite puts a hash into the names in /assets: a changed file is a new name, so the browser can keep it for a year.
  // the others (index.html, foliate.js) are asked again every time, and the answer is a short 304 if nothing changed
  app.use("/assets", express.static(path.join(dist, "assets"), { maxAge: "1y", immutable: true, fallthrough: false }));
  app.use(express.static(dist, { setHeaders: (res) => res.set("Cache-Control", "no-cache") }));
  // /read/3 is not a file, only React Router knows it -> always answer with index.html
  app.get("/{*path}", (_req, res) => {
    res.set("Cache-Control", "no-cache").sendFile(path.join(dist, "index.html"));
  });
}

// every error lands here (express 5 also catches errors from async functions)
app.use((err, _req, res, _next) => {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, fields: err.fields });
  }
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "body is not valid json" });
  if (err.type === "entity.too.large") return res.status(413).json({ error: "file is too large" });
  // 23503 = foreign key: the book or the user was deleted a moment ago
  if (err.code === "23503") return res.status(409).json({ error: "this book or user no longer exists" });
  console.error(err);
  if (res.headersSent) return res.destroy(); // half of a file is already sent
  res.status(500).json({ error: "server error" });
});
