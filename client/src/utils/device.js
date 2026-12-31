// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// what a phone does differently
export const isAndroid = /Android/.test(navigator.userAgent);
export const isComputer = !/Android|iPhone|iPad/.test(navigator.userAgent);
