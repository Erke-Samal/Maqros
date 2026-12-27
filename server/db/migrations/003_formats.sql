-- books that are plain text, markdown or a page of html
ALTER TABLE ebooks DROP CONSTRAINT IF EXISTS ebooks_format_check;
ALTER TABLE ebooks ADD CONSTRAINT ebooks_format_check
  CHECK (format IN ('epub', 'pdf', 'djvu', 'fb2', 'fbz', 'mobi', 'cbz', 'txt', 'md', 'html'))
