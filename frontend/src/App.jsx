import { useEffect, useState } from 'react';
import { api } from './api.js';
import AuthScreen from './AuthScreen.jsx';
import Dashboard from './Dashboard.jsx';
import { Brand, ErrorMessage } from './ui.jsx';

export default function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [signOutNotice, setSignOutNotice] = useState('');

  function signOut(notice = '') {
    setSignOutNotice(notice);
    setUser(null);
  }

  useEffect(() => {
    const controller = new AbortController();
    api('/auth/me', { signal: controller.signal })
      .then(({ user }) => setUser(user))
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error.status === 401) setUser(null);
        else setError(error);
      });
    return () => controller.abort();
  }, [attempt]);

  if (user === undefined) {
    return (
      <main className="startup">
        <Brand />
        {error ? (
          <>
            <ErrorMessage error={error} />
            <button className="button secondary" onClick={() => { setError(null); setAttempt(attempt + 1); }}>
              Try again
            </button>
          </>
        ) : <p role="status">Loading Sweety…</p>}
      </main>
    );
  }

  return user
    ? <Dashboard user={user} onSignOut={signOut} />
    : <AuthScreen onSignIn={setUser} initialNotice={signOutNotice} />;
}
