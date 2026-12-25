import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Check,
  X,
  Pencil,
  Trash2,
  Clock,
  RefreshCw,
  FilterX,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api, qs } from '../lib/api.js';
import {
  ACTIVITY_SUGGESTIONS,
  addDays,
  fmtDateShort,
  fmtHours,
  fmtNum,
  fmtRange,
  isoDate,
  startOfWeek,
  todayISO,
} from '../lib/format.js';
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  Field,
  Loading,
  Modal,
  StatusBadge,
} from '../components/ui.jsx';

const STATUS_FILTERS = [
  ['', 'Alle Status'],
  ['eingereicht', 'Offen'],
  ['genehmigt', 'Genehmigt'],
  ['abgelehnt', 'Abgelehnt'],
];

function calcHours(start, end, pause) {
  if (!start || !end) return null;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm) - Number(pause || 0);
  return Math.round((diff / 60) * 100) / 100;
}

function timeToMinutes(t) {
  const m = /^(\d{2}):(\d{2})$/.exec(t || '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// Sucht unter den geladenen Einträgen einen zeitlichen Überschneider für denselben Mitarbeiter und Tag.
// Abgelehnte Einträge, Einträge ohne Von/Bis und der gerade bearbeitete Eintrag zählen nicht.
function findOverlap(entries, { userId, date, startTime, endTime, excludeId }) {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (start === null || end === null || !date || !userId) return null;
  return (
    entries.find(
      (e) =>
        e.id !== excludeId &&
        e.user_id === Number(userId) &&
        e.date === date &&
        e.status !== 'abgelehnt' &&
        timeToMinutes(e.start_time) !== null &&
        timeToMinutes(e.end_time) !== null &&
        timeToMinutes(e.start_time) < end &&
        timeToMinutes(e.end_time) > start
    ) || null
  );
}

function overlapMessage(overlap, date) {
  return `Zeitüberschneidung: ${overlap.user_name} hat am ${fmtDate(date)} bereits einen Eintrag von ${overlap.start_time} bis ${overlap.end_time} Uhr (${overlap.project_name}). Bitte die Zeiten anpassen.`;
}

function EntryFormModal({ entry, projects, users, entries, isApprover, me, defaultDate, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(entry);

  const [form, setForm] = useState(() => {
    if (entry) {
      return {
        user_id: entry.user_id,
        project_id: entry.project_id,
        date: entry.date,
        start_time: entry.start_time || '',
        end_time: entry.end_time || '',
        break_minutes: String(entry.break_minutes ?? 0),
        hours: entry.start_time && entry.end_time ? '' : String(entry.hours),
        activity: entry.activity || '',
        note: entry.note || '',
      };
    }
    const preferred = projects.find((p) => p.status === 'laufend') || projects[0];
    return {
      user_id: me.id,
      project_id: preferred?.id ?? '',
      date: defaultDate,
      start_time: '07:00',
      end_time: '16:00',
      break_minutes: '30',
      hours: '',
      activity: '',
      note: '',
    };
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const userOptions = users.length > 0 ? users : [me];
  const hasTimes = Boolean(form.start_time && form.end_time);
  const computed = hasTimes ? calcHours(form.start_time, form.end_time, form.break_minutes) : null;
  const invalidTimes = hasTimes && computed !== null && computed <= 0;
  const overlap =
    hasTimes && computed !== null && computed > 0
      ? findOverlap(entries, {
          userId: form.user_id,
          date: form.date,
          startTime: form.start_time,
          endTime: form.end_time,
          excludeId: entry?.id,
        })
      : null;

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.project_id) return setError('Bitte ein Projekt auswählen.');
    if (!form.date) return setError('Bitte ein Datum angeben.');
    if (hasTimes) {
      if (computed === null || computed <= 0) return setError('Die Arbeitszeit muss größer als die Pause sein (Endzeit nach Startzeit).');
      if (computed > 24) return setError('Maximal 24 Stunden pro Eintrag.');
    } else if (!form.hours || Number(form.hours) <= 0) {
      return setError('Bitte gültige Stunden angeben (oder Von/Bis ausfüllen).');
    }
    if (overlap) return setError(overlapMessage(overlap, form.date));

    const body = {
      project_id: Number(form.project_id),
      date: form.date,
      start_time: form.start_time || null,
      end_time: form.end_time || null,
      break_minutes: Number(form.break_minutes || 0),
      hours: hasTimes ? computed : Number(form.hours),
      activity: form.activity,
      note: form.note,
    };
    if (isApprover && !isEdit) body.user_id = Number(form.user_id);

    setBusy(true);
    try {
      if (isEdit) {
        await api(`/time-entries/${entry.id}`, { method: 'PUT', body });
        toast('Zeiteintrag wurde aktualisiert.');
      } else {
        await api('/time-entries', { method: 'POST', body });
        toast('Zeiteintrag wurde gespeichert.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Zeiteintrag bearbeiten' : 'Zeit erfassen'}
      subtitle={
        isEdit
          ? `${entry.user_name} · ${fmtDateShort(entry.date)}`
          : isApprover
            ? 'Arbeitszeit für dich oder einen Mitarbeiter erfassen'
            : 'Deine Arbeitszeit für ein Projekt erfassen'
      }
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      {projects.length === 0 ? (
        <div className="alert alert-info">Es gibt noch keine Projekte. Lege zuerst ein Projekt an, bevor du Zeiten erfassen kannst.</div>
      ) : (
        <form onSubmit={submit} className="form">
          <div className="form-grid form-grid-3">
            {isApprover && (
              <Field label="Mitarbeiter">
                <select value={form.user_id} onChange={set('user_id')} disabled={isEdit}>
                  {userOptions
                    .filter((u) => u.active || u.id === form.user_id)
                    .map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                        {u.id === me.id ? ' (du)' : ''}
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <Field label="Projekt" required className={isApprover ? '' : 'span-2'}>
              <select value={form.project_id} onChange={set('project_id')} required>
                <option value="">Projekt wählen …</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_number} · {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Datum" required>
              <input type="date" value={form.date} onChange={set('date')} required />
            </Field>
          </div>

          <div className="form-grid form-grid-4">
            <Field label="Von">
              <input type="time" value={form.start_time} onChange={set('start_time')} />
            </Field>
            <Field label="Bis">
              <input type="time" value={form.end_time} onChange={set('end_time')} />
            </Field>
            <Field label="Pause (Min.)">
              <input type="number" min="0" max="600" step="5" value={form.break_minutes} onChange={set('break_minutes')} disabled={!hasTimes} />
            </Field>
            <Field
              label="Stunden"
              hint={hasTimes ? 'Wird aus Von/Bis und Pause berechnet' : 'Ohne Zeiten direkt eintragen'}
            >
              <input
                type="number"
                min="0.25"
                max="24"
                step="0.25"
                value={hasTimes ? (computed === null ? '' : String(computed)) : form.hours}
                onChange={set('hours')}
                disabled={hasTimes}
                placeholder="z. B. 8"
              />
            </Field>
          </div>

          <div className="form-inline-note">
            {hasTimes ? (
              <button type="button" className="link-btn" onClick={() => setForm((f) => ({ ...f, start_time: '', end_time: '', hours: '' }))}>
                Ohne Zeiten – Stunden direkt eintragen
              </button>
            ) : (
              <button type="button" className="link-btn" onClick={() => setForm((f) => ({ ...f, start_time: '07:00', end_time: '16:00', break_minutes: f.break_minutes || '30', hours: '' }))}>
                Von/Bis angeben statt Stunden
              </button>
            )}
            {invalidTimes && <span className="field-error-text">Endzeit muss nach Startzeit liegen (inkl. Pause).</span>}
          </div>

          {overlap && !invalidTimes && (
            <div className="alert alert-error" role="alert">
              <strong>Zeitüberschneidung:</strong> {overlap.user_name} hat an diesem Tag bereits einen Eintrag von{' '}
              {overlap.start_time} bis {overlap.end_time} Uhr ({overlap.project_name}). Bitte die Zeiten anpassen.
            </div>
          )}

          <div className="form-grid form-grid-2">
            <Field label="Tätigkeit">
              <input list="activity-suggestions" value={form.activity} onChange={set('activity')} placeholder="z. B. Pflasterarbeiten" />
              <datalist id="activity-suggestions">
                {ACTIVITY_SUGGESTIONS.map((a) => (
                  <option key={a} value={a} />
                ))}
              </datalist>
            </Field>
            <Field label="Notiz">
              <input value={form.note} onChange={set('note')} placeholder="optional" />
            </Field>
          </div>

          {isApprover && !isEdit && Number(form.user_id) === me.id && (
            <div className="alert alert-info">Dein eigener Eintrag gilt direkt als genehmigt.</div>
          )}
          {isEdit && entry.status === 'abgelehnt' && (
            <div className="alert alert-info">Beim Speichern wird der Eintrag erneut zur Freigabe eingereicht.</div>
          )}
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || (Boolean(overlap) && !invalidTimes)}>
              {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Eintrag speichern'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function TimeTracking() {
  const { user, canPlan: isApprover } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [anchor, setAnchor] = useState(() => startOfWeek());
  const [allEntries, setAllEntries] = useState([]);
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [filters, setFilters] = useState(() => ({
    user_id: '',
    project_id: '',
    status: searchParams.get('status') || '',
  }));

  const from = isoDate(anchor);
  const to = isoDate(addDays(anchor, 6));
  const currentWeek = isoDate(startOfWeek());

  useEffect(() => {
    let alive = true;
    api(`/time-entries${qs({ from, to })}`)
      .then((d) => {
        if (!alive) return;
        setAllEntries(d.entries);
        setError('');
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [from, to, reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function changeWeek(nextAnchor) {
    setLoading(true);
    setAnchor(nextAnchor);
  }

  function retry() {
    setLoading(true);
    reload();
  }

  useEffect(() => {
    api('/projects')
      .then((d) => setProjects(d.projects))
      .catch(() => {});
    if (isApprover) {
      api('/users')
        .then((d) => setUsers(d.users))
        .catch(() => {});
    }
  }, [isApprover]);

  const entries = useMemo(() => {
    return allEntries.filter((e) => {
      if (filters.user_id && e.user_id !== Number(filters.user_id)) return false;
      if (filters.project_id && e.project_id !== Number(filters.project_id)) return false;
      if (filters.status && e.status !== filters.status) return false;
      return true;
    });
  }, [allEntries, filters]);

  const summary = useMemo(() => {
    const s = { total: 0, approved: 0, open: 0, rejected: 0 };
    for (const e of allEntries) {
      if (e.status === 'abgelehnt') s.rejected += e.hours;
      else {
        s.total += e.hours;
        if (e.status === 'genehmigt') s.approved += e.hours;
        else s.open += e.hours;
      }
    }
    return s;
  }, [allEntries]);

  const activeFilters = Boolean(filters.user_id || filters.project_id || filters.status);

  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [rejecting, setRejecting] = useState(null);
  const [rejectNote, setRejectNote] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);
  const [rejectError, setRejectError] = useState('');
  const [reviewingId, setReviewingId] = useState(null);

  async function approve(entry) {
    setReviewingId(entry.id);
    try {
      await api(`/time-entries/${entry.id}/review`, { method: 'POST', body: { decision: 'genehmigt' } });
      toast(`Eintrag von ${entry.user_name} wurde genehmigt.`);
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setReviewingId(null);
    }
  }

  async function confirmReject() {
    if (!rejecting) return;
    setRejectBusy(true);
    setRejectError('');
    try {
      await api(`/time-entries/${rejecting.id}/review`, {
        method: 'POST',
        body: { decision: 'abgelehnt', review_note: rejectNote },
      });
      toast('Eintrag wurde abgelehnt.');
      setRejecting(null);
      setRejectNote('');
      reload();
    } catch (err) {
      setRejectError(err.message);
    } finally {
      setRejectBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/time-entries/${deleting.id}`, { method: 'DELETE' });
      toast('Zeiteintrag wurde gelöscht.');
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  function openCreate() {
    const today = todayISO();
    const defaultDate = today >= from && today <= to ? today : from;
    setModal({ entry: null, defaultDate });
  }

  function canModify(entry) {
    if (isApprover) return true;
    return entry.user_id === user.id && entry.status !== 'genehmigt';
  }

  return (
    <div className="page">
      <div className="page-toolbar">
        <div className="week-nav">
          <button type="button" className="icon-btn icon-btn-border" onClick={() => changeWeek(addDays(anchor, -7))} aria-label="Vorherige Woche">
            <ChevronLeft size={18} />
          </button>
          <div className="week-nav-label">
            <strong>{fmtRange(from, to)}</strong>
            <span>KW {isoWeekNumber(anchor)}</span>
          </div>
          <button type="button" className="icon-btn icon-btn-border" onClick={() => changeWeek(addDays(anchor, 7))} aria-label="Nächste Woche">
            <ChevronRight size={18} />
          </button>
          {from !== currentWeek && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => changeWeek(startOfWeek())}>
              Heute
            </button>
          )}
        </div>
        <div className="spacer" />
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          <Plus size={17} /> Zeit erfassen
        </button>
      </div>

      <div className="summary-grid">
        <div className="summary-card tone-green">
          <span className="summary-label">Erfasste Stunden</span>
          <strong className="summary-value">{fmtNum(summary.total, 2)}</strong>
          <span className="summary-unit">Std. · ohne abgelehnte</span>
        </div>
        <div className="summary-card tone-cyan">
          <span className="summary-label">Genehmigt</span>
          <strong className="summary-value">{fmtNum(summary.approved, 2)}</strong>
          <span className="summary-unit">Std.</span>
        </div>
        <div className="summary-card tone-amber">
          <span className="summary-label">Offen</span>
          <strong className="summary-value">{fmtNum(summary.open, 2)}</strong>
          <span className="summary-unit">Std. · warten auf Freigabe</span>
        </div>
        <div className="summary-card tone-red">
          <span className="summary-label">Abgelehnt</span>
          <strong className="summary-value">{fmtNum(summary.rejected, 2)}</strong>
          <span className="summary-unit">Std.</span>
        </div>
      </div>

      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3>Zeiteinträge</h3>
            <p>
              {entries.length} {entries.length === 1 ? 'Eintrag' : 'Einträge'}
              {isApprover ? ' in dieser Woche' : ' · deine eigenen Einträge'}
            </p>
          </div>
          {isApprover && (
            <div className="filter-row">
              <select
                className="toolbar-select"
                value={filters.user_id}
                onChange={(e) => setFilters((f) => ({ ...f, user_id: e.target.value }))}
                aria-label="Nach Mitarbeiter filtern"
              >
                <option value="">Alle Mitarbeiter</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
              <select
                className="toolbar-select"
                value={filters.project_id}
                onChange={(e) => setFilters((f) => ({ ...f, project_id: e.target.value }))}
                aria-label="Nach Projekt filtern"
              >
                <option value="">Alle Projekte</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.project_name || p.name}
                  </option>
                ))}
              </select>
              <select
                className="toolbar-select"
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
                aria-label="Nach Status filtern"
              >
                {STATUS_FILTERS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              {activeFilters && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFilters({ user_id: '', project_id: '', status: '' })}>
                  <FilterX size={15} /> Zurücksetzen
                </button>
              )}
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-error alert-row">
            <span>Zeiteinträge konnten nicht geladen werden: {error}</span>
            <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
              <RefreshCw size={15} /> Erneut versuchen
            </button>
          </div>
        )}

        {loading ? (
          <Loading label="Zeiteinträge werden geladen …" />
        ) : entries.length === 0 ? (
          <EmptyState
            icon={Clock}
            title={allEntries.length === 0 ? 'Keine Zeiteinträge in dieser Woche' : 'Keine Einträge für diese Filter'}
            text={
              allEntries.length === 0
                ? 'Erfasse deine erste Arbeitszeit für diese Woche.'
                : 'Setze die Filter zurück, um alle Einträge der Woche zu sehen.'
            }
            action={
              allEntries.length === 0 ? (
                <button type="button" className="btn btn-primary" onClick={openCreate}>
                  <Plus size={17} /> Zeit erfassen
                </button>
              ) : (
                <button type="button" className="btn btn-ghost" onClick={() => setFilters({ user_id: '', project_id: '', status: '' })}>
                  <FilterX size={16} /> Filter zurücksetzen
                </button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-times">
              <thead>
                <tr>
                  <th>Datum</th>
                  {isApprover && <th>Mitarbeiter</th>}
                  <th>Projekt</th>
                  <th>Zeit</th>
                  <th className="num">Stunden</th>
                  <th>Tätigkeit</th>
                  <th>Status</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className={e.status === 'abgelehnt' ? 'row-rejected' : ''}>
                    <td className="nowrap">
                      <span className="cell-date">{fmtDateShort(e.date)}</span>
                    </td>
                    {isApprover && (
                      <td>
                        <span className="cell-user">
                          <Avatar name={e.user_name} color={e.user_color} size={28} />
                          {e.user_name}
                        </span>
                      </td>
                    )}
                    <td>
                      <span className="cell-project">
                        <i style={{ background: e.project_color }} />
                        <span>{e.project_name}</span>
                      </span>
                    </td>
                    <td className="nowrap">
                      {e.start_time && e.end_time ? (
                        <>
                          <span className="cell-time">
                            {e.start_time}–{e.end_time}
                          </span>
                          {e.break_minutes > 0 && <span className="cell-sub"> · {e.break_minutes} Min. Pause</span>}
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(e.hours, 2)} h</strong>
                    </td>
                    <td>
                      <span className="cell-activity">{e.activity || '–'}</span>
                      {e.note && <span className="cell-sub cell-block">{e.note}</span>}
                    </td>
                    <td>
                      <StatusBadge status={e.status} />
                      {e.status === 'abgelehnt' && e.review_note && (
                        <span className="cell-sub cell-block" title={e.review_note}>
                          {e.review_note}
                        </span>
                      )}
                    </td>
                    <td className="actions-col">
                      <div className="row-actions">
                        {isApprover && e.status !== 'genehmigt' && (
                          <button
                            type="button"
                            className="icon-btn icon-btn-success"
                            title="Genehmigen"
                            disabled={reviewingId === e.id}
                            onClick={() => approve(e)}
                          >
                            <Check size={17} />
                          </button>
                        )}
                        {isApprover && e.status === 'eingereicht' && (
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Ablehnen"
                            onClick={() => {
                              setRejectNote('');
                              setRejectError('');
                              setRejecting(e);
                            }}
                          >
                            <X size={17} />
                          </button>
                        )}
                        {canModify(e) && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="Bearbeiten"
                            onClick={() => setModal({ entry: e, defaultDate: e.date })}
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                        {canModify(e) && (
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Löschen"
                            onClick={() => {
                              setDeleteError('');
                              setDeleting(e);
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && (
        <EntryFormModal
          entry={modal.entry}
          projects={projects}
          users={users}
          entries={allEntries}
          isApprover={isApprover}
          me={user}
          defaultDate={modal.defaultDate}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}

      {rejecting && (
        <Modal
          title="Eintrag ablehnen"
          subtitle={`${rejecting.user_name} · ${fmtDateShort(rejecting.date)} · ${fmtHours(rejecting.hours)}`}
          onClose={rejectBusy ? undefined : () => setRejecting(null)}
          size="sm"
        >
          <div className="form">
            <Field label="Begründung (optional)">
              <textarea rows={3} value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} placeholder="z. B. Bitte Projekt und Tätigkeit prüfen." autoFocus />
            </Field>
            {rejectError && <div className="alert alert-error">{rejectError}</div>}
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setRejecting(null)} disabled={rejectBusy}>
                Abbrechen
              </button>
              <button type="button" className="btn btn-danger" onClick={confirmReject} disabled={rejectBusy}>
                {rejectBusy ? 'Bitte warten …' : 'Eintrag ablehnen'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {deleting && (
        <ConfirmDialog
          title="Zeiteintrag löschen?"
          confirmLabel="Eintrag löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Möchtest du den Eintrag von <strong>{deleting.user_name}</strong> vom {fmtDateShort(deleting.date)} ({fmtHours(deleting.hours)}, {deleting.project_name}) wirklich löschen?
          </p>
          <p className="muted">Das kann nicht rückgängig gemacht werden.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function isoWeekNumber(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  return Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
}
