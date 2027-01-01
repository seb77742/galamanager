import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import {
  KALK_CATEGORY_KEYS,
  KALK_DOC_TYPES,
  KALK_DOC_PREFIX,
  KALK_ANSATZ_METHODS,
  KALK_DISTRIBUTIONS,
  KALK_STATUSES,
  normalizeKalkulation,
  normalizeStoredAnsatz,
  defaultAnsatz,
  parseAnsatzInput,
  parsePositionOverride,
  calcKalkulation,
  DEFAULT_BIDDER,
  isoDateOnly,
} from '../kalkulationCalc.js';
import { parseGaebBuffer, POSITION_TYPES } from '../gaeb.js';
import { logHistory, describeChanges } from '../history.js';
import { syncNachtragLv, removeNachtragLvCopy } from '../nachtragLv.js';
import { buildGaebXml, kalkulationGaebFilename } from '../gaebExport.js';
import {
  generateKalkulationPdfBuffer,
  kalkulationPdfFilename,
  kalkulationDocumentLabel,
} from '../kalkulationPdf.js';
import { sendEfb221Pdf, sendEfb223Pdf } from '../efbPdf.js';
import { isMailConfigured, sendMail } from '../mailer.js';
import {
  generatePreisanfragePdfBuffer,
  generatePreisspiegelPdfBuffer,
  preisanfragePdfFilename,
  preisspiegelPdfFilename,
} from '../preisanfragePdf.js';
import {
  buildPreisanfrageEml,
  buildPreisanfrageGaebXml,
  buildPreisanfrageMailBundle,
  preisanfrageGaebFilename,
} from '../preisanfrageMail.js';

const router = Router();
// Kalkulation ist ausschließlich für Admin und Bauleiter – Mitarbeiter sehen den Bereich nicht (auch nicht über die API)
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const PROJECT_COLORS = ['#2f855a', '#0e7490', '#b45309', '#7c3aed', '#be123c', '#4338ca', '#0f766e', '#a16207'];
const KALK_STATUS_LABELS = {
  angebot_in_bearbeitung: 'Entwurf',
  angebot_abgegeben: 'Eingereicht',
  auftrag_erhalten: 'Beauftragt',
  auftrag_nicht_erhalten: 'Abgelehnt',
};
const TITLE_KINDS = ['los', 'titel', 'untertitel'];
const GAEB_MAX_BYTES = 10 * 1024 * 1024;

const KALK_SELECT = `
  SELECT k.*, p.project_number, p.name AS linked_project_name, p.status AS project_status
    FROM kalkulationen k
    LEFT JOIN projects p ON p.id = k.project_id
`;

const STAMMDATEN_COLUMNS = 'id, category, article_no, name, unit, unit_price, note, sort_order, created_at, updated_at';
const STAMM_POSITION_COLUMNS = 'id, description, long_text, unit, note, sort_order, arbeitsbereich_id, created_at, updated_at';
const STAMM_POSITION_COMPONENT_COLUMNS =
  'id, stammdaten_position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order, created_at';
const ARBEITSBEREICH_COLUMNS = 'id, number, name, method, distribution, settings, created_at, updated_at';
const POSITION_COLUMNS =
  'id, kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type, sort_order, ansatz_override, price_override, created_at';
const COMPONENT_COLUMNS =
  'id, position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order, created_at';
const TITLE_COLUMNS = 'id, kalkulation_id, parent_id, kind, title_no, name, sort_order, created_at';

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

function normalizeStammPositionComponent(row) {
  return { ...row, quantity: Number(row.quantity) || 0, unit_cost: Number(row.unit_cost) || 0 };
}

function normalizePositionRow(row) {
  return {
    ...row,
    quantity: Number(row.quantity) || 0,
    price_override:
      row.price_override === null || row.price_override === undefined ? null : Number(row.price_override) || 0,
    components: [],
  };
}

function normalizeComponentRow(row) {
  return { ...row, quantity: Number(row.quantity) || 0, unit_cost: Number(row.unit_cost) || 0 };
}

async function berlinYear(db) {
  const { rows } = await db.query("SELECT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Europe/Berlin'))::int AS year");
  return Number(rows[0].year);
}

async function nextKalkulationNumber(db, prefixLetter = 'K') {
  const year = await berlinYear(db);
  const prefix = `${prefixLetter}-${year}-`;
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

// --- Datenladefunktionen (LV-Baum, Positionen, Bestandteile) ---

async function fetchTreeRows(db, kalkulationId, dbCol = 'kalkulation_id') {
  // Titelbaum + Positionen + Bestandteile für eine oder mehrere Kalkulationen laden
  void dbCol;
  const ids = Array.isArray(kalkulationId) ? kalkulationId : [kalkulationId];
  if (ids.length === 0) return { titleRows: [], positionRows: [], componentsByPosition: new Map() };
  const titleRows = (
    await db.query(
      `SELECT ${TITLE_COLUMNS} FROM kalkulation_titles
        WHERE kalkulation_id = ANY($1::int[]) ORDER BY sort_order, id`,
      [ids]
    )
  ).rows;
  const positionRows = (
    await db.query(
      `SELECT ${POSITION_COLUMNS} FROM kalkulation_positions
        WHERE kalkulation_id = ANY($1::int[]) ORDER BY kalkulation_id, title_id, sort_order, id`,
      [ids]
    )
  ).rows.map(normalizePositionRow);
  const posIds = positionRows.map((p) => p.id);
  const compRows = posIds.length
    ? (
        await db.query(
          `SELECT ${COMPONENT_COLUMNS} FROM kalkulation_components
            WHERE position_id = ANY($1::int[]) ORDER BY position_id, sort_order, id`,
          [posIds]
        )
      ).rows
    : [];
  const componentsByPosition = new Map();
  for (const comp of compRows) {
    if (!componentsByPosition.has(comp.position_id)) componentsByPosition.set(comp.position_id, []);
    componentsByPosition.get(comp.position_id).push(comp);
  }
  return { titleRows, positionRows, componentsByPosition };
}

function buildTitleTree(titleRows, calcPositions) {
  const nodes = new Map(
    titleRows.map((t) => [
      t.id,
      { ...t, items: [], children: [] },
    ])
  );
  for (const pos of calcPositions) {
    const node = nodes.get(pos.title_id);
    if (node) node.items.push(pos);
  }
  const roots = [];
  for (const node of nodes.values()) {
    if (node.parent_id && nodes.has(node.parent_id)) nodes.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  return roots;
}

function flattenTreePositions(nodes, out = []) {
  for (const node of nodes || []) {
    for (const item of node.items || []) out.push(item);
    flattenTreePositions(node.children || [], out);
  }
  return out;
}

function calcHeader(calc) {
  const price_adjustment_total = calc.price_adjustment_total || 0;
  const component_net_total = calc.component_net_total || 0;
  return {
    method: calc.method,
    distribution: calc.distribution,
    categories: calc.categories,
    base_total: calc.base_total,
    bgk_total: calc.bgk_total,
    agk_total: calc.agk_total,
    wug_total: calc.wug_total,
    surcharge_total: calc.surcharge_total,
    herstellkosten_total: calc.herstellkosten_total,
    selbstkosten_total: calc.selbstkosten_total,
    component_net_total,
    price_adjustment_total,
    net_total: calc.net_total,
    vat_rate: calc.vat_rate,
    vat_amount: calc.vat_amount,
    gross_total: calc.gross_total,
    position_count: calc.position_count,
    calculated_position_count: calc.calculated_position_count,
    open_position_count: calc.open_position_count,
    lohn_hours: calc.lohn_hours,
    db: calc.db,
  };
}

function normalizeArbeitsbereich(row) {
  if (!row) return row;
  return {
    ...row,
    settings: {
      ...normalizeStoredAnsatz(row.settings),
      method: KALK_ANSATZ_METHODS.includes(row.method) ? row.method : 'zuschlag1',
      distribution: KALK_DISTRIBUTIONS.includes(row.distribution) ? row.distribution : 'ungleich',
    },
  };
}

async function fetchKalkulationDetail(id, db = pool) {
  const row = (await db.query(`${KALK_SELECT} WHERE k.id = $1`, [id])).rows[0];
  if (!row) return null;
  const kalk = normalizeKalkulation(row);
  const { titleRows, positionRows, componentsByPosition } = await fetchTreeRows(db, id);
  const positionsWithComponents = positionRows.map((p) => ({
    ...p,
    components: componentsByPosition.get(p.id) || [],
  }));
  let calc = calcKalkulation(kalk, positionsWithComponents);
  const titles = buildTitleTree(titleRows, calc.positions);
  // Positionen in LV-Baumreihenfolge (Titel → Positionen → Untertitel), damit PDF/Dokumente der Gliederung folgen
  const orderedPositions = flattenTreePositions(titles);
  calc = { ...calc, positions: orderedPositions };
  const documents = (
    await db.query(
      `SELECT id, doc_type, doc_number, to_char(doc_date, 'YYYY-MM-DD') AS doc_date, created_at
         FROM kalkulation_documents WHERE kalkulation_id = $1 ORDER BY id`,
      [id]
    )
  ).rows;
  const project = row.project_id
    ? { id: row.project_id, project_number: row.project_number, name: row.linked_project_name, status: row.project_status }
    : null;
  return {
    kalkulation: {
      ...kalk,
      titles,
      positions: orderedPositions,
      calc: calcHeader(calc),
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

async function touchKalkulation(db, id) {
  await db.query('UPDATE kalkulationen SET updated_at = now() WHERE id = $1', [id]);
}

// --- Arbeitsbereiche (Kalkulationsgrundlage mit Zuschlagssätzen, Pflanzen- und DB-Parametern) ---

function parseArbeitsbereichBody(body, existing = null) {
  const b = body || {};
  const number = clean(b.number !== undefined ? b.number : existing?.number);
  if (!number) throw new HttpError(400, 'Bitte eine Arbeitsbereich-Nummer angeben.');
  if (number.length > 30) throw new HttpError(400, 'Die Arbeitsbereich-Nummer ist zu lang.');
  const name = clean(b.name !== undefined ? b.name : existing?.name);
  if (!name) throw new HttpError(400, 'Bitte eine Bezeichnung für den Arbeitsbereich angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const method = clean(b.method !== undefined ? b.method : existing?.method) || 'zuschlag1';
  if (!KALK_ANSATZ_METHODS.includes(method)) {
    throw new HttpError(400, 'Bitte das Kalkulationsverfahren wählen (Zuschlagskalkulation 1 oder 2).');
  }
  const distribution = clean(b.distribution !== undefined ? b.distribution : existing?.distribution) || 'ungleich';
  if (!KALK_DISTRIBUTIONS.includes(distribution)) {
    throw new HttpError(400, 'Bitte die Verteilung wählen (gleichbelastend oder ungleichbelastend).');
  }
  const base = existing ? normalizeStoredAnsatz(existing.settings) : defaultAnsatz(method);
  const settingsInput =
    b.settings && typeof b.settings === 'object' ? { ...b.settings, method, distribution } : { ...defaultAnsatz(method), method, distribution };
  const settings = parseAnsatzInput(settingsInput, base);
  return { number, name, method, distribution, settings };
}

async function fetchArbeitsbereich(id, db = pool) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const row = (await db.query(`SELECT ${ARBEITSBEREICH_COLUMNS} FROM kalkulation_arbeitsbereiche WHERE id = $1`, [id])).rows[0];
  return normalizeArbeitsbereich(row) || null;
}

router.get('/arbeitsbereiche', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT ${ARBEITSBEREICH_COLUMNS} FROM kalkulation_arbeitsbereiche ORDER BY number, id`
  );
  res.json({ items: rows.map(normalizeArbeitsbereich) });
});

router.post('/arbeitsbereiche', async (req, res) => {
  const data = parseArbeitsbereichBody(req.body || {});
  const dup = await pool.query('SELECT 1 FROM kalkulation_arbeitsbereiche WHERE lower(number) = lower($1)', [data.number]);
  if (dup.rowCount > 0) throw new HttpError(409, 'Diese Arbeitsbereich-Nummer ist bereits vergeben.');
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_arbeitsbereiche (number, name, method, distribution, settings, created_by)
     VALUES ($1,$2,$3,$4,$5::jsonb,$6) RETURNING ${ARBEITSBEREICH_COLUMNS}`,
    [data.number, data.name, data.method, data.distribution, JSON.stringify(data.settings), req.user.id]
  );
  res.status(201).json({ item: normalizeArbeitsbereich(rows[0]) });
});

router.put('/arbeitsbereiche/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await fetchArbeitsbereich(id);
  if (!existing) throw new HttpError(404, 'Arbeitsbereich nicht gefunden.');
  const data = parseArbeitsbereichBody(req.body || {}, existing);
  const dup = await pool.query(
    'SELECT 1 FROM kalkulation_arbeitsbereiche WHERE lower(number) = lower($1) AND id <> $2',
    [data.number, id]
  );
  if (dup.rowCount > 0) throw new HttpError(409, 'Diese Arbeitsbereich-Nummer ist bereits vergeben.');
  const { rows } = await pool.query(
    `UPDATE kalkulation_arbeitsbereiche
        SET number = $1, name = $2, method = $3, distribution = $4, settings = $5::jsonb, updated_at = now()
      WHERE id = $6 RETURNING ${ARBEITSBEREICH_COLUMNS}`,
    [data.number, data.name, data.method, data.distribution, JSON.stringify(data.settings), id]
  );
  res.json({ item: normalizeArbeitsbereich(rows[0]) });
});

router.delete('/arbeitsbereiche/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Arbeitsbereich-ID ist ungültig.');
  const { rowCount } = await pool.query('DELETE FROM kalkulation_arbeitsbereiche WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Arbeitsbereich nicht gefunden.');
  res.json({ ok: true });
});

// --- Stammdaten (Teilleistungen: Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung) ---

function parseStammdatenBody(body) {
  const b = body || {};
  const category = clean(b.category);
  if (!KALK_CATEGORY_KEYS.includes(category)) {
    throw new HttpError(
      400,
      'Bitte eine gültige Kostenart wählen (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung oder Fremdleistung).'
    );
  }
  const name = clean(b.name);
  if (!name) throw new HttpError(400, 'Bitte eine Bezeichnung angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const article_no = clean(b.article_no);
  if (article_no && article_no.length > 100) throw new HttpError(400, 'Die Artikelnummer ist zu lang.');
  const unit = clean(b.unit);
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  const unit_price = parsePrice(b.unit_price, 'Der Preis');
  const note = clean(b.note);
  if (note && note.length > 500) throw new HttpError(400, 'Die Notiz ist zu lang.');
  return { category, article_no, name, unit, unit_price, note };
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
      ORDER BY sort_order, id`,
    params
  );
  res.json({ items: rows.map(normalizeStammdaten) });
});

// Nächste gemeinsame Sortierposition für Kostenarten-Stammdaten und Kataloge
async function nextStammSortOrder(db = pool) {
  const { rows } = await db.query(
    `SELECT GREATEST(
       COALESCE((SELECT MAX(sort_order) FROM kalkulation_stammdaten), 0),
       COALESCE((SELECT MAX(sort_order) FROM kalkulation_kataloge), 0)
     )::int AS max`
  );
  return Number(rows[0].max || 0) + 1;
}

router.post('/stammdaten', async (req, res) => {
  const data = parseStammdatenBody(req.body || {});
  const sortOrder = await nextStammSortOrder();
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_stammdaten (category, article_no, name, unit, unit_price, note, sort_order, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${STAMMDATEN_COLUMNS}`,
    [data.category, data.article_no, data.name, data.unit, data.unit_price, data.note, sortOrder, req.user.id]
  );
  res.status(201).json({ item: normalizeStammdaten(rows[0]) });
});

