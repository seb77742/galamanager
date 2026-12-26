import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const PROJECT_DEVICE_SELECT = `
  SELECT pd.id, pd.project_id, pd.device_id, pd.note, pd.rapport, pd.created_at,
         to_char(pd.booked_on, 'YYYY-MM-DD') AS booked_on, pd.hours,
         d.name AS device_name, d.kind, d.hourly_rate
    FROM project_devices pd
    JOIN devices d ON d.id = pd.device_id
`;

// Mitarbeiter sehen den Zeitwert (Stundensatz) nicht.
function maskedHourlyRate(user) {
  return user.role === 'mitarbeiter' ? 'NULL::numeric AS hourly_rate' : 'd.hourly_rate';
}

async function fetchProjectDevice(id, user) {
  const { rows } = await pool.query(
    `${PROJECT_DEVICE_SELECT.replace('d.hourly_rate', maskedHourlyRate(user))} WHERE pd.id = $1`,
    [id]
  );
  return rows[0] || null;
}

function parseHours(value) {
  if (value === undefined) return undefined;
  if (value === null || value === '' || String(value).trim() === '') return null;
  const hours = Number(value);
  if (!Number.isFinite(hours) || hours < 0 || hours > 100000) {
    throw new HttpError(400, 'Die Einsatzzeit muss 0 oder größer sein (z. B. 8 für 8 Stunden).');
  }
  return round2(hours);
}

function parseBookedOn(value, fallback) {
  const booked_on = clean(value);
  if (!booked_on) return fallback;
  if (!isValidDate(booked_on)) throw new HttpError(400, 'Bitte ein gültiges Datum für „Verbucht am“ angeben.');
  return booked_on;
}

// Gerätezuordnung je Projekt – alle angemeldeten Rollen dürfen lesen (ohne Zeitwert für Mitarbeiter)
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
    `${PROJECT_DEVICE_SELECT.replace('d.hourly_rate', maskedHourlyRate(req.user))}
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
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
  const hours = parseHours(body.hours) ?? null;
  const booked_on = parseBookedOn(body.booked_on, null);

  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [project_id]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const dev = await pool.query('SELECT id FROM devices WHERE id = $1', [device_id]);
  if (!dev.rows[0]) throw new HttpError(400, 'Gerät nicht gefunden.');

  const dup = await pool.query('SELECT 1 FROM project_devices WHERE project_id = $1 AND device_id = $2', [project_id, device_id]);
  if (dup.rowCount > 0) throw new HttpError(409, 'Dieses Gerät ist dem Projekt bereits zugeordnet.');

  const { rows } = await pool.query(
    `INSERT INTO project_devices (project_id, device_id, booked_on, hours, note, created_by)
     VALUES ($1,$2,COALESCE($3::date, CURRENT_DATE),$4,$5,$6) RETURNING id`,
    [project_id, device_id, booked_on, hours, note, req.user.id]
  );
  res.status(201).json({ item: await fetchProjectDevice(rows[0].id, req.user) });
});

// Rapport-Kennzeichnung der Zuordnung setzen/aufheben – alle angemeldeten Rollen (wie im Bautagebuch)
router.put('/:id/rapport', async (req, res) => {
  const id = Number(req.params.id);
  const body = req.body || {};
  const raw = body.rapport;
  if (![true, false, 'true', 'false', 1, 0].includes(raw)) {
    throw new HttpError(400, 'Bitte rapport (true/false) angeben.');
  }
  const rapport = raw === true || raw === 'true' || raw === 1;
  const upd = await pool.query('UPDATE project_devices SET rapport = $1 WHERE id = $2 RETURNING id', [rapport, id]);
  if (!upd.rows[0]) throw new HttpError(404, 'Zuordnung nicht gefunden.');
  res.json({ item: await fetchProjectDevice(id, req.user) });
});

// Verbuchungsdatum, Einsatzzeit und Notiz der Zuordnung ändern
router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = (
    await pool.query(
      `SELECT id, to_char(booked_on, 'YYYY-MM-DD') AS booked_on, hours FROM project_devices WHERE id = $1`,
      [id]
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Zuordnung nicht gefunden.');

  const body = req.body || {};
  const note = clean(body.note);
  const booked_on = parseBookedOn(body.booked_on, existing.booked_on);
  const parsedHours = parseHours(body.hours);
  const hours = parsedHours === undefined ? existing.hours : parsedHours;

  await pool.query('UPDATE project_devices SET note = $1, booked_on = $2, hours = $3 WHERE id = $4', [
    note,
    booked_on,
    hours,
    id,
  ]);
  res.json({ item: await fetchProjectDevice(id, req.user) });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM project_devices WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Zuordnung nicht gefunden.');
  res.json({ ok: true });
});

export default router;
