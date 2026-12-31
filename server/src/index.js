// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { app } from "./app.js";
import { addSampleBooks } from "./sampleBooks.js";
import { initDb, closeDb, dbKind } from "./db.js";

const PORT = process.env.PORT || 3000;

const firstStart = await initDb();
if (firstStart) await addSampleBooks();
const server = app.listen(PORT, (err) => {
  if (err) {
    console.error(`could not start on port ${PORT}: ${err.message}`);
    process.exit(1);
  }
  console.log(`Maqros http://localhost:${PORT} · db: ${dbKind}`);
});

// Ctrl+C or a restart: finish writing to the database first
for (const signal of ["SIGINT", "SIGTERM", "SIGUSR2"]) {
  process.once(signal, () => {
    server.closeAllConnections();
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  });
}
