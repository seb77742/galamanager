import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { parseGaebBuffer } from '../gaeb.js';

const router = Router();
router.use(requireAuth);

const PLANNER = requireRole('admin', 'bauleiter');
const MAX_GAEB_BYTES = 10 * 1024 * 1024;

// withPrices=false (Mitarbeiter): Preise werden nicht mitgeliefert.
async function fetchTitles(projectId, withPrices = true) {
  const titles = (
    await pool.query(
      `SELECT id, project_id, title_no, name, sort_order FROM lv_titles WHERE project_id = $1 ORDER BY sort_order, id`,
      [projectId]
    )
  ).rows;
  if (titles.length === 0) return [];

  const allItems = (
    await pool.query(
      `SELECT id, title_id, position_no, description, quantity, unit, unit_price, total_price, sort_order
         FROM lv_items WHERE title_id = ANY($1::int[]) ORDER BY sort_order, id`,
      [titles.map((t) => t.id)]
    )
  ).rows;
  const items = withPrices
    ? allItems
    : allItems.map((it) => ({ ...it, unit_price: null, total_price: null }));
  const byTitle = new Map(titles.map((t) => [t.id, []]));
  for (const it of items) byTitle.get(it.title_id)?.push(it);
  return titles.map((t) => ({ ...t, items: byTitle.get(t.id) || [] }));
}

// Leistungsverzeichnis eines Projekts: Titel mit Positionen
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  // Preise nur für Admin/Bauleiter – Mitarbeiter erhalten sie nicht.
  res.json({ titles: await fetchTitles(projectId, req.user.role !== 'mitarbeiter') });
});

// GAEB-DA-XML importieren: { project_id, filename, data_base64, mode: 'append' | 'replace' }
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
    const maxRes = await client.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM lv_titles WHERE project_id = $1',
      [projectId]
    );
    let titleOrder = Number(maxRes.rows[0].m) || 0;
    let itemCount = 0;

    for (const title of parsed.titles) {
      titleOrder += 1;
      const tr = await client.query(
        `INSERT INTO lv_titles (project_id, title_no, name, sort_order) VALUES ($1,$2,$3,$4) RETURNING id`,
        [projectId, title.title_no, title.name, titleOrder]
      );
      const titleId = tr.rows[0].id;
      let itemOrder = 0;
      for (const item of title.items) {
        itemOrder += 1;
        await client.query(
          `INSERT INTO lv_items (title_id, position_no, description, quantity, unit, unit_price, total_price, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            titleId,
            item.position_no,
            item.description,
            item.quantity,
            item.unit,
            item.unit_price ?? null,
            item.total_price ?? null,
            itemOrder,
          ]
        );
        itemCount += 1;
      }
    }
    await client.query('COMMIT');
    res.status(201).json({
      titles: await fetchTitles(projectId),
      imported: { titles: parsed.titles.length, items: itemCount, mode, filename, format: parsed.format },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
});

// --- Titel ---
router.post('/titles', PLANNER, async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const titleNo = clean(body.title_no);
  const name = clean(body.name);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!name) throw new HttpError(400, 'Bitte eine Titelbezeichnung angeben.');

  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  const { rows } = await pool.query(
    `INSERT INTO lv_titles (project_id, title_no, name, sort_order)
     VALUES ($1, $2, $3, COALESCE((SELECT MAX(sort_order) + 1 FROM lv_titles WHERE project_id = $1), 1))
     RETURNING id, project_id, title_no, name, sort_order`,
    [projectId, titleNo, name]
  );
  res.status(201).json({ title: { ...rows[0], items: [] } });
});

router.put('/titles/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM lv_titles WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Titel nicht gefunden.');

  const titleNo = clean(req.body?.title_no);
  const name = clean(req.body?.name);
  if (!name) throw new HttpError(400, 'Bitte eine Titelbezeichnung angeben.');

  const { rows } = await pool.query(
    `UPDATE lv_titles SET title_no = $1, name = $2 WHERE id = $3
     RETURNING id, project_id, title_no, name, sort_order`,
    [titleNo, name, id]
  );
  res.json({ title: rows[0] });
});

router.delete('/titles/:id', PLANNER, async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM lv_titles WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Titel nicht gefunden.');
  res.json({ ok: true });
});

// --- Positionen ---
const round4 = (n) => Math.round(n * 10000) / 10000;

function parseItemBody(body) {
  const position_no = clean(body.position_no);
  const description = clean(body.description);
  const quantity = Number(body.quantity);
  const unit = clean(body.unit) || '';
  if (!description) throw new HttpError(400, 'Bitte eine Leistungsbeschreibung angeben.');
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) throw new HttpError(400, 'Menge ist ungültig.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');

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
  return { position_no, description, quantity: qty, unit, unit_price, total_price };
}

router.post('/items', PLANNER, async (req, res) => {
  const titleId = Number(req.body?.title_id);
  if (!titleId) throw new HttpError(400, 'Bitte einen Titel auswählen.');
  const t = await pool.query('SELECT id FROM lv_titles WHERE id = $1', [titleId]);
  if (!t.rows[0]) throw new HttpError(400, 'Titel nicht gefunden.');

  const data = parseItemBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO lv_items (title_id, position_no, description, quantity, unit, unit_price, total_price, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE((SELECT MAX(sort_order) + 1 FROM lv_items WHERE title_id = $1), 1))
     RETURNING id, title_id, position_no, description, quantity, unit, unit_price, total_price, sort_order`,
    [titleId, data.position_no, data.description, data.quantity, data.unit, data.unit_price, data.total_price]
  );
  res.status(201).json({ item: rows[0] });
});

router.put('/items/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM lv_items WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Position nicht gefunden.');

  const data = parseItemBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE lv_items SET position_no = $1, description = $2, quantity = $3, unit = $4, unit_price = $5, total_price = $6
      WHERE id = $7
     RETURNING id, title_id, position_no, description, quantity, unit, unit_price, total_price, sort_order`,
    [data.position_no, data.description, data.quantity, data.unit, data.unit_price, data.total_price, id]
  );
  res.json({ item: rows[0] });
});

router.delete('/items/:id', PLANNER, async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM lv_items WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Position nicht gefunden.');
  res.json({ ok: true });
});

export default router;
