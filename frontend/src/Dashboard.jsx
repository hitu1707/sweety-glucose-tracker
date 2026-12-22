import { useEffect, useState } from 'react';
import {
  Activity, ArrowDownRight, ArrowUpRight, CalendarDays, CheckCircle2, ClipboardList,
  Coffee, Droplets, LogOut, Moon, Pencil, Plus, Sun, Trash2, Utensils,
} from 'lucide-react';
import { calendarDate, slots } from '../../shared/readings.js';
import { api } from './api.js';
import { Brand, ErrorMessage } from './ui.jsx';
import { DeleteReadingDialog, ReadingDialog } from './ReadingDialogs.jsx';
import DeleteAccountDialog from './DeleteAccountDialog.jsx';

const periods = [
  { id: 'daily', label: 'Daily' },
  { id: 'month-to-date', label: 'Month-to-date' },
  { id: 'monthly', label: 'Monthly' },
];

const metrics = [
  { key: 'highest', label: 'Highest', Icon: ArrowUpRight, tone: 'violet' },
  { key: 'lowest', label: 'Lowest', Icon: ArrowDownRight, tone: 'blue' },
  { key: 'average', label: 'Average', Icon: Activity, tone: 'mint' },
  { key: 'count', label: 'Readings', Icon: ClipboardList, tone: 'peach' },
];

const slotIcons = [Sun, Coffee, Utensils, Moon];
const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' });
const eraDateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', era: 'short', timeZone: 'UTC',
});

function formatRange({ start, end }) {
  const first = new Date(`${start}T00:00:00Z`);
  const last = new Date(`${end}T00:00:00Z`);
  const formatter = start.startsWith('0000') ? eraDateFormat : dateFormat;
  return start === end ? formatter.format(first) : formatter.formatRange(first, last);
}

function useReport(date, period, revision, onSignOut) {
  const [result, setResult] = useState(null);
  const key = `${date}/${period}/${revision}`;

  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ date, period });
    api(`/reports?${query}`, { signal: controller.signal, useLocalDate: true })
      .then((report) => setResult({ key, report }))
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error.status === 401) onSignOut();
        else setResult({ key, error });
      });
    return () => controller.abort();
  }, [date, period, key, onSignOut]);

  return result?.key === key ? result : null;
}

