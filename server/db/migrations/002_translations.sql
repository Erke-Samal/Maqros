-- the same text is translated only once. id = sha256 of the languages and the text
CREATE TABLE IF NOT EXISTS translations (
  id          TEXT PRIMARY KEY,
  text        TEXT NOT NULL,             -- the translated text
  lang        TEXT NOT NULL,             -- language of the original
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
)
