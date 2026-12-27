import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { parseGaebBuffer, POSITION_TYPES } from '../gaeb.js';

const router = Router();
router.use(requireAuth);

const PLANNER = requireRole('admin', 'bauleiter');
const MAX_GAEB_BYTES = 10 * 1024 * 1024;
const KIND_TYPES = ['los', 'titel', 'untertitel'];
const round4 = (n) => Math.round(n * 10000) / 10000;

function emptyHeader(projectId = null) {
  return {
    project_id: projectId,
    project_name: null,
    client: null,
    bidder: null,
    tender_number: null,
    phase: null,
    currency: 'EUR',
    tax_rate: null,
    updated_at: null,
  };
}

async function fetchHeader(projectId) {
  const row = (
    await pool.query(
      `SELECT project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate, updated_at
         FROM lv_headers WHERE project_id = $1`,
      [projectId]
    )
  ).rows[0];
  return row || emptyHeader(projectId);
}

// Leistungsverzeichnis als Baum (Gliederungsebenen: Los / Titel / Untertitel) inkl. Positionen.
// withPrices=false (Mitarbeiter): Preise werden nicht mitgeliefert.
async function fetchTitles(projectId, withPrices = true) {
  const titleRows = (
    await pool.query(
      `SELECT id, project_id, parent_id, kind, title_no, name, sort_order
         FROM lv_titles WHERE project_id = $1 ORDER BY sort_order, id`,
      [projectId]
    )
  ).rows;
  if (titleRows.length === 0) return [];

  const allItems = (
    await pool.query(
      `SELECT id, title_id, position_no, short_text, description, quantity, unit, hours, unit_price, total_price,
              position_type, sort_order
         FROM lv_items WHERE title_id = ANY($1::int[]) ORDER BY sort_order, id`,
      [titleRows.map((t) => t.id)]
    )
  ).rows;
  const items = withPrices
    ? allItems
    : allItems.map((it) => ({ ...it, unit_price: null, total_price: null }));

  const nodes = new Map(titleRows.map((t) => [t.id, { ...t, items: [], children: [] }]));
  for (const it of items) nodes.get(it.title_id)?.items.push(it);
  const roots = [];
  for (const node of nodes.values()) {
    if (node.parent_id && nodes.has(node.parent_id)) nodes.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  return roots;
}

// Leistungsverzeichnis eines Projekts: Kopfdaten + Titelbaum mit Positionen
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  // Preise nur für Admin/Bauleiter – Mitarbeiter erhalten sie nicht.
  const withPrices = req.user.role !== 'mitarbeiter';
  res.json({ header: await fetchHeader(projectId), titles: await fetchTitles(projectId, withPrices) });
});

// --- Projekt- & Vergabekopf (Metadaten) ---
router.put('/header', PLANNER, async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

  const project_name = clean(body.project_name);
  const client = clean(body.client);
  const bidder = clean(body.bidder);
  const tender_number = clean(body.tender_number);
  const phase = clean(body.phase);
  const currency = (clean(body.currency) || 'EUR').slice(0, 10);
  let tax_rate = null;
  if (body.tax_rate !== undefined && body.tax_rate !== null && String(body.tax_rate).trim() !== '') {
    const rate = Number(body.tax_rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      throw new HttpError(400, 'Der Steuersatz muss zwischen 0 und 100 liegen.');
    }
    tax_rate = round2(rate);
  }
  if (project_name && project_name.length > 200) throw new HttpError(400, 'Der Projektname ist zu lang.');
  if (client && client.length > 200) throw new HttpError(400, 'Der Auftraggeber ist zu lang.');
  if (bidder && bidder.length > 200) throw new HttpError(400, 'Der Bieter ist zu lang.');
  if (tender_number && tender_number.length > 100) throw new HttpError(400, 'Die Vergabenummer ist zu lang.');

  const { rows } = await pool.query(
    `INSERT INTO lv_headers (project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
     ON CONFLICT (project_id) DO UPDATE SET
       project_name = EXCLUDED.project_name, client = EXCLUDED.client, bidder = EXCLUDED.bidder,
       tender_number = EXCLUDED.tender_number, phase = EXCLUDED.phase, currency = EXCLUDED.currency,
       tax_rate = EXCLUDED.tax_rate, updated_at = now()
     RETURNING project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate, updated_at`,
    [projectId, project_name, client, bidder, tender_number, phase, currency, tax_rate]
  );
  res.json({ header: rows[0] });
});

