// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// one person, one computer: there is nobody to log in
export const getMe = async () => ({ id: 'local', name: '' });
export const login = getMe;
export const register = getMe;
export const logout = async () => {};
export const setUnauthorizedHandler = () => {};
