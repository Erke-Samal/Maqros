-- demo accounts, password maqros123 (only for the demo!)
-- the long string is bcrypt.hash('maqros123', 10), made once with node, the password itself is not stored
-- the demo books are not here: they are files, server/src/sampleBooks.js puts them into the library
INSERT INTO users (email, name, password_hash) VALUES
  ('demo@maqros.app',   'Demo reader',   '$2b$10$YVwF3Qu7DP.3ZxRSW8X0zOxBPR9V48/5krTzj9Oj00.vVz5VMz.bq'),
  ('second@maqros.app', 'Second reader', '$2b$10$YVwF3Qu7DP.3ZxRSW8X0zOxBPR9V48/5krTzj9Oj00.vVz5VMz.bq');

INSERT INTO notes (user_id, kind, text) VALUES
  (1, 'thought', 'Read the chapter about templates before Friday.');
