import { request } from './client.js';

export const login = (email, password) => request('/api/auth/login', { method: 'POST', body: { email, password } });
export const register = (form) => request('/api/auth/register', { method: 'POST', body: form });
export const logout = () => request('/api/auth/logout', { method: 'POST' });
export const getMe = () => request('/api/auth/me');
