// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// npm run db:reset -> clean demo data. stop the server first
import { resetDb, closeDb, dbKind } from "../src/db.js";
import { addSampleBooks } from "../src/sampleBooks.js";

// a real database can hold real books, so it needs an extra word
if (process.env.DATABASE_URL && !process.argv.includes("--force")) {
  console.error("DATABASE_URL is set, this would delete everything there. Run: npm run db:reset -- --force");
  process.exit(1);
}
await resetDb();
await addSampleBooks();
await closeDb();
console.log(`demo data is ready (${dbKind})`);
