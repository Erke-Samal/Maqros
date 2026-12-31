// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
// for a guest of the site. the reader finds the same in the settings
import { Link } from 'react-router-dom';
import About from '../components/About.jsx';
import { t } from '../i18n/index.js';

export default function AboutPage() {
  return (
    <section className="about">
      <img src="/book.svg" alt="" width="80" height="80" />
      <h1>Maqros</h1>
      <About />
      <Link to="/library" className="btn btn-primary">{t('Open the library')}</Link>
    </section>
  );
}
