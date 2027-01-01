// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// is the page still a turning circle? see FetchState.jsx
const WAITS = '.empty[role=status]';
export const isLoading = (node) => !node.matches || node.matches(WAITS) || Boolean(node.querySelector(WAITS));
