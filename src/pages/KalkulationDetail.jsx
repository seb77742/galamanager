import { useEffect, useState } from 'react';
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
  Layers,
  Calculator,
} from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum, fmtTimestampDate } from '../lib/format.js';
import { KALK_CATEGORIES, KALK_CATEGORY_MAP, KALK_DOCS, KALK_UNITS, customerAddress } from '../lib/kalkulation.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

function CategoryBadge({ category }) {
  const c = KALK_CATEGORY_MAP[category] || { label: category || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${c.tone}`}>
      <span className="badge-dot" />
      {c.label}
    </span>
  );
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

// --- Position hinzufügen / bearbeiten ---

function KalkulationItemModal({ kalkulation, stammdaten, item, defaultCategory, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    category: item?.category || defaultCategory || 'lohn',
    stammdaten_id: item?.stammdaten_id ? String(item.stammdaten_id) : '',
    description: item?.description || '',
    quantity: item ? String(item.quantity) : '1',
    unit: item?.unit || '',
    unit_cost: item ? String(item.unit_cost) : '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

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
    }));
  }

  const catMeta = KALK_CATEGORY_MAP[form.category] || KALK_CATEGORIES[0];
  const pct = Number(kalkulation[catMeta.surchargeField]) || 0;
  const cost = Number(String(form.unit_cost).replace(',', '.'));
  const qty = Number(String(form.quantity).replace(',', '.'));
  const epSale = Number.isFinite(cost) ? Math.round(cost * (1 + pct / 100) * 10000) / 10000 : null;
  const lineNet =
    Number.isFinite(cost) && Number.isFinite(qty) ? Math.round(qty * epSale * 100) / 100 : null;
  const categoryStamm = stammdaten.filter((s) => s.category === form.category);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.description.trim()) return setError('Bitte eine Bezeichnung angeben.');
    if (!Number.isFinite(qty) || qty < 0) return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    if (!Number.isFinite(cost) || cost < 0) {
      return setError('Bitte gültige Einzelkosten angeben (0 oder größer).');
    }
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
      if (isEdit) {
        await api(`/kalkulation/${kalkulation.id}/items/${item.id}`, { method: 'PUT', body });
        toast('Position wurde aktualisiert.');
      } else {
        await api(`/kalkulation/${kalkulation.id}/items`, { method: 'POST', body });
        toast('Position wurde hinzugefügt.');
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
      title={isEdit ? 'Position bearbeiten' : 'Position hinzufügen'}
      subtitle="Kostenart, Menge und Einzelkosten (netto) – der Zuschlag kommt aus der Kalkulation"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Kostenart" required>
            <select value={form.category} onChange={onChangeCategory}>
              {KALK_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Aus Stammdaten"
            hint="übernimmt Bezeichnung, Einheit und Preis – danach frei änderbar"
          >
            <select value={form.stammdaten_id} onChange={onPickStamm}>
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
              placeholder={catMeta.key === 'lohn' ? 'z. B. Facharbeiter GaLaBau' : 'z. B. Leistung / Position'}
              autoFocus={!isEdit}
              required
            />
          </Field>
          <Field label="Menge" required>
            <input type="number" min="0" step="0.01" value={form.quantity} onChange={set('quantity')} required />
          </Field>
          <Field label="Einheit" required>
            <input value={form.unit} onChange={set('unit')} list="kalk-item-units" placeholder="z. B. h, m², Stück" />
            <datalist id="kalk-item-units">
              {KALK_UNITS.map((u) => (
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
              required
            />
          </Field>
        </div>
        {categoryStamm.length === 0 && (
          <p className="field-hint kalk-item-hint">
            Für die Kostenart „{catMeta.label}“ sind noch keine Stammdaten angelegt – du kannst die Position manuell
            erfassen oder{' '}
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
            <span>Verkaufspreis je Einheit</span>
            <strong>{epSale === null ? '–' : fmtEuroUnit(epSale)}</strong>
          </div>
          <div>
            <span>Verkaufspreis netto gesamt</span>
            <strong>{lineNet === null ? '–' : fmtEuro(lineNet)}</strong>
          </div>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Position hinzufügen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Zuschlagssätze der Vorkalkulation (Werte kommen aus der geladenen Kalkulation, Remount über key bei Änderungen)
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
  const [itemModal, setItemModal] = useState(null);
  const [deletingItem, setDeletingItem] = useState(null);
  const [itemDeleteBusy, setItemDeleteBusy] = useState(false);
  const [itemDeleteError, setItemDeleteError] = useState('');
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

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function retry() {
    setLoading(true);
    reload();
  }

  async function confirmDeleteItem() {
    if (!deletingItem || !kalk) return;
    setItemDeleteBusy(true);
    setItemDeleteError('');
    try {
      await api(`/kalkulation/${kalk.id}/items/${deletingItem.id}`, { method: 'DELETE' });
      toast('Position wurde gelöscht.');
      setDeletingItem(null);
      reload();
    } catch (err) {
      setItemDeleteError(err.message);
    } finally {
      setItemDeleteBusy(false);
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
              <FileText size={15} /> {kalk.items.length} {kalk.items.length === 1 ? 'Position' : 'Positionen'}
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
                disabled={kalk.items.length === 0}
                title={kalk.items.length === 0 ? 'Zuerst Positionen anlegen' : undefined}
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
                <h3>Positionen</h3>
                <p>Leistungen, Mengen und Einzelkosten (netto) je Kostenart – Zuschläge kommen aus der Kalkulation.</p>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setItemModal({ item: null, category: 'lohn' })}
              >
                <Plus size={15} /> Position hinzufügen
              </button>
            </div>
            {kalk.items.length === 0 ? (
              <EmptyState
                icon={Layers}
                title="Noch keine Positionen"
                text="Lege Positionen aus deinen Stammdaten (Lohn, Material, Gerät, Pflanze, Fremdunternehmer, Sonstiges) an oder erfasse sie manuell."
                action={
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setItemModal({ item: null, category: 'lohn' })}
                  >
                    <Plus size={16} /> Position hinzufügen
                  </button>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="table kalk-items-table">
                  <thead>
                    <tr>
                      <th>Pos.</th>
                      <th>Kostenart</th>
                      <th>Bezeichnung</th>
                      <th className="num">Menge</th>
                      <th>Einheit</th>
                      <th className="num">EP Einzelkosten</th>
                      <th className="num">Einzelkosten</th>
                      <th className="num">Zuschlag</th>
                      <th className="num">EP Verkauf</th>
                      <th className="num">Verkaufspreis</th>
                      <th className="actions-col">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kalk.items.map((it, idx) => (
                      <tr key={it.id}>
                        <td className="nowrap muted">{idx + 1}</td>
                        <td>
                          <CategoryBadge category={it.category} />
                        </td>
                        <td className="kalk-item-desc">{it.description}</td>
                        <td className="num nowrap">{fmtNum(it.quantity, 2)}</td>
                        <td>{it.unit || '–'}</td>
                        <td className="num nowrap">{fmtEuroUnit(it.unit_cost)}</td>
                        <td className="num nowrap">{fmtEuro(it.base_cost)}</td>
                        <td className="num nowrap">
                          {fmtNum(it.surcharge_pct, 2)} %
                          <span className="cell-sub kalk-cell-sub">{fmtEuro(it.surcharge_amount)}</span>
                        </td>
                        <td className="num nowrap">{fmtEuroUnit(it.unit_price)}</td>
                        <td className="num nowrap">
                          <strong>{fmtEuro(it.net_price)}</strong>
                        </td>
                        <td className="actions-col">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Position bearbeiten"
                              onClick={() => setItemModal({ item: it, category: it.category })}
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Position löschen"
                              onClick={() => {
                                setItemDeleteError('');
                                setDeletingItem(it);
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Dokumente</h3>
                <p>Kostenvoranschlag, Angebot, Auftragsbestätigung und Rechnung als PDF-Datei ausgeben.</p>
              </div>
            </div>
            {kalk.items.length === 0 && (
              <p className="field-hint kalk-doc-hint">
                Lege zuerst Positionen an – danach stehen die PDF-Dokumente zur Verfügung.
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
                        {existing
                          ? `${existing.doc_number} · ${fmtDate(existing.doc_date)}`
                          : 'Noch nicht ausgegeben'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => downloadDocument(d.key)}
                      disabled={Boolean(docBusy) || kalk.items.length === 0}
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
              <p className="field-hint">Noch keine Positionen – die Kalkulation erscheint nach dem Anlegen.</p>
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

      {itemModal && (
        <KalkulationItemModal
          kalkulation={kalk}
          stammdaten={stammdaten}
          item={itemModal.item}
          defaultCategory={itemModal.category}
          onClose={() => setItemModal(null)}
          onSaved={reload}
        />
      )}

      {deletingItem && (
        <ConfirmDialog
          title="Position löschen?"
          confirmLabel="Position löschen"
          busy={itemDeleteBusy}
          error={itemDeleteError}
          onCancel={() => setDeletingItem(null)}
          onConfirm={confirmDeleteItem}
        >
          <p>
            Soll die Position <strong>„{deletingItem.description}“</strong> wirklich gelöscht werden?
          </p>
          <p className="muted">Die Kalkulation wird danach neu berechnet.</p>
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
              : 'Alle Positionen und ausgegebenen Dokumente dieser Vorkalkulation werden entfernt.'}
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
            Projekte angelegt. Das Angebot wird als <strong>Leistungsverzeichnis</strong> im Projekt hinterlegt.
          </p>
          <p className="muted">
            Positionen: {kalk.items.length} · Netto {fmtEuro(calc.net_total)} · Brutto {fmtEuro(calc.gross_total)}. Die
            Projektnummer wird automatisch vergeben (GA-Jahr-NNN).
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
