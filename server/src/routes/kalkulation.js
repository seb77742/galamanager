import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import {
  KALK_CATEGORIES,
  KALK_CATEGORY_KEYS,
  KALK_DOC_TYPES,
  KALK_DOC_PREFIX,
  normalizeKalkulation,
  normalizeItem,
  calcKalkulation,
} from '../kalkulationCalc.js';
import { sendKalkulationPdf } from '../kalkulationPdf.js';

const router = Router();
// Kalkulation ist ausschließlich für Admin und Bauleiter – Mitarbeiter sehen den Bereich nicht (auch nicht über die API)
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const PROJECT_COLORS = ['#2f855a', '#0e7490', '#b45309', '#7c3aed', '#be123c', '#4338ca', '#0f766e', '#a16207'];
const COMPANY_NAME = 'abel. – Ihr Landschaftsgärtner';

const KALK_SELECT = `
  SELECT k.*, p.project_number, p.name AS project_name, p.status AS project_status
    FROM kalkulationen k
    LEFT JOIN projects p ON p.id = k.project_id
`;

const KALK_ITEM_COLUMNS =
  'id, kalkulation_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order, created_at';

const STAMMDATEN_COLUMNS = 'id, category, name, unit, unit_price, note, created_at, updated_at';

function parseNumberInput(value) {
  if (typeof value === 'number') return value;
  if (value === undefined || value === null) return NaN;
  const s = String(value).trim().replace(',', '.');
  if (s === '') return NaN;
  return Number(s);
}

function parsePrice(value, label) {
  const n = parseNumberInput(value);
  if (!Number.isFinite(n) || n < 0 || n > 100000000) throw new HttpError(400, `${label} ist ungültig.`);
  return Math.round(n * 10000) / 10000;
}

function normalizeStammdaten(row) {
  return { ...row, unit_price: Number(row.unit_price) || 0 };
}

async function berlinYear(db) {
  const { rows } = await db.query("SELECT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Europe/Berlin'))::int AS year");
  return Number(rows[0].year);
}

async function nextKalkulationNumber(db) {
  const year = await berlinYear(db);
  const prefix = `K-${year}-`;
  const { rows } = await db.query('SELECT kalkulation_number FROM kalkulationen WHERE kalkulation_number LIKE $1', [
    `${prefix}%`,
  ]);
  let max = 0;
  for (const r of rows) {
    const n = parseInt(String(r.kalkulation_number).slice(prefix.length), 10);
    if (Number.isFinite(n)) max = Math.max(max, n);
  }
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
}

async function fetchItems(db, kalkulationId) {
  const { rows } = await db.query(
    `SELECT ${KALK_ITEM_COLUMNS} FROM kalkulation_items WHERE kalkulation_id = $1 ORDER BY sort_order, id`,
    [kalkulationId]
  );
  return rows.map(normalizeItem);
}

async function fetchKalkulationDetail(id) {
  const row = (await pool.query(`${KALK_SELECT} WHERE k.id = $1`, [id])).rows[0];
  if (!row) return null;
  const kalk = normalizeKalkulation(row);
  const items = await fetchItems(pool, id);
  const calc = calcKalkulation(kalk, items);
  const documents = (
    await pool.query(
      `SELECT id, doc_type, doc_number, to_char(doc_date, 'YYYY-MM-DD') AS doc_date, created_at
         FROM kalkulation_documents WHERE kalkulation_id = $1 ORDER BY id`,
      [id]
    )
  ).rows;
  const project = row.project_id
    ? { id: row.project_id, project_number: row.project_number, name: row.project_name, status: row.project_status }
    : null;
  return {
    kalkulation: {
      ...kalk,
      items: calc.items,
      calc: {
        categories: calc.categories,
        base_total: calc.base_total,
        surcharge_total: calc.surcharge_total,
        net_total: calc.net_total,
        vat_rate: calc.vat_rate,
        vat_amount: calc.vat_amount,
        gross_total: calc.gross_total,
      },
      documents,
    },
    project,
  };
}

