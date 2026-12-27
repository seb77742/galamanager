import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  Copy,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { fmtEuro, fmtNum, fmtTimestampDate } from '../lib/format.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from './ui.jsx';
import {
  JP_DIRECT_CATEGORIES,
  JP_DIRECT_CATEGORY_LABELS,
  JP_MONTHS,
  calcJahresplanung,
  jpPeriodLabel,
  jpRound2,
} from '../../shared/jahresplanungCalc.js';

const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];

const SECTION_TABS = [
  { id: 'basisdaten', label: 'Basisdaten' },
  { id: 'mitarbeiter', label: 'Lohn & Gehalt' },
  { id: 'geraete', label: 'Gerätekosten' },
  { id: 'einzelkosten', label: 'Sonstige Einzelkosten' },
  { id: 'gemeinkosten', label: 'Gemeinkosten' },
  { id: 'bereiche', label: 'Arbeitsbereiche & Umsatz' },
  { id: 'auswertung', label: 'Auswertung' },
];

let keySeq = 0;
function nextKey() {
  keySeq += 1;
  return `jp-${keySeq}`;
}

function toInput(value) {
  return value === null || value === undefined ? '' : String(value);
}

function toDraft(plan) {
  return {
    title: plan.title || '',
    note: plan.note || '',
    start_year: plan.start_year,
    start_month: plan.start_month,
    productive_weeks: toInput(plan.productive_weeks ?? 42),
    lohnnebenkosten_pct: toInput(plan.lohnnebenkosten_pct ?? 0),
    bereiche: (plan.bereiche || []).map((b) => ({
      _key: nextKey(),
      bereich_id: b.bereich_id,
      number: b.number || '',
      name: b.name || '',
      umlage_pct: toInput(b.umlage_pct),
      umsatz: toInput(b.umsatz),
    })),
    mitarbeiter: (plan.mitarbeiter || []).map((e) => ({
      _key: nextKey(),
      user_id: e.user_id ?? null,
      name: e.name || '',
      pay_type: e.pay_type || '',
      pay_amount: toInput(e.pay_amount),
      employed_from: e.employed_from || '',
      employed_to: e.employed_to || '',
      productive_hours: toInput(e.productive_hours ?? 0),
      area_split: Object.fromEntries(
        Object.entries(e.area_split || {}).map(([k, v]) => [String(k), toInput(v)])
      ),
    })),
    geraete: (plan.geraete || []).map((d) => ({
      _key: nextKey(),
      device_id: d.device_id ?? null,
      name: d.name || '',
      bereich_id: d.bereich_id ? String(d.bereich_id) : '',
      hours_year: toInput(d.hours_year ?? 0),
      fixed_cost: toInput(d.fixed_cost ?? 0),
      variable_rate: toInput(d.variable_rate ?? 0),
    })),
    einzelkosten: (plan.einzelkosten || []).map((dc) => ({
      _key: nextKey(),
      category: dc.category || 'sonstiges',
      description: dc.description || '',
      amount_year: toInput(dc.amount_year ?? 0),
      bereich_id: dc.bereich_id ? String(dc.bereich_id) : '',
    })),
    gemeinkosten: (plan.gemeinkosten || []).map((oh) => ({
      _key: nextKey(),
      kind: oh.kind || 'agk',
      description: oh.description || '',
      amount_year: toInput(oh.amount_year ?? 0),
      bereich_id: oh.bereich_id ? String(oh.bereich_id) : '',
    })),
  };
}

function draftToCalcInput(draft) {
  return {
    plan: {
      start_year: Number(draft.start_year) || new Date().getFullYear(),
      start_month: Number(draft.start_month) || 1,
      lohnnebenkosten_pct: Number(draft.lohnnebenkosten_pct) || 0,
    },
    bereiche: draft.bereiche.map((b) => ({
      bereich_id: Number(b.bereich_id),
      number: b.number || '',
      name: b.name || '',
      umlage_pct: Number(b.umlage_pct) || 0,
      umsatz: Number(b.umsatz) || 0,
    })),
    mitarbeiter: draft.mitarbeiter.map((e) => ({
      user_id: e.user_id ?? null,
      name: e.name || '',
      pay_type: e.pay_type || null,
      pay_amount: String(e.pay_amount).trim() === '' ? null : Number(e.pay_amount),
      employed_from: e.employed_from || '',
      employed_to: e.employed_to || '',
      productive_hours: Number(e.productive_hours) || 0,
      area_split: Object.fromEntries(
        Object.entries(e.area_split || {}).map(([k, v]) => [k, Number(v) || 0])
      ),
    })),
    geraete: draft.geraete.map((d) => ({
      device_id: d.device_id ?? null,
      name: d.name || '',
      bereich_id: d.bereich_id ? Number(d.bereich_id) : null,
      hours_year: Number(d.hours_year) || 0,
      fixed_cost: Number(d.fixed_cost) || 0,
      variable_rate: Number(d.variable_rate) || 0,
    })),
    einzelkosten: draft.einzelkosten.map((dc) => ({
      category: dc.category || 'sonstiges',
      description: dc.description || '',
      amount_year: Number(dc.amount_year) || 0,
      bereich_id: dc.bereich_id ? Number(dc.bereich_id) : null,
    })),
    gemeinkosten: draft.gemeinkosten.map((oh) => ({
      kind: oh.kind || 'agk',
      description: oh.description || '',
      amount_year: Number(oh.amount_year) || 0,
      bereich_id: oh.bereich_id ? Number(oh.bereich_id) : null,
    })),
  };
}

function isBlankDevice(g) {
  return (
    String(g.name).trim() === '' &&
    String(g.hours_year).trim() === '' &&
    String(g.fixed_cost).trim() === '' &&
    String(g.variable_rate).trim() === ''
  );
}

function isBlankCostRow(r) {
  return String(r.description).trim() === '' && String(r.amount_year).trim() === '';
}

function validateDraft(draft) {
  if (!draft.title.trim()) return 'Bitte eine Bezeichnung für die Jahresplanung angeben.';
  if (draft.bereiche.length > 0) {
    const sum = draft.bereiche.reduce((s, b) => s + (Number(b.umlage_pct) || 0), 0);
    if (Math.abs(sum - 100) > 0.01) {
      return `Die Umlage der Verwaltung muss insgesamt 100 % ergeben (aktuell ${fmtNum(sum, 2)} %).`;
    }
  }
  for (const e of draft.mitarbeiter) {
    if (!String(e.name).trim()) return 'Bitte bei allen Mitarbeitern einen Namen angeben.';
    if (e.pay_type) {
      const amount = Number(e.pay_amount);
      if (!String(e.pay_amount).trim() || !Number.isFinite(amount) || amount <= 0) {
        return `Bitte für ${e.name} einen Betrag größer als 0 für Lohn/Gehalt angeben.`;
      }
    } else if (String(e.pay_amount).trim() !== '') {
      return `Bitte für ${e.name} Lohn oder Gehalt auswählen oder den Betrag leeren.`;
    }
    if (e.employed_from && e.employed_to && e.employed_to < e.employed_from) {
      return `Der Beschäftigungszeitraum von ${e.name} ist ungültig (Ende liegt vor Beginn).`;
    }
    const splitSum = Object.values(e.area_split || {}).reduce((s, v) => s + (Number(v) || 0), 0);
    if (splitSum > 100.01) {
      return `Die Verteilung von ${e.name} auf Arbeitsbereiche darf insgesamt höchstens 100 % ergeben.`;
    }
  }
  for (const g of draft.geraete) {
    if (isBlankDevice(g)) continue;
    if (!String(g.name).trim()) return 'Bitte bei allen Geräten eine Bezeichnung angeben.';
  }
  for (const dc of draft.einzelkosten) {
    if (isBlankCostRow(dc)) continue;
    if (!String(dc.description).trim()) return 'Bitte bei den sonstigen Einzelkosten eine Bezeichnung angeben.';
  }
  for (const oh of draft.gemeinkosten) {
    if (isBlankCostRow(oh)) continue;
    if (!String(oh.description).trim()) return 'Bitte bei den Gemeinkosten eine Bezeichnung angeben.';
  }
  return '';
}

