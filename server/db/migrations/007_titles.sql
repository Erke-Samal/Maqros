-- "foundations-of-geometry" is the name of a file, not a title: "Foundations of geometry". only small latin letters
-- and at least two hyphens, so "Do-Re-Mi" and "catch-22" stay
UPDATE ebooks SET title = upper(left(title, 1)) || replace(substr(title, 2), '-', ' ')
WHERE title ~ '^[a-z0-9]+(-[a-z0-9]+){2,}$' AND title !~ '[0-9]-[0-9]'
