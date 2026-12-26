import { createContext, useContext } from 'react';

// things that many pages need: { user, toast, confirm }. without it they would go through every component as props
export const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);
