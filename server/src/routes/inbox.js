import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';
import { analyzeInboxBuffer } from '../inboxExtract.js';
import { getAccountingSettings, uploadInboxDocumentToLexware } from '../lexware.js';

const router = Router();
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const MAX_BYTES = 15 * 1024 * 1024;

const DOC_COLUMNS = `
  d.id, d.filename, d.mime_type, d.size_bytes, d.title, d.note, d.document_type, d.status,
  d.supplier_name, d.invoice_number,
  to_char(d.invoice_date, 'YYYY-MM-DD') AS invoice_date,
  to_char(d.due_date, 'YYYY-MM-DD') AS due_date,
  to_char(d.service_date, 'YYYY-MM-DD') AS service_date,
  d.net_amount, d.tax_amount, d.gross_amount, d.tax_rate, d.currency,
  d.project_id, d.address_id, d.extraction_source, d.extraction_confidence, d.extraction_note, d.extracted_at,
  d.lexware_file_id, d.lexware_voucher_id, d.lexware_status, d.lexware_synced_at,
  d.created_by, u.name AS created_by_name, d.created_at, d.updated_at,
  p.name AS project_name, p.project_number, a.name AS address_name
`;

const DOC_FROM = `
  FROM inbox_documents d
  LEFT JOIN users u ON u.id = d.created_by
  LEFT JOIN projects p ON p.id = d.project_id
  LEFT JOIN addresses a ON a.id = d.address_id
`;

function decodeBase64(raw) {
  let s = typeof raw === 'string' ? raw : '';
  const comma = s.indexOf(',');
  if (s.startsWith('data:') && comma >= 0) s = s.slice(comma + 1);
  if (!s) return null;
  try {
    return Buffer.from(s, 'base64');
  } catch {
    return Buffer.alloc(0);
  }
}

function isPdf(buf) {
  return buf.length > 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-';
}
function isJpg(buf) {
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}
function isPng(buf) {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}
function isWebp(buf) {
  return buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
}
function looksLikeXml(buf) {
  const head = buf.subarray(0, 400).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  return head.startsWith('<');
}

function detectFile(buf, filenameInput, mimeInput) {
  if (isPdf(buf)) return { mime: 'application/pdf', ext: 'pdf' };
  if (isJpg(buf)) return { mime: 'image/jpeg', ext: 'jpg' };
  if (isPng(buf)) return { mime: 'image/png', ext: 'png' };
  if (isWebp(buf)) return { mime: 'image/webp', ext: 'webp' };
  const mimeIn = (clean(mimeInput) || '').toLowerCase();
  const extIn = (String(filenameInput || '').toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  if ((extIn === 'xml' || mimeIn === 'application/xml' || mimeIn === 'text/xml') && looksLikeXml(buf)) {
    return { mime: 'application/xml', ext: 'xml' };
  }
  return null;
}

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

function parseOptionalNumber(value, label, { min = 0, max = 1000000000, maxDecimals = 2 } = {}) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(String(value).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new HttpError(400, `${label} ist ungültig.`);
  }
  const f = 10 ** maxDecimals;
  return Math.round(n * f) / f;
}

async function fetchInboxDoc(id) {
  const { rows } = await pool.query(`SELECT ${DOC_COLUMNS} ${DOC_FROM} WHERE d.id = $1`, [id]);
  return rows[0] || null;
}

async function loadExtractionContext() {
  const [addresses, projects] = await Promise.all([
    pool.query('SELECT id, type, name, city, email FROM addresses ORDER BY id'),
    pool.query("SELECT id, project_number, name, client FROM projects WHERE status <> 'abgeschlossen' OR client IS NOT NULL ORDER BY id"),
  ]);
  return { addresses: addresses.rows, projects: projects.rows };
}

async function applyAnalysis(doc, { keepProject = true, keepAddress = true } = {}) {
  const buffer = Buffer.from(doc.data);
  const { addresses, projects } = await loadExtractionContext();
  let fields;
  try {
    fields = await analyzeInboxBuffer({
      buffer,
      filename: doc.filename,
      mimeType: doc.mime_type,
      addresses,
      projects,
    });
  } catch (err) {
    fields = {
      document_type: 'rechnung',
      currency: 'EUR',
      extraction_source: 'manuell',
      extraction_confidence: 0,
      extraction_note: `Automatische Erkennung fehlgeschlagen: ${err?.message || 'unbekannter Fehler'}`,
    };
  }
  const projectId = keepProject && doc.project_id ? doc.project_id : fields.matched_project_id || doc.project_id || null;
  const addressId = keepAddress && doc.address_id ? doc.address_id : fields.matched_address_id || doc.address_id || null;
  await pool.query(
    `UPDATE inbox_documents SET
       supplier_name = $1, invoice_number = $2, invoice_date = $3, due_date = $4, service_date = $5,
       net_amount = $6, tax_amount = $7, gross_amount = $8, tax_rate = $9, currency = $10, document_type = $11,
       project_id = $12, address_id = $13, extraction_source = $14, extraction_confidence = $15,
       extraction_note = $16, extracted_at = now(), updated_at = now()
     WHERE id = $17`,
    [
      fields.supplier_name || null,
      fields.invoice_number || null,
      fields.invoice_date || null,
      fields.due_date || null,
      fields.service_date || null,
      fields.net_amount ?? null,
      fields.tax_amount ?? null,
      fields.gross_amount ?? null,
      fields.tax_rate ?? null,
      fields.currency || 'EUR',
      fields.document_type || 'rechnung',
      projectId,
      addressId,
      fields.extraction_source || null,
      fields.extraction_confidence ?? 0,
      fields.extraction_note || null,
      doc.id,
    ]
  );
  return fetchInboxDoc(doc.id);
}

