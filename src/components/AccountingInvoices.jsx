import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Eye,
  Trash2,
  RefreshCw,
  FileText,
  Download,
  Send,
  FileCode2,
  CheckCircle2,
  XCircle,
  FilterX,
  ReceiptText,
} from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, todayISO } from '../lib/format.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from './ui.jsx';

const STATUS_META = {
  entwurf: { label: 'Entwurf', tone: 'gray' },
  offen: { label: 'Offen', tone: 'amber' },
  bezahlt: { label: 'Bezahlt', tone: 'green' },
  storniert: { label: 'Storniert', tone: 'red' },
};

function addDaysISO(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days || 0)));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function emptyItem() {
  return { position_no: '', description: '', quantity: '1', unit: 'Stück', unit_price: '' };
}

function invoiceToForm(inv) {
  if (!inv) {
    const issue = todayISO();
    return {
      project_id: '',
      address_id: '',
      issue_date: issue,
      service_date: '',
      due_date: addDaysISO(issue, 14),
      payment_term_days: '14',
      title: 'Rechnung',
      introduction: 'Für die erbrachten Leistungen berechnen wir Ihnen wie folgt:',
      remark: '',
      recipient_name: '',
      recipient_contact: '',
      recipient_street: '',
      recipient_zip: '',
      recipient_city: '',
      recipient_country: 'DE',
      recipient_email: '',
      buyer_reference: '',
      vendor_number: '',
      e_invoice_format: 'xrechnung',
      tax_rate: '19',
      currency: 'EUR',
      items: [emptyItem()],
    };
  }
  return {
    project_id: inv.project_id ? String(inv.project_id) : '',
    address_id: inv.address_id ? String(inv.address_id) : '',
    issue_date: inv.issue_date || todayISO(),
    service_date: inv.service_date || '',
    due_date: inv.due_date || '',
    payment_term_days: String(inv.payment_term_days ?? 14),
    title: inv.title || 'Rechnung',
    introduction: inv.introduction || '',
    remark: inv.remark || '',
    recipient_name: inv.recipient_name || '',
    recipient_contact: inv.recipient_contact || '',
    recipient_street: inv.recipient_street || '',
    recipient_zip: inv.recipient_zip || '',
    recipient_city: inv.recipient_city || '',
    recipient_country: inv.recipient_country || 'DE',
    recipient_email: inv.recipient_email || '',
    buyer_reference: inv.buyer_reference || '',
    vendor_number: inv.vendor_number || '',
    e_invoice_format: inv.e_invoice_format || 'xrechnung',
    tax_rate: inv.tax_rate !== null && inv.tax_rate !== undefined ? String(inv.tax_rate) : '19',
    currency: inv.currency || 'EUR',
    items: (inv.items || []).map((it) => ({
      position_no: it.position_no || '',
      description: it.description || '',
      quantity: String(it.quantity ?? ''),
      unit: it.unit || '',
      unit_price: String(it.unit_price ?? ''),
    })),
  };
}

function calculateTotals(items, taxRate) {
  const net = round2(
    (items || []).reduce((sum, it) => {
      const q = Number(it.quantity) || 0;
      const p = Number(it.unit_price) || 0;
      return sum + round2(q * p);
    }, 0)
  );
  const rate = Number(taxRate) || 0;
  const tax = round2((net * rate) / 100);
  return { net, tax, gross: round2(net + tax) };
}

