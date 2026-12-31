// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { createContext, useContext } from 'react';

// things that many pages need: { user, toast, confirm, onBooks, look }. without it they would go through every component as props
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
