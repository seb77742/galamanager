import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Trash2,
  CalendarDays,
  RefreshCw,
  Info,
  UsersRound,
  Wrench,
  Check,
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
import { deviceSubtitle } from '../lib/devices.js';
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

function DevicePicker({ devices, selected, onToggle }) {
  return (
    <div className="pick-grid">
      {devices.map((d) => {
        const on = selected.includes(d.id);
        return (
          <button
            key={d.id}
            type="button"
            className={`pick-chip ${on ? 'is-selected' : ''}`}
            aria-pressed={on}
            onClick={() => onToggle(d.id)}
          >
            <span className="pick-chip-icon">{on ? <Check size={15} /> : <Wrench size={15} />}</span>
            <span className="pick-chip-text">
              <strong>{d.name}</strong>
              <span>{deviceSubtitle(d)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function PlanFormModal({ plan, preselected, planning, users, projects, devices, onClose, onSaved, onDeleteRequest }) {
  const toast = useToast();
  const isEdit = Boolean(plan);
  const [form, setForm] = useState(() => ({
    project_id: plan?.project_id ?? projects.find((p) => p.status === 'laufend')?.id ?? projects[0]?.id ?? '',
    user_id: plan?.user_id ?? preselected?.user_id ?? '',
    date: plan?.date ?? preselected?.date ?? '',
    // Beim zusätzlichen Einsatz am selben Tag zunächst ohne Zeiten (ganztägig), damit nichts kollidiert
    start_time: plan ? plan.start_time || '' : preselected?.hasExisting ? '' : '07:00',
    end_time: plan ? plan.end_time || '' : preselected?.hasExisting ? '' : '16:00',
    note: plan?.note || '',
  }));
  const [deviceIds, setDeviceIds] = useState(() => (plan?.devices || []).map((d) => d.id));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function toggleDevice(id) {
    setDeviceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  // Live-Warnung, wenn sich die Zeiten mit einem anderen Einsatz desselben Mitarbeiters am selben Tag überschneiden
  const overlap =
    form.user_id && form.date && form.start_time && form.end_time && toMinutes(form.end_time) > toMinutes(form.start_time)
      ? planning.find(
          (p) =>
            p.id !== plan?.id &&
            p.user_id === Number(form.user_id) &&
            p.date === form.date &&
            p.start_time &&
            p.end_time &&
            toMinutes(p.start_time) < toMinutes(form.end_time) &&
            toMinutes(p.end_time) > toMinutes(form.start_time)
        ) || null
      : null;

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
    if (overlap) return setError(`Zeitüberschneidung: ${overlap.user_name} ist an diesem Tag bereits für „${overlap.project_name}“ eingeplant. Bitte die Zeiten anpassen.`);
    setBusy(true);
    try {
      const body = {
        project_id: Number(form.project_id),
        user_id: Number(form.user_id),
        date: form.date,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        note: form.note,
        device_ids: deviceIds,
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
      subtitle={
        isEdit
          ? `${plan.user_name} · ${fmtDateShort(plan.date)}`
          : preselected?.hasExisting
            ? 'Weiterer Einsatz am selben Tag'
            : 'Mitarbeiter einer Baustelle zuweisen'
      }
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
          <div className="field">
            <span className="field-label">Geräte</span>
            {devices.length === 0 ? (
              <span className="field-hint">
                Noch keine Geräte angelegt – auf der Seite{' '}
                <Link to="/geraete" className="inline-link">
                  Geräte
                </Link>{' '}
                erfassen.
              </span>
            ) : (
              <>
                <DevicePicker devices={devices} selected={deviceIds} onToggle={toggleDevice} />
                <span className="field-hint">
                  Optional, mehrere Geräte wählbar – zugeordnete Geräte erscheinen auch in der Geräteliste des Projekts.
                </span>
              </>
            )}
          </div>
          <Field label="Notiz">
            <input value={form.note} onChange={set('note')} placeholder="optional, z. B. Treffpunkt 7:00 am Hof" />
          </Field>
          {overlap && (
            <div className="alert alert-error" role="alert">
              <strong>Zeitüberschneidung:</strong> {overlap.user_name} ist an diesem Tag bereits von {overlap.start_time} bis{' '}
              {overlap.end_time} Uhr für „{overlap.project_name}“ eingeplant. Bitte die Zeiten anpassen.
            </div>
          )}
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
            <button type="submit" className="btn btn-primary" disabled={busy || Boolean(overlap)}>
              {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Einsatz planen'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function CrewFormModal({ crewPlan, preselected, planning, users, projects, devices, onClose, onSaved, onDeleteRequest }) {
  const toast = useToast();
  const crewId = crewPlan?.crew_id || null;
  const isEdit = Boolean(crewId);
  const [form, setForm] = useState(() => ({
    name: crewPlan?.crew_name || '',
    project_id: String(
      crewPlan?.project_id ?? projects.find((p) => p.status === 'laufend')?.id ?? projects[0]?.id ?? ''
    ),
    date: crewPlan?.date ?? preselected?.date ?? '',
    start_time: crewPlan ? crewPlan.start_time || '' : '07:00',
    end_time: crewPlan ? crewPlan.end_time || '' : '16:00',
    note: crewPlan?.note || '',
  }));
  const [memberIds, setMemberIds] = useState(() =>
    isEdit ? [...new Set(planning.filter((p) => p.crew_id === crewId).map((p) => p.user_id))] : []
  );
  const [deviceIds, setDeviceIds] = useState(() => (crewPlan?.devices || []).map((d) => d.id));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function toggleMember(id) {
    setMemberIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function toggleDevice(id) {
    setDeviceIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  // Live-Warnung: Überschneidung eines gewählten Mitglieds mit einer anderen Planung am selben Tag
  const conflicts = useMemo(() => {
    if (!form.date || !form.start_time || !form.end_time) return [];
    if (toMinutes(form.end_time) <= toMinutes(form.start_time)) return [];
    const list = [];
    for (const uid of memberIds) {
      const other = planning.find(
        (p) =>
          p.user_id === uid &&
          p.date === form.date &&
          !(crewId && p.crew_id === crewId) &&
          p.start_time &&
          p.end_time &&
          toMinutes(p.start_time) < toMinutes(form.end_time) &&
          toMinutes(p.end_time) > toMinutes(form.start_time)
      );
      if (other) list.push(other);
    }
    return list;
  }, [form.date, form.start_time, form.end_time, memberIds, planning, crewId]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte einen Namen für die Kolonne angeben.');
    if (!form.project_id) return setError('Bitte ein Projekt auswählen.');
    if (!form.date) return setError('Bitte ein Datum angeben.');
    if (memberIds.length === 0) return setError('Bitte mindestens einen Mitarbeiter für die Kolonne auswählen.');
    if (Boolean(form.start_time) !== Boolean(form.end_time)) {
      return setError('Bitte Start- und Endzeit gemeinsam angeben oder beide leer lassen.');
    }
    if (form.start_time && toMinutes(form.end_time) <= toMinutes(form.start_time)) {
      return setError('Die Endzeit muss nach der Startzeit liegen.');
    }
    if (conflicts.length > 0) {
      return setError('Bitte die markierten Zeitüberschneidungen auflösen.');
    }
    setBusy(true);
    try {
      const body = {
        name: form.name,
        project_id: Number(form.project_id),
        date: form.date,
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        note: form.note,
        user_ids: memberIds,
        device_ids: deviceIds,
      };
      if (isEdit) {
        await api(`/planning/crews/${crewId}`, { method: 'PUT', body });
        toast('Kolonne wurde aktualisiert.');
      } else {
        await api('/planning/crews', { method: 'POST', body });
        toast('Kolonne wurde eingeplant.');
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
      title={isEdit ? 'Kolonne bearbeiten' : 'Kolonne planen'}
      subtitle={
        isEdit
          ? `${crewPlan.crew_name} · ${fmtDateShort(crewPlan.date)}`
          : 'Mehrere Mitarbeiter und Geräte gemeinsam auf eine Baustelle'
      }
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      {projects.length === 0 ? (
        <div className="alert alert-info">Es gibt noch keine Projekte. Lege zuerst ein Projekt an.</div>
      ) : (
        <form onSubmit={submit} className="form">
          <Field label="Bezeichnung" required hint="Name der Kolonne – erscheint in der Einsatzplanung auf den Einsätzen">
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Kolonne Grün"
              required
              autoFocus
            />
          </Field>
          <div className="form-grid form-grid-2">
            <Field label="Projekt" required>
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
            <Field label="Beginn" hint="Leer lassen für ganztägig">
              <input type="time" value={form.start_time} onChange={set('start_time')} />
            </Field>
            <Field label="Ende">
              <input type="time" value={form.end_time} onChange={set('end_time')} />
            </Field>
          </div>

          <div className="field">
            <span className="field-label">
              Mitarbeiter <span className="field-count">{memberIds.length} ausgewählt</span>
            </span>
            {users.length === 0 ? (
              <span className="field-hint">Es sind keine aktiven Mitarbeiter vorhanden.</span>
            ) : (
              <>
                <div className="pick-grid">
                  {users.map((u) => {
                    const on = memberIds.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        className={`pick-chip pick-chip-user ${on ? 'is-selected' : ''}`}
                        aria-pressed={on}
                        onClick={() => toggleMember(u.id)}
                      >
                        <Avatar name={u.name} color={u.color} size={26} />
                        <span className="pick-chip-text">
                          <strong>{u.name}</strong>
                          <span>{u.role === 'admin' ? 'Admin' : u.role === 'bauleiter' ? 'Bauleitung' : 'Mitarbeiter'}</span>
                        </span>
                        <span className="pick-chip-check">{on && <Check size={15} />}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="field-hint">Mehrere Mitarbeiter wählbar – für jede Person wird ein eigener Einsatz angelegt.</span>
              </>
            )}
          </div>

          <div className="field">
            <span className="field-label">
              Geräte {deviceIds.length > 0 && <span className="field-count">{deviceIds.length} ausgewählt</span>}
            </span>
            {devices.length === 0 ? (
              <span className="field-hint">
                Noch keine Geräte angelegt – auf der Seite{' '}
                <Link to="/geraete" className="inline-link">
                  Geräte
                </Link>{' '}
                erfassen.
              </span>
            ) : (
              <>
                <DevicePicker devices={devices} selected={deviceIds} onToggle={toggleDevice} />
                <span className="field-hint">
                  Optional, mehrere Geräte wählbar – die Geräte werden der Kolonne und der Geräteliste des Projekts zugeordnet.
                </span>
              </>
            )}
          </div>

          <Field label="Notiz">
            <input value={form.note} onChange={set('note')} placeholder="optional, z. B. Treffpunkt 7:00 am Hof" />
          </Field>

          {conflicts.length > 0 && (
            <div className="alert alert-error" role="alert">
              <strong>Zeitüberschneidung:</strong>{' '}
              {conflicts.length === 1
                ? `${conflicts[0].user_name} ist an diesem Tag bereits von ${conflicts[0].start_time} bis ${conflicts[0].end_time} Uhr für „${conflicts[0].project_name}“ eingeplant. Bitte die Zeiten oder die Auswahl anpassen.`
                : `${conflicts.map((c) => `${c.user_name} („${c.project_name}“)`).join(', ')} sind an diesem Tag bereits überschneidend eingeplant. Bitte die Zeiten oder die Auswahl anpassen.`}
            </div>
          )}
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            {isEdit && (
              <button
                type="button"
                className="btn btn-ghost btn-danger-text push-left"
                onClick={() => onDeleteRequest(crewPlan)}
                disabled={busy}
              >
                <Trash2 size={16} /> Kolonne entfernen
              </button>
            )}
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || conflicts.length > 0}>
              {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Kolonne planen'}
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
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [modal, setModal] = useState(null);
  const [crewModal, setCrewModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deletingCrew, setDeletingCrew] = useState(null);
  const [crewDeleteBusy, setCrewDeleteBusy] = useState(false);
  const [crewDeleteError, setCrewDeleteError] = useState('');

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
      api('/devices')
        .then((d) => setDevices(d.devices))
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

  // Mehrere Einsätze pro Mitarbeiter und Tag möglich → pro Zelle eine Liste von Einsätzen
  const planMap = useMemo(() => {
    const m = new Map();
    for (const p of planning) {
      const key = `${p.user_id}|${p.date}`;
      const list = m.get(key);
      if (list) list.push(p);
      else m.set(key, [p]);
    }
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

  const crewCount = useMemo(() => new Set(planning.map((p) => p.crew_id).filter(Boolean)).size, [planning]);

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

  async function confirmDeleteCrew() {
    if (!deletingCrew) return;
    setCrewDeleteBusy(true);
    setCrewDeleteError('');
    try {
      await api(`/planning/crews/${deletingCrew.id}`, { method: 'DELETE' });
      toast('Kolonne wurde entfernt.');
      setDeletingCrew(null);
      reload();
    } catch (err) {
      setCrewDeleteError(err.message);
    } finally {
      setCrewDeleteBusy(false);
    }
  }

  function openCreate() {
    const userId = rows[0]?.id;
    const date = days.find((d) => d.isToday)?.iso || from;
    const hasExisting = (planMap.get(`${userId}|${date}`) || []).length > 0;
    setModal({ plan: null, preselected: { user_id: userId, date, hasExisting } });
  }

  function openCrewCreate() {
    const date = days.find((d) => d.isToday)?.iso || from;
    setCrewModal({ crewPlan: null, preselected: { date } });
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
        {crewCount > 0 && (
          <span className="pill pill-gray">
            <UsersRound size={14} /> {crewCount} {crewCount === 1 ? 'Kolonne' : 'Kolonnen'}
          </span>
        )}
        {plannedHours > 0 && <span className="pill pill-gray">{plannedHours.toLocaleString('de-DE', { maximumFractionDigits: 2 })} Std. geplant</span>}
        <div className="spacer" />
        {canPlan && (
          <>
            <button type="button" className="btn btn-ghost" onClick={openCrewCreate}>
              <UsersRound size={17} /> Kolonne planen
            </button>
            <button type="button" className="btn btn-primary" onClick={openCreate}>
              <Plus size={17} /> Einsatz planen
            </button>
          </>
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
                    const items = planMap.get(`${u.id}|${d.iso}`) || [];
                    return (
                      <div
                        key={d.iso}
                        className={`plan-cell ${d.isToday ? 'is-today' : ''} ${d.isWeekend ? 'is-weekend' : ''} ${items.length > 1 ? 'has-multi' : ''}`}
                      >
                        {items.map((item) => {
                          const content = (
                            <>
                              {item.crew_id && (
                                <span className="plan-item-crew">
                                  <UsersRound size={11} /> {item.crew_name}
                                </span>
                              )}
                              <span className="plan-item-title">{item.project_name}</span>
                              {item.start_time && (
                                <span className="plan-item-time">
                                  {item.start_time}–{item.end_time}
                                </span>
                              )}
                              {item.devices?.length > 0 && (
                                <span
                                  className="plan-item-devices"
                                  title={item.devices.map((dev) => dev.name).join(', ')}
                                >
                                  <Wrench size={11} /> {item.devices.map((dev) => dev.name).join(', ')}
                                </span>
                              )}
                              {item.note && <span className="plan-item-note">{item.note}</span>}
                            </>
                          );
                          if (!canPlan) {
                            return (
                              <div key={item.id} className="plan-item is-static" style={{ '--c': item.project_color }}>
                                {content}
                              </div>
                            );
                          }
                          if (item.crew_id) {
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className="plan-item plan-item-crewplan"
                                style={{ '--c': item.project_color }}
                                onClick={() => setCrewModal({ crewPlan: item, preselected: null })}
                                title="Kolonne bearbeiten"
                              >
                                {content}
                              </button>
                            );
                          }
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className="plan-item"
                              style={{ '--c': item.project_color }}
                              onClick={() => setModal({ plan: item, preselected: null })}
                              title="Einsatz bearbeiten"
                            >
                              {content}
                            </button>
                          );
                        })}
                        {canPlan &&
                          (items.length > 0 ? (
                            <button
                              type="button"
                              className="plan-add plan-add-more"
                              aria-label={`Weiteren Einsatz für ${u.name} am ${d.iso} planen`}
                              title="Weiteren Einsatz planen"
                              onClick={() =>
                                setModal({
                                  plan: null,
                                  preselected: { user_id: u.id, date: d.iso, hasExisting: true },
                                })
                              }
                            >
                              <Plus size={14} /> Weiterer Einsatz
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="plan-add"
                              aria-label={`${u.name} am ${d.iso} einplanen`}
                              title="Einsatz planen"
                              onClick={() => setModal({ plan: null, preselected: { user_id: u.id, date: d.iso } })}
                            >
                              <Plus size={17} />
                            </button>
                          ))}
                        {!canPlan && items.length === 0 && <span className="plan-dash">–</span>}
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
              ? 'Klicke auf einen freien Tag, um einen Einsatz zu planen, auf einen bestehenden Einsatz, um ihn zu ändern, auf „Weiterer Einsatz“, um weitere Projekte am selben Tag einzuplanen, oder auf „Kolonne planen“, um mehrere Mitarbeiter und Geräte gemeinsam einzuplanen.'
              : 'Deine Einsätze werden von der Bauleitung geplant. Bei Fragen wende dich an deinen Bauleiter.'}
          </div>
        </div>
      )}

      {modal && (
        <PlanFormModal
          plan={modal.plan}
          preselected={modal.preselected}
          planning={planning}
          users={rows}
          projects={projects}
          devices={devices}
          onClose={() => setModal(null)}
          onSaved={reload}
          onDeleteRequest={(p) => {
            setDeleteError('');
            setDeleting(p);
            setModal(null);
          }}
        />
      )}

      {crewModal && (
        <CrewFormModal
          crewPlan={crewModal.crewPlan}
          preselected={crewModal.preselected}
          planning={planning}
          users={rows}
          projects={projects}
          devices={devices}
          onClose={() => setCrewModal(null)}
          onSaved={reload}
          onDeleteRequest={(p) => {
            setCrewDeleteError('');
            setDeletingCrew({
              id: p.crew_id,
              name: p.crew_name,
              date: p.date,
              project_name: p.project_name,
              memberCount: planning.filter((x) => x.crew_id === p.crew_id).length,
            });
            setCrewModal(null);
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

      {deletingCrew && (
        <ConfirmDialog
          title="Kolonne entfernen?"
          confirmLabel="Kolonne entfernen"
          busy={crewDeleteBusy}
          error={crewDeleteError}
          onCancel={() => setDeletingCrew(null)}
          onConfirm={confirmDeleteCrew}
        >
          <p>
            Soll die Kolonne <strong>„{deletingCrew.name}“</strong> mit {deletingCrew.memberCount}{' '}
            {deletingCrew.memberCount === 1 ? 'Mitarbeiter' : 'Mitarbeitern'} am {fmtDateShort(deletingCrew.date)} im Projekt{' '}
            <strong>„{deletingCrew.project_name}“</strong> wirklich entfernt werden?
          </p>
          <p className="muted">
            Die zugehörigen Einsätze aller Mitglieder werden aus der Planung entfernt; die Geräte bleiben in der Geräteliste des
            Projekts.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
