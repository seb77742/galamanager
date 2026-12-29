import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Send, LoaderCircle, ExternalLink, CheckCircle2, AlertTriangle } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtEuro, todayISO } from '../lib/format.js';
import { Field, Modal } from './ui.jsx';

const MAX_LEXWARE_LINE_ITEMS = 300;

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function lvKindLabel(kind) {
  if (kind === 'los') return 'Los';
  if (kind === 'untertitel') return 'Untertitel';
  return 'Titel';
}

function firstLine(value) {
  return String(value || '').split(/\r?\n/)[0].replace(/\s+/g, ' ').trim();
}

// Bildet die LV-Positionen nach, die an Lexware Office übergeben werden (Gliederung + Positionen ohne Bedarf).
function buildLvPreview(titles) {
  const rows = [];
  const missingPrice = [];
  const missingQty = [];
  let itemCount = 0;
  const walk = (list) => {
    for (const node of list || []) {
      const titleLabel = [lvKindLabel(node.kind), node.title_no, node.name].filter(Boolean).join(' ');
      rows.push({ key: `t-${node.id}`, kind: 'title', label: titleLabel });
      for (const it of node.items || []) {
        if (it.position_type === 'bedarf') continue;
        const qty = Number(it.quantity) || 0;
        const priceMissing = it.unit_price === null || it.unit_price === undefined;
        const price = priceMissing ? 0 : Number(it.unit_price);
        const label =
          [it.position_no, firstLine(it.short_text) || firstLine(it.description)].filter(Boolean).join(' · ') ||
          `Position ${itemCount + 1}`;
        if (qty <= 0) missingQty.push(label);
        if (priceMissing) missingPrice.push(label);
        itemCount += 1;
        rows.push({
          key: `i-${it.id}`,
          kind: 'item',
          pos: it.position_no || '',
          text: firstLine(it.short_text) || firstLine(it.description) || 'Leistung',
          qty,
          unit: it.unit || '',
          price,
          total: round2(qty * price),
          invalid: qty <= 0 || priceMissing,
        });
      }
      walk(node.children || []);
    }
  };
  walk(titles || []);
  return { rows, itemCount, missingPrice, missingQty };
}

function problemText(preview) {
  const problems = [];
  if (preview.missingPrice.length) {
    problems.push(
      `${preview.missingPrice.length} Position${preview.missingPrice.length === 1 ? '' : 'en'} ohne Einzelpreis (${preview.missingPrice
        .slice(0, 3)
        .join(', ')}${preview.missingPrice.length > 3 ? ', …' : ''})`
    );
  }
  if (preview.missingQty.length) {
    problems.push(
      `${preview.missingQty.length} Position${preview.missingQty.length === 1 ? '' : 'en'} ohne Menge (${preview.missingQty
        .slice(0, 3)
        .join(', ')}${preview.missingQty.length > 3 ? ', …' : ''})`
    );
  }
  if (problems.length) return problems.join('; ');
  if (preview.itemCount === 0) return 'keine LV-Positionen mit Menge und Einzelpreis vorhanden';
  if (preview.rows.length > MAX_LEXWARE_LINE_ITEMS) {
    return `das LV hat ${preview.rows.length} Einträge inkl. Gliederung – Lexware Office erlaubt höchstens ${MAX_LEXWARE_LINE_ITEMS} Einträge pro Rechnung`;
  }
  return '';
}