// Reihenfolge der Kostenarten-Stammdaten und Kataloge gemeinsam speichern (verschiebbare Zeilen)
router.put('/stammdaten/order', async (req, res) => {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > 5000) {
    throw new HttpError(400, 'Ungültige Reihenfolge.');
  }
  const seen = new Set();
  const parsed = items.map((it, idx) => {
    const type = it?.type === 'katalog' ? 'katalog' : it?.type === 'stamm' ? 'stamm' : null;
    const id = Number(it?.id);
    if (!type || !Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Ungültige Reihenfolge.');
    const key = `${type}:${id}`;
    if (seen.has(key)) throw new HttpError(400, 'Ungültige Reihenfolge.');
    seen.add(key);
    return { type, id, sort: idx + 1 };
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const it of parsed) {
      const table = it.type === 'katalog' ? 'kalkulation_kataloge' : 'kalkulation_stammdaten';
      await client.query(`UPDATE ${table} SET sort_order = $1 WHERE id = $2`, [it.sort, it.id]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true });
});

// Stammdaten-Eintrag in einen Katalog-Ordner verschieben (wird dort zum Katalogeintrag)
router.post('/stammdaten/:id/in-katalog', async (req, res) => {
  const id = Number(req.params.id);
  const katalogId = Number(req.body?.katalog_id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Stammdaten-ID ist ungültig.');
  if (!Number.isInteger(katalogId) || katalogId <= 0) throw new HttpError(400, 'Bitte einen Katalog auswählen.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const st = (await client.query('SELECT * FROM kalkulation_stammdaten WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!st) throw new HttpError(404, 'Stammdaten-Eintrag nicht gefunden.');
    const kat = (await client.query('SELECT id, name FROM kalkulation_kataloge WHERE id = $1 FOR UPDATE', [katalogId])).rows[0];
    if (!kat) throw new HttpError(404, 'Katalog nicht gefunden.');
    const { rows } = await client.query(
      `INSERT INTO kalkulation_katalog_artikel (katalog_id, category, article_no, name, unit, unit_price, note, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,
               COALESCE((SELECT MAX(sort_order) + 1 FROM kalkulation_katalog_artikel WHERE katalog_id = $1), 1))
       RETURNING ${KATALOG_ARTIKEL_COLUMNS}`,
      [katalogId, st.category, st.article_no, st.name, st.unit, st.unit_price, st.note]
    );
    await client.query('DELETE FROM kalkulation_stammdaten WHERE id = $1', [id]);
    await client.query('UPDATE kalkulation_kataloge SET updated_at = now() WHERE id = $1', [katalogId]);
    await client.query('COMMIT');
    res.status(201).json({
      artikel: normalizeKatalogArtikel(rows[0]),
      katalog_id: katalogId,
      katalog_name: kat.name,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.put('/stammdaten/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Stammdaten-ID ist ungültig.');
  const data = parseStammdatenBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE kalkulation_stammdaten
        SET category = $1, article_no = $2, name = $3, unit = $4, unit_price = $5, note = $6, updated_at = now()
      WHERE id = $7 RETURNING ${STAMMDATEN_COLUMNS}`,
    [data.category, data.article_no, data.name, data.unit, data.unit_price, data.note, id]
  );
  if (!rows[0]) throw new HttpError(404, 'Stammdaten-Position nicht gefunden.');
  res.json({ item: normalizeStammdaten(rows[0]) });
});

router.delete('/stammdaten/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM kalkulation_stammdaten WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Stammdaten-Position nicht gefunden.');
  res.json({ ok: true });
});

// --- Stammdatenpositionen (vorkalkulierte Positionen aus mehreren Teilleistungen) ---

function parseStammPositionFields(body, existing = null) {
  const b = body || {};
  const description = clean(b.description !== undefined ? b.description : existing?.description);
  if (!description) throw new HttpError(400, 'Bitte einen Kurztext angeben.');
  if (description.length > 1000) throw new HttpError(400, 'Der Kurztext ist zu lang.');
  const longText = clean(b.long_text !== undefined ? b.long_text : existing?.long_text);
  if (longText && longText.length > 20000) throw new HttpError(400, 'Der Langtext ist zu lang.');
  const unit = clean(b.unit !== undefined ? b.unit : existing?.unit);
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  const note = clean(b.note !== undefined ? b.note : existing?.note);
  if (note && note.length > 500) throw new HttpError(400, 'Die Notiz ist zu lang.');
  let arbeitsbereichId = existing?.arbeitsbereich_id ?? null;
  if (b.arbeitsbereich_id !== undefined) {
    if (b.arbeitsbereich_id === null || b.arbeitsbereich_id === '') {
      arbeitsbereichId = null;
    } else {
      const n = Number(b.arbeitsbereich_id);
      if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Arbeitsbereich ist ungültig.');
      arbeitsbereichId = n;
    }
  }
  return { description, long_text: longText || null, unit, note: note || null, arbeitsbereich_id: arbeitsbereichId };
}

async function parseStammPositionComponents(db, rawComponents) {
  if (!Array.isArray(rawComponents)) throw new HttpError(400, 'Bitte die Bestandteile angeben.');
  if (rawComponents.length === 0) throw new HttpError(400, 'Bitte mindestens einen Bestandteil angeben.');
  if (rawComponents.length > 200) throw new HttpError(400, 'Zu viele Bestandteile (maximal 200).');
  const out = [];
  for (const raw of rawComponents) {
    if (!raw || typeof raw !== 'object') throw new HttpError(400, 'Bestandteil ist ungültig.');
    out.push(await parseComponentBody(db, raw));
  }
  return out;
}

async function requireArbeitsbereich(db, id) {
  if (id === null || id === undefined) return;
  const found = await db.query('SELECT 1 FROM kalkulation_arbeitsbereiche WHERE id = $1', [id]);
  if (!found.rowCount) throw new HttpError(400, 'Arbeitsbereich nicht gefunden.');
}

// Stammdatenpositionen inkl. Bestandteile und vorkalkuliertem Preis (Ansatz des Arbeitsbereichs bzw. Standardansatz)
async function fetchStammdatenPositionen(db = pool, id = null) {
  const params = [];
  let where = '';
  if (id !== null) {
    params.push(id);
    where = 'WHERE id = $1';
  }
  const positions = (
    await db.query(
      `SELECT ${STAMM_POSITION_COLUMNS} FROM kalkulation_stammdaten_positionen ${where} ORDER BY sort_order, id`,
      params
    )
  ).rows;
  if (positions.length === 0) return [];
  const ids = positions.map((p) => p.id);
  const compRows = (
    await db.query(
      `SELECT ${STAMM_POSITION_COMPONENT_COLUMNS} FROM kalkulation_stammdaten_position_components
        WHERE stammdaten_position_id = ANY($1::int[]) ORDER BY stammdaten_position_id, sort_order, id`,
      [ids]
    )
  ).rows.map(normalizeStammPositionComponent);
  const compsByPos = new Map();
  for (const comp of compRows) {
    if (!compsByPos.has(comp.stammdaten_position_id)) compsByPos.set(comp.stammdaten_position_id, []);
    compsByPos.get(comp.stammdaten_position_id).push(comp);
  }
  const abIds = [...new Set(positions.map((p) => p.arbeitsbereich_id).filter(Boolean))];
  const abRows = abIds.length
    ? (await db.query(`SELECT ${ARBEITSBEREICH_COLUMNS} FROM kalkulation_arbeitsbereiche WHERE id = ANY($1::int[])`, [abIds])).rows
    : [];
  const abMap = new Map(abRows.map((r) => [r.id, normalizeArbeitsbereich(r)]));
  return positions.map((p) => {
    const ab = p.arbeitsbereich_id ? abMap.get(p.arbeitsbereich_id) || null : null;
    const ansatz = ab ? ab.settings : defaultAnsatz('zuschlag1');
    const components = compsByPos.get(p.id) || [];
    const calc = calcKalkulation(
      { ansatz, vat_rate: 0 },
      [{ id: 0, quantity: 1, unit: p.unit, components }]
    );
    const pos = calc.positions[0];
    return {
      ...p,
      components: pos.components,
      component_count: pos.components.length,
      calculated: pos.calculated,
      arbeitsbereich: ab
        ? { id: ab.id, number: ab.number, name: ab.name, method: ab.method, distribution: ab.distribution }
        : null,
      ansatz_source: ab ? `${ab.number} · ${ab.name}` : 'Standardansatz (Zuschlagskalkulation 1)',
      calc: {
        method: calc.method,
        distribution: calc.distribution,
        base: pos.einzelkosten,
        bgk: pos.bgk,
        agk: pos.agk,
        wug: pos.wug,
        surcharge: pos.zuschlag,
        herstellkosten: pos.herstellkosten,
        selbstkosten: pos.selbstkosten,
        net: pos.unit_price,
      },
    };
  });
}

router.get('/stammdaten-positionen', async (req, res) => {
  res.json({ items: await fetchStammdatenPositionen() });
});

// Reihenfolge der Stammdatenpositionen speichern
router.put('/stammdaten-positionen/order', async (req, res) => {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 5000) {
    throw new HttpError(400, 'Ungültige Reihenfolge.');
  }
  const seen = new Set();
  const parsed = ids.map((raw) => {
    const id = Number(raw);
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) throw new HttpError(400, 'Ungültige Reihenfolge.');
    seen.add(id);
    return id;
  });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (let i = 0; i < parsed.length; i++) {
      await client.query('UPDATE kalkulation_stammdaten_positionen SET sort_order = $1 WHERE id = $2', [i + 1, parsed[i]]);
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true });
});

router.post('/stammdaten-positionen', async (req, res) => {
  const data = parseStammPositionFields(req.body || {});
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await requireArbeitsbereich(client, data.arbeitsbereich_id);
    const components = await parseStammPositionComponents(client, (req.body || {}).components);
    const posRes = await client.query(
      `INSERT INTO kalkulation_stammdaten_positionen (description, long_text, unit, note, arbeitsbereich_id, created_by, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,
               COALESCE((SELECT MAX(sort_order) + 1 FROM kalkulation_stammdaten_positionen), 1))
       RETURNING id`,
      [data.description, data.long_text, data.unit, data.note, data.arbeitsbereich_id, req.user.id]
    );
    const posId = posRes.rows[0].id;
    for (let i = 0; i < components.length; i++) {
      const c = components[i];
      await client.query(
        `INSERT INTO kalkulation_stammdaten_position_components
           (stammdaten_position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [posId, c.category, c.stammdaten_id, c.description, c.quantity, c.unit, c.unit_cost, i + 1]
      );
    }
    await client.query('COMMIT');
    const [item] = await fetchStammdatenPositionen(pool, posId);
    res.status(201).json({ item });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.put('/stammdaten-positionen/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Stammdatenpositions-ID ist ungültig.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = (
      await client.query(`SELECT ${STAMM_POSITION_COLUMNS} FROM kalkulation_stammdaten_positionen WHERE id = $1 FOR UPDATE`, [id])
    ).rows[0];
    if (!existing) throw new HttpError(404, 'Stammdatenposition nicht gefunden.');
    const data = parseStammPositionFields(req.body || {}, existing);
    await requireArbeitsbereich(client, data.arbeitsbereich_id);
    const rawComponents =
      (req.body || {}).components !== undefined
        ? (req.body || {}).components
        : (
            await client.query(
              `SELECT category, stammdaten_id, description, quantity, unit, unit_cost
                 FROM kalkulation_stammdaten_position_components
                WHERE stammdaten_position_id = $1 ORDER BY sort_order, id`,
              [id]
            )
          ).rows;
    const components = await parseStammPositionComponents(client, rawComponents);
    await client.query(
      `UPDATE kalkulation_stammdaten_positionen
          SET description = $1, long_text = $2, unit = $3, note = $4, arbeitsbereich_id = $5, updated_at = now()
        WHERE id = $6`,
      [data.description, data.long_text, data.unit, data.note, data.arbeitsbereich_id, id]
    );
    await client.query('DELETE FROM kalkulation_stammdaten_position_components WHERE stammdaten_position_id = $1', [id]);
    for (let i = 0; i < components.length; i++) {
      const c = components[i];
      await client.query(
        `INSERT INTO kalkulation_stammdaten_position_components
           (stammdaten_position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, c.category, c.stammdaten_id, c.description, c.quantity, c.unit, c.unit_cost, i + 1]
      );
    }
    await client.query('COMMIT');
    const [item] = await fetchStammdatenPositionen(pool, id);
    res.json({ item });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.delete('/stammdaten-positionen/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM kalkulation_stammdaten_positionen WHERE id = $1', [
    Number(req.params.id),
  ]);
  if (!rowCount) throw new HttpError(404, 'Stammdatenposition nicht gefunden.');
  res.json({ ok: true });
});

// --- Kataloge (z. B. je Baustoffhändler / Lieferant) mit Materialien ---

const KATALOG_ARTIKEL_COLUMNS =
  'id, katalog_id, category, article_no, name, unit, unit_price, note, sort_order, created_at, updated_at';

function normalizeKatalogArtikel(row) {
  return { ...row, unit_price: Number(row.unit_price) || 0 };
}

async function fetchKataloge(db = pool, katalogId = null) {
  const kats = (
    await db.query(
      `SELECT k.id, k.name, k.note, k.sort_order, k.created_by, cu.name AS created_by_name, k.created_at, k.updated_at
         FROM kalkulation_kataloge k
         LEFT JOIN users cu ON cu.id = k.created_by
        ${katalogId ? 'WHERE k.id = $1' : ''}
        ORDER BY k.sort_order, k.id`,
      katalogId ? [katalogId] : []
    )
  ).rows;
  if (kats.length === 0) return [];
  const artikel = (
    await db.query(
      `SELECT ${KATALOG_ARTIKEL_COLUMNS}
         FROM kalkulation_katalog_artikel
        WHERE katalog_id = ANY($1::int[])
        ORDER BY sort_order, name, id`,
      [kats.map((k) => k.id)]
    )
  ).rows.map(normalizeKatalogArtikel);
  const byKatalog = new Map();
  for (const a of artikel) {
    if (!byKatalog.has(a.katalog_id)) byKatalog.set(a.katalog_id, []);
    byKatalog.get(a.katalog_id).push(a);
  }
  return kats.map((k) => ({ ...k, artikel: byKatalog.get(k.id) || [] }));
}

function parseKatalogBody(body, existing = null) {
  const b = body || {};
  const name = clean(b.name !== undefined ? b.name : existing?.name);
  if (!name) throw new HttpError(400, 'Bitte eine Bezeichnung für den Katalog angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Bezeichnung des Katalogs ist zu lang.');
  const note = clean(b.note !== undefined ? b.note : existing?.note);
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz des Katalogs ist zu lang.');
  return { name, note };
}

function parseKatalogArtikelBody(body, existing = null) {
  const b = body || {};
  const rawCategory = clean(b.category !== undefined ? b.category : existing?.category) || 'material';
  if (!KALK_CATEGORY_KEYS.includes(rawCategory)) {
    throw new HttpError(400, 'Bitte eine gültige Kostenart auswählen.');
  }
  const category = rawCategory;
  const article_no = clean(b.article_no !== undefined ? b.article_no : existing?.article_no);
  if (article_no && article_no.length > 100) throw new HttpError(400, 'Die Artikelnummer ist zu lang.');
  const name = clean(b.name !== undefined ? b.name : existing?.name);
  if (!name) throw new HttpError(400, 'Bitte eine Materialbezeichnung angeben.');
  if (name.length > 300) throw new HttpError(400, 'Die Materialbezeichnung ist zu lang.');
  const unit = clean(b.unit !== undefined ? b.unit : existing?.unit);
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 30) throw new HttpError(400, 'Die Einheit ist zu lang.');
  const unit_price = parsePrice(
    b.unit_price !== undefined ? b.unit_price : existing?.unit_price,
    'Der Preis des Katalogmaterials'
  );
  const note = clean(b.note !== undefined ? b.note : existing?.note);
  if (note && note.length > 1000) throw new HttpError(400, 'Die Notiz des Katalogmaterials ist zu lang.');
  return { category, article_no, name, unit, unit_price, note };
}

router.get('/kataloge', async (req, res) => {
  res.json({ kataloge: await fetchKataloge(pool) });
});

router.post('/kataloge', async (req, res) => {
  const data = parseKatalogBody(req.body || {});
  const sortOrder = await nextStammSortOrder();
  const { rows } = await pool.query(
    'INSERT INTO kalkulation_kataloge (name, note, sort_order, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
    [data.name, data.note, sortOrder, req.user.id]
  );
  const [katalog] = await fetchKataloge(pool, rows[0].id);
  res.status(201).json({ katalog });
});

router.put('/kataloge/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Katalog-ID ist ungültig.');
  const existing = (await pool.query('SELECT * FROM kalkulation_kataloge WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Katalog nicht gefunden.');
  const data = parseKatalogBody(req.body || {}, existing);
  await pool.query(
    'UPDATE kalkulation_kataloge SET name = $1, note = $2, updated_at = now() WHERE id = $3',
    [data.name, data.note, id]
  );
  const [katalog] = await fetchKataloge(pool, id);
  res.json({ katalog });
});

router.delete('/kataloge/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Katalog-ID ist ungültig.');
  const { rowCount } = await pool.query('DELETE FROM kalkulation_kataloge WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Katalog nicht gefunden.');
  res.json({ ok: true });
});

router.post('/kataloge/:id/artikel', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Katalog-ID ist ungültig.');
  const existing = (await pool.query('SELECT id FROM kalkulation_kataloge WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Katalog nicht gefunden.');
  const data = parseKatalogArtikelBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_katalog_artikel (katalog_id, category, article_no, name, unit, unit_price, note, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7, COALESCE((SELECT MAX(sort_order) + 1 FROM kalkulation_katalog_artikel WHERE katalog_id = $1), 1))
     RETURNING ${KATALOG_ARTIKEL_COLUMNS}`,
    [id, data.category, data.article_no, data.name, data.unit, data.unit_price, data.note]
  );
  await pool.query('UPDATE kalkulation_kataloge SET updated_at = now() WHERE id = $1', [id]);
  res.status(201).json({ artikel: normalizeKatalogArtikel(rows[0]) });
});

router.put('/kataloge/:id/artikel/:artikelId', async (req, res) => {
  const id = Number(req.params.id);
  const artikelId = Number(req.params.artikelId);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(artikelId) || artikelId <= 0) {
    throw new HttpError(400, 'Katalog- oder Artikel-ID ist ungültig.');
  }
  const existing = (
    await pool.query('SELECT * FROM kalkulation_katalog_artikel WHERE id = $1 AND katalog_id = $2', [artikelId, id])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Katalogsartikel nicht gefunden.');
  const data = parseKatalogArtikelBody(req.body || {}, existing);
  const { rows } = await pool.query(
    `UPDATE kalkulation_katalog_artikel
        SET category = $1, article_no = $2, name = $3, unit = $4, unit_price = $5, note = $6, updated_at = now()
      WHERE id = $7 AND katalog_id = $8
      RETURNING ${KATALOG_ARTIKEL_COLUMNS}`,
    [data.category, data.article_no, data.name, data.unit, data.unit_price, data.note, artikelId, id]
  );
  await pool.query('UPDATE kalkulation_kataloge SET updated_at = now() WHERE id = $1', [id]);
  res.json({ artikel: normalizeKatalogArtikel(rows[0]) });
});

// Katalogeintrag zurück in die Kostenarten-Stammdaten verschieben
router.post('/kataloge/:id/artikel/:artikelId/in-stammdaten', async (req, res) => {
  const id = Number(req.params.id);
  const artikelId = Number(req.params.artikelId);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(artikelId) || artikelId <= 0) {
    throw new HttpError(400, 'Katalog- oder Artikel-ID ist ungültig.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const art = (
      await client.query(
        'SELECT * FROM kalkulation_katalog_artikel WHERE id = $1 AND katalog_id = $2 FOR UPDATE',
        [artikelId, id]
      )
    ).rows[0];
    if (!art) throw new HttpError(404, 'Katalogeintrag nicht gefunden.');
    const sortOrder = await nextStammSortOrder(client);
    const { rows } = await client.query(
      `INSERT INTO kalkulation_stammdaten (category, article_no, name, unit, unit_price, note, sort_order, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${STAMMDATEN_COLUMNS}`,
      [art.category, art.article_no, art.name, art.unit, art.unit_price, art.note, sortOrder, req.user.id]
    );
    await client.query('DELETE FROM kalkulation_katalog_artikel WHERE id = $1', [artikelId]);
    await client.query('UPDATE kalkulation_kataloge SET updated_at = now() WHERE id = $1', [id]);
    await client.query('COMMIT');
    res.status(201).json({ item: normalizeStammdaten(rows[0]) });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.delete('/kataloge/:id/artikel/:artikelId', async (req, res) => {
  const id = Number(req.params.id);
  const artikelId = Number(req.params.artikelId);
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(artikelId) || artikelId <= 0) {
    throw new HttpError(400, 'Katalog- oder Artikel-ID ist ungültig.');
  }
  const { rowCount } = await pool.query(
    'DELETE FROM kalkulation_katalog_artikel WHERE id = $1 AND katalog_id = $2',
    [artikelId, id]
  );
  if (!rowCount) throw new HttpError(404, 'Katalogsartikel nicht gefunden.');
  await pool.query('UPDATE kalkulation_kataloge SET updated_at = now() WHERE id = $1', [id]);
  res.json({ ok: true });
});

// --- Vorkalkulationen (Kopfdaten, Arbeitsbereich, Kalkulationsansatz) ---

function legacyAnsatzFromBody(b) {
  const a = defaultAnsatz('zuschlag1');
  a.distribution = 'ungleich';
  a.bgk = {
    lohn_geraete: 0,
    lohn_rest: parseNumberInput(b.surcharge_lohn) || 0,
    geraet: parseNumberInput(b.surcharge_geraet) || 0,
    material: parseNumberInput(b.surcharge_material) || 0,
    sonstiges: parseNumberInput(b.surcharge_sonstiges) || 0,
    pflanze: parseNumberInput(b.surcharge_pflanze) || 0,
    entsorgung: 0,
    fremdunternehmer: parseNumberInput(b.surcharge_fremdunternehmer) || 0,
  };
  a.agk = Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, 0]));
  a.wug = Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, 0]));
  a.agk_pct = 0;
  a.wug_pct = 0;
  a.fixkosten_pct_umsatz = 0;
  a.soll_db_std = 0;
  a.ziel_db_std = 0;
  return a;
}

