-- the name of the file in the folder that the reader has chosen (settings, local.books-folder), with / between the parts.
-- NULL = <id>.<format>, the name inside the folder of the app
ALTER TABLE books ADD COLUMN file TEXT;
