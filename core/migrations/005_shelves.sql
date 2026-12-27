-- the shelves of a book are names in a json list, so they travel to another device together with its row.
-- NULL = nobody has said anything about them yet
ALTER TABLE books ADD COLUMN series TEXT CHECK (length(series) BETWEEN 1 AND 300);
ALTER TABLE books ADD COLUMN series_number REAL;
ALTER TABLE books ADD COLUMN shelves TEXT CHECK (CASE WHEN json_valid(shelves) THEN json_type(shelves) = 'array' ELSE shelves IS NULL END);
