// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { defaultClientConditions, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite build` = the site, `vite build --mode app` = the window of desktop/.
// the condition chooses the folder for #api in package.json
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { port: 5173 },
  ...(mode === 'app' && {
    resolve: { conditions: ['app', ...defaultClientConditions] },
    build: { outDir: 'dist-app' },
  }),
}));
