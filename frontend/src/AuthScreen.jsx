import { useState } from 'react';
import { Activity, ArrowRight, CalendarDays, CheckCircle2, Droplet } from 'lucide-react';
import { api } from './api.js';
import { Brand, ErrorMessage } from './ui.jsx';

export default function AuthScreen({ onSignIn, initialNotice }) {
  const [registering, setRegistering] = useState(false);
  const [fields, setFields] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(initialNotice);
  const [busy, setBusy] = useState(false);

  function field(name) {
    return {
      id: name,
      name,
      required: true,
      value: fields[name],
      'aria-invalid': error?.field === name || undefined,
      'aria-describedby': error?.field === name ? 'auth-error' : undefined,
      onChange: (event) => {
        setFields({ ...fields, [name]: event.target.value });
        if (error) setError(null);
      },
    };
  }

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setFields((current) => ({ ...current, password: '' }));
    setBusy(true);
    setError(null);
    setNotice('');
    try {
      if (registering) {
        await api('/auth/register', { method: 'POST', body: fields });
        setFields({ name: '', email: fields.email.trim(), password: '' });
        setRegistering(false);
        setNotice('Continue to log in with your email and password.');
      } else {
        const { user } = await api('/auth/login', {
          method: 'POST', body: { email: fields.email, password: fields.password },
        });
        onSignIn(user);
      }
    } catch (error) {
      setError(error);
      form.elements.namedItem(error.field)?.focus();
    } finally {
      setBusy(false);
    }
  }

  function switchMode() {
    setRegistering(!registering);
    setFields({ ...fields, password: '' });
    setError(null);
    setNotice('');
  }

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <aside className="auth-aside" aria-label="About Sweety">
          <Brand />
          <div className="auth-art" aria-hidden="true">
            <span className="art-orbit outer" />
            <span className="art-orbit inner" />
            <span className="art-icon art-activity"><Activity size={29} /></span>
            <span className="art-icon art-calendar"><CalendarDays size={26} /></span>
            <span className="art-drop"><Droplet size={73} strokeWidth={1.7} /></span>
          </div>
          <div className="auth-intro">
            <h2>Your daily glucose log.</h2>
            <p>Record up to four readings a day and see your daily and monthly reports in one place.</p>
          </div>
        </aside>

        <section className="auth-content" aria-labelledby="auth-heading">
          <div className="mobile-brand"><Brand /></div>
          <h1 id="auth-heading">{registering ? 'Create an account' : 'Welcome back'}</h1>
          <p className="auth-subtitle">{registering ? 'Start tracking your blood glucose with Sweety.' : 'Log in to view your blood glucose readings.'}</p>

          <form className="form-stack" noValidate onSubmit={submit}>
            {notice && <div className="alert alert-success" role="status"><CheckCircle2 size={17} aria-hidden="true" />{notice}</div>}
            <ErrorMessage error={error} id="auth-error" />
            {registering && (
              <div className="field">
                <label htmlFor="name">Name</label>
                <input {...field('name')} autoComplete="name" maxLength={100} placeholder="Your name" />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email address</label>
              <input {...field('email')} type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                {...field('password')}
                type="password"
                autoComplete={registering ? 'new-password' : 'current-password'}
                placeholder={registering ? 'At least 8 characters' : 'Your password'}
              />
            </div>
            <button className="button primary auth-submit" disabled={busy}>
              {busy ? 'Please wait…' : registering ? 'Create account' : 'Log in'}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </form>
          <p className="auth-switch">
            {registering ? 'Already have an account?' : 'New to Sweety?'}{' '}
            <button type="button" className="text-button" onClick={switchMode} disabled={busy}>
              {registering ? 'Log in' : 'Create an account'}
            </button>
          </p>
        </section>
      </div>
    </main>
  );
}
