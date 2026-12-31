-- how a highlight looks. NULL = a marker, else 'line', 'wave' or 'strike'
ALTER TABLE notes ADD COLUMN style TEXT;
-- a color that the CHECK of the table does not know yet, "color" is then the nearest old one for older programs
ALTER TABLE notes ADD COLUMN shade TEXT;