async function requireKalkulation(id, db = pool) {
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const row = (await db.query('SELECT * FROM kalkulationen WHERE id = $1', [id])).rows[0];
  if (!row) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  return row;
}

// --- Stammdaten (Lohn, Material, Gerät, Pflanze, Fremdunternehmer, Sonstiges) ---

function parseStammdatenBody(body) {
  const b = body || {};
  const category = clean(b.category);
  if (!KALK_CATEGORY_KEYS.includes(category)) {
    throw new HttpError(400, 'Bitte eine gültige Kostenart wählen (Lohn, Material, Gerät, Pflanze, Fremdunternehmer oder Sonstiges).');
  }
  const name = clean(b.name);
  if (!name) throw new HttpError(400, 'Bitte eine Bezeichnung angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const unit = clean(b.unit);
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  const unit_price = parsePrice(b.unit_price, 'Der Preis');
  const note = clean(b.note);
  if (note && note.length > 500) throw new HttpError(400, 'Die Notiz ist zu lang.');
  return { category, name, unit, unit_price, note };
}

router.get('/stammdaten', async (req, res) => {
  const params = [];
  let where = '';
  const category = clean(req.query.category);
  if (category) {
    if (!KALK_CATEGORY_KEYS.includes(category)) throw new HttpError(400, 'Ungültige Kostenart.');
    params.push(category);
    where = 'WHERE category = $1';
  }
  const { rows } = await pool.query(
    `SELECT ${STAMMDATEN_COLUMNS} FROM kalkulation_stammdaten ${where}
      ORDER BY array_position(ARRAY['lohn','material','geraet','pflanze','fremdunternehmer','sonstiges'], category), name, id`,
    params
  );
  res.json({ items: rows.map(normalizeStammdaten) });
});

router.post('/stammdaten', async (req, res) => {
  const data = parseStammdatenBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_stammdaten (category, name, unit, unit_price, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${STAMMDATEN_COLUMNS}`,
    [data.category, data.name, data.unit, data.unit_price, data.note, req.user.id]
  );
  res.status(201).json({ item: normalizeStammdaten(rows[0]) });
});

router.put('/stammdaten/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Stammdaten-ID ist ungültig.');
  const data = parseStammdatenBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE kalkulation_stammdaten
        SET category = $1, name = $2, unit = $3, unit_price = $4, note = $5, updated_at = now()
      WHERE id = $6 RETURNING ${STAMMDATEN_COLUMNS}`,
    [data.category, data.name, data.unit, data.unit_price, data.note, id]
  );
  if (!rows[0]) throw new HttpError(404, 'Stammdaten-Position nicht gefunden.');
  res.json({ item: normalizeStammdaten(rows[0]) });
});

router.delete('/stammdaten/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM kalkulation_stammdaten WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Stammdaten-Position nicht gefunden.');
  res.json({ ok: true });
});

// --- Vorkalkulationen ---

function parseKalkBody(body, existing = null) {
  const b = body || {};
  const title = clean(b.title);
  if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung angeben.');
  if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const text = (key, max, label) => {
    const raw = b[key] !== undefined ? clean(b[key]) : existing ? existing[key] : null;
    if (raw && raw.length > max) throw new HttpError(400, `${label} ist zu lang.`);
    return raw;
  };
  const out = {
    title,
    client_name: text('client_name', 200, 'Der Kunde / Auftraggeber'),
    client_address: text('client_address', 500, 'Die Anschrift'),
    site_address: text('site_address', 300, 'Die Baustellenadresse'),
    description: text('description', 2000, 'Die Beschreibung'),
    note: text('note', 2000, 'Die Hinweise'),
  };
  for (const c of KALK_CATEGORIES) {
    const raw =
      b[c.surchargeField] !== undefined ? b[c.surchargeField] : existing ? existing[c.surchargeField] : c.defaultSurcharge;
    const n = parseNumberInput(raw);
    if (!Number.isFinite(n) || n < 0 || n > 1000) {
      throw new HttpError(400, `Der Zuschlag für ${c.label} muss zwischen 0 und 1000 % liegen.`);
    }
    out[c.surchargeField] = round2(n);
  }
  const rawVat = b.vat_rate !== undefined ? b.vat_rate : existing ? existing.vat_rate : 19;
  const vat = parseNumberInput(rawVat);
  if (!Number.isFinite(vat) || vat < 0 || vat > 100) {
    throw new HttpError(400, 'Der Umsatzsteuersatz muss zwischen 0 und 100 % liegen.');
  }
  out.vat_rate = round2(vat);
  return out;
}