export default function LexwareInvoiceModal({ project, lvHeader, lvTitles, onClose, onCreated }) {
  const clientName = lvHeader?.client || project?.client || '';
  const [addresses, setAddresses] = useState([]);
  const [addressId, setAddressId] = useState('');
  const [recipient, setRecipient] = useState({
    name: clientName || '',
    street: project?.address || '',
    zip: '',
    city: '',
    country: 'DE',
  });
  const [issueDate, setIssueDate] = useState(todayISO());
  const [serviceDate, setServiceDate] = useState('');
  const [paymentTermDays, setPaymentTermDays] = useState('14');
  const [taxRate, setTaxRate] = useState(
    lvHeader?.tax_rate !== null && lvHeader?.tax_rate !== undefined ? String(lvHeader.tax_rate) : '19'
  );
  const [title, setTitle] = useState('Rechnung');
  const [introduction, setIntroduction] = useState('Für die erbrachten Leistungen berechnen wir Ihnen wie folgt:');
  const [remark, setRemark] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [addressesLoaded, setAddressesLoaded] = useState(false);

  const preview = useMemo(() => buildLvPreview(lvTitles), [lvTitles]);
  const previewProblem = useMemo(() => problemText(preview), [preview]);

  const netTotal = useMemo(
    () =>
      round2(
        preview.rows
          .filter((r) => r.kind === 'item' && !r.invalid)
          .reduce((sum, r) => sum + round2(Number(r.qty) * Number(r.price)), 0)
      ),
    [preview]
  );
  const rate = Number(String(taxRate).replace(',', '.'));
  const safeRate = Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : 0;
  const taxTotal = round2((netTotal * safeRate) / 100);
  const grossTotal = round2(netTotal + taxTotal);

  useEffect(() => {
    let alive = true;
    api('/addresses?type=kunde')
      .then((res) => {
        if (!alive) return;
        const list = res.addresses || [];
        setAddresses(list);
        const wanted = String(clientName || '').trim().toLowerCase();
        const match = wanted ? list.find((a) => String(a.name || '').trim().toLowerCase() === wanted) : null;
        if (match) {
          setAddressId(String(match.id));
          setRecipient({
            name: match.name || '',
            street: match.street || '',
            zip: match.zip || '',
            city: match.city || '',
            country: 'DE',
          });
        }
      })
      .catch(() => {
        // Ohne Adressliste bleibt die einmalige Empfängeranschrift verfügbar
      })
      .finally(() => {
        if (alive) setAddressesLoaded(true);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function pickAddress(value) {
    setAddressId(value);
    const a = addresses.find((x) => String(x.id) === value);
    if (a) {
      setRecipient({
        name: a.name || '',
        street: a.street || '',
        zip: a.zip || '',
        city: a.city || '',
        country: 'DE',
      });
    }
  }

  function setRecipientField(key) {
    return (e) => setRecipient((r) => ({ ...r, [key]: e.target.value }));
  }

  function validate() {
    if (previewProblem) return `Bitte zuerst das Leistungsverzeichnis ergänzen: ${previewProblem}.`;
    if (!issueDate) return 'Bitte ein Rechnungsdatum angeben.';
    const days = Number(paymentTermDays);
    if (!Number.isInteger(days) || days < 0 || days > 365) return 'Das Zahlungsziel muss zwischen 0 und 365 Tagen liegen.';
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) return 'Der Steuersatz muss zwischen 0 und 100 liegen.';
    if (String(title || '').trim().length > 25) return 'Der Titel darf höchstens 25 Zeichen lang sein (Lexware Office).';
    if (introduction.length > 2000) return 'Der Einleitungstext ist zu lang (max. 2000 Zeichen).';
    if (remark.length > 2000) return 'Der Hinweis ist zu lang (max. 2000 Zeichen).';
    if (!addressId) {
      if (!recipient.name.trim()) return 'Bitte einen Rechnungsempfänger angeben.';
      if (!recipient.street.trim() || !recipient.zip.trim() || !recipient.city.trim()) {
        return 'Bitte Straße, PLZ und Ort des Rechnungsempfängers angeben.';
      }
      if (!/^[A-Za-z]{2}$/.test(recipient.country.trim())) {
        return 'Das Länderkennzeichen des Empfängers muss ein zweistelliger ISO-Code sein (z. B. DE).';
      }
    }
    return '';
  }

  async function submit(e) {
    e.preventDefault();
    const msg = validate();
    if (msg) {
      setError(msg);
      return;
    }
    setError('');
    setBusy(true);
    try {
      const body = {
        project_id: project.id,
        address_id: addressId ? Number(addressId) : null,
        ...(addressId
          ? {}
          : {
              recipient_name: recipient.name.trim(),
              recipient_street: recipient.street.trim(),
              recipient_zip: recipient.zip.trim(),
              recipient_city: recipient.city.trim(),
              recipient_country: recipient.country.trim().toUpperCase(),
            }),
        issue_date: issueDate,
        service_date: serviceDate || null,
        payment_term_days: Number(paymentTermDays),
        tax_rate: rate,
        title: title.trim() || 'Rechnung',
        introduction,
        remark,
      };
      const res = await api('/lexware/lv-invoice', { method: 'POST', body });
      setResult(res.handover);
      onCreated?.(res.handover);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <Modal
        title="Rechnungsentwurf in Lexware Office angelegt"
        subtitle={`${project.project_number} · ${project.name}`}
        onClose={onClose}
        size="lg"
      >
        <div className="lexware-handover-success">
          <div className="alert alert-info lexware-handover-success-head">
            <CheckCircle2 size={18} />
            <div>
              <strong>Übergabe erfolgreich.</strong> In Lexware Office wurde ein Rechnungsentwurf für{' '}
              <strong>{result.recipient_name}</strong> mit {result.item_count} {result.item_count === 1 ? 'Position' : 'Positionen'}{' '}
              angelegt (Netto {fmtEuro(result.net_total)}, Brutto {fmtEuro(result.gross_total)}).
            </div>
          </div>
          <p className="cell-sub">
            Rechnungsnummer, Finalisierung, E-Rechnung und Ablage erfolgen in Lexware Office. Der Entwurf ist dort noch nicht
            finalisiert.
          </p>
          <div className="lexware-handover-success-actions">
            {result.edit_url && (
              <a className="btn btn-primary" href={result.edit_url} target="_blank" rel="noreferrer">
                <ExternalLink size={16} /> In Lexware Office öffnen
              </a>
            )}
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Schließen
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Rechnung in Lexware Office"
      subtitle={`${project.project_number} · ${project.name} – LV-Positionen als Rechnungsentwurf übergeben`}
      onClose={busy ? undefined : onClose}
      size="xl"
    >
      <form onSubmit={submit} className="form lexware-handover-form">
        <div className="lexware-handover-grid">
          <div className="lexware-handover-box">
            <div className="next-step-label">Rechnungsempfänger</div>
            <Field
              label="Kunden-Adresse"
              hint="Aus dem Adressverzeichnis als Lexware-Kontakt; ohne Auswahl wird eine einmalige Anschrift verwendet"
            >
              <select value={addressId} onChange={(e) => pickAddress(e.target.value)} disabled={busy || !addressesLoaded}>
                <option value="">Einmalige Anschrift (kein Lexware-Kontakt)</option>
                {addresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {a.city ? ` · ${a.city}` : ''}
                  </option>
                ))}
              </select>
            </Field>
            {!addressId && (
              <div className="form-grid form-grid-2">
                <Field label="Name / Firma" required className="span-2">
                  <input value={recipient.name} onChange={setRecipientField('name')} disabled={busy} placeholder="z. B. Familie Müller" />
                </Field>
                <Field label="Straße" required className="span-2">
                  <input value={recipient.street} onChange={setRecipientField('street')} disabled={busy} placeholder="Straße und Hausnummer" />
                </Field>
                <Field label="PLZ" required>
                  <input value={recipient.zip} onChange={setRecipientField('zip')} disabled={busy} />
                </Field>
                <Field label="Ort" required>
                  <input value={recipient.city} onChange={setRecipientField('city')} disabled={busy} />
                </Field>
                <Field label="Land" hint="ISO-Code, z. B. DE">
                  <input value={recipient.country} onChange={setRecipientField('country')} disabled={busy} maxLength={2} />
                </Field>
              </div>
            )}
          </div>

          <div className="lexware-handover-box">
            <div className="next-step-label">Rechnungsdaten</div>
            <div className="form-grid form-grid-2">
              <Field label="Rechnungsdatum" required>
                <input type="date" value={issueDate} onChange={(e) => setIssueDate(e.target.value)} disabled={busy} required />
              </Field>
              <Field label="Leistungsdatum" hint="optional – sonst Rechnungsdatum">
                <input type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} disabled={busy} />
              </Field>
              <Field label="Zahlungsziel (Tage)">
                <input
                  type="number"
                  min="0"
                  max="365"
                  value={paymentTermDays}
                  onChange={(e) => setPaymentTermDays(e.target.value)}
                  disabled={busy}
                />
              </Field>
              <Field label="Steuersatz %" required>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  value={taxRate}
                  onChange={(e) => setTaxRate(e.target.value)}
                  disabled={busy}
                  required
                />
              </Field>
              <Field label="Titel" hint="max. 25 Zeichen (Lexware Office)" className="span-2">
                <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={25} disabled={busy} placeholder="Rechnung" />
              </Field>
            </div>
          </div>
        </div>

        <div className="form-grid form-grid-2">
          <Field label="Einleitungstext" hint="optional – erscheint über der Positionstabelle">
            <textarea rows={2} value={introduction} onChange={(e) => setIntroduction(e.target.value)} disabled={busy} />
          </Field>
          <Field label="Hinweis / Schlusstext" hint="optional – erscheint unter der Rechnung">
            <textarea rows={2} value={remark} onChange={(e) => setRemark(e.target.value)} disabled={busy} />
          </Field>
        </div>

        <div className="lexware-handover-box">
          <div className="lexware-handover-items-head">
            <div>
              <strong>LV-Positionen für Lexware Office</strong>
              <span className="cell-sub cell-block">
                {preview.itemCount} {preview.itemCount === 1 ? 'Position' : 'Positionen'} (Bedarfspositionen werden nicht
                übernommen), Gliederung als Textzeilen. Es entsteht ein Rechnungsentwurf; finalisiert wird in Lexware Office.
              </span>
            </div>
          </div>
          {previewProblem && (
            <div className="alert alert-warn lexware-handover-problem">
              <AlertTriangle size={16} />
              <span>
                Bitte zuerst das Leistungsverzeichnis ergänzen: {previewProblem}.
              </span>
            </div>
          )}
          <div className="lexware-lv-preview">
            <table className="table lexware-lv-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Leistung</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num">EP netto</th>
                  <th className="num">GP netto</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) =>
                  r.kind === 'title' ? (
                    <tr key={r.key} className="lexware-lv-title-row">
                      <td colSpan={6}>{r.label}</td>
                    </tr>
                  ) : (
                    <tr key={r.key} className={r.invalid ? 'lexware-lv-invalid' : ''}>
                      <td className="nowrap">{r.pos || '–'}</td>
                      <td>{r.text}</td>
                      <td className="num nowrap">{Number(r.qty).toLocaleString('de-DE', { maximumFractionDigits: 2 })}</td>
                      <td>{r.unit}</td>
                      <td className="num nowrap">{fmtEuro(r.price)}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(r.total)}</strong>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
          <div className="lexware-handover-totals">
            <div>
              <span>Netto</span>
              <strong>{fmtEuro(netTotal)}</strong>
            </div>
            <div>
              <span>USt. {safeRate.toLocaleString('de-DE')} %</span>
              <strong>{fmtEuro(taxTotal)}</strong>
            </div>
            <div className="is-total">
              <span>Brutto (Entwurf)</span>
              <strong>{fmtEuro(grossTotal)}</strong>
            </div>
          </div>
        </div>

        {error && (
          <div className="alert alert-error">
            {error}
            {/nicht verbunden/i.test(error) && (
              <>
                {' '}
                <Link to="/lexware" onClick={onClose}>
                  Zum Bereich Lexware Office
                </Link>
              </>
            )}
          </div>
        )}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || Boolean(previewProblem)}>
            {busy ? <LoaderCircle size={16} className="spin" /> : <Send size={16} />}
            {busy ? 'Lege Rechnungsentwurf an …' : 'Als Rechnungsentwurf an Lexware Office übergeben'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
