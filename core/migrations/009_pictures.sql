-- a piece of a page cut out as a picture: pictures/<id>.jpg. NULL = an ordinary note
ALTER TABLE notes ADD COLUMN has_picture INTEGER;