// --- GAEB-Import (DA XML, GAEB 90, GAEB 2000) ---
function mergeHeader(existing, imported, mode) {
  const imp = imported || {};
  if (mode === 'replace' || !existing) {
    return {
      project_name: imp.project_name || null,
      client: imp.client || null,
      bidder: imp.bidder || null,
      tender_number: imp.tender_number || null,
      phase: imp.phase || null,
      currency: imp.currency || 'EUR',
      tax_rate: imp.tax_rate ?? null,
    };
  }
  const pick = (key) => {
    const cur = existing[key];
    if (cur !== null && cur !== undefined && cur !== '') return cur;
    return imp[key] ?? null;
  };
  return {
    project_name: pick('project_name'),
    client: pick('client'),
    bidder: pick('bidder'),
    tender_number: pick('tender_number'),
    phase: pick('phase'),
    currency: existing.currency || imp.currency || 'EUR',
    tax_rate: existing.tax_rate ?? imp.tax_rate ?? null,
  };
}

async function insertTitleNodes(client, projectId, nodes, parentId, startOrder) {
  let order = startOrder;
  let count = 0;
  let itemCount = 0;
  for (const node of nodes || []) {
    order += 1;
    const kind = KIND_TYPES.includes(node.kind) ? node.kind : parentId ? 'untertitel' : 'titel';
    const tr = await client.query(
      `INSERT INTO lv_titles (project_id, parent_id, kind, title_no, name, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
      [projectId, parentId, kind, node.title_no || null, node.name || 'Titel', order]
    );
    const titleId = tr.rows[0].id;
    count += 1;

    let iOrder = 0;
    for (const item of node.items || []) {
      iOrder += 1;
      await client.query(
        `INSERT INTO lv_items (title_id, position_no, short_text, description, quantity, unit,
                               unit_price, total_price, position_type, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          titleId,
          item.position_no ?? null,
          item.short_text ?? null,
          item.description,
          item.quantity ?? 0,
          item.unit ?? '',
          item.unit_price ?? null,
          item.total_price ?? null,
          POSITION_TYPES.includes(item.position_type) ? item.position_type : 'normal',
          iOrder,
        ]
      );
      itemCount += 1;
    }

    if (node.children?.length) {
      const sub = await insertTitleNodes(client, projectId, node.children, titleId, 0);
      count += sub.titles;
      itemCount += sub.items;
    }
  }
  return { titles: count, items: itemCount };
}