function hasLegacySurchargeFields(b) {
  return ['surcharge_lohn', 'surcharge_material', 'surcharge_geraet', 'surcharge_pflanze', 'surcharge_fremdunternehmer', 'surcharge_sonstiges'].some(
    (key) => b[key] !== undefined
  );
}

async function resolveArbeitsbereichId(rawId) {
  if (rawId === undefined || rawId === null || rawId === '') return null;
  const id = Number(rawId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Arbeitsbereich ist ungültig.');
  const ab = await fetchArbeitsbereich(id);
  if (!ab) throw new HttpError(400, 'Arbeitsbereich nicht gefunden.');
  return ab;
}

function parseKalkBody(body, existing = null, ansatz = null) {
  const b = body || {};
  const title = clean(b.title !== undefined ? b.title : existing ? existing.title : '');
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
    project_name: text('project_name', 200, 'Die Baumaßnahme'),
    service_name: text('service_name', 500, 'Die Leistung'),
    bidder: text('bidder', 200, 'Der Bieter') || DEFAULT_BIDDER,
    tender_number: text('tender_number', 100, 'Die Vergabenummer'),
    phase: text('phase', 10, 'Die Phase'),
  };
  const currencyRaw = b.currency !== undefined ? clean(b.currency) : existing ? existing.currency : 'EUR';
  out.currency = (currencyRaw || 'EUR').toUpperCase().slice(0, 10);
  let tenderDate = existing ? isoDateOnly(existing.tender_date) : null;
  if (b.tender_date !== undefined) {
    const raw = clean(b.tender_date);
    if (!raw) tenderDate = null;
    else {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new HttpError(400, 'Das Datum ist ungültig.');
      const dt = new Date(`${raw}T00:00:00Z`);
      if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== raw) {
        throw new HttpError(400, 'Das Datum ist ungültig.');
      }
      tenderDate = raw;
    }
  }
  out.tender_date = tenderDate;
  const rawVat = b.vat_rate !== undefined ? b.vat_rate : existing ? existing.vat_rate : 19;
  const vat = parseNumberInput(rawVat);
  if (!Number.isFinite(vat) || vat < 0 || vat > 100) {
    throw new HttpError(400, 'Der Umsatzsteuersatz muss zwischen 0 und 100 % liegen.');
  }
  out.vat_rate = round2(vat);
  out.ansatz = ansatz || (existing ? normalizeStoredAnsatz(existing.ansatz) : defaultAnsatz());
  out.anschreiben = text('anschreiben', 12000, 'Das Anschreiben');
  out.vorbemerkungen = text('vorbemerkungen', 12000, 'Die Vorbemerkungen');
  out.nachbemerkungen = text('nachbemerkungen', 12000, 'Die Nachbemerkungen');

  const paymentTypes = ['sofort_netto', 'netto_tage', 'skonto', 'nachlass', 'freitext'];
  const payment_terms_type =
    b.payment_terms_type !== undefined
      ? clean(b.payment_terms_type) || 'sofort_netto'
      : existing?.payment_terms_type || 'sofort_netto';
  if (!paymentTypes.includes(payment_terms_type)) {
    throw new HttpError(400, 'Bitte gültige Zahlungsbedingungen auswählen.');
  }
  let payment_terms_pct = null;
  const rawPct = b.payment_terms_pct !== undefined ? b.payment_terms_pct : existing?.payment_terms_pct;
  if (rawPct !== undefined && rawPct !== null && String(rawPct).trim() !== '') {
    const n = parseNumberInput(rawPct);
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      throw new HttpError(400, 'Skonto/Nachlass muss zwischen 0 und 100 % liegen.');
    }
    payment_terms_pct = round2(n);
  }
  let payment_terms_days = null;
  const rawDays = b.payment_terms_days !== undefined ? b.payment_terms_days : existing?.payment_terms_days;
  if (rawDays !== undefined && rawDays !== null && String(rawDays).trim() !== '') {
    const n = parseNumberInput(rawDays);
    if (!Number.isInteger(n) || n < 1 || n > 365) {
      throw new HttpError(400, 'Die Zahlungsfrist muss zwischen 1 und 365 Tagen liegen.');
    }
    payment_terms_days = n;
  }
  const payment_terms_text = text('payment_terms_text', 2000, 'Die Zahlungsbedingungen');
  if (payment_terms_type === 'skonto' || payment_terms_type === 'nachlass') {
    if (payment_terms_pct === null) payment_terms_pct = 2;
    if (payment_terms_days === null) payment_terms_days = 10;
  } else if (payment_terms_type === 'netto_tage') {
    if (payment_terms_days === null) payment_terms_days = 30;
    payment_terms_pct = null;
  } else if (payment_terms_type === 'sofort_netto') {
    payment_terms_pct = null;
    payment_terms_days = null;
  } else if (payment_terms_type === 'freitext') {
    payment_terms_pct = null;
    payment_terms_days = null;
    if (!payment_terms_text) throw new HttpError(400, 'Bitte die Zahlungsbedingungen als Text angeben.');
  }
  out.payment_terms_type = payment_terms_type;
  out.payment_terms_pct = payment_terms_pct;
  out.payment_terms_days = payment_terms_days;
  out.payment_terms_text = payment_terms_text;
  return out;
}

router.get('/', async (req, res) => {
  const rows = (await pool.query(`${KALK_SELECT} ORDER BY k.created_at DESC, k.id DESC`)).rows;
  if (rows.length === 0) return res.json({ kalkulationen: [] });
  const ids = rows.map((r) => r.id);
  const { positionRows, componentsByPosition } = await fetchTreeRows(pool, ids);
  const posByKalk = new Map();
  for (const p of positionRows) {
    if (!posByKalk.has(p.kalkulation_id)) posByKalk.set(p.kalkulation_id, []);
    posByKalk.get(p.kalkulation_id).push({ ...p, components: componentsByPosition.get(p.id) || [] });
  }
  const kalkulationen = rows.map((row) => {
    const kalk = normalizeKalkulation(row);
    const positions = posByKalk.get(row.id) || [];
    const calc = calcKalkulation(kalk, positions);
    const componentCount = positions.reduce((sum, p) => sum + p.components.length, 0);
    return {
      id: row.id,
      kalkulation_number: row.kalkulation_number,
      title: row.title,
      client_name: row.client_name,
      client_address: row.client_address,
      site_address: row.site_address,
      description: row.description,
      note: row.note,
      status: kalk.status,
      kind: row.kind || 'kalkulation',
      project_id: row.project_id,
      project_number: row.project_number,
      project_name: row.linked_project_name,
      project_status: row.project_status,
      auftrag_datum: row.auftrag_datum,
      created_at: row.created_at,
      updated_at: row.updated_at,
      arbeitsbereich_id: row.arbeitsbereich_id,
      method: calc.method,
      distribution: calc.distribution,
      item_count: calc.position_count,
      position_count: calc.position_count,
      calculated_count: calc.calculated_position_count,
      open_count: calc.open_position_count,
      component_count: componentCount,
      base_total: calc.base_total,
      bgk_total: calc.bgk_total,
      agk_total: calc.agk_total,
      wug_total: calc.wug_total,
      surcharge_total: calc.surcharge_total,
      herstellkosten_total: calc.herstellkosten_total,
      selbstkosten_total: calc.selbstkosten_total,
      net_total: calc.net_total,
      vat_rate: calc.vat_rate,
      vat_amount: calc.vat_amount,
      gross_total: calc.gross_total,
      lohn_hours: calc.lohn_hours,
    };
  });
  res.json({ kalkulationen });
});

