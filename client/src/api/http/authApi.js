// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { clearBooks } from './bookCache.js';
import { request } from './client.js';

export { setUnauthorizedHandler } from './client.js';

// somebody else could be here before, their books must not stay on this device
async function enter(answer) {
  const user = await answer;
  clearBooks(user.id);
  return user;
}

export const login = (email, password) => enter(request('/api/auth/login', { method: 'POST', body: { email, password } }));
export const register = (form) => enter(request('/api/auth/register', { method: 'POST', body: form }));
export const getMe = () => enter(request('/api/auth/me'));

export async function logout() {
  await request('/api/auth/logout', { method: 'POST' });
  await clearBooks(); // the book files kept on this device
}