function draftToPayload(draft) {
  return {
    title: draft.title.trim(),
    note: draft.note,
    start_year: Number(draft.start_year),
    start_month: Number(draft.start_month),
    productive_weeks: Number(draft.productive_weeks),
    lohnnebenkosten_pct: Number(draft.lohnnebenkosten_pct),
    bereiche: draft.bereiche.map((b) => ({
      bereich_id: Number(b.bereich_id),
      umlage_pct: Number(b.umlage_pct) || 0,
      umsatz: Number(b.umsatz) || 0,
    })),
    mitarbeiter: draft.mitarbeiter.map((e) => ({
      user_id: e.user_id ?? null,
      name: e.name.trim(),
      pay_type: e.pay_type || null,
      pay_amount: e.pay_type && String(e.pay_amount).trim() !== '' ? Number(e.pay_amount) : null,
      employed_from: e.employed_from || null,
      employed_to: e.employed_to || null,
      productive_hours: Number(e.productive_hours) || 0,
      area_split: Object.fromEntries(
        Object.entries(e.area_split || {})
          .filter(([, v]) => Number(v) > 0)
          .map(([k, v]) => [k, Number(v)])
      ),
    })),
    geraete: draft.geraete
      .filter((g) => !isBlankDevice(g))
      .map((d) => ({
        device_id: d.device_id ?? null,
        name: d.name.trim(),
        bereich_id: d.bereich_id ? Number(d.bereich_id) : null,
        hours_year: Number(d.hours_year) || 0,
        fixed_cost: Number(d.fixed_cost) || 0,
        variable_rate: Number(d.variable_rate) || 0,
      })),
    einzelkosten: draft.einzelkosten
      .filter((r) => !isBlankCostRow(r))
      .map((dc) => ({
        category: dc.category,
        description: dc.description.trim(),
        amount_year: Number(dc.amount_year) || 0,
        bereich_id: dc.bereich_id ? Number(dc.bereich_id) : null,
      })),
    gemeinkosten: draft.gemeinkosten
      .filter((r) => !isBlankCostRow(r))
      .map((oh) => ({
        kind: oh.kind,
        description: oh.description.trim(),
        amount_year: Number(oh.amount_year) || 0,
        bereich_id: oh.kind === 'bgk' && oh.bereich_id ? Number(oh.bereich_id) : null,
      })),
  };
}

function pctText(v) {
  return v === null || v === undefined ? '–' : `${fmtNum(v, 2)} %`;
}

function euroOrDash(v) {
  return v === null || v === undefined ? '–' : fmtEuro(v);
}

