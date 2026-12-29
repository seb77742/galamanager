import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';
import {
  ACCOUNTING_SETTINGS_COLUMNS,
  DEFAULT_LEXWARE_BASE_URL,
  getAccountingSettings,
  lexwareConfig,
  lexwareFetch,
  publicAccountingSettings,
  syncAddressContact,
  lexwareInvoiceEditUrl,
  lexwareLvTitleLine,
  lexwareLvItemLine,
  buildLexwareLvInvoicePayload,
} from '../lexware.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const COMPANY_TEXT_FIELDS = [
  ['company_name', 'name', 200, true],
  ['company_street', 'street', 200, false],
  ['company_zip', 'zip', 20, false],
  ['company_city', 'city', 120, false],
  ['company_country', 'country', 2, false],
  ['company_email', 'email', 200, false],
  ['company_phone', 'phone', 60, false],
  ['company_website', 'website', 300, false],
  ['company_vat_id', 'vat_id', 60, false],
  ['company_tax_number', 'tax_number', 60, false],
  ['company_iban', 'iban', 60, false],
  ['company_bic', 'bic', 30, false],
  ['company_bank', 'bank', 120, false],
];

const HANDOVER_SELECT = `
  h.id, h.project_id, h.lexware_invoice_id, h.lexware_resource_uri, h.voucher_status, h.voucher_number,
  h.recipient_name, to_char(h.issue_date, 'YYYY-MM-DD') AS issue_date,
  to_char(h.service_date, 'YYYY-MM-DD') AS service_date, h.payment_term_days,
  h.tax_rate::float8 AS tax_rate, h.currency,
  h.net_total::float8 AS net_total, h.tax_total::float8 AS tax_total, h.gross_total::float8 AS gross_total,
  h.item_count, h.created_by, h.created_at,
  p.project_number, p.name AS project_name, u.name AS created_by_name
`;
const HANDOVER_FROM = `
  FROM lexware_invoice_handovers h
  LEFT JOIN projects p ON p.id = h.project_id
  LEFT JOIN users u ON u.id = h.created_by
`;

function withEditUrl(row) {
  return { ...row, edit_url: lexwareInvoiceEditUrl(row.lexware_invoice_id) };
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

function parseOptionalDate(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const s = String(value).trim();
  if (!isValidDate(s)) throw new HttpError(400, `${label} ist kein gültiges Datum (YYYY-MM-DD).`);
  return s;
}

// Leistungsverzeichnis (Gliederung + Positionen ohne Bedarf) als Lexware-Positionen aufbereiten.
// Liefert außerdem Positionen, denen Menge oder Einzelpreis fehlen.
async function loadLvInvoiceLines(projectId, { currency, taxRate }) {
  const titleRows = (
    await pool.query(
      `SELECT id, parent_id, kind, title_no, name, sort_order
         FROM lv_titles WHERE project_id = $1 ORDER BY sort_order, id`,
      [projectId]
    )
  ).rows;
  if (titleRows.length === 0) return { lineItems: [], itemCount: 0, missingPrice: [], missingQty: [] };

  const itemRows = (
    await pool.query(
      `SELECT i.id, i.title_id, i.position_no, i.short_text, i.description, i.quantity, i.unit,
              i.unit_price, i.position_type, i.sort_order
         FROM lv_items i
         JOIN lv_titles t ON t.id = i.title_id
        WHERE t.project_id = $1
        ORDER BY i.sort_order, i.id`,
      [projectId]
    )
  ).rows;

  const nodes = new Map(titleRows.map((t) => [t.id, { ...t, items: [], children: [] }]));
  for (const it of itemRows) nodes.get(it.title_id)?.items.push(it);
  const roots = [];
  for (const node of nodes.values()) {
    if (node.parent_id && nodes.has(node.parent_id)) nodes.get(node.parent_id).children.push(node);
    else roots.push(node);
  }

  const lineItems = [];
  const missingPrice = [];
  const missingQty = [];
  let itemCount = 0;

  const walk = (list) => {
    for (const node of list) {
      lineItems.push(lexwareLvTitleLine(node));
      for (const it of node.items) {
        if (it.position_type === 'bedarf') continue;
        const shortText = String(clean(it.short_text) || String(it.description || '').split(/\r?\n/)[0] || '')
          .replace(/\s+/g, ' ')
          .trim();
        const label = [clean(it.position_no), shortText].filter(Boolean).join(' · ') || `Position ${itemCount + 1}`;
        const qty = Number(it.quantity) || 0;
        const priceMissing = it.unit_price === null || it.unit_price === undefined;
        if (qty <= 0) missingQty.push(label);
        if (priceMissing) missingPrice.push(label);
        if (qty <= 0 || priceMissing) continue;
        lineItems.push(lexwareLvItemLine(it, { index: itemCount, currency, taxRate }));
        itemCount += 1;
      }
      walk(node.children);
    }
  };
  walk(roots);

  return { lineItems, itemCount, missingPrice, missingQty };
}

router.get('/status', async (req, res) => {
  const row = await getAccountingSettings();
  const [addressCounts, handoverCounts] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE type IN ('kunde','lieferant'))::int AS total,
              COUNT(*) FILTER (WHERE type IN ('kunde','lieferant') AND lexware_contact_id IS NOT NULL)::int AS synced
         FROM addresses`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE lexware_invoice_id IS NOT NULL)::int AS transferred
         FROM lexware_invoice_handovers`
    ),
  ]);
  res.json({
    settings: publicAccountingSettings(row),
    counts: {
      addresses: addressCounts.rows[0],
      handovers: handoverCounts.rows[0],
    },
  });
});