// Liste der Posteingangs-Belege (ohne Dateiinhalt)
router.get('/', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${DOC_COLUMNS} ${DOC_FROM} ORDER BY d.created_at DESC, d.id DESC`);
  const counts = { alle: rows.length, neu: 0, geprueft: 0, freigegeben: 0, abgelehnt: 0 };
  for (const r of rows) {
    if (counts[r.status] !== undefined) counts[r.status] += 1;
  }
  res.json({ documents: rows, counts });
});

// Beleg hochladen (PDF, JPG/PNG/WebP, XML-E-Rechnung) und automatisch auslesen
router.post('/', async (req, res) => {
  const body = req.body || {};
  const raw = body.data_base64 || body.data;
  const buf = decodeBase64(raw);
  if (buf === null) throw new HttpError(400, 'Bitte eine Datei auswählen.');
  if (!buf.length) throw new HttpError(400, 'Die Datei konnte nicht gelesen werden.');
  if (buf.length > MAX_BYTES) throw new HttpError(413, 'Die Datei ist zu groß (max. 15 MB).');
  const filenameInput = (clean(body.filename) || '').slice(0, 200);
  const detected = detectFile(buf, filenameInput, body.mime_type);
  if (!detected) {
    throw new HttpError(400, 'Bitte eine PDF-, Bild- (JPG, PNG, WebP) oder XML-Datei (E-Rechnung) auswählen.');
  }
  const filename = filenameInput || `beleg.${detected.ext}`;
  const title = clean(body.title) || null;
  const note = clean(body.note) || null;
  let projectId = parseOptionalId(body.project_id, 'Projekt');
  let addressId = parseOptionalId(body.address_id, 'Adresse');
  if (projectId) {
    const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
    if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  }
  if (addressId) {
    const a = await pool.query('SELECT id FROM addresses WHERE id = $1', [addressId]);
    if (!a.rows[0]) throw new HttpError(400, 'Adresse nicht gefunden.');
  }

  const ins = await pool.query(
    `INSERT INTO inbox_documents (filename, mime_type, size_bytes, data, title, note, project_id, address_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [filename, detected.mime, buf.length, buf, title, note, projectId, addressId, req.user.id]
  );
  const doc = await applyAnalysis(ins.rows[0], { keepProject: Boolean(projectId), keepAddress: Boolean(addressId) });
  res.status(201).json({ document: doc });
});

// Automatische Erkennung erneut ausführen
router.post('/:id/analyze', async (req, res) => {
  const id = Number(req.params.id);
  if (!id) throw new HttpError(400, 'Ungültige Beleg-ID.');
  const raw = (await pool.query('SELECT * FROM inbox_documents WHERE id = $1', [id])).rows[0];
  if (!raw) throw new HttpError(404, 'Beleg nicht gefunden.');
  const doc = await applyAnalysis(raw);
  res.json({ document: doc });
});

