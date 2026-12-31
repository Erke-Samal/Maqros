// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { query } from "../db.js";

// what the client may see about a user
const PUBLIC = "id, email, name";

export async function create({ email, name, passwordHash }) {
  const [user] = await query(
    `INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING ${PUBLIC}`,
    [email, name, passwordHash],
  );
  return user;
}

// with the hash, only for login
export async function findByEmail(email) {
  const [row] = await query(`SELECT ${PUBLIC}, password_hash FROM users WHERE email = $1`, [email]);
  return row;
}

export async function findById(id) {
  const [user] = await query(`SELECT ${PUBLIC} FROM users WHERE id = $1`, [id]);
  return user;
}
