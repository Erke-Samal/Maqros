-- the reader says when a book is finished, the last page alone does not. NULL = not finished.
-- books that were read to the end before keep their mark
ALTER TABLE ebooks ADD COLUMN IF NOT EXISTS finished_at TIMESTAMPTZ;
UPDATE ebooks SET finished_at = opened_at WHERE progress >= 0.99::real