router.get('/', async (req, res) => {
  const rows = (await pool.query(`${KALK_SELECT} ORDER BY k.created_at DESC, k.id DESC`)).rows;
  if (rows.length === 0) return res.json({ kalkulationen: [] });
  const ids = rows.map((r) => r.id);
  const itemRows = (
    await pool.query(
      `SELECT ${KALK_ITEM_COLUMNS} FROM kalkulation_items
        WHERE kalkulation_id = ANY($1::int[]) ORDER BY kalkulation_id, sort_order, id`,
      [ids]
    )
  ).rows;
  const byKalk = new Map();
  for (const raw of itemRows) {
    const it = normalizeItem(raw);
    if (!byKalk.has(it.kalkulation_id)) byKalk.set(it.kalkulation_id, []);
    byKalk.get(it.kalkulation_id).push(it);
  }
  const kalkulationen = rows.map((row) => {
    const kalk = normalizeKalkulation(row);
    const items = byKalk.get(row.id) || [];
    const calc = calcKalkulation(kalk, items);
    return {
      id: row.id,
      kalkulation_number: row.kalkulation_number,
      title: row.title,
      client_name: row.client_name,
      client_address: row.client_address,
      site_address: row.site_address,
      description: row.description,
      note: row.note,
      project_id: row.project_id,
      project_number: row.project_number,
      project_name: row.project_name,
      project_status: row.project_status,
      auftrag_datum: row.auftrag_datum,
      created_at: row.created_at,
      updated_at: row.updated_at,
      item_count: items.length,
      base_total: calc.base_total,
      surcharge_total: calc.surcharge_total,
      net_total: calc.net_total,
      vat_rate: calc.vat_rate,
      vat_amount: calc.vat_amount,
      gross_total: calc.gross_total,
    };
  });
  res.json({ kalkulationen });
});

