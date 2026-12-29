-- a deleted book waits in the trash with its file, cover and notes. only on this device, the others have their own trash.
-- deleted_at without trashed_at = nothing is left but the mark for the other devices
ALTER TABLE books ADD COLUMN trashed_at INTEGER;
ALTER TABLE books ADD COLUMN trash_file TEXT; -- where its file went from the folder of the reader, the whole path
