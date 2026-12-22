import { useState } from 'react';
import { api } from './api.js';
import { Dialog, ErrorMessage } from './ui.jsx';

export default function DeleteAccountDialog({ onClose, onSignOut }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function remove(event) {
    event.preventDefault();
    const input = event.currentTarget.elements.namedItem('password');
    const password = input.value;
    input.value = '';
    setError(null);
    setBusy(true);
    try {
      await api('/auth/me', { method: 'DELETE', body: { password } });
      onSignOut('Your account and readings were deleted.');
    } catch (error) {
      if (error.status === 401) onSignOut();
      else {
        setError(error);
        input.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Delete account?"
      description="This permanently deletes your account and all your glucose readings and signs you out on every device."
      onClose={onClose}
      busy={busy}
    >
      <form className="form-stack dialog-form" onSubmit={remove}>
        <ErrorMessage error={error} id="delete-account-error" />
        <div className="field">
          <label htmlFor="delete-account-password">Current password</label>
          <input
            id="delete-account-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            readOnly={busy}
            aria-invalid={error?.field === 'password' || undefined}
            aria-describedby={error?.field === 'password' ? 'delete-account-error' : undefined}
          />
        </div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="button danger" disabled={busy}>{busy ? 'Deleting…' : 'Delete account'}</button>
        </div>
      </form>
    </Dialog>
  );
}
