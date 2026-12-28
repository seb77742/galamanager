import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean } from '../utils.js';
import {
  ACCOUNTING_SETTINGS_COLUMNS,
  DEFAULT_LEXWARE_BASE_URL,
  getAccountingSettings,
  lexwareConfig,
  lexwareFetch,
  publicAccountingSettings,
  syncAddressContact,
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

router.get('/status', async (req, res) => {
  const row = await getAccountingSettings();
  const [addressCounts, inboxCounts, invoiceCounts] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE type IN ('kunde','lieferant'))::int AS total,
              COUNT(*) FILTER (WHERE type IN ('kunde','lieferant') AND lexware_contact_id IS NOT NULL)::int AS synced
         FROM addresses`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE lexware_voucher_id IS NOT NULL OR lexware_file_id IS NOT NULL)::int AS synced
         FROM inbox_documents`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE lexware_invoice_id IS NOT NULL)::int AS synced
         FROM invoices`
    ),
  ]);
  res.json({
    settings: publicAccountingSettings(row),
    counts: {
      addresses: addressCounts.rows[0],
      inbox: inboxCounts.rows[0],
      invoices: invoiceCounts.rows[0],
    },
    ai_ocr_configured: Boolean(process.env.AI_OCR_API_KEY || process.env.OPENAI_API_KEY),
  });
});

router.put('/settings', requireRole('admin'), async (req, res) => {
  const row = await getAccountingSettings();
  const body = req.body || {};
  const company = body.company && typeof body.company === 'object' ? body.company : {};
  const lexware = body.lexware && typeof body.lexware === 'object' ? body.lexware : {};
  const values = {};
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

export default router;