function CreatePlanModal({ onClose, onCreated }) {
  const [form, setForm] = useState(() => ({
    title: '',
    note: '',
    start_year: new Date().getFullYear() + 1,
    start_month: 1,
    productive_weeks: 42,
    lohnnebenkosten_pct: 0,
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung angeben.');
    setBusy(true);
    try {
      const res = await api('/kalkulation/jahresplanungen', {
        method: 'POST',
        body: {
          title: form.title,
          note: form.note,
          start_year: Number(form.start_year),
          start_month: Number(form.start_month),
          productive_weeks: Number(form.productive_weeks),
          lohnnebenkosten_pct: Number(form.lohnnebenkosten_pct),
        },
      });
      onCreated(res.plan);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Neue Jahresplanung"
      subtitle="Planungszeitraum mit Kosten, Umsatz und Kennzahlen"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bezeichnung" required className="span-2">
            <input
              value={form.title}
              onChange={set('title')}
              placeholder={`z. B. Jahresplanung ${form.start_year}`}
              autoFocus
              required
            />
          </Field>
          <Field label="Planungsbeginn (Monat)">
            <select value={form.start_month} onChange={set('start_month')}>
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>
                  {m}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Planungsbeginn (Jahr)">
            <input
              type="number"
              min="2000"
              max="2100"
              value={form.start_year}
              onChange={set('start_year')}
            />
          </Field>
          <Field
            label="Produktivwochen je Jahr"
            hint="Vorgabe für übernommene Mitarbeiter: Wochenstunden × Produktivwochen"
          >
            <input
              type="number"
              min="0"
              max="52"
              step="0.5"
              value={form.productive_weeks}
              onChange={set('productive_weeks')}
            />
          </Field>
          <Field label="Lohnnebenkosten (%)" hint="Zuschlag auf Lohn- und Gehaltskosten">
            <input
              type="number"
              min="0"
              max="300"
              step="0.01"
              value={form.lohnnebenkosten_pct}
              onChange={set('lohnnebenkosten_pct')}
            />
          </Field>
          <Field label="Notiz" hint="Optional – erscheint in der Planungsübersicht" className="span-2">
            <textarea
              rows={2}
              value={form.note}
              onChange={set('note')}
              placeholder="z. B. Planung 2027 inkl. neuer Stelle"
            />
          </Field>
        </div>
        <p className="jp-hint">
          Der Planungszeitraum umfasst immer 12 Monate ab dem gewählten Beginn. Vorhandene Arbeitsbereiche werden mit
          gleicher Umlage (Verwaltung) übernommen und können anschließend angepasst werden.
        </p>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Anlegen …' : 'Jahresplanung anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function KalkulationJahresplanung({ arbeitsbereiche = [] }) {
  const toast = useToast();
  const [planungen, setPlanungen] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [openingId, setOpeningId] = useState(null);
  const [copyingId, setCopyingId] = useState(null);

  const [detail, setDetail] = useState(null);
  const [draft, setDraft] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [section, setSection] = useState('basisdaten');

  const [createOpen, setCreateOpen] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [leaveConfirm, setLeaveConfirm] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/kalkulation/jahresplanungen')
      .then((d) => {
        if (!alive) return;
        setPlanungen(d.planungen || []);
        setListError('');
      })
      .catch((err) => {
        if (alive) setListError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [reloadKey]);

  function reloadList() {
    setReloadKey((k) => k + 1);
  }

  function openPlan(planId) {
    setActionError('');
    setOpeningId(planId);
    api(`/kalkulation/jahresplanungen/${planId}`)
      .then((res) => {
        setDetail(res.plan);
        setDraft(toDraft(res.plan));
        setDirty(false);
        setError('');
        setSection('basisdaten');
      })
      .catch((err) => setActionError(err.message))
      .finally(() => setOpeningId(null));
  }

  function closePlan() {
    setDetail(null);
    setDraft(null);
    setDirty(false);
    setError('');
    setLeaveConfirm(false);
    reloadList();
  }

  function markDirty() {
    setDirty(true);
  }

  function setBase(key, value) {
    setDraft((d) => ({ ...d, [key]: value }));
    markDirty();
  }

  function addRow(listKey, row) {
    setDraft((d) => ({ ...d, [listKey]: [...d[listKey], { ...row, _key: nextKey() }] }));
    markDirty();
  }

  function patchRow(listKey, key, patch) {
    setDraft((d) => ({
      ...d,
      [listKey]: d[listKey].map((r) => (r._key === key ? { ...r, ...patch } : r)),
    }));
    markDirty();
  }

  function removeRow(listKey, key) {
    setDraft((d) => ({ ...d, [listKey]: d[listKey].filter((r) => r._key !== key) }));
    markDirty();
  }

  const calc = useMemo(() => (draft ? calcJahresplanung(draftToCalcInput(draft)) : null), [draft]);

  async function savePlan() {
    setError('');
    const msg = validateDraft(draft);
    if (msg) {
      setError(msg);
      return;
    }
    setSaving(true);
    try {
      const res = await api(`/kalkulation/jahresplanungen/${detail.id}`, {
        method: 'PUT',
        body: draftToPayload(draft),
      });
      setDetail(res.plan);
      setDraft(toDraft(res.plan));
      setDirty(false);
      toast('Jahresplanung wurde gespeichert.');
      reloadList();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function copyPlan(mode) {
    setError('');
    setCopying(true);
    try {
      const res = await api(`/kalkulation/jahresplanungen/${detail.id}/copy`, {
        method: 'POST',
        body: { mode },
      });
      setDetail(res.plan);
      setDraft(toDraft(res.plan));
      setDirty(false);
      setSection('basisdaten');
      toast(mode === 'folgejahr' ? 'Folgejahr wurde angelegt.' : 'Variante wurde angelegt.');
      reloadList();
    } catch (err) {
      setError(err.message);
    } finally {
      setCopying(false);
    }
  }

  async function copyFromList(planId, mode) {
    setActionError('');
    setCopyingId(`${planId}-${mode}`);
    try {
      const res = await api(`/kalkulation/jahresplanungen/${planId}/copy`, {
        method: 'POST',
        body: { mode },
      });
      toast(mode === 'folgejahr' ? 'Folgejahr wurde angelegt.' : 'Variante wurde angelegt.');
      setDetail(res.plan);
      setDraft(toDraft(res.plan));
      setDirty(false);
      setError('');
      setSection('basisdaten');
      reloadList();
    } catch (err) {
      setActionError(err.message);
    } finally {
      setCopyingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/jahresplanungen/${deleting.id}`, { method: 'DELETE' });
      toast(`Jahresplanung „${deleting.title}“ wurde gelöscht.`);
      const wasOpen = detail && detail.id === deleting.id;
      setDeleting(null);
      if (wasOpen) {
        setDetail(null);
        setDraft(null);
        setDirty(false);
        setError('');
      }
      reloadList();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function importEmployees() {
    setError('');
    try {
      const res = await api('/users');
      const users = (res.users || []).filter((u) => u.active !== false);
      const existing = new Set(
        (draft.mitarbeiter || []).map((e) => (e.user_id === null || e.user_id === undefined ? null : Number(e.user_id))).filter(Boolean)
      );
      const weeks = Number(draft.productive_weeks) || 0;
      const newRows = [];
      for (const u of users) {
        if (existing.has(u.id)) continue;
        newRows.push({
          _key: nextKey(),
          user_id: u.id,
          name: u.name,
          pay_type: u.pay_type || '',
          pay_amount: u.pay_amount !== null && u.pay_amount !== undefined ? String(Number(u.pay_amount)) : '',
          employed_from: '',
          employed_to: '',
          productive_hours: String(jpRound2((Number(u.weekly_hours) || 0) * weeks)),
          area_split:
            draft.bereiche.length === 1 ? { [String(draft.bereiche[0].bereich_id)]: '100' } : {},
        });
      }
      if (newRows.length === 0) {
        toast('Alle aktiven Mitarbeiter sind bereits in der Jahresplanung.');
        return;
      }
      setDraft((d) => ({ ...d, mitarbeiter: [...d.mitarbeiter, ...newRows] }));
      markDirty();
      toast(`${newRows.length} ${newRows.length === 1 ? 'Mitarbeiter' : 'Mitarbeiter'} übernommen.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function importDevices() {
    setError('');
    try {
      const res = await api('/devices');
      const devices = res.devices || [];
      const existing = new Set(
        (draft.geraete || [])
          .map((g) => (g.device_id === null || g.device_id === undefined ? null : Number(g.device_id)))
          .filter(Boolean)
      );
      const defaultArea = draft.bereiche.length === 1 ? String(draft.bereiche[0].bereich_id) : '';
      const newRows = [];
      for (const d of devices) {
        if (existing.has(d.id)) continue;
        newRows.push({
          _key: nextKey(),
          device_id: d.id,
          name: d.name,
          bereich_id: defaultArea,
          hours_year: '0',
          fixed_cost: '0',
          variable_rate: d.hourly_rate !== null && d.hourly_rate !== undefined ? String(Number(d.hourly_rate)) : '0',
        });
      }
      if (newRows.length === 0) {
        toast('Alle Geräte sind bereits in der Jahresplanung.');
        return;
      }
      setDraft((d) => ({ ...d, geraete: [...d.geraete, ...newRows] }));
      markDirty();
      toast(`${newRows.length} ${newRows.length === 1 ? 'Gerät' : 'Geräte'} übernommen.`);
    } catch (err) {
      setError(err.message);
    }
  }

  function addPlanArea(bereichId) {
    if (!bereichId) return;
    const master = arbeitsbereiche.find((a) => String(a.id) === String(bereichId));
    if (!master) return;
    setDraft((d) => ({
      ...d,
      bereiche: [
        ...d.bereiche,
        {
          _key: nextKey(),
          bereich_id: master.id,
          number: master.number || '',
          name: master.name || '',
          umlage_pct: '0',
          umsatz: '0',
        },
      ],
    }));
    markDirty();
  }

  function removePlanArea(bereichId) {
    setDraft((d) => {
      const idStr = String(bereichId);
      return {
        ...d,
        bereiche: d.bereiche.filter((b) => String(b.bereich_id) !== idStr),
        mitarbeiter: d.mitarbeiter.map((e) => {
          const split = { ...(e.area_split || {}) };
          delete split[idStr];
          return { ...e, area_split: split };
        }),
        geraete: d.geraete.map((g) => (String(g.bereich_id) === idStr ? { ...g, bereich_id: '' } : g)),
        einzelkosten: d.einzelkosten.map((dc) =>
          String(dc.bereich_id) === idStr ? { ...dc, bereich_id: '' } : dc
        ),
        gemeinkosten: d.gemeinkosten.map((oh) =>
          String(oh.bereich_id) === idStr ? { ...oh, bereich_id: '' } : oh
        ),
      };
    });
    markDirty();
  }

  function setEmployeeSplit(rowKey, bereichId, value) {
    setDraft((d) => ({
      ...d,
      mitarbeiter: d.mitarbeiter.map((e) => {
        if (e._key !== rowKey) return e;
        const split = { ...(e.area_split || {}) };
        if (String(value).trim() === '') delete split[String(bereichId)];
        else split[String(bereichId)] = value;
        return { ...e, area_split: split };
      }),
    }));
    markDirty();
  }

  if (loading) return <Loading />;

  // ---------- Planungsübersicht (Liste) ----------
  if (!detail || !draft) {
    return (
      <div className="jp-wrap">
        <div className="jp-intro">
          <div>
            <h3>Jahresplanung</h3>
            <p>
              Planen Sie Lohn- und Gehaltskosten, Gerätekosten, sonstige Einzelkosten und Gemeinkosten für einen
              Zeitraum von 12 Monaten – und ermitteln Sie daraus Planumsatz, Deckungsbeitrag, Zuschlagssätze (BGK, AGK,
              WuG) sowie Soll- und Ziel-DB je Stunde für Ihre Arbeitsbereiche.
            </p>
          </div>
        </div>

        <div className="page-toolbar">
          <span className="toolbar-count">
            {planungen.length} {planungen.length === 1 ? 'Jahresplanung' : 'Jahresplanungen'}
          </span>
          <div className="spacer" />
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <Plus size={17} /> Neue Jahresplanung
          </button>
        </div>

        {listError && (
          <div className="alert alert-error alert-row">
            <span>Jahresplanungen konnten nicht geladen werden: {listError}</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setLoading(true);
                reloadList();
              }}
            >
              <RefreshCw size={15} /> Erneut versuchen
            </button>
          </div>
        )}
        {actionError && <div className="alert alert-error">{actionError}</div>}

        {planungen.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={CalendarDays}
              title="Noch keine Jahresplanung"
              text="Lege eine Jahresplanung für 12 Monate an und übernehme Mitarbeiter sowie Geräte als Startwerte."
              action={
                <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
                  <Plus size={17} /> Neue Jahresplanung
                </button>
              }
            />
          </div>
        ) : (
          <div className="jp-plan-grid">
            {planungen.map((p) => {
              const k = p.kennzahlen || {};
              return (
                <article key={p.id} className="card jp-plan-tile">
                  <div className="jp-plan-tile-head">
                    <span className="badge badge-blue">
                      <span className="badge-dot" />
                      {p.period_label}
                    </span>
                  </div>
                  <h3>{p.title}</h3>
                  {p.note && <p className="jp-plan-note">{p.note}</p>}
                  <div className="jp-plan-tile-kpis">
                    <div>
                      <span>Umsatz</span>
                      <strong>{fmtEuro(k.umsatz)}</strong>
                    </div>
                    <div>
                      <span>Gewinn / Verlust</span>
                      <strong className={Number(k.ergebnis) < 0 ? 'is-neg' : undefined}>{fmtEuro(k.ergebnis)}</strong>
                    </div>
                    <div>
                      <span>Kosten</span>
                      <strong>{fmtEuro(k.kosten)}</strong>
                    </div>
                    <div>
                      <span>Produktivstunden</span>
                      <strong>{fmtNum(k.produktivstunden, 1)} h</strong>
                    </div>
                  </div>
                  <div className="jp-plan-tile-meta">
                    <span>
                      <Users size={14} /> {k.mitarbeiter} {k.mitarbeiter === 1 ? 'Mitarbeiter' : 'Mitarbeiter'} ·{' '}
                      {k.arbeitsbereiche} {k.arbeitsbereiche === 1 ? 'Arbeitsbereich' : 'Arbeitsbereiche'}
                    </span>
                    <span>
                      Erstellt von {p.created_by_name || '–'} am {fmtTimestampDate(p.created_at)}
                      {p.updated_by_name
                        ? ` · Zuletzt bearbeitet von ${p.updated_by_name} am ${fmtTimestampDate(p.updated_at)}`
                        : ''}
                    </span>
                  </div>
                  <div className="jp-plan-tile-foot">
                    <button
                      type="button"
                      className="btn btn-sm btn-primary"
                      onClick={() => openPlan(p.id)}
                      disabled={openingId === p.id}
                    >
                      {openingId === p.id ? 'Öffnen …' : 'Öffnen'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => copyFromList(p.id, 'variante')}
                      disabled={Boolean(copyingId)}
                    >
                      <Copy size={14} /> Variante
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => copyFromList(p.id, 'folgejahr')}
                      disabled={Boolean(copyingId)}
                    >
                      <Copy size={14} /> Folgejahr
                    </button>
                    <div className="spacer" />
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Jahresplanung löschen"
                      onClick={() => {
                        setDeleteError('');
                        setDeleting({ id: p.id, title: p.title });
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {createOpen && (
          <CreatePlanModal
            onClose={() => setCreateOpen(false)}
            onCreated={(plan) => {
              setCreateOpen(false);
              setDetail(plan);
              setDraft(toDraft(plan));
              setDirty(false);
              setError('');
              setSection('basisdaten');
              toast('Jahresplanung wurde angelegt.');
              reloadList();
            }}
          />
        )}

        {deleting && (
          <ConfirmDialog
            title="Jahresplanung löschen?"
            confirmLabel="Jahresplanung löschen"
            busy={deleteBusy}
            error={deleteError}
            onCancel={() => setDeleting(null)}
            onConfirm={confirmDelete}
          >
            <p>
              Möchtest du die Jahresplanung <strong>{deleting.title}</strong> wirklich löschen? Alle erfassten
              Mitarbeiter-, Geräte- und Kostenwerte dieser Planung werden entfernt.
            </p>
          </ConfirmDialog>
        )}
      </div>
    );
  }

  // ---------- Planung bearbeiten ----------
  const t = calc.totals;
  const periodLabel = jpPeriodLabel({
    start_year: Number(draft.start_year),
    start_month: Number(draft.start_month),
  });
  const usedAreaIds = new Set(draft.bereiche.map((b) => Number(b.bereich_id)));
  const availableMasterAreas = arbeitsbereiche.filter((a) => !usedAreaIds.has(a.id));
  const umlageSum = draft.bereiche.reduce((s, b) => s + (Number(b.umlage_pct) || 0), 0);
  const months = calc.period.months;
  const monthlyTotals = months.map((_, idx) =>
    calc.employees.reduce((s, e) => s + (Number(e.monthly[idx]) || 0), 0)
  );

  return (
    <div className="jp-wrap">
      <div className="card jp-editor-head">
        <div className="jp-editor-title">
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => (dirty ? setLeaveConfirm(true) : closePlan())}>
            <ArrowLeft size={15} /> Alle Planungen
          </button>
          <div>
            <h3>{detail.title}</h3>
            <p className="jp-editor-sub">
              {periodLabel} · Planung vom {fmtTimestampDate(detail.created_at)}
              {detail.created_by_name ? ` durch ${detail.created_by_name}` : ''}
              {dirty && <span className="jp-dirty"> · Ungespeicherte Änderungen</span>}
            </p>
          </div>
        </div>
        <div className="jp-editor-actions">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => copyPlan('variante')}
            disabled={dirty || saving || copying}
            title={dirty ? 'Bitte zuerst speichern' : 'Identische Kopie als Variante anlegen'}
          >
            <Copy size={15} /> Variante kopieren
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => copyPlan('folgejahr')}
            disabled={dirty || saving || copying}
            title={dirty ? 'Bitte zuerst speichern' : 'Folgejahr anlegen (Zeitraum +1 Jahr, Beschäftigungszeiträume +1 Jahr)'}
          >
            <Copy size={15} /> Folgejahr kopieren
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setDeleteError('');
              setDeleting({ id: detail.id, title: detail.title });
            }}
            disabled={saving || copying}
          >
            <Trash2 size={15} /> Löschen
          </button>
          <button type="button" className="btn btn-primary" onClick={savePlan} disabled={saving || !dirty}>
            <Save size={16} /> {saving ? 'Speichern …' : dirty ? 'Jahresplanung speichern' : 'Gespeichert'}
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>{error}</span>
        </div>
      )}

      <div className="jp-tabs" role="tablist" aria-label="Bereiche der Jahresplanung">
        {SECTION_TABS.map((s) => {
          const counts = {
            mitarbeiter: draft.mitarbeiter.length,
            geraete: draft.geraete.length,
            einzelkosten: draft.einzelkosten.length,
            gemeinkosten: draft.gemeinkosten.length,
            bereiche: draft.bereiche.length,
          };
          const count = counts[s.id];
          return (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={section === s.id}
              className={`jp-tab ${section === s.id ? 'is-active' : ''}`}
              onClick={() => setSection(s.id)}
            >
              {s.label}
              {count !== undefined && <span className="jp-tab-count">{count}</span>}
            </button>
          );
        })}
      </div>

      {section === 'basisdaten' && (
        <div className="card">
          <div className="card-head card-head-wrap">
            <div>
              <h3>Basisdaten</h3>
              <p>Planungszeitraum, Vorgabewerte und Notizen dieser Jahresplanung.</p>
            </div>
          </div>
          <div className="form-grid form-grid-2 jp-form">
            <Field label="Bezeichnung" required className="span-2">
              <input value={draft.title} onChange={(e) => setBase('title', e.target.value)} required />
            </Field>
            <Field label="Planungsbeginn (Monat)">
              <select value={draft.start_month} onChange={(e) => setBase('start_month', e.target.value)}>
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx + 1}>
                    {m}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Planungsbeginn (Jahr)">
              <input
                type="number"
                min="2000"
                max="2100"
                value={draft.start_year}
                onChange={(e) => setBase('start_year', e.target.value)}
              />
            </Field>
            <Field
              label="Produktivwochen je Jahr"
              hint="Vorgabe für neu übernommene Mitarbeiter: Wochenstunden × Produktivwochen (z. B. 40 h × 42 = 1.680 Produktivstunden)"
            >
              <input
                type="number"
                min="0"
                max="52"
                step="0.5"
                value={draft.productive_weeks}
                onChange={(e) => setBase('productive_weeks', e.target.value)}
              />
            </Field>
            <Field label="Lohnnebenkosten (%)" hint="Wird auf die Lohn- und Gehaltskosten aufgeschlagen">
              <input
                type="number"
                min="0"
                max="300"
                step="0.01"
                value={draft.lohnnebenkosten_pct}
                onChange={(e) => setBase('lohnnebenkosten_pct', e.target.value)}
              />
            </Field>
            <Field label="Notiz" hint="Optional – erscheint in der Planungsübersicht" className="span-2">
              <textarea rows={3} value={draft.note} onChange={(e) => setBase('note', e.target.value)} />
            </Field>
          </div>
          <p className="jp-hint">
            Ein Planungszeitraum umfasst immer 12 volle Monate ab dem gewählten Beginn ({months[0].label} bis{' '}
            {months[11].label}). Änderungen werden erst mit <strong>„Jahresplanung speichern“</strong> übernommen; die
            Auswertung wird während der Bearbeitung fortlaufend aktualisiert.
          </p>
        </div>
      )}

      {section === 'mitarbeiter' && (
        <>
          <div className="jp-kpis">
            <div className="jp-kpi">
              <span>Lohn- und Gehaltskosten</span>
              <strong>{fmtEuro(t.lohn_gesamt)}</strong>
              <small>
                inkl. {fmtEuro(t.lohn_nebenkosten)} Lohnnebenkosten ({fmtNum(draft.lohnnebenkosten_pct, 2)} %)
              </small>
            </div>
            <div className="jp-kpi">
              <span>Produktivstunden</span>
              <strong>{fmtNum(t.productive_hours_all, 1)} h</strong>
              <small>davon {fmtNum(t.productive_hours_areas, 1)} h auf Arbeitsbereiche verteilt</small>
            </div>
            <div className="jp-kpi">
              <span>Mitarbeiter</span>
              <strong>{draft.mitarbeiter.length}</strong>
              <small>aktive Beschäftigte im Planungszeitraum</small>
            </div>
          </div>

          <div className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Lohn- und Gehaltskosten</h3>
                <p>
                  Vergütung je Mitarbeiter (Lohn = Stundenlohn, Gehalt = Monatsgehalt), Beschäftigungszeitraum,
                  Produktivstunden und Verteilung auf die Arbeitsbereiche.
                </p>
              </div>
              <div className="jp-head-actions">
                <button type="button" className="btn btn-sm btn-primary" onClick={importEmployees}>
                  <Users size={15} /> Mitarbeiter übernehmen
                </button>
              </div>
            </div>

            {draft.mitarbeiter.length === 0 ? (
              <EmptyState
                icon={Users}
                title="Noch keine Mitarbeiter in der Planung"
                text="Übernimm aktive Mitarbeiter aus der Mitarbeiterverwaltung. Lohn oder Gehalt sowie Wochenstunden werden aus den hinterlegten Stammdaten vorbelegt und können hier angepasst werden."
                action={
                  <button type="button" className="btn btn-primary" onClick={importEmployees}>
                    <Users size={16} /> Mitarbeiter übernehmen
                  </button>
                }
              />
            ) : (
              <>
                <div className="table-wrap">
                  <table className="table jp-table">
                    <thead>
                      <tr>
                        <th>Mitarbeiter</th>
                        <th>Vergütung</th>
                        <th>Betrag</th>
                        <th>Beschäftigt von</th>
                        <th>Beschäftigt bis</th>
                        <th className="num">Produktivstunden/Jahr</th>
                        <th>Verteilung auf Arbeitsbereiche</th>
                        <th className="num">Kosten/Jahr</th>
                        <th className="actions-col" />
                      </tr>
                    </thead>
                    <tbody>
                      {draft.mitarbeiter.map((e, idx) => {
                        const ec = calc.employees[idx];
                        const split = e.area_split || {};
                        return (
                          <tr key={e._key}>
                            <td>
                              <strong>{e.name}</strong>
                              {e.user_id !== null && e.user_id !== undefined && (
                                <div className="jp-cell-sub">aus Mitarbeiterverwaltung</div>
                              )}
                            </td>
                            <td>
                              <select
                                className="jp-select"
                                value={e.pay_type}
                                onChange={(ev) =>
                                  patchRow('mitarbeiter', e._key, { pay_type: ev.target.value })
                                }
                              >
                                <option value="">– keine Angabe –</option>
                                <option value="lohn">Lohn (Stundenlohn)</option>
                                <option value="gehalt">Gehalt (Monatsgehalt)</option>
                              </select>
                            </td>
                            <td>
                              <div className="jp-inline">
                                <input
                                  type="number"
                                  className="jp-input jp-input-num"
                                  min="0.01"
                                  step="0.01"
                                  value={e.pay_amount}
                                  onChange={(ev) =>
                                    patchRow('mitarbeiter', e._key, { pay_amount: ev.target.value })
                                  }
                                  disabled={!e.pay_type}
                                  placeholder={e.pay_type === 'gehalt' ? '€/Monat' : '€/Std.'}
                                />
                                <span className="jp-unit">{e.pay_type === 'gehalt' ? '€/Monat' : e.pay_type === 'lohn' ? '€/Std.' : ''}</span>
                              </div>
                            </td>
                            <td>
                              <input
                                type="date"
                                className="jp-input jp-input-date"
                                value={e.employed_from}
                                onChange={(ev) =>
                                  patchRow('mitarbeiter', e._key, { employed_from: ev.target.value })
                                }
                                title="Leer = ab Planungsbeginn"
                              />
                            </td>
                            <td>
                              <input
                                type="date"
                                className="jp-input jp-input-date"
                                value={e.employed_to}
                                onChange={(ev) =>
                                  patchRow('mitarbeiter', e._key, { employed_to: ev.target.value })
                                }
                                title="Leer = bis Planungsende"
                              />
                            </td>
                            <td className="num">
                              <input
                                type="number"
                                className="jp-input jp-input-num jp-right"
                                min="0"
                                step="0.5"
                                value={e.productive_hours}
                                onChange={(ev) =>
                                  patchRow('mitarbeiter', e._key, { productive_hours: ev.target.value })
                                }
                              />
                            </td>
                            <td>
                              {draft.bereiche.length === 0 ? (
                                <span className="jp-cell-sub">Keine Arbeitsbereiche – 100 % Verwaltung</span>
                              ) : (
                                <div className="jp-splits">
                                  {draft.bereiche.map((b) => (
                                    <div key={b.bereich_id} className="jp-split-row">
                                      <span title={b.name}>{b.name}</span>
                                      <input
                                        type="number"
                                        className="jp-input jp-input-pct"
                                        min="0"
                                        max="100"
                                        step="0.01"
                                        value={split[String(b.bereich_id)] ?? ''}
                                        placeholder="0"
                                        onChange={(ev) =>
                                          setEmployeeSplit(e._key, b.bereich_id, ev.target.value)
                                        }
                                      />
                                      <span className="jp-unit">%</span>
                                    </div>
                                  ))}
                                  <div className="jp-split-rest">
                                    Verwaltung: {fmtNum(ec?.verwaltung_pct ?? 0, 2)} %
                                  </div>
                                </div>
                              )}
                            </td>
                            <td className="num nowrap">
                              <strong>{fmtEuro(ec?.lohn_gesamt ?? 0)}</strong>
                              {ec && ec.lohn_nebenkosten > 0 && (
                                <div className="jp-cell-sub">
                                  inkl. {fmtEuro(ec.lohn_nebenkosten)} LN
                                </div>
                              )}
                            </td>
                            <td className="actions-col">
                              <button
                                type="button"
                                className="icon-btn icon-btn-danger"
                                title="Mitarbeiter aus Planung entfernen"
                                onClick={() => removeRow('mitarbeiter', e._key)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="jp-total-row">
                        <td colSpan={7}>Summe</td>
                        <td className="num nowrap">{fmtEuro(t.lohn_gesamt)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="jp-hint">
                  <strong>Verteilung:</strong> Der eingetragene Prozentsatz ordnet die Kosten und Produktivstunden des
                  Mitarbeiters dem jeweiligen Arbeitsbereich als Einzelkosten zu. Der Rest (Verwaltung) wird über die
                  Umlage der Verwaltung auf die Arbeitsbereiche verteilt. Beschäftigungszeiträume außerhalb des
                  Planungszeitraums werden anteilig berücksichtigt (Gehalt tageweise je Monat, Lohn über die
                  Produktivstunden).
                </p>

                <h4 className="jp-subtitle">Monatliche Lohn- und Gehaltskosten (ohne Lohnnebenkosten)</h4>
                <div className="table-wrap">
                  <table className="table jp-table jp-month-table">
                    <thead>
                      <tr>
                        <th>Mitarbeiter</th>
                        {months.map((mo) => (
                          <th key={mo.key} className="num">
                            {JP_MONTHS[mo.month - 1]} {String(mo.year).slice(2)}
                          </th>
                        ))}
                        <th className="num">Gesamt</th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.mitarbeiter.map((e, idx) => {
                        const ec = calc.employees[idx];
                        return (
                          <tr key={e._key}>
                            <td className="nowrap">{e.name}</td>
                            {months.map((mo, mi) => (
                              <td key={mo.key} className="num nowrap">
                                {ec && ec.monthly[mi] > 0 ? fmtEuro(ec.monthly[mi]) : '–'}
                              </td>
                            ))}
                            <td className="num nowrap">
                              <strong>{fmtEuro(ec?.lohn_basis ?? 0)}</strong>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="jp-total-row">
                        <td>Summe</td>
                        {monthlyTotals.map((v, i) => (
                          <td key={months[i].key} className="num nowrap">
                            {fmtEuro(v)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.lohn_basis)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {section === 'geraete' && (
        <div className="card">
          <div className="card-head card-head-wrap">
            <div>
              <h3>Gerätekosten</h3>
              <p>
                Fixe Kosten je Jahr und variable Kosten je Einsatzstunde. Geräte ohne Arbeitsbereich werden der
                Verwaltung zugerechnet.
              </p>
            </div>
            <div className="jp-head-actions">
              <button type="button" className="btn btn-sm btn-ghost" onClick={importDevices}>
                <Wrench size={15} /> Geräte übernehmen
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  addRow('geraete', {
                    device_id: null,
                    name: '',
                    bereich_id: '',
                    hours_year: '0',
                    fixed_cost: '0',
                    variable_rate: '0',
                  })
                }
              >
                <Plus size={15} /> Zeile hinzufügen
              </button>
            </div>
          </div>

          {draft.geraete.length === 0 ? (
            <EmptyState
              icon={Wrench}
              title="Noch keine Gerätekosten"
              text="Übernimm Geräte aus der Geräteverwaltung (der Zeitwert €/h wird als variable Kosten je Stunde vorbelegt) oder füge eine eigene Zeile hinzu."
              action={
                <button type="button" className="btn btn-primary" onClick={importDevices}>
                  <Wrench size={16} /> Geräte übernehmen
                </button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table jp-table">
                <thead>
                  <tr>
                    <th>Bezeichnung</th>
                    <th>Arbeitsbereich</th>
                    <th className="num">Einsatzstunden/Jahr</th>
                    <th className="num">Fixe Kosten/Jahr</th>
                    <th className="num">Variable Kosten/Std.</th>
                    <th className="num">Gesamtkosten/Jahr</th>
                    <th className="actions-col" />
                  </tr>
                </thead>
                <tbody>
                  {draft.geraete.map((g, idx) => {
                    const gc = calc.devices[idx];
                    return (
                      <tr key={g._key}>
                        <td>
                          <input
                            className="jp-input"
                            value={g.name}
                            onChange={(ev) => patchRow('geraete', g._key, { name: ev.target.value })}
                            placeholder="z. B. Minibagger"
                          />
                          {g.device_id !== null && g.device_id !== undefined && (
                            <div className="jp-cell-sub">aus Geräteverwaltung</div>
                          )}
                        </td>
                        <td>
                          <select
                            className="jp-select"
                            value={g.bereich_id}
                            onChange={(ev) => patchRow('geraete', g._key, { bereich_id: ev.target.value })}
                          >
                            <option value="">– Verwaltung (Gemeinkosten) –</option>
                            {draft.bereiche.map((b) => (
                              <option key={b.bereich_id} value={b.bereich_id}>
                                {b.number ? `${b.number} · ` : ''}
                                {b.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="num">
                          <input
                            type="number"
                            className="jp-input jp-input-num jp-right"
                            min="0"
                            step="0.5"
                            value={g.hours_year}
                            onChange={(ev) => patchRow('geraete', g._key, { hours_year: ev.target.value })}
                          />
                        </td>
                        <td className="num">
                          <input
                            type="number"
                            className="jp-input jp-input-num jp-right"
                            min="0"
                            step="0.01"
                            value={g.fixed_cost}
                            onChange={(ev) => patchRow('geraete', g._key, { fixed_cost: ev.target.value })}
                          />
                        </td>
                        <td className="num">
                          <input
                            type="number"
                            className="jp-input jp-input-num jp-right"
                            min="0"
                            step="0.01"
                            value={g.variable_rate}
                            onChange={(ev) => patchRow('geraete', g._key, { variable_rate: ev.target.value })}
                          />
                        </td>
                        <td className="num nowrap">
                          <strong>{fmtEuro(gc?.total_cost ?? 0)}</strong>
                          {gc && gc.total_cost > 0 && (
                            <div className="jp-cell-sub">
                              fix {fmtEuro(gc.fixed_cost)} · var {fmtEuro(gc.variable_cost)}
                            </div>
                          )}
                        </td>
                        <td className="actions-col">
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Gerät entfernen"
                            onClick={() => removeRow('geraete', g._key)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="jp-total-row">
                    <td colSpan={5}>Summe Gerätekosten</td>
                    <td className="num nowrap">{fmtEuro(t.geraete)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="jp-hint">
            Gerätekosten mit Arbeitsbereich zählen als Einzelkosten Geräte des Arbeitsbereichs. Nicht zugeordnete
            Gerätekosten (Verwaltung) werden über die Umlage der Verwaltung als Allgemeine Geschäftskosten verteilt.
          </p>
        </div>
      )}

      {section === 'einzelkosten' && (
        <div className="card">
          <div className="card-head card-head-wrap">
            <div>
              <h3>Sonstige Einzelkosten</h3>
              <p>
                Material, Pflanzen, Fremdleistungen und sonstige direkte Kosten je Arbeitsbereich (Jahreswerte). Ohne
                Arbeitsbereich werden sie der Verwaltung zugerechnet.
              </p>
            </div>
            <div className="jp-head-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  addRow('einzelkosten', {
                    category: 'material',
                    description: '',
                    amount_year: '',
                    bereich_id: '',
                  })
                }
              >
                <Plus size={15} /> Zeile hinzufügen
              </button>
            </div>
          </div>
          {draft.einzelkosten.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="Noch keine sonstigen Einzelkosten"
              text="Erfasse geplante Material-, Pflanzen-, Fremdleistungs- oder sonstige Einzelkosten als Jahresbetrag und ordne sie einem Arbeitsbereich zu."
              action={
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    addRow('einzelkosten', {
                      category: 'material',
                      description: '',
                      amount_year: '',
                      bereich_id: '',
                    })
                  }
                >
                  <Plus size={16} /> Zeile hinzufügen
                </button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table jp-table">
                <thead>
                  <tr>
                    <th>Kostenart</th>
                    <th>Bezeichnung</th>
                    <th>Arbeitsbereich</th>
                    <th className="num">Betrag/Jahr</th>
                    <th className="actions-col" />
                  </tr>
                </thead>
                <tbody>
                  {draft.einzelkosten.map((dc) => (
                    <tr key={dc._key}>
                      <td>
                        <select
                          className="jp-select"
                          value={dc.category}
                          onChange={(ev) => patchRow('einzelkosten', dc._key, { category: ev.target.value })}
                        >
                          {JP_DIRECT_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {JP_DIRECT_CATEGORY_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <input
                          className="jp-input"
                          value={dc.description}
                          onChange={(ev) => patchRow('einzelkosten', dc._key, { description: ev.target.value })}
                          placeholder="z. B. Pflastersteine, Sommerblumen"
                        />
                      </td>
                      <td>
                        <select
                          className="jp-select"
                          value={dc.bereich_id}
                          onChange={(ev) => patchRow('einzelkosten', dc._key, { bereich_id: ev.target.value })}
                        >
                          <option value="">– Verwaltung (Gemeinkosten) –</option>
                          {draft.bereiche.map((b) => (
                            <option key={b.bereich_id} value={b.bereich_id}>
                              {b.number ? `${b.number} · ` : ''}
                              {b.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="jp-input jp-input-num jp-right"
                          min="0"
                          step="0.01"
                          value={dc.amount_year}
                          onChange={(ev) => patchRow('einzelkosten', dc._key, { amount_year: ev.target.value })}
                          placeholder="0,00"
                        />
                      </td>
                      <td className="actions-col">
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Zeile entfernen"
                          onClick={() => removeRow('einzelkosten', dc._key)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="jp-total-row">
                    <td colSpan={3}>Summe sonstige Einzelkosten</td>
                    <td className="num nowrap">{fmtEuro(t.einzelkosten_summe)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="jp-hint">
            Diese Kosten zählen als Einzelkosten der Teilleistungen des jeweiligen Arbeitsbereichs. Nicht zugeordnete
            Beträge werden der Verwaltung zugerechnet und über die Umlage verteilt.
          </p>
        </div>
      )}

      {section === 'gemeinkosten' && (
        <div className="card">
          <div className="card-head card-head-wrap">
            <div>
              <h3>Gemeinkosten</h3>
              <p>
                Allgemeine Geschäftskosten (AGK, Fixkosten) und Baustellengemeinkosten (BGK) als Jahreswerte. AGK und
                nicht zugeordnete BGK werden über die Umlage bzw. Produktivstunden verteilt.
              </p>
            </div>
            <div className="jp-head-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() =>
                  addRow('gemeinkosten', {
                    kind: 'agk',
                    description: '',
                    amount_year: '',
                    bereich_id: '',
                  })
                }
              >
                <Plus size={15} /> Zeile hinzufügen
              </button>
            </div>
          </div>
          {draft.gemeinkosten.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Noch keine Gemeinkosten"
              text="Erfasse geplante Gemeinkosten wie Miete, Verwaltung, Versicherungen (AGK) oder Baustelleneinrichtung, Fahrzeuge und Auslösen (BGK)."
              action={
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() =>
                    addRow('gemeinkosten', {
                      kind: 'agk',
                      description: '',
                      amount_year: '',
                      bereich_id: '',
                    })
                  }
                >
                  <Plus size={16} /> Zeile hinzufügen
                </button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table jp-table">
                <thead>
                  <tr>
                    <th>Art</th>
                    <th>Bezeichnung</th>
                    <th>Arbeitsbereich</th>
                    <th className="num">Betrag/Jahr</th>
                    <th className="actions-col" />
                  </tr>
                </thead>
                <tbody>
                  {draft.gemeinkosten.map((oh) => (
                    <tr key={oh._key}>
                      <td>
                        <select
                          className="jp-select"
                          value={oh.kind}
                          onChange={(ev) =>
                            patchRow('gemeinkosten', oh._key, {
                              kind: ev.target.value,
                              bereich_id: ev.target.value === 'agk' ? '' : oh.bereich_id,
                            })
                          }
                        >
                          <option value="agk">AGK (Allgemeine Geschäftskosten)</option>
                          <option value="bgk">BGK (Baustellengemeinkosten)</option>
                        </select>
                      </td>
                      <td>
                        <input
                          className="jp-input"
                          value={oh.description}
                          onChange={(ev) => patchRow('gemeinkosten', oh._key, { description: ev.target.value })}
                          placeholder="z. B. Miete, Büro, Versicherungen"
                        />
                      </td>
                      <td>
                        {oh.kind === 'bgk' ? (
                          <select
                            className="jp-select"
                            value={oh.bereich_id}
                            onChange={(ev) => patchRow('gemeinkosten', oh._key, { bereich_id: ev.target.value })}
                          >
                            <option value="">– allgemein (nach Produktivstunden) –</option>
                            {draft.bereiche.map((b) => (
                              <option key={b.bereich_id} value={b.bereich_id}>
                                {b.number ? `${b.number} · ` : ''}
                                {b.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="jp-cell-sub">– Umlage auf Arbeitsbereiche –</span>
                        )}
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="jp-input jp-input-num jp-right"
                          min="0"
                          step="0.01"
                          value={oh.amount_year}
                          onChange={(ev) => patchRow('gemeinkosten', oh._key, { amount_year: ev.target.value })}
                          placeholder="0,00"
                        />
                      </td>
                      <td className="actions-col">
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Zeile entfernen"
                          onClick={() => removeRow('gemeinkosten', oh._key)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="jp-total-row">
                    <td colSpan={3}>
                      Summe Gemeinkosten (AGK {fmtEuro(t.agk_zeilen)} · BGK allgemein {fmtEuro(t.bgk_allgemein)})
                    </td>
                    <td className="num nowrap">{fmtEuro(t.agk_zeilen + t.bgk_allgemein + t.bgk_direkt)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          <p className="jp-hint">
            <strong>AGK</strong> werden zusammen mit den Verwaltungskosten (nicht zugeordnete Mitarbeiter-, Geräte- und
            Einzelkosten) nach der Umlage der Verwaltung auf die Arbeitsbereiche verteilt. <strong>BGK</strong> mit
            Arbeitsbereich zählen direkt beim Arbeitsbereich; allgemeine BGK werden nach dem Anteil der
            Produktivstunden verteilt.
          </p>
        </div>
      )}

      {section === 'bereiche' && (
        <div className="card">
          <div className="card-head card-head-wrap">
            <div>
              <h3>Arbeitsbereiche &amp; Umsatz</h3>
              <p>
                Arbeitsbereiche dieser Planung, Verteilungsschlüssel für die Verwaltungskosten (Umlage in %) und
                geplanter Umsatz je Arbeitsbereich.
              </p>
            </div>
            <div className="jp-head-actions">
              <select
                className="jp-select jp-select-add"
                value=""
                onChange={(ev) => {
                  addPlanArea(ev.target.value);
                  ev.target.value = '';
                }}
                disabled={availableMasterAreas.length === 0}
                aria-label="Arbeitsbereich hinzufügen"
              >
                <option value="">
                  {availableMasterAreas.length === 0
                    ? 'Alle Arbeitsbereiche enthalten'
                    : 'Arbeitsbereich hinzufügen …'}
                </option>
                {availableMasterAreas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.number} · {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {draft.bereiche.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Keine Arbeitsbereiche in der Planung"
              text={
                arbeitsbereiche.length === 0
                  ? 'Lege zuerst im Reiter „Arbeitsbereiche“ einen Arbeitsbereich an.'
                  : 'Füge einen vorhandenen Arbeitsbereich hinzu, um Kosten und Umsatz zuzuordnen und Zuschlagssätze zu ermitteln.'
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table jp-table">
                <thead>
                  <tr>
                    <th>Nr.</th>
                    <th>Arbeitsbereich</th>
                    <th className="num">Umlage Verwaltung (%)</th>
                    <th className="num">Planumsatz/Jahr</th>
                    <th className="actions-col" />
                  </tr>
                </thead>
                <tbody>
                  {draft.bereiche.map((b) => (
                    <tr key={b._key}>
                      <td className="nowrap">{b.number || '–'}</td>
                      <td>
                        <strong>{b.name}</strong>
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="jp-input jp-input-num jp-right"
                          min="0"
                          max="100"
                          step="0.01"
                          value={b.umlage_pct}
                          onChange={(ev) => patchRow('bereiche', b._key, { umlage_pct: ev.target.value })}
                        />
                      </td>
                      <td className="num">
                        <input
                          type="number"
                          className="jp-input jp-input-num jp-right"
                          min="0"
                          step="0.01"
                          value={b.umsatz}
                          onChange={(ev) => patchRow('bereiche', b._key, { umsatz: ev.target.value })}
                          placeholder="0,00"
                        />
                      </td>
                      <td className="actions-col">
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Arbeitsbereich aus Planung entfernen"
                          onClick={() => removePlanArea(b.bereich_id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className={`jp-total-row ${Math.abs(umlageSum - 100) > 0.01 ? 'is-invalid' : ''}`}>
                    <td colSpan={2}>Summe Umlage Verwaltung</td>
                    <td className="num nowrap">{fmtNum(umlageSum, 2)} %</td>
                    <td className="num nowrap">{fmtEuro(t.umsatz)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
          {draft.bereiche.length > 0 && Math.abs(umlageSum - 100) > 0.01 && (
            <div className="jp-warn">
              Die Umlage der Verwaltung muss insgesamt 100 % ergeben (aktuell {fmtNum(umlageSum, 2)} %). Bitte die
              Prozentsätze anpassen, bevor du speicherst.
            </div>
          )}
          <p className="jp-hint">
            <strong>Umlage Verwaltung:</strong> Kosten, die keinem Arbeitsbereich zugeordnet sind (Verwaltung), sowie
            die AGK-Zeilen werden im Verhältnis der Umlage-Prozentsätze auf die Arbeitsbereiche verteilt. Der
            <strong> Planumsatz</strong> ist der erwartete Netto-Umsatz des Arbeitsbereichs im Planungszeitraum und
            Grundlage für Deckungsbeitrag, Gewinn und die DB-Kennzahlen.
          </p>
        </div>
      )}

      {section === 'auswertung' && (
        <>
          <div className="jp-kpis">
            <div className="jp-kpi">
              <span>Produktivstunden (Arbeitsbereiche)</span>
              <strong>{fmtNum(t.productive_hours_areas, 1)} h</strong>
              <small>gesamt geplant: {fmtNum(t.productive_hours_all, 1)} h</small>
            </div>
            <div className="jp-kpi">
              <span>Gesamtkosten</span>
              <strong>{fmtEuro(t.kosten_gesamt)}</strong>
              <small>Lohn/Gehalt, Geräte, Einzel- und Gemeinkosten</small>
            </div>
            <div className="jp-kpi">
              <span>Planumsatz</span>
              <strong>{fmtEuro(t.umsatz)}</strong>
              <small>Summe der Arbeitsbereiche</small>
            </div>
            <div className="jp-kpi">
              <span>Deckungsbeitrag</span>
              <strong>{fmtEuro(t.db)}</strong>
              <small>Umsatz − Herstellkosten</small>
            </div>
            <div className={`jp-kpi ${t.ergebnis < 0 ? 'is-neg' : ''}`}>
              <span>Gewinn / Verlust</span>
              <strong>{fmtEuro(t.ergebnis)}</strong>
              <small>Umsatz − Selbstkosten</small>
            </div>
            <div className="jp-kpi">
              <span>Verwaltungskosten (Umlage)</span>
              <strong>{fmtEuro(t.verwaltung_gesamt)}</strong>
              <small>nicht zugeordnete Kosten + AGK</small>
            </div>
          </div>

          {calc.areas.length === 0 ? (
            <div className="alert alert-info">
              Bitte im Bereich <strong>„Arbeitsbereiche &amp; Umsatz“</strong> mindestens einen Arbeitsbereich
              hinzufügen, um Zuschlagssätze und Kennzahlen je Arbeitsbereich zu ermitteln.
            </div>
          ) : (
            <>
              <div className="card">
                <div className="card-head card-head-wrap">
                  <div>
                    <h3>Planungsübersicht</h3>
                    <p>Kosten, Umsatz und Ergebnis je Arbeitsbereich im Planungszeitraum.</p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="table jp-table jp-eval-table">
                    <thead>
                      <tr>
                        <th>Position</th>
                        {calc.areas.map((a) => (
                          <th key={a.bereich_id} className="num">
                            {a.number ? `${a.number} · ` : ''}
                            {a.name}
                          </th>
                        ))}
                        <th className="num">Arbeitsbereiche gesamt</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>Produktive Stunden</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtNum(a.productive_hours, 1)} h
                          </td>
                        ))}
                        <td className="num nowrap">{fmtNum(t.productive_hours_areas, 1)} h</td>
                      </tr>
                      <tr>
                        <td>Lohn- und Gehaltskosten</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.lohn)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(calc.areas.reduce((s, a) => s + a.lohn, 0))}</td>
                      </tr>
                      <tr>
                        <td>Gerätekosten</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.geraet)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(calc.areas.reduce((s, a) => s + a.geraet, 0))}</td>
                      </tr>
                      <tr>
                        <td>Material</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.material)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(calc.areas.reduce((s, a) => s + a.material, 0))}</td>
                      </tr>
                      <tr>
                        <td>Pflanzen</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.pflanze)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(calc.areas.reduce((s, a) => s + a.pflanze, 0))}</td>
                      </tr>
                      <tr>
                        <td>Fremdleistungen</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.fremdunternehmer)}
                          </td>
                        ))}
                        <td className="num nowrap">
                          {fmtEuro(calc.areas.reduce((s, a) => s + a.fremdunternehmer, 0))}
                        </td>
                      </tr>
                      <tr>
                        <td>Sonstige Einzelkosten</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.sonstiges)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(calc.areas.reduce((s, a) => s + a.sonstiges, 0))}</td>
                      </tr>
                      <tr className="jp-sum-row">
                        <td>Summe Einzelkosten (EKT)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.ekt)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.ekt)}</td>
                      </tr>
                      <tr>
                        <td>Baustellengemeinkosten (BGK)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.bgk)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.bgk)}</td>
                      </tr>
                      <tr className="jp-sum-row">
                        <td>Herstellkosten (HK)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.hk)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.hk)}</td>
                      </tr>
                      <tr>
                        <td>Allgemeine Geschäftskosten (AGK)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.agk)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.agk)}</td>
                      </tr>
                      <tr className="jp-sum-row">
                        <td>Selbstkosten (SK)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.sk)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.sk)}</td>
                      </tr>
                      <tr>
                        <td>Planumsatz</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.umsatz)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.umsatz)}</td>
                      </tr>
                      <tr className="jp-sum-row">
                        <td>Deckungsbeitrag (DB)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {fmtEuro(a.db)}
                          </td>
                        ))}
                        <td className="num nowrap">{fmtEuro(t.db)}</td>
                      </tr>
                      <tr className={`jp-sum-row ${t.ergebnis < 0 ? 'is-neg' : ''}`}>
                        <td>Gewinn / Verlust</td>
                        {calc.areas.map((a) => (
                          <td
                            key={a.bereich_id}
                            className={`num nowrap ${a.ergebnis < 0 ? 'is-neg' : ''}`}
                          >
                            {fmtEuro(a.ergebnis)}
                          </td>
                        ))}
                        <td className={`num nowrap ${t.ergebnis < 0 ? 'is-neg' : ''}`}>{fmtEuro(t.ergebnis)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card">
                <div className="card-head card-head-wrap">
                  <div>
                    <h3>Zuschlagssätze &amp; Kennzahlen</h3>
                    <p>
                      Ermittelte Zuschlagssätze (in % der Einzelkosten), Fixkostenanteil und Deckungsbeitrags-Kennzahlen
                      je Arbeitsbereich – als Grundlage für die Zuschlagskalkulation.
                    </p>
                  </div>
                </div>
                <div className="table-wrap">
                  <table className="table jp-table jp-eval-table">
                    <thead>
                      <tr>
                        <th>Kennzahl</th>
                        {calc.areas.map((a) => (
                          <th key={a.bereich_id} className="num">
                            {a.number ? `${a.number} · ` : ''}
                            {a.name}
                          </th>
                        ))}
                        <th className="num">Gesamt</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>BGK in % der Einzelkosten</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {pctText(a.bgk_pct)}
                          </td>
                        ))}
                        <td className="num nowrap">{pctText(t.ekt > 0 ? jpRound2((t.bgk / t.ekt) * 100) : null)}</td>
                      </tr>
                      <tr>
                        <td>AGK in % der Einzelkosten</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {pctText(a.agk_pct)}
                          </td>
                        ))}
                        <td className="num nowrap">{pctText(t.ekt > 0 ? jpRound2((t.agk / t.ekt) * 100) : null)}</td>
                      </tr>
                      <tr>
                        <td>WuG in % der Einzelkosten</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {pctText(a.wug_pct)}
                          </td>
                        ))}
                        <td className="num nowrap">{pctText(t.ekt > 0 ? jpRound2((t.ergebnis / t.ekt) * 100) : null)}</td>
                      </tr>
                      <tr>
                        <td>Fixkosten (AGK) in % vom Umsatz</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {pctText(a.fixkosten_pct_umsatz)}
                          </td>
                        ))}
                        <td className="num nowrap">{pctText(t.umsatz > 0 ? jpRound2((t.agk / t.umsatz) * 100) : null)}</td>
                      </tr>
                      <tr>
                        <td>Soll-DB je Stunde</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {euroOrDash(a.soll_db_std)}
                          </td>
                        ))}
                        <td className="num nowrap">
                          {euroOrDash(t.productive_hours_areas > 0 ? jpRound2(t.agk / t.productive_hours_areas) : null)}
                        </td>
                      </tr>
                      <tr>
                        <td>Ziel-DB je Stunde</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {euroOrDash(a.ziel_db_std)}
                          </td>
                        ))}
                        <td className="num nowrap">
                          {euroOrDash(
                            t.productive_hours_areas > 0
                              ? jpRound2((t.agk + t.ergebnis) / t.productive_hours_areas)
                              : null
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td>Umsatz je Stunde</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {euroOrDash(a.umsatz_pro_stunde)}
                          </td>
                        ))}
                        <td className="num nowrap">
                          {euroOrDash(
                            t.productive_hours_areas > 0 ? jpRound2(t.umsatz / t.productive_hours_areas) : null
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td>Einzelkosten je Stunde</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {euroOrDash(a.ekt_pro_stunde)}
                          </td>
                        ))}
                        <td className="num nowrap">
                          {euroOrDash(
                            t.productive_hours_areas > 0 ? jpRound2(t.ekt / t.productive_hours_areas) : null
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td>DB-Quote (DB in % vom Umsatz)</td>
                        {calc.areas.map((a) => (
                          <td key={a.bereich_id} className="num nowrap">
                            {pctText(a.db_quote)}
                          </td>
                        ))}
                        <td className="num nowrap">{pctText(t.umsatz > 0 ? jpRound2((t.db / t.umsatz) * 100) : null)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p className="jp-hint">
                  <strong>BGK/AGK:</strong> Zuschläge auf die Einzelkosten des Arbeitsbereichs. <strong>WuG:</strong>{' '}
                  geplanter Gewinn/Verlust in % der Einzelkosten. <strong>Soll-DB je Stunde</strong> = AGK ÷
                  Produktivstunden (Deckung aller fixen Kosten); <strong>Ziel-DB je Stunde</strong> = (AGK +
                  geplanter Gewinn) ÷ Produktivstunden. Werte ohne Planumsatz ergeben keine Umsatz-/DB-Kennzahlen („–“).
                </p>
              </div>
            </>
          )}

          <div className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Kostenübersicht</h3>
                <p>Gesamtunternehmen inkl. Verwaltung – Jahreswerte ohne Umsatzsteuer.</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="table jp-table jp-cost-table">
                <tbody>
                  <tr>
                    <td>Lohn- und Gehaltskosten (Basis)</td>
                    <td className="num nowrap">{fmtEuro(t.lohn_basis)}</td>
                  </tr>
                  <tr>
                    <td>Lohnnebenkosten ({fmtNum(draft.lohnnebenkosten_pct, 2)} %)</td>
                    <td className="num nowrap">{fmtEuro(t.lohn_nebenkosten)}</td>
                  </tr>
                  <tr className="jp-sum-row">
                    <td>Personalaufwand gesamt</td>
                    <td className="num nowrap">{fmtEuro(t.lohn_gesamt)}</td>
                  </tr>
                  <tr>
                    <td>Gerätekosten</td>
                    <td className="num nowrap">{fmtEuro(t.geraete)}</td>
                  </tr>
                  <tr>
                    <td>Sonstige Einzelkosten</td>
                    <td className="num nowrap">{fmtEuro(t.einzelkosten_summe)}</td>
                  </tr>
                  <tr>
                    <td>Baustellengemeinkosten (BGK)</td>
                    <td className="num nowrap">{fmtEuro(t.bgk_allgemein + t.bgk_direkt)}</td>
                  </tr>
                  <tr>
                    <td>Allgemeine Geschäftskosten (AGK-Zeilen)</td>
                    <td className="num nowrap">{fmtEuro(t.agk_zeilen)}</td>
                  </tr>
                  <tr className="jp-total-row">
                    <td>Gesamtkosten</td>
                    <td className="num nowrap">{fmtEuro(t.kosten_gesamt)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="jp-hint">
              In den Verwaltungskosten ({fmtEuro(t.verwaltung_gesamt)}) sind nicht zugeordnete Personalkosten (
              {fmtEuro(t.verwaltung_lohn)}), Gerätekosten ({fmtEuro(t.verwaltung_geraete)}), sonstige Einzelkosten (
              {fmtEuro(t.verwaltung_einzelkosten)}) und AGK-Zeilen ({fmtEuro(t.agk_zeilen)}) enthalten. Sie werden über
              die Umlage der Verwaltung auf die Arbeitsbereiche verteilt.
            </p>
          </div>
        </>
      )}

      {leaveConfirm && (
        <ConfirmDialog
          title="Ungespeicherte Änderungen"
          confirmLabel="Verwerfen und zurück"
          cancelLabel="Weiter bearbeiten"
          onCancel={() => setLeaveConfirm(false)}
          onConfirm={closePlan}
        >
          <p>Die Jahresplanung enthält noch nicht gespeicherte Änderungen. Möchtest du sie verwerfen und zur Übersicht zurückkehren?</p>
        </ConfirmDialog>
      )}

      {deleting && (
        <ConfirmDialog
          title="Jahresplanung löschen?"
          confirmLabel="Jahresplanung löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Möchtest du die Jahresplanung <strong>{deleting.title}</strong> wirklich löschen? Alle erfassten
            Mitarbeiter-, Geräte- und Kostenwerte dieser Planung werden entfernt.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
