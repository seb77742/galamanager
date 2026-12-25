import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const PLANNER = requireRole('admin', 'bauleiter');

async function fetchTitles(projectId) {
  const titles = (
    await pool.query(
      `SELECT id, project_id, title_no, name, sort_order FROM lv_titles WHERE project_id = $1 ORDER BY sort_order, id`,
      [projectId]
    )
  ).rows;
  if (titles.length === 0) return [];

  const items = (
    await pool.query(
      `SELECT id, title_id, position_no, description, quantity, unit, sort_order
         FROM lv_items WHERE title_id = ANY($1::int[]) ORDER BY sort_order, id`,
      [titles.map((t) => t.id)]
    )
  ).rows;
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
  res.json({ titles: await fetchTitles(projectId) });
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
function parseItemBody(body) {
  const position_no = clean(body.position_no);
  const description = clean(body.description);
  const quantity = Number(body.quantity);
  const unit = clean(body.unit) || '';
  if (!description) throw new HttpError(400, 'Bitte eine Leistungsbeschreibung angeben.');
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) throw new HttpError(400, 'Menge ist ungültig.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  return { position_no, description, quantity: round2(quantity), unit };
}

router.post('/items', PLANNER, async (req, res) => {
  const titleId = Number(req.body?.title_id);
  if (!titleId) throw new HttpError(400, 'Bitte einen Titel auswählen.');
  const t = await pool.query('SELECT id FROM lv_titles WHERE id = $1', [titleId]);
  if (!t.rows[0]) throw new HttpError(400, 'Titel nicht gefunden.');

  const data = parseItemBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO lv_items (title_id, position_no, description, quantity, unit, sort_order)
     VALUES ($1, $2, $3, $4, $5, COALESCE((SELECT MAX(sort_order) + 1 FROM lv_items WHERE title_id = $1), 1))
     RETURNING id, title_id, position_no, description, quantity, unit, sort_order`,
    [titleId, data.position_no, data.description, data.quantity, data.unit]
  );
  res.status(201).json({ item: rows[0] });
});

router.put('/items/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM lv_items WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Position nicht gefunden.');

  const data = parseItemBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE lv_items SET position_no = $1, description = $2, quantity = $3, unit = $4 WHERE id = $5
     RETURNING id, title_id, position_no, description, quantity, unit, sort_order`,
    [data.position_no, data.description, data.quantity, data.unit, id]
  );
  res.json({ item: rows[0] });
});

router.delete('/items/:id', PLANNER, async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM lv_items WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Position nicht gefunden.');
  res.json({ ok: true });
});

export default router;
