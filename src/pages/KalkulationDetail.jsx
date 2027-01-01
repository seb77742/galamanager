import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
  Mail,
  ListTree,
  GripVertical,
  ListOrdered,
  History,
  Copy,
  ArrowDownToLine,
} from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum, fmtTimestampDate } from '../lib/format.js';
import {
  KALK_CATEGORY_MAP,
  KALK_DOCS,
  KALK_UNITS,
  KALK_ANSATZ_METHODS,
  customerAddress,
  kalkDocLabel,
} from '../lib/kalkulation.js';
import { KalkulationsAnsatzPanel } from '../components/KalkulationAnsatz.jsx';
import KalkulationPositionCalc from '../components/KalkulationPositionCalc.jsx';
import KalkulationStatusSelect from '../components/KalkulationStatusSelect.jsx';
import KalkulationPreisanfrage from '../components/KalkulationPreisanfrage.jsx';
import KalkulationUebernahmeModal from '../components/KalkulationUebernahmeModal.jsx';
import VerlaufModal from '../components/VerlaufModal.jsx';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';
import { PAYMENT_TERMS_TYPES, paymentTermsText } from '../../shared/zahlungsbedingungen.js';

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

const LV_PHASES = [
  ['80', 'DA 80 – LV-Stammdaten'],
  ['81', 'DA 81 – Leistungsbeschreibung'],
  ['82', 'DA 82 – Kostenanschlag'],
  ['83', 'DA 83 – Angebotsaufforderung'],
  ['84', 'DA 84 – Angebotsabgabe'],
  ['85', 'DA 85 – Nebenangebot'],
  ['86', 'DA 86 – Auftragserteilung'],
  ['87', 'DA 87 – Auftragsbestätigung'],
  ['88', 'DA 88 – Nachtrag'],
  ['89', 'DA 89 – Rechnung'],
];

