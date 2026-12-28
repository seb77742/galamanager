import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';
import { buildInvoicePdf } from '../invoicePdf.js';
import { buildXRechnungXml, xrechnungFilename } from '../eInvoiceXml.js';
import {
  lexwareFetch,
  getAccountingSettings,
  syncAddressContact,
  createLexwareContactForInvoice,
  buildLexwareInvoicePayload,
} from '../lexware.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const STATUSES = ['entwurf', 'offen', 'bezahlt', 'storniert'];
const INVOICE_COLUMNS = `
  i.id, i.invoice_number, i.project_id, i.address_id, i.status,
  to_char(i.issue_date, 'YYYY-MM-DD') AS issue_date,
  to_char(i.service_date, 'YYYY-MM-DD') AS service_date,
  to_char(i.due_date, 'YYYY-MM-DD') AS due_date,
  i.title, i.introduction, i.remark, i.recipient_name, i.recipient_contact, i.recipient_street,
  i.recipient_zip, i.recipient_city, i.recipient_country, i.recipient_email, i.buyer_reference,
  i.vendor_number, i.e_invoice_format, i.tax_rate, i.currency, i.net_total, i.tax_total, i.gross_total,
  i.payment_term_days, i.lexware_invoice_id, i.lexware_status, i.lexware_synced_at, i.lexware_error,
  i.created_by, i.finalized_at, i.created_at, i.updated_at,
  p.name AS project_name, p.project_number, a.name AS address_name, u.name AS created_by_name,
  (SELECT COUNT(*)::int FROM invoice_items ii WHERE ii.invoice_id = i.id) AS item_count
`;
const INVOICE_FROM = `
  FROM invoices i
  LEFT JOIN projects p ON p.id = i.project_id
  LEFT JOIN addresses a ON a.id = i.address_id
  LEFT JOIN users u ON u.id = i.created_by
`;

