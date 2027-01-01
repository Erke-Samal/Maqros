-- "foundations-of-geometry" is the name of a file, not a title: "Foundations of geometry". only small latin letters
-- and at least two hyphens, so "Do-Re-Mi" and "catch-22" stay. one more in updated_at: the old title of another
-- device must not come back, and a title from the reader still wins
UPDATE books SET title = upper(substr(title, 1, 1)) || replace(substr(title, 2), '-', ' '), updated_at = updated_at + 1
WHERE title GLOB '[a-z0-9]*-*-*[a-z0-9]' AND title NOT GLOB '*[^a-z0-9-]*'
  AND title NOT GLOB '*--*' AND title NOT GLOB '*[0-9]-[0-9]*';