router.post('/', async (req, res) => {
  const data = parseKalkBody(req.body || {});
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const number = await nextKalkulationNumber(client);
    const { rows } = await client.query(
      `INSERT INTO kalkulationen (
         kalkulation_number, title, client_name, client_address, site_address, description, note,
         surcharge_lohn, surcharge_material, surcharge_geraet, surcharge_pflanze, surcharge_fremdunternehmer,
         surcharge_sonstiges, vat_rate, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [
        number,
        data.title,
        data.client_name,
        data.client_address,
        data.site_address,
        data.description,
        data.note,
        data.surcharge_lohn,
        data.surcharge_material,
        data.surcharge_geraet,
        data.surcharge_pflanze,
        data.surcharge_fremdunternehmer,
        data.surcharge_sonstiges,
        data.vat_rate,
        req.user.id,
      ]
    );
    await client.query('COMMIT');
    res.status(201).json(await fetchKalkulationDetail(rows[0].id));
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// --- Positionen der Vorkalkulation ---

async function parseItemBody(db, body, existing = null) {
  const b = body || {};
  let category = b.category !== undefined ? clean(b.category) : existing?.category || null;
  const rawStammId = b.stammdaten_id !== undefined ? b.stammdaten_id : existing?.stammdaten_id;
  let stamm = null;
  if (rawStammId !== null && rawStammId !== undefined && rawStammId !== '') {
    const sid = Number(rawStammId);
    if (!Number.isInteger(sid) || sid <= 0) throw new HttpError(400, 'Stammdaten-Position ist ungültig.');
    stamm = (
      await db.query('SELECT id, category, name, unit, unit_price FROM kalkulation_stammdaten WHERE id = $1', [sid])
    ).rows[0];
    if (!stamm) throw new HttpError(400, 'Stammdaten-Position nicht gefunden.');
    if (!category) category = stamm.category;
    if (category !== stamm.category) {
      throw new HttpError(400, 'Die gewählte Stammdaten-Position passt nicht zur Kostenart.');
    }
  }
  if (!KALK_CATEGORY_KEYS.includes(category)) {
    throw new HttpError(400, 'Bitte eine gültige Kostenart angeben.');
  }
  const descRaw = b.description !== undefined ? clean(b.description) : existing ? existing.description : null;
  const description = descRaw || stamm?.name || null;
  if (!description) throw new HttpError(400, 'Bitte eine Bezeichnung angeben.');
  if (description.length > 1000) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');

  const qtyRaw = b.quantity !== undefined ? b.quantity : existing ? existing.quantity : 1;
  const quantity = parseNumberInput(qtyRaw);
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) {
    throw new HttpError(400, 'Die Menge ist ungültig.');
  }

  let unit;
  if (b.unit !== undefined) unit = clean(b.unit) || '';
  else if (existing) unit = existing.unit || '';
  else unit = stamm?.unit || '';
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');

  let unit_cost;
  if (b.unit_cost !== undefined) unit_cost = parsePrice(b.unit_cost, 'Der Einzelpreis');
  else if (existing) unit_cost = Number(existing.unit_cost) || 0;
  else unit_cost = stamm ? Number(stamm.unit_price) || 0 : 0;

  return {
    category,
    stammdaten_id: stamm ? stamm.id : null,
    description,
    quantity: round2(quantity),
    unit,
    unit_cost,
  };
}

router.post('/:id/items', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  await requireKalkulation(kalkulationId);
  const data = await parseItemBody(pool, req.body || {});
  const maxRes = await pool.query(
    'SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_items WHERE kalkulation_id = $1',
    [kalkulationId]
  );
  const sortOrder = Number(maxRes.rows[0].m) + 1;
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_items (kalkulation_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${KALK_ITEM_COLUMNS}`,
    [
      kalkulationId,
      data.category,
      data.stammdaten_id,
      data.description,
      data.quantity,
      data.unit,
      data.unit_cost,
      sortOrder,
    ]
  );
  await pool.query('UPDATE kalkulationen SET updated_at = now() WHERE id = $1', [kalkulationId]);
  res.status(201).json({ item: normalizeItem(rows[0]) });
});

router.put('/:id/items/:itemId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  await requireKalkulation(kalkulationId);
  if (!Number.isInteger(itemId) || itemId <= 0) throw new HttpError(400, 'Positions-ID ist ungültig.');
  const existing = (
    await pool.query('SELECT * FROM kalkulation_items WHERE id = $1 AND kalkulation_id = $2', [itemId, kalkulationId])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Position nicht gefunden.');
  const data = await parseItemBody(pool, req.body || {}, existing);
  const { rows } = await pool.query(
    `UPDATE kalkulation_items
        SET category = $1, stammdaten_id = $2, description = $3, quantity = $4, unit = $5, unit_cost = $6
      WHERE id = $7 AND kalkulation_id = $8 RETURNING ${KALK_ITEM_COLUMNS}`,
    [
      data.category,
      data.stammdaten_id,
      data.description,
      data.quantity,
      data.unit,
      data.unit_cost,
      itemId,
      kalkulationId,
    ]
  );
  await pool.query('UPDATE kalkulationen SET updated_at = now() WHERE id = $1', [kalkulationId]);
  res.json({ item: normalizeItem(rows[0]) });
});

router.delete('/:id/items/:itemId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  await requireKalkulation(kalkulationId);
  const { rowCount } = await pool.query('DELETE FROM kalkulation_items WHERE id = $1 AND kalkulation_id = $2', [
    itemId,
    kalkulationId,
  ]);
  if (!rowCount) throw new HttpError(404, 'Position nicht gefunden.');
  await pool.query('UPDATE kalkulationen SET updated_at = now() WHERE id = $1', [kalkulationId]);
  res.json({ ok: true });
});

// --- Dokumente als PDF (Kostenvoranschlag, Angebot, Auftragsbestätigung, Rechnung) ---

