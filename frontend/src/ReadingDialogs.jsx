import { useState } from 'react';
import { calendarDate, slots } from '../../shared/readings.js';
import { api } from './api.js';
import { Dialog, ErrorMessage } from './ui.jsx';

export function ReadingDialog({ defaults, onClose, onSaved, onSignOut }) {
  const { reading } = defaults;
  const [fields, setFields] = useState({ date: defaults.date, slot: defaults.slot, value: reading?.value ?? '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  function field(name, read = (value) => value) {
    return {
      id: `reading-${name}`,
      name,
      required: true,
      value: fields[name],
      'aria-invalid': error?.field === name || undefined,
      'aria-describedby': error?.field === name ? 'reading-error' : undefined,
      onChange: (event) => {
        setFields({ ...fields, [name]: read(event.target.value) });
        if (error) setError(null);
      },
    };
  }

  async function save(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setError(null);
    setBusy(true);
    try {
      const result = await api(reading ? `/readings/${reading.id}` : '/readings', {
        method: reading ? 'PATCH' : 'POST', body: fields, useLocalDate: true,
      });
      onSaved(result.reading);
    } catch (error) {
      if (error.status === 401) onSignOut();
      else {
        setError(error);
        form.elements.namedItem(error.field)?.focus();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog title={reading ? 'Edit reading' : 'Add reading'} onClose={onClose} busy={busy}>
      <form className="form-stack dialog-form" noValidate onSubmit={save}>
        <ErrorMessage error={error} id="reading-error" />
        <div className="field">
          <label htmlFor="reading-date">Date</label>
          <input {...field('date')} type="date" max={calendarDate()} />
        </div>
        <div className="field">
          <label htmlFor="reading-slot">Time slot</label>
          <select {...field('slot', Number)}>
            {slots.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className="field">
          <label htmlFor="reading-value">Glucose value <span className="field-unit">(mg/dl)</span></label>
          <input {...field('value')} type="text" inputMode="numeric" placeholder="e.g. 105" />
        </div>
        <div className="dialog-actions">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="button primary" disabled={busy}>{busy ? 'Saving…' : reading ? 'Save changes' : 'Save reading'}</button>
        </div>
      </form>
    </Dialog>
  );
}

export function DeleteReadingDialog({ reading, onClose, onDeleted, onSignOut }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const slot = slots.find(({ id }) => id === reading.slot);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api(`/readings/${reading.id}`, { method: 'DELETE' });
      onDeleted();
    } catch (error) {
      if (error.status === 401) onSignOut();
      else setError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Delete reading?"
      description={`Remove the ${slot.label} reading of ${reading.value} mg/dl?`}
      onClose={onClose}
      busy={busy}
    >
      <ErrorMessage error={error} />
      <div className="dialog-actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className="button danger" onClick={remove} disabled={busy}>{busy ? 'Deleting…' : 'Delete reading'}</button>
      </div>
    </Dialog>
  );
}
