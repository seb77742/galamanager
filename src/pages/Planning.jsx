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
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api, qs } from '../lib/api.js';
import {
  addDays,
  fmtDateShort,
  fmtNum,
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

// ---------- Konfliktprüfung der Einsatzplanung ----------

// Zeitliche Überschneidung zweier Einsätze desselben Mitarbeiters: nur wenn beide mit Von/Bis geplant sind
// (wie in der Planung selbst: mehrere Projekte pro Tag ohne Zeiten sind erlaubt).
function windowsOverlap(a, b) {
  if (!a.start_time || !a.end_time || !b.start_time || !b.end_time) return false;
  return toMinutes(a.start_time) < toMinutes(b.end_time) && toMinutes(a.end_time) > toMinutes(b.start_time);
}

// Gerätebelegung: fehlende Zeiten gelten als ganztägig und überlappen jeden anderen Einsatz am Tag.
function deviceWindowsOverlap(a, b) {
  if (!a.start_time || !a.end_time || !b.start_time || !b.end_time) return true;
  return toMinutes(a.start_time) < toMinutes(b.end_time) && toMinutes(a.end_time) > toMinutes(b.start_time);
}

// Genehmigte Abwesenheit (Urlaub/Krankheit) eines Mitarbeiters an einem Tag
function absenceForDay(absences, userId, iso) {
  return (absences || []).find((a) => a.user_id === userId && a.date_from <= iso && a.date_to >= iso) || null;
}

function absenceLabel(a) {
  return a.type === 'urlaub' ? 'Urlaub' : 'Krank';
}

const CONFLICT_LABELS = {
  absence: 'abwesend',
  overlap: 'Überschneidung',
  device: 'Gerät doppelt',
  weekly: 'über Wochenstunden',
};

function conflictTitle(types) {
  return `Konflikt: ${types.map((t) => CONFLICT_LABELS[t] || t).join(' · ')}`;
}

// Inhalt eines Einsatzes – gemeinsam für die Wochenraster-Ansicht (Desktop) und die Tagesliste (Smartphone)
function PlanItemBody({ item, conflicts = [] }) {
  return (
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
        <span className="plan-item-devices" title={item.devices.map((dev) => dev.name).join(', ')}>
          <Wrench size={11} /> {item.devices.map((dev) => dev.name).join(', ')}
        </span>
      )}
      {item.note && <span className="plan-item-note">{item.note}</span>}
      {conflicts.length > 0 && (
        <span className="plan-item-conflict" title={conflictTitle(conflicts)}>
          <AlertTriangle size={11} /> {conflicts.map((t) => CONFLICT_LABELS[t] || t).join(' · ')}
        </span>
      )}
    </>
  );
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
  // Smartphone-Ansicht: ausgewählter Tag innerhalb der angezeigten Woche
  const [mobileDay, setMobileDay] = useState(() => {
    const initialDays = weekDays(startOfWeek());
    return initialDays.find((d) => d.isToday)?.iso || initialDays[0]?.iso || '';
  });
  const [planning, setPlanning] = useState([]);
  const [absences, setAbsences] = useState([]);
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
  const selectedDay = days.find((d) => d.iso === mobileDay) || days.find((d) => d.isToday) || days[0];

  useEffect(() => {
    let alive = true;
    api(`/planning${qs({ from, to })}`)
      .then((d) => {
        if (!alive) return;
        setPlanning(d.planning);
        setAbsences(d.absences || []);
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

  // Konfliktprüfung: abwesend eingeplant, zeitliche Überschneidung, Gerät doppelt belegt, Wochenstunden überschritten
  const { conflictItems, conflictByPlanId, weeklyByUser } = useMemo(() => {
    const items = [];
    const flags = new Map();
    const flag = (planId, type) => {
      if (!planId) return;
      if (!flags.has(planId)) flags.set(planId, []);
      const list = flags.get(planId);
      if (!list.includes(type)) list.push(type);
    };

    // 1) Abwesend eingeplant (genehmigter Urlaub/Krankheit)
    for (const p of planning) {
      const a = absenceForDay(absences, p.user_id, p.date);
      if (!a) continue;
      flag(p.id, 'absence');
      items.push({
        key: `absence-${p.id}`,
        date: p.date,
        text: `${p.user_name} ist am ${fmtDateShort(p.date)} als ${a.type === 'urlaub' ? 'Urlaub' : 'Krankheit'} eingetragen, aber im Projekt „${p.project_name}“ eingeplant.`,
      });
    }

    // 2) Zeitliche Überschneidung zweier Einsätze desselben Mitarbeiters am Tag
    for (let i = 0; i < planning.length; i++) {
      for (let j = i + 1; j < planning.length; j++) {
        const a = planning[i];
        const b = planning[j];
        if (a.user_id !== b.user_id || a.date !== b.date) continue;
        if (a.crew_id && a.crew_id === b.crew_id) continue;
        if (!windowsOverlap(a, b)) continue;
        flag(a.id, 'overlap');
        flag(b.id, 'overlap');
        items.push({
          key: `overlap-${a.id}-${b.id}`,
          date: a.date,
          text: `${a.user_name} ist am ${fmtDateShort(a.date)} überschneidend eingeplant: „${a.project_name}“${a.start_time ? ` (${a.start_time}–${a.end_time})` : ' (ganztägig)'} und „${b.project_name}“${b.start_time ? ` (${b.start_time}–${b.end_time})` : ' (ganztägig)'}.`,
        });
      }
    }

    // 3) Gerät doppelt belegt (gleiches Gerät, gleicher Tag, überschneidende Zeit; Kolonnen zählen als ein Einsatz)
    const usages = new Map();
    for (const p of planning) {
      const groupKey = p.crew_id ? `crew-${p.crew_id}` : `plan-${p.id}`;
      for (const d of p.devices || []) {
        const mapKey = `${d.id}|${p.date}`;
        const list = usages.get(mapKey) || [];
        if (list.some((u) => u.key === groupKey)) continue;
        list.push({
          key: groupKey,
          planIds: planning
            .filter((x) => (x.crew_id ? `crew-${x.crew_id}` : `plan-${x.id}`) === groupKey)
            .map((x) => x.id),
          start_time: p.start_time,
          end_time: p.end_time,
          deviceName: d.name,
          date: p.date,
        });
        usages.set(mapKey, list);
      }
    }
    for (const list of usages.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          if (!deviceWindowsOverlap(a, b)) continue;
          for (const pid of a.planIds) flag(pid, 'device');
          for (const pid of b.planIds) flag(pid, 'device');
          items.push({
            key: `device-${a.key}-${b.key}-${a.date}`,
            date: a.date,
            text: `Gerät „${a.deviceName}“ ist am ${fmtDateShort(a.date)} doppelt belegt (${a.start_time ? `${a.start_time}–${a.end_time}` : 'ganztägig'} und ${b.start_time ? `${b.start_time}–${b.end_time}` : 'ganztägig'}).`,
          });
        }
      }
    }

    // 4) Wochenstunden überschritten (Summe der geplanten Zeiten je Mitarbeiter in der Woche)
    const weekly = new Map();
    for (const u of rows) {
      let minutes = 0;
      for (const p of planning) {
        if (p.user_id !== u.id || p.date < from || p.date > to) continue;
        if (p.start_time && p.end_time) {
          const diff = toMinutes(p.end_time) - toMinutes(p.start_time);
          if (diff > 0) minutes += diff;
        }
      }
      const limit = Number(u.weekly_hours) || 0;
      const hours = Math.round((minutes / 60) * 100) / 100;
      const entry = { hours, minutes, limit, over: limit > 0 && hours > limit + 0.004 };
      weekly.set(u.id, entry);
      if (entry.over) {
        // Wochenstunden-Überschreitung wird in der Mitarbeiterzeile und der Konfliktliste angezeigt,
        // nicht aber an jedem einzelnen Einsatz als Konflikt markiert.
        items.push({
          key: `weekly-${u.id}-${from}`,
          date: from,
          text: `${u.name}: ${fmtNum(hours, 2)} h geplant, aber nur ${fmtNum(limit, 2)} h Wochenstunden (${fmtNum(Math.round((hours - limit) * 100) / 100, 2)} h zu viel).`,
        });
      }
    }

    return { conflictItems: items, conflictByPlanId: flags, weeklyByUser: weekly };
  }, [planning, absences, rows, from, to]);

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

  function openPlanFor(userId, dateIso) {
    const hasExisting = (planMap.get(`${userId}|${dateIso}`) || []).length > 0;
    setModal({ plan: null, preselected: { user_id: userId, date: dateIso, hasExisting } });
  }

  function openSlotEdit(item) {
    if (item.crew_id) setCrewModal({ crewPlan: item, preselected: null });
    else setModal({ plan: item, preselected: null });
  }

  function openCrewCreate() {
    const date = days.find((d) => d.isToday)?.iso || from;
    setCrewModal({ crewPlan: null, preselected: { date } });
  }

  return (
    <div className="page planning-page">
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

      {!loading && conflictItems.length > 0 && (
        <div className="alert alert-warn plan-conflicts">
          <AlertTriangle size={17} />
          <div>
            <strong>
              {conflictItems.length} {conflictItems.length === 1 ? 'Konflikt' : 'Konflikte'} in dieser Woche:
            </strong>
            <ul className="plan-conflict-list">
              {conflictItems.map((c) => (
                <li key={c.key}>{c.text}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {loading ? (
        <Loading label="Einsatzplanung wird geladen …" />
      ) : (
        <>
        <div className="card plan-card-wrap plan-desktop-view">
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
              {rows.map((u) => {
                const wk = weeklyByUser.get(u.id);
                return (
                <Fragment key={u.id}>
                  <div className="plan-employee">
                    <Avatar name={u.name} color={u.color} size={34} />
                    <div>
                      <strong>{u.name}</strong>
                      <span>{u.role === 'admin' ? 'Admin' : u.role === 'bauleiter' ? 'Bauleitung' : 'Mitarbeiter'}</span>
                      {wk && (wk.minutes > 0 || wk.over) && (
                        <span
                          className={`plan-emp-hours ${wk.over ? 'is-over' : ''}`}
                          title={
                            wk.limit > 0
                              ? 'Geplante Stunden diese Woche / Wochenstunden'
                              : 'Geplante Stunden diese Woche'
                          }
                        >
                          {wk.limit > 0 ? `${fmtNum(wk.hours, 1)} / ${fmtNum(wk.limit, 0)} h` : `${fmtNum(wk.hours, 1)} h`}
                        </span>
                      )}
                    </div>
                  </div>
                  {days.map((d) => {
                    const items = planMap.get(`${u.id}|${d.iso}`) || [];
                    const dayAbsence = absenceForDay(absences, u.id, d.iso);
                    const cellHasConflict = items.some((it) => conflictByPlanId.has(it.id));
                    return (
                      <div
                        key={d.iso}
                        className={`plan-cell ${d.isToday ? 'is-today' : ''} ${d.isWeekend ? 'is-weekend' : ''} ${items.length > 1 ? 'has-multi' : ''} ${dayAbsence ? 'has-absence' : ''} ${cellHasConflict ? 'has-conflict' : ''}`}
                      >
                        {dayAbsence && (
                          <span
                            className={`plan-absence ${dayAbsence.type === 'urlaub' ? 'is-urlaub' : 'is-krank'}`}
                            title={`${dayAbsence.type === 'urlaub' ? 'Urlaub' : 'Krankheit'} (${fmtDateShort(dayAbsence.date_from)}${
                              dayAbsence.date_to !== dayAbsence.date_from
                                ? ` – ${fmtDateShort(dayAbsence.date_to)}`
                                : ''
                            })`}
                          >
                            <CalendarDays size={11} /> {absenceLabel(dayAbsence)}
                          </span>
                        )}
                        {items.map((item) => {
                          const itemConflicts = conflictByPlanId.get(item.id) || [];
                          const content = <PlanItemBody item={item} conflicts={itemConflicts} />;
                          const conflictClass = itemConflicts.length > 0 ? 'has-conflict' : '';
                          if (!canPlan) {
                            return (
                              <div
                                key={item.id}
                                className={`plan-item is-static ${conflictClass}`}
                                style={{ '--c': item.project_color }}
                              >
                                {content}
                              </div>
                            );
                          }
                          if (item.crew_id) {
                            return (
                              <button
                                key={item.id}
                                type="button"
                                className={`plan-item plan-item-crewplan ${conflictClass}`}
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
                              className={`plan-item ${conflictClass}`}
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
                );
              })}
            </div>
          </div>
          <div className="plan-footnote">
            <Info size={15} />
            {canPlan
              ? 'Klicke auf einen freien Tag, um einen Einsatz zu planen, auf einen bestehenden Einsatz, um ihn zu ändern, auf „Weiterer Einsatz“, um weitere Projekte am selben Tag einzuplanen, oder auf „Kolonne planen“, um mehrere Mitarbeiter und Geräte gemeinsam einzuplanen. Urlaub/Krankheit werden angezeigt; Konflikte (abwesend eingeplant, Überschneidung, Gerät doppelt belegt, Wochenstunden überschritten) markiert die Planung automatisch.'
              : 'Deine Einsätze werden von der Bauleitung geplant. Urlaub und Krankheit werden angezeigt; bei Fragen wende dich an deinen Bauleiter.'}
          </div>
        </div>

        {/* Smartphone-Ansicht: Tagesauswahl + Mitarbeiterkarten statt breitem Wochenraster */}
        <div className="card plan-card-wrap plan-mobile-view">
          <div className="plan-mobile-card">
            <div className="plan-mobile-daybar" role="tablist" aria-label="Tag auswählen">
              {days.map((d) => {
                const count = planning.filter((p) => p.date === d.iso).length;
                const isActive = selectedDay?.iso === d.iso;
                return (
                  <button
                    key={d.iso}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`plan-mobile-day ${isActive ? 'is-active' : ''} ${d.isToday ? 'is-today' : ''} ${d.isWeekend ? 'is-weekend' : ''}`}
                    onClick={() => setMobileDay(d.iso)}
                  >
                    <span className="plan-mobile-day-name">{d.label}</span>
                    <strong>{d.day}</strong>
                    <span className="plan-mobile-day-month">{d.month}</span>
                    {count > 0 && <span className="plan-mobile-day-count">{count}</span>}
                  </button>
                );
              })}
            </div>

            {selectedDay && (
              <>
                <div className="plan-mobile-dayhead">
                  <div>
                    <strong>{fmtDateShort(selectedDay.iso)}</strong>
                    <span>
                      {planning.filter((p) => p.date === selectedDay.iso).length}{' '}
                      {planning.filter((p) => p.date === selectedDay.iso).length === 1 ? 'Einsatz' : 'Einsätze'}
                      {selectedDay.isWeekend ? ' · Wochenende' : ''}
                    </span>
                  </div>
                  {selectedDay.isToday && <span className="pill pill-green">Heute</span>}
                </div>

                <div className="plan-mobile-list">
                  {rows.map((u) => {
                    const dayItems = planMap.get(`${u.id}|${selectedDay.iso}`) || [];
                    const dayAbsence = absenceForDay(absences, u.id, selectedDay.iso);
                    const wk = weeklyByUser.get(u.id);
                    const roleLabel = u.role === 'admin' ? 'Admin' : u.role === 'bauleiter' ? 'Bauleitung' : 'Mitarbeiter';
                    return (
                      <section key={u.id} className={`plan-mobile-emp ${dayItems.length === 0 ? 'is-empty' : ''}`}>
                        <div className="plan-mobile-emp-head">
                          <Avatar name={u.name} color={u.color} size={32} />
                          <div className="plan-mobile-emp-info">
                            <strong>{u.name}</strong>
                            <span>
                              {roleLabel}
                              {wk && (wk.minutes > 0 || wk.over)
                                ? ` · ${wk.limit > 0 ? `${fmtNum(wk.hours, 1)} / ${fmtNum(wk.limit, 0)} h` : `${fmtNum(wk.hours, 1)} h`} diese Woche`
                                : ''}
                            </span>
                          </div>
                          {dayAbsence && (
                            <span className={`plan-absence ${dayAbsence.type === 'urlaub' ? 'is-urlaub' : 'is-krank'}`}>
                              <CalendarDays size={11} /> {absenceLabel(dayAbsence)}
                            </span>
                          )}
                        </div>

                        {dayItems.length === 0 ? (
                          <div className="plan-mobile-empty-row">
                            <span>{dayAbsence ? 'Abwesend – kein Einsatz' : 'Kein Einsatz geplant'}</span>
                            {canPlan && (
                              <button
                                type="button"
                                className="btn btn-sm btn-ghost"
                                onClick={() => openPlanFor(u.id, selectedDay.iso)}
                              >
                                <Plus size={14} /> Einsatz
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="plan-mobile-items">
                            {dayItems.map((item) => {
                              const conflicts = conflictByPlanId.get(item.id) || [];
                              const cls = `plan-mobile-item ${conflicts.length ? 'has-conflict' : ''}`;
                              const body = <PlanItemBody item={item} conflicts={conflicts} />;
                              if (!canPlan) {
                                return (
                                  <div key={item.id} className={`${cls} is-static`} style={{ '--c': item.project_color }}>
                                    {body}
                                  </div>
                                );
                              }
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  className={cls}
                                  style={{ '--c': item.project_color }}
                                  onClick={() => openSlotEdit(item)}
                                  title={item.crew_id ? 'Kolonne bearbeiten' : 'Einsatz bearbeiten'}
                                >
                                  {body}
                                </button>
                              );
                            })}
                            {canPlan && (
                              <button
                                type="button"
                                className="plan-mobile-add-more"
                                onClick={() => openPlanFor(u.id, selectedDay.iso)}
                              >
                                <Plus size={14} /> Weiterer Einsatz
                              </button>
                            )}
                          </div>
                        )}
                        {wk?.over && (
                          <span className="plan-mobile-over">
                            Wochenstunden überschritten: {fmtNum(wk.hours, 2)} h geplant, {fmtNum(wk.limit, 2)} h erlaubt
                          </span>
                        )}
                      </section>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          <div className="plan-footnote">
            <Info size={15} />
            {canPlan
              ? 'Tippe auf einen Einsatz, um ihn zu bearbeiten, oder auf „Einsatz“ / „Weiterer Einsatz“, um eine Person für den ausgewählten Tag einzuplanen. „Kolonne planen“ oben plant mehrere Mitarbeiter und Geräte gemeinsam.'
              : 'Deine Einsätze werden von der Bauleitung geplant. Urlaub und Krankheit werden angezeigt.'}
          </div>
        </div>
        </>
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
