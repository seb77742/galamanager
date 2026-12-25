import { Router } from 'express';
import { pool, currentWeekRange } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, isValidTime, toMinutes } from '../utils.js';

const router = Router();
router.use(requireAuth);

const PLAN_SELECT = `
  SELECT pl.id, pl.project_id, p.name AS project_name, p.project_number, p.color AS project_color, p.status AS project_status,
         pl.user_id, u.name AS user_name, u.color AS user_color,
         to_char(pl.date, 'YYYY-MM-DD') AS date,
         to_char(pl.start_time, 'HH24:MI') AS start_time,
         to_char(pl.end_time, 'HH24:MI') AS end_time,
         pl.note
    FROM planning pl
    JOIN projects p ON p.id = pl.project_id
    JOIN users u ON u.id = pl.user_id
`;

async function fetchPlan(id) {
  const { rows } = await pool.query(`${PLAN_SELECT} WHERE pl.id = $1`, [id]);
  return rows[0] || null;
}

function parsePlanBody(body) {
  const project_id = Number(body.project_id);
  const user_id = Number(body.user_id);
  const date = clean(body.date);
  const start_time = clean(body.start_time);
  const end_time = clean(body.end_time);
  const note = clean(body.note);

  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!user_id) throw new HttpError(400, 'Bitte einen Mitarbeiter auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  if (start_time && !isValidTime(start_time)) throw new HttpError(400, 'Startzeit ist ungültig.');
  if (end_time && !isValidTime(end_time)) throw new HttpError(400, 'Endzeit ist ungültig.');
  if (!!start_time !== !!end_time) throw new HttpError(400, 'Bitte Start- und Endzeit gemeinsam angeben oder leer lassen.');
  if (start_time && toMinutes(end_time) <= toMinutes(start_time)) {
    throw new HttpError(400, 'Die Endzeit muss nach der Startzeit liegen.');
  }
  return { project_id, user_id, date, start_time, end_time, note };
}

// Mehrere Einsätze (Projekte) pro Mitarbeiter und Tag sind erlaubt.
// Nur wenn beide Einsätze mit Von/Bis-Zeiten geplant sind, dürfen sich die Zeiten nicht überschneiden.
async function assertNoOverlap(userId, date, startTime, endTime, excludeId = 0) {
  if (!startTime || !endTime) return;
  const { rows } = await pool.query(
    `SELECT p.name AS project_name, u.name AS user_name,
            to_char(pl.start_time, 'HH24:MI') AS start_time,
            to_char(pl.end_time, 'HH24:MI') AS end_time
       FROM planning pl
       JOIN projects p ON p.id = pl.project_id
       JOIN users u ON u.id = pl.user_id
      WHERE pl.user_id = $1 AND pl.date = $2 AND pl.id <> $5
        AND pl.start_time IS NOT NULL AND pl.end_time IS NOT NULL
        AND pl.start_time < $4::time AND pl.end_time > $3::time
      ORDER BY pl.start_time
      LIMIT 1`,
    [userId, date, startTime, endTime, excludeId]
  );
  if (rows[0]) {
    const o = rows[0];
    throw new HttpError(
      409,
      `Zeitüberschneidung: ${o.user_name} ist an diesem Tag bereits von ${o.start_time} bis ${o.end_time} Uhr für „${o.project_name}“ eingeplant. Bitte die Zeiten anpassen.`
    );
  }
}

router.get('/', async (req, res) => {
  const def = currentWeekRange();
  const from = req.query.from || def.from;
  const to = req.query.to || def.to;
  if (!isValidDate(from) || !isValidDate(to)) throw new HttpError(400, 'Ungültiger Zeitraum.');

  const where = ['pl.date BETWEEN $1 AND $2'];
  const params = [from, to];

  if (req.user.role === 'mitarbeiter') {
    params.push(req.user.id);
    where.push(`pl.user_id = $${params.length}`);
  } else if (req.query.user_id) {
    params.push(Number(req.query.user_id));
    where.push(`pl.user_id = $${params.length}`);
  }

  const { rows } = await pool.query(
    `${PLAN_SELECT} WHERE ${where.join(' AND ')} ORDER BY pl.date, u.name, pl.start_time NULLS LAST, pl.id`,
    params
  );
  res.json({ planning: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parsePlanBody(req.body || {});
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const user = await pool.query('SELECT id, active FROM users WHERE id = $1', [data.user_id]);
  if (!user.rows[0]) throw new HttpError(400, 'Mitarbeiter nicht gefunden.');
  if (!user.rows[0].active) throw new HttpError(400, 'Mitarbeiter ist deaktiviert.');

  await assertNoOverlap(data.user_id, data.date, data.start_time, data.end_time);

  const { rows } = await pool.query(
    `INSERT INTO planning (project_id, user_id, date, start_time, end_time, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [data.project_id, data.user_id, data.date, data.start_time, data.end_time, data.note, req.user.id]
  );
  res.status(201).json({ plan: await fetchPlan(rows[0].id) });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM planning WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Einsatz nicht gefunden.');

  const data = parsePlanBody(req.body || {});
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const user = await pool.query('SELECT id, active FROM users WHERE id = $1', [data.user_id]);
  if (!user.rows[0]) throw new HttpError(400, 'Mitarbeiter nicht gefunden.');
  if (!user.rows[0].active) throw new HttpError(400, 'Mitarbeiter ist deaktiviert.');

  await assertNoOverlap(data.user_id, data.date, data.start_time, data.end_time, id);

  await pool.query(
    `UPDATE planning SET project_id=$1, user_id=$2, date=$3, start_time=$4, end_time=$5, note=$6 WHERE id=$7`,
    [data.project_id, data.user_id, data.date, data.start_time, data.end_time, data.note, id]
  );
  res.json({ plan: await fetchPlan(id) });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('DELETE FROM planning WHERE id = $1 RETURNING id', [id]);
  if (!rows[0]) throw new HttpError(404, 'Einsatz nicht gefunden.');
  res.json({ ok: true });
});

export default router;
