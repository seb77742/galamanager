import { useEffect, useMemo, useState } from 'react';
import {
  Upload,
  Search,
  Pencil,
  Trash2,
  RefreshCw,
  FileText,
  Send,
  ExternalLink,
  Inbox,
  Sparkles,
  FilterX,
} from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from './ui.jsx';

const STATUS_META = {
  neu: { label: 'Neu', tone: 'amber' },
  geprueft: { label: 'Geprüft', tone: 'blue' },
  freigegeben: { label: 'Freigegeben', tone: 'green' },
  abgelehnt: { label: 'Abgelehnt', tone: 'red' },
};
const DOC_TYPES = [
  ['rechnung', 'Rechnung'],
  ['gutschrift', 'Gutschrift'],
  ['sonstiges', 'Sonstiges'],
];
const SOURCE_LABELS = {
  'e-rechnung-xml': 'E-Rechnung (XML)',
  'pdf-text': 'PDF-Text',
  'pdf-text+ki': 'PDF-Text + KI',
  xml: 'XML',
  'ki-ocr': 'KI/OCR (Bild)',
  manuell: 'Manuell',
};
const MAX_BYTES = 15 * 1024 * 1024;

function fmtAmount(value, currency = 'EUR') {
  if (value === null || value === undefined || value === '') return '–';
  const n = Number(value);
  if (!Number.isFinite(n)) return '–';
  try {
    return new Intl.NumberFormat('de-DE', { style: 'currency', currency: currency || 'EUR' }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency || ''}`.trim();
  }
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function fmtDateTime(value) {
  if (!value) return '–';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

function statusBadge(status) {
  const meta = STATUS_META[status] || { label: status || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${meta.tone}`}>
      <span className="badge-dot" />
      {meta.label}
    </span>
  );
}

function docToForm(doc) {
  return {
    title: doc.title || '',
    status: doc.status || 'neu',
    document_type: doc.document_type || 'rechnung',
    supplier_name: doc.supplier_name || '',
    invoice_number: doc.invoice_number || '',
    invoice_date: doc.invoice_date || '',
    due_date: doc.due_date || '',
    service_date: doc.service_date || '',
    net_amount: doc.net_amount ?? '',
    tax_amount: doc.tax_amount ?? '',
    gross_amount: doc.gross_amount ?? '',
    tax_rate: doc.tax_rate ?? '',
    currency: doc.currency || 'EUR',
    project_id: doc.project_id ? String(doc.project_id) : '',
    address_id: doc.address_id ? String(doc.address_id) : '',
    note: doc.note || '',
  };
}

