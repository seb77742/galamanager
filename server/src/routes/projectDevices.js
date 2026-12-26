import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean } from '../utils.js';

const router = Router();
router.use(requireAuth);

const PROJECT_DEVICE_SELECT = `
  SELECT pd.id, pd.project_id, pd.device_id, pd.note, pd.created_at,
         d.name AS device_name, d.kind, d.hourly_rate
    FROM project_devices pd
    JOIN devices d ON d.id = pd.device_id
`;

async function fetchProjectDevice(id) {
  const { rows } = await pool.query(`${PROJECT_DEVICE_SELECT} WHERE pd.id = $1`, [id]);
  return rows[0] || null;
}

// Gerätezuordnung je Projekt – alle angemeldeten Rollen dürfen lesen
router.get('/', async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.project_id) {
    const pid = Number(req.query.project_id);
    if (!Number.isInteger(pid) || pid <= 0) throw new HttpError(400, 'project_id ist ungültig.');
    params.push(pid);
    where.push(`pd.project_id = $${params.length}`);
  }
  const { rows } = await pool.query(
    `${PROJECT_DEVICE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY CASE d.kind WHEN 'geraet' THEN 0 ELSE 1 END, d.name, pd.id`,
    params
  );
  res.json({ items: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const body = req.body || {};
  const project_id = Number(body.project_id);
  const device_id = Number(body.device_id);
  const note = clean(body.note);

  if (!Number.isInteger(project_id) || project_id <= 0) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!Number.isInteger(device_id) || device_id <= 0) throw new HttpError(400, 'Bitte ein Gerät auswählen.');

  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [project_id]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const dev = await pool.query('SELECT id FROM devices WHERE id = $1', [device_id]);
  if (!dev.rows[0]) throw new HttpError(400, 'Gerät nicht gefunden.');

  const dup = await pool.query('SELECT 1 FROM project_devices WHERE project_id = $1 AND device_id = $2', [project_id, device_id]);
  if (dup.rowCount > 0) throw new HttpError(409, 'Dieses Gerät ist dem Projekt bereits zugeordnet.');

  const { rows } = await pool.query(
    'INSERT INTO project_devices (project_id, device_id, note, created_by) VALUES ($1,$2,$3,$4) RETURNING id',
    [project_id, device_id, note, req.user.id]
  );
  res.status(201).json({ item: await fetchProjectDevice(rows[0].id) });
});

// Notiz der Zuordnung ändern
router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM project_devices WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Zuordnung nicht gefunden.');

  const note = clean(req.body?.note);
  await pool.query('UPDATE project_devices SET note = $1 WHERE id = $2', [note, id]);
  res.json({ item: await fetchProjectDevice(id) });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM project_devices WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Zuordnung nicht gefunden.');
  res.json({ ok: true });
});

export default router;