function parseOptionalId(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${label} ist ungültig.`);
  return n;
}

function parseOptionalDate(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const s = String(value).trim();
  if (!isValidDate(s)) throw new HttpError(400, `${label} ist kein gültiges Datum (YYYY-MM-DD).`);
  return s;
}

function addDaysISO(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function todayISOBerlin() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function normalizeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const items = [];
  rawItems.forEach((raw, idx) => {
    const description = clean(raw?.description);
    if (!description) throw new HttpError(400, `Bitte bei Position ${idx + 1} eine Beschreibung angeben.`);
    if (description.length > 500) throw new HttpError(400, `Die Beschreibung von Position ${idx + 1} ist zu lang.`);
    const quantity = Number(String(raw?.quantity ?? '').replace(',', '.'));
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
      throw new HttpError(400, `Bitte bei Position ${idx + 1} eine Menge größer als 0 angeben.`);
    }
    const unit = clean(raw?.unit) || 'Stück';
    if (unit.length > 30) throw new HttpError(400, `Die Einheit von Position ${idx + 1} ist zu lang.`);
    const unit_price = Number(String(raw?.unit_price ?? '').replace(',', '.'));
    if (!Number.isFinite(unit_price) || unit_price < 0 || unit_price > 100000000) {
      throw new HttpError(400, `Bitte bei Position ${idx + 1} einen gültigen Einzelpreis angeben.`);
    }
    items.push({
      position_no: clean(raw?.position_no) || String(idx + 1).padStart(2, '0'),
      description,
      quantity: Math.round(quantity * 1000) / 1000,
      unit,
      unit_price: Math.round(unit_price * 10000) / 10000,
      total_net: round2(Math.round(quantity * 1000) / 1000 * Math.round(unit_price * 10000) / 10000),
      sort_order: idx + 1,
    });
  });
  return items;
}

function computeTotals(items, taxRate) {
  const net = round2(items.reduce((sum, it) => sum + Number(it.total_net || 0), 0));
  const tax = round2((net * Number(taxRate || 0)) / 100);
  return { net_total: net, tax_total: tax, gross_total: round2(net + tax) };
}

async function loadLvItems(db, projectId) {
  const { rows } = await db.query(
    `SELECT i.id, i.position_no, COALESCE(NULLIF(i.short_text, ''), split_part(i.description, E'\\n', 1)) AS description,
            i.quantity, i.unit, COALESCE(i.unit_price, 0) AS unit_price
       FROM lv_items i
       JOIN lv_titles t ON t.id = i.title_id
      WHERE t.project_id = $1 AND i.position_type <> 'bedarf'
      ORDER BY t.sort_order, t.id, i.sort_order, i.id`,
    [projectId]
  );
  return rows.map((r, idx) => ({
    position_no: r.position_no || String(idx + 1).padStart(2, '0'),
    description: r.description,
    quantity: Number(r.quantity) || 0,
    unit: r.unit || 'Stück',
    unit_price: Number(r.unit_price) || 0,
  }));
}

function normalizeItemsInput(items) {
  return (items || []).map((it) => ({
    position_no: it.position_no || '',
    description: it.description,
    quantity: Number(it.quantity),
    unit: it.unit,
    unit_price: Number(it.unit_price),
    total_net: Number(it.total_net),
  }));
}

async function fetchInvoice(id, db = pool) {
  const invRes = await db.query(`SELECT ${INVOICE_COLUMNS} ${INVOICE_FROM} WHERE i.id = $1`, [id]);
  if (!invRes.rows[0]) return null;
  const itemsRes = await db.query(
    `SELECT id, position_no, description, quantity, unit, unit_price, total_net, sort_order
       FROM invoice_items WHERE invoice_id = $1 ORDER BY sort_order, id`,
    [id]
  );
  return { ...invRes.rows[0], items: itemsRes.rows };
}

async function nextInvoiceNumber(client, issueDate) {
  const year = Number(String(issueDate).slice(0, 4)) || new Date().getFullYear();
  const { rows } = await client.query(
    `INSERT INTO invoice_counters (year, last_no) VALUES ($1, 1)
     ON CONFLICT (year) DO UPDATE SET last_no = invoice_counters.last_no + 1
     RETURNING last_no`,
    [year]
  );
  return `RE-${year}-${String(rows[0].last_no).padStart(3, '0')}`;
}

async function resolveInvoiceData(body, existing = null) {
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const pick = (key, existingKey = key) => (has(key) ? body[key] : existing ? existing[existingKey] : undefined);

  const projectId = has('project_id') ? parseOptionalId(body.project_id, 'Projekt') : existing?.project_id ?? null;
  let project = null;
  if (projectId) {
    project = (await pool.query('SELECT id, name, project_number, client, address FROM projects WHERE id = $1', [projectId])).rows[0];
    if (!project) throw new HttpError(400, 'Projekt nicht gefunden.');
  }
  const addressId = has('address_id') ? parseOptionalId(body.address_id, 'Adresse') : existing?.address_id ?? null;
  let address = null;
  if (addressId) {
    address = (
      await pool.query(
        'SELECT id, type, name, contact_name, street, zip, city, email FROM addresses WHERE id = $1',
        [addressId]
      )
    ).rows[0];
    if (!address) throw new HttpError(400, 'Adresse nicht gefunden.');
    if (address.type !== 'kunde') throw new HttpError(400, 'Bitte eine Adresse der Art „Kunde“ als Rechnungsempfänger auswählen.');
  }

  const issueDate = pick('issue_date') ? parseOptionalDate(pick('issue_date'), 'Rechnungsdatum') : existing?.issue_date || todayISOBerlin();
  if (!issueDate) throw new HttpError(400, 'Bitte ein Rechnungsdatum angeben.');
  let paymentTermDays = Number(pick('payment_term_days') ?? 14);
  if (!Number.isInteger(paymentTermDays) || paymentTermDays < 0 || paymentTermDays > 365) {
    throw new HttpError(400, 'Das Zahlungsziel muss zwischen 0 und 365 Tagen liegen.');
  }
  let dueDate = parseOptionalDate(pick('due_date'), 'Fälligkeitsdatum');
  if (!has('due_date') && !existing) dueDate = addDaysISO(issueDate, paymentTermDays);
  if (!dueDate && has('payment_term_days')) dueDate = addDaysISO(issueDate, paymentTermDays);

  let taxRate = Number(pick('tax_rate') ?? 19);
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw new HttpError(400, 'Der Steuersatz muss zwischen 0 und 100 liegen.');
  }
  taxRate = round2(taxRate);
  const currency = (clean(pick('currency') ?? 'EUR') || 'EUR').toUpperCase().slice(0, 3);
  const eInvoiceFormat = clean(pick('e_invoice_format') ?? 'xrechnung') || 'xrechnung';
  if (!['xrechnung', 'standard'].includes(eInvoiceFormat)) {
    throw new HttpError(400, 'Bitte das Rechnungsformat wählen (XRechnung oder Standard).');
  }
  const title = (clean(pick('title') ?? 'Rechnung') || '').slice(0, 200) || 'Rechnung';
  const introduction = (clean(pick('introduction')) || '').slice(0, 2000) || null;
  const remark = (clean(pick('remark')) || '').slice(0, 2000) || null;

  const recipientName = (clean(pick('recipient_name') ?? address?.name ?? project?.client ?? '') || '').slice(0, 200);
  const recipientContact = (clean(pick('recipient_contact') ?? address?.contact_name ?? '') || '').slice(0, 200) || null;
  const recipientStreet =
    (clean(pick('recipient_street') ?? address?.street ?? (!address ? project?.address || '' : '')) || '').slice(0, 200) || null;
  const recipientZip = (clean(pick('recipient_zip') ?? address?.zip ?? '') || '').slice(0, 20) || null;
  const recipientCity = (clean(pick('recipient_city') ?? address?.city ?? '') || '').slice(0, 120) || null;
  const recipientCountry = (clean(pick('recipient_country') ?? 'DE') || 'DE').toUpperCase().slice(0, 2);
  const recipientEmail = (clean(pick('recipient_email') ?? address?.email ?? '') || '').slice(0, 200) || null;
  const buyerReference = (clean(pick('buyer_reference')) || '').slice(0, 100) || null;
  const vendorNumber = (clean(pick('vendor_number')) || '').slice(0, 100) || null;

  if (recipientName.length > 200) throw new HttpError(400, 'Der Name des Rechnungsempfängers ist zu lang.');
  const serviceDate = parseOptionalDate(pick('service_date'), 'Leistungsdatum');

  let items;
  if (has('items')) {
    items = normalizeItems(body.items);
  } else if (existing) {
    items = normalizeItemsInput(existing.items);
  } else {
    items = [];
  }
  if (!existing && body.use_lv && projectId && items.length === 0) {
    items = normalizeItems(await loadLvItems(pool, projectId));
  }
  if (!items.length) throw new HttpError(400, 'Bitte mindestens eine Rechnungsposition angeben.');

  const totals = computeTotals(items, taxRate);
  return {
    project_id: projectId,
    address_id: addressId,
    issue_date: issueDate,
    service_date: serviceDate,
    due_date: dueDate,
    title,
    introduction,
    remark,
    recipient_name: recipientName,
    recipient_contact: recipientContact,
    recipient_street: recipientStreet,
    recipient_zip: recipientZip,
    recipient_city: recipientCity,
    recipient_country: recipientCountry,
    recipient_email: recipientEmail,
    buyer_reference: buyerReference,
    vendor_number: vendorNumber,
    e_invoice_format: eInvoiceFormat,
    tax_rate: taxRate,
    currency,
    payment_term_days: paymentTermDays,
    ...totals,
    items,
  };
}

async function insertItems(client, invoiceId, items) {
  for (const it of items) {
    await client.query(
      `INSERT INTO invoice_items (invoice_id, position_no, description, quantity, unit, unit_price, total_net, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [invoiceId, it.position_no, it.description, it.quantity, it.unit, it.unit_price, it.total_net, it.sort_order]
    );
  }
}

