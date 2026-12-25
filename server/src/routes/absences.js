import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate } from '../utils.js';

const router = Router();
const TYPES = ['urlaub', 'krank'];
const TYPE_LABELS = { urlaub: 'Urlaub', krank: 'Krankheit' };

router.use(requireAuth);

const ABSENCE_SELECT = `
  SELECT a.id, a.user_id, u.name AS user_name, u.color AS user_color,
         a.type, to_char(a.date_from, 'YYYY-MM-DD') AS date_from,
         to_char(a.date_to, 'YYYY-MM-DD') AS date_to, a.note, a.created_at
    FROM absences a
    JOIN users u ON u.id = a.user_id
`;

function fmtDateDE(date) {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

// Abwesenheiten (Urlaub/Krankheit) + Feiertage im Zeitraum
// Mitarbeiter sehen nur die eigenen Abwesenheiten, Feiertage sehen alle.
router.get('/', async (req, res) => {
  const { from, to } = req.query;
  const aParams = [];
  const aWhere = [];
  const hParams = [];
  const hWhere = [];

  if (from) {
    if (!isValidDate(from)) throw new HttpError(400, 'from ist ungültig.');
    aParams.push(from);
    aWhere.push(`a.date_to >= $${aParams.length}`);
    hParams.push(from);
    hWhere.push(`date >= $${hParams.length}`);
  }
  if (to) {
    if (!isValidDate(to)) throw new HttpError(400, 'to ist ungültig.');
    aParams.push(to);
    aWhere.push(`a.date_from <= $${aParams.length}`);
    hParams.push(to);
    hWhere.push(`date <= $${hParams.length}`);
  }
  if (req.user.role === 'mitarbeiter') {
    aParams.push(req.user.id);
    aWhere.push(`a.user_id = $${aParams.length}`);
  }

  const absences = (
    await pool.query(
      `${ABSENCE_SELECT} ${aWhere.length ? 'WHERE ' + aWhere.join(' AND ') : ''} ORDER BY a.date_from, u.name`,
      aParams
    )
  ).rows;

  const holidays = (
    await pool.query(
      `SELECT id, to_char(date, 'YYYY-MM-DD') AS date, name
         FROM holidays ${hWhere.length ? 'WHERE ' + hWhere.join(' AND ') : ''} ORDER BY date`,
      hParams
    )
  ).rows;

  res.json({ absences, holidays });
});

// Feiertag anlegen
router.post('/holidays', requireRole('admin', 'bauleiter'), async (req, res) => {
  const date = clean(req.body?.date);
  const name = clean(req.body?.name);
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  if (!name) throw new HttpError(400, 'Bitte eine Bezeichnung für den Feiertag angeben.');

  const exists = await pool.query('SELECT 1 FROM holidays WHERE date = $1', [date]);
  if (exists.rowCount > 0) throw new HttpError(409, `Für den ${fmtDateDE(date)} ist bereits ein Feiertag eingetragen.`);

  const { rows } = await pool.query(
    `INSERT INTO holidays (date, name, created_by) VALUES ($1, $2, $3)
     RETURNING id, to_char(date, 'YYYY-MM-DD') AS date, name`,
    [date, name, req.user.id]
  );
  res.status(201).json({ holiday: rows[0] });
});

// Feiertag löschen
router.delete('/holidays/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM holidays WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Feiertag nicht gefunden.');
  res.json({ ok: true });
});

// Abwesenheit (Urlaub/Krankheit) erfassen
router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const body = req.body || {};
  const userId = Number(body.user_id);
  const type = TYPES.includes(body.type) ? body.type : null;
  const dateFrom = clean(body.date_from);
  const dateTo = clean(body.date_to) || dateFrom;
  const note = clean(body.note);

  if (!type) throw new HttpError(400, 'Bitte Art (Urlaub oder Krankheit) wählen.');
  if (!isValidDate(dateFrom) || !isValidDate(dateTo)) throw new HttpError(400, 'Bitte gültige Von-/Bis-Daten angeben.');
  if (dateFrom > dateTo) throw new HttpError(400, 'Das Bis-Datum darf nicht vor dem Von-Datum liegen.');
  const spanDays = (Date.parse(dateTo) - Date.parse(dateFrom)) / 86400000;
  if (spanDays > 366) throw new HttpError(400, 'Der Zeitraum darf höchstens ein Jahr umfassen.');

  const user = await pool.query('SELECT id, name, active FROM users WHERE id = $1', [userId]);
  if (!user.rows[0]) throw new HttpError(400, 'Mitarbeiter nicht gefunden.');
  if (!user.rows[0].active) throw new HttpError(400, 'Mitarbeiter ist deaktiviert.');

  const overlap = await pool.query(
    `SELECT type, to_char(date_from, 'YYYY-MM-DD') AS date_from, to_char(date_to, 'YYYY-MM-DD') AS date_to
       FROM absences
      WHERE user_id = $1 AND date_from <= $3 AND date_to >= $2
      ORDER BY date_from
      LIMIT 1`,
    [userId, dateFrom, dateTo]
  );
  if (overlap.rows[0]) {
    const o = overlap.rows[0];
    throw new HttpError(
      409,
      `${user.rows[0].name} hat im Zeitraum bereits ${TYPE_LABELS[o.type]} vom ${fmtDateDE(o.date_from)} bis ${fmtDateDE(o.date_to)} eingetragen. Bitte die Daten anpassen.`
    );
  }

  const { rows } = await pool.query(
    `INSERT INTO absences (user_id, type, date_from, date_to, note, created_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [userId, type, dateFrom, dateTo, note, req.user.id]
  );
  const created = await pool.query(`${ABSENCE_SELECT} WHERE a.id = $1`, [rows[0].id]);
  res.status(201).json({ absence: created.rows[0] });
});

// Abwesenheit löschen
router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM absences WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
  res.json({ ok: true });
});

export default router;