function phaseLabel(phase) {
  const p = phase === null || phase === undefined ? '' : String(phase).trim();
  if (!p) return '–';
  return LV_PHASES.find(([value]) => value === p)?.[1] || p;
}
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
    anschreiben: kalkulation.anschreiben || '',
    vorbemerkungen: kalkulation.vorbemerkungen || '',
    nachbemerkungen: kalkulation.nachbemerkungen || '',
    payment_terms_type: kalkulation.payment_terms_type || 'sofort_netto',
    payment_terms_pct:
      kalkulation.payment_terms_pct !== null && kalkulation.payment_terms_pct !== undefined
        ? String(kalkulation.payment_terms_pct)
        : '',
    payment_terms_days:
      kalkulation.payment_terms_days !== null && kalkulation.payment_terms_days !== undefined
        ? String(kalkulation.payment_terms_days)
        : '',
    payment_terms_text: kalkulation.payment_terms_text || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function changePaymentType(e) {
    const type = e.target.value;
    setForm((f) => {
      const next = { ...f, payment_terms_type: type };
      if (type === 'skonto' || type === 'nachlass') {
        if (!String(f.payment_terms_pct).trim()) next.payment_terms_pct = '2';
        if (!String(f.payment_terms_days).trim()) next.payment_terms_days = '10';
      } else if (type === 'netto_tage') {
        if (!String(f.payment_terms_days).trim()) next.payment_terms_days = '30';
        next.payment_terms_pct = '';
      } else if (type === 'sofort_netto') {
        next.payment_terms_pct = '';
        next.payment_terms_days = '';
        next.payment_terms_text = '';
      } else if (type === 'freitext') {
        next.payment_terms_pct = '';
        next.payment_terms_days = '';
      }
      return next;
    });
  }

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

  const paymentPreview = paymentTermsText({
    payment_terms_type: form.payment_terms_type,
    payment_terms_pct: form.payment_terms_pct,
    payment_terms_days: form.payment_terms_days,
    payment_terms_text: form.payment_terms_text,
  });

  return (
    <Modal
      title={kalkulation.kind === 'nachtrag' ? 'Nachtrag bearbeiten' : 'Vorkalkulation bearbeiten'}
      subtitle={`${kalkulation.kalkulation_number} · Grunddaten, Texte und Zahlungsbedingungen`}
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
          <Field label="Hinweise" hint="optional – erscheint auf den PDF-Dokumenten (Block „Hinweise“)" className="span-2">
            <textarea rows={2} value={form.note} onChange={set('note')} />
          </Field>
          <Field
            label="Anschreiben (1. Seite)"
            hint="optional – Brieftext auf der ersten Seite; leer = Standard-Einleitungstext je Dokumentart (Zeilenumbrüche bleiben erhalten)"
            className="span-2"
          >
            <textarea
              rows={5}
              value={form.anschreiben}
              onChange={set('anschreiben')}
              placeholder="z. B. Sehr geehrte Damen und Herren, …"
            />
          </Field>
          <Field label="Vorbemerkungen (vor dem LV)" hint="optional – erscheint vor der Positionstabelle" className="span-2">
            <textarea
              rows={3}
              value={form.vorbemerkungen}
              onChange={set('vorbemerkungen')}
              placeholder="z. B. Ausführungsgrundlagen, Gültigkeit, Ausschlüsse …"
            />
          </Field>
          <Field label="Nachbemerkungen (nach dem LV)" hint="optional – erscheint nach der Positionstabelle/Summen" className="span-2">
            <textarea
              rows={3}
              value={form.nachbemerkungen}
              onChange={set('nachbemerkungen')}
              placeholder="z. B. Hinweise zur Ausführung, Pflege, Gewährleistung …"
            />
          </Field>
          <div className="span-2 mn-formula-fields">
            <div className="form-grid form-grid-2">
              <Field label="Zahlungsbedingungen" required>
                <select value={form.payment_terms_type} onChange={changePaymentType} required>
                  {PAYMENT_TERMS_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              {(form.payment_terms_type === 'skonto' || form.payment_terms_type === 'nachlass') && (
                <>
                  <Field label={form.payment_terms_type === 'skonto' ? 'Skonto in %' : 'Nachlass in %'} required>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.01"
                      value={form.payment_terms_pct}
                      onChange={set('payment_terms_pct')}
                      required
                    />
                  </Field>
                  <Field label="Zahlung innerhalb von … Tagen" required>
                    <input
                      type="number"
                      min="1"
                      max="365"
                      step="1"
                      value={form.payment_terms_days}
                      onChange={set('payment_terms_days')}
                      required
                    />
                  </Field>
                </>
              )}
              {form.payment_terms_type === 'netto_tage' && (
                <Field label="Zahlbar in … Tagen" required>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    step="1"
                    value={form.payment_terms_days}
                    onChange={set('payment_terms_days')}
                    required
                  />
                </Field>
              )}
              {form.payment_terms_type === 'freitext' ? (
                <Field label="Zahlungsbedingungen (Text)" required className="span-2">
                  <textarea
                    rows={2}
                    value={form.payment_terms_text}
                    onChange={set('payment_terms_text')}
                    placeholder="z. B. 2 % Skonto bei Zahlung innerhalb von 10 Tagen, danach 30 Tage netto."
                    required
                  />
                </Field>
              ) : (
                <Field label="Zusatz / Hinweis" hint="optional – wird an die Zahlungsbedingungen angehängt" className="span-2">
                  <input
                    value={form.payment_terms_text}
                    onChange={set('payment_terms_text')}
                    placeholder="z. B. Bei Zahlung in zwei Raten …"
                  />
                </Field>
              )}
              <div className="form-inline-note span-2">
                <strong>Vorschau:</strong> Zahlungsbedingungen: {paymentPreview}
              </div>
            </div>
          </div>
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

// --- Projekt- & Vergabekopf (Kopfdaten des Leistungsverzeichnisses, wie in den Projektdetails) ---

function KalkLvHeaderModal({ kalkulation, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    project_name: kalkulation.project_name || '',
    service_name: kalkulation.service_name || '',
    tender_date: kalkulation.tender_date || '',
    client_name: kalkulation.client_name || '',
    bidder: kalkulation.bidder || '',
    tender_number: kalkulation.tender_number || '',
    phase: kalkulation.phase || '',
    currency: kalkulation.currency || 'EUR',
    vat_rate: kalkulation.vat_rate !== null && kalkulation.vat_rate !== undefined ? String(kalkulation.vat_rate) : '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api(`/kalkulation/${kalkulation.id}`, { method: 'PUT', body: form });
      toast('Kopfdaten des Leistungsverzeichnisses wurden gespeichert.');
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
      title="Projekt- & Vergabekopf bearbeiten"
      subtitle="Metadaten des Leistungsverzeichnisses (GAEB-Kopfdaten – werden auch für EFB 221/223 verwendet)"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Baumaßnahme / Bauvorhaben" className="span-2" hint="wird aus der GAEB-Datei (Projektbezeichnung) übernommen">
            <input
              value={form.project_name}
              onChange={set('project_name')}
              placeholder="z. B. Neubau Sportheim"
              autoFocus
            />
          </Field>
          <Field label="Vergabenummer" hint="aus der GAEB-Datei (Vergabenummer des Auftraggebers)">
            <input value={form.tender_number} onChange={set('tender_number')} placeholder="z. B. 2026-014" />
          </Field>
          <Field label="Datum" hint="LV-Datum aus der GAEB-Datei (erscheint im EFB-Kopf)">
            <input type="date" value={form.tender_date} onChange={set('tender_date')} />
          </Field>
          <Field label="Auftraggeber">
            <input value={form.client_name} onChange={set('client_name')} placeholder="z. B. Stadtwerke Aerzen" />
          </Field>
          <Field label="Bieter / Auftragnehmer">
            <input value={form.bidder} onChange={set('bidder')} placeholder="z. B. Sebastian Abel, In der Clamm 14, 68766 Hockenheim" />
          </Field>
          <Field label="Leistung" className="span-2" hint="Bezeichnung des Leistungsverzeichnisses aus der GAEB-Datei">
            <input value={form.service_name} onChange={set('service_name')} placeholder="z. B. Landschaftsbauarbeiten" />
          </Field>
          <Field label="Phase (DA)" hint="GAEB-Datenaustauschphase">
            <select value={form.phase} onChange={set('phase')}>
              <option value="">– keine Angabe –</option>
              {LV_PHASES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Währung" hint="z. B. EUR">
            <input value={form.currency} onChange={set('currency')} placeholder="EUR" maxLength={10} />
          </Field>
          <Field label="USt-Satz (%)" hint="z. B. 19">
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={form.vat_rate}
              onChange={set('vat_rate')}
              placeholder="z. B. 19"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : 'Kopfdaten speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Gliederungsebene (Los / Titel / Untertitel) anlegen / bearbeiten ---

function KalkTitleModal({ kalkulationId, title, defaultParentId = '', titles, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(title);
  const [form, setForm] = useState(() => ({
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
          <Field
            label="Nummer / OZ"
            hint={isEdit ? 'automatisch vergeben – bleibt bestehen' : 'wird automatisch vergeben (z. B. 01 oder 01.01)'}
          >
            <input
              value={title?.title_no || ''}
              placeholder="automatisch (z. B. 01.01)"
              readOnly
              disabled
              aria-label="Automatisch vergebene Nummer / OZ"
            />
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
          <input value={form.name} onChange={set('name')} placeholder="z. B. Erdarbeiten" autoFocus required />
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

function KalkPositionModal({ kalkulationId, title, position, stammdatenPositionen = [], onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(position);
  const [form, setForm] = useState(() => ({
    short_text: position?.short_text || '',
    description: position?.description || '',
    quantity: position ? String(position.quantity) : '',
    unit: position?.unit || '',
    position_type: position?.position_type || 'normal',
  }));
  const [stammdatenPositionId, setStammdatenPositionId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const selectedStammPosition =
    stammdatenPositionen.find((sp) => String(sp.id) === stammdatenPositionId) || null;

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function onPickStammdatenPosition(e) {
    const value = e.target.value;
    setStammdatenPositionId(value);
    setError('');
    const sp = stammdatenPositionen.find((x) => String(x.id) === value);
    if (!sp) return;
    // Kurztext, Langtext und Einheit aus der Stammdatenposition übernehmen – bleiben frei änderbar
    setForm((f) => ({
      ...f,
      short_text: (sp.description || '').slice(0, 500),
      description: sp.long_text || sp.description || '',
      unit: sp.unit || '',
    }));
  }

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
        const sp = selectedStammPosition;
        await api(`/kalkulation/${kalkulationId}/positions`, {
          method: 'POST',
          body: {
            ...body,
            title_id: title.id,
            ...(sp ? { stammdaten_position_id: sp.id } : {}),
          },
        });
        toast(
          sp
            ? `Position aus Stammdatenposition angelegt (${sp.component_count} ${
                sp.component_count === 1 ? 'Bestandteil' : 'Bestandteile'
              } übernommen).`
            : 'Position wurde angelegt.'
        );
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
        {!isEdit && (
          <>
            <Field
              label="Aus Stammdatenposition (vorkalkuliert)"
              hint="optional – übernimmt Kurztext, Langtext, Einheit und alle Bestandteile (Menge je LE) in die neue Position"
            >
              <select
                value={stammdatenPositionId}
                onChange={onPickStammdatenPosition}
                disabled={busy || stammdatenPositionen.length === 0}
                autoFocus
              >
                <option value="">
                  {stammdatenPositionen.length === 0
                    ? 'Keine Stammdatenpositionen vorhanden'
                    : '– ohne Stammdatenposition (leer anlegen) –'}
                </option>
                {stammdatenPositionen.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.description} · {sp.unit} · {sp.component_count}{' '}
                    {sp.component_count === 1 ? 'Bestandteil' : 'Bestandteile'} · EP {fmtEuroUnit(sp.calc?.net)}
                  </option>
                ))}
              </select>
            </Field>
            {stammdatenPositionen.length === 0 ? (
              <p className="field-hint">
                Noch keine Stammdatenpositionen angelegt –{' '}
                <a href="/kalkulation?tab=stammdaten" className="inline-link">
                  Stammdatenpositionen pflegen
                </a>
                .
              </p>
            ) : selectedStammPosition ? (
              <p className="field-hint kalk-pos-sp-info">
                <strong>
                  {selectedStammPosition.component_count}{' '}
                  {selectedStammPosition.component_count === 1 ? 'Bestandteil' : 'Bestandteile'} je 1{' '}
                  {selectedStammPosition.unit} · vorkalkuliert {fmtEuroUnit(selectedStammPosition.calc?.net)} (
                  {selectedStammPosition.arbeitsbereich
                    ? `${selectedStammPosition.arbeitsbereich.number} · ${selectedStammPosition.arbeitsbereich.name}`
                    : 'Standardansatz'}
                  ):
                </strong>{' '}
                {selectedStammPosition.components
                  .map(
                    (c) =>
                      `${KALK_CATEGORY_MAP[c.category]?.label || c.category} ${c.description} (${fmtNum(
                        c.quantity,
                        2
                      )} ${c.unit || ''} × ${fmtEuroUnit(c.unit_cost)})`
                  )
                  .join(' · ')}
                . Die Bestandteile werden mit dem Kalkulationsansatz dieser Vorkalkulation berechnet.
              </p>
            ) : null}
          </>
        )}
        <div className="form-grid form-grid-3">
          <Field label="Pos. / OZ" hint="wird automatisch vergeben (z. B. 01.02.0010)">
            <input
              value={position?.position_no || ''}
              placeholder="automatisch"
              readOnly
              disabled
              aria-label="Automatisch vergebene Position / OZ"
            />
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
            autoFocus={isEdit}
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
          Stammdaten (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung) und dem Kalkulationsansatz
          (BGK, AGK, WuG) berechnet.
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

// --- Direkt bearbeitbare Tabellenfelder (Menge, Einheit, EP netto, Titelbezeichnung) ---

function formatInlineNumber(v) {
  return v === null || v === undefined || v === '' ? '' : String(Number(v));
}

function InlineCellInput({
  kind = 'text',
  value,
  onCommit,
  disabled = false,
  min,
  step,
  placeholder,
  className = '',
  list,
  ariaLabel,
  title,
  size,
  allowEmpty = false,
  multiline = false,
  rows = 2,
}) {
  const toDisplay = (v) => (kind === 'number' ? formatInlineNumber(v) : v === null || v === undefined ? '' : String(v));
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const skipCommitRef = useRef(false);
  const shownValue = focused ? draft : toDisplay(value);

  function commit() {
    if (disabled) return;
    if (kind === 'number') {
      const raw = draft.trim();
      const parsed = raw === '' ? null : Number(raw.replace(',', '.'));
      if (parsed !== null && !Number.isFinite(parsed)) {
        setDraft(formatInlineNumber(value));
        return;
      }
      if (parsed === null) {
        if (!allowEmpty) {
          setDraft(formatInlineNumber(value));
          return;
        }
        if (!(value === null || value === undefined || value === '')) onCommit(null);
        return;
      }
      if (parsed < 0) {
        setDraft(formatInlineNumber(value));
        return;
      }
      const current = value === null || value === undefined || value === '' ? null : Number(value);
      if (current !== null && Math.abs(parsed - current) < 1e-9) return;
      onCommit(parsed);
    } else {
      const next = draft.replace(/\r\n/g, '\n').trim();
      const current = value === null || value === undefined ? '' : String(value).trim();
      if (next === current) return;
      if (!next && !allowEmpty) return;
      onCommit(next);
    }
  }

  const sharedProps = {
    className: `kalk-inline-input ${kind === 'number' ? 'is-number' : ''} ${className}`,
    value: shownValue,
    placeholder,
    disabled,
    'aria-label': ariaLabel,
    title,
    onChange: (e) => setDraft(e.target.value),
    onFocus: (e) => {
      setFocused(true);
      setDraft(toDisplay(value));
      if (!multiline) e.target.select?.();
    },
    onBlur: () => {
      if (skipCommitRef.current) {
        skipCommitRef.current = false;
        setFocused(false);
        return;
      }
      const wasFocused = focused;
      setFocused(false);
      if (wasFocused) commit();
    },
    onKeyDown: (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        skipCommitRef.current = true;
        e.currentTarget.blur();
      } else if (e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
  };

  if (multiline) {
    return <textarea {...sharedProps} rows={rows} />;
  }
  return (
    <input
      {...sharedProps}
      type={kind === 'number' ? 'number' : 'text'}
      inputMode={kind === 'number' ? 'decimal' : undefined}
      min={min}
      step={step}
      list={list}
      size={size}
    />
  );
}

// --- Gliederungspunkt mit Positionstabelle (wie im Projekt-Leistungsverzeichnis) ---

function KalkTitleNode({
  node,
  depth,
  dragItem,
  dropTarget,
  moveBusy,
  inlineBusyKey,
  onDragStartTitle,
  onDragStartPosition,
  onDragEnd,
  onTitleDragOver,
  onTitleDragLeave,
  onTitleDrop,
  onPositionDragOver,
  onPositionDragLeave,
  onPositionDrop,
  onInlinePosition,
  onInlineTitle,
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
  const isDraggingTitle = dragItem?.type === 'title' && dragItem.id === node.id;
  const titleDropPlace = dropTarget?.type === 'title' && dropTarget.id === node.id ? dropTarget.place : null;
  const titleHeadClass = [
    'lv-title-head',
    isDraggingTitle ? 'is-dragging' : '',
    titleDropPlace ? `is-drop-${titleDropPlace}` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={`lv-node lv-depth-${Math.min(depth, 4)}`}>
      <section className="lv-title">
        <div
          className={titleHeadClass}
          onDragOver={(e) => onTitleDragOver(e, node)}
          onDragLeave={(e) => onTitleDragLeave(e, node)}
          onDrop={(e) => onTitleDrop(e, node)}
        >
          <div className="lv-title-main">
            <span
              className="lv-drag-handle"
              draggable={!moveBusy}
              title="Titel verschieben (ziehen): auf Titel = davor/danach oder als Untertitel"
              aria-label="Titel verschieben"
              onDragStart={(e) => onDragStartTitle(e, node.id)}
              onDragEnd={onDragEnd}
            >
              <GripVertical size={15} />
            </span>
            <div className="lv-title-name">
              {node.title_no && <span className="lv-no">{node.title_no}</span>}
              <span className={`badge badge-${kindTone} lv-kind-badge`}>
                <span className="badge-dot" />
                {LV_KIND_LABEL[node.kind] || 'Titel'}
              </span>
              <h4 className="lv-title-edit">
                <InlineCellInput
                  kind="text"
                  value={node.name}
                  onCommit={(name) => onInlineTitle(node.id, name)}
                  disabled={inlineBusyKey === `title-${node.id}` || moveBusy}
                  className="kalk-inline-title"
                  size={Math.min(46, Math.max(12, (node.name || '').length + 1))}
                  ariaLabel="Titelbezeichnung"
                  title="Titelbezeichnung direkt bearbeiten"
                />
              </h4>
              <span className="cell-sub">
                {items.length} {items.length === 1 ? 'Position' : 'Positionen'}
              </span>
              {hasCalculated && <span className="cell-sub">· {fmtEuro(nodeTotal)}</span>}
            </div>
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
                  <th className="lv-drag-col" aria-label="Verschieben" />
                  <th>Pos.</th>
                  <th>Kurztext / Langtext</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num" title="Kalkulierte Lohnstunden für die Gesamtmenge (Menge × Lohnansatz je Einheit)">
                    Stunden
                  </th>
                  <th>Art</th>
                  <th>Kalkulation</th>
                  <th className="num">EP netto</th>
                  <th className="num">GP netto</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const isDraggingPos = dragItem?.type === 'position' && dragItem.id === it.id;
                  const posDropPlace = dropTarget?.type === 'position' && dropTarget.id === it.id ? dropTarget.place : null;
                  const rowClass = [
                    isDraggingPos ? 'is-dragging' : '',
                    posDropPlace ? `is-drop-${posDropPlace}` : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  const inlineBusy = inlineBusyKey === `pos-${it.id}`;
                  const epValue = it.has_price_override
                    ? it.price_override
                    : it.calculated
                      ? it.unit_price
                      : null;
                  return (
                    <tr
                      key={it.id}
                      className={rowClass}
                      onDragOver={(e) => onPositionDragOver(e, node, it)}
                      onDragLeave={(e) => onPositionDragLeave(e, node, it)}
                      onDrop={(e) => onPositionDrop(e, node, it)}
                    >
                      <td className="lv-drag-col">
                        <span
                          className="lv-drag-handle"
                          draggable={!moveBusy}
                          title="Position verschieben (ziehen): auf andere Position = davor/danach, auf Titel = ans Ende des Titels"
                          aria-label="Position verschieben"
                          onDragStart={(e) => onDragStartPosition(e, it)}
                          onDragEnd={onDragEnd}
                        >
                          <GripVertical size={14} />
                        </span>
                      </td>
                      <td className="nowrap lv-pos">{it.position_no || '–'}</td>
                    <td className="lv-text-cell">
                      <InlineCellInput
                        kind="text"
                        value={it.short_text || ''}
                        onCommit={(short_text) =>
                          onInlinePosition(it.id, { short_text }, 'Kurztext wurde aktualisiert.')
                        }
                        disabled={inlineBusy || moveBusy}
                        className="kalk-inline-short"
                        allowEmpty
                        placeholder="Kurztext"
                        ariaLabel="Kurztext"
                        title="Kurztext direkt bearbeiten"
                      />
                      <InlineCellInput
                        multiline
                        rows={2}
                        kind="text"
                        value={it.description || ''}
                        onCommit={(description) =>
                          onInlinePosition(it.id, { description }, 'Langtext wurde aktualisiert.')
                        }
                        disabled={inlineBusy || moveBusy}
                        className="kalk-inline-langtext"
                        allowEmpty
                        placeholder="Langtext"
                        ariaLabel="Langtext"
                        title="Langtext direkt bearbeiten (Strg+Enter speichert, Escape bricht ab)"
                      />
                    </td>
                    <td className="num nowrap">
                      <InlineCellInput
                        kind="number"
                        min="0"
                        step="0.01"
                        value={it.quantity}
                        onCommit={(qty) =>
                          onInlinePosition(it.id, { quantity: qty }, 'Menge wurde aktualisiert.')
                        }
                        disabled={inlineBusy || moveBusy}
                        className="kalk-inline-qty"
                        ariaLabel="Menge"
                        title="Menge direkt bearbeiten"
                      />
                    </td>
                    <td className="nowrap">
                      <InlineCellInput
                        kind="text"
                        value={it.unit || ''}
                        onCommit={(unit) =>
                          onInlinePosition(it.id, { unit }, 'Einheit wurde aktualisiert.')
                        }
                        disabled={inlineBusy || moveBusy}
                        className="kalk-inline-unit"
                        list="kalk-inline-units"
                        allowEmpty
                        placeholder="–"
                        ariaLabel="Einheit"
                        title="Einheit direkt bearbeiten"
                      />
                    </td>
                    <td
                      className="num nowrap"
                      title="Kalkulierte Lohnstunden für die Gesamtmenge (LV-Menge × Lohnansatz je Einheit)"
                    >
                      {it.calculated ? (
                        <span className="kalk-hours-cell">
                          <strong>{fmtNum(it.lohn_hours, 2)}</strong> h
                        </span>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="nowrap">
                      <PositionTypeBadge type={it.position_type} />
                    </td>
                    <td className="nowrap">
                      {it.calculated ? (
                        <>
                          <span className="badge badge-green">
                            <span className="badge-dot" /> kalkuliert
                          </span>
                          {it.component_count > 0 && (
                            <span className="cell-sub kalk-cell-sub">
                              {it.component_count} {it.component_count === 1 ? 'Bestandteil' : 'Bestandteile'}
                            </span>
                          )}
                          {it.has_price_override && (
                            <span
                              className="cell-sub kalk-cell-sub kalk-ep-manual"
                              title="EP netto ist manuell überschrieben – im EP-Feld leeren, um wieder aus Bestandteilen zu kalkulieren."
                            >
                              EP manuell
                            </span>
                          )}
                          {it.has_custom_ansatz && (
                            <span className="cell-sub kalk-cell-sub kalk-custom-badge" title="Abweichende Zuschläge je Position">
                              abw. Zuschläge
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="badge badge-amber">
                          <span className="badge-dot" /> offen
                        </span>
                      )}
                    </td>
                    <td className="num nowrap kalk-inline-ep-cell">
                      <span className="kalk-inline-ep-wrap">
                        <InlineCellInput
                          kind="number"
                          min="0"
                          step="0.01"
                          value={epValue}
                          onCommit={(val) =>
                            onInlinePosition(
                              it.id,
                              { price_override: val },
                              val === null
                                ? 'EP netto zurückgesetzt – wieder aus Bestandteilen kalkuliert.'
                                : 'EP netto manuell übernommen.'
                            )
                          }
                          disabled={inlineBusy || moveBusy}
                          className="kalk-inline-ep"
                          allowEmpty
                          placeholder="–"
                          ariaLabel="EP netto"
                          title="EP netto direkt bearbeiten (Feld leeren = wieder aus Bestandteilen kalkulieren)"
                        />
                        <span className="kalk-inline-euro">€</span>
                      </span>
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
                  );
                })}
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
              dragItem={dragItem}
              dropTarget={dropTarget}
              moveBusy={moveBusy}
              onDragStartTitle={onDragStartTitle}
              onDragStartPosition={onDragStartPosition}
              onDragEnd={onDragEnd}
              onTitleDragOver={onTitleDragOver}
              onTitleDragLeave={onTitleDragLeave}
              onTitleDrop={onTitleDrop}
              onPositionDragOver={onPositionDragOver}
              onPositionDragLeave={onPositionDragLeave}
              onPositionDrop={onPositionDrop}
              inlineBusyKey={inlineBusyKey}
              onInlinePosition={onInlinePosition}
              onInlineTitle={onInlineTitle}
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
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [stammdaten, setStammdaten] = useState([]);
  const [stammdatenPositionen, setStammdatenPositionen] = useState([]);
  const [materialQuellen, setMaterialQuellen] = useState([]);
  const [stockQuellen, setStockQuellen] = useState([]);
  const [deviceQuellen, setDeviceQuellen] = useState([]);
  const [kataloge, setKataloge] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [arbeitsbereiche, setArbeitsbereiche] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [headerOpen, setHeaderOpen] = useState(false);
  const [lvHeaderOpen, setLvHeaderOpen] = useState(false);
  const [titleModal, setTitleModal] = useState(null);
  const [positionModal, setPositionModal] = useState(null);
  const [calcPositionId, setCalcPositionId] = useState(null);
  const [deletingTitle, setDeletingTitle] = useState(null);
  const [deletingPosition, setDeletingPosition] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [gaebImportOpen, setGaebImportOpen] = useState(false);
  const [gaebExportOpen, setGaebExportOpen] = useState(false);
  const [preisanfrageOpen, setPreisanfrageOpen] = useState(false);
  const [deleteKalkOpen, setDeleteKalkOpen] = useState(false);
  const [deleteKalkBusy, setDeleteKalkBusy] = useState(false);
  const [deleteKalkError, setDeleteKalkError] = useState('');

  const [docBusy, setDocBusy] = useState('');
  const [docError, setDocError] = useState('');

  const [auftragOpen, setAuftragOpen] = useState(false);
  const [auftragBusy, setAuftragBusy] = useState(false);
  const [auftragError, setAuftragError] = useState('');
  const [dragItem, setDragItem] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [renumberBusy, setRenumberBusy] = useState(false);
  const [inlineBusyKey, setInlineBusyKey] = useState(null);
  const [copyBusy, setCopyBusy] = useState(false);
  const [uebernahmeOpen, setUebernahmeOpen] = useState(false);
  const [verlaufOpen, setVerlaufOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api(`/kalkulation/${id}`),
      api('/kalkulation/stammdaten'),
      api('/addresses?type=kunde'),
      api('/kalkulation/arbeitsbereiche'),
      api('/kalkulation/stammdaten-positionen'),
      api('/materials'),
      api('/stock-items'),
      api('/devices'),
      api('/kalkulation/kataloge'),
    ])
      .then(([d, s, a, ab, sp, m, st, dv, kat]) => {
        if (!alive) return;
        setData(d);
        setStammdaten(s.items || []);
        setCustomers(a.addresses || []);
        setArbeitsbereiche(ab.items || []);
        setStammdatenPositionen(sp.items || []);
        setMaterialQuellen(m.materials || []);
        setStockQuellen(st.items || []);
        setDeviceQuellen(dv.devices || []);
        setKataloge(kat.kataloge || []);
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
  const titleMap = useMemo(() => {
    const map = new Map();
    const walk = (nodes) => {
      for (const n of nodes || []) {
        map.set(n.id, n);
        walk(n.children || []);
      }
    };
    walk(kalk?.titles || []);
    return map;
  }, [kalk]);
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

  // --- Leistungsverzeichnis: Titel/Positionen per Drag & Drop verschieben ---

  function clearDragState() {
    setDragItem(null);
    setDropTarget(null);
  }

  function getSiblingTitles(parentId) {
    if (!parentId) return kalk?.titles || [];
    return titleMap.get(parentId)?.children || [];
  }

  function getTitlePositions(titleId) {
    return titleMap.get(titleId)?.items || [];
  }

  function isTitleWithin(rootId, nodeId) {
    let cur = titleMap.get(nodeId);
    let guard = 0;
    while (cur && guard < 500) {
      if (cur.id === rootId) return true;
      if (!cur.parent_id) return false;
      cur = titleMap.get(cur.parent_id);
      guard += 1;
    }
    return false;
  }

  async function moveTitleTo(titleId, parentId, index) {
    if (!kalk || moveBusy) return;
    setMoveBusy(true);
    try {
      await api(`/kalkulation/${kalk.id}/titles/${titleId}/move`, {
        method: 'PUT',
        body: { parent_id: parentId, index },
      });
      toast('Titel wurde verschoben.');
      reload();
    } catch (err) {
      toast(err.message);
    } finally {
      setMoveBusy(false);
    }
  }

  async function movePositionTo(positionId, titleId, index) {
    if (!kalk || moveBusy) return;
    setMoveBusy(true);
    try {
      await api(`/kalkulation/${kalk.id}/positions/${positionId}/move`, {
        method: 'PUT',
        body: { title_id: titleId, index },
      });
      toast('Position wurde verschoben.');
      reload();
    } catch (err) {
      toast(err.message);
    } finally {
      setMoveBusy(false);
    }
  }

  function handleDragStartTitle(e, titleId) {
    if (moveBusy) {
      e.preventDefault();
      return;
    }
    setDragItem({ type: 'title', id: titleId });
    setDropTarget(null);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', `title:${titleId}`);
      } catch {
        // DataTransfer nicht verfügbar
      }
    }
  }

  function handleDragStartPosition(e, pos) {
    if (moveBusy) {
      e.preventDefault();
      return;
    }
    setDragItem({ type: 'position', id: pos.id });
    setDropTarget(null);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      try {
        e.dataTransfer.setData('text/plain', `position:${pos.id}`);
      } catch {
        // DataTransfer nicht verfügbar
      }
    }
  }

  function handleDragEnd() {
    clearDragState();
  }

  function handleTitleDragOver(e, node) {
    if (!dragItem || moveBusy) return;
    // Titel nicht auf sich selbst oder eigene Untertitel ziehen
    if (dragItem.type === 'title' && isTitleWithin(dragItem.id, node.id)) return;
    let place = 'inside';
    if (dragItem.type === 'title') {
      const rect = e.currentTarget.getBoundingClientRect();
      const y = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
      if (y < 0.3) place = 'before';
      else if (y > 0.7) place = 'after';
    }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    setDropTarget((prev) =>
      prev && prev.type === 'title' && prev.id === node.id && prev.place === place
        ? prev
        : { type: 'title', id: node.id, place }
    );
  }

  function handleTitleDragLeave(e, node) {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDropTarget((prev) => (prev && prev.type === 'title' && prev.id === node.id ? null : prev));
  }

  function handleTitleDrop(e, node) {
    if (!dragItem || moveBusy) return;
    const target = dropTarget && dropTarget.type === 'title' && dropTarget.id === node.id ? dropTarget : null;
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    const item = dragItem;
    const place = target.place;
    clearDragState();
    if (item.type === 'position') {
      // Position ans Ende der Positionen dieses Titels hängen
      const sibs = getTitlePositions(node.id).filter((p) => p.id !== item.id);
      movePositionTo(item.id, node.id, sibs.length);
      return;
    }
    if (item.type === 'title') {
      if (item.id === node.id || isTitleWithin(item.id, node.id)) return;
      const newParentId = place === 'inside' ? node.id : node.parent_id || null;
      const sibs = getSiblingTitles(newParentId).filter((n) => n.id !== item.id);
      let index = sibs.length;
      if (place !== 'inside') {
        const ti = sibs.findIndex((n) => n.id === node.id);
        if (ti >= 0) index = place === 'before' ? ti : ti + 1;
      }
      moveTitleTo(item.id, newParentId, index);
    }
  }

  function handlePositionDragOver(e, titleNode, pos) {
    if (!dragItem || dragItem.type !== 'position' || moveBusy) return;
    if (dragItem.id === pos.id) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const y = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
    const place = y < 0.5 ? 'before' : 'after';
    setDropTarget((prev) =>
      prev && prev.type === 'position' && prev.id === pos.id && prev.place === place
        ? prev
        : { type: 'position', id: pos.id, titleId: titleNode.id, place }
    );
  }

  function handlePositionDragLeave(e, titleNode, pos) {
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDropTarget((prev) => (prev && prev.type === 'position' && prev.id === pos.id ? null : prev));
  }

  function handlePositionDrop(e, titleNode, pos) {
    if (!dragItem || dragItem.type !== 'position' || moveBusy) return;
    const target = dropTarget && dropTarget.type === 'position' && dropTarget.id === pos.id ? dropTarget : null;
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    const item = dragItem;
    const place = target.place;
    clearDragState();
    const sibs = getTitlePositions(titleNode.id).filter((p) => p.id !== item.id);
    const ti = sibs.findIndex((p) => p.id === pos.id);
    if (ti < 0) return;
    movePositionTo(item.id, titleNode.id, place === 'before' ? ti : ti + 1);
  }

  async function updatePositionInline(positionId, patch, successMessage) {
    if (!kalk || inlineBusyKey) return;
    setInlineBusyKey(`pos-${positionId}`);
    try {
      await api(`/kalkulation/${kalk.id}/positions/${positionId}`, { method: 'PUT', body: patch });
      toast(successMessage || 'Position wurde aktualisiert.');
      reload();
    } catch (err) {
      toast(err.message);
      reload();
    } finally {
      setInlineBusyKey(null);
    }
  }

  async function updateTitleInline(titleId, name) {
    if (!kalk || inlineBusyKey) return;
    setInlineBusyKey(`title-${titleId}`);
    try {
      await api(`/kalkulation/${kalk.id}/titles/${titleId}`, { method: 'PUT', body: { name } });
      toast('Titel wurde aktualisiert.');
      reload();
    } catch (err) {
      toast(err.message);
      reload();
    } finally {
      setInlineBusyKey(null);
    }
  }

  // --- Ordnungszahlen im LV manuell neu nummerieren ---

  async function renumberOrderNumbers() {
    if (!kalk || renumberBusy) return;
    setRenumberBusy(true);
    try {
      const res = await api(`/kalkulation/${kalk.id}/renumber`, { method: 'POST' });
      toast(
        `Ordnungszahlen neu vergeben (${res.titles} ${res.titles === 1 ? 'Titel' : 'Titel'}, ${res.positions} ${
          res.positions === 1 ? 'Position' : 'Positionen'
        }).`
      );
      reload();
    } catch (err) {
      toast(err.message);
    } finally {
      setRenumberBusy(false);
    }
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
      toast(
        kalk.documents?.some((x) => x.doc_type === docType)
          ? 'Neues Dokument wurde erstellt und heruntergeladen.'
          : 'PDF wurde erstellt und heruntergeladen.'
      );
      reload();
    } catch (err) {
      setDocError(err.message);
    } finally {
      setDocBusy('');
    }
  }

  async function downloadEfb(form) {
    if (!kalk) return;
    const label = form === 'efb221' ? 'EFB 221' : 'EFB 223';
    setDocBusy(form);
    setDocError('');
    try {
      const res = await fetch(`/api/kalkulation/${kalk.id}/${form === 'efb221' ? 'efb-221' : 'efb-223'}`, {
        credentials: 'include',
      });
      if (!res.ok) {
        let msg = `${label} konnte nicht erstellt werden (${res.status}).`;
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
      const filename = m ? m[1] : `EFB_${form === 'efb221' ? '221' : '223'}_${kalk.kalkulation_number}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`${label} wurde erstellt und heruntergeladen.`);
    } catch (err) {
      setDocError(err.message);
    } finally {
      setDocBusy('');
    }
  }

  async function copyKalkulation() {
    if (!kalk || copyBusy) return;
    setCopyBusy(true);
    try {
      const res = await api(`/kalkulation/${kalk.id}/copy`, { method: 'POST', body: {} });
      toast(`Kopie angelegt: ${res.kalkulation?.kalkulation_number || ''}`);
      navigate(`/kalkulation/${res.kalkulation.id}`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setCopyBusy(false);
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
      if (kalk.kind === 'nachtrag') {
        toast(
          `Nachtrag ${res?.kalkulation?.kalkulation_number || kalk.kalkulation_number} wurde beauftragt und ins Projekt übernommen.`
        );
      } else {
        toast(`Auftrag angelegt: Projekt ${res.project?.project_number || ''} – PDFs unter „Pläne und Dateien“ abgelegt.`);
      }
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
            {kalk.kind === 'nachtrag' && (
              <span className="badge badge-amber">
                <span className="badge-dot" />
                Nachtrag
              </span>
            )}
            <KalkulationStatusSelect
              kalkulationId={kalk.id}
              value={kalk.status}
              kind={kalk.kind || 'kalkulation'}
              large
              onChange={(next, res) =>
                setData((d) =>
                  d
                    ? {
                        ...d,
                        kalkulation: {
                          ...d.kalkulation,
                          status: next,
                          ...(d.kalkulation.kind === 'nachtrag'
                            ? { auftrag_datum: res?.auftrag_datum ?? null }
                            : {}),
                        },
                      }
                    : d
                )
              }
            />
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
            <button type="button" className="btn btn-ghost" onClick={copyKalkulation} disabled={copyBusy}>
              {copyBusy ? <LoaderCircle size={16} className="spin" /> : <Copy size={16} />} Kopieren
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setVerlaufOpen(true)}>
              <History size={16} /> Verlauf
            </button>
            {((kalk.kind === 'nachtrag' && kalk.status !== 'auftrag_erhalten') || (!project && kalk.kind !== 'nachtrag')) && (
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
              title={kalk.kind === 'nachtrag' ? 'Nachtrag löschen' : 'Vorkalkulation löschen'}
            >
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      </div>

      {project && (
        <div className="card kalk-linked-project">
          <div className="kalk-linked-info">
            {kalk.kind === 'nachtrag' ? (
              <>
                <span className="kalk-linked-title">
                  <FileText size={16} /> Nachtrag
                </span>
                <strong>
                  Projekt {project.project_number}
                  {project.name ? ` – ${project.name}` : ''}
                </strong>
                <span className="cell-sub">
                  {kalk.status === 'auftrag_erhalten'
                    ? 'Der Nachtrag ist beauftragt und erscheint in den Projektdetails im Bereich Nachträge.'
                    : 'Der Nachtrag erscheint in den Projektdetails, sobald der Status „Beauftragt“ gesetzt ist.'}
                </span>
              </>
            ) : (
              <>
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
              </>
            )}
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

      <KalkulationsAnsatzPanel
        key={`${kalk.id}-${kalk.updated_at || ''}`}
        kalk={kalk}
        arbeitsbereiche={arbeitsbereiche}
        onSaved={reload}
      />

      <div className="kalk-work-grid">
        <div className="kalk-col-main">
          <section className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Leistungsverzeichnis</h3>
              </div>
              <div className="card-head-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setUebernahmeOpen(true)}
                  title="Titel oder Positionen aus einer anderen Vorkalkulation oder einem Projekt-LV übernehmen"
                >
                  <ArrowDownToLine size={15} /> Positionen übernehmen
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setPreisanfrageOpen(true)}
                  disabled={kalk.positions.length === 0}
                  title={
                    kalk.positions.length === 0
                      ? 'Zuerst Positionen im Leistungsverzeichnis anlegen oder importieren'
                      : 'Preisanfragen an Lieferanten senden und Preisspiegel erstellen'
                  }
                >
                  <Mail size={15} /> Preisanfragen
                </button>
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
                  onClick={renumberOrderNumbers}
                  disabled={renumberBusy || moveBusy || treeFlat.length === 0}
                  title={
                    treeFlat.length === 0
                      ? 'Zuerst Titel/Positionen anlegen oder importieren'
                      : 'Alle Titel- und Positions-OZ nach der aktuellen Reihenfolge neu nummerieren'
                  }
                >
                  {renumberBusy ? <LoaderCircle size={15} className="spin" /> : <ListOrdered size={15} />} OZ neu
                  nummerieren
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

            <div className="lv-header-box">
              <div className="lv-header-top">
                <span className="lv-header-title">
                  <Building2 size={15} /> Projekt- &amp; Vergabekopf
                </span>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setLvHeaderOpen(true)}>
                  <Pencil size={14} /> Kopfdaten bearbeiten
                </button>
              </div>
              <dl className="lv-header-grid">
                <div>
                  <dt>Baumaßnahme</dt>
                  <dd>{kalk.project_name || '–'}</dd>
                </div>
                <div>
                  <dt>Auftraggeber</dt>
                  <dd>{kalk.client_name || '–'}</dd>
                </div>
                <div>
                  <dt>Bieter / Auftragnehmer</dt>
                  <dd>{kalk.bidder || '–'}</dd>
                </div>
                <div>
                  <dt>Vergabenummer</dt>
                  <dd>{kalk.tender_number || '–'}</dd>
                </div>
                <div>
                  <dt>Leistung</dt>
                  <dd>{kalk.service_name || '–'}</dd>
                </div>
                <div>
                  <dt>Datum</dt>
                  <dd>{kalk.tender_date ? fmtDate(kalk.tender_date) : '–'}</dd>
                </div>
                <div>
                  <dt>Phase</dt>
                  <dd>{phaseLabel(kalk.phase)}</dd>
                </div>
                <div>
                  <dt>Währung / USt.</dt>
                  <dd>
                    {kalk.currency || 'EUR'}
                    {kalk.vat_rate !== null && kalk.vat_rate !== undefined
                      ? ` · ${fmtNum(kalk.vat_rate, 2)} % USt.`
                      : ''}
                  </dd>
                </div>
              </dl>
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
                  {openCount > 0 ? ` · ${openCount} offen` : ''} · Summe <strong>{fmtEuro(calc.net_total)}</strong> ·{' '}
                  <span
                    className="kalk-lv-hours"
                    title="Kalkulierte Lohnstunden aller Positionen für die Gesamtmengen (Σ Menge × Lohnansatz je LE)"
                  >
                    Lohnstunden <strong>{fmtNum(calc.lohn_hours, 2)} h</strong>
                  </span>
                </p>
                <datalist id="kalk-inline-units">
                  {LV_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
                <div className="lv-list">
                  {kalk.titles.map((node) => (
                    <KalkTitleNode
                      key={node.id}
                      node={node}
                      depth={0}
                      dragItem={dragItem}
                      dropTarget={dropTarget}
                      moveBusy={moveBusy || renumberBusy}
                      onDragStartTitle={handleDragStartTitle}
                      onDragStartPosition={handleDragStartPosition}
                      onDragEnd={handleDragEnd}
                      onTitleDragOver={handleTitleDragOver}
                      onTitleDragLeave={handleTitleDragLeave}
                      onTitleDrop={handleTitleDrop}
                      onPositionDragOver={handlePositionDragOver}
                      onPositionDragLeave={handlePositionDragLeave}
                      onPositionDrop={handlePositionDrop}
                      inlineBusyKey={inlineBusyKey}
                      onInlinePosition={updatePositionInline}
                      onInlineTitle={updateTitleInline}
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
                <p>
                  Kostenvoranschlag, Angebot und Auftragsbestätigung als PDF-Datei ausgeben. Jedes Ausgeben erzeugt ein neues
                  Dokument mit der nächsten Nummer (z. B. AN-2026-0002) und einer neuen Datei. Ist die Vorkalkulation mit einem
                  Projekt verknüpft, wird jedes Dokument automatisch in der Bauakte unter „Pläne und Dateien“ gespeichert (nur
                  Admin &amp; Bauleiter).
                </p>
              </div>
            </div>
            {positionCount === 0 && (
              <p className="field-hint kalk-doc-hint">
                Lege zuerst Positionen im Leistungsverzeichnis an – danach stehen die PDF-Dokumente zur Verfügung.
              </p>
            )}
            <div className="kalk-doc-grid">
              {KALK_DOCS.map((d) => {
                const docsOfType = (kalk.documents || []).filter((x) => x.doc_type === d.key);
                const existing = docsOfType.length ? docsOfType[docsOfType.length - 1] : null;
                const busy = docBusy === d.key;
                return (
                  <div key={d.key} className="kalk-doc-card">
                    <span className="kalk-doc-icon">
                      <FileText size={20} />
                    </span>
                    <div className="kalk-doc-info">
                      <strong>{kalkDocLabel(d.key, kalk.kind || 'kalkulation')}</strong>
                      <span className="cell-sub">
                        {existing ? `${existing.doc_number} · ${fmtDate(existing.doc_date)}` : 'Noch nicht ausgegeben'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => downloadDocument(d.key)}
                      disabled={Boolean(docBusy) || positionCount === 0}
                      title={
                        existing
                          ? 'Erzeugt ein neues Dokument mit der nächsten Nummer als neue Datei'
                          : 'Dokument als PDF ausgeben'
                      }
                    >
                      {busy ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}
                      {existing ? 'Erneut ausgeben' : 'Als PDF'}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="kalk-efb-row">
              <div className="kalk-efb-info">
                <strong>EFB-Formblätter</strong>
                <span className="cell-sub">
                  EFB 221 (Preisermittlung bei Zuschlagskalkulation) und EFB 223 (Aufgliederung der Einheitspreise) –
                  automatisch aus dieser Kalkulation ausgefüllt, jederzeit abrufbar.
                </span>
              </div>
              <div className="kalk-efb-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => downloadEfb('efb221')}
                  disabled={Boolean(docBusy) || positionCount === 0}
                  title="EFB 221 – Preisermittlung bei Zuschlagskalkulation als PDF ausgeben"
                >
                  {docBusy === 'efb221' ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />} EFB 221
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => downloadEfb('efb223')}
                  disabled={Boolean(docBusy) || positionCount === 0}
                  title="EFB 223 – Aufgliederung der Einheitspreise als PDF ausgeben"
                >
                  {docBusy === 'efb223' ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />} EFB 223
                </button>
              </div>
            </div>
            {docError && <div className="alert alert-error kalk-doc-error">{docError}</div>}
          </section>
        </div>

        <aside className="kalk-col-side">
          <section className="card kalk-calc-card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Preisermittlung</h3>
                <p>
                  {calc.method === 'zuschlag2'
                    ? 'Zuschlagskalkulation 2: EKT + BGK = HK; + AGK = SK; + WuG = Kalkulationspreis'
                    : 'Zuschlagskalkulation 1: EKT + BGK + AGK + WuG = Kalkulationspreis'}
                </p>
              </div>
              <span className="badge badge-blue">
                <span className="badge-dot" />
                {KALK_ANSATZ_METHODS.find(([v]) => v === calc.method)?.[1] || calc.method}
              </span>
            </div>
            {usedCategories.length === 0 ? (
              <p className="field-hint">
                Noch keine kalkulierten Positionen – füge bei einer LV-Position Teilleistungen aus den Stammdaten hinzu.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table kalk-calc-table">
                  <thead>
                    <tr>
                      <th>Kostenart</th>
                      <th className="num">EKT</th>
                      <th className="num">BGK</th>
                      <th className="num">AGK</th>
                      <th className="num">WuG</th>
                      <th className="num">Netto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usedCategories.map((c) => (
                      <tr key={c.category}>
                        <td>
                          <CategoryBadge category={c.category} />
                        </td>
                        <td className="num nowrap">{fmtEuro(c.base)}</td>
                        <td className="num nowrap">{fmtEuro(c.bgk)}</td>
                        <td className="num nowrap">{fmtEuro(c.agk)}</td>
                        <td className="num nowrap">{fmtEuro(c.wug)}</td>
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
                <span>EKT (Einzelkosten der Teilleistungen)</span>
                <span>{fmtEuro(calc.base_total)}</span>
              </div>
              <div>
                <span>+ BGK (Baustellengemeinkosten)</span>
                <span>{fmtEuro(calc.bgk_total)}</span>
              </div>
              <div>
                <span>= Herstellkosten (HK)</span>
                <strong>{fmtEuro(calc.herstellkosten_total)}</strong>
              </div>
              <div>
                <span>+ AGK (Allgemeine Geschäftskosten)</span>
                <span>{fmtEuro(calc.agk_total)}</span>
              </div>
              <div>
                <span>= Selbstkosten (SK)</span>
                <strong>{fmtEuro(calc.selbstkosten_total)}</strong>
              </div>
              <div>
                <span>+ WuG (Wagnis und Gewinn)</span>
                <span>{fmtEuro(calc.wug_total)}</span>
              </div>
              {Math.abs(Number(calc.price_adjustment_total) || 0) >= 0.005 && (
                <div className="kalk-price-adjust">
                  <span>+/- Manuelle Preisänderung (EP-Override)</span>
                  <span>{fmtEuro(calc.price_adjustment_total)}</span>
                </div>
              )}
              <div className="is-net">
                <span>Kalkulationspreis netto</span>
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

          {calc.method === 'zuschlag1' && calc.db && (
            <section className="card kalk-db-card">
              <div className="card-head">
                <div>
                  <h3>Deckungsbeitragsrechnung</h3>
                  <p>Umsatz − Herstellkosten = DB; DB − Fixkosten (AGK) bzw. Soll-/Ziel-DB = Ergebnis</p>
                </div>
              </div>
              <div className="kalk-summary kalk-db-summary">
                <div>
                  <span>Umsatz (Kalkulationspreis netto)</span>
                  <span>{fmtEuro(calc.db.umsatz)}</span>
                </div>
                <div>
                  <span>− Herstellkosten (EKT + BGK)</span>
                  <span>{fmtEuro(calc.db.herstellkosten)}</span>
                </div>
                <div className="is-net">
                  <span>= Deckungsbeitrag (DB)</span>
                  <strong>{fmtEuro(calc.db.deckungsbeitrag)}</strong>
                </div>
                <div>
                  <span>− Fixkosten (AGK) {fmtNum(calc.db.fixkosten_pct_umsatz, 2)} % vom Umsatz</span>
                  <span>{fmtEuro(calc.db.fixkosten)}</span>
                </div>
                <div className={calc.db.ergebnis_fixkosten >= 0 ? 'kalk-db-pos' : 'kalk-db-neg'}>
                  <span>= Gewinn/Verlust nach Fixkosten</span>
                  <strong>{fmtEuro(calc.db.ergebnis_fixkosten)}</strong>
                </div>
                <div className="kalk-db-hours">
                  <span>Baustellenstunden (Lohn)</span>
                  <strong>{fmtNum(calc.db.baustellenstunden, 2)} Std.</strong>
                </div>
                <div>
                  <span>− Soll-DB {fmtNum(calc.db.soll_db_std, 2)} €/Std. × Stunden</span>
                  <span>{fmtEuro(calc.db.soll_db_ergebnis)}</span>
                </div>
                <div>
                  <span>− Ziel-DB {fmtNum(calc.db.ziel_db_std, 2)} €/Std. × Stunden</span>
                  <span>{fmtEuro(calc.db.ziel_db_ergebnis)}</span>
                </div>
                {calc.db.ziel_db_stunden !== null && (
                  <div>
                    <span>Stunden bis Ziel-DB (DB ÷ Ziel-DB/Std.)</span>
                    <span>{fmtNum(calc.db.ziel_db_stunden, 2)} Std.</span>
                  </div>
                )}
                {calc.db.soll_db_stunden !== null && (
                  <div>
                    <span>Stunden bis Soll-DB (DB ÷ Soll-DB/Std.)</span>
                    <span>{fmtNum(calc.db.soll_db_stunden, 2)} Std.</span>
                  </div>
                )}
              </div>
              <p className="field-hint">
                Soll-DB/Std. deckt alle Kosten; Ziel-DB/Std. enthält zusätzlich das Gewinnziel. Die Fixkosten (AGK) werden
                in % vom Umsatz vom Deckungsbeitrag abgezogen.
              </p>
            </section>
          )}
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
          stammdatenPositionen={stammdatenPositionen}
          onClose={() => setPositionModal(null)}
          onSaved={reload}
        />
      )}

      {calcPosition && (
        <KalkulationPositionCalc
          key={calcPosition.id}
          kalkulation={kalk}
          position={calcPosition}
          positions={kalk.positions}
          stammdaten={stammdaten}
          stammdatenPositionen={stammdatenPositionen}
          materialQuellen={materialQuellen}
          stockQuellen={stockQuellen}
          deviceQuellen={deviceQuellen}
          kataloge={kataloge}
          onSelectPosition={setCalcPositionId}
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

      {preisanfrageOpen && (
        <KalkulationPreisanfrage kalk={kalk} onClose={() => setPreisanfrageOpen(false)} />
      )}

      {uebernahmeOpen && (
        <KalkulationUebernahmeModal
          kalkulation={kalk}
          onClose={() => setUebernahmeOpen(false)}
          onImported={(res) => {
            if (res?.kalkulation) setData(res);
            reload();
          }}
        />
      )}

      {verlaufOpen && (
        <VerlaufModal
          title="Verlauf der Vorkalkulation"
          subtitle={`${kalk.kalkulation_number} · ${kalk.title}`}
          path={`/kalkulation/${kalk.id}/historie`}
          onClose={() => setVerlaufOpen(false)}
        />
      )}

      {lvHeaderOpen && (
        <KalkLvHeaderModal
          kalkulation={kalk}
          onClose={() => setLvHeaderOpen(false)}
          onSaved={reload}
        />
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
          confirmLabel={kalk.kind === 'nachtrag' ? 'Nachtrag beauftragen' : 'Auftrag anlegen'}
          busy={auftragBusy}
          error={auftragError}
          onCancel={() => setAuftragOpen(false)}
          onConfirm={confirmAuftrag}
        >
          {kalk.kind === 'nachtrag' ? (
            <>
              <p>
                Der Nachtrag <strong>„{kalk.title}“</strong> wird als <strong>beauftragt</strong> markiert (Status
                „Beauftragt“, mit heutigem Auftragsdatum). Sein Leistungsverzeichnis wird automatisch in das Projekt{' '}
                <strong>{project?.project_number || ''}</strong> übernommen und in den Projektdetails im Bereich
                „Nachträge“ angezeigt.
              </p>
              <p>
                Die Nachtragspositionen stehen anschließend im <strong>Bautagebuch</strong> zur Zeiterfassung zur
                Verfügung.
              </p>
              <p className="muted">
                Positionen: {positionCount}
                {openCount > 0 ? ` (${openCount} noch nicht kalkuliert)` : ''} · Netto {fmtEuro(calc.net_total)} · Brutto{' '}
                {fmtEuro(calc.gross_total)}.
              </p>
            </>
          ) : (
            <>
              <p>
                Aus der Vorkalkulation <strong>„{kalk.title}“</strong> wird automatisch ein <strong>Projekt</strong> im Bereich
                Projekte angelegt. Das Leistungsverzeichnis (Angebot) wird mit allen Gliederungsebenen und kalkulierten
                Preisen ins Projekt übernommen.
              </p>
              <p>
                Kopien von <strong>Angebot</strong> und <strong>Auftragsbestätigung</strong> (sowie vom{' '}
                <strong>Kostenvoranschlag</strong>, falls vorhanden) werden als PDF-Dateien unter „Pläne und Dateien“ des
                Projekts abgelegt – für Mitarbeiter nicht sichtbar.
              </p>
              <p className="muted">
                Positionen: {positionCount}
                {openCount > 0 ? ` (${openCount} noch nicht kalkuliert – werden ohne Preis übernommen)` : ''} · Netto{' '}
                {fmtEuro(calc.net_total)} · Brutto {fmtEuro(calc.gross_total)}. Die Projektnummer wird automatisch vergeben
                (GA-Jahr-NNN).
              </p>
            </>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
