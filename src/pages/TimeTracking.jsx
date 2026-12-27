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
  Settings2,
  CalendarDays,
  CalendarPlus,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api, qs } from '../lib/api.js';
import { isApprovedAbsence, urlaubDayWeight, vacationBalance } from '../lib/vacation.js';
import {
  ACTIVITY_SUGGESTIONS,
  ROLE_LABELS,
  addDays,
  fmtDate,
  fmtDateShort,
  fmtHours,
  fmtNum,
  fmtRange,
  isoDate,
  parseISO,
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

const VIEWS = [
  ['week', 'Woche'],
  ['month', 'Monat'],
  ['year', 'Jahr'],
];

const VIEW_UNITS = {
  week: { prev: 'Vorherige Woche', next: 'Nächste Woche' },
  month: { prev: 'Vorheriger Monat', next: 'Nächster Monat' },
  year: { prev: 'Vorheriges Jahr', next: 'Nächstes Jahr' },
};

function periodRange(view, anchor) {
  if (view === 'month') {
    const y = anchor.getFullYear();
    const m = anchor.getMonth();
    return { from: isoDate(new Date(y, m, 1)), to: isoDate(new Date(y, m + 1, 0)) };
  }
  if (view === 'year') {
    const y = anchor.getFullYear();
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  const start = startOfWeek(anchor);
  return { from: isoDate(start), to: isoDate(addDays(start, 6)) };
}

function shiftAnchor(view, anchor, dir) {
  if (view === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + dir, 1);
  if (view === 'year') return new Date(anchor.getFullYear() + dir, 0, 1);
  return addDays(anchor, 7 * dir);
}

function periodTitle(view, anchor, from, to) {
  if (view === 'month') {
    return new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(anchor);
  }
  if (view === 'year') return String(anchor.getFullYear());
  return fmtRange(from, to);
}

function periodSubtitle(view, anchor) {
  if (view === 'month') return 'Monatsansicht';
  if (view === 'year') return 'Jahresansicht';
  return `KW ${isoWeekNumber(anchor)}`;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

// Werktage (Mo–Fr) im Zeitraum bis heute:
// - days: Arbeitstage ohne Feiertage (Urlaub/Krankheit zählen mit, weil sie als Stunden gutgeschrieben werden)
// - urlaubDays/krankDays: Werktage mit Urlaub/Krankheit, Feiertag hat Vorrang
// - holidayDays: Feiertage an Werktagen
function dayStats(from, to, holidays = [], absences = [], today = todayISO()) {
  const end = to < today ? to : today;
  const stats = { days: 0, holidayDays: 0, urlaubDays: 0, krankDays: 0 };
  if (from > end) return stats;

  const holidaySet = new Set(holidays.filter((h) => h.date >= from && h.date <= end).map((h) => h.date));
  const absenceByDay = new Map();
  for (const a of absences) {
    // Nur genehmigte Abwesenheiten zählen (offene/abgelehnte Urlaubsanträge nicht)
    if (!isApprovedAbsence(a)) continue;
    const first = a.date_from > from ? a.date_from : from;
    const last = a.date_to < end ? a.date_to : end;
    if (first > last) continue;
    for (let d = parseISO(first), stop = parseISO(last); d <= stop; d = addDays(d, 1)) {
      const wd = d.getDay();
      if (wd === 0 || wd === 6) continue;
      const iso = isoDate(d);
      if (holidaySet.has(iso) || absenceByDay.has(iso)) continue;
      // Halbe Urlaubstage zählen 0,5 (Gutschrift entsprechend anteilig)
      const weight = a.type === 'urlaub' ? urlaubDayWeight(a, iso) : 1;
      absenceByDay.set(iso, { type: a.type, weight });
    }
  }

  const last = parseISO(end);
  for (let d = parseISO(from); d <= last; d = addDays(d, 1)) {
    const wd = d.getDay();
    if (wd === 0 || wd === 6) continue;
    const iso = isoDate(d);
    if (holidaySet.has(iso)) {
      stats.holidayDays += 1;
    } else {
      stats.days += 1;
      const absence = absenceByDay.get(iso);
      if (absence?.type === 'urlaub') stats.urlaubDays = round2(stats.urlaubDays + absence.weight);
      else if (absence?.type === 'krank') stats.krankDays = round2(stats.krankDays + absence.weight);
    }
  }
  return stats;
}

// Soll = Arbeitstage (ohne Feiertage) × (Wochenstunden ÷ 5), nur innerhalb der Beschäftigung laut Eintritt/Austritt.
// Urlaub und Krankheit werden mit den Soll-Stunden pro Tag auf die erfassten Stunden gutgeschrieben.
function calcSoll(user, from, to, holidays = [], absences = [], today = todayISO()) {
  let start = from;
  let end = to < today ? to : today;
  if (user.entry_date && user.entry_date > start) start = user.entry_date;
  if (user.exit_date && user.exit_date < end) end = user.exit_date;
  const stats =
    start > end
      ? { days: 0, holidayDays: 0, urlaubDays: 0, krankDays: 0 }
      : dayStats(start, end, holidays, absences, today);
  const perDay = (Number(user.weekly_hours) || 0) / 5;
  return {
    ...stats,
    hours: round2(stats.days * perDay),
    credit: round2((stats.urlaubDays + stats.krankDays) * perDay),
  };
}

function holidayLabel(holidayDays) {
  if (!holidayDays) return '';
  return `${holidayDays} ${holidayDays === 1 ? 'Feiertag' : 'Feiertage'}`;
}

function EmploymentNote({ user }) {
  if (!user.entry_date && !user.exit_date) return null;
  const text = [
    user.entry_date ? `Eintritt ${fmtDate(user.entry_date)}` : null,
    user.exit_date ? `Austritt ${fmtDate(user.exit_date)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <span className="cell-sub cell-block" title={text}>
      {text}
    </span>
  );
}

function sumEntries(list) {
  const s = { total: 0, approved: 0, open: 0, rejected: 0 };
  for (const e of list) {
    if (e.status === 'abgelehnt') s.rejected += e.hours;
    else {
      s.total += e.hours;
      if (e.status === 'genehmigt') s.approved += e.hours;
      else s.open += e.hours;
    }
  }
  return s;
}

function saldoClass(saldo) {
  if (saldo > 0) return 'saldo saldo-plus';
  if (saldo < 0) return 'saldo saldo-minus';
  return 'saldo';
}

function fmtSaldo(saldo) {
  return `${saldo > 0 ? '+' : ''}${fmtNum(saldo, 2)} h`;
}

function saldoHint(saldo) {
  if (saldo > 0) return 'Überstunden';
  if (saldo < 0) return 'Minusstunden';
  return 'ausgeglichen';
}

function monthLabel(year, monthIndex) {
  return new Intl.DateTimeFormat('de-DE', { month: 'long' }).format(new Date(year, monthIndex, 1));
}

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

function SollHoursModal({ users, onClose, onSaved }) {
  const toast = useToast();
  const editable = users.filter((u) => u.active);
  const [values, setValues] = useState(() =>
    Object.fromEntries(editable.map((u) => [u.id, String(u.weekly_hours ?? 40)]))
  );
  const [vacationValues, setVacationValues] = useState(() =>
    Object.fromEntries(editable.map((u) => [u.id, String(u.vacation_days ?? 30)]))
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    const weeklyChanged = [];
    const vacationChanged = [];
    for (const u of editable) {
      const weekly = Number(values[u.id]);
      if (!Number.isFinite(weekly) || weekly < 0 || weekly > 80) {
        setError(`Bitte für ${u.name} Wochenstunden zwischen 0 und 80 angeben.`);
        return;
      }
      const vacation = Number(vacationValues[u.id]);
      if (!Number.isFinite(vacation) || vacation < 0 || vacation > 100) {
        setError(`Bitte für ${u.name} Urlaubstage zwischen 0 und 100 angeben.`);
        return;
      }
      if (round2(weekly) !== Number(u.weekly_hours)) weeklyChanged.push({ id: u.id, weekly_hours: round2(weekly) });
      if (round2(vacation) !== Number(u.vacation_days)) vacationChanged.push({ id: u.id, vacation_days: round2(vacation) });
    }
    if (weeklyChanged.length === 0 && vacationChanged.length === 0) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      for (const c of weeklyChanged) {
        await api(`/users/${c.id}/weekly-hours`, { method: 'PUT', body: { weekly_hours: c.weekly_hours } });
      }
      for (const c of vacationChanged) {
        await api(`/users/${c.id}/vacation-days`, { method: 'PUT', body: { vacation_days: c.vacation_days } });
      }
      toast('Sollarbeitszeit und Urlaubstage wurden gespeichert.');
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
      title="Sollarbeitszeit & Urlaubstage"
      subtitle="Soll-Wochenstunden und vertraglich vereinbarte Urlaubstage pro Jahr – z. B. 40 Std. / 30 Tage"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="alert alert-info">
          Soll = Arbeitstage (Mo–Fr) bis heute ohne Feiertage × Wochenstunden ÷ 5. Urlaub und Krankheit werden mit den
          Soll-Stunden pro Tag auf die erfassten Stunden angerechnet. Aus den Urlaubstagen pro Jahr ergeben sich die
          genommenen und verbliebenen Urlaubstage.
        </div>
        <div className="soll-list">
          {editable.map((u) => {
            const v = Number(values[u.id]);
            const perDay = Number.isFinite(v) ? round2(v / 5) : 0;
            return (
              <div className="soll-row" key={u.id}>
                <span className="soll-row-user">
                  <Avatar name={u.name} color={u.color} size={28} />
                  <span>
                    {u.name}
                    <span className="cell-sub cell-block">
                      {ROLE_LABELS[u.role] || u.role} · {fmtNum(perDay, 1)} Std./Tag
                    </span>
                  </span>
                </span>
                <span className="soll-inputs">
                  <span className="soll-input">
                    <input
                      type="number"
                      min="0"
                      max="80"
                      step="0.5"
                      value={values[u.id] ?? ''}
                      onChange={(e) => setValues((vals) => ({ ...vals, [u.id]: e.target.value }))}
                      aria-label={`Wochenstunden ${u.name}`}
                      required
                    />
                    <span className="cell-sub">Std./Woche</span>
                  </span>
                  <span className="soll-input">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={vacationValues[u.id] ?? ''}
                      onChange={(e) => setVacationValues((vals) => ({ ...vals, [u.id]: e.target.value }))}
                      aria-label={`Urlaubstage ${u.name}`}
                      required
                    />
                    <span className="cell-sub">Urlaubstage/Jahr</span>
                  </span>
                </span>
              </div>
            );
          })}
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : 'Soll & Urlaub speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function AbsenceBadge({ type }) {
  const isUrlaub = type === 'urlaub';
  return (
    <span className={`badge ${isUrlaub ? 'badge-green' : 'badge-amber'}`}>
      <span className="badge-dot" />
      {isUrlaub ? 'Urlaub' : 'Krankheit'}
    </span>
  );
}

const ABSENCE_STATUS_META = {
  beantragt: { label: 'Beantragt', tone: 'amber' },
  genehmigt: { label: 'Genehmigt', tone: 'green' },
  abgelehnt: { label: 'Abgelehnt', tone: 'red' },
};

function AbsenceStatusBadge({ status }) {
  const meta = ABSENCE_STATUS_META[status] || ABSENCE_STATUS_META.genehmigt;
  return (
    <span className={`badge badge-${meta.tone}`}>
      <span className="badge-dot" />
      {meta.label}
    </span>
  );
}

// Hinweis auf halbe Urlaubstage (erster/letzter Tag)
function halfDayLabel(a) {
  if (!a || a.type !== 'urlaub') return '';
  if (a.date_from === a.date_to) return a.half_day_start || a.half_day_end ? ' · halber Tag' : '';
  const parts = [];
  if (a.half_day_start) parts.push('erster Tag halb');
  if (a.half_day_end) parts.push('letzter Tag halb');
  return parts.length ? ` · ${parts.join(', ')}` : '';
}

function AbsencesModal({ users, year, onClose, onChanged }) {
  const toast = useToast();
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const editableUsers = users.filter((u) => u.active);

  const [data, setData] = useState({ absences: [], holidays: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [holidayForm, setHolidayForm] = useState({ date: '', name: '' });
  const [holidayError, setHolidayError] = useState('');
  const [holidayBusy, setHolidayBusy] = useState(false);

  const [absForm, setAbsForm] = useState(() => ({
    user_id: String(editableUsers[0]?.id ?? ''),
    type: 'urlaub',
    date_from: '',
    date_to: '',
    half_day_start: false,
    half_day_end: false,
    note: '',
  }));
  const [absError, setAbsError] = useState('');
  const [absBusy, setAbsBusy] = useState(false);
  const [decisionNotes, setDecisionNotes] = useState({});
  const [decisionBusy, setDecisionBusy] = useState(null);

  useEffect(() => {
    let alive = true;
    api(`/absences${qs({ from, to })}`)
      .then((d) => {
        if (!alive) return;
        setData({ absences: d.absences, holidays: d.holidays });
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

  async function addHoliday(e) {
    e.preventDefault();
    setHolidayError('');
    if (!holidayForm.date) {
      setHolidayError('Bitte ein Datum wählen.');
      return;
    }
    if (!holidayForm.name.trim()) {
      setHolidayError('Bitte eine Bezeichnung angeben.');
      return;
    }
    setHolidayBusy(true);
    try {
      await api('/absences/holidays', {
        method: 'POST',
        body: { date: holidayForm.date, name: holidayForm.name.trim() },
      });
      toast('Feiertag wurde gespeichert.');
      setHolidayForm({ date: '', name: '' });
      reload();
      onChanged();
    } catch (err) {
      setHolidayError(err.message);
    } finally {
      setHolidayBusy(false);
    }
  }

  async function removeHoliday(holiday) {
    setHolidayError('');
    try {
      await api(`/absences/holidays/${holiday.id}`, { method: 'DELETE' });
      toast(`Feiertag „${holiday.name}“ wurde gelöscht.`);
      reload();
      onChanged();
    } catch (err) {
      setHolidayError(err.message);
    }
  }

  async function addAbsence(e) {
    e.preventDefault();
    setAbsError('');
    if (!absForm.user_id) {
      setAbsError('Bitte einen Mitarbeiter wählen.');
      return;
    }
    if (!absForm.date_from) {
      setAbsError('Bitte ein Von-Datum angeben.');
      return;
    }
    const dateTo = absForm.date_to || absForm.date_from;
    if (dateTo < absForm.date_from) {
      setAbsError('Das Bis-Datum darf nicht vor dem Von-Datum liegen.');
      return;
    }
    if (absForm.type === 'urlaub' && dateTo === absForm.date_from && absForm.half_day_start && absForm.half_day_end) {
      setAbsError('Bei einem einzelnen Tag kann nur ein halber Tag gewählt werden.');
      return;
    }
    setAbsBusy(true);
    try {
      await api('/absences', {
        method: 'POST',
        body: {
          user_id: Number(absForm.user_id),
          type: absForm.type,
          date_from: absForm.date_from,
          date_to: dateTo,
          half_day_start: absForm.type === 'urlaub' && absForm.half_day_start,
          half_day_end: absForm.type === 'urlaub' && absForm.half_day_end,
          note: absForm.note,
        },
      });
      toast('Abwesenheit wurde erfasst.');
      setAbsForm((f) => ({
        ...f,
        date_from: '',
        date_to: '',
        half_day_start: false,
        half_day_end: false,
        note: '',
      }));
      reload();
      onChanged();
    } catch (err) {
      setAbsError(err.message);
    } finally {
      setAbsBusy(false);
    }
  }

  async function decideAbsence(absence, decision) {
    setAbsError('');
    const note = String(decisionNotes[absence.id] || '').trim();
    if (decision === 'abgelehnt' && !note) {
      setAbsError('Bitte bei einer Ablehnung eine Begründung angeben.');
      return;
    }
    setDecisionBusy(absence.id);
    try {
      await api(`/absences/${absence.id}/decision`, {
        method: 'POST',
        body: { decision, decision_note: note },
      });
      toast(
        decision === 'genehmigt'
          ? `Urlaubsantrag von ${absence.user_name} wurde genehmigt.`
          : `Urlaubsantrag von ${absence.user_name} wurde abgelehnt.`
      );
      setDecisionNotes((m) => ({ ...m, [absence.id]: '' }));
      reload();
      onChanged();
    } catch (err) {
      setAbsError(err.message);
    } finally {
      setDecisionBusy(null);
    }
  }

  async function removeAbsence(absence) {
    setAbsError('');
    try {
      await api(`/absences/${absence.id}`, { method: 'DELETE' });
      toast('Abwesenheit wurde gelöscht.');
      reload();
      onChanged();
    } catch (err) {
      setAbsError(err.message);
    }
  }

  const pendingAbsences = data.absences.filter((a) => a.status === 'beantragt');

  return (
    <Modal
      title={`Feiertage & Abwesenheiten ${year}`}
      subtitle="Offene Urlaubsanträge prüfen · Feiertage mindern das Soll · Urlaub und Krankheit werden den erfassten Stunden gutgeschrieben"
      onClose={onClose}
      size="lg"
    >
      {loading ? (
        <Loading label="Feiertage und Abwesenheiten werden geladen …" />
      ) : (
        <div className="form">
          {error && <div className="alert alert-error">{error}</div>}

          <section className="absence-section">
            <h4 className="form-section-title">
              Offene Urlaubsanträge{pendingAbsences.length > 0 ? ` (${pendingAbsences.length})` : ''}
            </h4>
            {pendingAbsences.length === 0 ? (
              <p className="muted absence-empty">Keine offenen Urlaubsanträge.</p>
            ) : (
              <ul className="absence-list absence-requests">
                {pendingAbsences.map((a) => (
                  <li key={a.id} className="absence-request-item">
                    <div className="absence-item-main absence-request-main">
                      <Avatar name={a.user_name} color={a.user_color} size={26} />
                      <strong>{a.user_name}</strong>
                      <AbsenceBadge type={a.type} />
                      <span>
                        {fmtDate(a.date_from)}
                        {a.date_to !== a.date_from ? ` – ${fmtDate(a.date_to)}` : ''}
                        {halfDayLabel(a)}
                      </span>
                      {a.note && <span className="cell-sub">· {a.note}</span>}
                    </div>
                    <div className="absence-decision">
                      <input
                        value={decisionNotes[a.id] || ''}
                        onChange={(e) => setDecisionNotes((m) => ({ ...m, [a.id]: e.target.value }))}
                        placeholder="Begründung (bei Ablehnung Pflicht)"
                        aria-label={`Begründung für Urlaubsantrag von ${a.user_name}`}
                      />
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={decisionBusy === a.id}
                        onClick={() => decideAbsence(a, 'genehmigt')}
                      >
                        <Check size={14} /> Genehmigen
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost btn-danger-text"
                        disabled={decisionBusy === a.id}
                        onClick={() => decideAbsence(a, 'abgelehnt')}
                      >
                        <X size={14} /> Ablehnen
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="absence-section">
            <h4 className="form-section-title">Urlaub &amp; Krankheit</h4>
            <form onSubmit={addAbsence} className="absence-add">
              <Field label="Mitarbeiter">
                <select value={absForm.user_id} onChange={(e) => setAbsForm((f) => ({ ...f, user_id: e.target.value }))}>
                  {editableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Art">
                <select value={absForm.type} onChange={(e) => setAbsForm((f) => ({ ...f, type: e.target.value }))}>
                  <option value="urlaub">Urlaub</option>
                  <option value="krank">Krankheit</option>
                </select>
              </Field>
              <Field label="Von">
                <input type="date" value={absForm.date_from} onChange={(e) => setAbsForm((f) => ({ ...f, date_from: e.target.value }))} />
              </Field>
              <Field label="Bis">
                <input
                  type="date"
                  value={absForm.date_to}
                  min={absForm.date_from || undefined}
                  onChange={(e) => setAbsForm((f) => ({ ...f, date_to: e.target.value }))}
                />
              </Field>
              {absForm.type === 'urlaub' && (
                <div className="absence-half">
                  <label className="absence-check">
                    <input
                      type="checkbox"
                      checked={absForm.half_day_start}
                      onChange={(e) => setAbsForm((f) => ({ ...f, half_day_start: e.target.checked }))}
                    />
                    Erster Tag halb
                  </label>
                  <label className="absence-check">
                    <input
                      type="checkbox"
                      checked={absForm.half_day_end}
                      onChange={(e) => setAbsForm((f) => ({ ...f, half_day_end: e.target.checked }))}
                    />
                    Letzter Tag halb
                  </label>
                </div>
              )}
              <Field label="Notiz" className="absence-note">
                <input value={absForm.note} onChange={(e) => setAbsForm((f) => ({ ...f, note: e.target.value }))} placeholder="optional" />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={absBusy}>
                {absBusy ? 'Speichern …' : 'Erfassen'}
              </button>
            </form>
            {absError && <div className="alert alert-error">{absError}</div>}
            {data.absences.length === 0 ? (
              <p className="muted absence-empty">Für {year} sind noch keine Abwesenheiten erfasst.</p>
            ) : (
              <ul className="absence-list">
                {data.absences.map((a) => (
                  <li key={a.id}>
                    <span className="absence-item-main">
                      <Avatar name={a.user_name} color={a.user_color} size={26} />
                      <strong>{a.user_name}</strong>
                      <AbsenceBadge type={a.type} />
                      <AbsenceStatusBadge status={a.status} />
                      <span>
                        {fmtDate(a.date_from)}
                        {a.date_to !== a.date_from ? ` – ${fmtDate(a.date_to)}` : ''}
                        {halfDayLabel(a)}
                      </span>
                      {a.note && <span className="cell-sub">· {a.note}</span>}
                      {a.decision_note && (
                        <span className="cell-sub absence-decision-note">
                          · Begründung: {a.decision_note}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Abwesenheit löschen"
                      aria-label={`Abwesenheit von ${a.user_name} löschen`}
                      onClick={() => removeAbsence(a)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="absence-section">
            <h4 className="form-section-title">Feiertage</h4>
            <form onSubmit={addHoliday} className="absence-add absence-add-holiday">
              <Field label="Datum">
                <input type="date" value={holidayForm.date} onChange={(e) => setHolidayForm((f) => ({ ...f, date: e.target.value }))} />
              </Field>
              <Field label="Bezeichnung">
                <input
                  value={holidayForm.name}
                  onChange={(e) => setHolidayForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="z. B. Reformationstag"
                />
              </Field>
              <button type="submit" className="btn btn-primary" disabled={holidayBusy}>
                {holidayBusy ? 'Speichern …' : 'Feiertag hinzufügen'}
              </button>
            </form>
            {holidayError && <div className="alert alert-error">{holidayError}</div>}
            {data.holidays.length === 0 ? (
              <p className="muted absence-empty">Für {year} sind keine Feiertage hinterlegt.</p>
            ) : (
              <ul className="absence-list">
                {data.holidays.map((h) => (
                  <li key={h.id}>
                    <span className="absence-item-main">
                      <strong>{fmtDate(h.date)}</strong>
                      <span>{h.name}</span>
                    </span>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Feiertag löschen"
                      aria-label={`Feiertag ${h.name} löschen`}
                      onClick={() => removeHoliday(h)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  );
}

// Urlaubsantrag für Mitarbeiter: Antrag stellen, offene Anträge zurückziehen, eigene Anträge/Status sehen.
function VacationRequestModal({ user, absences = [], holidays = [], onClose, onChanged }) {
  const toast = useToast();
  const today = todayISO();
  const year = Number(today.slice(0, 4));
  const entitlement = Number(user.vacation_days) || 30;
  const balance = vacationBalance(holidays, absences, entitlement, year, {
    today,
    entryDate: user.entry_date || null,
    exitDate: user.exit_date || null,
  });
  const [form, setForm] = useState({
    date_from: '',
    date_to: '',
    half_day_start: false,
    half_day_end: false,
    note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [withdrawBusy, setWithdrawBusy] = useState(null);

  const requests = [...(absences || [])]
    .filter(
      (a) =>
        a.status === 'beantragt' ||
        [year, year + 1].includes(Number(String(a.date_from).slice(0, 4))) ||
        [year, year + 1].includes(Number(String(a.date_to).slice(0, 4)))
    )
    .sort((a, b) => {
      const pa = a.status === 'beantragt' ? 0 : 1;
      const pb = b.status === 'beantragt' ? 0 : 1;
      return pa - pb || (a.date_from < b.date_from ? 1 : -1);
    });

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.date_from) return setError('Bitte ein Von-Datum angeben.');
    const dateTo = form.date_to || form.date_from;
    if (dateTo < form.date_from) return setError('Das Bis-Datum darf nicht vor dem Von-Datum liegen.');
    if (dateTo === form.date_from && form.half_day_start && form.half_day_end) {
      setError('Bei einem einzelnen Tag kann nur ein halber Tag gewählt werden.');
      return;
    }
    setBusy(true);
    try {
      await api('/absences', {
        method: 'POST',
        body: {
          type: 'urlaub',
          date_from: form.date_from,
          date_to: dateTo,
          half_day_start: form.half_day_start,
          half_day_end: form.half_day_end,
          note: form.note,
        },
      });
      toast('Urlaubsantrag wurde gestellt.');
      setForm({ date_from: '', date_to: '', half_day_start: false, half_day_end: false, note: '' });
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(a) {
    setError('');
    setWithdrawBusy(a.id);
    try {
      await api(`/absences/${a.id}`, { method: 'DELETE' });
      toast('Urlaubsantrag wurde zurückgezogen.');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setWithdrawBusy(null);
    }
  }

  return (
    <Modal
      title="Urlaubsantrag"
      subtitle="Urlaub beantragen – die Bauleitung genehmigt oder lehnt den Antrag ab"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <div className="form">
        {balance && (
          <div className="vacation-balance">
            <div className="vacation-balance-item">
              <span>Resturlaub {year}</span>
              <strong>{fmtNum(balance.remaining, 2)} Tage</strong>
            </div>
            <div className="vacation-balance-item">
              <span>Anspruch {year}</span>
              <strong>{fmtNum(balance.entitlement + (balance.carryIn || 0), 2)} Tage</strong>
              <small>inkl. Übertrag {fmtNum(balance.carryIn || 0, 2)}</small>
            </div>
            <div className="vacation-balance-item">
              <span>Genehmigt genommen</span>
              <strong>{fmtNum(balance.taken, 2)} Tage</strong>
            </div>
          </div>
        )}

        <section className="absence-section">
          <h4 className="form-section-title">Neuer Urlaubsantrag</h4>
          <form onSubmit={submit} className="absence-add">
            <Field label="Von">
              <input
                type="date"
                value={form.date_from}
                onChange={(e) => setForm((f) => ({ ...f, date_from: e.target.value }))}
              />
            </Field>
            <Field label="Bis" hint="leer = nur ein Tag">
              <input
                type="date"
                value={form.date_to}
                min={form.date_from || undefined}
                onChange={(e) => setForm((f) => ({ ...f, date_to: e.target.value }))}
              />
            </Field>
            <div className="absence-half">
              <label className="absence-check">
                <input
                  type="checkbox"
                  checked={form.half_day_start}
                  onChange={(e) => setForm((f) => ({ ...f, half_day_start: e.target.checked }))}
                />
                Erster Tag halb
              </label>
              <label className="absence-check">
                <input
                  type="checkbox"
                  checked={form.half_day_end}
                  onChange={(e) => setForm((f) => ({ ...f, half_day_end: e.target.checked }))}
                />
                Letzter Tag halb
              </label>
            </div>
            <Field label="Notiz" className="absence-note">
              <input
                value={form.note}
                onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                placeholder="optional, z. B. Familienurlaub"
              />
            </Field>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Wird gesendet …' : 'Antrag stellen'}
            </button>
          </form>
          <p className="field-hint">
            Halbe Tage zählen 0,5 Urlaubstage. Offene Anträge können hier zurückgezogen werden; erst mit der Genehmigung
            zählt der Urlaub zum Resturlaub.
          </p>
          {error && <div className="alert alert-error">{error}</div>}
        </section>

        <section className="absence-section">
          <h4 className="form-section-title">Meine Anträge &amp; Abwesenheiten {year}/{year + 1}</h4>
          {requests.length === 0 ? (
            <p className="muted absence-empty">Noch keine Urlaubsanträge oder Abwesenheiten erfasst.</p>
          ) : (
            <ul className="absence-list">
              {requests.map((a) => (
                <li key={a.id}>
                  <span className="absence-item-main">
                    <AbsenceBadge type={a.type} />
                    <AbsenceStatusBadge status={a.status} />
                    <span>
                      {fmtDate(a.date_from)}
                      {a.date_to !== a.date_from ? ` – ${fmtDate(a.date_to)}` : ''}
                      {halfDayLabel(a)}
                    </span>
                    {a.note && <span className="cell-sub">· {a.note}</span>}
                    {a.decision_note && <span className="cell-sub absence-decision-note">· Begründung: {a.decision_note}</span>}
                  </span>
                  {a.status === 'beantragt' && (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-danger-text"
                      disabled={withdrawBusy === a.id}
                      onClick={() => withdraw(a)}
                    >
                      {withdrawBusy === a.id ? 'Wird zurückgezogen …' : 'Zurückziehen'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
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

  const [view, setView] = useState('week');
  const [anchor, setAnchor] = useState(() => startOfWeek());
  const [allEntries, setAllEntries] = useState([]);
  const [absences, setAbsences] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [projects, setProjects] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [sollModal, setSollModal] = useState(false);
  const [absenceModal, setAbsenceModal] = useState(false);
  const [vacationModal, setVacationModal] = useState(false);
  const [breakdownUserId, setBreakdownUserId] = useState('');
  const [filters, setFilters] = useState(() => ({
    user_id: '',
    project_id: '',
    status: searchParams.get('status') || '',
  }));

  const { from, to } = periodRange(view, anchor);
  const currentFrom = periodRange(view, parseISO(todayISO())).from;
  const isCurrentPeriod = from === currentFrom;

  // Abwesenheiten und Feiertage zusätzlich für das ganze Kalenderjahr der Ansicht und das Folgejahr laden
  // (für die Urlaubsübersicht, offene Urlaubsanträge sowie Wochen über den Jahreswechsel); die drei Vorjahre
  // werden für den Urlaubsübertrag benötigt.
  const anchorYear = anchor.getFullYear();
  const absFrom = `${anchorYear - 3}-01-01` < from ? `${anchorYear - 3}-01-01` : from;
  const absTo = `${anchorYear + 1}-12-31` > to ? `${anchorYear + 1}-12-31` : to;

  useEffect(() => {
    let alive = true;
    Promise.all([api(`/time-entries${qs({ from, to })}`), api(`/absences${qs({ from: absFrom, to: absTo })}`)])
      .then(([entriesData, absData]) => {
        if (!alive) return;
        setAllEntries(entriesData.entries);
        setAbsences(absData.absences);
        setHolidays(absData.holidays);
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
  }, [from, to, absFrom, absTo, reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function reloadUsers() {
    if (!isApprover) return;
    api('/users')
      .then((d) => setUsers(d.users))
      .catch(() => {});
  }

  function changePeriod(nextAnchor) {
    setLoading(true);
    setAnchor(nextAnchor);
  }

  function changeView(nextView) {
    if (nextView === view) return;
    setLoading(true);
    setView(nextView);
    setAnchor(new Date());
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

  const summary = useMemo(() => sumEntries(allEntries), [allEntries]);

  // Mitarbeiter für Soll/Ist: Admin/Bauleiter sehen alle aktiven (bzw. im Zeitraum gebuchten), Mitarbeiter sich selbst.
  // Eintritt/Austritt: Wer im Zeitraum nicht beschäftigt ist und keine Daten hat, wird nicht aufgeführt.
  const people = useMemo(() => {
    if (!isApprover) return [user];
    const withData = new Set(allEntries.map((e) => e.user_id));
    for (const a of absences) {
      if (a.date_to >= from && a.date_from <= to) withData.add(a.user_id);
    }
    const overlaps = (u) => !(u.entry_date && u.entry_date > to) && !(u.exit_date && u.exit_date < from);
    return users.filter((u) => (u.active && overlaps(u)) || withData.has(u.id));
  }, [isApprover, users, allEntries, absences, from, to, user]);

  // Mitarbeiter für die Urlaubsübersicht: alle, die im Kalenderjahr der Ansicht beschäftigt sind (oder Urlaub darin haben)
  const vacationPeople = useMemo(() => {
    if (!isApprover) return [user];
    const yearStart = `${anchorYear}-01-01`;
    const yearEnd = `${anchorYear}-12-31`;
    const employed = (u) => !(u.entry_date && u.entry_date > yearEnd) && !(u.exit_date && u.exit_date < yearStart);
    const hasVacation = (u) =>
      absences.some((a) => a.user_id === u.id && a.type === 'urlaub' && a.date_to >= yearStart && a.date_from <= yearEnd);
    return users.filter((u) => (u.active && employed(u)) || hasVacation(u));
  }, [isApprover, users, absences, anchorYear, user]);

  // Urlaubsübersicht für das Kalenderjahr der Ansicht (inkl. Übertrag aus dem Vorjahr bis 31.03.,
  // anteiligem Anspruch bei Eintritt/Austritt im Jahr)
  const vacationRows = useMemo(() => {
    const today = todayISO();
    return vacationPeople.map((u) => ({
      user: u,
      ...vacationBalance(
        holidays,
        absences.filter((a) => a.user_id === u.id),
        Number(u.vacation_days) || 0,
        anchorYear,
        { today, entryDate: u.entry_date, exitDate: u.exit_date }
      ),
    }));
  }, [vacationPeople, holidays, absences, anchorYear]);

  const balances = useMemo(() => {
    const sums = new Map();
    for (const e of allEntries) {
      if (e.status === 'abgelehnt') continue;
      const cur = sums.get(e.user_id) || { total: 0, open: 0 };
      cur.total = round2(cur.total + e.hours);
      if (e.status !== 'genehmigt') cur.open = round2(cur.open + e.hours);
      sums.set(e.user_id, cur);
    }
    return people.map((u) => {
      const sum = sums.get(u.id) || { total: 0, open: 0 };
      const soll = calcSoll(u, from, to, holidays, absences.filter((a) => a.user_id === u.id));
      const erfasst = round2(sum.total + soll.credit);
      return { user: u, soll, ist: sum.total, credit: soll.credit, erfasst, open: sum.open, saldo: round2(erfasst - soll.hours) };
    });
  }, [people, allEntries, holidays, absences, from, to]);

  // Stunden aus Urlaub/Krankheit (Gutschrift) über alle angezeigten Mitarbeiter
  const absenceCredit = useMemo(() => round2(balances.reduce((sum, b) => sum + b.credit, 0)), [balances]);
  // Offene Urlaubsanträge (Mitarbeiter: eigene; Admin/Bauleiter: alle)
  const pendingAbsencesCount = absences.filter((a) => a.status === 'beantragt').length;

  const breakdownPerson =
    vacationPeople.find((u) => u.id === (isApprover ? Number(breakdownUserId) || vacationPeople[0]?.id : user.id)) ||
    vacationPeople[0] ||
    null;

  const monthlyRows = useMemo(() => {
    if (view !== 'year' || !breakdownPerson) return [];
    const year = anchor.getFullYear();
    const today = todayISO();
    const personAbsences = absences.filter((a) => a.user_id === breakdownPerson.id);
    return Array.from({ length: 12 }, (_, m) => {
      const first = isoDate(new Date(year, m, 1));
      const last = isoDate(new Date(year, m + 1, 0));
      const sums = sumEntries(
        allEntries.filter((e) => e.user_id === breakdownPerson.id && e.date >= first && e.date <= last)
      );
      const soll = calcSoll(breakdownPerson, first, last, holidays, personAbsences, today);
      const erfasst = round2(sums.total + soll.credit);
      return {
        key: m,
        label: monthLabel(year, m),
        isCurrent: today >= first && today <= last,
        isFuture: first > today,
        soll: soll.hours,
        sollText: holidayLabel(soll.holidayDays),
        credit: soll.credit,
        ist: erfasst,
        saldo: round2(erfasst - soll.hours),
      };
    });
  }, [view, anchor, breakdownPerson, allEntries, holidays, absences]);

  const monthlyTotals = useMemo(
    () =>
      monthlyRows.reduce(
        (acc, m) => ({
          soll: round2(acc.soll + m.soll),
          ist: round2(acc.ist + m.ist),
          saldo: round2(acc.saldo + m.saldo),
        }),
        { soll: 0, ist: 0, saldo: 0 }
      ),
    [monthlyRows]
  );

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

  const periodIn = view === 'month' ? 'diesem Monat' : 'dieser Woche';
  const periodFuer = view === 'month' ? 'diesen Monat' : 'diese Woche';

  return (
    <div className="page">
      <div className="page-toolbar">
        <div className="view-switch" role="group" aria-label="Zeitraum wählen">
          {VIEWS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`view-switch-btn ${view === value ? 'is-active' : ''}`}
              aria-pressed={view === value}
              onClick={() => changeView(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="week-nav">
          <button
            type="button"
            className="icon-btn icon-btn-border"
            onClick={() => changePeriod(shiftAnchor(view, anchor, -1))}
            aria-label={VIEW_UNITS[view].prev}
          >
            <ChevronLeft size={18} />
          </button>
          <div className="week-nav-label">
            <strong>{periodTitle(view, anchor, from, to)}</strong>
            <span>{periodSubtitle(view, anchor)}</span>
          </div>
          <button
            type="button"
            className="icon-btn icon-btn-border"
            onClick={() => changePeriod(shiftAnchor(view, anchor, 1))}
            aria-label={VIEW_UNITS[view].next}
          >
            <ChevronRight size={18} />
          </button>
          {!isCurrentPeriod && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => changePeriod(parseISO(todayISO()))}>
              Heute
            </button>
          )}
        </div>
        <div className="spacer" />
        {isApprover ? (
          <button type="button" className="btn btn-ghost" onClick={() => setAbsenceModal(true)}>
            <CalendarDays size={16} /> Abwesenheiten
            {pendingAbsencesCount > 0 ? ` (${pendingAbsencesCount} offen)` : ''}
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setVacationModal(true)}>
            <CalendarPlus size={16} /> Urlaubsantrag
            {pendingAbsencesCount > 0 ? ` (${pendingAbsencesCount} offen)` : ''}
          </button>
        )}
        {isApprover && (
          <button type="button" className="btn btn-ghost" onClick={() => setSollModal(true)}>
            <Settings2 size={16} /> Soll &amp; Urlaub
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={openCreate}>
          <Plus size={17} /> Zeit erfassen
        </button>
      </div>

      {isApprover && pendingAbsencesCount > 0 && (
        <div className="alert alert-warn alert-row">
          <span>
            <strong>
              {pendingAbsencesCount} offene {pendingAbsencesCount === 1 ? 'Urlaubsantrag' : 'Urlaubsanträge'}
            </strong>{' '}
            {pendingAbsencesCount === 1 ? 'wartet' : 'warten'} auf Genehmigung.
          </span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAbsenceModal(true)}>
            Anträge prüfen
          </button>
        </div>
      )}

      <div className="summary-grid">
        <div className="summary-card tone-green">
          <span className="summary-label">Erfasste Stunden</span>
          <strong className="summary-value">{fmtNum(summary.total + absenceCredit, 2)}</strong>
          <span className="summary-unit">
            {absenceCredit > 0
              ? `Std. · inkl. ${fmtNum(absenceCredit, 2)} Std. Urlaub/Krank`
              : 'Std. · ohne abgelehnte'}
          </span>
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
            <h3>Soll &amp; Saldo</h3>
            <p>
              Soll = Arbeitstage (Mo–Fr) bis heute ohne Feiertage × Sollarbeitszeit. Urlaub und Krankheit werden mit den
              Soll-Stunden pro Tag auf die erfassten Stunden angerechnet.
            </p>
          </div>
        </div>
        {loading ? (
          <Loading label="Soll und Saldo werden berechnet …" />
        ) : (
          <div className="table-wrap">
            <table className="table table-balance">
              <thead>
                <tr>
                  <th>Mitarbeiter</th>
                  <th className="num">Soll</th>
                  <th className="num">Erfasst</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {balances.map(({ user: u, soll, credit, erfasst, open, saldo }) => {
                  const holidayText = holidayLabel(soll.holidayDays);
                  return (
                    <tr key={u.id}>
                      <td>
                        <span className="cell-user">
                          <Avatar name={u.name} color={u.color} size={28} />
                          {u.name}
                        </span>
                        <EmploymentNote user={u} />
                      </td>
                      <td className="num">
                        <strong>{fmtNum(soll.hours, 2)} h</strong>
                        <span className="cell-sub cell-block">{fmtNum(u.weekly_hours, 2)} Std./Woche</span>
                        {holidayText && <span className="cell-sub cell-block">{holidayText}</span>}
                      </td>
                      <td className="num">
                        <strong>{fmtNum(erfasst, 2)} h</strong>
                        {credit > 0 && <span className="cell-sub cell-block">inkl. {fmtNum(credit, 2)} h Urlaub/Krank</span>}
                        {open > 0 && <span className="cell-sub cell-block">davon {fmtNum(open, 2)} h offen</span>}
                      </td>
                      <td className="num">
                        <strong className={saldoClass(saldo)}>{fmtSaldo(saldo)}</strong>
                        <span className="cell-sub cell-block">{saldoHint(saldo)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3>Urlaubsübersicht {anchorYear}</h3>
            <p>
              Vertraglich vereinbarte Urlaubstage, Übertrag aus dem Vorjahr, genommene und verbliebene Tage (Werktage
              Mo–Fr ohne Feiertage). Resturlaub aus dem Vorjahr kann bis 31.03. genommen werden – danach verfällt er.
            </p>
          </div>
        </div>
        {loading ? (
          <Loading label="Urlaubsübersicht wird geladen …" />
        ) : (
          <div className="table-wrap">
            <table className="table table-balance">
              <thead>
                <tr>
                  <th>Mitarbeiter</th>
                  <th className="num">Urlaubstage</th>
                  <th className="num">Übertrag</th>
                  <th className="num">Genommen</th>
                  <th className="num">Verblieben</th>
                </tr>
              </thead>
              <tbody>
                {vacationRows.map((row) => {
                  const {
                    user: u,
                    entitlement,
                    entitlementFull,
                    monthsEmployed,
                    carryIn,
                    usedFromCarry,
                    carryAvailable,
                    expiredCarry,
                    taken,
                    planned,
                    remaining,
                    projected,
                  } = row;
                  return (
                    <tr key={u.id}>
                      <td>
                        <span className="cell-user">
                          <Avatar name={u.name} color={u.color} size={28} />
                          {u.name}
                        </span>
                        <EmploymentNote user={u} />
                      </td>
                      <td className="num">
                        <strong>{fmtNum(entitlement, 2)}</strong>
                        <span
                          className="cell-sub cell-block"
                          title={
                            monthsEmployed < 12
                              ? `Jahresanspruch ${fmtNum(entitlementFull, 2)} Tage, anteilig für ${monthsEmployed} von 12 Monaten`
                              : undefined
                          }
                        >
                          {monthsEmployed < 12 ? `Tage (${monthsEmployed}/12 Monate)` : 'Tage/Jahr'}
                        </span>
                      </td>
                      <td className="num">
                        {carryIn <= 0 ? (
                          <span className="muted">–</span>
                        ) : carryAvailable > 0 ? (
                          <>
                            <strong>{fmtNum(carryAvailable, 2)}</strong>
                            <span className="cell-sub cell-block">
                              {projected ? 'voraussichtlich ' : ''}aus {anchorYear - 1}
                            </span>
                            <span className="cell-sub cell-block">bis 31.03.{anchorYear}</span>
                          </>
                        ) : (
                          <>
                            <strong className="muted">0</strong>
                            <span className="cell-sub cell-block">
                              {expiredCarry > 0
                                ? `${fmtNum(expiredCarry, 2)} aus ${anchorYear - 1} verfallen`
                                : `${fmtNum(usedFromCarry, 2)} aus ${anchorYear - 1} genutzt`}
                            </span>
                          </>
                        )}
                      </td>
                      <td className="num">
                        <strong>{fmtNum(taken, 2)}</strong>
                        {usedFromCarry > 0 && (
                          <span className="cell-sub cell-block">davon {fmtNum(usedFromCarry, 2)} aus Übertrag</span>
                        )}
                        {planned > 0 && <span className="cell-sub cell-block">davon {fmtNum(planned, 2)} geplant</span>}
                      </td>
                      <td className="num">
                        <strong className={remaining < 0 ? 'saldo saldo-minus' : 'saldo'}>{fmtNum(remaining, 2)}</strong>
                        <span className="cell-sub cell-block">
                          {remaining < 0 ? 'Tage über Anspruch' : 'Tage verblieben'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {view === 'year' && !loading && breakdownPerson && (
        <div className="card">
          <div className="card-head card-head-wrap">
            <div>
              <h3>Monatsaufstellung {anchor.getFullYear()}</h3>
              <p>Soll, erfasste Stunden und Saldo je Monat für {breakdownPerson.name}</p>
            </div>
            {isApprover && vacationPeople.length > 1 && (
              <select
                className="toolbar-select"
                value={breakdownPerson.id}
                onChange={(e) => setBreakdownUserId(e.target.value)}
                aria-label="Mitarbeiter für Monatsaufstellung"
              >
                {vacationPeople.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="table-wrap">
            <table className="table table-balance">
              <thead>
                <tr>
                  <th>Monat</th>
                  <th className="num">Soll</th>
                  <th className="num">Erfasst</th>
                  <th className="num">Saldo</th>
                </tr>
              </thead>
              <tbody>
                {monthlyRows.map((m) => (
                  <tr key={m.key} className={m.isCurrent ? 'row-current' : m.isFuture ? 'row-future' : ''}>
                    <td>
                      <strong>{m.label}</strong>
                      {m.isCurrent && <span className="cell-sub"> · aktuell</span>}
                    </td>
                    {m.isFuture ? (
                      <>
                        <td className="num muted">–</td>
                        <td className="num muted">–</td>
                        <td className="num muted">–</td>
                      </>
                    ) : (
                      <>
                        <td className="num">
                          {fmtNum(m.soll, 2)} h
                          {m.sollText && (
                            <span className="cell-sub cell-block" title={m.sollText}>
                              {m.sollText}
                            </span>
                          )}
                        </td>
                        <td className="num">
                          {fmtNum(m.ist, 2)} h
                          {m.credit > 0 && (
                            <span className="cell-sub cell-block">inkl. {fmtNum(m.credit, 2)} h Urlaub/Krank</span>
                          )}
                        </td>
                        <td className="num">
                          <strong className={saldoClass(m.saldo)}>{fmtSaldo(m.saldo)}</strong>
                          <span className="cell-sub cell-block">{saldoHint(m.saldo)}</span>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
                <tr className="row-total">
                  <td>
                    <strong>Gesamt {anchor.getFullYear()}</strong>
                  </td>
                  <td className="num">{fmtNum(monthlyTotals.soll, 2)} h</td>
                  <td className="num">{fmtNum(monthlyTotals.ist, 2)} h</td>
                  <td className="num">
                    <strong className={saldoClass(monthlyTotals.saldo)}>{fmtSaldo(monthlyTotals.saldo)}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {view !== 'year' && (
      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3>Zeiteinträge</h3>
            <p>
              {entries.length} {entries.length === 1 ? 'Eintrag' : 'Einträge'}
              {isApprover ? (view === 'month' ? ' in diesem Monat' : ' in dieser Woche') : ' · deine eigenen Einträge'}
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
            title={allEntries.length === 0 ? `Keine Zeiteinträge in ${periodIn}` : 'Keine Einträge für diese Filter'}
            text={
              allEntries.length === 0
                ? `Erfasse deine erste Arbeitszeit für ${periodFuer}.`
                : `Setze die Filter zurück, um alle Einträge ${periodIn} zu sehen.`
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
      )}

      {absenceModal && isApprover && (
        <AbsencesModal
          users={users}
          year={anchor.getFullYear()}
          onClose={() => setAbsenceModal(false)}
          onChanged={reload}
        />
      )}

      {vacationModal && !isApprover && (
        <VacationRequestModal
          user={user}
          absences={absences.filter((a) => a.user_id === user.id)}
          holidays={holidays}
          onClose={() => setVacationModal(false)}
          onChanged={reload}
        />
      )}

      {sollModal && isApprover && (
        <SollHoursModal users={users} onClose={() => setSollModal(false)} onSaved={reloadUsers} />
      )}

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