// Rechnungsliste (ohne Positionen)
router.get('/', async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.status && STATUSES.includes(req.query.status)) {
    params.push(req.query.status);
    where.push(`i.status = $${params.length}`);
  }
  if (req.query.project_id) {
    const pid = Number(req.query.project_id);
    if (!pid) throw new HttpError(400, 'project_id ist ungültig.');
    params.push(pid);
    where.push(`i.project_id = $${params.length}`);
  }
  const { rows } = await pool.query(
    `SELECT ${INVOICE_COLUMNS} ${INVOICE_FROM} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY i.created_at DESC, i.id DESC`,
    params
  );
  res.json({ invoices: rows });
});

// Vorschlagspositionen aus dem Projekt-LV
router.get('/lv-vorschlag', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  const items = await loadLvItems(pool, projectId);
  res.json({ items });
});

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await fetchInvoice(id);
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  res.json({ invoice });
});

router.post('/', async (req, res) => {
  const body = req.body || {};
  const data = await resolveInvoiceData(body);
  if (!data.recipient_name) throw new HttpError(400, 'Bitte einen Rechnungsempfänger angeben.');
  const client = await pool.connect();
  let invoiceId = null;
  try {
    await client.query('BEGIN');
    const invoiceNumber = await nextInvoiceNumber(client, data.issue_date);
    const ins = await client.query(
      `INSERT INTO invoices (
         invoice_number, project_id, address_id, issue_date, service_date, due_date, title, introduction, remark,
         recipient_name, recipient_contact, recipient_street, recipient_zip, recipient_city, recipient_country,
         recipient_email, buyer_reference, vendor_number, e_invoice_format, tax_rate, currency, net_total,
         tax_total, gross_total, payment_term_days, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)
       RETURNING id`,
      [
        invoiceNumber,
        data.project_id,
        data.address_id,
        data.issue_date,
        data.service_date,
        data.due_date,
        data.title,
        data.introduction,
        data.remark,
        data.recipient_name,
        data.recipient_contact,
        data.recipient_street,
        data.recipient_zip,
        data.recipient_city,
        data.recipient_country,
        data.recipient_email,
        data.buyer_reference,
        data.vendor_number,
        data.e_invoice_format,
        data.tax_rate,
        data.currency,
        data.net_total,
        data.tax_total,
        data.gross_total,
        data.payment_term_days,
        req.user.id,
      ]
    );
    invoiceId = ins.rows[0].id;
    await insertItems(client, invoiceId, data.items);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ invoice: await fetchInvoice(invoiceId) });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await fetchInvoice(id);
  if (!existing) throw new HttpError(404, 'Rechnung nicht gefunden.');
  if (existing.status !== 'entwurf') {
    throw new HttpError(409, 'Nur Entwürfe können bearbeitet werden. Finalisierte Rechnungen sind gesperrt.');
  }
  const data = await resolveInvoiceData(req.body || {}, existing);
  if (!data.recipient_name) throw new HttpError(400, 'Bitte einen Rechnungsempfänger angeben.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE invoices SET
         project_id=$1, address_id=$2, issue_date=$3, service_date=$4, due_date=$5, title=$6, introduction=$7,
         remark=$8, recipient_name=$9, recipient_contact=$10, recipient_street=$11, recipient_zip=$12,
         recipient_city=$13, recipient_country=$14, recipient_email=$15, buyer_reference=$16, vendor_number=$17,
         e_invoice_format=$18, tax_rate=$19, currency=$20, net_total=$21, tax_total=$22, gross_total=$23,
         payment_term_days=$24, updated_at=now()
       WHERE id=$25`,
      [
        data.project_id,
        data.address_id,
        data.issue_date,
        data.service_date,
        data.due_date,
        data.title,
        data.introduction,
        data.remark,
        data.recipient_name,
        data.recipient_contact,
        data.recipient_street,
        data.recipient_zip,
        data.recipient_city,
        data.recipient_country,
        data.recipient_email,
        data.buyer_reference,
        data.vendor_number,
        data.e_invoice_format,
        data.tax_rate,
        data.currency,
        data.net_total,
        data.tax_total,
        data.gross_total,
        data.payment_term_days,
        id,
      ]
    );
    await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [id]);
    await insertItems(client, id, data.items);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ invoice: await fetchInvoice(id) });
});

router.post('/:id/finalize', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await fetchInvoice(id);
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  if (invoice.status !== 'entwurf') throw new HttpError(409, 'Diese Rechnung ist bereits finalisiert.');
  if (!invoice.items.length) throw new HttpError(400, 'Bitte mindestens eine Rechnungsposition angeben.');
  for (const [label, value] of [
    ['Name', invoice.recipient_name],
    ['Straße', invoice.recipient_street],
    ['PLZ', invoice.recipient_zip],
    ['Ort', invoice.recipient_city],
  ]) {
    if (!clean(value)) throw new HttpError(400, `Für die Finalisierung fehlt beim Empfänger: ${label}.`);
  }
  await pool.query(
    `UPDATE invoices SET status = 'offen', finalized_at = now(), updated_at = now() WHERE id = $1`,
    [id]
  );
  res.json({ invoice: await fetchInvoice(id) });
});

router.put('/:id/status', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await fetchInvoice(id);
  if (!existing) throw new HttpError(404, 'Rechnung nicht gefunden.');
  const status = clean(req.body?.status);
  if (!['offen', 'bezahlt', 'storniert'].includes(status)) {
    throw new HttpError(400, 'Bitte einen gültigen Status wählen (Offen, Bezahlt oder Storniert).');
  }
  if (existing.status === 'entwurf') {
    throw new HttpError(409, 'Bitte die Rechnung zuerst finalisieren.');
  }
  await pool.query('UPDATE invoices SET status = $1, updated_at = now() WHERE id = $2', [status, id]);
  res.json({ invoice: await fetchInvoice(id) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT id, status FROM invoices WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Rechnung nicht gefunden.');
  if (existing.status !== 'entwurf') {
    throw new HttpError(409, 'Finalisierte Rechnungen können nicht gelöscht werden (bei Bedarf stornieren).');
  }
  await pool.query('DELETE FROM invoices WHERE id = $1', [id]);
  res.json({ ok: true });
});

// Rechnung als PDF (inline im Browser, mit ?download=1 als Download)
router.get('/:id/pdf', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await fetchInvoice(id);
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  const settings = await getAccountingSettings();
  const company = settings
    ? {
        name: settings.company_name,
        street: settings.company_street,
        zip: settings.company_zip,
        city: settings.company_city,
        email: settings.company_email,
        phone: settings.company_phone,
        website: settings.company_website,
        vat_id: settings.company_vat_id,
        tax_number: settings.company_tax_number,
        iban: settings.company_iban,
        bic: settings.company_bic,
        bank: settings.company_bank,
      }
    : {};
  const pdf = await buildInvoicePdf(invoice, invoice.items, company);
  const name = `Rechnung_${String(invoice.invoice_number).replace(/[^A-Za-z0-9._-]+/g, '_')}.pdf`;
  const download = ['1', 'true', 'ja'].includes(String(req.query.download || '').toLowerCase());
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

// XRechnung-XML (E-Rechnung) für finalisierte Rechnungen
router.get('/:id/einvoice', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await fetchInvoice(id);
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  if (invoice.status === 'entwurf') {
    throw new HttpError(409, 'Die E-Rechnung kann erst nach der Finalisierung heruntergeladen werden.');
  }
  if (invoice.status === 'storniert') {
    throw new HttpError(409, 'Für eine stornierte Rechnung wird keine E-Rechnung erzeugt.');
  }
  if (invoice.e_invoice_format !== 'xrechnung') {
    throw new HttpError(400, 'Für diese Rechnung ist das Format „Standard“ gewählt – bitte XRechnung als Format einstellen.');
  }
  const settings = await getAccountingSettings();
  const company = settings
    ? {
        name: settings.company_name,
        street: settings.company_street,
        zip: settings.company_zip,
        city: settings.company_city,
        country: settings.company_country,
        email: settings.company_email,
        phone: settings.company_phone,
        website: settings.company_website,
        vat_id: settings.company_vat_id,
        tax_number: settings.company_tax_number,
        iban: settings.company_iban,
        bic: settings.company_bic,
      }
    : {};
  const xml = buildXRechnungXml({ invoice, items: invoice.items, company });
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${xrechnungFilename(invoice)}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(xml);
});

// Rechnung an Lexware Office übertragen (finalisiert; Kontakt wird bei Bedarf angelegt)
router.post('/:id/lexware', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = await fetchInvoice(id);
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  if (invoice.status === 'entwurf') {
    throw new HttpError(400, 'Bitte die Rechnung zuerst finalisieren, bevor sie an Lexware Office übertragen wird.');
  }
  if (invoice.status === 'storniert') {
    throw new HttpError(400, 'Eine stornierte Rechnung kann nicht an Lexware Office übertragen werden.');
  }
  if (invoice.lexware_invoice_id) {
    throw new HttpError(409, 'Diese Rechnung wurde bereits an Lexware Office übertragen.');
  }
  const settings = await getAccountingSettings();
  try {
    let contactId = null;
    if (invoice.address_id) {
      const addr = (
        await pool.query(
          'SELECT id, type, name, contact_name, street, zip, city, phone, mobile, email, website, note, lexware_contact_id, lexware_version FROM addresses WHERE id = $1',
          [invoice.address_id]
        )
      ).rows[0];
      if (addr) {
        if (addr.lexware_contact_id) contactId = addr.lexware_contact_id;
        else {
          const synced = await syncAddressContact(addr, settings);
          contactId = synced.contact_id;
        }
      }
    }
    if (!contactId) {
      contactId = await createLexwareContactForInvoice(invoice, settings);
    }
    const payload = buildLexwareInvoicePayload(invoice, invoice.items, contactId);
    const created = await lexwareFetch(settings, '/v1/invoices?finalize=true', { method: 'POST', body: payload });
    const lexwareId = created.json?.id || null;
    if (!lexwareId) throw new HttpError(502, 'Lexware Office hat keine Rechnungs-ID zurückgegeben.');
    await pool.query(
      `UPDATE invoices SET lexware_invoice_id = $1, lexware_status = 'übertragen', lexware_synced_at = now(),
              lexware_error = NULL, updated_at = now() WHERE id = $2`,
      [lexwareId, id]
    );
    res.json({ invoice: await fetchInvoice(id) });
  } catch (err) {
    await pool.query('UPDATE invoices SET lexware_error = $1, updated_at = now() WHERE id = $2', [
      String(err?.message || 'Übertragung fehlgeschlagen').slice(0, 1000),
      id,
    ]);
    throw err;
  }
});

// Von Lexware Office erzeugte Rechnungsdatei (PDF oder XML) über Galamanager abrufen
router.get('/:id/lexware-file', async (req, res) => {
  const id = Number(req.params.id);
  const invoice = (await pool.query('SELECT id, invoice_number, lexware_invoice_id FROM invoices WHERE id = $1', [id])).rows[0];
  if (!invoice) throw new HttpError(404, 'Rechnung nicht gefunden.');
  if (!invoice.lexware_invoice_id) throw new HttpError(400, 'Diese Rechnung wurde noch nicht an Lexware Office übertragen.');
  const format = (clean(req.query.format) || '').toLowerCase() === 'xml' ? 'xml' : 'pdf';
  const settings = await getAccountingSettings();
  const result = await lexwareFetch(settings, `/v1/invoices/${encodeURIComponent(invoice.lexware_invoice_id)}/file`, {
    headers: { Accept: format === 'xml' ? 'application/xml' : 'application/pdf' },
  });
  const name = `Rechnung_${String(invoice.invoice_number).replace(/[^A-Za-z0-9._-]+/g, '_')}_lexware.${format}`;
  res.setHeader('Content-Type', format === 'xml' ? 'application/xml; charset=utf-8' : 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(result.buffer);
});

export default router;
