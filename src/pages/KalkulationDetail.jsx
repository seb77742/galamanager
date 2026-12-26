import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Pencil,
  Plus,
  Trash2,
  RefreshCw,
  Building2,
  MapPin,
  Calendar,
  FileText,
  Download,
  LoaderCircle,
  FolderOpen,
  Check,
  Calculator,
  Upload,
  ListTree,
} from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum, fmtTimestampDate } from '../lib/format.js';
import { KALK_CATEGORIES, KALK_CATEGORY_MAP, KALK_DOCS, KALK_UNITS, customerAddress } from '../lib/kalkulation.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

const LV_KINDS = [
  ['los', 'Los'],
  ['titel', 'Titel'],
  ['untertitel', 'Untertitel'],
];
const LV_KIND_LABEL = { los: 'Los', titel: 'Titel', untertitel: 'Untertitel' };
const LV_KIND_TONE = { los: 'blue', titel: 'green', untertitel: 'amber' };

const POSITION_TYPES = [
  ['normal', 'Normalposition', 'gray'],
  ['bedarf', 'Bedarfs-/Eventualposition', 'amber'],
  ['wahl', 'Wahl-/Alternativposition', 'blue'],
  ['zulage', 'Zulageposition', 'green'],
];
const POSITION_TYPE_MAP = Object.fromEntries(POSITION_TYPES.map(([value, label, tone]) => [value, { label, tone }]));
const LV_UNITS = [...new Set([...KALK_UNITS, 'm³', 'lfm', 'kg', 't', 'l', 'Sack', 'Palette', 'Stück'])];

const GAEB_MAX_BYTES = 10 * 1024 * 1024;
const GAEB_EXTENSIONS = [
  'x81', 'x82', 'x83', 'x84', 'x85', 'x86', 'x87', 'x88', 'x89', 'xml',
  'd81', 'd82', 'd83', 'd84', 'd85', 'd86', 'd87', 'd88', 'd89',
  'p81', 'p82', 'p83', 'p84', 'p85', 'p86', 'p87', 'p88', 'p89',
];
const GAEB_ACCEPT =
  '.xml,' +
  [81, 82, 83, 84, 85, 86, 87, 88, 89].flatMap((n) => [`.x${n}`, `.d${n}`, `.p${n}`]).join(',') +
  ',text/xml,application/xml';

