// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under section 7: see NOTICE
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { login, register } from '#api/authApi.js';
import { t } from '../i18n/index.js';

const FIELDS = [
  { name: 'name', label: 'Your name', onlyRegister: true, required: true, autoComplete: 'name' },
  { name: 'email', label: 'Email', type: 'email', required: true, autoComplete: 'email' },
  { name: 'password', label: 'Password', type: 'password', required: true, minLength: 6 },
];

// the password goes to the server once, the answer sets an HttpOnly cookie. nothing is saved in localStorage
export default function LoginPage({ onLoggedIn }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [isRegister, setIsRegister] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', name: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});

  async function handleSubmit(e) {
    e.preventDefault();
    setSending(true);
    setError('');
    setFields({});
    try {
      onLoggedIn(isRegister ? await register(form) : await login(form.email, form.password));
      navigate(location.state?.from ?? '/library', { replace: true }); // back to where the user wanted to go
    } catch (err) {
      setError(err.message); // 401 wrong password, 409 email taken, 400 fields, 0 server is off
      setFields(err.fields);
      setSending(false);
    }
  }

  return (
    <section className="login">
      <img src="/book.svg" alt="" width="64" height="64" />
      <h1>{isRegister ? t('Create account') : 'Maqros'}</h1>
      <p className="login-lead">{t('Read EPUB, PDF, DjVu, FB2, MOBI, DOCX and comics in the browser. Keep your notes next to the text.')}</p>
      <form className="form" onSubmit={handleSubmit}>
        {FIELDS.filter((f) => isRegister || !f.onlyRegister).map(({ label, onlyRegister, ...input }) => (
          <label key={input.name}>
            {t(label)}
            <input
              autoComplete={input.name === 'password' ? (isRegister ? 'new-password' : 'current-password') : 'off'}
              {...input}
              value={form[input.name]}
              aria-invalid={Boolean(fields[input.name])}
              aria-describedby={fields[input.name] ? `${input.name}-error` : undefined}
              onChange={(e) => setForm({ ...form, [input.name]: e.target.value })}
            />
            {fields[input.name] && <span className="error" id={`${input.name}-error`}>{fields[input.name]}</span>}
          </label>
        ))}
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" className="btn btn-primary btn-big" disabled={sending}>
          {sending ? t('Wait…') : isRegister ? t('Create account') : t('Log in')}
        </button>
      </form>
      <button type="button" className="btn btn-flat" onClick={() => setIsRegister(!isRegister)}>
        {isRegister ? t('I already have an account') : t('Create a new account')}
      </button>
      <p className="muted">{t('Demo: demo@maqros.app / maqros123')}</p>
    </section>
  );
}