function ReportSummary({ stats }) {
  return (
    <dl className="metrics">
      {metrics.map(({ key, label, Icon, tone }) => {
        const value = key === 'average' ? stats.average?.toFixed(1) : stats[key];
        return (
          <div className="metric" key={key}>
            <dt><span className={`metric-icon ${tone}`}><Icon size={19} aria-hidden="true" /></span>{label}</dt>
            <dd>{value ?? '—'}{key !== 'count' && <span className="unit">mg/dl</span>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

function EmptyReadings({ daily, onAdd }) {
  return (
    <div className="empty-readings">
      <span className="empty-icon"><Droplets size={26} aria-hidden="true" /></span>
      <h3>{daily ? 'No readings for this day' : 'No readings in this period'}</h3>
      {daily
        ? <button className="text-button empty-action" onClick={onAdd}><Plus size={16} aria-hidden="true" /> Add a reading</button>
        : <p>Choose a different report date to see other readings.</p>}
    </div>
  );
}

function DailyReadings({ readings, onAdd, onEdit, onDelete }) {
  return (
    <section className="log-panel" aria-labelledby="daily-readings-heading">
      <div className="log-heading">
        <h2 id="daily-readings-heading">Daily readings</h2>
        <span className="count-pill">{readings.length} of {slots.length} logged</span>
      </div>
      {readings.length === 0 ? <EmptyReadings daily onAdd={onAdd} /> : (
        <table className="readings-table">
          <thead><tr><th scope="col">Time slot</th><th scope="col">Glucose</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {readings.map((reading) => {
              const index = reading.slot - 1;
              const Icon = slotIcons[index];
              const { label } = slots[index];
              return (
                <tr key={reading.id}>
                  <th scope="row"><span className="slot-label"><span className="slot-icon"><Icon size={17} aria-hidden="true" /></span>{label}</span></th>
                  <td><strong>{reading.value}</strong> <span className="table-unit">mg/dl</span></td>
                  <td>
                    <div className="row-actions">
                      <button className="icon-button" onClick={() => onEdit(reading)} aria-label={`Edit ${label} reading`} title="Edit reading">
                        <Pencil size={17} aria-hidden="true" />
                      </button>
                      <button className="icon-button delete-action" onClick={() => onDelete(reading)} aria-label={`Delete ${label} reading`} title="Delete reading">
                        <Trash2 size={17} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function Dashboard({ user, onSignOut }) {
  const [date, setDate] = useState(calendarDate);
  const [period, setPeriod] = useState('daily');
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState(null);
  const [notice, setNotice] = useState('');
  const [signOutError, setSignOutError] = useState(null);
  const [signingOut, setSigningOut] = useState(false);
  const result = useReport(date, period, revision, onSignOut);
  const report = result?.report;

  async function signOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      await api('/auth/logout', { method: 'POST', body: {} });
      onSignOut();
    } catch (error) {
      setSignOutError(error);
      setSigningOut(false);
    }
  }

  function refresh() {
    setRevision((value) => value + 1);
  }

  function addReading() {
    const freeSlot = slots.find(({ id }) => !report?.readings?.some(({ slot }) => slot === id));
    setDialog({ date, slot: freeSlot?.id ?? slots[0].id });
  }

  function saved(reading) {
    setNotice(dialog.reading ? 'Reading updated.' : 'Reading added.');
    setDate(reading.date);
    setPeriod('daily');
    setDialog(null);
    refresh();
  }

  function deleted() {
    setDialog(null);
    setNotice('Reading deleted.');
    refresh();
  }

  return (
    <>
      <header className="topbar">
        <div className="topbar-content content-width">
          <Brand />
          <div className="account">
            <span className="avatar" aria-hidden="true">{Array.from(user.name)[0].toLocaleUpperCase()}</span>
            <span className="account-name" title={user.name}>{user.name}</span>
            <button className="icon-button sign-out" onClick={signOut} disabled={signingOut} aria-label="Log out" title="Log out">
              <LogOut size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="dashboard content-width">
        <div className="page-heading">
          <h1>Glucose overview</h1>
          <button className="button primary" onClick={addReading}><Plus size={19} aria-hidden="true" /> Add reading</button>
        </div>

        <ErrorMessage error={signOutError} />
        <div className="report-toolbar">
          <div className="period-controls" role="group" aria-label="Report period">
            {periods.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={period === id} onClick={() => { setPeriod(id); setNotice(''); }}>
                {label}
              </button>
            ))}
          </div>
          <label className="report-date">
            <span>Report date</span>
            <input
              type="date"
              max={calendarDate()}
              value={date}
              onChange={(event) => {
                if (event.target.value) setDate(event.target.value);
                setNotice('');
              }}
            />
          </label>
        </div>

        {notice && <div className="alert alert-success dashboard-notice" role="status"><CheckCircle2 size={17} aria-hidden="true" />{notice}</div>}
        {!result && <p className="report-status" role="status">Loading report…</p>}
        {result?.error && (
          <div className="report-status">
            <ErrorMessage error={result.error} />
            <button className="button secondary" onClick={refresh}>Try again</button>
          </div>
        )}
        {report && (
          <>
            <section className="report-summary" aria-labelledby="report-heading">
              <div className="summary-heading">
                <h2 id="report-heading">{periods.find(({ id }) => id === period).label} report</h2>
                <p><CalendarDays size={16} aria-hidden="true" /> {formatRange(report.range)}</p>
              </div>
              <ReportSummary stats={report.stats} />
            </section>
            {period === 'daily' && (
              <DailyReadings
                readings={report.readings}
                onAdd={addReading}
                onEdit={(reading) => setDialog({ reading, date: reading.date, slot: reading.slot })}
                onDelete={(reading) => setDialog({ reading, deleting: true })}
              />
            )}
            {period !== 'daily' && report.stats.count === 0 && <div className="log-panel"><EmptyReadings /></div>}
          </>
        )}
        <footer className="account-actions">
          <button className="text-button account-delete" onClick={() => setDialog({ deletingAccount: true })}>
            Delete account
          </button>
        </footer>
      </main>

      {dialog?.deletingAccount ? (
        <DeleteAccountDialog onClose={() => setDialog(null)} onSignOut={onSignOut} />
      ) : dialog?.deleting ? (
        <DeleteReadingDialog reading={dialog.reading} onDeleted={deleted} onClose={() => setDialog(null)} onSignOut={onSignOut} />
      ) : dialog && (
        <ReadingDialog defaults={dialog} onSaved={saved} onClose={() => setDialog(null)} onSignOut={onSignOut} />
      )}
    </>
  );
}
