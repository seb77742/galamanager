import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Trash2,
  CalendarDays,
  RefreshCw,
  Info,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api, qs } from '../lib/api.js';
import {
  addDays,
  fmtDateShort,
  fmtRange,
  isoDate,
  startOfWeek,
  weekDays,
} from '../lib/format.js';
import {
  Avatar,
  ConfirmDialog,
  Field,
  Loading,
  Modal,
} from '../components/ui.jsx';

function toMinutes(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function PlanFormModal({ plan, preselected, users, projects, onClose, onSaved, onDeleteRequest }) {
  const toast = useToast();
  const isEdit = Boolean(plan);
  const [form, setForm] = useState(() => ({
    project_id: plan?.project_id ?? projects.find((p) => p.status === 'laufend')?.id ?? projects[0]?.id ?? '',
    user_id: plan?.user_id ?? preselected?.user_id ?? '',
    date: plan?.date ?? preselected?.date ?? '',
    start_time: plan ? plan.start_time || '' : '07:00',
    end_time: plan ? plan.end_time || '' : '16:00',
    note: plan?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.project_id) return setError('Bitte ein Projekt auswählen.');
    if (!form.user_id) return setError('Bitte einen Mitarbeiter auswählen.');
    if (!form.date) return setError('Bitte ein Datum angeben.');
    if (Boolean(form.start_time) !== Boolean(form.end_time)) {
      return setError('Bitte Start- und Endzeit gemeinsam angeben oder beide leer lassen.');
    }
    if (form.start_time && toMinutes(form.end_time) <= toMinutes(form.start_time)) {
      return setError('Die Endzeit muss nach der Startzeit liegen.');
    }
    setBusy(true);
    try {
      const body = {
        project_id: Number(form.project_id),
        user_id: Number(form.user_id),
        date: form.date,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        note: form.note,
      };
      if (isEdit) {
        await api(`/planning/${plan.id}`, { method: 'PUT', body });
        toast('Einsatz wurde aktualisiert.');
      } else {
        await api('/planning', { method: 'POST', body });
        toast('Einsatz wurde eingeplant.');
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
      title={isEdit ? 'Einsatz bearbeiten' : 'Einsatz planen'}
      subtitle={isEdit ? `${plan.user_name} · ${fmtDateShort(plan.date)}` : 'Mitarbeiter einer Baustelle zuweisen'}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      {projects.length === 0 ? (
        <div className="alert alert-info">Es gibt noch keine Projekte. Lege zuerst ein Projekt an.</div>
      ) : (
        <form onSubmit={submit} className="form">
          <Field label="Projekt" required>
            <select value={form.project_id} onChange={set('project_id')} required autoFocus>
              <option value="">Projekt wählen …</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_number} · {p.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="form-grid form-grid-2">
            <Field label="Mitarbeiter" required>
              <select value={form.user_id} onChange={set('user_id')} required>
                <option value="">Mitarbeiter wählen …</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Datum" required>
              <input type="date" value={form.date} onChange={set('date')} required />
            </Field>
            <Field label="Beginn" hint="Leer lassen für ganztägig">
              <input type="time" value={form.start_time} onChange={set('start_time')} />
            </Field>
            <Field label="Ende">
              <input type="time" value={form.end_time} onChange={set('end_time')} />
            </Field>
          </div>
          <Field label="Notiz">
            <input value={form.note} onChange={set('note')} placeholder="optional, z. B. Treffpunkt 7:00 am Hof" />
          </Field>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            {isEdit && (
              <button
                type="button"
                className="btn btn-ghost btn-danger-text push-left"
                onClick={() => onDeleteRequest(plan)}
                disabled={busy}
              >
                <Trash2 size={16} /> Einsatz entfernen
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Einsatz planen'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Planning() {
  const { user, canPlan } = useAuth();
  const toast = useToast();
  const [anchor, setAnchor] = useState(() => startOfWeek());
  const [planning, setPlanning] = useState([]);
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const from = isoDate(anchor);
  const to = isoDate(addDays(anchor, 6));
  const currentWeek = isoDate(startOfWeek());
  const days = useMemo(() => weekDays(anchor), [anchor]);

  useEffect(() => {
    let alive = true;
    api(`/planning${qs({ from, to })}`)
      .then((d) => {
        if (!alive) return;
        setPlanning(d.planning);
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
    if (canPlan) {
      api('/users')
        .then((d) => setUsers(d.users))
        .catch(() => {});
    }
  }, [canPlan]);

  const rows = useMemo(() => {
    if (!canPlan) return [user];
    const active = users.filter((u) => u.active);
    // Reihenfolge: Mitarbeiter, Bauleitung, Admin – so stehen die Baustellen-Teams oben
    const order = { mitarbeiter: 0, bauleiter: 1, admin: 2 };
    return [...active].sort((a, b) => (order[a.role] ?? 3) - (order[b.role] ?? 3) || a.name.localeCompare(b.name, 'de'));
  }, [canPlan, users, user]);

  const planMap = useMemo(() => {
    const m = new Map();
    for (const p of planning) m.set(`${p.user_id}|${p.date}`, p);
    return m;
  }, [planning]);

  const plannedHours = useMemo(() => {
    let sum = 0;
    for (const p of planning) {
      if (p.start_time && p.end_time) {
        const diff = toMinutes(p.end_time) - toMinutes(p.start_time);
        if (diff > 0) sum += diff / 60;
      }
    }
    return Math.round(sum * 100) / 100;
  }, [planning]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/planning/${deleting.id}`, { method: 'DELETE' });
      toast('Einsatz wurde entfernt.');
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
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
            <span>Einsatzwoche</span>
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
        <span className="pill pill-green">
          <CalendarDays size={14} /> {planning.length} {planning.length === 1 ? 'Einsatz' : 'Einsätze'}
        </span>
        {plannedHours > 0 && <span className="pill pill-gray">{plannedHours.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Std. geplant</span>}
        <div className="spacer" />
        {canPlan && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setModal({ plan: null, preselected: { user_id: rows[0]?.id, date: days.find((d) => d.isToday)?.iso || from } })}
          >
            <Plus size={17} /> Einsatz planen
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Planung konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {loading ? (
        <Loading label="Einsatzplanung wird geladen …" />
      ) : (
        <div className="card plan-card-wrap">
          <div className="plan-scroll">
            <div className="plan-grid">
              <div className="plan-corner">Mitarbeiter</div>
              {days.map((d) => (
                <div key={d.iso} className={`plan-dayhead ${d.isToday ? 'is-today' : ''} ${d.isWeekend ? 'is-weekend' : ''}`}>
                  <span className="plan-day-name">{d.label}</span>
                  <strong>{d.day}</strong>
                  <span className="plan-day-month">{d.month}</span>
                </div>
              ))}
              {rows.map((u) => (
                <Fragment key={u.id}>
                  <div className="plan-employee">
                    <Avatar name={u.name} color={u.color} size={34} />
                    <div>
                      <strong>{u.name}</strong>
                      <span>{u.role === 'admin' ? 'Admin' : u.role === 'bauleiter' ? 'Bauleitung' : 'Mitarbeiter'}</span>
                    </div>
                  </div>
                  {days.map((d) => {
                    const item = planMap.get(`${u.id}|${d.iso}`);
                    return (
                      <div
                        key={d.iso}
                        className={`plan-cell ${d.isToday ? 'is-today' : ''} ${d.isWeekend ? 'is-weekend' : ''}`}
                      >
                        {item ? (
                          canPlan ? (
                            <button
                              type="button"
                              className="plan-item"
                              style={{ '--c': item.project_color }}
                              onClick={() => setModal({ plan: item, preselected: null })}
                              title="Einsatz bearbeiten"
                            >
                              <span className="plan-item-title">{item.project_name}</span>
                              {item.start_time && (
                                <span className="plan-item-time">
                                  {item.start_time}–{item.end_time}
                                </span>
                              )}
                              {item.note && <span className="plan-item-note">{item.note}</span>}
                            </button>
                          ) : (
                            <div className="plan-item is-static" style={{ '--c': item.project_color }}>
                              <span className="plan-item-title">{item.project_name}</span>
                              {item.start_time && (
                                <span className="plan-item-time">
                                  {item.start_time}–{item.end_time}
                                </span>
                              )}
                              {item.note && <span className="plan-item-note">{item.note}</span>}
                            </div>
                          )
                        ) : canPlan ? (
                          <button
                            type="button"
                            className="plan-add"
                            aria-label={`${u.name} am ${d.iso} einplanen`}
                            title="Einsatz planen"
                            onClick={() => setModal({ plan: null, preselected: { user_id: u.id, date: d.iso } })}
                          >
                            <Plus size={17} />
                          </button>
                        ) : (
                          <span className="plan-dash">–</span>
                        )}
                      </div>
                    );
                  })}
                </Fragment>
              ))}
            </div>
          </div>
          <div className="plan-footnote">
            <Info size={15} />
            {canPlan
              ? 'Klicke auf einen freien Tag, um einen Einsatz zu planen, oder auf einen bestehenden Einsatz, um ihn zu ändern.'
              : 'Deine Einsätze werden von der Bauleitung geplant. Bei Fragen wende dich an deinen Bauleiter.'}
          </div>
        </div>
      )}

      {modal && (
        <PlanFormModal
          plan={modal.plan}
          preselected={modal.preselected}
          users={rows}
          projects={projects}
          onClose={() => setModal(null)}
          onSaved={reload}
          onDeleteRequest={(p) => {
            setDeleteError('');
            setDeleting(p);
            setModal(null);
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Einsatz entfernen?"
          confirmLabel="Einsatz entfernen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll der Einsatz von <strong>{deleting.user_name}</strong> am {fmtDateShort(deleting.date)} im Projekt{' '}
            <strong>„{deleting.project_name}“</strong> wirklich entfernt werden?
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
