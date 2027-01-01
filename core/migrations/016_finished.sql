-- the reader says when a book is finished, the last page alone does not. NULL = not finished.
-- books that were read to the end before keep their mark. updated_at stays the same: every device does it alone
ALTER TABLE books ADD COLUMN finished_at INTEGER;
UPDATE books SET finished_at = (
  SELECT CASE WHEN progress >= 0.99 THEN updated_at END
  FROM reading_state WHERE book_id = books.id ORDER BY updated_at DESC, device_id LIMIT 1
);