// GAEB-Datei importieren: { project_id, filename, data_base64, mode: 'append' | 'replace' }
router.post('/import', PLANNER, async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const filename = (clean(body.filename) || 'datei.x83').slice(0, 200);
  const mode = body.mode === 'replace' ? 'replace' : 'append';

  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const raw = typeof body.data_base64 === 'string' ? body.data_base64 : '';
  if (!raw) throw new HttpError(400, 'Bitte eine GAEB-Datei auswählen.');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length === 0) throw new HttpError(400, 'Die Datei ist leer.');
  if (buf.length > MAX_GAEB_BYTES) throw new HttpError(400, 'Die Datei ist zu groß (max. 10 MB).');

  // Datei parsen, bevor die Datenbank angefasst wird (Fehler → 400 mit Meldung)
  const parsed = parseGaebBuffer(buf);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const proj = await client.query('SELECT id FROM projects WHERE id = $1', [projectId]);
    if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

    if (mode === 'replace') {
      await client.query('DELETE FROM lv_titles WHERE project_id = $1', [projectId]);
    }

    // Kopfdaten übernehmen (bei „replace“ vollständig, bei „append“ nur fehlende Felder ergänzen)
    const existingHeader =
      (await client.query('SELECT * FROM lv_headers WHERE project_id = $1', [projectId])).rows[0] || null;
    const merged = mergeHeader(existingHeader, parsed.header, mode);
    await client.query(
      `INSERT INTO lv_headers (project_id, project_name, client, bidder, tender_number, phase, currency, tax_rate, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, now())
       ON CONFLICT (project_id) DO UPDATE SET
         project_name = EXCLUDED.project_name, client = EXCLUDED.client, bidder = EXCLUDED.bidder,
         tender_number = EXCLUDED.tender_number, phase = EXCLUDED.phase, currency = EXCLUDED.currency,
         tax_rate = EXCLUDED.tax_rate, updated_at = now()`,
      [
        projectId,
        merged.project_name,
        merged.client,
        merged.bidder,
        merged.tender_number,
        merged.phase,
        merged.currency,
        merged.tax_rate,
      ]
    );

    const maxRes = await client.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM lv_titles WHERE project_id = $1 AND parent_id IS NULL',
      [projectId]
    );
    const startOrder = mode === 'append' ? Number(maxRes.rows[0].m) || 0 : 0;
    const inserted = await insertTitleNodes(client, projectId, parsed.titles, null, startOrder);

    await client.query('COMMIT');
    res.status(201).json({
      header: await fetchHeader(projectId),
      titles: await fetchTitles(projectId, true),
      imported: {
        titles: inserted.titles,
        items: inserted.items,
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

// --- Titel / Gliederungsebenen (Los / Titel / Untertitel) ---
function parseParentId(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Übergeordneter Titel ist ungültig.');
  return n;
}

async function assertParent(client, parentId, projectId) {
  if (!parentId) return;
  const parent = await client.query('SELECT id, project_id FROM lv_titles WHERE id = $1', [parentId]);
  if (!parent.rows[0] || parent.rows[0].project_id !== projectId) {
    throw new HttpError(400, 'Übergeordneter Titel nicht gefunden.');
  }
}

router.post('/titles', PLANNER, async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const titleNo = clean(body.title_no);
  const name = clean(body.name);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!name) throw new HttpError(400, 'Bitte eine Titelbezeichnung angeben.');
  const parentId = parseParentId(body.parent_id);
  const requestedKind = clean(body.kind);
  const kind = KIND_TYPES.includes(requestedKind) ? requestedKind : parentId ? 'untertitel' : 'titel';

  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  await assertParent(pool, parentId, projectId);

  const { rows } = await pool.query(
    `INSERT INTO lv_titles (project_id, parent_id, kind, title_no, name, sort_order)
     VALUES ($1, $2, $3, $4, $5,
             COALESCE((SELECT MAX(sort_order) + 1 FROM lv_titles WHERE project_id = $1 AND parent_id IS NOT DISTINCT FROM $2), 1))
     RETURNING id, project_id, parent_id, kind, title_no, name, sort_order`,
    [projectId, parentId, kind, titleNo, name]
  );
  res.status(201).json({ title: { ...rows[0], items: [], children: [] } });
});

router.put('/titles/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT * FROM lv_titles WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Titel nicht gefunden.');

  const body = req.body || {};
  const titleNo = clean(body.title_no);
  const name = clean(body.name);
  if (!name) throw new HttpError(400, 'Bitte eine Titelbezeichnung angeben.');
  const parentId = body.parent_id === undefined ? existing.parent_id : parseParentId(body.parent_id);
  const requestedKind = clean(body.kind);
  const kind = KIND_TYPES.includes(requestedKind) ? requestedKind : existing.kind || (parentId ? 'untertitel' : 'titel');

  if (parentId) {
    if (parentId === id) throw new HttpError(400, 'Ein Titel kann nicht unter sich selbst verschoben werden.');
    await assertParent(pool, parentId, existing.project_id);
    // Zyklusprüfung: neuer Parent darf kein Nachfahre des Titels sein
    let cursor = parentId;
    for (let i = 0; i < 100 && cursor; i++) {
      if (cursor === id) throw new HttpError(400, 'Ein Titel kann nicht unter einen eigenen Untertitel verschoben werden.');
      const row = (await pool.query('SELECT parent_id FROM lv_titles WHERE id = $1', [cursor])).rows[0];
      cursor = row?.parent_id || null;
    }
  }

  const { rows } = await pool.query(
    `UPDATE lv_titles SET parent_id = $1, kind = $2, title_no = $3, name = $4 WHERE id = $5
     RETURNING id, project_id, parent_id, kind, title_no, name, sort_order`,
    [parentId, kind, titleNo, name, id]
  );
  res.json({ title: rows[0] });
});

