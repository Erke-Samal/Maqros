// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// login = an HTTP-only cookie with a signed JWT { userId, name } inside
// JS on the page can't read it, the browser just sends it with every request to the api
import "dotenv/config";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { HttpError } from "../HttpError.js";

export const COOKIE_NAME = "maqros_session";
const MAX_AGE_MS = 2 * 60 * 60 * 1000; // 2 hours, same as the token's exp

// the secret comes from .env. on my laptop a random one is ok (a restart logs everyone out),
// a deployed server must have a real one
let secret = process.env.JWT_SECRET;
if (!secret) {
  if (process.env.NODE_ENV === "production") throw new Error("JWT_SECRET is required in production");
  secret = crypto.randomBytes(32).toString("hex");
  if (process.env.NODE_ENV !== "test") console.warn("JWT_SECRET not set, using a random one");
}

export function setSessionCookie(res, user) {
  const token = jwt.sign({ userId: user.id, name: user.name }, secret, { expiresIn: "2h" });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true, // document.cookie can't see it -> an XSS script can't steal it
    sameSite: "lax", // not sent on POST/fetch from other sites -> protects against CSRF
    secure: process.env.NODE_ENV === "production", // https only when deployed
    maxAge: MAX_AGE_MS,
    path: "/",
  });
}

export function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: "/" });
}

function readUser(req) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return null;
  try {
    const payload = jwt.verify(token, secret); // checks the signature AND the expiry
    return { id: payload.userId, name: payload.name };
  } catch {
    return null;
  }
}

// 401 = we don't know who you are
// 403 is checked later: we know you, but this is not yours
export function requireAuth(req, _res, next) {
  req.user = readUser(req);
  if (!req.user) throw new HttpError(401, "log in first");
  next();
}
