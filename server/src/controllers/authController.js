// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import bcrypt from "bcrypt";
import { HttpError } from "../HttpError.js";
import * as users from "../models/users.js";
import { setSessionCookie, clearSessionCookie } from "../middleware/auth.js";

// 2^10 rounds, ~60ms. slow on purpose: guessing millions of passwords takes too long
const BCRYPT_COST = 10;

export async function register(req, res) {
  const body = req.body ?? {};
  const email = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const name = String(body.name ?? "").trim();

  const fields = {};
  if (!/^\S+@\S+\.\S+$/.test(email)) fields.email = "valid email required";
  if (password.length < 6) fields.password = "password min 6 chars";
  if (Buffer.byteLength(password) > 72) fields.password = "password is too long"; // bcrypt ignores bytes after 72
  if (name.length < 2 || name.length > 60) fields.name = "name must be 2-60 chars";
  if (Object.keys(fields).length) throw new HttpError(400, "validation failed", fields);

  const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
  try {
    const user = await users.create({ email, name, passwordHash });
    setSessionCookie(res, user);
    res.status(201).json(user);
  } catch (err) {
    // 23505 = unique_violation in postgres, email is UNIQUE in schema.sql
    if (err.code === "23505") throw new HttpError(409, "email already registered");
    throw err;
  }
}

export async function login(req, res) {
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  if (!email || !password) throw new HttpError(400, "email and password required");

  // same answer for "no such email" and "wrong password", otherwise anyone can check who is registered
  const row = await users.findByEmail(email);
  const ok = row?.password_hash ? await bcrypt.compare(password, row.password_hash) : false;
  if (!ok) throw new HttpError(401, "wrong email or password");

  const { password_hash, ...user } = row; // the hash never leaves the server
  setSessionCookie(res, user);
  res.json(user);
}

// a jwt can't be "deleted" on the server, so logout = tell the browser to drop the cookie
export function logout(_req, res) {
  clearSessionCookie(res);
  res.status(204).end();
}

// the client asks this on start, because it can't read the HttpOnly cookie itself
export async function me(req, res) {
  const user = await users.findById(req.user.id);
  if (!user) throw new HttpError(401, "user no longer exists");
  res.json(user);
}