// Beleg-Felder und Workflow-Status bearbeiten
router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const current = await fetchInboxDoc(id);
  if (!current) throw new HttpError(404, 'Beleg nicht gefunden.');
  const body = req.body || {};
  const has = (key) => Object.prototype.hasOwnProperty.call(body, key);

  const title = has('title') ? (clean(body.title) || '').slice(0, 200) || null : current.title;
  const note = has('note') ? (clean(body.note) || '').slice(0, 2000) || null : current.note;
  const documentType = has('document_type') ? clean(body.document_type) : current.document_type;
  if (!['rechnung', 'gutschrift', 'sonstiges'].includes(documentType)) {
    throw new HttpError(400, 'Bitte die Belegart wählen (Rechnung, Gutschrift oder Sonstiges).');
  }
  const status = has('status') ? clean(body.status) : current.status;
  if (!['neu', 'geprueft', 'freigegeben', 'abgelehnt'].includes(status)) {
    throw new HttpError(400, 'Bitte einen gültigen Status wählen (Neu, Geprüft, Freigegeben oder Abgelehnt).');
  }
  const supplierName = has('supplier_name') ? (clean(body.supplier_name) || '').slice(0, 200) || null : current.supplier_name;
  const invoiceNumber = has('invoice_number') ? (clean(body.invoice_number) || '').slice(0, 100) || null : current.invoice_number;
  const invoiceDate = has('invoice_date') ? parseOptionalDate(body.invoice_date, 'Rechnungsdatum') : current.invoice_date;
  const dueDate = has('due_date') ? parseOptionalDate(body.due_date, 'Fälligkeitsdatum') : current.due_date;
  const serviceDate = has('service_date') ? parseOptionalDate(body.service_date, 'Leistungsdatum') : current.service_date;
  let netAmount = has('net_amount') ? parseOptionalNumber(body.net_amount, 'Nettobetrag') : current.net_amount;
  let taxAmount = has('tax_amount') ? parseOptionalNumber(body.tax_amount, 'Steuerbetrag') : current.tax_amount;
  let grossAmount = has('gross_amount') ? parseOptionalNumber(body.gross_amount, 'Bruttobetrag') : current.gross_amount;
  let taxRate = has('tax_rate') ? parseOptionalNumber(body.tax_rate, 'Steuersatz', { max: 100, maxDecimals: 2 }) : current.tax_rate;
  const currency = has('currency')
    ? (clean(body.currency) || 'EUR').toUpperCase().slice(0, 3)
    : current.currency || 'EUR';
  let projectId = has('project_id') ? parseOptionalId(body.project_id, 'Projekt') : current.project_id;
  let addressId = has('address_id') ? parseOptionalId(body.address_id, 'Adresse') : current.address_id;
  if (has('project_id') && projectId) {
    const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
    if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  }
  if (has('address_id') && addressId) {
    const a = await pool.query('SELECT id FROM addresses WHERE id = $1', [addressId]);
    if (!a.rows[0]) throw new HttpError(400, 'Adresse nicht gefunden.');
  }
  // Wenn Brutto und Steuersatz vorliegen, fehlende Netto-/Steuerbeträge plausibel ergänzen
  if (has('gross_amount') && !has('net_amount') && !has('tax_amount') && grossAmount !== null && taxRate !== null) {
    netAmount = round2(grossAmount / (1 + Number(taxRate) / 100));
    taxAmount = round2(grossAmount - netAmount);
  }

  await pool.query(
    `UPDATE inbox_documents SET
       title=$1, note=$2, document_type=$3, status=$4, supplier_name=$5, invoice_number=$6,
       invoice_date=$7, due_date=$8, service_date=$9, net_amount=$10, tax_amount=$11, gross_amount=$12,
       tax_rate=$13, currency=$14, project_id=$15, address_id=$16, updated_at=now()
     WHERE id=$17`,
    [
      title,
      note,
      documentType,
      status,
      supplierName,
      invoiceNumber,
      invoiceDate,
      dueDate,
      serviceDate,
      netAmount,
      taxAmount,
      grossAmount,
      taxRate,
      currency,
      projectId,
      addressId,
      id,
    ]
  );
  res.json({ document: await fetchInboxDoc(id) });
});

// Originaldatei anzeigen/herunterladen
router.get('/:id/file', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT filename, mime_type, data FROM inbox_documents WHERE id = $1', [id]);
  const doc = rows[0];
  if (!doc) throw new HttpError(404, 'Beleg nicht gefunden.');
  const name = doc.filename || 'beleg';
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', doc.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (doc.mime_type === 'application/pdf' || doc.mime_type.startsWith('image/')) {
    res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  } else {
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  res.send(doc.data);
});

// Beleg an Lexware Office als Buchhaltungsbeleg (Voucher) übertragen
router.post('/:id/lexware', async (req, res) => {
  const id = Number(req.params.id);
  const doc = (await pool.query('SELECT * FROM inbox_documents WHERE id = $1', [id])).rows[0];
  if (!doc) throw new HttpError(404, 'Beleg nicht gefunden.');
  if (doc.lexware_voucher_id || doc.lexware_file_id) {
    throw new HttpError(409, 'Dieser Beleg wurde bereits an Lexware Office übertragen.');
  }
  const settings = await getAccountingSettings();
  const result = await uploadInboxDocumentToLexware(doc, settings);
  await pool.query(
    `UPDATE inbox_documents SET lexware_file_id = $1, lexware_voucher_id = $2, lexware_status = $3,
            lexware_synced_at = now(), updated_at = now() WHERE id = $4`,
    [result.file_id, result.voucher_id, 'hochgeladen', id]
  );
  res.json({ document: await fetchInboxDoc(id) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM inbox_documents WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Beleg nicht gefunden.');
  res.json({ ok: true });
});

export default router;