function InvoiceFormModal({ invoice: initialInvoice, projects, addresses, onClose, onSaved }) {
  const toast = useToast();
  const [current, setCurrent] = useState(initialInvoice);
  const [form, setForm] = useState(() => invoiceToForm(initialInvoice));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lexBusy, setLexBusy] = useState(false);
  const [lvBusy, setLvBusy] = useState(false);
  const readOnly = Boolean(current && current.status !== 'entwurf');
  const totals = useMemo(() => calculateTotals(form.items, form.tax_rate), [form.items, form.tax_rate]);

  function set(key) {
    return (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  }

  function setIssueDate(value) {
    setForm((f) => ({
      ...f,
      issue_date: value,
      due_date: value ? addDaysISO(value, Number(f.payment_term_days) || 0) : f.due_date,
    }));
  }

  function setPaymentTerm(value) {
    setForm((f) => ({
      ...f,
      payment_term_days: value,
      due_date: f.issue_date ? addDaysISO(f.issue_date, Number(value) || 0) : f.due_date,
    }));
  }

  function onPickProject(e) {
    const val = e.target.value;
    const p = projects.find((x) => String(x.id) === val);
    setForm((f) => ({
      ...f,
      project_id: val,
      recipient_name: f.recipient_name || p?.client || '',
      recipient_street: f.recipient_street || p?.address || '',
    }));
  }

  function onPickAddress(e) {
    const val = e.target.value;
    const a = addresses.find((x) => String(x.id) === val);
    setForm((f) => ({
      ...f,
      address_id: val,
      ...(a
        ? {
            recipient_name: a.name || '',
            recipient_contact: a.contact_name || '',
            recipient_street: a.street || '',
            recipient_zip: a.zip || '',
            recipient_city: a.city || '',
            recipient_email: a.email || '',
            recipient_country: 'DE',
          }
        : {}),
    }));
  }

  function updateItem(idx, key, value) {
    setForm((f) => ({
      ...f,
      items: f.items.map((it, i) => (i === idx ? { ...it, [key]: value } : it)),
    }));
  }

  function addItem() {
    setForm((f) => ({ ...f, items: [...f.items, emptyItem()] }));
  }

  function removeItem(idx) {
    setForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }));
  }

  async function loadLvItems() {
    if (!form.project_id) {
      toast('Bitte zuerst ein Projekt auswählen.', 'error');
      return;
    }
    setLvBusy(true);
    setError('');
    try {
      const res = await api(`/invoices/lv-vorschlag?project_id=${form.project_id}`);
      if (!res.items?.length) {
        toast('Für dieses Projekt sind keine LV-Positionen vorhanden.', 'error');
        return;
      }
      setForm((f) => ({
        ...f,
        items: res.items.map((it) => ({
          position_no: it.position_no || '',
          description: it.description || '',
          quantity: String(it.quantity ?? ''),
          unit: it.unit || 'Stück',
          unit_price: String(it.unit_price ?? ''),
        })),
      }));
      toast(`${res.items.length} LV-Position${res.items.length === 1 ? '' : 'en'} übernommen.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setLvBusy(false);
    }
  }

  function bodyFromForm() {
    const items = form.items
      .filter((it) => String(it.description || '').trim() !== '')
      .map((it, idx) => ({
        position_no: it.position_no || String(idx + 1).padStart(2, '0'),
        description: it.description,
        quantity: Number(String(it.quantity ?? '').replace(',', '.')),
        unit: it.unit,
        unit_price: Number(String(it.unit_price ?? '').replace(',', '.')),
      }));
    return {
      project_id: form.project_id ? Number(form.project_id) : null,
      address_id: form.address_id ? Number(form.address_id) : null,
      issue_date: form.issue_date,
      service_date: form.service_date || null,
      due_date: form.due_date || null,
      payment_term_days: Number(form.payment_term_days),
      title: form.title,
      introduction: form.introduction,
      remark: form.remark,
      recipient_name: form.recipient_name,
      recipient_contact: form.recipient_contact,
      recipient_street: form.recipient_street,
      recipient_zip: form.recipient_zip,
      recipient_city: form.recipient_city,
      recipient_country: form.recipient_country,
      recipient_email: form.recipient_email,
      buyer_reference: form.buyer_reference,
      vendor_number: form.vendor_number,
      e_invoice_format: form.e_invoice_format,
      tax_rate: Number(form.tax_rate),
      currency: form.currency || 'EUR',
      items,
    };
  }

  async function persistDraft() {
    if (!form.recipient_name.trim()) throw new Error('Bitte einen Rechnungsempfänger angeben.');
    if (!form.items.some((it) => String(it.description || '').trim() !== '')) {
      throw new Error('Bitte mindestens eine Rechnungsposition angeben.');
    }
    const body = bodyFromForm();
    if (current) {
      const res = await api(`/invoices/${current.id}`, { method: 'PUT', body });
      return res.invoice;
    }
    const res = await api('/invoices', { method: 'POST', body });
    return res.invoice;
  }

  async function submitDraft(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const saved = await persistDraft();
      toast(current ? 'Rechnung wurde aktualisiert.' : 'Rechnung wurde als Entwurf angelegt.');
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveAndFinalize() {
    setError('');
    setBusy(true);
    try {
      const saved = await persistDraft();
      // Auch wenn die Finalisierung scheitert, ist der Entwurf bereits angelegt und wird beim nächsten Versuch aktualisiert
      setCurrent(saved);
      onSaved(saved);
      const res = await api(`/invoices/${saved.id}/finalize`, { method: 'POST' });
      setCurrent(res.invoice);
      onSaved(res.invoice);
      toast(`Rechnung ${res.invoice.invoice_number} wurde finalisiert.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(status) {
    setError('');
    setBusy(true);
    try {
      const res = await api(`/invoices/${current.id}/status`, { method: 'PUT', body: { status } });
      setCurrent(res.invoice);
      onSaved(res.invoice);
      const label = STATUS_META[status]?.label || status;
      toast(`Rechnungsstatus: ${label}.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendToLexware() {
    setError('');
    setLexBusy(true);
    try {
      const res = await api(`/invoices/${current.id}/lexware`, { method: 'POST' });
      setCurrent(res.invoice);
      onSaved(res.invoice);
      toast('Rechnung wurde an Lexware Office übertragen.');
    } catch (err) {
      setError(err.message);
      try {
        const res = await api(`/invoices/${current.id}`);
        setCurrent(res.invoice);
      } catch {
        // Fehleranzeige bleibt bestehen
      }
    } finally {
      setLexBusy(false);
    }
  }

  if (readOnly && current) {
    const meta = STATUS_META[current.status] || { label: current.status, tone: 'gray' };
    const canEinvoice = current.e_invoice_format === 'xrechnung' && ['offen', 'bezahlt'].includes(current.status);
    const canPush = !current.lexware_invoice_id && ['offen', 'bezahlt'].includes(current.status);
    return (
      <Modal
        title={`Rechnung ${current.invoice_number}`}
        subtitle={`${current.recipient_name} · ${fmtDate(current.issue_date)} · ${fmtEuro(current.gross_total)}`}
        onClose={busy || lexBusy ? undefined : onClose}
        size="xl"
      >
        <div className="invoice-view">
          <div className="invoice-view-head">
            <div className="invoice-view-meta">
              <span className={`badge badge-${meta.tone}`}>
                <span className="badge-dot" />
                {meta.label}
              </span>
              <span className="badge badge-gray">
                {current.e_invoice_format === 'xrechnung' ? 'XRechnung (XML)' : 'Standard (PDF)'}
              </span>
              {current.lexware_invoice_id && (
                <span className="badge badge-green">
                  <span className="badge-dot" />
                  Lexware Office: übertragen
                </span>
              )}
            </div>
            <div className="invoice-view-actions">
              <a className="btn btn-sm btn-ghost" href={`/api/invoices/${current.id}/pdf`} target="_blank" rel="noreferrer">
                <FileText size={15} /> PDF öffnen
              </a>
              <a className="btn btn-sm btn-ghost" href={`/api/invoices/${current.id}/pdf?download=1`}>
                <Download size={15} /> PDF herunterladen
              </a>
              {canEinvoice && (
                <a className="btn btn-sm btn-primary" href={`/api/invoices/${current.id}/einvoice`}>
                  <FileCode2 size={15} /> E-Rechnung (XML)
                </a>
              )}
              {current.lexware_invoice_id && (
                <>
                  <a
                    className="btn btn-sm btn-ghost"
                    href={`/api/invoices/${current.id}/lexware-file?format=pdf`}
                    target="_blank"
                    rel="noreferrer"
                    title="Von Lexware Office erzeugtes Rechnungs-PDF öffnen"
                  >
                    <FileText size={15} /> Lexware-PDF
                  </a>
                  {current.e_invoice_format === 'xrechnung' && (
                    <a
                      className="btn btn-sm btn-ghost"
                      href={`/api/invoices/${current.id}/lexware-file?format=xml`}
                      target="_blank"
                      rel="noreferrer"
                      title="Von Lexware Office erzeugte XRechnung-XML abrufen (nur bei XRechnung-fähigem Kontakt)"
                    >
                      <FileCode2 size={15} /> Lexware-XML
                    </a>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="invoice-view-grid">
            <div className="invoice-view-block">
              <span className="next-step-label">Empfänger</span>
              <strong>{current.recipient_name}</strong>
              {current.recipient_contact && <span>{current.recipient_contact}</span>}
              {current.recipient_street && <span>{current.recipient_street}</span>}
              <span>{[current.recipient_zip, current.recipient_city].filter(Boolean).join(' ')}</span>
              {current.recipient_country && current.recipient_country !== 'DE' && <span>{current.recipient_country}</span>}
              {current.recipient_email && <span>{current.recipient_email}</span>}
            </div>
            <div className="invoice-view-block">
              <span className="next-step-label">Eckdaten</span>
              <span>
                <strong>Projekt:</strong> {current.project_number ? `${current.project_number} · ` : ''}
                {current.project_name || '–'}
              </span>
              <span>
                <strong>Rechnungsdatum:</strong> {fmtDate(current.issue_date)}
              </span>
              {current.service_date && (
                <span>
                  <strong>Leistungsdatum:</strong> {fmtDate(current.service_date)}
                </span>
              )}
              {current.due_date && (
                <span>
                  <strong>Fällig am:</strong> {fmtDate(current.due_date)} ({current.payment_term_days} Tage Zahlungsziel)
                </span>
              )}
              <span>
                <strong>Referenz / Leitweg-ID:</strong> {current.buyer_reference || current.invoice_number}
              </span>
              {current.lexware_invoice_id && (
                <span>
                  <strong>Lexware-ID:</strong> {current.lexware_invoice_id}
                </span>
              )}
            </div>
          </div>

          {current.introduction && <p className="invoice-view-intro">{current.introduction}</p>}

          <div className="table-wrap">
            <table className="table invoice-items-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Beschreibung</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num">EP netto</th>
                  <th className="num">Gesamt netto</th>
                </tr>
              </thead>
              <tbody>
                {current.items.map((it) => (
                  <tr key={it.id}>
                    <td className="nowrap">{it.position_no || '–'}</td>
                    <td>{it.description}</td>
                    <td className="num nowrap">{Number(it.quantity).toLocaleString('de-DE', { maximumFractionDigits: 3 })}</td>
                    <td>{it.unit}</td>
                    <td className="num nowrap">{fmtEuro(it.unit_price)}</td>
                    <td className="num nowrap">
                      <strong>{fmtEuro(it.total_net)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="invoice-view-totals">
            <div>
              <span>Zwischensumme netto</span>
              <strong>{fmtEuro(current.net_total)}</strong>
            </div>
            <div>
              <span>USt. {Number(current.tax_rate).toLocaleString('de-DE')} %</span>
              <strong>{fmtEuro(current.tax_total)}</strong>
            </div>
            <div className="is-total">
              <span>Rechnungsbetrag</span>
              <strong>{fmtEuro(current.gross_total)}</strong>
            </div>
          </div>

          {current.remark && <p className="dn-viewer-note">{current.remark}</p>}
          {!current.lexware_invoice_id && current.lexware_error && (
            <div className="alert alert-error">Letzter Lexware-Versuch: {current.lexware_error}</div>
          )}
          {error && <div className="alert alert-error">{error}</div>}

          <div className="invoice-view-foot">
            <div className="invoice-view-status-actions">
              {current.status === 'offen' && (
                <>
                  <button type="button" className="btn btn-ghost" onClick={() => changeStatus('bezahlt')} disabled={busy || lexBusy}>
                    <CheckCircle2 size={16} /> Als bezahlt markieren
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-danger-text"
                    onClick={() => changeStatus('storniert')}
                    disabled={busy || lexBusy}
                  >
                    <XCircle size={16} /> Stornieren
                  </button>
                </>
              )}
              {current.status === 'bezahlt' && (
                <>
                  <button type="button" className="btn btn-ghost" onClick={() => changeStatus('offen')} disabled={busy || lexBusy}>
                    Wieder offen
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-danger-text"
                    onClick={() => changeStatus('storniert')}
                    disabled={busy || lexBusy}
                  >
                    <XCircle size={16} /> Stornieren
                  </button>
                </>
              )}
              {current.status === 'storniert' && (
                <button type="button" className="btn btn-ghost" onClick={() => changeStatus('offen')} disabled={busy || lexBusy}>
                  Wieder offen
                </button>
              )}
            </div>
            <div className="invoice-view-end-actions">
              {canPush && (
                <button type="button" className="btn btn-primary" onClick={sendToLexware} disabled={busy || lexBusy}>
                  <Send size={15} /> {lexBusy ? 'Übertrage …' : 'An Lexware Office senden'}
                </button>
              )}
              <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy || lexBusy}>
                Schließen
              </button>
            </div>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title={current ? `Rechnung ${current.invoice_number} bearbeiten` : 'Rechnung anlegen'}
      subtitle={current ? 'Entwurf – Positionen und Empfängerdaten bearbeitbar' : 'Neue Rechnung als Entwurf anlegen'}
      onClose={busy ? undefined : onClose}
      size="xl"
    >
      <form onSubmit={submitDraft} className="form">
        <div className="form-grid form-grid-3">
          <Field label="Projekt" hint="optional – für Zuordnung und LV-Übernahme">
            <select value={form.project_id} onChange={onPickProject}>
              <option value="">Kein Projekt</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_number} · {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kunden-Adresse" hint="optional – übernimmt Anschrift und Kontakt">
            <select value={form.address_id} onChange={onPickAddress}>
              <option value="">Manuell / keine Adresse</option>
              {addresses.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.city ? ` · ${a.city}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Titel">
            <input value={form.title} onChange={set('title')} placeholder="Rechnung" />
          </Field>
        </div>

        <div className="form-grid form-grid-2">
          <div className="invoice-recipient-box">
            <div className="next-step-label">Rechnungsempfänger</div>
            <div className="form-grid form-grid-2">
              <Field label="Name / Firma" required>
                <input value={form.recipient_name} onChange={set('recipient_name')} placeholder="z. B. Familie Müller" />
              </Field>
              <Field label="Ansprechpartner" hint="optional">
                <input value={form.recipient_contact} onChange={set('recipient_contact')} />
              </Field>
              <Field label="Straße" required>
                <input value={form.recipient_street} onChange={set('recipient_street')} placeholder="Straße und Hausnummer" />
              </Field>
              <div className="form-grid form-grid-2">
                <Field label="PLZ" required>
                  <input value={form.recipient_zip} onChange={set('recipient_zip')} />
                </Field>
                <Field label="Ort" required>
                  <input value={form.recipient_city} onChange={set('recipient_city')} />
                </Field>
              </div>
              <Field label="Land" hint="ISO-Code, z. B. DE">
                <input value={form.recipient_country} onChange={set('recipient_country')} maxLength={2} />
              </Field>
              <Field label="E-Mail" hint="optional">
                <input type="email" value={form.recipient_email} onChange={set('recipient_email')} />
              </Field>
            </div>
          </div>
          <div className="invoice-dates-box">
            <div className="next-step-label">Rechnungsdaten</div>
            <div className="form-grid form-grid-2">
              <Field label="Rechnungsdatum" required>
                <input type="date" value={form.issue_date} onChange={(e) => setIssueDate(e.target.value)} required />
              </Field>
              <Field label="Leistungsdatum" hint="optional">
                <input type="date" value={form.service_date} onChange={set('service_date')} />
              </Field>
              <Field label="Zahlungsziel (Tage)">
                <input type="number" min="0" max="365" value={form.payment_term_days} onChange={(e) => setPaymentTerm(e.target.value)} />
              </Field>
              <Field label="Fällig am" hint="aus Zahlungsziel berechnet, änderbar">
                <input type="date" value={form.due_date} onChange={set('due_date')} />
              </Field>
              <Field label="Steuersatz %" required>
                <input type="number" min="0" max="100" step="0.01" value={form.tax_rate} onChange={set('tax_rate')} required />
              </Field>
              <Field label="Währung">
                <input value={form.currency} onChange={set('currency')} maxLength={3} />
              </Field>
            </div>
            <div className="form-grid form-grid-2">
              <Field label="Format">
                <select value={form.e_invoice_format} onChange={set('e_invoice_format')}>
                  <option value="xrechnung">XRechnung (E-Rechnung XML)</option>
                  <option value="standard">Standard (PDF)</option>
                </select>
              </Field>
              <Field label="Leitweg-ID / Referenz" hint="optional – sonst Rechnungsnummer">
                <input value={form.buyer_reference} onChange={set('buyer_reference')} placeholder="z. B. Leitweg-ID öffentlicher Auftraggeber" />
              </Field>
            </div>
            <Field label="Lieferantennummer beim Kunden" hint="optional">
              <input value={form.vendor_number} onChange={set('vendor_number')} />
            </Field>
          </div>
        </div>

        <div className="form-grid form-grid-2">
          <Field label="Einleitungstext" hint="optional – erscheint über der Positionstabelle">
            <textarea rows={2} value={form.introduction} onChange={set('introduction')} />
          </Field>
          <Field label="Hinweis / Schlusstext" hint="optional – erscheint unter der Rechnung">
            <textarea rows={2} value={form.remark} onChange={set('remark')} />
          </Field>
        </div>

        <div className="invoice-items-editor">
          <div className="invoice-items-head">
            <div>
              <strong>Positionen</strong>
              <span className="cell-sub cell-block">Menge × Einzelpreis netto; die Summen werden automatisch berechnet.</span>
            </div>
            <div className="card-head-actions">
              {form.project_id && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={loadLvItems} disabled={lvBusy}>
                  <FileText size={15} /> {lvBusy ? 'Lade LV …' : 'LV-Positionen übernehmen'}
                </button>
              )}
              <button type="button" className="btn btn-sm btn-ghost" onClick={addItem}>
                <Plus size={15} /> Position
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table invoice-items-table invoice-items-edit">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Beschreibung</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num">EP netto (€)</th>
                  <th className="num">Gesamt netto</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {form.items.map((it, idx) => {
                  const lineTotal = round2((Number(it.quantity) || 0) * (Number(it.unit_price) || 0));
                  return (
                    <tr key={idx}>
                      <td>
                        <input
                          className="invoice-cell-input invoice-cell-pos"
                          value={it.position_no}
                          onChange={(e) => updateItem(idx, 'position_no', e.target.value)}
                          placeholder={String(idx + 1).padStart(2, '0')}
                          aria-label={`Positionsnummer ${idx + 1}`}
                        />
                      </td>
                      <td>
                        <input
                          className="invoice-cell-input"
                          value={it.description}
                          onChange={(e) => updateItem(idx, 'description', e.target.value)}
                          placeholder="Leistung / Artikel"
                          aria-label={`Beschreibung Position ${idx + 1}`}
                        />
                      </td>
                      <td>
                        <input
                          className="invoice-cell-input num"
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={it.quantity}
                          onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                          aria-label={`Menge Position ${idx + 1}`}
                        />
                      </td>
                      <td>
                        <input
                          className="invoice-cell-input"
                          value={it.unit}
                          onChange={(e) => updateItem(idx, 'unit', e.target.value)}
                          placeholder="Stück"
                          aria-label={`Einheit Position ${idx + 1}`}
                        />
                      </td>
                      <td>
                        <input
                          className="invoice-cell-input num"
                          type="number"
                          min="0"
                          step="0.01"
                          value={it.unit_price}
                          onChange={(e) => updateItem(idx, 'unit_price', e.target.value)}
                          placeholder="0,00"
                          aria-label={`Einzelpreis Position ${idx + 1}`}
                        />
                      </td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(lineTotal)}</strong>
                      </td>
                      <td className="actions-col">
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Position entfernen"
                          onClick={() => removeItem(idx)}
                          disabled={form.items.length <= 1}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="invoice-edit-totals">
            <div>
              <span>Netto</span>
              <strong>{fmtEuro(totals.net)}</strong>
            </div>
            <div>
              <span>USt. {Number(form.tax_rate) || 0} %</span>
              <strong>{fmtEuro(totals.tax)}</strong>
            </div>
            <div className="is-total">
              <span>Brutto</span>
              <strong>{fmtEuro(totals.gross)}</strong>
            </div>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-ghost" disabled={busy}>
            {busy ? 'Speichern …' : 'Entwurf speichern'}
          </button>
          <button type="button" className="btn btn-primary" onClick={saveAndFinalize} disabled={busy}>
            {busy ? 'Speichern …' : 'Speichern & finalisieren'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function AccountingInvoices() {
  const toast = useToast();
  const [invoices, setInvoices] = useState([]);
  const [projects, setProjects] = useState([]);
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/invoices'), api('/projects'), api('/addresses?type=kunde')])
      .then(([inv, p, a]) => {
        if (!alive) return;
        setInvoices(inv.invoices || []);
        setProjects(p.projects || []);
        setAddresses(a.addresses || []);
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

  async function openExisting(inv) {
    try {
      const res = await api(`/invoices/${inv.id}`);
      setModal({ invoice: res.invoice });
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((i) => {
      if (statusFilter && i.status !== statusFilter) return false;
      if (!q) return true;
      return [i.invoice_number, i.recipient_name, i.project_name, i.project_number, i.title, i.amount]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
  }, [invoices, search, statusFilter]);

  const stats = useMemo(() => {
    const offen = invoices.filter((i) => i.status === 'offen').reduce((s, i) => s + Number(i.gross_total || 0), 0);
    const bezahlt = invoices.filter((i) => i.status === 'bezahlt').reduce((s, i) => s + Number(i.gross_total || 0), 0);
    const entwurf = invoices.filter((i) => i.status === 'entwurf').length;
    return { offen, bezahlt, entwurf };
  }, [invoices]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/invoices/${deleting.id}`, { method: 'DELETE' });
      toast(`Entwurf ${deleting.invoice_number} wurde gelöscht.`);
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Rechnungen werden geladen …" />;

  return (
    <div className="accounting-tab">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Rechnungen konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setLoading(true); reload(); }}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="accounting-stats">
        <div className="accounting-stat is-static">
          <span className="accounting-stat-dot tone-amber" />
          <span>Offene Rechnungen</span>
          <strong>{fmtEuro(stats.offen)}</strong>
        </div>
        <div className="accounting-stat is-static">
          <span className="accounting-stat-dot tone-green" />
          <span>Bezahlt</span>
          <strong>{fmtEuro(stats.bezahlt)}</strong>
        </div>
        <div className="accounting-stat is-static">
          <span className="accounting-stat-dot tone-gray" />
          <span>Entwürfe</span>
          <strong>{stats.entwurf}</strong>
        </div>
      </div>

      <div className="page-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechnungsnummer, Empfänger, Projekt suchen …"
            aria-label="Rechnungen durchsuchen"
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
              {meta.label}
            </option>
          ))}
        </select>
        <span className="toolbar-count">{filtered.length} Rechnungen</span>
        <div className="spacer" />
        <button type="button" className="btn btn-primary" onClick={() => setModal({ invoice: null })}>
          <Plus size={16} /> Rechnung anlegen
        </button>
      </div>

      <div className="card">
        {filtered.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title={invoices.length === 0 ? 'Noch keine Rechnungen' : 'Keine Rechnungen gefunden'}
            text={
              invoices.length === 0
                ? 'Lege eine Rechnung an, übernimm optional Positionen aus dem Projekt-LV, finalisiere sie und lade sie als PDF oder XRechnung-XML herunter – oder übertrage sie direkt an Lexware Office.'
                : 'Passe Suche oder Statusfilter an, um andere Rechnungen zu sehen.'
            }
            action={
              invoices.length === 0 ? (
                <button type="button" className="btn btn-primary" onClick={() => setModal({ invoice: null })}>
                  <Plus size={16} /> Rechnung anlegen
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
                  <th>Rechnungsnr.</th>
                  <th>Datum</th>
                  <th>Empfänger</th>
                  <th>Projekt</th>
                  <th className="num">Netto</th>
                  <th className="num">Brutto</th>
                  <th>Status</th>
                  <th>Lexware</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((inv) => {
                  const meta = STATUS_META[inv.status] || { label: inv.status, tone: 'gray' };
                  const canXml = inv.e_invoice_format === 'xrechnung' && ['offen', 'bezahlt'].includes(inv.status);
                  return (
                    <tr key={inv.id}>
                      <td>
                        <span className="cell-activity">{inv.invoice_number}</span>
                        <span className="cell-sub cell-block">
                          {inv.e_invoice_format === 'xrechnung' ? 'XRechnung' : 'Standard'} · {inv.item_count} Pos.
                        </span>
                      </td>
                      <td className="nowrap">{fmtDate(inv.issue_date)}</td>
                      <td>{inv.recipient_name}</td>
                      <td>
                        {inv.project_name ? (
                          <>
                            <span>{inv.project_name}</span>
                            <span className="cell-sub cell-block">{inv.project_number}</span>
                          </>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="num nowrap">{fmtEuro(inv.net_total)}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(inv.gross_total)}</strong>
                      </td>
                      <td>
                        <span className={`badge badge-${meta.tone}`}>
                          <span className="badge-dot" />
                          {meta.label}
                        </span>
                      </td>
                      <td>
                        {inv.lexware_invoice_id ? (
                          <span className="badge badge-green">
                            <span className="badge-dot" />
                            Übertragen
                          </span>
                        ) : inv.lexware_error ? (
                          <span className="badge badge-red" title={inv.lexware_error}>
                            <span className="badge-dot" />
                            Fehler
                          </span>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title={inv.status === 'entwurf' ? 'Rechnung bearbeiten' : 'Rechnung ansehen'}
                            onClick={() => openExisting(inv)}
                          >
                            {inv.status === 'entwurf' ? <Pencil size={16} /> : <Eye size={16} />}
                          </button>
                          <a
                            className="icon-btn"
                            href={`/api/invoices/${inv.id}/pdf`}
                            target="_blank"
                            rel="noreferrer"
                            title="Rechnung als PDF öffnen"
                          >
                            <FileText size={16} />
                          </a>
                          {canXml && (
                            <a
                              className="icon-btn"
                              href={`/api/invoices/${inv.id}/einvoice`}
                              title="E-Rechnung (XRechnung XML) herunterladen"
                            >
                              <FileCode2 size={16} />
                            </a>
                          )}
                          {inv.status === 'entwurf' && (
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Entwurf löschen"
                              onClick={() => {
                                setDeleteError('');
                                setDeleting(inv);
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && (
        <InvoiceFormModal
          invoice={modal.invoice}
          projects={projects}
          addresses={addresses}
          onClose={() => setModal(null)}
          onSaved={() => reload()}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Rechnung löschen?"
          confirmLabel="Entwurf löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll der Entwurf <strong>{deleting.invoice_number}</strong> ({deleting.recipient_name}) wirklich gelöscht werden?
          </p>
          <p className="muted">Finalisierte Rechnungen können nicht gelöscht werden, sondern nur storniert.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