router.put('/settings', requireRole('admin'), async (req, res) => {
  const row = await getAccountingSettings();
  const body = req.body || {};
  const lexware = body.lexware && typeof body.lexware === 'object' ? body.lexware : {};
  const hasCompany = Boolean(body.company && typeof body.company === 'object');
  const company = hasCompany ? body.company : {};
  const values = {};
  if (hasCompany) {
    for (const [col, key, maxLen, required] of COMPANY_TEXT_FIELDS) {
      let val = clean(company[key]) || '';
      if (col === 'company_country') val = (val || 'DE').toUpperCase();
      if (required && !val) throw new HttpError(400, 'Bitte den Firmennamen des Rechnungsstellers angeben.');
      if (val.length > maxLen) throw new HttpError(400, `Das Feld ${key} ist zu lang (max. ${maxLen} Zeichen).`);
      values[col] = val || null;
    }
    values.company_country = values.company_country || 'DE';
    if (values.company_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.company_email)) {
      throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse für den Rechnungssteller angeben.');
    }
  } else {
    // Ohne Firmendaten im Request bleiben die gespeicherten Werte unverändert
    for (const [col] of COMPANY_TEXT_FIELDS) {
      values[col] = row ? row[col] : col === 'company_country' ? 'DE' : col === 'company_name' ? '' : null;
    }
    values.company_country = values.company_country || 'DE';
    values.company_name = values.company_name || '';
  }

  let apiKey = row?.lexware_api_key || null;
  if (body.clear_api_key === true) apiKey = null;
  else if (typeof lexware.api_key === 'string' && lexware.api_key.trim() !== '') {
    apiKey = lexware.api_key.trim();
    if (apiKey.length > 500) throw new HttpError(400, 'Der API-Schlüssel ist zu lang.');
  }
  let baseUrl = clean(lexware.base_url) || row?.lexware_base_url || process.env.LEXWARE_BASE_URL || DEFAULT_LEXWARE_BASE_URL;
  baseUrl = baseUrl.replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/]+/i.test(baseUrl)) {
    throw new HttpError(400, 'Die Lexware-API-Adresse muss mit http:// oder https:// beginnen.');
  }

  const updated = await pool.query(
    `UPDATE accounting_settings SET
       company_name=$1, company_street=$2, company_zip=$3, company_city=$4, company_country=$5,
       company_email=$6, company_phone=$7, company_website=$8, company_vat_id=$9, company_tax_number=$10,
       company_iban=$11, company_bic=$12, company_bank=$13, lexware_api_key=$14, lexware_base_url=$15,
       updated_at=now()
     WHERE id = 1
     RETURNING ${ACCOUNTING_SETTINGS_COLUMNS}`,
    [
      values.company_name,
      values.company_street,
      values.company_zip,
      values.company_city,
      values.company_country,
      values.company_email,
      values.company_phone,
      values.company_website,
      values.company_vat_id,
      values.company_tax_number,
      values.company_iban,
      values.company_bic,
      values.company_bank,
      apiKey,
      baseUrl,
    ]
  );
  res.json({ settings: publicAccountingSettings(updated.rows[0]) });
});

