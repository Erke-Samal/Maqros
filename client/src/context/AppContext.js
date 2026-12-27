// SPDX-License-Identifier: AGPL-3.0-or-later
import { createContext, useContext } from 'react';

// things that many pages need: { user, toast, confirm, onBooks, look }. without it they would go through every component as props
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