function InboxUploadModal({ onClose, onSaved }) {
  const toast = useToast();
  const [file, setFile] = useState(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function onPick(e) {
    setError('');
    const f = e.target.files?.[0] || null;
    if (f && f.size > MAX_BYTES) {
      setFile(null);
      setError('Die Datei ist zu groß (max. 15 MB).');
      return;
    }
    setFile(f);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!file) return setError('Bitte eine Datei auswählen.');
    setBusy(true);
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Die Datei konnte nicht gelesen werden.'));
        reader.readAsDataURL(file);
      });
      const res = await api('/inbox', {
        method: 'POST',
        body: {
          filename: file.name,
          mime_type: file.type,
          data_base64: dataUrl.split(',')[1] || '',
          note,
        },
      });
      const doc = res.document;
      const unknown = !doc?.supplier_name && !doc?.invoice_number && !doc?.gross_amount;
      toast(
        unknown
          ? 'Beleg wurde hochgeladen – Felder konnten nicht automatisch erkannt werden, bitte prüfen.'
          : 'Beleg wurde hochgeladen und automatisch ausgelesen.'
      );
      onSaved(doc);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Beleg hochladen" subtitle="Digitaler Posteingang · Rechnung, Gutschrift oder Beleg" onClose={busy ? undefined : onClose} size="md">
      <form onSubmit={submit} className="form">
        <div className="accounting-upload-box">
          <div className="accounting-upload-icon">
            <Upload size={26} />
          </div>
          <div>
            <strong>PDF, JPG/PNG/WebP oder XML (E-Rechnung)</strong>
            <p className="cell-sub">Max. 15 MB. E-Rechnungen (XRechnung/ZUGFeRD) und PDFs werden automatisch ausgelesen; für Bilder ist optional ein KI-/OCR-Dienst konfigurierbar.</p>
          </div>
        </div>
        <Field label="Datei" required>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp,.xml,application/pdf,image/jpeg,image/png,image/webp,application/xml,text/xml"
            onChange={onPick}
            disabled={busy}
          />
        </Field>
        {file && (
          <div className="dn-picked">
            <span className="dn-picked-doc" aria-hidden="true">
              <FileText size={34} />
            </span>
            <div className="dn-picked-info">
              <strong>{file.name}</strong>
              <span className="cell-sub">{fmtSize(file.size)}</span>
            </div>
          </div>
        )}
        <Field label="Notiz" hint="optional">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Eingangsrechnung Muster GmbH" disabled={busy} />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Wird hochgeladen …' : 'Hochladen & auslesen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function InboxEditModal({ doc, addresses, projects, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => docToForm(doc));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [lexBusy, setLexBusy] = useState(false);
  const supplierAddresses = addresses.filter((a) => a.type === 'lieferant' || a.type === 'kunde');
  const synced = Boolean(doc.lexware_voucher_id || doc.lexware_file_id);

  function set(key) {
    return (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  }

  function payloadFromForm() {
    return {
      ...form,
      project_id: form.project_id || null,
      address_id: form.address_id || null,
    };
  }

  async function persistFields() {
    const res = await api(`/inbox/${doc.id}`, { method: 'PUT', body: payloadFromForm() });
    return res.document;
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const updated = await persistFields();
      toast('Beleg wurde aktualisiert.');
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function analyze() {
    setError('');
    setAnalyzing(true);
    try {
      const res = await api(`/inbox/${doc.id}/analyze`, { method: 'POST' });
      setForm(docToForm(res.document));
      onSaved(res.document);
      toast('Automatische Erkennung wurde erneut ausgeführt.');
    } catch (err) {
      setError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  async function sendToLexware() {
    setError('');
    setLexBusy(true);
    try {
      const updatedFields = await persistFields();
      const res = await api(`/inbox/${updatedFields.id}/lexware`, { method: 'POST' });
      setForm(docToForm(res.document));
      toast('Beleg wurde an Lexware Office übertragen.');
      onSaved(res.document);
    } catch (err) {
      setError(err.message);
    } finally {
      setLexBusy(false);
    }
  }

  return (
    <Modal
      title={doc.title || 'Beleg bearbeiten'}
      subtitle={`${doc.filename} · ${fmtSize(doc.size_bytes)} · ${doc.created_by_name || '–'} · ${fmtDateTime(doc.created_at)}`}
      onClose={busy || lexBusy || analyzing ? undefined : onClose}
      size="xl"
    >
      <form onSubmit={submit} className="form">
        <div className="accounting-extract-box">
          <div className="accounting-extract-icon">
            <Sparkles size={18} />
          </div>
          <div className="accounting-extract-text">
            <strong>
              {SOURCE_LABELS[doc.extraction_source] || doc.extraction_source || 'Manuell'}
              {doc.extraction_confidence !== null && doc.extraction_confidence !== undefined
                ? ` · ${Math.round(Number(doc.extraction_confidence) * 100)} % erkannt`
                : ''}
            </strong>
            {doc.extraction_note && <span className="cell-sub cell-block">{doc.extraction_note}</span>}
          </div>
          <div className="accounting-extract-actions">
            <a className="btn btn-sm btn-ghost" href={`/api/inbox/${doc.id}/file`} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Original
            </a>
            <button type="button" className="btn btn-sm btn-ghost" onClick={analyze} disabled={analyzing || busy || lexBusy}>
              <Sparkles size={14} /> {analyzing ? 'Erkenne …' : 'Erneut erkennen'}
            </button>
          </div>
        </div>

        <div className="form-grid form-grid-3">
          <Field label="Status">
            <select value={form.status} onChange={set('status')}>
              {Object.entries(STATUS_META).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Belegart">
            <select value={form.document_type} onChange={set('document_type')}>
              {DOC_TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bezeichnung" hint="optional">
            <input value={form.title} onChange={set('title')} placeholder="z. B. Rechnung Baustoffe" />
          </Field>
        </div>

        <div className="form-grid form-grid-2">
          <Field label="Lieferant / Absender">
            <input value={form.supplier_name} onChange={set('supplier_name')} placeholder="Name des Lieferanten" />
          </Field>
          <Field label="Adresse (Lieferant/Kunde)" hint="optional – Verknüpfung zum Adressverzeichnis">
            <select value={form.address_id} onChange={set('address_id')}>
              <option value="">Keine Verknüpfung</option>
              {supplierAddresses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.city ? ` · ${a.city}` : ''} ({a.type === 'lieferant' ? 'Lieferant' : 'Kunde'})
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="form-grid form-grid-2">
          <Field label="Projekt" hint="optional – Zuordnung zu einer Baustelle">
            <select value={form.project_id} onChange={set('project_id')}>
              <option value="">Kein Projekt</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_number} · {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Rechnungsnummer">
            <input value={form.invoice_number} onChange={set('invoice_number')} placeholder="z. B. RE-2026-001" />
          </Field>
        </div>

        <div className="form-grid form-grid-3">
          <Field label="Rechnungsdatum">
            <input type="date" value={form.invoice_date} onChange={set('invoice_date')} />
          </Field>
          <Field label="Leistungsdatum" hint="optional">
            <input type="date" value={form.service_date} onChange={set('service_date')} />
          </Field>
          <Field label="Fällig am" hint="optional">
            <input type="date" value={form.due_date} onChange={set('due_date')} />
          </Field>
        </div>

        <div className="form-grid form-grid-4">
          <Field label="Netto" hint="EUR">
            <input type="number" step="0.01" value={form.net_amount} onChange={set('net_amount')} placeholder="0,00" />
          </Field>
          <Field label="Steuer">
            <input type="number" step="0.01" value={form.tax_amount} onChange={set('tax_amount')} placeholder="0,00" />
          </Field>
          <Field label="Brutto">
            <input type="number" step="0.01" value={form.gross_amount} onChange={set('gross_amount')} placeholder="0,00" />
          </Field>
          <Field label="Steuersatz %">
            <input type="number" step="0.01" value={form.tax_rate} onChange={set('tax_rate')} placeholder="19" />
          </Field>
        </div>

        <div className="form-grid form-grid-2">
          <Field label="Währung">
            <input value={form.currency} onChange={set('currency')} maxLength={3} placeholder="EUR" />
          </Field>
          <Field label="Notiz" hint="optional">
            <input value={form.note} onChange={set('note')} placeholder="z. B. Zahlungsziel, Kostenstelle" />
          </Field>
        </div>

        {synced && (
          <div className="alert alert-info accounting-sync-info">
            <strong>In Lexware Office hinterlegt:</strong> Beleg-ID {doc.lexware_voucher_id || doc.lexware_file_id} · übertragen am{' '}
            {fmtDateTime(doc.lexware_synced_at)}
          </div>
        )}
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          {!synced && (
            <button
              type="button"
              className="btn btn-ghost push-left"
              onClick={sendToLexware}
              disabled={busy || lexBusy || analyzing}
              title="Felder speichern und den Beleg als Buchhaltungsbeleg an Lexware Office übertragen"
            >
              <Send size={15} /> {lexBusy ? 'Übertrage …' : 'An Lexware Office senden'}
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy || lexBusy || analyzing}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || lexBusy || analyzing}>
            {busy ? 'Speichern …' : 'Speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function AccountingInbox() {
  const toast = useToast();
  const [docs, setDocs] = useState([]);
  const [counts, setCounts] = useState({ alle: 0, neu: 0, geprueft: 0, freigegeben: 0, abgelehnt: 0 });
  const [addresses, setAddresses] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [editDoc, setEditDoc] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/inbox'), api('/addresses'), api('/projects')])
      .then(([d, a, p]) => {
        if (!alive) return;
        setDocs(d.documents || []);
        setCounts(d.counts || { alle: 0, neu: 0, geprueft: 0, freigegeben: 0, abgelehnt: 0 });
        setAddresses(a.addresses || []);
        setProjects(p.projects || []);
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
  }, [reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function handleSaved(updatedDoc) {
    reload();
    if (updatedDoc && editDoc) setEditDoc((cur) => (cur && cur.id === updatedDoc.id ? updatedDoc : cur));
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return docs.filter((d) => {
      if (statusFilter && d.status !== statusFilter) return false;
      if (!q) return true;
      return [d.filename, d.title, d.supplier_name, d.invoice_number, d.project_name, d.address_name, d.note]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [docs, search, statusFilter]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/inbox/${deleting.id}`, { method: 'DELETE' });
      toast(`Beleg „${deleting.title || deleting.filename}“ wurde gelöscht.`);
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Posteingang wird geladen …" />;

  return (
    <div className="accounting-tab">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Posteingang konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setLoading(true); reload(); }}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="page-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Lieferant, Rechnungsnummer, Projekt suchen …"
            aria-label="Posteingang durchsuchen"
          />
        </div>
        <select
          className="toolbar-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Nach Status filtern"
        >
          <option value="">Alle Status</option>
          {Object.entries(STATUS_META).map(([value, meta]) => (
            <option key={value} value={value}>
              {meta.label} ({counts[value] || 0})
            </option>
          ))}
        </select>
        <span className="toolbar-count">{filtered.length} Belege</span>
        <div className="spacer" />
        <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
          <Upload size={16} /> Beleg hochladen
        </button>
      </div>

      <div className="accounting-stats">
        {[
          ['neu', 'Neu', 'amber'],
          ['geprueft', 'Geprüft', 'blue'],
          ['freigegeben', 'Freigegeben', 'green'],
          ['abgelehnt', 'Abgelehnt', 'red'],
        ].map(([key, label, tone]) => (
          <button
            key={key}
            type="button"
            className={`accounting-stat ${statusFilter === key ? 'is-active' : ''}`}
            onClick={() => setStatusFilter((cur) => (cur === key ? '' : key))}
          >
            <span className={`accounting-stat-dot tone-${tone}`} />
            <span>{label}</span>
            <strong>{counts[key] || 0}</strong>
          </button>
        ))}
      </div>

      <div className="card">
        {filtered.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={docs.length === 0 ? 'Noch keine Belege im Posteingang' : 'Keine Belege gefunden'}
            text={
              docs.length === 0
                ? 'Lade Eingangsrechnungen, Gutschriften oder Belege als PDF, Bild oder XML-E-Rechnung hoch. Die Felder werden automatisch erkannt und können vor der Übertragung an Lexware Office geprüft werden.'
                : 'Passe Suche oder Statusfilter an, um andere Belege zu sehen.'
            }
            action={
              docs.length === 0 ? (
                <button type="button" className="btn btn-primary" onClick={() => setUploadOpen(true)}>
                  <Upload size={16} /> Beleg hochladen
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setSearch('');
                    setStatusFilter('');
                  }}
                >
                  <FilterX size={16} /> Filter zurücksetzen
                </button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table accounting-table">
              <thead>
                <tr>
                  <th>Beleg</th>
                  <th>Lieferant</th>
                  <th>Rechnungsnr.</th>
                  <th>Datum</th>
                  <th className="num">Brutto</th>
                  <th>Projekt</th>
                  <th>Status</th>
                  <th>Lexware</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <span className="cell-activity">{d.title || d.filename}</span>
                      <span className="cell-sub cell-block">
                        {d.title ? `${d.filename} · ` : ''}
                        {SOURCE_LABELS[d.extraction_source] || d.extraction_source || 'Manuell'}
                      </span>
                    </td>
                    <td>{d.supplier_name || d.address_name || <span className="muted">–</span>}</td>
                    <td>{d.invoice_number || <span className="muted">–</span>}</td>
                    <td className="nowrap">{d.invoice_date ? new Date(`${d.invoice_date}T12:00:00`).toLocaleDateString('de-DE') : '–'}</td>
                    <td className="num nowrap">
                      {d.gross_amount !== null && d.gross_amount !== undefined ? (
                        <strong>{fmtAmount(d.gross_amount, d.currency)}</strong>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      {d.project_name ? (
                        <>
                          <span>{d.project_name}</span>
                          <span className="cell-sub cell-block">{d.project_number}</span>
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>{statusBadge(d.status)}</td>
                    <td>
                      {d.lexware_voucher_id || d.lexware_file_id ? (
                        <span className="badge badge-green">
                          <span className="badge-dot" />
                          Übertragen
                        </span>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="actions-col">
                      <div className="row-actions">
                        <button type="button" className="icon-btn" title="Beleg bearbeiten" onClick={() => setEditDoc(d)}>
                          <Pencil size={16} />
                        </button>
                        <a
                          className="icon-btn"
                          href={`/api/inbox/${d.id}/file`}
                          target="_blank"
                          rel="noreferrer"
                          title="Original öffnen"
                        >
                          <ExternalLink size={16} />
                        </a>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Beleg löschen"
                          onClick={() => {
                            setDeleteError('');
                            setDeleting(d);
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
      </div>

      {uploadOpen && <InboxUploadModal onClose={() => setUploadOpen(false)} onSaved={() => reload()} />}
      {editDoc && (
        <InboxEditModal
          doc={editDoc}
          addresses={addresses}
          projects={projects}
          onClose={() => setEditDoc(null)}
          onSaved={handleSaved}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Beleg löschen?"
          confirmLabel="Beleg löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll der Beleg <strong>„{deleting.title || deleting.filename}“</strong> wirklich aus dem Posteingang gelöscht werden?
          </p>
          <p className="muted">Der Original-Upload wird dauerhaft entfernt. Eine bereits erfolgte Übertragung an Lexware Office bleibt dort bestehen.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
