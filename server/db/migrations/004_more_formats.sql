-- comics in rar, 7z and tar, documents of Word and LibreOffice
ALTER TABLE ebooks DROP CONSTRAINT IF EXISTS ebooks_format_check;
ALTER TABLE ebooks ADD CONSTRAINT ebooks_format_check
  CHECK (format IN ('epub', 'pdf', 'djvu', 'fb2', 'fbz', 'mobi', 'cbz', 'cbr', 'cb7', 'cbt', 'docx', 'odt', 'rtf', 'txt', 'md', 'html'))
