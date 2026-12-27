// SPDX-License-Identifier: AGPL-3.0-or-later
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { getLanguage, setTexts } from './i18n/index.js';
import { applyLook, loadLook } from './theme.js';
import './index.css';

setTexts(getLanguage());
applyLook(loadLook()); // before the first render, so a dark page doesn't blink white

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