router.delete('/titles/:id', PLANNER, async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM lv_titles WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Titel nicht gefunden.');
  res.json({ ok: true });
});

// --- Positionen ---
function parseItemBody(body) {
  const position_no = clean(body.position_no);
  const short_text = clean(body.short_text);
  const rawDescription = clean(body.description);
  const description = rawDescription || short_text;
  const quantity = Number(body.quantity);
  const unit = clean(body.unit) || '';
  const position_type = clean(body.position_type) || 'normal';

  if (!short_text && !rawDescription) throw new HttpError(400, 'Bitte Kurz- oder Langtext angeben.');
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) throw new HttpError(400, 'Menge ist ungültig.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  if (!POSITION_TYPES.includes(position_type)) throw new HttpError(400, 'Ungültige Positionsart.');

  // Einheitspreis optional; Gesamtpreis = Menge × Einheitspreis
  let unit_price = null;
  if (body.unit_price !== undefined && body.unit_price !== null && String(body.unit_price).trim() !== '') {
    const price = Number(body.unit_price);
    if (!Number.isFinite(price) || price < 0 || price > 100000000) {
      throw new HttpError(400, 'Der Einheitspreis ist ungültig.');
    }
    unit_price = round4(price);
  }
  const qty = round2(quantity);
  const total_price = unit_price === null ? null : round2(qty * unit_price);
  return { position_no, short_text, description, quantity: qty, unit, unit_price, total_price, position_type };
}

router.post('/items', PLANNER, async (req, res) => {
  const titleId = Number(req.body?.title_id);
  if (!titleId) throw new HttpError(400, 'Bitte einen Titel auswählen.');
  const t = await pool.query('SELECT id FROM lv_titles WHERE id = $1', [titleId]);
  if (!t.rows[0]) throw new HttpError(400, 'Titel nicht gefunden.');

  const data = parseItemBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO lv_items (title_id, position_no, short_text, description, quantity, unit,
                           unit_price, total_price, position_type, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,
             COALESCE((SELECT MAX(sort_order) + 1 FROM lv_items WHERE title_id = $1), 1))
     RETURNING id, title_id, position_no, short_text, description, quantity, unit, hours, unit_price, total_price,
               position_type, sort_order`,
    [
      titleId,
      data.position_no,
      data.short_text,
      data.description,
      data.quantity,
      data.unit,
      data.unit_price,
      data.total_price,
      data.position_type,
    ]
  );
  res.status(201).json({ item: rows[0] });
});

router.put('/items/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM lv_items WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Position nicht gefunden.');

  const data = parseItemBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE lv_items
        SET position_no = $1, short_text = $2, description = $3, quantity = $4, unit = $5,
            unit_price = $6, total_price = $7, position_type = $8
      WHERE id = $9
     RETURNING id, title_id, position_no, short_text, description, quantity, unit, hours, unit_price, total_price,
               position_type, sort_order`,
    [
      data.position_no,
      data.short_text,
      data.description,
      data.quantity,
      data.unit,
      data.unit_price,
      data.total_price,
      data.position_type,
      id,
    ]
  );
  res.json({ item: rows[0] });
});

router.delete('/items/:id', PLANNER, async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM lv_items WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Position nicht gefunden.');
  res.json({ ok: true });
});

export default router;
