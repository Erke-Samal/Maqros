-- opds catalogs that the reader has added. they stay on this device, sync does not carry them (a password can be here)
CREATE TABLE catalogs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  user TEXT,
  password TEXT,
  added_at INTEGER NOT NULL
);
