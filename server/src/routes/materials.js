import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const MATERIAL_SELECT = `
  SELECT m.id, m.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
         m.name, m.quantity, m.unit, m.note, m.created_at
    FROM materials m
    JOIN projects p ON p.id = m.project_id
`;

function parseMaterialBody(body) {
  const project_id = Number(body.project_id);
  const name = clean(body.name);
  const quantity = Number(body.quantity);
  const unit = clean(body.unit);
  const note = clean(body.note);

  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!name) throw new HttpError(400, 'Bitte eine Materialbezeichnung angeben.');
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
    throw new HttpError(400, 'Die Menge muss größer als 0 sein.');
  }
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  return { project_id, name, quantity: round2(quantity), unit, note };
}

// Materialliste (alle Projekte oder gefiltert nach project_id)
router.get('/', async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.project_id) {
    const pid = Number(req.query.project_id);
    if (!pid) throw new HttpError(400, 'project_id ist ungültig.');
    params.push(pid);
    where.push(`m.project_id = $${params.length}`);
  }
  const { rows } = await pool.query(
    `${MATERIAL_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.name, m.name, m.id`,
    params
  );
  res.json({ materials: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parseMaterialBody(req.body || {});
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  const { rows } = await pool.query(
    `INSERT INTO materials (project_id, name, quantity, unit, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [data.project_id, data.name, data.quantity, data.unit, data.note, req.user.id]
  );
  const created = await pool.query(`${MATERIAL_SELECT} WHERE m.id = $1`, [rows[0].id]);
  res.status(201).json({ material: created.rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM materials WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Material nicht gefunden.');

  const data = parseMaterialBody(req.body || {});
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  await pool.query(
    `UPDATE materials SET project_id=$1, name=$2, quantity=$3, unit=$4, note=$5 WHERE id=$6`,
    [data.project_id, data.name, data.quantity, data.unit, data.note, id]
  );
  const updated = await pool.query(`${MATERIAL_SELECT} WHERE m.id = $1`, [id]);
  res.json({ material: updated.rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM materials WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Material nicht gefunden.');
  res.json({ ok: true });
});

export default router;