async function ensureKalkulationDocument(kalkulationId, docType) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let doc = (
      await client.query(
        `SELECT id, doc_type, doc_number, to_char(doc_date, 'YYYY-MM-DD') AS doc_date, created_at
           FROM kalkulation_documents WHERE kalkulation_id = $1 AND doc_type = $2`,
        [kalkulationId, docType]
      )
    ).rows[0];
    if (!doc) {
      const year = await berlinYear(client);
      const counter = await client.query(
        `INSERT INTO kalkulation_document_counters (doc_type, year, last_no) VALUES ($1, $2, 1)
         ON CONFLICT (doc_type, year) DO UPDATE SET last_no = kalkulation_document_counters.last_no + 1
         RETURNING last_no`,
        [docType, year]
      );
      const docNumber = `${KALK_DOC_PREFIX[docType]}-${year}-${String(counter.rows[0].last_no).padStart(4, '0')}`;
      doc = (
        await client.query(
          `INSERT INTO kalkulation_documents (kalkulation_id, doc_type, doc_number, doc_date)
           VALUES ($1, $2, $3, (now() AT TIME ZONE 'Europe/Berlin')::date)
           ON CONFLICT (kalkulation_id, doc_type) DO UPDATE SET doc_type = EXCLUDED.doc_type
           RETURNING id, doc_type, doc_number, to_char(doc_date, 'YYYY-MM-DD') AS doc_date, created_at`,
          [kalkulationId, docType, docNumber]
        )
      ).rows[0];
    }
    await client.query('COMMIT');
    return doc;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

router.get('/:id/pdf', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const docType = clean(req.query.type);
  if (!KALK_DOC_TYPES.includes(docType)) {
    throw new HttpError(400, 'Bitte den Dokumenttyp angeben (kostenvoranschlag, angebot, auftragsbestaetigung oder rechnung).');
  }
  const detail = await fetchKalkulationDetail(id);
  if (!detail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  if (detail.kalkulation.items.length === 0) {
    throw new HttpError(409, 'Bitte zuerst Positionen in der Vorkalkulation anlegen, bevor ein PDF ausgegeben wird.');
  }
  const document = await ensureKalkulationDocument(id, docType);
  const calc = { ...detail.kalkulation.calc, items: detail.kalkulation.items };
  sendKalkulationPdf(res, { kalkulation: detail.kalkulation, calc, document, docType });
});

// --- Projekt als Auftrag anlegen + Angebot ins Leistungsverzeichnis übernehmen ---

