// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import './utils/beforeBack.js'; // before the router starts
import App from './App.jsx';
import { getLanguage, loadTexts, setTexts } from './i18n/index.js';
import { isAndroid } from './utils/device.js';
import { feelPresses, holdLinks } from './utils/press.js';
import { isApp } from '#api/platform.js';
import { applyLook, loadLook } from './theme.js';
import './index.css';
import './material.css';
import './fluent.css';

// a page of a site can be pulled apart by two fingers, a program can not. books and pictures have their own zoom
if (isAndroid && isApp) document.querySelector('meta[name="viewport"]').content += ', maximum-scale=1, user-scalable=no';
applyLook(loadLook()); // before the first render, so a dark page doesn't blink white
feelPresses();
holdLinks(document);
const language = await loadTexts(getLanguage()).then(getLanguage, () => 'en'); // without the texts everything is English
setTexts(language);

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App firstLanguage={language} />
    </BrowserRouter>
  </StrictMode>,
);