function CategoryBadge({ category }) {
  const c = KALK_CATEGORY_MAP[category] || { label: category || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${c.tone}`}>
      <span className="badge-dot" />
      {c.label}
    </span>
  );
}

function PositionTypeBadge({ type }) {
  const pt = POSITION_TYPE_MAP[type] || POSITION_TYPE_MAP.normal;
  return (
    <span className={`badge badge-${pt.tone}`}>
      <span className="badge-dot" />
      {pt.label}
    </span>
  );
}

function flattenTree(nodes, depth = 0, out = []) {
  for (const node of nodes || []) {
    out.push({ ...node, depth });
    flattenTree(node.children || [], depth + 1, out);
  }
  return out;
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

// --- Grunddaten der Vorkalkulation bearbeiten ---

function KalkulationHeaderModal({ kalkulation, customers, onClose, onSaved }) {
  const toast = useToast();
  const [customerId, setCustomerId] = useState(() => {
    const match = customers.find(
      (c) => c.name.trim().toLowerCase() === String(kalkulation.client_name || '').trim().toLowerCase()
    );
    return match ? String(match.id) : '';
  });
  const [form, setForm] = useState({
    title: kalkulation.title || '',
    client_name: kalkulation.client_name || '',
    client_address: kalkulation.client_address || '',
    site_address: kalkulation.site_address || '',
    description: kalkulation.description || '',
    note: kalkulation.note || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function onPickCustomer(e) {
    const value = e.target.value;
    setCustomerId(value);
    const c = customers.find((x) => String(x.id) === value);
    if (!c) return;
    setForm((f) => ({ ...f, client_name: c.name, client_address: customerAddress(c) }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung angeben.');
    setBusy(true);
    try {
      await api(`/kalkulation/${kalkulation.id}`, { method: 'PUT', body: form });
      toast('Grunddaten wurden gespeichert.');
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
      title="Vorkalkulation bearbeiten"
      subtitle={kalkulation.kalkulation_number}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bezeichnung" required className="span-2">
            <input value={form.title} onChange={set('title')} required autoFocus />
          </Field>
          <Field
            label="Kunde wählen"
            hint={
              customers.length === 0
                ? 'Noch keine Kunden in den Adressen – Kundendaten können unten frei eingegeben werden.'
                : 'Aus dem Bereich Adressen (Kunden) – Name und Anschrift werden übernommen.'
            }
            className="span-2"
          >
            <select value={customerId} onChange={onPickCustomer} disabled={customers.length === 0}>
              <option value="">
                {customers.length === 0 ? 'Keine Kunden in den Adressen' : 'Kunde wählen (optional) …'}
              </option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.city ? ` · ${c.city}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kunde / Auftraggeber">
            <input value={form.client_name} onChange={set('client_name')} placeholder="z. B. Familie Müller" />
          </Field>
          <Field label="Baustellenadresse">
            <input value={form.site_address} onChange={set('site_address')} placeholder="Straße, PLZ Ort" />
          </Field>
          <Field label="Anschrift Kunde" hint="für PDF-Dokumente (Zeilenumbrüche bleiben erhalten)" className="span-2">
            <textarea rows={2} value={form.client_address} onChange={set('client_address')} />
          </Field>
          <Field label="Beschreibung" hint="optional" className="span-2">
            <textarea rows={2} value={form.description} onChange={set('description')} />
          </Field>
          <Field label="Hinweise" hint="optional – erscheint auf den PDF-Dokumenten" className="span-2">
            <textarea rows={2} value={form.note} onChange={set('note')} />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : 'Änderungen speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Zuschlagssätze der Vorkalkulation ---

function SurchargePanel({ kalk, onSaved }) {
  const toast = useToast();
  const [surcharges, setSurcharges] = useState(() =>
    Object.fromEntries(KALK_CATEGORIES.map((c) => [c.key, String(kalk[c.surchargeField] ?? 0)]))
  );
  const [vatRate, setVatRate] = useState(() => String(kalk.vat_rate ?? 19));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = {
        title: kalk.title,
        client_name: kalk.client_name || '',
        client_address: kalk.client_address || '',
        site_address: kalk.site_address || '',
        description: kalk.description || '',
        note: kalk.note || '',
        vat_rate: vatRate,
      };
      for (const c of KALK_CATEGORIES) body[c.surchargeField] = surcharges[c.key] ?? '';
      await api(`/kalkulation/${kalk.id}`, { method: 'PUT', body });
      toast('Zuschlagssätze wurden gespeichert.');
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card" onSubmit={save}>
      <div className="card-head">
        <div>
          <h3>Zuschlagskalkulation</h3>
          <p>Differenzierte Zuschlagssätze je Kostenart in Prozent auf die Einzelkosten.</p>
        </div>
      </div>
      <div className="kalk-surcharge-list">
        {KALK_CATEGORIES.map((c) => (
          <label key={c.key} className="kalk-surcharge-row">
            <span className="kalk-surcharge-name">
              <span className={`kalk-cat-dot tone-${c.tone}`} />
              {c.label}
            </span>
            <span className="kalk-surcharge-input">
              <input
                type="number"
                min="0"
                max="1000"
                step="0.1"
                value={surcharges[c.key] ?? ''}
                onChange={(e) => setSurcharges((s) => ({ ...s, [c.key]: e.target.value }))}
                aria-label={`Zuschlag ${c.label} in Prozent`}
              />
              <span>%</span>
            </span>
          </label>
        ))}
        <label className="kalk-surcharge-row kalk-vat-row">
          <span className="kalk-surcharge-name">Umsatzsteuer</span>
          <span className="kalk-surcharge-input">
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={vatRate}
              onChange={(e) => setVatRate(e.target.value)}
              aria-label="Umsatzsteuer in Prozent"
            />
            <span>%</span>
          </span>
        </label>
      </div>
      {error && <div className="alert alert-error kalk-panel-alert">{error}</div>}
      <div className="form-actions kalk-panel-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Speichern …' : 'Zuschlagssätze speichern'}
        </button>
      </div>
    </form>
  );
}

// --- Gliederungsebene (Los / Titel / Untertitel) anlegen / bearbeiten ---

function KalkTitleModal({ kalkulationId, title, defaultParentId = '', titles, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(title);
  const [form, setForm] = useState(() => ({
    title_no: title?.title_no || '',
    name: title?.name || '',
    kind: title?.kind || (defaultParentId ? 'untertitel' : 'titel'),
    parent_id: title ? title.parent_id ?? '' : defaultParentId || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const excluded = useMemo(() => {
    const ids = new Set();
    if (title) {
      ids.add(title.id);
      for (const node of flattenTree(title.children || [])) ids.add(node.id);
    }
    return ids;
  }, [title]);
  const parentOptions = useMemo(
    () => flattenTree(titles || []).filter((node) => !excluded.has(node.id)),
    [titles, excluded]
  );

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Titelbezeichnung angeben.');
    setBusy(true);
    try {
      const body = {
        title_no: form.title_no,
        name: form.name,
        kind: form.kind,
        parent_id: form.parent_id ? Number(form.parent_id) : null,
      };
      if (isEdit) {
        await api(`/kalkulation/${kalkulationId}/titles/${title.id}`, { method: 'PUT', body });
        toast('Titel wurde aktualisiert.');
      } else {
        await api(`/kalkulation/${kalkulationId}/titles`, { method: 'POST', body });
        toast('Titel wurde angelegt.');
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
      title={isEdit ? 'Titel bearbeiten' : form.parent_id ? 'Untertitel anlegen' : 'Neuer Titel'}
      subtitle="Gliederungsebene im Leistungsverzeichnis (Los / Titel / Untertitel)"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Nummer / OZ" hint="optional, z. B. 01 oder 01.02">
            <input value={form.title_no} onChange={set('title_no')} placeholder="z. B. 01" autoFocus />
          </Field>
          <Field label="Art" hint="GAEB-Gliederungsebene">
            <select value={form.kind} onChange={set('kind')}>
              {LV_KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Bezeichnung" required>
          <input value={form.name} onChange={set('name')} placeholder="z. B. Erdarbeiten" required />
        </Field>
        <Field
          label="Übergeordneter Titel"
          hint="Leer = oberste Ebene (z. B. Los oder Titel); Untertitel werden darunter eingeordnet."
        >
          <select value={form.parent_id} onChange={set('parent_id')}>
            <option value="">– oberste Ebene –</option>
            {parentOptions.map((node) => (
              <option key={node.id} value={node.id}>
                {'— '.repeat(node.depth)}
                {node.title_no ? `${node.title_no} ` : ''}
                {node.name}
              </option>
            ))}
          </select>
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Titel anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- LV-Position anlegen / bearbeiten ---

function KalkPositionModal({ kalkulationId, title, position, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(position);
  const [form, setForm] = useState(() => ({
    position_no: position?.position_no || '',
    short_text: position?.short_text || '',
    description: position?.description || '',
    quantity: position ? String(position.quantity) : '',
    unit: position?.unit || '',
    position_type: position?.position_type || 'normal',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.short_text.trim() && !form.description.trim()) {
      return setError('Bitte Kurz- oder Langtext angeben.');
    }
    const qty = form.quantity === '' ? 0 : Number(form.quantity);
    if (!Number.isFinite(qty) || qty < 0) return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    setBusy(true);
    try {
      const body = {
        position_no: form.position_no,
        short_text: form.short_text,
        description: form.description,
        quantity: qty,
        unit: form.unit,
        position_type: form.position_type,
      };
      if (isEdit) {
        await api(`/kalkulation/${kalkulationId}/positions/${position.id}`, { method: 'PUT', body });
        toast('Position wurde aktualisiert.');
      } else {
        await api(`/kalkulation/${kalkulationId}/positions`, { method: 'POST', body: { ...body, title_id: title.id } });
        toast('Position wurde angelegt.');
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
      title={isEdit ? 'Position bearbeiten' : 'Neue Position'}
      subtitle={`Titel ${title.title_no ? `${title.title_no} · ` : ''}${title.name}`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-3">
          <Field label="Pos. / OZ" hint="z. B. 01.02.0010">
            <input value={form.position_no} onChange={set('position_no')} placeholder="01.02.0010" autoFocus />
          </Field>
          <Field label="Menge">
            <input type="number" min="0" step="0.01" value={form.quantity} onChange={set('quantity')} placeholder="z. B. 250" />
          </Field>
          <Field label="Einheit">
            <input list="kalk-lv-units" value={form.unit} onChange={set('unit')} placeholder="z. B. m³" />
            <datalist id="kalk-lv-units">
              {LV_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Positionsart" hint="GAEB-Positionsart">
          <select value={form.position_type} onChange={set('position_type')}>
            {POSITION_TYPES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Kurztext" hint="optional – kurze Bezeichnung der Leistung (GAEB-Kurztext)">
          <input
            value={form.short_text}
            onChange={set('short_text')}
            placeholder="z. B. Oberboden abtragen"
          />
        </Field>
        <Field label="Langtext / Beschreibung" hint="Kurz- und/oder Langtext – mindestens eines angeben">
          <textarea
            rows={4}
            value={form.description}
            onChange={set('description')}
            placeholder="Ausführliche Leistungsbeschreibung (GAEB-Langtext)"
          />
        </Field>
        <p className="field-hint">
          Die Preise werden nicht hier eingetragen, sondern anschließend über <strong>Kalkulieren</strong> aus den
          Stammdaten (Lohn, Material, Gerät, Pflanze, Fremdunternehmer, Sonstiges) und den Zuschlagssätzen berechnet.
        </p>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Position anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- LV-Position mit Stammdaten kalkulieren (Bestandteile + Kalkulation) ---

const EMPTY_COMPONENT_FORM = {
  category: 'lohn',
  stammdaten_id: '',
  description: '',
  quantity: '1',
  unit: '',
  unit_cost: '',
};

function PositionCalcModal({ kalkulation, position, stammdaten, onClose, onChanged }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_COMPONENT_FORM);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingComp, setDeletingComp] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_COMPONENT_FORM);
    setError('');
  }

  function onChangeCategory(e) {
    const next = e.target.value;
    setForm((f) => {
      const st = f.stammdaten_id ? stammdaten.find((s) => String(s.id) === f.stammdaten_id) : null;
      return { ...f, category: next, stammdaten_id: st && st.category === next ? f.stammdaten_id : '' };
    });
  }

  function onPickStamm(e) {
    const value = e.target.value;
    const s = stammdaten.find((x) => String(x.id) === value);
    if (!s) {
      setForm((f) => ({ ...f, stammdaten_id: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      category: s.category,
      stammdaten_id: value,
      description: s.name,
      unit: s.unit,
      unit_cost: String(s.unit_price),
      quantity: f.quantity === '' ? '1' : f.quantity,
    }));
  }

  function startEdit(comp) {
    setEditingId(comp.id);
    setError('');
    setForm({
      category: comp.category,
      stammdaten_id: comp.stammdaten_id ? String(comp.stammdaten_id) : '',
      description: comp.description || '',
      quantity: String(comp.quantity ?? ''),
      unit: comp.unit || '',
      unit_cost: String(comp.unit_cost ?? ''),
    });
  }

  const catMeta = KALK_CATEGORY_MAP[form.category] || KALK_CATEGORIES[0];
  const pct = Number(kalkulation[catMeta.surchargeField]) || 0;
  const cost = Number(String(form.unit_cost).replace(',', '.'));
  const qty = Number(String(form.quantity).replace(',', '.'));
  const epSale = Number.isFinite(cost) ? Math.round(cost * (1 + pct / 100) * 10000) / 10000 : null;
  const baseCost = Number.isFinite(cost) && Number.isFinite(qty) ? Math.round(qty * cost * 100) / 100 : null;
  const netCost = epSale !== null && Number.isFinite(qty) ? Math.round(qty * epSale * 100) / 100 : null;
  const categoryStamm = stammdaten.filter((s) => s.category === form.category);

  async function submitComponent(e) {
    e.preventDefault();
    setError('');
    if (!form.description.trim()) return setError('Bitte eine Bezeichnung angeben.');
    if (!Number.isFinite(qty) || qty < 0) return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    if (!Number.isFinite(cost) || cost < 0) return setError('Bitte gültige Einzelkosten angeben (0 oder größer).');
    setBusy(true);
    try {
      const body = {
        category: form.category,
        stammdaten_id: form.stammdaten_id || null,
        description: form.description,
        quantity: form.quantity,
        unit: form.unit,
        unit_cost: form.unit_cost,
      };
      if (editingId) {
        await api(`/kalkulation/${kalkulation.id}/positions/${position.id}/components/${editingId}`, {
          method: 'PUT',
          body,
        });
        toast('Bestandteil wurde aktualisiert.');
      } else {
        await api(`/kalkulation/${kalkulation.id}/positions/${position.id}/components`, { method: 'POST', body });
        toast('Bestandteil wurde hinzugefügt.');
      }
      resetForm();
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteComponent() {
    if (!deletingComp) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/${kalkulation.id}/positions/${position.id}/components/${deletingComp.id}`, {
        method: 'DELETE',
      });
      toast('Bestandteil wurde entfernt.');
      if (editingId === deletingComp.id) resetForm();
      setDeletingComp(null);
      onChanged();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <>
      <Modal
        title={`Position kalkulieren${position.position_no ? ` · ${position.position_no}` : ''}`}
        subtitle={position.short_text || (position.description || '').split('\n')[0] || 'LV-Position'}
        onClose={busy || deleteBusy ? undefined : onClose}
        size="xl"
      >
        <div className="kalk-pos-head">
          {position.description && position.description !== position.short_text && (
            <p className="kalk-pos-desc">{position.description}</p>
          )}
          <div className="kalk-pos-facts">
            <span>
              Menge <strong>{fmtNum(position.quantity, 2)}</strong> {position.unit || ''}
            </span>
            <PositionTypeBadge type={position.position_type} />
            {position.calculated ? (
              <span className="badge badge-green">
                <span className="badge-dot" /> kalkuliert
              </span>
            ) : (
              <span className="badge badge-amber">
                <span className="badge-dot" /> noch nicht kalkuliert
              </span>
            )}
          </div>
          <div className="kalk-pos-stats">
            <div>
              <span>Einzelkosten</span>
              <strong>{fmtEuro(position.einzelkosten)}</strong>
            </div>
            <div>
              <span>Zuschläge</span>
              <strong>{fmtEuro(position.zuschlag)}</strong>
            </div>
            <div>
              <span>Netto (GP)</span>
              <strong>{fmtEuro(position.netto)}</strong>
            </div>
            <div>
              <span>EP netto</span>
              <strong>{position.calculated ? fmtEuroUnit(position.unit_price) : '–'}</strong>
              <span className="cell-sub">= Netto ÷ Menge (4 Stellen)</span>
            </div>
          </div>
        </div>

        <div className="kalk-comp-section">
          <h4>Kalkulationsbestandteile</h4>
          {position.components.length === 0 ? (
            <p className="field-hint kalk-comp-empty">
              Noch keine Bestandteile – die Position ist noch nicht kalkuliert. Füge unten Stammdaten (Lohn, Material,
              Gerät, Pflanze, Fremdunternehmer oder Sonstiges) hinzu.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table kalk-comp-table">
                <thead>
                  <tr>
                    <th>Kostenart</th>
                    <th>Bezeichnung</th>
                    <th className="num">Menge</th>
                    <th>Einheit</th>
                    <th className="num">EP Einzelkosten</th>
                    <th className="num">Zuschlag</th>
                    <th className="num">EP Verkauf</th>
                    <th className="num">Netto</th>
                    <th className="actions-col">Aktionen</th>
                  </tr>
                </thead>
                <tbody>
                  {position.components.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <CategoryBadge category={c.category} />
                      </td>
                      <td className="kalk-item-desc">{c.description}</td>
                      <td className="num nowrap">{fmtNum(c.quantity, 2)}</td>
                      <td>{c.unit || '–'}</td>
                      <td className="num nowrap">{fmtEuroUnit(c.unit_cost)}</td>
                      <td className="num nowrap">
                        {fmtNum(c.surcharge_pct, 2)} %
                        <span className="cell-sub kalk-cell-sub">{fmtEuro(c.surcharge_amount)}</span>
                      </td>
                      <td className="num nowrap">{fmtEuroUnit(c.unit_price)}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(c.net_price)}</strong>
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Bestandteil bearbeiten"
                            onClick={() => startEdit(c)}
                            disabled={busy}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Bestandteil entfernen"
                            onClick={() => {
                              setDeleteError('');
                              setDeletingComp(c);
                            }}
                            disabled={busy}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <form className="kalk-comp-form" onSubmit={submitComponent}>
          <h4>{editingId ? 'Bestandteil bearbeiten' : 'Bestandteil hinzufügen'}</h4>
          <p className="field-hint">
            Mengen gelten für die gesamte LV-Position (nicht je Einheit). Der Zuschlag der Kostenart ({fmtNum(pct, 2)} %)
            wird automatisch angewendet.
          </p>
          <div className="form-grid form-grid-2">
            <Field label="Kostenart" required>
              <select value={form.category} onChange={onChangeCategory} disabled={busy}>
                {KALK_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label} · Zuschlag {fmtNum(Number(kalkulation[c.surchargeField]) || 0, 2)} %
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Aus Stammdaten" hint="übernimmt Bezeichnung, Einheit und Preis – danach frei änderbar">
              <select value={form.stammdaten_id} onChange={onPickStamm} disabled={busy}>
                <option value="">– manuell / ohne Stammdaten –</option>
                {categoryStamm.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {fmtEuroUnit(s.unit_price)} / {s.unit}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Bezeichnung" required className="span-2">
              <input
                value={form.description}
                onChange={set('description')}
                placeholder="z. B. Facharbeiter GaLaBau oder Leistung"
                disabled={busy}
                required
              />
            </Field>
            <Field label="Menge (gesamt)" required>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.quantity}
                onChange={set('quantity')}
                disabled={busy}
                required
              />
            </Field>
            <Field label="Einheit" required>
              <input
                value={form.unit}
                onChange={set('unit')}
                list="kalk-comp-units"
                placeholder="z. B. h, m², Stück"
                disabled={busy}
              />
              <datalist id="kalk-comp-units">
                {LV_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </Field>
            <Field label="Einzelkosten (netto je Einheit)" required className="span-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.unit_cost}
                onChange={set('unit_cost')}
                placeholder="z. B. 32,00"
                disabled={busy}
                required
              />
            </Field>
          </div>
          {categoryStamm.length === 0 && (
            <p className="field-hint">
              Für die Kostenart „{catMeta.label}“ sind noch keine Stammdaten angelegt – die Position kann manuell
              erfasst werden oder{' '}
              <Link to="/kalkulation?tab=stammdaten" className="inline-link">
                Stammdaten pflegen
              </Link>
              .
            </p>
          )}
          <div className="kalk-item-preview">
            <div>
              <span>Zuschlag {catMeta.label}</span>
              <strong>{fmtNum(pct, 2)} %</strong>
            </div>
            <div>
              <span>Einzelkosten</span>
              <strong>{baseCost === null || !Number.isFinite(baseCost) ? '–' : fmtEuro(baseCost)}</strong>
            </div>
            <div>
              <span>EP Verkauf je Einheit</span>
              <strong>{epSale === null ? '–' : fmtEuroUnit(epSale)}</strong>
            </div>
            <div>
              <span>Verkaufspreis netto</span>
              <strong>{netCost === null || !Number.isFinite(netCost) ? '–' : fmtEuro(netCost)}</strong>
            </div>
          </div>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions kalk-comp-actions">
            {editingId && (
              <button type="button" className="btn btn-ghost" onClick={resetForm} disabled={busy}>
                Bearbeiten abbrechen
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Speichern …' : editingId ? 'Bestandteil speichern' : 'Bestandteil hinzufügen'}
            </button>
          </div>
        </form>

        <div className="form-actions kalk-comp-close">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy || deleteBusy}>
            Schließen
          </button>
        </div>
      </Modal>

      {deletingComp && (
        <ConfirmDialog
          title="Bestandteil entfernen?"
          confirmLabel="Bestandteil entfernen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingComp(null)}
          onConfirm={confirmDeleteComponent}
        >
          <p>
            Soll der Bestandteil <strong>„{deletingComp.description}“</strong> entfernt werden?
          </p>
          <p className="muted">Die Position wird danach neu kalkuliert.</p>
        </ConfirmDialog>
      )}
    </>
  );
}

// --- GAEB-Import (wie Projektdetails) ---

function KalkGaebImportModal({ kalkulation, existingTitles, existingPositions, onClose, onSaved }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState('append');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function onFile(e) {
    setError('');
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    if (!GAEB_EXTENSIONS.includes(ext)) {
      setError('Bitte eine GAEB-Datei (.x83/.x84 …, .d83/.d84 … oder .p83/.p84 …) wählen.');
      return;
    }
    if (f.size > GAEB_MAX_BYTES) {
      setError('Die Datei ist zu groß (max. 10 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setFile({ name: f.name || `lv.${ext}`, size: f.size, dataUrl: String(reader.result) });
    reader.onerror = () => setError('Die Datei konnte nicht gelesen werden.');
    reader.readAsDataURL(f);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!file) return setError('Bitte eine GAEB-Datei auswählen.');
    setBusy(true);
    try {
      const res = await api(`/kalkulation/${kalkulation.id}/import`, {
        method: 'POST',
        body: {
          filename: file.name,
          data_base64: file.dataUrl.split(',')[1] || '',
          mode,
        },
      });
      const imp = res.imported;
      toast(
        `GAEB importiert${imp.format ? ` (${imp.format})` : ''}: ${imp.titles} ${
          imp.titles === 1 ? 'Gliederungspunkt' : 'Gliederungspunkte'
        }, ${imp.positions} ${imp.positions === 1 ? 'Position' : 'Positionen'}.`
      );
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
      title="GAEB-Datei importieren"
      subtitle={`${kalkulation.kalkulation_number} · ${kalkulation.title}`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="field">
          <span className="field-label">GAEB-Datei</span>
          <div className="dn-pick">
            <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={16} /> Datei auswählen
            </button>
            <input ref={fileRef} hidden type="file" accept={GAEB_ACCEPT} onChange={onFile} />
          </div>
          <span className="field-hint">
            GAEB DA XML (.x83/.x84 …), GAEB 90 (.d83/.d84 …) und GAEB 2000 (.p83/.p84 …), max. 10 MB. Importiert
            Gliederungsebenen (Los / Titel / Untertitel) und Positionen (OZ, Kurz-/Langtext, Menge, Einheit,
            Positionsart) sowie Kopfdaten. Preise werden nicht übernommen – die Positionen werden anschließend mit den
            Stammdaten kalkuliert.
          </span>
          {file && (
            <div className="dn-existing">
              <FileText size={15} />
              <span>
                {file.name} · {fmtSize(file.size)}
              </span>
              <button type="button" className="link-btn" onClick={() => setFile(null)} disabled={busy}>
                Entfernen
              </button>
            </div>
          )}
        </div>

        {existingTitles > 0 && (
          <Field
            label="Vorhandenes Leistungsverzeichnis"
            hint={
              mode === 'replace'
                ? `Achtung: Alle ${existingTitles} Gliederungspunkte und ${existingPositions} Positionen (inkl. Kalkulationsbestandteile) werden gelöscht und durch die GAEB-Datei ersetzt; Kopfdaten werden übernommen.`
                : 'Die Titel aus der GAEB-Datei werden hinten angefügt; bestehende Titel, Positionen und Kopfdaten bleiben erhalten (fehlende Kopfdaten werden ergänzt).'
            }
          >
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="append">Anhängen (bestehendes LV bleibt erhalten)</option>
              <option value="replace">Ersetzen (bestehendes LV &amp; Bestandteile löschen)</option>
            </select>
          </Field>
        )}

        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !file}>
            {busy ? 'Wird importiert …' : 'LV importieren'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- GAEB-Export (X84 mit Preisen / X83 ohne Preise) ---

function KalkGaebExportModal({ kalkulation, onClose }) {
  const toast = useToast();
  const [format, setFormat] = useState('x84');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch(`/api/kalkulation/${kalkulation.id}/gaeb-export?format=${encodeURIComponent(format)}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        let msg = `GAEB-Export fehlgeschlagen (${res.status}).`;
        try {
          const d = await res.json();
          if (d?.error) msg = d.error;
        } catch {
          // keine JSON-Fehlermeldung
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = /filename="([^"]+)"/.exec(cd);
      const filename = m ? m[1] : `LV_${kalkulation.kalkulation_number}.${format}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`GAEB-Datei wurde exportiert (${filename}).`);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="GAEB-Datei exportieren"
      subtitle={`${kalkulation.kalkulation_number} · ${kalkulation.title}`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field
          label="GAEB-Format"
          hint={
            format === 'x84'
              ? 'GAEB DA XML 3.3 – X84 (Angebotsabgabe): Gliederung, Positionen und kalkulierte Preise (EP/GP netto).'
              : 'GAEB DA XML 3.3 – X83 (Angebotsaufforderung): Gliederung und Positionen ohne Preise.'
          }
        >
          <select value={format} onChange={(e) => setFormat(e.target.value)} disabled={busy}>
            <option value="x84">X84 – Angebotsabgabe (mit kalkulierten Preisen)</option>
            <option value="x83">X83 – Angebotsaufforderung (ohne Preise)</option>
          </select>
        </Field>
        <p className="field-hint">
          Exportiert das komplette Leistungsverzeichnis mit Gliederungsebenen (Los / Titel / Untertitel), OZ,
          Kurz-/Langtext, Menge, Einheit und Positionsart. Dateiname: LV_{kalkulation.kalkulation_number}.{format}
        </p>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Wird exportiert …' : 'GAEB exportieren'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Gliederungspunkt mit Positionstabelle (wie im Projekt-Leistungsverzeichnis) ---

function KalkTitleNode({
  node,
  depth,
  onAddPosition,
  onAddChild,
  onEditTitle,
  onDeleteTitle,
  onCalcPosition,
  onEditPosition,
  onDeletePosition,
}) {
  const items = node.items || [];
  const children = node.children || [];
  const nodeTotal = items.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
  const hasCalculated = items.some((it) => it.calculated);
  const kindTone = LV_KIND_TONE[node.kind] || 'gray';
  return (
    <div className={`lv-node lv-depth-${Math.min(depth, 4)}`}>
      <section className="lv-title">
        <div className="lv-title-head">
          <div className="lv-title-name">
            {node.title_no && <span className="lv-no">{node.title_no}</span>}
            <span className={`badge badge-${kindTone} lv-kind-badge`}>
              <span className="badge-dot" />
              {LV_KIND_LABEL[node.kind] || 'Titel'}
            </span>
            <h4>{node.name}</h4>
            <span className="cell-sub">
              {items.length} {items.length === 1 ? 'Position' : 'Positionen'}
            </span>
            {hasCalculated && <span className="cell-sub">· {fmtEuro(nodeTotal)}</span>}
          </div>
          <div className="row-actions">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAddPosition(node)}>
              <Plus size={14} /> Position
            </button>
            <button type="button" className="icon-btn" title="Untertitel hinzufügen" onClick={() => onAddChild(node)}>
              <ListTree size={15} />
            </button>
            <button type="button" className="icon-btn" title="Titel bearbeiten" onClick={() => onEditTitle(node)}>
              <Pencil size={15} />
            </button>
            <button
              type="button"
              className="icon-btn icon-btn-danger"
              title="Titel löschen"
              onClick={() => onDeleteTitle(node)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="table-wrap">
            <table className="table lv-table kalk-lv-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Kurztext / Langtext</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th>Art</th>
                  <th>Kalkulation</th>
                  <th className="num">EP netto</th>
                  <th className="num">GP netto</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td className="nowrap lv-pos">{it.position_no || '–'}</td>
                    <td className="lv-text-cell">
                      {it.short_text && <span className="lv-short">{it.short_text}</span>}
                      {it.description && (
                        <span className={it.short_text ? 'lv-long cell-sub' : 'lv-long'} title={it.description}>
                          {it.description}
                        </span>
                      )}
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(it.quantity, 2)}</strong>
                    </td>
                    <td className="nowrap">{it.unit || '–'}</td>
                    <td className="nowrap">
                      <PositionTypeBadge type={it.position_type} />
                    </td>
                    <td className="nowrap">
                      {it.calculated ? (
                        <>
                          <span className="badge badge-green">
                            <span className="badge-dot" /> kalkuliert
                          </span>
                          <span className="cell-sub kalk-cell-sub">
                            {it.component_count} {it.component_count === 1 ? 'Bestandteil' : 'Bestandteile'}
                          </span>
                        </>
                      ) : (
                        <span className="badge badge-amber">
                          <span className="badge-dot" /> offen
                        </span>
                      )}
                    </td>
                    <td className="num nowrap">
                      {it.calculated ? (
                        fmtEuroUnit(it.unit_price)
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="num nowrap">
                      {it.calculated ? (
                        <strong>{fmtEuro(it.total_price)}</strong>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="actions-col">
                      <div className="row-actions">
                        <button
                          type="button"
                          className={`btn btn-sm ${it.calculated ? 'btn-ghost' : 'btn-primary'} kalk-calc-btn`}
                          title={it.calculated ? 'Position kalkulieren / Bestandteile bearbeiten' : 'Position kalkulieren'}
                          onClick={() => onCalcPosition(it)}
                        >
                          <Calculator size={14} /> Kalkulieren
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Position bearbeiten"
                          onClick={() => onEditPosition(node, it)}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Position löschen"
                          onClick={() => onDeletePosition(it)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {items.length === 0 && children.length > 0 && (
          <p className="muted lv-empty">
            Untergliedert in {children.length} {children.length === 1 ? 'Untertitel' : 'Untertitel'}.
          </p>
        )}
      </section>
      {children.length > 0 && (
        <div className="lv-children">
          {children.map((child) => (
            <KalkTitleNode
              key={child.id}
              node={child}
              depth={depth + 1}
              onAddPosition={onAddPosition}
              onAddChild={onAddChild}
              onEditTitle={onEditTitle}
              onDeleteTitle={onDeleteTitle}
              onCalcPosition={onCalcPosition}
              onEditPosition={onEditPosition}
              onDeletePosition={onDeletePosition}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function KalkulationDetail() {
  const { id } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [stammdaten, setStammdaten] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [headerOpen, setHeaderOpen] = useState(false);
  const [titleModal, setTitleModal] = useState(null);
  const [positionModal, setPositionModal] = useState(null);
  const [calcPositionId, setCalcPositionId] = useState(null);
  const [deletingTitle, setDeletingTitle] = useState(null);
  const [deletingPosition, setDeletingPosition] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [gaebImportOpen, setGaebImportOpen] = useState(false);
  const [gaebExportOpen, setGaebExportOpen] = useState(false);
  const [deleteKalkOpen, setDeleteKalkOpen] = useState(false);
  const [deleteKalkBusy, setDeleteKalkBusy] = useState(false);
  const [deleteKalkError, setDeleteKalkError] = useState('');

  const [docBusy, setDocBusy] = useState('');
  const [docError, setDocError] = useState('');

  const [auftragOpen, setAuftragOpen] = useState(false);
  const [auftragBusy, setAuftragBusy] = useState(false);
  const [auftragError, setAuftragError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      api(`/kalkulation/${id}`),
      api('/kalkulation/stammdaten'),
      api('/addresses?type=kunde'),
    ])
      .then(([d, s, a]) => {
        if (!alive) return;
        setData(d);
        setStammdaten(s.items || []);
        setCustomers(a.addresses || []);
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
  }, [id, reloadKey]);

  const kalk = data?.kalkulation || null;
  const project = data?.project || null;

  const treeFlat = useMemo(() => flattenTree(kalk?.titles || []), [kalk]);
  const calcPosition = calcPositionId
    ? (kalk?.positions || []).find((p) => p.id === calcPositionId) || null
    : null;

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function retry() {
    setLoading(true);
    reload();
  }

  async function confirmDeleteTitle() {
    if (!deletingTitle || !kalk) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/${kalk.id}/titles/${deletingTitle.id}`, { method: 'DELETE' });
      toast(`Titel „${deletingTitle.name}“ wurde gelöscht.`);
      setDeletingTitle(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmDeletePosition() {
    if (!deletingPosition || !kalk) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/${kalk.id}/positions/${deletingPosition.id}`, { method: 'DELETE' });
      toast('Position wurde gelöscht.');
      if (calcPositionId === deletingPosition.id) setCalcPositionId(null);
      setDeletingPosition(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmDeleteKalk() {
    if (!kalk) return;
    setDeleteKalkBusy(true);
    setDeleteKalkError('');
    try {
      await api(`/kalkulation/${kalk.id}`, { method: 'DELETE' });
      toast(`Vorkalkulation „${kalk.title}“ wurde gelöscht.`);
      window.location.assign('/kalkulation');
    } catch (err) {
      setDeleteKalkError(err.message);
    } finally {
      setDeleteKalkBusy(false);
    }
  }

  async function downloadDocument(docType) {
    if (!kalk) return;
    setDocBusy(docType);
    setDocError('');
    try {
      const res = await fetch(`/api/kalkulation/${kalk.id}/pdf?type=${encodeURIComponent(docType)}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        let msg = `PDF konnte nicht erstellt werden (${res.status}).`;
        try {
          const d = await res.json();
          if (d?.error) msg = d.error;
        } catch {
          // keine JSON-Fehlermeldung
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = /filename="([^"]+)"/.exec(cd);
      const docMeta = KALK_DOCS.find((d) => d.key === docType);
      const filename = m ? m[1] : `${docMeta?.filename || 'Dokument'}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('PDF wurde erstellt und heruntergeladen.');
      reload();
    } catch (err) {
      setDocError(err.message);
    } finally {
      setDocBusy('');
    }
  }

  async function confirmAuftrag() {
    if (!kalk) return;
    setAuftragBusy(true);
    setAuftragError('');
    try {
      const res = await api(`/kalkulation/${kalk.id}/auftrag`, { method: 'POST' });
      setData(res);
      setAuftragOpen(false);
      toast(`Auftrag angelegt: Projekt ${res.project?.project_number || ''}`);
      reload();
    } catch (err) {
      setAuftragError(err.message);
    } finally {
      setAuftragBusy(false);
    }
  }

  if (loading) return <Loading />;

  if (!kalk) {
    return (
      <div className="page">
        <div className="detail-top">
          <Link to="/kalkulation" className="btn btn-ghost btn-sm">
            <ArrowLeft size={16} /> Alle Kalkulationen
          </Link>
        </div>
        <div className="card">
          <EmptyState
            icon={Calculator}
            title="Vorkalkulation nicht gefunden"
            text={error || 'Die Vorkalkulation existiert nicht oder wurde gelöscht.'}
            action={
              error ? (
                <button type="button" className="btn btn-ghost" onClick={retry}>
                  <RefreshCw size={16} /> Erneut versuchen
                </button>
              ) : null
            }
          />
        </div>
      </div>
    );
  }

  const { calc } = kalk;
  const usedCategories = calc.categories.filter((c) => c.item_count > 0 || c.base > 0);
  const positionCount = kalk.positions.length;
  const openCount = calc.open_position_count || 0;

  return (
    <div className="page kalk-detail">
      <div className="detail-top">
        <Link to="/kalkulation" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Alle Kalkulationen
        </Link>
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Aktualisierung fehlgeschlagen: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="card kalk-hero">
        <div className="kalk-hero-main">
          <div className="project-top">
            <span className="project-number">{kalk.kalkulation_number}</span>
            {project ? (
              <span className="badge badge-green">
                <span className="badge-dot" /> Auftrag
              </span>
            ) : (
              <span className="badge badge-gray">
                <span className="badge-dot" /> Vorkalkulation
              </span>
            )}
          </div>
          <h2>{kalk.title}</h2>
          <div className="project-facts">
            {kalk.client_name && (
              <span>
                <Building2 size={15} /> {kalk.client_name}
              </span>
            )}
            {kalk.site_address && (
              <span>
                <MapPin size={15} /> {kalk.site_address}
              </span>
            )}
            <span>
              <FileText size={15} /> {positionCount} {positionCount === 1 ? 'Position' : 'Positionen'}
              {openCount > 0 ? ` · ${openCount} offen` : ''}
            </span>
            <span>
              <Calendar size={15} /> Stand {fmtTimestampDate(kalk.updated_at || kalk.created_at)}
            </span>
          </div>
          {kalk.description && <p className="project-desc-full">{kalk.description}</p>}
        </div>
        <div className="kalk-hero-side">
          <div className="kalk-hero-total">
            <span>Gesamtbetrag brutto</span>
            <strong>{fmtEuro(calc.gross_total)}</strong>
            <span className="cell-sub">
              netto {fmtEuro(calc.net_total)} · USt. {fmtNum(calc.vat_rate, 2)} %
            </span>
          </div>
          <div className="kalk-hero-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setHeaderOpen(true)}>
              <Pencil size={16} /> Bearbeiten
            </button>
            {!project && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setAuftragError('');
                  setAuftragOpen(true);
                }}
                disabled={positionCount === 0}
                title={positionCount === 0 ? 'Zuerst Positionen anlegen' : undefined}
              >
                <Check size={16} /> Als Auftrag übernehmen
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-danger-text"
              onClick={() => {
                setDeleteKalkError('');
                setDeleteKalkOpen(true);
              }}
              title="Vorkalkulation löschen"
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      </div>

      {project && (
        <div className="card kalk-linked-project">
          <div className="kalk-linked-info">
            <span className="kalk-linked-title">
              <Check size={16} /> Auftrag angelegt
            </span>
            <strong>
              Projekt {project.project_number}
              {project.name ? ` – ${project.name}` : ''}
            </strong>
            <span className="cell-sub">
              Das Angebot ist im Bereich Leistungsverzeichnis des Projekts hinterlegt.
            </span>
          </div>
          <Link to={`/projekte/${project.id}`} className="btn btn-primary btn-sm">
            <FolderOpen size={15} /> Zum Projekt
          </Link>
        </div>
      )}

      {kalk.note && (
        <div className="card kalk-note-card">
          <strong>Hinweise</strong>
          <p>{kalk.note}</p>
        </div>
      )}

      <div className="kalk-work-grid">
        <div className="kalk-col-main">
          <section className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Leistungsverzeichnis</h3>
                <p>
                  Gliederung wie im Projekt (Los / Titel / Untertitel) mit GAEB-Import und -Export; Positionen werden
                  über Stammdaten (Lohn, Material, Gerät, Pflanze, Fremdunternehmer, Sonstiges) kalkuliert.
                </p>
              </div>
              <div className="card-head-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setGaebImportOpen(true)}
                >
                  <Upload size={15} /> GAEB importieren
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setGaebExportOpen(true)}
                  disabled={treeFlat.length === 0}
                  title={treeFlat.length === 0 ? 'Zuerst Titel/Positionen anlegen oder importieren' : undefined}
                >
                  <Download size={15} /> GAEB exportieren
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setTitleModal({ title: null, parentId: '' })}
                >
                  <Plus size={15} /> Titel hinzufügen
                </button>
              </div>
            </div>

            {kalk.titles.length === 0 ? (
              <EmptyState
                icon={ListTree}
                title="Noch kein Leistungsverzeichnis"
                text="Importiere eine GAEB-Datei (.x83/.x84 …, .d83/.d84 … oder .p83/.p84 …) oder lege Gliederungsebenen (Los / Titel / Untertitel) und Positionen an. Anschließend kalkulierst du jede Position mit deinen Stammdaten."
                action={
                  <div className="empty-actions">
                    <button type="button" className="btn btn-ghost" onClick={() => setGaebImportOpen(true)}>
                      <Upload size={16} /> GAEB importieren
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setTitleModal({ title: null, parentId: '' })}
                    >
                      <Plus size={16} /> Titel hinzufügen
                    </button>
                  </div>
                }
              />
            ) : (
              <>
                <p className="kalk-lv-meta">
                  {treeFlat.length} {treeFlat.length === 1 ? 'Gliederungspunkt' : 'Gliederungspunkte'} · {positionCount}{' '}
                  {positionCount === 1 ? 'Position' : 'Positionen'} · {calc.calculated_position_count} kalkuliert
                  {openCount > 0 ? ` · ${openCount} offen` : ''} · Summe <strong>{fmtEuro(calc.net_total)}</strong>
                </p>
                <div className="lv-list">
                  {kalk.titles.map((node) => (
                    <KalkTitleNode
                      key={node.id}
                      node={node}
                      depth={0}
                      onAddPosition={(n) => setPositionModal({ title: n, position: null })}
                      onAddChild={(n) => setTitleModal({ title: null, parentId: n.id })}
                      onEditTitle={(n) => setTitleModal({ title: n, parentId: '' })}
                      onDeleteTitle={(n) => {
                        setDeleteError('');
                        setDeletingTitle(n);
                      }}
                      onCalcPosition={(it) => setCalcPositionId(it.id)}
                      onEditPosition={(n, it) => setPositionModal({ title: n, position: it })}
                      onDeletePosition={(it) => {
                        setDeleteError('');
                        setDeletingPosition(it);
                      }}
                    />
                  ))}
                </div>
              </>
            )}
          </section>

          <section className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Dokumente</h3>
                <p>Kostenvoranschlag, Angebot, Auftragsbestätigung und Rechnung als PDF-Datei ausgeben.</p>
              </div>
            </div>
            {positionCount === 0 && (
              <p className="field-hint kalk-doc-hint">
                Lege zuerst Positionen im Leistungsverzeichnis an – danach stehen die PDF-Dokumente zur Verfügung.
              </p>
            )}
            <div className="kalk-doc-grid">
              {KALK_DOCS.map((d) => {
                const existing = kalk.documents?.find((x) => x.doc_type === d.key);
                const busy = docBusy === d.key;
                return (
                  <div key={d.key} className="kalk-doc-card">
                    <span className="kalk-doc-icon">
                      <FileText size={20} />
                    </span>
                    <div className="kalk-doc-info">
                      <strong>{d.label}</strong>
                      <span className="cell-sub">
                        {existing ? `${existing.doc_number} · ${fmtDate(existing.doc_date)}` : 'Noch nicht ausgegeben'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => downloadDocument(d.key)}
                      disabled={Boolean(docBusy) || positionCount === 0}
                    >
                      {busy ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}
                      {existing ? 'Erneut laden' : 'Als PDF'}
                    </button>
                  </div>
                );
              })}
            </div>
            {docError && <div className="alert alert-error kalk-doc-error">{docError}</div>}
          </section>
        </div>

        <aside className="kalk-col-side">
          <SurchargePanel key={`${kalk.id}-${kalk.updated_at || ''}`} kalk={kalk} onSaved={reload} />

          <section className="card kalk-calc-card">
            <div className="card-head">
              <div>
                <h3>Kalkulation</h3>
                <p>Einzelkosten + Zuschlag je Kostenart = Verkaufspreis netto</p>
              </div>
            </div>
            {usedCategories.length === 0 ? (
              <p className="field-hint">
                Noch keine kalkulierten Positionen – füge bei einer LV-Position Bestandteile aus den Stammdaten hinzu.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table kalk-calc-table">
                  <thead>
                    <tr>
                      <th>Kostenart</th>
                      <th className="num">Einzelkosten</th>
                      <th className="num">Zuschlag</th>
                      <th className="num">Verkauf netto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usedCategories.map((c) => (
                      <tr key={c.category}>
                        <td>
                          <CategoryBadge category={c.category} />
                        </td>
                        <td className="num nowrap">{fmtEuro(c.base)}</td>
                        <td className="num nowrap">
                          {fmtNum(c.surcharge_pct, 2)} %
                          <span className="cell-sub kalk-cell-sub">{fmtEuro(c.surcharge)}</span>
                        </td>
                        <td className="num nowrap">
                          <strong>{fmtEuro(c.net)}</strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {openCount > 0 && (
              <p className="field-hint kalk-open-hint">
                {openCount} {openCount === 1 ? 'Position ist' : 'Positionen sind'} noch nicht kalkuliert und{' '}
                {openCount === 1 ? 'zählt' : 'zählen'} mit 0,00 €.
              </p>
            )}
            <div className="kalk-summary">
              <div>
                <span>Einzelkosten gesamt</span>
                <span>{fmtEuro(calc.base_total)}</span>
              </div>
              <div>
                <span>Zuschläge gesamt</span>
                <span>{fmtEuro(calc.surcharge_total)}</span>
              </div>
              <div className="is-net">
                <span>Netto Verkaufspreis</span>
                <strong>{fmtEuro(calc.net_total)}</strong>
              </div>
              <div>
                <span>USt. {fmtNum(calc.vat_rate, 2)} %</span>
                <span>{fmtEuro(calc.vat_amount)}</span>
              </div>
              <div className="is-gross">
                <span>Brutto gesamt</span>
                <strong>{fmtEuro(calc.gross_total)}</strong>
              </div>
            </div>
          </section>
        </aside>
      </div>

      {headerOpen && (
        <KalkulationHeaderModal
          kalkulation={kalk}
          customers={customers}
          onClose={() => setHeaderOpen(false)}
          onSaved={reload}
        />
      )}

      {titleModal && (
        <KalkTitleModal
          kalkulationId={kalk.id}
          title={titleModal.title}
          defaultParentId={titleModal.parentId || ''}
          titles={kalk.titles}
          onClose={() => setTitleModal(null)}
          onSaved={reload}
        />
      )}

      {positionModal && (
        <KalkPositionModal
          kalkulationId={kalk.id}
          title={positionModal.title}
          position={positionModal.position}
          onClose={() => setPositionModal(null)}
          onSaved={reload}
        />
      )}

      {calcPosition && (
        <PositionCalcModal
          kalkulation={kalk}
          position={calcPosition}
          stammdaten={stammdaten}
          onClose={() => setCalcPositionId(null)}
          onChanged={reload}
        />
      )}

      {gaebImportOpen && (
        <KalkGaebImportModal
          kalkulation={kalk}
          existingTitles={treeFlat.length}
          existingPositions={positionCount}
          onClose={() => setGaebImportOpen(false)}
          onSaved={reload}
        />
      )}

      {gaebExportOpen && (
        <KalkGaebExportModal kalkulation={kalk} onClose={() => setGaebExportOpen(false)} />
      )}

      {deletingTitle && (
        <ConfirmDialog
          title="Titel löschen?"
          confirmLabel="Titel löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingTitle(null)}
          onConfirm={confirmDeleteTitle}
        >
          <p>
            Soll der Gliederungspunkt <strong>„{deletingTitle.name}“</strong> wirklich gelöscht werden?
          </p>
          <p className="muted">
            Alle Positionen und Kalkulationsbestandteile darunter sowie enthaltene Untertitel werden ebenfalls entfernt.
          </p>
        </ConfirmDialog>
      )}

      {deletingPosition && (
        <ConfirmDialog
          title="Position löschen?"
          confirmLabel="Position löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingPosition(null)}
          onConfirm={confirmDeletePosition}
        >
          <p>
            Soll die Position{' '}
            <strong>
              {deletingPosition.position_no ? `${deletingPosition.position_no} – ` : ''}
              {deletingPosition.short_text || deletingPosition.description}
            </strong>{' '}
            wirklich gelöscht werden?
          </p>
          <p className="muted">Die Kalkulationsbestandteile der Position werden ebenfalls entfernt.</p>
        </ConfirmDialog>
      )}

      {deleteKalkOpen && (
        <ConfirmDialog
          title="Vorkalkulation löschen?"
          confirmLabel="Vorkalkulation löschen"
          busy={deleteKalkBusy}
          error={deleteKalkError}
          onCancel={() => setDeleteKalkOpen(false)}
          onConfirm={confirmDeleteKalk}
        >
          <p>
            Soll die Vorkalkulation <strong>„{kalk.title}“</strong> ({kalk.kalkulation_number}) wirklich gelöscht werden?
          </p>
          <p className="muted">
            {project
              ? 'Das bereits angelegte Projekt und sein Leistungsverzeichnis bleiben bestehen.'
              : 'Das Leistungsverzeichnis, alle Bestandteile und ausgegebenen Dokumente dieser Vorkalkulation werden entfernt.'}
          </p>
        </ConfirmDialog>
      )}

      {auftragOpen && (
        <ConfirmDialog
          title="Als Auftrag übernehmen?"
          confirmLabel="Auftrag anlegen"
          busy={auftragBusy}
          error={auftragError}
          onCancel={() => setAuftragOpen(false)}
          onConfirm={confirmAuftrag}
        >
          <p>
            Aus der Vorkalkulation <strong>„{kalk.title}“</strong> wird automatisch ein <strong>Projekt</strong> im Bereich
            Projekte angelegt. Das Leistungsverzeichnis (Angebot) wird mit allen Gliederungsebenen und kalkulierten
            Preisen ins Projekt übernommen.
          </p>
          <p className="muted">
            Positionen: {positionCount}
            {openCount > 0 ? ` (${openCount} noch nicht kalkuliert – werden ohne Preis übernommen)` : ''} · Netto{' '}
            {fmtEuro(calc.net_total)} · Brutto {fmtEuro(calc.gross_total)}. Die Projektnummer wird automatisch vergeben
            (GA-Jahr-NNN).
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