router.post('/:id/auftrag', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const kalkRow = (await client.query('SELECT * FROM kalkulationen WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!kalkRow) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
    if (kalkRow.project_id) {
      throw new HttpError(409, 'Für diese Vorkalkulation wurde bereits ein Projekt als Auftrag angelegt.');
    }
    const itemRows = (
      await client.query(`SELECT ${KALK_ITEM_COLUMNS} FROM kalkulation_items WHERE kalkulation_id = $1 ORDER BY sort_order, id`, [id])
    ).rows;
    if (itemRows.length === 0) {
      throw new HttpError(400, 'Bitte zuerst Positionen in der Vorkalkulation anlegen, bevor ein Auftrag daraus wird.');
    }
    const kalk = normalizeKalkulation(kalkRow);
    const calc = calcKalkulation(kalk, itemRows.map(normalizeItem));

    // Nächste freie Projektnummer im Schema GA-<Jahr>-<NNN>
    const year = await berlinYear(client);
    const projectRows = (await client.query('SELECT project_number FROM projects')).rows;
    const existingNumbers = new Set(projectRows.map((r) => String(r.project_number).toLowerCase()));
    let maxSeq = 0;
    for (const r of projectRows) {
      const m = /(\d+)\s*$/.exec(String(r.project_number || ''));
      if (m) maxSeq = Math.max(maxSeq, parseInt(m[1], 10));
    }
    let seq = maxSeq + 1;
    let projectNumber = `GA-${year}-${String(seq).padStart(3, '0')}`;
    while (existingNumbers.has(projectNumber.toLowerCase())) {
      seq += 1;
      projectNumber = `GA-${year}-${String(seq).padStart(3, '0')}`;
    }

    const countRes = await client.query('SELECT COUNT(*)::int AS c FROM projects');
    const color = PROJECT_COLORS[Number(countRes.rows[0].c) % PROJECT_COLORS.length];

    const projectRes = await client.query(
      `INSERT INTO projects (project_number, name, client, address, description, status, planned_hours, color, created_by)
       VALUES ($1,$2,$3,$4,$5,'geplant',0,$6,$7) RETURNING id`,
      [projectNumber, kalk.title, kalk.client_name, kalk.site_address, kalk.description, color, req.user.id]
    );
    const projectId = projectRes.rows[0].id;

    // Angebot als Leistungsverzeichnis des Projekts hinterlegen
    await client.query(
      `INSERT INTO lv_headers (project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate, updated_at)
       VALUES ($1,$2,$3,$4,NULL,NULL,'EUR',$5, now())`,
      [projectId, kalk.title, kalk.client_name, COMPANY_NAME, kalk.vat_rate]
    );

    const rootRes = await client.query(
      `INSERT INTO lv_titles (project_id, parent_id, kind, title_no, name, sort_order)
       VALUES ($1, NULL, 'los', $2, $3, 1) RETURNING id`,
      [projectId, '01', `Angebot ${kalk.kalkulation_number}`]
    );
    let titleOrder = 0;
    for (const cat of KALK_CATEGORIES) {
      const catItems = calc.items.filter((it) => it.category === cat.key);
      if (catItems.length === 0) continue;
      titleOrder += 1;
      const titleNo = `01.${String(titleOrder).padStart(2, '0')}`;
      const titleRes = await client.query(
        `INSERT INTO lv_titles (project_id, parent_id, kind, title_no, name, sort_order)
         VALUES ($1, $2, 'titel', $3, $4, $5) RETURNING id`,
        [projectId, rootRes.rows[0].id, titleNo, cat.label, titleOrder]
      );
      let itemOrder = 0;
      for (const it of catItems) {
        itemOrder += 1;
        await client.query(
          `INSERT INTO lv_items (title_id, position_no, short_text, description, quantity, unit, unit_price, total_price,
                                 position_type, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'normal',$9)`,
          [
            titleRes.rows[0].id,
            `${titleNo}.${String(itemOrder).padStart(4, '0')}`,
            it.description,
            it.description,
            it.quantity,
            it.unit,
            it.unit_price,
            it.total_price,
            itemOrder,
          ]
        );
      }
    }

    await client.query(
      `UPDATE kalkulationen
          SET project_id = $1, auftrag_datum = (now() AT TIME ZONE 'Europe/Berlin')::date, updated_at = now()
        WHERE id = $2`,
      [projectId, id]
    );
    await client.query('COMMIT');
    const detail = await fetchKalkulationDetail(id);
    res.status(201).json(detail);
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// --- Detail, Bearbeiten, Löschen ---

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const detail = await fetchKalkulationDetail(id);
  if (!detail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  res.json(detail);
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await requireKalkulation(id);
  const data = parseKalkBody(req.body || {}, existing);
  await pool.query(
    `UPDATE kalkulationen
        SET title = $1, client_name = $2, client_address = $3, site_address = $4, description = $5, note = $6,
            surcharge_lohn = $7, surcharge_material = $8, surcharge_geraet = $9, surcharge_pflanze = $10,
            surcharge_fremdunternehmer = $11, surcharge_sonstiges = $12, vat_rate = $13, updated_at = now()
      WHERE id = $14`,
    [
      data.title,
      data.client_name,
      data.client_address,
      data.site_address,
      data.description,
      data.note,
      data.surcharge_lohn,
      data.surcharge_material,
      data.surcharge_geraet,
      data.surcharge_pflanze,
      data.surcharge_fremdunternehmer,
      data.surcharge_sonstiges,
      data.vat_rate,
      id,
    ]
  );
  res.json(await fetchKalkulationDetail(id));
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const { rowCount } = await pool.query('DELETE FROM kalkulationen WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  res.json({ ok: true });
});

export default router;
