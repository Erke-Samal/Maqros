-- what the file says about the book, or the reader. an empty text, 0 and [] = the reader took it away
ALTER TABLE books ADD COLUMN language TEXT;
ALTER TABLE books ADD COLUMN year INTEGER;
ALTER TABLE books ADD COLUMN publisher TEXT;
ALTER TABLE books ADD COLUMN about TEXT;
ALTER TABLE books ADD COLUMN genres TEXT;
-- 1 = the file was asked already. only for this device
ALTER TABLE books ADD COLUMN asked INTEGER NOT NULL DEFAULT 0;