router.post('/test', requireRole('admin'), async (req, res) => {
  const row = await getAccountingSettings();
  try {
    const profile = await lexwareFetch(row, '/v1/profile');
    const name = clean(profile.json?.organizationName || profile.json?.companyName || profile.json?.organizationId || '');
    const message = name ? `Verbindung erfolgreich (${name}).` : 'Verbindung erfolgreich.';
    await pool.query(
      `UPDATE accounting_settings SET lexware_last_test_at = now(), lexware_last_test_ok = true,
              lexware_last_test_message = $1, updated_at = now() WHERE id = 1`,
      [message]
    );
    res.json({ ok: true, message, profile: profile.json || null });
  } catch (err) {
    const message = err?.message || 'Verbindung fehlgeschlagen.';
    await pool.query(
      `UPDATE accounting_settings SET lexware_last_test_at = now(), lexware_last_test_ok = false,
              lexware_last_test_message = $1, updated_at = now() WHERE id = 1`,
      [message.slice(0, 500)]
    );
    throw err;
  }
});

router.post('/sync-contacts', requireRole('admin'), async (req, res) => {
  const row = await getAccountingSettings();
  const cfg = lexwareConfig(row);
  if (!cfg.configured) {
    throw new HttpError(400, 'Lexware Office ist nicht verbunden. Bitte zuerst den API-Schlüssel hinterlegen.');
  }
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0) : [];
  const params = [];
  let where = "type IN ('kunde', 'lieferant')";
  if (rawIds.length) {
    params.push(rawIds);
    where = `type IN ('kunde', 'lieferant') AND id = ANY($1::int[])`;
  }
  const { rows } = await pool.query(
    `SELECT id, type, name, contact_name, street, zip, city, phone, mobile, email, website, note,
            lexware_contact_id, lexware_version
       FROM addresses WHERE ${where} ORDER BY type, name, id`,
    params
  );
  const results = [];
  let created = 0;
  let updated = 0;
  let failed = 0;
  for (const addr of rows) {
    try {
      const r = await syncAddressContact(addr, row);
      if (r.action === 'created') created += 1;
      else updated += 1;
      results.push({ id: addr.id, name: addr.name, type: addr.type, ok: true, action: r.action, contact_id: r.contact_id });
    } catch (err) {
      failed += 1;
      results.push({ id: addr.id, name: addr.name, type: addr.type, ok: false, error: err?.message || 'Fehler' });
    }
  }
  res.json({ total: rows.length, created, updated, failed, results });
});

// Protokoll der LV-Übergaben an Lexware Office (optional je Projekt)
router.get('/handovers', async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.project_id !== undefined && String(req.query.project_id).trim() !== '') {
    const pid = Number(req.query.project_id);
    if (!Number.isInteger(pid) || pid <= 0) throw new HttpError(400, 'project_id ist ungültig.');
    params.push(pid);
    where.push(`h.project_id = $${params.length}`);
  }
  let limit = Number(req.query.limit);
  if (!Number.isInteger(limit) || limit <= 0) limit = 10;
  limit = Math.min(limit, 50);
  params.push(limit);
  const { rows } = await pool.query(
    `SELECT ${HANDOVER_SELECT} ${HANDOVER_FROM}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY h.created_at DESC, h.id DESC
      LIMIT $${params.length}`,
    params
  );
  res.json({ handovers: rows.map(withEditUrl) });
});