router.post('/', async (req, res) => {
  const b = req.body || {};
  const ab = await resolveArbeitsbereichId(b.arbeitsbereich_id);
  const base = ab
    ? { ...normalizeStoredAnsatz(ab.settings), method: ab.method, distribution: ab.distribution }
    : defaultAnsatz();
  let ansatz;
  if (b.ansatz !== undefined) ansatz = parseAnsatzInput(b.ansatz, base);
  else if (hasLegacySurchargeFields(b)) ansatz = parseAnsatzInput(legacyAnsatzFromBody(b), defaultAnsatz());
  else ansatz = base;
  const data = parseKalkBody(b, null, ansatz);
  const kind = b.kind === 'nachtrag' ? 'nachtrag' : 'kalkulation';
  let projectId = null;
  if (kind === 'nachtrag') {
    projectId = Number(b.project_id);
    if (!Number.isInteger(projectId) || projectId <= 0) {
      throw new HttpError(400, 'Bitte ein Projekt für den Nachtrag auswählen.');
    }
    const proj = (await pool.query('SELECT id, client, address, name FROM projects WHERE id = $1', [projectId])).rows[0];
    if (!proj) throw new HttpError(404, 'Projekt nicht gefunden.');
    if (!data.client_name) data.client_name = proj.client || null;
    if (!data.site_address) data.site_address = proj.address || null;
    if (!data.project_name) data.project_name = proj.name || null;
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const number = await nextKalkulationNumber(client, kind === 'nachtrag' ? 'N' : 'K');
    const { rows } = await client.query(
      `INSERT INTO kalkulationen (
         kalkulation_number, title, client_name, client_address, site_address, description, note,
         bidder, tender_number, phase, project_name, service_name, tender_date,
         vat_rate, currency, arbeitsbereich_id, ansatz, component_basis, kind, project_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,'einheit',$18,$19,$20) RETURNING id`,
      [
        number,
        data.title,
        data.client_name,
        data.client_address,
        data.site_address,
        data.description,
        data.note,
        data.bidder,
        data.tender_number,
        data.phase,
        data.project_name,
        data.service_name,
        data.tender_date,
        data.vat_rate,
        data.currency,
        ab ? ab.id : null,
        JSON.stringify(data.ansatz),
        kind,
        projectId,
        req.user.id,
      ]
    );
    await client.query(
      `UPDATE kalkulationen
          SET anschreiben = $1, vorbemerkungen = $2, nachbemerkungen = $3,
              payment_terms_type = $4, payment_terms_pct = $5, payment_terms_days = $6, payment_terms_text = $7
        WHERE id = $8`,
      [
        data.anschreiben,
        data.vorbemerkungen,
        data.nachbemerkungen,
        data.payment_terms_type,
        data.payment_terms_pct,
        data.payment_terms_days,
        data.payment_terms_text,
        rows[0].id,
      ]
    );
    await logHistory(client, {
      bereich: 'kalkulation',
      kalkulationId: rows[0].id,
      entityType: 'kalkulation',
      entityId: rows[0].id,
      action: 'angelegt',
      summary: `${kind === 'nachtrag' ? 'Nachtrag' : 'Vorkalkulation'} ${number} angelegt: ${data.title}`,
      userId: req.user.id,
    });
    await client.query('COMMIT');
    res.status(201).json(await fetchKalkulationDetail(rows[0].id));
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// --- Leistungsverzeichnis: Gliederungsebenen (Los / Titel / Untertitel), OZ automatisch nummerieren ---

const padNo = (n, len) => String(n).padStart(len, '0');

function trailingNumber(value) {
  const match = /(\d+)\s*$/.exec(String(value || '').trim());
  return match ? parseInt(match[1], 10) : null;
}

// Nächste Titelnummer: oberste Ebene fortlaufend 01, 02 …; Untertitel hierarchisch 01.01, 01.02 …
async function nextTitleNo(db, kalkulationId, parentId) {
  let parentNo = null;
  if (parentId) {
    const parent = (
      await db.query('SELECT id, title_no FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [
        parentId,
        kalkulationId,
      ])
    ).rows[0];
    if (!parent) throw new HttpError(400, 'Übergeordneter Titel nicht gefunden.');
    parentNo = clean(parent.title_no) || (await ensureTitleNo(db, kalkulationId, parent));
  }
  const rows = parentId
    ? (
        await db.query('SELECT title_no FROM kalkulation_titles WHERE kalkulation_id = $1 AND parent_id = $2', [
          kalkulationId,
          parentId,
        ])
      ).rows
    : (
        await db.query('SELECT title_no FROM kalkulation_titles WHERE kalkulation_id = $1 AND parent_id IS NULL', [
          kalkulationId,
        ])
      ).rows;
  let max = 0;
  for (const r of rows) {
    const n = trailingNumber(r.title_no);
    if (n !== null) max = Math.max(max, n);
  }
  return parentNo ? `${parentNo}.${padNo(max + 1, 2)}` : padNo(max + 1, 2);
}

async function ensureTitleNo(db, kalkulationId, title) {
  const current = clean(title.title_no);
  if (current) return current;
  const titleNo = await nextTitleNo(db, kalkulationId, title.parent_id || null);
  await db.query('UPDATE kalkulation_titles SET title_no = $1 WHERE id = $2 AND kalkulation_id = $3', [
    titleNo,
    title.id,
    kalkulationId,
  ]);
  return titleNo;
}

// Nächste Positions-OZ innerhalb eines Titels: <Titel-OZ>.<fortlaufend 4-stellig in 10er-Schritten> (z. B. 01.02.0010)
async function nextPositionNo(db, kalkulationId, title) {
  const titleNo = clean(title.title_no) || (await ensureTitleNo(db, kalkulationId, title));
  const rows = (
    await db.query('SELECT position_no FROM kalkulation_positions WHERE kalkulation_id = $1 AND title_id = $2', [
      kalkulationId,
      title.id,
    ])
  ).rows;
  let max = 0;
  for (const r of rows) {
    const n = trailingNumber(r.position_no);
    if (n !== null) max = Math.max(max, n);
  }
  const next = (Math.floor(max / 10) + 1) * 10;
  return `${titleNo}.${padNo(next, 4)}`;
}

async function parseTitleBody(db, kalkulationId, body, existing = null) {
  const b = body || {};
  const name = b.name !== undefined ? clean(b.name) : existing?.name || null;
  if (!name) throw new HttpError(400, 'Bitte eine Titelbezeichnung angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Titelbezeichnung ist zu lang.');
  let title_no = b.title_no !== undefined ? clean(b.title_no) : existing ? existing.title_no : null;
  // Bestehende Titel behalten ihre OZ; neue Titel werden ohne Angabe automatisch nummeriert.
  if (!title_no && existing) title_no = clean(existing.title_no);
  if (title_no && title_no.length > 50) throw new HttpError(400, 'Die Nummer / OZ ist zu lang.');

  const rawParent = b.parent_id !== undefined ? b.parent_id : existing ? existing.parent_id : null;
  let parentId = null;
  if (rawParent !== null && rawParent !== undefined && rawParent !== '') {
    parentId = Number(rawParent);
    if (!Number.isInteger(parentId) || parentId <= 0) throw new HttpError(400, 'Übergeordneter Titel ist ungültig.');
  }
  if (parentId) {
    const parent = (
      await db.query('SELECT id, kalkulation_id FROM kalkulation_titles WHERE id = $1', [parentId])
    ).rows[0];
    if (!parent || parent.kalkulation_id !== kalkulationId) {
      throw new HttpError(400, 'Übergeordneter Titel nicht gefunden.');
    }
  }
  if (existing) {
    if (parentId === existing.id) throw new HttpError(400, 'Ein Titel kann nicht unter sich selbst verschoben werden.');
    let cursor = parentId;
    for (let i = 0; i < 200 && cursor; i++) {
      if (cursor === existing.id) {
        throw new HttpError(400, 'Ein Titel kann nicht unter einen eigenen Untertitel verschoben werden.');
      }
      const row = (await db.query('SELECT parent_id FROM kalkulation_titles WHERE id = $1', [cursor])).rows[0];
      cursor = row?.parent_id || null;
    }
  }
  const requestedKind = clean(b.kind);
  const kind = TITLE_KINDS.includes(requestedKind)
    ? requestedKind
    : existing
      ? existing.kind || 'titel'
      : parentId
        ? 'untertitel'
        : 'titel';
  return { name, title_no, kind, parent_id: parentId };
}

router.post('/:id/titles', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  await requireKalkulation(kalkulationId);
  const data = await parseTitleBody(pool, kalkulationId, req.body || {});
  // OZ automatisch vergeben, wenn keine angegeben wurde (Standard in der Oberfläche)
  if (!data.title_no) data.title_no = await nextTitleNo(pool, kalkulationId, data.parent_id);
  const maxRes = await pool.query(
    `SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_titles
      WHERE kalkulation_id = $1 AND parent_id IS NOT DISTINCT FROM $2::int`,
    [kalkulationId, data.parent_id]
  );
  const sortOrder = Number(maxRes.rows[0].m) + 1;
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_titles (kalkulation_id, parent_id, kind, title_no, name, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${TITLE_COLUMNS}`,
    [kalkulationId, data.parent_id, data.kind, data.title_no, data.name, sortOrder]
  );
  await touchKalkulation(pool, kalkulationId);
  await logHistory(pool, {
    bereich: 'kalkulation',
    kalkulationId,
    entityType: 'titel',
    entityId: rows[0].id,
    action: 'angelegt',
    summary: `Titel angelegt: ${[rows[0].title_no, rows[0].name].filter(Boolean).join(' ')}`,
    userId: req.user.id,
  });
  res.status(201).json({ title: { ...rows[0], items: [], children: [] } });
});

router.put('/:id/titles/:titleId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const titleId = Number(req.params.titleId);
  await requireKalkulation(kalkulationId);
  const existing = (
    await pool.query('SELECT * FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [titleId, kalkulationId])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Titel nicht gefunden.');
  const data = await parseTitleBody(pool, kalkulationId, req.body || {}, existing);
  const { rows } = await pool.query(
    `UPDATE kalkulation_titles
        SET parent_id = $1, kind = $2, title_no = $3, name = $4
      WHERE id = $5 AND kalkulation_id = $6 RETURNING ${TITLE_COLUMNS}`,
    [data.parent_id, data.kind, data.title_no, data.name, titleId, kalkulationId]
  );
  await touchKalkulation(pool, kalkulationId);
  const changes = describeChanges(existing, rows[0], [
    ['title_no', 'Nummer'],
    ['name', 'Bezeichnung'],
    ['kind', 'Art'],
    ['parent_id', 'Überordnung'],
  ]);
  if (changes.length > 0) {
    await logHistory(pool, {
      bereich: 'kalkulation',
      kalkulationId,
      entityType: 'titel',
      entityId: titleId,
      action: 'geaendert',
      summary: `Titel geändert: ${[rows[0].title_no, rows[0].name].filter(Boolean).join(' ')}`,
      details: { changes },
      userId: req.user.id,
    });
  }
  res.json({ title: rows[0] });
});

router.delete('/:id/titles/:titleId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const titleId = Number(req.params.titleId);
  await requireKalkulation(kalkulationId);
  const existing = (
    await pool.query('SELECT * FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [titleId, kalkulationId])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Titel nicht gefunden.');
  await pool.query('DELETE FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [titleId, kalkulationId]);
  await touchKalkulation(pool, kalkulationId);
  await logHistory(pool, {
    bereich: 'kalkulation',
    kalkulationId,
    entityType: 'titel',
    entityId: titleId,
    action: 'geloescht',
    summary: `Titel gelöscht: ${[existing.title_no, existing.name].filter(Boolean).join(' ')}`,
    userId: req.user.id,
  });
  res.json({ ok: true });
});

// Titel verschieben: neuer übergeordneter Titel (null = oberste Ebene) und Zielindex bei den Geschwistern
router.put('/:id/titles/:titleId/move', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const titleId = Number(req.params.titleId);
  await requireKalkulation(kalkulationId);
  if (!Number.isInteger(titleId) || titleId <= 0) throw new HttpError(400, 'Titel-ID ist ungültig.');
  const body = req.body || {};
  let parentId = null;
  if (body.parent_id !== undefined && body.parent_id !== null && body.parent_id !== '') {
    parentId = Number(body.parent_id);
    if (!Number.isInteger(parentId) || parentId <= 0) throw new HttpError(400, 'Übergeordneter Titel ist ungültig.');
  }
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0) throw new HttpError(400, 'Zielposition ist ungültig.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = (
      await client.query('SELECT id, parent_id FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2 FOR UPDATE', [
        titleId,
        kalkulationId,
      ])
    ).rows[0];
    if (!existing) throw new HttpError(404, 'Titel nicht gefunden.');
    if (parentId === titleId) throw new HttpError(400, 'Ein Titel kann nicht unter sich selbst verschoben werden.');
    if (parentId !== null) {
      const parent = (
        await client.query('SELECT id FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [parentId, kalkulationId])
      ).rows[0];
      if (!parent) throw new HttpError(400, 'Übergeordneter Titel nicht gefunden.');
      // Zieltitel darf kein Nachfahre des verschobenen Titels sein
      let cursor = parentId;
      for (let i = 0; i < 500 && cursor; i++) {
        if (cursor === titleId) {
          throw new HttpError(400, 'Ein Titel kann nicht unter einen eigenen Untertitel verschoben werden.');
        }
        const row = (
          await client.query('SELECT parent_id FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [
            cursor,
            kalkulationId,
          ])
        ).rows[0];
        cursor = row?.parent_id || null;
      }
    }
    // Zielgeschwister ohne den verschobenen Titel in aktueller Reihenfolge
    const destRows = parentId === null
      ? (
          await client.query(
            `SELECT id FROM kalkulation_titles
              WHERE kalkulation_id = $1 AND parent_id IS NULL AND id <> $2
              ORDER BY sort_order, id`,
            [kalkulationId, titleId]
          )
        ).rows
      : (
          await client.query(
            `SELECT id FROM kalkulation_titles
              WHERE kalkulation_id = $1 AND parent_id = $2 AND id <> $3
              ORDER BY sort_order, id`,
            [kalkulationId, parentId, titleId]
          )
        ).rows;
    const destIds = destRows.map((r) => r.id);
    destIds.splice(Math.min(index, destIds.length), 0, titleId);
    const oldParentId = existing.parent_id || null;
    if (oldParentId !== parentId) {
      // Alte Geschwister lückenlos neu nummerieren
      const oldRows = oldParentId === null
        ? (
            await client.query(
              `SELECT id FROM kalkulation_titles
                WHERE kalkulation_id = $1 AND parent_id IS NULL AND id <> $2
                ORDER BY sort_order, id`,
              [kalkulationId, titleId]
            )
          ).rows
        : (
            await client.query(
              `SELECT id FROM kalkulation_titles
                WHERE kalkulation_id = $1 AND parent_id = $2 AND id <> $3
                ORDER BY sort_order, id`,
              [kalkulationId, oldParentId, titleId]
            )
          ).rows;
      for (let i = 0; i < oldRows.length; i++) {
        await client.query('UPDATE kalkulation_titles SET sort_order = $1 WHERE id = $2 AND kalkulation_id = $3', [
          i + 1,
          oldRows[i].id,
          kalkulationId,
        ]);
      }
      await client.query(
        'UPDATE kalkulation_titles SET parent_id = $1 WHERE id = $2 AND kalkulation_id = $3',
        [parentId, titleId, kalkulationId]
      );
    }
    for (let i = 0; i < destIds.length; i++) {
      await client.query(
        'UPDATE kalkulation_titles SET sort_order = $1 WHERE id = $2 AND kalkulation_id = $3',
        [i + 1, destIds[i], kalkulationId]
      );
    }
    await touchKalkulation(client, kalkulationId);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// Alle Titel- und Positions-OZ anhand der aktuellen LV-Struktur neu vergeben (fortlaufend)
async function renumberTitlesAndPositions(db, kalkulationId) {
  const titles = (
    await db.query('SELECT id, parent_id, sort_order FROM kalkulation_titles WHERE kalkulation_id = $1 ORDER BY sort_order, id', [
      kalkulationId,
    ])
  ).rows;
  const childrenByParent = new Map();
  for (const t of titles) {
    const key = t.parent_id || null;
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(t);
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0) || a.id - b.id);
  }
  let titleCount = 0;
  let positionCount = 0;
  async function visit(parentId, prefix) {
    const rows = childrenByParent.get(parentId) || [];
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i];
      const titleNo = prefix ? `${prefix}.${padNo(i + 1, 2)}` : padNo(i + 1, 2);
      await db.query(
        'UPDATE kalkulation_titles SET title_no = $1, sort_order = $2 WHERE id = $3 AND kalkulation_id = $4',
        [titleNo, i + 1, t.id, kalkulationId]
      );
      titleCount += 1;
      const posRows = (
        await db.query(
          'SELECT id FROM kalkulation_positions WHERE kalkulation_id = $1 AND title_id = $2 ORDER BY sort_order, id',
          [kalkulationId, t.id]
        )
      ).rows;
      for (let j = 0; j < posRows.length; j++) {
        const positionNo = `${titleNo}.${padNo((j + 1) * 10, 4)}`;
        await db.query(
          'UPDATE kalkulation_positions SET position_no = $1, sort_order = $2 WHERE id = $3 AND kalkulation_id = $4',
          [positionNo, j + 1, posRows[j].id, kalkulationId]
        );
        positionCount += 1;
      }
      await visit(t.id, titleNo);
    }
  }
  await visit(null, '');
  return { titles: titleCount, positions: positionCount };
}

router.post('/:id/renumber', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  await requireKalkulation(kalkulationId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const counts = await renumberTitlesAndPositions(client, kalkulationId);
    await touchKalkulation(client, kalkulationId);
    await client.query('COMMIT');
    res.json({ ok: true, ...counts });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// --- LV-Positionen ---

function parsePositionBody(body, existing = null) {
  const b = body || {};
  let position_no = b.position_no !== undefined ? clean(b.position_no) : existing ? existing.position_no : null;
  // Bestehende Positionen behalten ihre OZ; neue Positionen werden ohne Angabe automatisch nummeriert.
  if (!position_no && existing) position_no = clean(existing.position_no);
  if (position_no && position_no.length > 80) throw new HttpError(400, 'Die Position / OZ ist zu lang.');
  const short_text = b.short_text !== undefined ? clean(b.short_text) : existing ? existing.short_text : null;
  const rawDesc = b.description !== undefined ? clean(b.description) : existing ? existing.description : null;
  // Langtext darf geleert werden, solange ein Kurztext vorhanden ist; ohne eigene Angabe bleibt er wie bisher erhalten
  let description;
  if (b.description !== undefined) description = rawDesc || '';
  else if (existing) description = existing.description || '';
  else description = short_text || '';
  if (!short_text && !description) throw new HttpError(400, 'Bitte Kurz- oder Langtext angeben.');
  if (description && description.length > 20000) throw new HttpError(400, 'Der Langtext ist zu lang.');
  if (short_text && short_text.length > 500) throw new HttpError(400, 'Der Kurztext ist zu lang.');
  const qtyRaw = b.quantity !== undefined ? b.quantity : existing ? existing.quantity : 0;
  const quantity = qtyRaw === '' || qtyRaw === null ? 0 : parseNumberInput(qtyRaw);
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) {
    throw new HttpError(400, 'Die Menge ist ungültig.');
  }
  const unit = b.unit !== undefined ? clean(b.unit) || '' : existing ? existing.unit || '' : '';
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  const position_type = b.position_type !== undefined ? clean(b.position_type) || 'normal' : existing?.position_type || 'normal';
  if (!POSITION_TYPES.includes(position_type)) throw new HttpError(400, 'Ungültige Positionsart.');
  // Optionaler manueller EP netto je Einheit (null/leer = aus Bestandteilen kalkulieren)
  let price_override =
    existing && existing.price_override !== null && existing.price_override !== undefined
      ? Number(existing.price_override)
      : null;
  if (b.price_override !== undefined) {
    if (b.price_override === null || b.price_override === '') {
      price_override = null;
    } else {
      price_override = parsePrice(b.price_override, 'Der EP netto');
    }
  }
  return { position_no, short_text, description, quantity: round2(quantity), unit, position_type, price_override };
}

router.post('/:id/positions', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  await requireKalkulation(kalkulationId);
  const body = req.body || {};
  const titleId = Number(body.title_id);
  if (!Number.isInteger(titleId) || titleId <= 0) throw new HttpError(400, 'Bitte einen Titel auswählen.');
  // Optional: neue Position aus einer vorkalkulierten Stammdatenposition anlegen (Beschreibung/Einheit + Bestandteile)
  let stammPositionId = null;
  if (body.stammdaten_position_id !== undefined && body.stammdaten_position_id !== null && body.stammdaten_position_id !== '') {
    stammPositionId = Number(body.stammdaten_position_id);
    if (!Number.isInteger(stammPositionId) || stammPositionId <= 0) {
      throw new HttpError(400, 'Stammdatenposition ist ungültig.');
    }
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const title = (
      await client.query('SELECT id, title_no, parent_id FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [
        titleId,
        kalkulationId,
      ])
    ).rows[0];
    if (!title) throw new HttpError(400, 'Titel nicht gefunden.');
    let stammPosition = null;
    let stammComponents = [];
    if (stammPositionId) {
      stammPosition = (
        await client.query('SELECT id, description, long_text, unit FROM kalkulation_stammdaten_positionen WHERE id = $1', [
          stammPositionId,
        ])
      ).rows[0];
      if (!stammPosition) throw new HttpError(404, 'Stammdatenposition nicht gefunden.');
      stammComponents = (
        await client.query(
          `SELECT category, stammdaten_id, description, quantity, unit, unit_cost
             FROM kalkulation_stammdaten_position_components
            WHERE stammdaten_position_id = $1 ORDER BY sort_order, id`,
          [stammPositionId]
        )
      ).rows;
      if (stammComponents.length === 0) {
        throw new HttpError(400, 'Die Stammdatenposition enthält keine Bestandteile.');
      }
    }
    // Ohne eigene Texte/Einheit werden Beschreibung und Einheit aus der Stammdatenposition übernommen
    const bodyForParse = { ...body };
    if (stammPosition) {
      const hasShort = clean(bodyForParse.short_text);
      const hasDesc = clean(bodyForParse.description);
      if (!hasShort && !hasDesc) {
        bodyForParse.short_text = stammPosition.description.slice(0, 500);
        bodyForParse.description = stammPosition.long_text || stammPosition.description;
      }
      if (clean(bodyForParse.unit) === null) bodyForParse.unit = stammPosition.unit;
    }
    const data = parsePositionBody(bodyForParse);
    if (!data.position_no) data.position_no = await nextPositionNo(client, kalkulationId, title);
    const maxRes = await client.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_positions WHERE title_id = $1',
      [titleId]
    );
    const sortOrder = Number(maxRes.rows[0].m) + 1;
    const { rows } = await client.query(
      `INSERT INTO kalkulation_positions (
         kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type, sort_order, price_override)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${POSITION_COLUMNS}`,
      [
        kalkulationId,
        titleId,
        data.position_no,
        data.short_text,
        data.description,
        data.quantity,
        data.unit,
        data.position_type,
        sortOrder,
        data.price_override,
      ]
    );
    const positionRow = rows[0];
    const components = [];
    for (let i = 0; i < stammComponents.length; i++) {
      const c = stammComponents[i];
      const compRes = await client.query(
        `INSERT INTO kalkulation_components (
           position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${COMPONENT_COLUMNS}`,
        [positionRow.id, c.category, c.stammdaten_id, c.description, c.quantity, c.unit, c.unit_cost, i + 1]
      );
      components.push(normalizeComponentRow(compRes.rows[0]));
    }
    await touchKalkulation(client, kalkulationId);
    await logHistory(client, {
      bereich: 'kalkulation',
      kalkulationId,
      entityType: 'position',
      entityId: positionRow.id,
      action: 'angelegt',
      summary: `Position angelegt: ${[positionRow.position_no, positionRow.short_text || positionRow.description].filter(Boolean).join(' ')}`,
      details: { menge: positionRow.quantity, einheit: positionRow.unit, bestandteile: components.length },
      userId: req.user.id,
    });
    await client.query('COMMIT');
    res.status(201).json({ position: { ...normalizePositionRow(positionRow), components } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.put('/:id/positions/:positionId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  await requireKalkulation(kalkulationId);
  const existing = (
    await pool.query('SELECT * FROM kalkulation_positions WHERE id = $1 AND kalkulation_id = $2', [
      positionId,
      kalkulationId,
    ])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Position nicht gefunden.');
  const data = parsePositionBody(req.body || {}, existing);
  const { rows } = await pool.query(
    `UPDATE kalkulation_positions
        SET position_no = $1, short_text = $2, description = $3, quantity = $4, unit = $5, position_type = $6,
            price_override = $7
      WHERE id = $8 AND kalkulation_id = $9 RETURNING ${POSITION_COLUMNS}`,
    [
      data.position_no,
      data.short_text,
      data.description,
      data.quantity,
      data.unit,
      data.position_type,
      data.price_override,
      positionId,
      kalkulationId,
    ]
  );
  await touchKalkulation(pool, kalkulationId);
  const changes = describeChanges(existing, rows[0], [
    ['position_no', 'OZ'],
    ['short_text', 'Kurztext'],
    ['description', 'Langtext'],
    ['quantity', 'Menge'],
    ['unit', 'Einheit'],
    ['position_type', 'Positionsart'],
    ['price_override', 'EP (manuell)'],
  ]);
  if (changes.length > 0) {
    await logHistory(pool, {
      bereich: 'kalkulation',
      kalkulationId,
      entityType: 'position',
      entityId: positionId,
      action: 'geaendert',
      summary: `Position geändert: ${[rows[0].position_no, rows[0].short_text || rows[0].description].filter(Boolean).join(' ')}`,
      details: { changes },
      userId: req.user.id,
    });
  }
  res.json({ position: normalizePositionRow(rows[0]) });
});

router.delete('/:id/positions/:positionId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  await requireKalkulation(kalkulationId);
  const existing = (
    await pool.query('SELECT * FROM kalkulation_positions WHERE id = $1 AND kalkulation_id = $2', [
      positionId,
      kalkulationId,
    ])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Position nicht gefunden.');
  await pool.query('DELETE FROM kalkulation_positions WHERE id = $1 AND kalkulation_id = $2', [
    positionId,
    kalkulationId,
  ]);
  await touchKalkulation(pool, kalkulationId);
  await logHistory(pool, {
    bereich: 'kalkulation',
    kalkulationId,
    entityType: 'position',
    entityId: positionId,
    action: 'geloescht',
    summary: `Position gelöscht: ${[existing.position_no, existing.short_text || existing.description].filter(Boolean).join(' ')}`,
    userId: req.user.id,
  });
  res.json({ ok: true });
});

// Position verschieben: Ziel-Titel und Zielindex innerhalb dieses Titels
router.put('/:id/positions/:positionId/move', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  await requireKalkulation(kalkulationId);
  if (!Number.isInteger(positionId) || positionId <= 0) throw new HttpError(400, 'Positions-ID ist ungültig.');
  const body = req.body || {};
  const titleId = Number(body.title_id);
  if (!Number.isInteger(titleId) || titleId <= 0) throw new HttpError(400, 'Bitte einen Titel auswählen.');
  const index = Number(body.index);
  if (!Number.isInteger(index) || index < 0) throw new HttpError(400, 'Zielposition ist ungültig.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = (
      await client.query(
        'SELECT id, title_id FROM kalkulation_positions WHERE id = $1 AND kalkulation_id = $2 FOR UPDATE',
        [positionId, kalkulationId]
      )
    ).rows[0];
    if (!existing) throw new HttpError(404, 'Position nicht gefunden.');
    const targetTitle = (
      await client.query('SELECT id FROM kalkulation_titles WHERE id = $1 AND kalkulation_id = $2', [
        titleId,
        kalkulationId,
      ])
    ).rows[0];
    if (!targetTitle) throw new HttpError(400, 'Titel nicht gefunden.');
    const destRows = (
      await client.query(
        `SELECT id FROM kalkulation_positions
          WHERE kalkulation_id = $1 AND title_id = $2 AND id <> $3
          ORDER BY sort_order, id`,
        [kalkulationId, titleId, positionId]
      )
    ).rows;
    const destIds = destRows.map((r) => r.id);
    destIds.splice(Math.min(index, destIds.length), 0, positionId);
    const oldTitleId = existing.title_id;
    if (oldTitleId !== titleId) {
      // Alte Geschwister im bisherigen Titel lückenlos neu nummerieren
      const oldRows = (
        await client.query(
          `SELECT id FROM kalkulation_positions
            WHERE kalkulation_id = $1 AND title_id = $2 AND id <> $3
            ORDER BY sort_order, id`,
          [kalkulationId, oldTitleId, positionId]
        )
      ).rows;
      for (let i = 0; i < oldRows.length; i++) {
        await client.query('UPDATE kalkulation_positions SET sort_order = $1 WHERE id = $2 AND kalkulation_id = $3', [
          i + 1,
          oldRows[i].id,
          kalkulationId,
        ]);
      }
    }
    for (let i = 0; i < destIds.length; i++) {
      await client.query(
        'UPDATE kalkulation_positions SET title_id = $1, sort_order = $2 WHERE id = $3 AND kalkulation_id = $4',
        [titleId, i + 1, destIds[i], kalkulationId]
      );
    }
    await touchKalkulation(client, kalkulationId);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// Abweichende Zuschläge einer Position (Kalkulationsansatz der Position) speichern / zurücksetzen
router.put('/:id/positions/:positionId/ansatz', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  const kalkRow = await requireKalkulation(kalkulationId);
  await requirePosition(pool, kalkulationId, positionId);
  const override = parsePositionOverride(req.body || {}, kalkRow.ansatz);
  await pool.query(
    'UPDATE kalkulation_positions SET ansatz_override = $1::jsonb WHERE id = $2 AND kalkulation_id = $3',
    [JSON.stringify(override), positionId, kalkulationId]
  );
  await touchKalkulation(pool, kalkulationId);
  res.json({ ansatz_override: override });
});

router.delete('/:id/positions/:positionId/ansatz', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  await requireKalkulation(kalkulationId);
  await requirePosition(pool, kalkulationId, positionId);
  await pool.query(
    'UPDATE kalkulation_positions SET ansatz_override = NULL WHERE id = $1 AND kalkulation_id = $2',
    [positionId, kalkulationId]
  );
  await touchKalkulation(pool, kalkulationId);
  res.json({ ok: true });
});

// --- Kalkulationsbestandteile je LV-Position (Stammdaten / manuelle Kostenart-Zeile) ---

async function parseComponentBody(db, body, existing = null) {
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

  const qtyRaw = b.quantity !== undefined ? b.quantity : existing ? existing.quantity : null;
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

async function requirePosition(db, kalkulationId, positionId) {
  if (!Number.isInteger(positionId) || positionId <= 0) throw new HttpError(400, 'Positions-ID ist ungültig.');
  const pos = (
    await db.query('SELECT * FROM kalkulation_positions WHERE id = $1 AND kalkulation_id = $2', [
      positionId,
      kalkulationId,
    ])
  ).rows[0];
  if (!pos) throw new HttpError(404, 'Position nicht gefunden.');
  return pos;
}

router.post('/:id/positions/:positionId/components', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  await requireKalkulation(kalkulationId);
  await requirePosition(pool, kalkulationId, positionId);
  const data = await parseComponentBody(pool, req.body || {});
  const maxRes = await pool.query(
    'SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_components WHERE position_id = $1',
    [positionId]
  );
  const sortOrder = Number(maxRes.rows[0].m) + 1;
  const { rows } = await pool.query(
    `INSERT INTO kalkulation_components (
       position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${COMPONENT_COLUMNS}`,
    [positionId, data.category, data.stammdaten_id, data.description, data.quantity, data.unit, data.unit_cost, sortOrder]
  );
  await touchKalkulation(pool, kalkulationId);
  await logHistory(pool, {
    bereich: 'kalkulation',
    kalkulationId,
    entityType: 'bestandteil',
    entityId: rows[0].id,
    action: 'angelegt',
    summary: `Bestandteil angelegt: ${data.description} (${data.quantity} ${data.unit} × ${data.unit_cost} €)`,
    userId: req.user.id,
  });
  res.status(201).json({ component: normalizeComponentRow(rows[0]) });
});

// Bestandteile einer Stammdatenposition (vorkalkulierte Position) als Teilleistungen in die LV-Position übernehmen
router.post('/:id/positions/:positionId/components/from-stammdatenposition', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  await requireKalkulation(kalkulationId);
  await requirePosition(pool, kalkulationId, positionId);
  const spId = Number((req.body || {}).stammdaten_position_id);
  if (!Number.isInteger(spId) || spId <= 0) throw new HttpError(400, 'Bitte eine Stammdatenposition auswählen.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const sp = (
      await client.query('SELECT id, description FROM kalkulation_stammdaten_positionen WHERE id = $1', [spId])
    ).rows[0];
    if (!sp) throw new HttpError(404, 'Stammdatenposition nicht gefunden.');
    const comps = (
      await client.query(
        `SELECT category, stammdaten_id, description, quantity, unit, unit_cost
           FROM kalkulation_stammdaten_position_components
          WHERE stammdaten_position_id = $1 ORDER BY sort_order, id`,
        [spId]
      )
    ).rows;
    if (comps.length === 0) throw new HttpError(400, 'Die Stammdatenposition enthält keine Bestandteile.');
    const maxRes = await client.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_components WHERE position_id = $1',
      [positionId]
    );
    let order = Number(maxRes.rows[0].m) || 0;
    const components = [];
    for (const c of comps) {
      order += 1;
      const { rows } = await client.query(
        `INSERT INTO kalkulation_components (
           position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING ${COMPONENT_COLUMNS}`,
        [positionId, c.category, c.stammdaten_id, c.description, c.quantity, c.unit, c.unit_cost, order]
      );
      components.push(normalizeComponentRow(rows[0]));
    }
    await touchKalkulation(client, kalkulationId);
    await client.query('COMMIT');
    res.status(201).json({ components, stammdaten_position: sp });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.put('/:id/positions/:positionId/components/:componentId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  const componentId = Number(req.params.componentId);
  await requireKalkulation(kalkulationId);
  await requirePosition(pool, kalkulationId, positionId);
  if (!Number.isInteger(componentId) || componentId <= 0) throw new HttpError(400, 'Bestandteil-ID ist ungültig.');
  const existing = (
    await pool.query('SELECT * FROM kalkulation_components WHERE id = $1 AND position_id = $2', [componentId, positionId])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Bestandteil nicht gefunden.');
  const data = await parseComponentBody(pool, req.body || {}, existing);
  const { rows } = await pool.query(
    `UPDATE kalkulation_components
        SET category = $1, stammdaten_id = $2, description = $3, quantity = $4, unit = $5, unit_cost = $6
      WHERE id = $7 AND position_id = $8 RETURNING ${COMPONENT_COLUMNS}`,
    [
      data.category,
      data.stammdaten_id,
      data.description,
      data.quantity,
      data.unit,
      data.unit_cost,
      componentId,
      positionId,
    ]
  );
  await touchKalkulation(pool, kalkulationId);
  const compChanges = describeChanges(existing, rows[0], [
    ['category', 'Kostenart'],
    ['description', 'Bezeichnung'],
    ['quantity', 'Menge'],
    ['unit', 'Einheit'],
    ['unit_cost', 'Einzelpreis'],
  ]);
  if (compChanges.length > 0) {
    await logHistory(pool, {
      bereich: 'kalkulation',
      kalkulationId,
      entityType: 'bestandteil',
      entityId: componentId,
      action: 'geaendert',
      summary: `Bestandteil geändert: ${rows[0].description}`,
      details: { changes: compChanges },
      userId: req.user.id,
    });
  }
  res.json({ component: normalizeComponentRow(rows[0]) });
});

router.delete('/:id/positions/:positionId/components/:componentId', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const positionId = Number(req.params.positionId);
  const componentId = Number(req.params.componentId);
  await requireKalkulation(kalkulationId);
  await requirePosition(pool, kalkulationId, positionId);
  const existing = (
    await pool.query('SELECT * FROM kalkulation_components WHERE id = $1 AND position_id = $2', [componentId, positionId])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Bestandteil nicht gefunden.');
  await pool.query('DELETE FROM kalkulation_components WHERE id = $1 AND position_id = $2', [componentId, positionId]);
  await touchKalkulation(pool, kalkulationId);
  await logHistory(pool, {
    bereich: 'kalkulation',
    kalkulationId,
    entityType: 'bestandteil',
    entityId: componentId,
    action: 'geloescht',
    summary: `Bestandteil gelöscht: ${existing.description}`,
    userId: req.user.id,
  });
  res.json({ ok: true });
});

// --- GAEB-Import / -Export des LV der Vorkalkulation ---

function mergeKalkHeader(existing, imported, mode) {
  const imp = imported || {};
  const pick = (existingVal, impVal) => {
    if (mode === 'replace') return clean(impVal) || clean(existingVal) || null;
    return clean(existingVal) || clean(impVal) || null;
  };
  const pickDate = (existingVal, impVal) => {
    const e = isoDateOnly(existingVal);
    const i = isoDateOnly(impVal);
    if (mode === 'replace') return i || e || null;
    return e || i || null;
  };
  const impTitle = clean(imp.project_name);
  const title = mode === 'replace' && impTitle ? impTitle.slice(0, 200) : existing.title;
  const client_name = pick(existing.client_name, imp.client);
  const bidder = pick(existing.bidder, imp.bidder) || DEFAULT_BIDDER;
  const tender_number = pick(existing.tender_number, imp.tender_number);
  const phase = pick(existing.phase, imp.phase);
  const project_name = pick(existing.project_name, imp.project_name);
  const service_name = pick(existing.service_name, imp.service_name);
  const tender_date = pickDate(existing.tender_date, imp.tender_date);
  const curRaw = mode === 'replace' ? clean(imp.currency) || clean(existing.currency) : clean(existing.currency) || clean(imp.currency);
  const currency = /^[A-Za-z]{3}$/.test(curRaw || '') ? curRaw.toUpperCase() : 'EUR';
  let vat_rate = Number(existing.vat_rate) || 0;
  if (mode === 'replace' && imp.tax_rate !== null && imp.tax_rate !== undefined) {
    const rate = Number(imp.tax_rate);
    if (Number.isFinite(rate) && rate >= 0 && rate <= 100) vat_rate = round2(rate);
  }
  return {
    title: title.slice(0, 200),
    client_name: client_name ? client_name.slice(0, 200) : null,
    bidder: bidder ? bidder.slice(0, 200) : null,
    tender_number: tender_number ? tender_number.slice(0, 100) : null,
    phase: phase ? String(phase).slice(0, 10) : null,
    project_name: project_name ? project_name.slice(0, 200) : null,
    service_name: service_name ? service_name.slice(0, 500) : null,
    tender_date,
    currency,
    vat_rate,
  };
}

async function insertGaebTree(client, kalkulationId, nodes, parentId, startOrder) {
  let order = startOrder;
  let titles = 0;
  let positions = 0;
  for (const node of nodes || []) {
    order += 1;
    const kind = TITLE_KINDS.includes(node.kind) ? node.kind : parentId ? 'untertitel' : 'titel';
    const tr = await client.query(
      `INSERT INTO kalkulation_titles (kalkulation_id, parent_id, kind, title_no, name, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [kalkulationId, parentId, kind, node.title_no || null, node.name || 'Titel', order]
    );
    titles += 1;
    const titleId = tr.rows[0].id;
    let pOrder = 0;
    for (const it of node.items || []) {
      pOrder += 1;
      positions += 1;
      await client.query(
        `INSERT INTO kalkulation_positions (
           kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          kalkulationId,
          titleId,
          it.position_no || null,
          it.short_text || null,
          it.description || it.short_text || `Position ${pOrder}`,
          it.quantity ?? 0,
          it.unit || '',
          POSITION_TYPES.includes(it.position_type) ? it.position_type : 'normal',
          pOrder,
        ]
      );
    }
    if (node.children?.length) {
      const sub = await insertGaebTree(client, kalkulationId, node.children, titleId, 0);
      titles += sub.titles;
      positions += sub.positions;
    }
  }
  return { titles, positions };
}

router.post('/:id/import', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  await requireKalkulation(kalkulationId);
  const body = req.body || {};
  const filename = (clean(body.filename) || 'datei.x83').slice(0, 200);
  const mode = body.mode === 'replace' ? 'replace' : 'append';
  const raw = typeof body.data_base64 === 'string' ? body.data_base64 : '';
  if (!raw) throw new HttpError(400, 'Bitte eine GAEB-Datei auswählen.');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length === 0) throw new HttpError(400, 'Die Datei ist leer.');
  if (buf.length > GAEB_MAX_BYTES) throw new HttpError(400, 'Die Datei ist zu groß (max. 10 MB).');
  const parsed = parseGaebBuffer(buf);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const kalkRow = (await client.query('SELECT * FROM kalkulationen WHERE id = $1 FOR UPDATE', [kalkulationId]))
      .rows[0];
    if (!kalkRow) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
    if (mode === 'replace') {
      await client.query('DELETE FROM kalkulation_titles WHERE kalkulation_id = $1', [kalkulationId]);
    }
    const merged = mergeKalkHeader(kalkRow, parsed.header, mode);
    await client.query(
      `UPDATE kalkulationen
          SET title = $1, client_name = $2, bidder = $3, tender_number = $4, phase = $5, currency = $6,
              vat_rate = $7, project_name = $8, service_name = $9, tender_date = $10, updated_at = now()
        WHERE id = $11`,
      [
        merged.title,
        merged.client_name,
        merged.bidder,
        merged.tender_number,
        merged.phase,
        merged.currency,
        merged.vat_rate,
        merged.project_name,
        merged.service_name,
        merged.tender_date,
        kalkulationId,
      ]
    );
    const maxRes = await client.query(
      `SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_titles
        WHERE kalkulation_id = $1 AND parent_id IS NULL`,
      [kalkulationId]
    );
    const startOrder = mode === 'append' ? Number(maxRes.rows[0].m) || 0 : 0;
    const inserted = await insertGaebTree(client, kalkulationId, parsed.titles, null, startOrder);
    await logHistory(client, {
      bereich: 'kalkulation',
      kalkulationId,
      entityType: 'kalkulation',
      action: 'import',
      summary: `GAEB-Import „${filename}“ (${mode === 'replace' ? 'ersetzt' : 'ergänzt'}): ${inserted.titles} Titel, ${inserted.positions} Positionen`,
      details: { filename, mode, format: parsed.format, titles: inserted.titles, positions: inserted.positions },
      userId: req.user.id,
    });
    await client.query('COMMIT');
    const detail = await fetchKalkulationDetail(kalkulationId);
    res.status(201).json({
      ...detail,
      imported: {
        titles: inserted.titles,
        positions: inserted.positions,
        mode,
        filename,
        format: parsed.format,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

router.get('/:id/gaeb-export', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const detail = await fetchKalkulationDetail(id);
  if (!detail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  if (detail.kalkulation.titles.length === 0) {
    throw new HttpError(409, 'Bitte zuerst ein Leistungsverzeichnis anlegen oder importieren, bevor exportiert wird.');
  }
  const format = clean(req.query.format) || 'x84';
  if (!['x83', 'x84'].includes(format)) {
    throw new HttpError(400, 'Bitte das GAEB-Format x83 oder x84 angeben.');
  }
  const xml = buildGaebXml({
    kalkulation: detail.kalkulation,
    titles: detail.kalkulation.titles,
    format,
  });
  const filename = kalkulationGaebFilename(detail.kalkulation, format);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(xml);
});

// --- Dokumente als PDF (Kostenvoranschlag, Angebot, Auftragsbestätigung) ---

const KALK_DOC_COLUMNS = `id, doc_type, doc_number, to_char(doc_date, 'YYYY-MM-DD') AS doc_date, created_at`;

// Neues Dokument mit der nächsten freien Nummer anlegen – läuft innerhalb einer bestehenden Transaktion (db = Client).
// Jedes Ausgeben erzeugt ein neues Dokument (z. B. AN-2026-0002), auch wenn der Inhalt sich nur wenig ändert.
async function createKalkulationDocumentWithDb(db, kalkulationId, docType) {
  const year = await berlinYear(db);
  const prefix = KALK_DOC_PREFIX[docType];
  // Bereits vergebene Nummern (z. B. vorhandene Dokumente ohne Zählerstand) berücksichtigen
  const maxRes = await db.query(
    `SELECT COALESCE(MAX((regexp_match(doc_number, '([0-9]+)$'))[1]::int), 0) AS m
       FROM kalkulation_documents
      WHERE doc_type = $1 AND doc_number LIKE $2`,
    [docType, `${prefix}-${year}-%`]
  );
  const nextFromDocs = (Number(maxRes.rows[0].m) || 0) + 1;
  const counter = await db.query(
    `INSERT INTO kalkulation_document_counters (doc_type, year, last_no) VALUES ($1, $2, $3)
     ON CONFLICT (doc_type, year) DO UPDATE SET last_no = GREATEST(kalkulation_document_counters.last_no, $3 - 1) + 1
     RETURNING last_no`,
    [docType, year, nextFromDocs]
  );
  const docNumber = `${prefix}-${year}-${String(counter.rows[0].last_no).padStart(4, '0')}`;
  return (
    await db.query(
      `INSERT INTO kalkulation_documents (kalkulation_id, doc_type, doc_number, doc_date)
       VALUES ($1, $2, $3, (now() AT TIME ZONE 'Europe/Berlin')::date)
       RETURNING ${KALK_DOC_COLUMNS}`,
      [kalkulationId, docType, docNumber]
    )
  ).rows[0];
}

// Für die automatische Ablage beim „Auftrag anlegen“: letztes vorhandenes Dokument der Art verwenden, sonst neu anlegen
// (so wird z. B. ein zuvor ausgegebenes Angebot mit seiner bestehenden Nummer archiviert, ohne eine neue Nummer zu ziehen).
async function getOrCreateKalkulationDocumentWithDb(db, kalkulationId, docType) {
  const existing = (
    await db.query(
      `SELECT ${KALK_DOC_COLUMNS} FROM kalkulation_documents
        WHERE kalkulation_id = $1 AND doc_type = $2
        ORDER BY id DESC LIMIT 1`,
      [kalkulationId, docType]
    )
  ).rows[0];
  if (existing) return existing;
  return createKalkulationDocumentWithDb(db, kalkulationId, docType);
}

async function createKalkulationDocument(kalkulationId, docType) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const doc = await createKalkulationDocumentWithDb(client, kalkulationId, docType);
    await client.query('COMMIT');
    return doc;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Archiviert ein ausgegebenes Kalkulations-Dokument (KV, Angebot, Auftragsbestätigung) in der Bauakte
// des verknüpften Projekts (Kategorie „Pläne und Dateien“, immer für Mitarbeiter ausgeblendet).
// Bei erneutem Ausgeben wird die vorhandene Datei aktualisiert (kein Duplikat).
async function archiveKalkulationDocumentInBauakte(
  db,
  { projectId, kalkulationId, docType, document, pdfBuf, userId, note, kind = 'kalkulation' }
) {
  const docLabel = kalkulationDocumentLabel(docType, kind);
  const title = `${docLabel} ${document.doc_number}`.slice(0, 200);
  const filename = kalkulationPdfFilename(docType, document.doc_number, kind);
  const finalNote = clean(note) ? String(note).slice(0, 1000) : null;
  // Jede Ausgabe ist eine eigene Datei (mit eigener Dokumentnummer); vorhandene Dateien werden nicht überschrieben.
  const inserted = await db.query(
    `INSERT INTO project_files (
       project_id, kind, title, note, filename, mime_type, size_bytes, data, visible_to_employees,
       created_by, kalkulation_id, kalkulation_doc_type)
     VALUES ($1, 'plan', $2, $3, $4, 'application/pdf', $5, $6, FALSE, $7, $8, $9)
     RETURNING id`,
    [projectId, title, finalNote, filename, pdfBuf.length, pdfBuf, userId, kalkulationId, docType]
  );
  return inserted.rows[0].id;
}

router.get('/:id/pdf', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const docType = clean(req.query.type);
  if (!KALK_DOC_TYPES.includes(docType)) {
    throw new HttpError(400, 'Bitte den Dokumenttyp angeben (kostenvoranschlag, angebot oder auftragsbestaetigung).');
  }
  const detail = await fetchKalkulationDetail(id);
  if (!detail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  if (detail.kalkulation.positions.length === 0) {
    throw new HttpError(409, 'Bitte zuerst Positionen im Leistungsverzeichnis anlegen, bevor ein PDF ausgegeben wird.');
  }
  // Jedes Ausgeben erzeugt ein neues Dokument mit der nächsten Nummer (z. B. AN-2026-0002)
  const document = await createKalkulationDocument(id, docType);
  const calc = { ...detail.kalkulation.calc, positions: detail.kalkulation.positions };
  const pdfBuf = await generateKalkulationPdfBuffer({
    kalkulation: detail.kalkulation,
    calc,
    document,
    docType,
  });
  // Bei verknüpftem Projekt (Auftrag bereits angelegt) das Dokument als eigene Datei in der Bauakte ablegen
  if (detail.kalkulation.project_id) {
    await archiveKalkulationDocumentInBauakte(pool, {
      projectId: detail.kalkulation.project_id,
      kalkulationId: id,
      docType,
      document,
      pdfBuf,
      userId: req.user.id,
      kind: detail.kalkulation.kind || 'kalkulation',
      note:
        detail.kalkulation.kind === 'nachtrag'
          ? `Aus Nachtrag ${detail.kalkulation.kalkulation_number} als PDF ausgegeben (${document.doc_number}).`
          : `Aus Vorkalkulation ${detail.kalkulation.kalkulation_number} als PDF ausgegeben (${document.doc_number}).`,
    });
  }
  const filename = kalkulationPdfFilename(docType, document.doc_number, detail.kalkulation.kind || 'kalkulation');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdfBuf);
});

// --- EFB-Formblätter (221 Preisermittlung bei Zuschlagskalkulation, 223 Aufgliederung der Einheitspreise) ---

async function prepareEfbPdf(id) {
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const detail = await fetchKalkulationDetail(id);
  if (!detail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  if (detail.kalkulation.positions.length === 0) {
    throw new HttpError(409, 'Bitte zuerst Positionen im Leistungsverzeichnis anlegen, bevor ein EFB ausgegeben wird.');
  }
  const calc = { ...detail.kalkulation.calc, positions: detail.kalkulation.positions };
  return { kalkulation: detail.kalkulation, calc };
}

router.get('/:id/efb-221', async (req, res) => {
  const input = await prepareEfbPdf(Number(req.params.id));
  await sendEfb221Pdf(res, input);
});

router.get('/:id/efb-223', async (req, res) => {
  const input = await prepareEfbPdf(Number(req.params.id));
  await sendEfb223Pdf(res, input);
});

// --- Projekt als Auftrag anlegen + LV/Angebot ins Projekt übernehmen ---

async function copyTitlesToProject(client, projectId, kalkulationId, parentProjectTitleId, parentKalkTitleId, calcByPosition) {
  const titleRows = (
    await client.query(
      `SELECT * FROM kalkulation_titles
        WHERE kalkulation_id = $1 AND parent_id IS NOT DISTINCT FROM $2::int
        ORDER BY sort_order, id`,
      [kalkulationId, parentKalkTitleId]
    )
  ).rows;
  for (const t of titleRows) {
    const newTitle = (
      await client.query(
        `INSERT INTO lv_titles (project_id, parent_id, kind, title_no, name, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [projectId, parentProjectTitleId, t.kind || 'titel', t.title_no, t.name, t.sort_order]
      )
    ).rows[0];
    const posRows = (
      await client.query(
        `SELECT id, position_no, short_text, description, quantity, unit, position_type, sort_order
           FROM kalkulation_positions WHERE title_id = $1 ORDER BY sort_order, id`,
        [t.id]
      )
    ).rows;
    let itemOrder = 0;
    for (const p of posRows) {
      itemOrder += 1;
      const calcPos = calcByPosition.get(p.id);
      const unitPrice = calcPos?.calculated ? calcPos.unit_price : null;
      const totalPrice = calcPos?.calculated ? calcPos.total_price : null;
      const lohnHours = calcPos ? Number(calcPos.lohn_hours) || 0 : 0;
      const hours = lohnHours > 0 ? Math.round(lohnHours * 100) / 100 : null;
      await client.query(
        `INSERT INTO lv_items (title_id, position_no, short_text, description, quantity, unit, unit_price, total_price,
                               hours, position_type, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          newTitle.id,
          p.position_no,
          p.short_text,
          p.description,
          p.quantity,
          p.unit,
          unitPrice,
          totalPrice,
          hours,
          p.position_type || 'normal',
          itemOrder,
        ]
      );
    }
    await copyTitlesToProject(client, projectId, kalkulationId, newTitle.id, t.id, calcByPosition);
  }
}

router.post('/:id/auftrag', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const kalkRow = (await client.query('SELECT * FROM kalkulationen WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!kalkRow) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
    if (kalkRow.kind === 'nachtrag') {
      // Nachtrag als Auftrag übernehmen: Status „Beauftragt“ setzen und LV ins verknüpfte Projekt übernehmen
      if (kalkRow.status === 'auftrag_erhalten') {
        throw new HttpError(409, 'Dieser Nachtrag ist bereits beauftragt.');
      }
      const { positionRows } = await fetchTreeRows(client, id);
      if (positionRows.length === 0) {
        throw new HttpError(400, 'Bitte zuerst Positionen im Leistungsverzeichnis anlegen, bevor der Nachtrag beauftragt wird.');
      }
      await client.query(
        `UPDATE kalkulationen
            SET status = 'auftrag_erhalten',
                auftrag_datum = COALESCE(auftrag_datum, (now() AT TIME ZONE 'Europe/Berlin')::date),
                updated_at = now()
          WHERE id = $1`,
        [id]
      );
      await syncNachtragLv(client, id, { userId: req.user.id });
      await logHistory(client, {
        bereich: 'kalkulation',
        kalkulationId: id,
        entityType: 'kalkulation',
        entityId: id,
        action: 'auftrag',
        summary: `Nachtrag als Auftrag übernommen: ${kalkRow.kalkulation_number} „${kalkRow.title}“ (Status Beauftragt)`,
        details: { status_from: kalkRow.status, status_to: 'auftrag_erhalten', project_id: kalkRow.project_id },
        userId: req.user.id,
      });
      await client.query('COMMIT');
      const detail = await fetchKalkulationDetail(id);
      return res.status(201).json(detail);
    }
    if (kalkRow.project_id) {
      throw new HttpError(409, 'Für diese Vorkalkulation wurde bereits ein Projekt als Auftrag angelegt.');
    }
    const { positionRows, componentsByPosition } = await fetchTreeRows(client, id);
    const positionsWithComponents = positionRows.map((p) => ({
      ...p,
      components: componentsByPosition.get(p.id) || [],
    }));
    if (positionsWithComponents.length === 0) {
      throw new HttpError(400, 'Bitte zuerst Positionen im Leistungsverzeichnis anlegen, bevor ein Auftrag daraus wird.');
    }
    const kalk = normalizeKalkulation(kalkRow);
    const calc = calcKalkulation(kalk, positionsWithComponents);
    const calcByPosition = new Map(calc.positions.map((p) => [p.id, p]));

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

    // Leistungsverzeichnis (Gliederung + Positionen mit kalkulierten Verkaufspreisen) ins Projekt übernehmen
    await client.query(
      `INSERT INTO lv_headers (project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())`,
      [
        projectId,
        kalk.project_name || kalk.title,
        kalk.client_name,
        kalk.bidder || DEFAULT_BIDDER,
        kalk.tender_number,
        kalk.phase,
        kalk.currency || 'EUR',
        calc.vat_rate,
      ]
    );
    await copyTitlesToProject(client, projectId, id, null, null, calcByPosition);

    await client.query(
      `UPDATE kalkulationen
          SET project_id = $1, auftrag_datum = (now() AT TIME ZONE 'Europe/Berlin')::date,
              status = 'auftrag_erhalten', updated_at = now()
        WHERE id = $2`,
      [projectId, id]
    );

    // Kopien der Dokumente als PDF unter „Pläne und Dateien“ ablegen – nur für Admin/Bauleiter sichtbar:
    // Angebot und Auftragsbestätigung immer, Kostenvoranschlag nur falls bereits vorhanden.
    const detailTx = await fetchKalkulationDetail(id, client);
    const calcPdf = { ...detailTx.kalkulation.calc, positions: detailTx.kalkulation.positions };
    const kvExists = (
      await client.query(
        "SELECT 1 FROM kalkulation_documents WHERE kalkulation_id = $1 AND doc_type = 'kostenvoranschlag'",
        [id]
      )
    ).rowCount > 0;
    const archiveTypes = kvExists
      ? ['kostenvoranschlag', 'angebot', 'auftragsbestaetigung']
      : ['angebot', 'auftragsbestaetigung'];
    for (const docType of archiveTypes) {
      const docMeta = await getOrCreateKalkulationDocumentWithDb(client, id, docType);
      const pdfBuf = await generateKalkulationPdfBuffer({
        kalkulation: detailTx.kalkulation,
        calc: calcPdf,
        document: docMeta,
        docType,
      });
      await archiveKalkulationDocumentInBauakte(client, {
        projectId,
        kalkulationId: id,
        docType,
        document: docMeta,
        pdfBuf,
        userId: req.user.id,
        kind: kalk.kind || 'kalkulation',
        note: `Automatisch bei Auftragserteilung aus Vorkalkulation ${kalk.kalkulation_number} übernommen.`,
      });
    }
    await logHistory(client, {
      bereich: 'kalkulation',
      kalkulationId: id,
      entityType: 'kalkulation',
      entityId: id,
      action: 'auftrag',
      summary: `Als Auftrag übernommen: Projekt ${projectNumber} „${kalk.title}“ angelegt`,
      details: { project_id: projectId, project_number: projectNumber },
      userId: req.user.id,
    });
    await logHistory(client, {
      bereich: 'lv',
      projectId,
      entityType: 'lv',
      action: 'uebernommen',
      summary: `LV aus Vorkalkulation ${kalk.kalkulation_number} übernommen (Auftragserteilung)`,
      details: { kalkulation_id: id, kalkulation_number: kalk.kalkulation_number },
      userId: req.user.id,
    });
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

// --- Preisanfragen & Preisspiegel (LV-Positionen an Lieferanten anfragen, Angebote vergleichen) ---

function parseIsoDateField(raw, label = 'Das Datum') {
  const value = clean(raw);
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new HttpError(400, `${label} ist ungültig.`);
  const dt = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, `${label} ist ungültig.`);
  }
  return value;
}

function parseOptionalNonNegative(raw, label, { max = 100000000, digits = 4 } = {}) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const n = Number(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) throw new HttpError(400, `${label} ist ungültig.`);
  const factor = 10 ** digits;
  return Math.round(n * factor) / factor;
}

async function fetchPreisanfrageDetail(id, db = pool) {
  const row = (
    await db.query(
      `SELECT p.id, p.kalkulation_id, p.title, p.subject, p.message,
              to_char(p.due_date, 'YYYY-MM-DD') AS due_date,
              p.created_by, p.created_at, p.updated_at,
              k.kalkulation_number, k.title AS kalkulation_title, k.project_name, k.service_name,
              k.tender_number, k.bidder, k.client_name
         FROM kalkulation_preisanfragen p
         JOIN kalkulationen k ON k.id = p.kalkulation_id
        WHERE p.id = $1`,
      [id]
    )
  ).rows[0];
  if (!row) return null;
  const positions = (
    await db.query(
      `SELECT id, source_position_id, position_no, title_path, position_type, short_text, description, quantity, unit, sort_order
         FROM kalkulation_preisanfrage_positions WHERE preisanfrage_id = $1 ORDER BY sort_order, id`,
      [id]
    )
  ).rows.map((p) => ({ ...p, quantity: Number(p.quantity) || 0 }));
  // Ältere Preisanfragen ohne gespeicherten Titelpfad: Gliederung aus dem aktuellen LV der Vorkalkulation ergänzen
  if (positions.some((p) => !Array.isArray(p.title_path) || p.title_path.length === 0)) {
    const posRows = (
      await db.query('SELECT id, title_id FROM kalkulation_positions WHERE kalkulation_id = $1', [row.kalkulation_id])
    ).rows;
    const titleRows = (
      await db.query(
        'SELECT id, parent_id, kind, title_no, name FROM kalkulation_titles WHERE kalkulation_id = $1',
        [row.kalkulation_id]
      )
    ).rows;
    const titleById = new Map(titleRows.map((t) => [t.id, t]));
    const pathCache = new Map();
    const titlePathFor = (titleId) => {
      if (pathCache.has(titleId)) return pathCache.get(titleId);
      const chain = [];
      let cur = titleById.get(titleId);
      for (let guard = 0; cur && guard < 20; guard += 1) {
        chain.unshift({ title_no: cur.title_no || null, name: cur.name || 'Titel', kind: cur.kind || 'titel' });
        cur = cur.parent_id ? titleById.get(cur.parent_id) : null;
      }
      pathCache.set(titleId, chain);
      return chain;
    };
    const titleIdByPosition = new Map(posRows.map((p) => [p.id, p.title_id]));
    for (const p of positions) {
      if ((!Array.isArray(p.title_path) || p.title_path.length === 0) && p.source_position_id) {
        const titleId = titleIdByPosition.get(p.source_position_id);
        if (titleId) p.title_path = titlePathFor(titleId);
      }
    }
  }
  const suppliers = (
    await db.query(
      `SELECT s.id, s.address_id, s.supplier_name, s.contact_name, s.email, s.status, s.sent_at, s.offered_at,
              s.sort_order, a.street, a.zip, a.city
         FROM kalkulation_preisanfrage_suppliers s
         LEFT JOIN addresses a ON a.id = s.address_id
        WHERE s.preisanfrage_id = $1 ORDER BY s.sort_order, s.id`,
      [id]
    )
  ).rows;
  const offers = (
    await db.query(
      `SELECT o.supplier_id, o.position_id, o.unit_price, o.offered_quantity, o.note
         FROM kalkulation_preisanfrage_offers o
         JOIN kalkulation_preisanfrage_suppliers s ON s.id = o.supplier_id
        WHERE s.preisanfrage_id = $1`,
      [id]
    )
  ).rows;
  const offerMap = new Map();
  for (const o of offers) {
    if (!offerMap.has(o.supplier_id)) offerMap.set(o.supplier_id, {});
    offerMap.get(o.supplier_id)[String(o.position_id)] = {
      unit_price: o.unit_price === null || o.unit_price === undefined ? null : Number(o.unit_price),
      offered_quantity:
        o.offered_quantity === null || o.offered_quantity === undefined ? null : Number(o.offered_quantity),
      note: o.note || '',
    };
  }
  const suppliersWithOffers = suppliers.map((s) => ({ ...s, offers: offerMap.get(s.id) || {} }));
  return { ...row, positions, suppliers: suppliersWithOffers };
}

async function requirePreisanfrage(id) {
  const pfId = Number(id);
  if (!Number.isInteger(pfId) || pfId <= 0) throw new HttpError(400, 'Preisanfrage-ID ist ungültig.');
  const pf = await fetchPreisanfrageDetail(pfId);
  if (!pf) throw new HttpError(404, 'Preisanfrage nicht gefunden.');
  return pf;
}

// Position-ID -> Titelpfad (für die GAEB-Datei der Preisanfrage)
function buildPositionTitlePathMap(titles) {
  const map = new Map();
  const walk = (nodes, parentPath = []) => {
    for (const node of nodes || []) {
      const seg = {
        title_no: node.title_no || null,
        name: node.name || 'Titel',
        kind: node.kind || 'titel',
      };
      const path = [...parentPath, seg];
      for (const item of node.items || []) map.set(item.id, path);
      walk(node.children || [], path);
    }
  };
  walk(titles || []);
  return map;
}

router.get('/:id/preisanfragen', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  await requireKalkulation(kalkulationId);
  const ids = (
    await pool.query(
      'SELECT id FROM kalkulation_preisanfragen WHERE kalkulation_id = $1 ORDER BY created_at DESC, id DESC',
      [kalkulationId]
    )
  ).rows.map((r) => r.id);
  const preisanfragen = [];
  for (const pfId of ids) {
    const detail = await fetchPreisanfrageDetail(pfId);
    if (detail) preisanfragen.push(detail);
  }
  res.json({ preisanfragen, smtp_configured: isMailConfigured() });
});

router.post('/:id/preisanfragen', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  const kalkRow = await requireKalkulation(kalkulationId);
  const b = req.body || {};
  const positionIds = [
    ...new Set(
      (Array.isArray(b.position_ids) ? b.position_ids : [])
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0)
    ),
  ];
  if (positionIds.length === 0) throw new HttpError(400, 'Bitte mindestens eine Position auswählen.');
  const supplierIds = [
    ...new Set(
      (Array.isArray(b.supplier_ids) ? b.supplier_ids : [])
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0)
    ),
  ];
  if (supplierIds.length === 0) throw new HttpError(400, 'Bitte mindestens einen Lieferanten auswählen.');

  const kalkDetail = await fetchKalkulationDetail(kalkulationId);
  if (!kalkDetail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const selectedPositions = kalkDetail.kalkulation.positions.filter((p) => positionIds.includes(p.id));
  if (selectedPositions.length !== positionIds.length) {
    throw new HttpError(400, 'Mindestens eine ausgewählte Position gehört nicht zu dieser Vorkalkulation.');
  }
  const supplierRows = (
    await pool.query(
      `SELECT id, name, contact_name, email FROM addresses
        WHERE id = ANY($1::int[]) AND type = 'lieferant'`,
      [supplierIds]
    )
  ).rows;
  if (supplierRows.length !== supplierIds.length) {
    throw new HttpError(400, 'Mindestens ein ausgewählter Lieferant wurde nicht gefunden (Art Lieferant).');
  }
  const supplierById = new Map(supplierRows.map((s) => [s.id, s]));
  const orderedSuppliers = supplierIds.map((id) => supplierById.get(id));
  for (const s of orderedSuppliers) {
    if (!clean(s.email)) {
      throw new HttpError(400, `Für den Lieferanten „${s.name}“ ist keine E-Mail-Adresse hinterlegt.`);
    }
  }
  const title = (clean(b.title) || `Preisanfrage ${kalkRow.kalkulation_number}`).slice(0, 200);
  const subject = clean(b.subject);
  if (subject && subject.length > 300) throw new HttpError(400, 'Der Betreff ist zu lang.');
  const message = clean(b.message);
  if (message && message.length > 5000) throw new HttpError(400, 'Die Nachricht ist zu lang.');
  const dueDate = parseIsoDateField(b.due_date, 'Die Antwortfrist');

  const client = await pool.connect();
  let pfId;
  try {
    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO kalkulation_preisanfragen (kalkulation_id, title, subject, message, due_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [kalkulationId, title, subject || null, message || null, dueDate, req.user.id]
    );
    pfId = ins.rows[0].id;
    const titlePathByPosition = buildPositionTitlePathMap(kalkDetail.kalkulation.titles);
    for (let i = 0; i < selectedPositions.length; i++) {
      const p = selectedPositions[i];
      await client.query(
        `INSERT INTO kalkulation_preisanfrage_positions
           (preisanfrage_id, source_position_id, position_no, title_path, position_type, short_text, description, quantity, unit, sort_order)
         VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10)`,
        [
          pfId,
          p.id,
          p.position_no || null,
          JSON.stringify(titlePathByPosition.get(p.id) || []),
          ['normal', 'bedarf', 'wahl', 'zulage'].includes(p.position_type) ? p.position_type : 'normal',
          p.short_text || null,
          p.description || '',
          Number(p.quantity) || 0,
          p.unit || '',
          i + 1,
        ]
      );
    }
    for (let i = 0; i < orderedSuppliers.length; i++) {
      const s = orderedSuppliers[i];
      await client.query(
        `INSERT INTO kalkulation_preisanfrage_suppliers
           (preisanfrage_id, address_id, supplier_name, contact_name, email, status, sort_order)
         VALUES ($1,$2,$3,$4,$5,'offen',$6)`,
        [pfId, s.id, s.name, s.contact_name || null, clean(s.email), i + 1]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ preisanfrage: await fetchPreisanfrageDetail(pfId) });
});

router.put('/preisanfragen/:pfId', async (req, res) => {
  const pf = await requirePreisanfrage(req.params.pfId);
  const b = req.body || {};
  const sets = [];
  const params = [];
  const push = (sql, value) => {
    params.push(value);
    sets.push(`${sql} = $${params.length}`);
  };
  if (b.title !== undefined) {
    const title = clean(b.title);
    if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung angeben.');
    if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
    push('title', title);
  }
  if (b.subject !== undefined) {
    const subject = clean(b.subject);
    if (subject && subject.length > 300) throw new HttpError(400, 'Der Betreff ist zu lang.');
    push('subject', subject || null);
  }
  if (b.message !== undefined) {
    const message = clean(b.message);
    if (message && message.length > 5000) throw new HttpError(400, 'Die Nachricht ist zu lang.');
    push('message', message || null);
  }
  if (b.due_date !== undefined) push('due_date', parseIsoDateField(b.due_date, 'Die Antwortfrist'));

  const positionIdSet = new Set(pf.positions.map((p) => p.id));
  const supplierIdSet = new Set(pf.suppliers.map((s) => s.id));
  const supplierUpdates = Array.isArray(b.suppliers) ? b.suppliers : [];
  for (const sup of supplierUpdates) {
    const sid = Number(sup?.id);
    if (!supplierIdSet.has(sid)) throw new HttpError(400, 'Lieferant gehört nicht zu dieser Preisanfrage.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (sets.length) {
      params.push(pf.id);
      await client.query(
        `UPDATE kalkulation_preisanfragen SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length}`,
        params
      );
    } else {
      await client.query('UPDATE kalkulation_preisanfragen SET updated_at = now() WHERE id = $1', [pf.id]);
    }
    for (const sup of supplierUpdates) {
      const sid = Number(sup.id);
      const status = ['offen', 'angefragt', 'angebot'].includes(sup.status) ? sup.status : null;
      if (status) {
        await client.query(
          `UPDATE kalkulation_preisanfrage_suppliers
              SET status = $1,
                  offered_at = CASE WHEN $1 = 'angebot' THEN COALESCE(offered_at, now()) ELSE offered_at END
            WHERE id = $2`,
          [status, sid]
        );
      }
      const offers = Array.isArray(sup.offers) ? sup.offers : [];
      for (const off of offers) {
        const pid = Number(off?.position_id);
        if (!positionIdSet.has(pid)) throw new HttpError(400, 'Position gehört nicht zu dieser Preisanfrage.');
        const unit_price = parseOptionalNonNegative(off.unit_price, 'Der Angebotspreis', { digits: 4 });
        const offered_quantity = parseOptionalNonNegative(off.offered_quantity, 'Die Angebotsmenge', {
          max: 100000000,
          digits: 2,
        });
        const note = clean(off.note);
        if (note && note.length > 500) throw new HttpError(400, 'Die Notiz ist zu lang.');
        await client.query(
          `INSERT INTO kalkulation_preisanfrage_offers (supplier_id, position_id, unit_price, offered_quantity, note, updated_at)
           VALUES ($1,$2,$3,$4,$5,now())
           ON CONFLICT (supplier_id, position_id) DO UPDATE
             SET unit_price = EXCLUDED.unit_price, offered_quantity = EXCLUDED.offered_quantity,
                 note = EXCLUDED.note, updated_at = now()`,
          [sid, pid, unit_price, offered_quantity, note || null]
        );
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ preisanfrage: await fetchPreisanfrageDetail(pf.id) });
});

router.delete('/preisanfragen/:pfId', async (req, res) => {
  const pf = await requirePreisanfrage(req.params.pfId);
  await pool.query('DELETE FROM kalkulation_preisanfragen WHERE id = $1', [pf.id]);
  res.json({ ok: true });
});

router.post('/preisanfragen/:pfId/send', async (req, res) => {
  const pf = await requirePreisanfrage(req.params.pfId);
  const b = req.body || {};
  const wantedIds = Array.isArray(b.supplier_ids)
    ? b.supplier_ids.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0)
    : pf.suppliers.map((s) => s.id);
  const targets = pf.suppliers.filter((s) => wantedIds.includes(s.id));
  if (targets.length === 0) throw new HttpError(400, 'Bitte mindestens einen Lieferanten auswählen.');
  const markOnly = Boolean(b.mark_only);
  if (markOnly) {
    for (const s of targets) {
      await pool.query(
        `UPDATE kalkulation_preisanfrage_suppliers
            SET status = CASE WHEN status = 'angebot' THEN status ELSE 'angefragt' END,
                sent_at = COALESCE(sent_at, now())
          WHERE id = $1`,
        [s.id]
      );
    }
    return res.json({
      preisanfrage: await fetchPreisanfrageDetail(pf.id),
      results: targets.map((s) => ({ supplier_id: s.id, ok: true, mode: 'markiert' })),
    });
  }
  if (!isMailConfigured()) {
    throw new HttpError(
      503,
      'E-Mail-Versand ist auf dem Server nicht konfiguriert (SMTP_HOST fehlt). Bitte den Entwurf im E-Mail-Programm öffnen oder die SMTP-Zugangsdaten hinterlegen.'
    );
  }
  const kalkDetail = await fetchKalkulationDetail(pf.kalkulation_id);
  if (!kalkDetail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const kalkulation = kalkDetail.kalkulation;
  const results = [];
  for (const s of targets) {
    if (!clean(s.email)) {
      results.push({ supplier_id: s.id, ok: false, error: 'Keine E-Mail-Adresse hinterlegt.' });
      continue;
    }
    try {
      const bundle = await buildPreisanfrageMailBundle({ kalkulation, preisanfrage: pf, supplier: s });
      await sendMail({
        to: s.email,
        subject: bundle.subject,
        text: bundle.text,
        attachments: bundle.attachments,
      });
      await pool.query(
        `UPDATE kalkulation_preisanfrage_suppliers
            SET status = CASE WHEN status = 'angebot' THEN status ELSE 'angefragt' END,
                sent_at = now()
          WHERE id = $1`,
        [s.id]
      );
      results.push({ supplier_id: s.id, ok: true });
    } catch (err) {
      results.push({ supplier_id: s.id, ok: false, error: err?.message || 'Versand fehlgeschlagen.' });
    }
  }
  const detail = await fetchPreisanfrageDetail(pf.id);
  if (results.every((r) => !r.ok)) {
    const firstError = results[0]?.error || 'Versand fehlgeschlagen.';
    return res.status(502).json({ error: `E-Mail-Versand fehlgeschlagen: ${firstError}`, results, preisanfrage: detail });
  }
  res.json({ preisanfrage: detail, results });
});

router.get('/preisanfragen/:pfId/preisanfrage-pdf', async (req, res) => {
  const pf = await requirePreisanfrage(req.params.pfId);
  const supplierId = Number(req.query.supplier_id);
  const supplier = Number.isInteger(supplierId)
    ? pf.suppliers.find((s) => s.id === supplierId)
    : pf.suppliers[0];
  if (!supplier) throw new HttpError(404, 'Lieferant nicht gefunden.');
  const kalkDetail = await fetchKalkulationDetail(pf.kalkulation_id);
  if (!kalkDetail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const pdf = await generatePreisanfragePdfBuffer({
    kalkulation: kalkDetail.kalkulation,
    preisanfrage: pf,
    supplier,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${preisanfragePdfFilename(pf, supplier)}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

router.get('/preisanfragen/:pfId/gaeb', async (req, res) => {
  const pf = await requirePreisanfrage(req.params.pfId);
  const kalkDetail = await fetchKalkulationDetail(pf.kalkulation_id);
  if (!kalkDetail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const xml = buildPreisanfrageGaebXml(kalkDetail.kalkulation, pf);
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${preisanfrageGaebFilename(kalkDetail.kalkulation, pf)}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(xml);
});

router.get('/preisanfragen/:pfId/eml', async (req, res) => {
  const pf = await requirePreisanfrage(req.params.pfId);
  const supplierId = Number(req.query.supplier_id);
  const supplier = Number.isInteger(supplierId)
    ? pf.suppliers.find((s) => s.id === supplierId)
    : pf.suppliers[0];
  if (!supplier) throw new HttpError(404, 'Lieferant nicht gefunden.');
  if (!clean(supplier.email)) {
    throw new HttpError(400, 'Für diesen Lieferanten ist keine E-Mail-Adresse hinterlegt.');
  }
  const kalkDetail = await fetchKalkulationDetail(pf.kalkulation_id);
  if (!kalkDetail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const bundle = await buildPreisanfrageMailBundle({
    kalkulation: kalkDetail.kalkulation,
    preisanfrage: pf,
    supplier,
  });
  const eml = buildPreisanfrageEml({
    toName: supplier.supplier_name,
    toEmail: supplier.email,
    subject: bundle.subject,
    text: bundle.text,
    attachments: bundle.attachments,
  });
  const safeName = String(supplier.supplier_name || 'Lieferant')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 50);
  const filename = `Preisanfrage_${pf.id}_${safeName}.eml`;
  res.setHeader('Content-Type', 'message/rfc822');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(Buffer.from(eml, 'utf8'));
});

// Preisspiegel: Vergleich der ausgewählten Preisanfragen einer Vorkalkulation als ein PDF
router.get('/:id/preisspiegel-pdf', async (req, res) => {
  const kalkulationId = Number(req.params.id);
  if (!Number.isInteger(kalkulationId) || kalkulationId <= 0) {
    throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  }
  const kalkDetail = await fetchKalkulationDetail(kalkulationId);
  if (!kalkDetail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const ids = [
    ...new Set(
      String(req.query.ids || '')
        .split(',')
        .map((v) => Number(String(v).trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
    ),
  ];
  if (ids.length === 0) throw new HttpError(400, 'Bitte mindestens eine Preisanfrage auswählen.');
  const preisanfragen = [];
  for (const pfId of ids) {
    const pf = await fetchPreisanfrageDetail(pfId);
    if (!pf || pf.kalkulation_id !== kalkulationId) {
      throw new HttpError(404, 'Preisanfrage nicht gefunden.');
    }
    preisanfragen.push(pf);
  }
  const pdf = await generatePreisspiegelPdfBuffer({
    kalkulation: kalkDetail.kalkulation,
    preisanfragen,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${preisspiegelPdfFilename(kalkDetail.kalkulation)}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
});

// --- Angebotsübersicht & Auftragsbestand ---

router.get('/uebersicht', async (req, res) => {
  const rows = (await pool.query(`${KALK_SELECT} ORDER BY k.created_at DESC, k.id DESC`)).rows;
  const docRows = (
    await pool.query(
      `SELECT kalkulation_id, doc_type, doc_number, to_char(doc_date, 'YYYY-MM-DD') AS doc_date
         FROM kalkulation_documents ORDER BY id`
    )
  ).rows;
  const docsByKalk = new Map();
  for (const d of docRows) {
    if (!docsByKalk.has(d.kalkulation_id)) docsByKalk.set(d.kalkulation_id, {});
    docsByKalk.get(d.kalkulation_id)[d.doc_type] = { doc_number: d.doc_number, doc_date: d.doc_date };
  }

  // Beauftragte Nachträge sind kalkulierte Vorkalkulationen mit kind = 'nachtrag' und Status auftrag_erhalten
  const nachtragRows = (
    await pool.query("SELECT * FROM kalkulationen WHERE kind = 'nachtrag' AND status = 'auftrag_erhalten' ORDER BY id")
  ).rows;
  const nachtragByProject = new Map();
  let nachtragTotal = 0;
  if (nachtragRows.length > 0) {
    const { positionRows: nPos, componentsByPosition: nComp } = await fetchTreeRows(
      pool,
      nachtragRows.map((r) => r.id)
    );
    const nPosByKalk = new Map();
    for (const p of nPos) {
      if (!nPosByKalk.has(p.kalkulation_id)) nPosByKalk.set(p.kalkulation_id, []);
      nPosByKalk.get(p.kalkulation_id).push({ ...p, components: nComp.get(p.id) || [] });
    }
    for (const row of nachtragRows) {
      const calc = calcKalkulation(normalizeKalkulation(row), nPosByKalk.get(row.id) || []);
      const net = Number(calc.net_total) || 0;
      nachtragTotal += net;
      if (row.project_id) {
        const cur = nachtragByProject.get(row.project_id) || { count: 0, sum: 0 };
        cur.count += 1;
        cur.sum = round2(cur.sum + net);
        nachtragByProject.set(row.project_id, cur);
      }
    }
  }
  nachtragTotal = round2(nachtragTotal);

  let kalkulationen = [];
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const { positionRows, componentsByPosition } = await fetchTreeRows(pool, ids);
    const posByKalk = new Map();
    for (const p of positionRows) {
      if (!posByKalk.has(p.kalkulation_id)) posByKalk.set(p.kalkulation_id, []);
      posByKalk.get(p.kalkulation_id).push({ ...p, components: componentsByPosition.get(p.id) || [] });
    }
    kalkulationen = rows.map((row) => {
      const kalk = normalizeKalkulation(row);
      const calc = calcKalkulation(kalk, posByKalk.get(row.id) || []);
      const docs = docsByKalk.get(row.id) || {};
      const lastOffer = docs.angebot || docs.kostenvoranschlag || null;
      const rowKind = row.kind || 'kalkulation';
      const projNachtrag = rowKind !== 'nachtrag' && row.project_id ? nachtragByProject.get(row.project_id) : null;
      return {
        id: row.id,
        kalkulation_number: row.kalkulation_number,
        title: row.title,
        client_name: row.client_name,
        site_address: row.site_address,
        status: kalk.status,
        kind: rowKind,
        project_id: row.project_id,
        project_number: row.project_number,
        project_name: row.linked_project_name,
        project_status: row.project_status,
        auftrag_datum: row.auftrag_datum,
        created_at: row.created_at,
        updated_at: row.updated_at,
        position_count: calc.position_count,
        open_count: calc.open_position_count,
        net_total: calc.net_total,
        gross_total: calc.gross_total,
        lohn_hours: calc.lohn_hours,
        angebot_doc_number: lastOffer?.doc_number || null,
        angebot_doc_date: lastOffer?.doc_date || null,
        auftragsbestaetigung_doc_number: docs.auftragsbestaetigung?.doc_number || null,
        nachtrag_count: projNachtrag?.count || 0,
        nachtrag_sum: projNachtrag?.sum || 0,
      };
    });
  }

  const counts = Object.fromEntries(KALK_STATUSES.map((s) => [s, 0]));
  const sums = Object.fromEntries(KALK_STATUSES.map((s) => [s, 0]));
  const angebote = kalkulationen.filter((k) => k.kind !== 'nachtrag');
  for (const k of angebote) {
    counts[k.status] = (counts[k.status] || 0) + 1;
    sums[k.status] = round2((sums[k.status] || 0) + (Number(k.net_total) || 0));
  }
  const summary = {
    counts,
    sums,
    auftragsbestand: round2(sums.auftrag_erhalten + nachtragTotal),
    auftragsbestand_kalkulationen: sums.auftrag_erhalten,
    auftragsbestand_nachtraege: nachtragTotal,
    nachtraege_count: nachtragRows.length,
    nachtraege_gesamt: kalkulationen.filter((k) => k.kind === 'nachtrag').length,
    angebotssumme_offen: sums.angebot_abgegeben,
    angebotssumme_bearbeitung: sums.angebot_in_bearbeitung,
    angebote_gesamt: angebote.length,
    auftraege_count: counts.auftrag_erhalten,
    angebote_abgegeben_count: counts.angebot_abgegeben,
  };
  res.json({ kalkulationen, summary });
});

// --- Kalkulation kopieren / Positionen aus anderem LV übernehmen / Historie ---

// Gefilterten Baum (nach Titel-IDs und Positions-IDs) zurückgeben; leere Auswahl = ganzer Baum
function filterKalkTree(nodes, titleIds, positionIds) {
  const wantTitles = new Set((titleIds || []).map(Number).filter((n) => Number.isInteger(n)));
  const wantPositions = new Set((positionIds || []).map(Number).filter((n) => Number.isInteger(n)));
  if (wantTitles.size === 0 && wantPositions.size === 0) return nodes;
  const walk = (node) => {
    if (wantTitles.has(Number(node.id))) return node;
    const items = (node.items || []).filter((it) => wantPositions.has(Number(it.id)));
    const children = (node.children || []).map(walk).filter(Boolean);
    if (items.length === 0 && children.length === 0) return null;
    return { ...node, items, children };
  };
  return (nodes || []).map(walk).filter(Boolean);
}

// Titel/Positionen (inkl. Bestandteile) in eine Kalkulation einfügen; gibt Anzahl zurück
async function insertKalkTree(db, kalkulationId, nodes, parentId, startOrder) {
  let order = startOrder;
  let titles = 0;
  let positions = 0;
  for (const node of nodes || []) {
    order += 1;
    const kind = TITLE_KINDS.includes(node.kind) ? node.kind : parentId ? 'untertitel' : 'titel';
    const tr = await db.query(
      `INSERT INTO kalkulation_titles (kalkulation_id, parent_id, kind, title_no, name, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [kalkulationId, parentId, kind, node.title_no ?? null, node.name || 'Titel', order]
    );
    const titleId = tr.rows[0].id;
    titles += 1;
    let pOrder = 0;
    for (const it of node.items || []) {
      pOrder += 1;
      positions += 1;
      const priceOverride = it.price_override !== undefined ? it.price_override : it.unit_price ?? null;
      const ansatzOverride = it.ansatz_override ? JSON.stringify(it.ansatz_override) : null;
      const pr = await db.query(
        `INSERT INTO kalkulation_positions (
           kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type,
           sort_order, ansatz_override, price_override)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11) RETURNING id`,
        [
          kalkulationId,
          titleId,
          it.position_no ?? null,
          it.short_text ?? null,
          it.description || it.short_text || `Position ${pOrder}`,
          it.quantity ?? 0,
          it.unit ?? '',
          POSITION_TYPES.includes(it.position_type) ? it.position_type : 'normal',
          pOrder,
          ansatzOverride,
          priceOverride === undefined ? null : priceOverride,
        ]
      );
      for (const c of it.components || []) {
        await db.query(
          `INSERT INTO kalkulation_components (
             position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [pr.rows[0].id, c.category, c.stammdaten_id ?? null, c.description, c.quantity ?? 0, c.unit ?? '', c.unit_cost ?? 0, c.sort_order ?? pOrder]
        );
      }
    }
    if (node.children?.length) {
      const sub = await insertKalkTree(db, kalkulationId, node.children, titleId, 0);
      titles += sub.titles;
      positions += sub.positions;
    }
  }
  return { titles, positions };
}

// Vorkalkulation als Kopie anlegen (Kopf, Ansatz, LV inkl. Positionen und Bestandteilen)
router.post('/:id/copy', async (req, res) => {
  const sourceId = Number(req.params.id);
  if (!Number.isInteger(sourceId) || sourceId <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const source = (await pool.query('SELECT * FROM kalkulationen WHERE id = $1', [sourceId])).rows[0];
  if (!source) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const body = req.body || {};
  const title = clean(body.title) || `${source.title} (Kopie)`.slice(0, 200);
  if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const { titleRows, positionRows, componentsByPosition } = await fetchTreeRows(pool, sourceId);
  const nodes = buildTitleTree(
    titleRows,
    positionRows.map((p) => ({ ...p, components: componentsByPosition.get(p.id) || [] }))
  );
  const client = await pool.connect();
  let newId;
  try {
    await client.query('BEGIN');
    const sourceKind = source.kind === 'nachtrag' ? 'nachtrag' : 'kalkulation';
    const number = await nextKalkulationNumber(client, sourceKind === 'nachtrag' ? 'N' : 'K');
    const ins = await client.query(
      `INSERT INTO kalkulationen (
         kalkulation_number, title, client_name, client_address, site_address, description, note,
         bidder, tender_number, phase, project_name, service_name, tender_date,
         vat_rate, currency, arbeitsbereich_id, ansatz, component_basis, status, kind, project_id, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20,$21,$22)
       RETURNING id`,
      [
        number,
        title,
        source.client_name,
        source.client_address,
        source.site_address,
        source.description,
        source.note,
        source.bidder,
        source.tender_number,
        source.phase,
        source.project_name,
        source.service_name,
        source.tender_date,
        source.vat_rate,
        source.currency || 'EUR',
        source.arbeitsbereich_id,
        JSON.stringify(normalizeStoredAnsatz(source.ansatz)),
        source.component_basis || 'einheit',
        'angebot_in_bearbeitung',
        sourceKind,
        sourceKind === 'nachtrag' ? source.project_id : null,
        req.user.id,
      ]
    );
    newId = ins.rows[0].id;
    await client.query(
      `UPDATE kalkulationen
          SET anschreiben = $1, vorbemerkungen = $2, nachbemerkungen = $3,
              payment_terms_type = $4, payment_terms_pct = $5, payment_terms_days = $6, payment_terms_text = $7
        WHERE id = $8`,
      [
        source.anschreiben || null,
        source.vorbemerkungen || null,
        source.nachbemerkungen || null,
        source.payment_terms_type || 'sofort_netto',
        source.payment_terms_pct ?? null,
        source.payment_terms_days ?? null,
        source.payment_terms_text || null,
        newId,
      ]
    );
    const inserted = await insertKalkTree(client, newId, nodes, null, 0);
    await logHistory(client, {
      bereich: 'kalkulation',
      kalkulationId: newId,
      entityType: 'kalkulation',
      entityId: newId,
      action: 'kopiert',
      summary: `Kopie aus ${sourceKind === 'nachtrag' ? 'Nachtrag' : 'Vorkalkulation'} ${source.kalkulation_number} „${source.title}“ erstellt (${inserted.titles} Titel, ${inserted.positions} Positionen)`,
      details: { source_kalkulation_id: sourceId, source_number: source.kalkulation_number },
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json(await fetchKalkulationDetail(newId));
});

// Titel/Positionen aus einem anderen LV (andere Vorkalkulation oder Projekt-LV) übernehmen
router.post('/:id/import-positions', async (req, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isInteger(targetId) || targetId <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const target = (await pool.query('SELECT * FROM kalkulationen WHERE id = $1', [targetId])).rows[0];
  if (!target) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  const body = req.body || {};
  const sourceKalkId = body.source_kalkulation_id ? Number(body.source_kalkulation_id) : null;
  const sourceProjectId = body.source_project_id ? Number(body.source_project_id) : null;
  if (!sourceKalkId && !sourceProjectId) throw new HttpError(400, 'Bitte ein Quell-LV auswählen.');
  if (sourceKalkId && sourceProjectId) throw new HttpError(400, 'Bitte entweder eine Vorkalkulation oder ein Projekt-LV als Quelle angeben.');
  if (sourceKalkId === targetId) throw new HttpError(400, 'Die Vorkalkulation kann nicht aus sich selbst übernehmen.');

  const titleIds = Array.isArray(body.title_ids) ? body.title_ids : [];
  const positionIds = Array.isArray(body.position_ids) ? body.position_ids : [];

  let nodes = [];
  let sourceLabel = '';
  let sourceDetails = {};
  if (sourceKalkId) {
    const src = (await pool.query('SELECT id, kalkulation_number, title FROM kalkulationen WHERE id = $1', [sourceKalkId]))
      .rows[0];
    if (!src) throw new HttpError(404, 'Quell-Vorkalkulation nicht gefunden.');
    const { titleRows, positionRows, componentsByPosition } = await fetchTreeRows(pool, sourceKalkId);
    nodes = buildTitleTree(
      titleRows,
      positionRows.map((p) => ({ ...p, components: componentsByPosition.get(p.id) || [] }))
    );
    sourceLabel = `Vorkalkulation ${src.kalkulation_number} „${src.title}“`;
    sourceDetails = { source_kalkulation_id: sourceKalkId };
  } else {
    const src = (await pool.query('SELECT id, project_number, name FROM projects WHERE id = $1', [sourceProjectId])).rows[0];
    if (!src) throw new HttpError(404, 'Quellprojekt nicht gefunden.');
    const titles = (
      await pool.query(
        `SELECT id, project_id, parent_id, kind, title_no, name, sort_order
           FROM lv_titles WHERE project_id = $1 ORDER BY sort_order, id`,
        [sourceProjectId]
      )
    ).rows;
    const items = (
      await pool.query(
        `SELECT i.id, i.title_id, i.position_no, i.short_text, i.description, i.quantity, i.unit,
                i.position_type, i.sort_order, i.unit_price
           FROM lv_items i JOIN lv_titles t ON t.id = i.title_id
          WHERE t.project_id = $1 ORDER BY i.sort_order, i.id`,
        [sourceProjectId]
      )
    ).rows;
    nodes = buildTitleTree(titles, items.map((it) => ({ ...it, price_override: it.unit_price ?? null })));
    sourceLabel = `Projekt-LV ${[src.project_number, src.name ? `„${src.name}“` : null].filter(Boolean).join(' ')}`;
    sourceDetails = { source_project_id: sourceProjectId };
  }

  const hasSelection = titleIds.length > 0 || positionIds.length > 0;
  const filtered = filterKalkTree(nodes, titleIds, positionIds);
  if (!filtered.length) throw new HttpError(400, 'Bitte mindestens einen Titel oder eine Position auswählen.');
  if (!hasSelection && filtered.length === 0) throw new HttpError(400, 'Die Quelle enthält kein LV.');

  const client = await pool.connect();
  let inserted;
  try {
    await client.query('BEGIN');
    const maxRes = await client.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM kalkulation_titles WHERE kalkulation_id = $1 AND parent_id IS NULL',
      [targetId]
    );
    inserted = await insertKalkTree(client, targetId, filtered, null, Number(maxRes.rows[0].m) || 0);
    await touchKalkulation(client, targetId);
    await logHistory(client, {
      bereich: 'kalkulation',
      kalkulationId: targetId,
      entityType: 'lv',
      action: 'uebernommen',
      summary: `Positionen aus ${sourceLabel}${hasSelection ? ' (Auswahl)' : ''} übernommen: ${inserted.titles} Titel, ${inserted.positions} Positionen`,
      details: { ...sourceDetails, selection: hasSelection, titles: inserted.titles, positions: inserted.positions },
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ ...(await fetchKalkulationDetail(targetId)), imported: inserted });
});

// Änderungshistorie einer Vorkalkulation
router.get('/:id/historie', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  await requireKalkulation(id);
  const { rows } = await pool.query(
    `SELECT h.id, h.entity_type, h.entity_id, h.action, h.summary, h.details, h.created_at,
            h.created_by, u.name AS created_by_name
       FROM aenderungshistorie h
       LEFT JOIN users u ON u.id = h.created_by
      WHERE h.bereich = 'kalkulation' AND h.kalkulation_id = $1
      ORDER BY h.created_at DESC, h.id DESC
      LIMIT 200`,
    [id]
  );
  res.json({ entries: rows });
});

// --- Detail, Bearbeiten, Löschen ---

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const detail = await fetchKalkulationDetail(id);
  if (!detail) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
  res.json(detail);
});

// Status der Kalkulation setzen: angebot_in_bearbeitung | angebot_abgegeben | auftrag_erhalten | auftrag_nicht_erhalten
router.put('/:id/status', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const status = clean(req.body?.status);
  if (!KALK_STATUSES.includes(status)) {
    throw new HttpError(400, 'Bitte einen gültigen Status auswählen.');
  }
  const client = await pool.connect();
  let result;
  try {
    await client.query('BEGIN');
    const existing = (await client.query('SELECT * FROM kalkulationen WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!existing) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
    let rows;
    if (existing.kind === 'nachtrag') {
      const upd = await client.query(
        `UPDATE kalkulationen
            SET status = $1,
                auftrag_datum = CASE WHEN $1 = 'auftrag_erhalten'
                                     THEN COALESCE(auftrag_datum, (now() AT TIME ZONE 'Europe/Berlin')::date)
                                     ELSE NULL END,
                updated_at = now()
          WHERE id = $2
          RETURNING id, status, to_char(auftrag_datum, 'YYYY-MM-DD') AS auftrag_datum`,
        [status, id]
      );
      rows = upd.rows;
    } else {
      const upd = await client.query(
        'UPDATE kalkulationen SET status = $1, updated_at = now() WHERE id = $2 RETURNING id, status',
        [status, id]
      );
      rows = upd.rows;
    }
    const updated = rows[0];
    if (existing.status !== updated.status) {
      // Nachtrag bei Beauftragung ins Projekt-Leistungsverzeichnis übernehmen (bzw. bei Rücknahme entfernen)
      if (existing.kind === 'nachtrag') {
        await syncNachtragLv(client, id, { userId: req.user.id });
      }
      const label = (s) => KALK_STATUS_LABELS[s] || s;
      await logHistory(client, {
        bereich: 'kalkulation',
        kalkulationId: id,
        entityType: 'kalkulation',
        entityId: id,
        action: 'status',
        summary: `${existing.kind === 'nachtrag' ? 'Nachtragsstatus' : 'Status'} geändert: ${label(existing.status)} → ${label(updated.status)}`,
        details: { from: existing.status, to: updated.status },
        userId: req.user.id,
      });
    }
    await client.query('COMMIT');
    result = { id: updated.id, status: updated.status, auftrag_datum: updated.auftrag_datum ?? null };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json(result);
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await requireKalkulation(id);
  const b = req.body || {};
  const baseAnsatz = normalizeStoredAnsatz(existing.ansatz);
  let ansatz;
  if (b.ansatz !== undefined) ansatz = parseAnsatzInput(b.ansatz, baseAnsatz);
  else if (hasLegacySurchargeFields(b)) ansatz = parseAnsatzInput(legacyAnsatzFromBody(b), defaultAnsatz());
  else ansatz = baseAnsatz;
  let arbeitsbereichId = existing.arbeitsbereich_id;
  if (b.arbeitsbereich_id !== undefined) {
    const ab = await resolveArbeitsbereichId(b.arbeitsbereich_id);
    arbeitsbereichId = ab ? ab.id : null;
  }
  const data = parseKalkBody(b, existing, ansatz);
  const { rows: updatedRows } = await pool.query(
    `UPDATE kalkulationen
        SET title = $1, client_name = $2, client_address = $3, site_address = $4, description = $5, note = $6,
            vat_rate = $7, arbeitsbereich_id = $8, ansatz = $9::jsonb,
            bidder = $10, tender_number = $11, phase = $12, currency = $13,
            project_name = $14, service_name = $15, tender_date = $16, updated_at = now()
      WHERE id = $17
      RETURNING *`,
    [
      data.title,
      data.client_name,
      data.client_address,
      data.site_address,
      data.description,
      data.note,
      data.vat_rate,
      arbeitsbereichId,
      JSON.stringify(data.ansatz),
      data.bidder,
      data.tender_number,
      data.phase,
      data.currency,
      data.project_name,
      data.service_name,
      data.tender_date,
      id,
    ]
  );
  await pool.query(
    `UPDATE kalkulationen
        SET anschreiben = $1, vorbemerkungen = $2, nachbemerkungen = $3,
            payment_terms_type = $4, payment_terms_pct = $5, payment_terms_days = $6, payment_terms_text = $7
      WHERE id = $8`,
    [
      data.anschreiben,
      data.vorbemerkungen,
      data.nachbemerkungen,
      data.payment_terms_type,
      data.payment_terms_pct,
      data.payment_terms_days,
      data.payment_terms_text,
      id,
    ]
  );
  const updated = {
    ...updatedRows[0],
    anschreiben: data.anschreiben,
    vorbemerkungen: data.vorbemerkungen,
    nachbemerkungen: data.nachbemerkungen,
    payment_terms_type: data.payment_terms_type,
    payment_terms_pct: data.payment_terms_pct,
    payment_terms_days: data.payment_terms_days,
    payment_terms_text: data.payment_terms_text,
  };
  const changes = describeChanges(existing, updated, [
    ['title', 'Bezeichnung'],
    ['client_name', 'Kunde / Auftraggeber'],
    ['client_address', 'Anschrift'],
    ['site_address', 'Baustellenadresse'],
    ['description', 'Beschreibung'],
    ['note', 'Hinweise'],
    ['anschreiben', 'Anschreiben'],
    ['vorbemerkungen', 'Vorbemerkungen'],
    ['nachbemerkungen', 'Nachbemerkungen'],
    ['payment_terms_type', 'Zahlungsbedingungen'],
    ['payment_terms_pct', 'Skonto/Nachlass %'],
    ['payment_terms_days', 'Zahlungsfrist Tage'],
    ['payment_terms_text', 'Zahlungsbedingungen Text'],
    ['vat_rate', 'USt.-Satz'],
    ['bidder', 'Bieter'],
    ['tender_number', 'Vergabenummer'],
    ['phase', 'Phase'],
    ['currency', 'Währung'],
    ['project_name', 'Baumaßnahme'],
    ['service_name', 'Leistung'],
    ['tender_date', 'Angebotsdatum'],
    ['arbeitsbereich_id', 'Arbeitsbereich'],
  ]);
  const ansatzChanged = JSON.stringify(normalizeStoredAnsatz(existing.ansatz)) !== JSON.stringify(data.ansatz);
  if (ansatzChanged) changes.push('Kalkulationsansatz: geändert');
  if (changes.length > 0) {
    await logHistory(pool, {
      bereich: 'kalkulation',
      kalkulationId: id,
      entityType: 'kalkulation',
      entityId: id,
      action: 'geaendert',
      summary: `Vorkalkulation geändert: ${data.title}`,
      details: { changes },
      userId: req.user.id,
    });
  }
  res.json(await fetchKalkulationDetail(id));
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Vorkalkulation-ID ist ungültig.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const existing = (
      await client.query('SELECT id, kalkulation_number, title, kind, project_id FROM kalkulationen WHERE id = $1 FOR UPDATE', [
        id,
      ])
    ).rows[0];
    if (!existing) throw new HttpError(404, 'Vorkalkulation nicht gefunden.');
    if (existing.kind === 'nachtrag') {
      // Kopie im Projekt-Leistungsverzeichnis entfernen, bevor der Nachtrag gelöscht wird
      await removeNachtragLvCopy(client, id);
    }
    await logHistory(client, {
      bereich: 'kalkulation',
      entityType: 'kalkulation',
      action: 'geloescht',
      summary: `${existing.kind === 'nachtrag' ? 'Nachtrag' : 'Vorkalkulation'} gelöscht: ${existing.kalkulation_number} „${existing.title}“`,
      userId: req.user.id,
    });
    await client.query('DELETE FROM kalkulationen WHERE id = $1', [id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true });
});

export default router;