// Projekt-Leistungsverzeichnis als Rechnungsentwurf an Lexware Office übergeben.
// In Galamanager wird keine Rechnung angelegt: Nummer, Finalisierung und GoBD-Ablage erfolgen in Lexware Office.
router.post('/lv-invoice', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, 'Bitte ein Projekt angeben.');
  const project = (
    await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [projectId])
  ).rows[0];
  if (!project) throw new HttpError(404, 'Projekt nicht gefunden.');

  const settings = await getAccountingSettings();
  const cfg = lexwareConfig(settings);
  if (!cfg.configured) {
    throw new HttpError(400, 'Lexware Office ist nicht verbunden. Bitte zuerst unter „Lexware Office“ den API-Schlüssel hinterlegen.');
  }

  const header =
    (
      await pool.query('SELECT project_name, client, currency, tax_rate FROM lv_headers WHERE project_id = $1', [projectId])
    ).rows[0] || {};
  const currency = (clean(header.currency) || 'EUR').toUpperCase().slice(0, 3);

  let taxRate;
  if (body.tax_rate !== undefined && body.tax_rate !== null && String(body.tax_rate).trim() !== '') {
    taxRate = Number(String(body.tax_rate).replace(',', '.'));
  } else if (header.tax_rate !== null && header.tax_rate !== undefined) {
    taxRate = Number(header.tax_rate);
  } else {
    taxRate = 19;
  }
  if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
    throw new HttpError(400, 'Der Steuersatz muss zwischen 0 und 100 liegen.');
  }
  taxRate = round2(taxRate);

  const issueDate = parseOptionalDate(body.issue_date, 'Rechnungsdatum') || todayISOBerlin();
  const serviceDate = parseOptionalDate(body.service_date, 'Leistungsdatum');

  let paymentTermDays = 14;
  if (body.payment_term_days !== undefined && body.payment_term_days !== null && String(body.payment_term_days).trim() !== '') {
    paymentTermDays = Number(body.payment_term_days);
  }
  if (!Number.isInteger(paymentTermDays) || paymentTermDays < 0 || paymentTermDays > 365) {
    throw new HttpError(400, 'Das Zahlungsziel muss zwischen 0 und 365 Tagen liegen.');
  }

  const title = clean(body.title) || 'Rechnung';
  if (title.length > 25) throw new HttpError(400, 'Der Titel darf höchstens 25 Zeichen lang sein (Lexware Office).');
  const introduction = clean(body.introduction) || '';
  if (introduction.length > 2000) throw new HttpError(400, 'Der Einleitungstext ist zu lang (max. 2000 Zeichen).');
  const remark = clean(body.remark) || '';
  if (remark.length > 2000) throw new HttpError(400, 'Der Hinweis ist zu lang (max. 2000 Zeichen).');

  const { lineItems, itemCount, missingPrice, missingQty } = await loadLvInvoiceLines(projectId, { currency, taxRate });
  const problems = [];
  if (missingPrice.length) {
    problems.push(
      `${missingPrice.length} Position${missingPrice.length === 1 ? '' : 'en'} ohne Einzelpreis (${missingPrice
        .slice(0, 3)
        .join(', ')}${missingPrice.length > 3 ? ', …' : ''})`
    );
  }
  if (missingQty.length) {
    problems.push(
      `${missingQty.length} Position${missingQty.length === 1 ? '' : 'en'} ohne Menge (${missingQty
        .slice(0, 3)
        .join(', ')}${missingQty.length > 3 ? ', …' : ''})`
    );
  }
  if (problems.length) {
    throw new HttpError(400, `Bitte zuerst das Leistungsverzeichnis ergänzen: ${problems.join('; ')}.`);
  }
  if (itemCount === 0) {
    throw new HttpError(400, 'Für dieses Projekt sind keine LV-Positionen mit Menge und Einzelpreis vorhanden.');
  }
  if (lineItems.length > 300) {
    throw new HttpError(
      400,
      `Der Rechnungsentwurf für Lexware Office darf höchstens 300 Einträge enthalten (das LV hat ${lineItems.length} inkl. Gliederung). Bitte das Leistungsverzeichnis zusammenfassen.`
    );
  }

  // Empfänger: Kunden-Adresse (Lexware-Kontakt) oder einmalige Anschrift
  let address;
  let recipientName;
  const rawAddressId = body.address_id;
  if (rawAddressId !== undefined && rawAddressId !== null && String(rawAddressId).trim() !== '') {
    const addressId = Number(rawAddressId);
    if (!Number.isInteger(addressId) || addressId <= 0) throw new HttpError(400, 'Die Kunden-Adresse ist ungültig.');
    const addr = (
      await pool.query(
        `SELECT id, type, name, contact_name, street, zip, city, phone, mobile, email, website, note,
                lexware_contact_id, lexware_version
           FROM addresses WHERE id = $1`,
        [addressId]
      )
    ).rows[0];
    if (!addr) throw new HttpError(400, 'Kunden-Adresse nicht gefunden.');
    if (addr.type !== 'kunde') throw new HttpError(400, 'Bitte eine Adresse der Art „Kunde“ als Rechnungsempfänger auswählen.');
    let contactId = addr.lexware_contact_id || null;
    if (!contactId) {
      const synced = await syncAddressContact(addr, settings);
      contactId = synced.contact_id;
    }
    if (!contactId) throw new HttpError(502, 'Lexware Office hat keine Kontakt-ID zurückgegeben.');
    address = { contactId };
    recipientName = clean(addr.name) || 'Kunde';
  } else {
    const name = clean(body.recipient_name);
    const street = clean(body.recipient_street);
    const zip = clean(body.recipient_zip);
    const city = clean(body.recipient_city);
    const country = (clean(body.recipient_country) || 'DE').toUpperCase();
    if (!name) throw new HttpError(400, 'Bitte einen Rechnungsempfänger anzugeben.');
    if (!street || !zip || !city) throw new HttpError(400, 'Bitte Straße, PLZ und Ort des Rechnungsempfängers angeben.');
    if (!/^[A-Z]{2}$/.test(country)) {
      throw new HttpError(400, 'Das Länderkennzeichen des Empfängers muss ein zweistelliger ISO-Code sein (z. B. DE).');
    }
    if (name.length > 200 || street.length > 200 || zip.length > 20 || city.length > 120) {
      throw new HttpError(400, 'Die Empfängeranschrift enthält zu lange Angaben.');
    }
    address = { name, street, zip, city, countryCode: country };
    recipientName = name;
  }

  const netTotal = round2(
    lineItems.reduce((sum, li) => {
      if (li.type !== 'custom') return sum;
      return sum + round2(Number(li.quantity) * Number(li.unitPrice.netAmount));
    }, 0)
  );
  const taxTotal = round2((netTotal * taxRate) / 100);
  const grossTotal = round2(netTotal + taxTotal);

  const payload = buildLexwareLvInvoicePayload({
    issueDate,
    serviceDate,
    paymentTermDays,
    currency,
    address,
    lineItems,
    title,
    introduction,
    remark,
  });

  // Rechnungsentwurf in Lexware Office anlegen (ohne finalize: Nummer & Finalisierung erfolgen dort)
  const created = await lexwareFetch(settings, '/v1/invoices', { method: 'POST', body: payload });
  const lexwareId = created.json?.id || null;
  if (!lexwareId) throw new HttpError(502, 'Lexware Office hat keine Rechnungs-ID zurückgegeben.');

  const ins = await pool.query(
    `INSERT INTO lexware_invoice_handovers (
       project_id, lexware_invoice_id, lexware_resource_uri, voucher_status, voucher_number, recipient_name,
       issue_date, service_date, payment_term_days, tax_rate, currency, net_total, tax_total, gross_total,
       item_count, created_by
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     RETURNING id`,
    [
      projectId,
      lexwareId,
      clean(created.json?.resourceUri) || null,
      clean(created.json?.voucherStatus) || 'draft',
      clean(created.json?.voucherNumber) || null,
      recipientName,
      issueDate,
      serviceDate,
      paymentTermDays,
      taxRate,
      currency,
      netTotal,
      taxTotal,
      grossTotal,
      itemCount,
      req.user.id,
    ]
  );
  const saved = (
    await pool.query(`SELECT ${HANDOVER_SELECT} ${HANDOVER_FROM} WHERE h.id = $1`, [ins.rows[0].id])
  ).rows[0];
  res.status(201).json({ handover: withEditUrl(saved) });
});

export default router;
