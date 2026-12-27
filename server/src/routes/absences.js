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
         to_char(a.date_to, 'YYYY-MM-DD') AS date_to, a.note, a.created_at,
         a.status, a.half_day_start, a.half_day_end, a.decision_note, a.decided_at,
         d.name AS decided_by_name, c.name AS created_by_name
    FROM absences a
    JOIN users u ON u.id = a.user_id
    LEFT JOIN users d ON d.id = a.decided_by
    LEFT JOIN users c ON c.id = a.created_by
`;

function fmtDateDE(date) {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

function parseHalfDay(body) {
  const raw = (v) => v === true || v === 'true' || v === 1 || v === '1';
  return { half_day_start: raw(body?.half_day_start), half_day_end: raw(body?.half_day_end) };
}

// Abwesenheiten (Urlaub/Krankheit) + Feiertage im Zeitraum
// Mitarbeiter sehen nur die eigenen Abwesenheiten (inkl. eigener Urlaubsanträge), Feiertage sehen alle.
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

// Abwesenheit erfassen bzw. Urlaubsantrag stellen:
// - Admin/Bauleiter: Urlaub oder Krankheit für Mitarbeiter, sofort genehmigt
// - Mitarbeiter: nur eigener Urlaubsantrag (Status „beantragt“), Genehmigung durch Admin/Bauleiter
router.post('/', async (req, res) => {
  const body = req.body || {};
  const isEmployee = req.user.role === 'mitarbeiter';
  const userId = isEmployee ? req.user.id : Number(body.user_id);
  const type = TYPES.includes(body.type) ? body.type : null;
  const dateFrom = clean(body.date_from);
  const dateTo = clean(body.date_to) || dateFrom;
  const note = clean(body.note);
  const flags = parseHalfDay(body);

  if (isEmployee && body.type !== 'urlaub') {
    throw new HttpError(400, 'Mitarbeiter können nur Urlaubsanträge stellen – Krankmeldungen erfasst die Bauleitung.');
  }
  if (!type) throw new HttpError(400, 'Bitte Art (Urlaub oder Krankheit) wählen.');
  if (!isValidDate(dateFrom) || !isValidDate(dateTo)) throw new HttpError(400, 'Bitte gültige Von-/Bis-Daten angeben.');
  if (dateFrom > dateTo) throw new HttpError(400, 'Das Bis-Datum darf nicht vor dem Von-Datum liegen.');
  const spanDays = (Date.parse(dateTo) - Date.parse(dateFrom)) / 86400000;
  if (spanDays > 366) throw new HttpError(400, 'Der Zeitraum darf höchstens ein Jahr umfassen.');
  if (note && note.length > 1000) throw new HttpError(400, 'Die Notiz ist zu lang.');

  // Halbe Tage nur bei Urlaub und nicht doppelt am selben Tag
  const half_day_start = type === 'urlaub' ? flags.half_day_start : false;
  const half_day_end = type === 'urlaub' ? flags.half_day_end : false;
  if (dateFrom === dateTo && half_day_start && half_day_end) {
    throw new HttpError(400, 'Bei einem einzelnen Tag kann nur ein halber Tag gewählt werden.');
  }

  const user = await pool.query('SELECT id, name, active FROM users WHERE id = $1', [userId]);
  if (!user.rows[0]) throw new HttpError(400, 'Mitarbeiter nicht gefunden.');
  if (!user.rows[0].active) throw new HttpError(400, 'Mitarbeiter ist deaktiviert.');

  // Überschneidung mit bestehenden (nicht abgelehnten) Abwesenheiten/Anträgen
  const overlap = await pool.query(
    `SELECT type, status, to_char(date_from, 'YYYY-MM-DD') AS date_from, to_char(date_to, 'YYYY-MM-DD') AS date_to
       FROM absences
      WHERE user_id = $1 AND date_from <= $3 AND date_to >= $2 AND status <> 'abgelehnt'
      ORDER BY date_from
      LIMIT 1`,
    [userId, dateFrom, dateTo]
  );
  if (overlap.rows[0]) {
    const o = overlap.rows[0];
    const statusLabel = o.status === 'beantragt' ? ' (Urlaubsantrag)' : '';
    throw new HttpError(
      409,
      `${user.rows[0].name} hat im Zeitraum bereits ${TYPE_LABELS[o.type]}${statusLabel} vom ${fmtDateDE(o.date_from)} bis ${fmtDateDE(o.date_to)} eingetragen. Bitte die Daten anpassen.`
    );
  }

  const status = isEmployee ? 'beantragt' : 'genehmigt';
  const { rows } = await pool.query(
    `INSERT INTO absences (user_id, type, date_from, date_to, note, created_by, status, decided_by, decided_at,
                           half_day_start, half_day_end)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $7 = 'genehmigt' THEN now() ELSE NULL END, $9, $10)
     RETURNING id`,
    [userId, type, dateFrom, dateTo, note, req.user.id, status, isEmployee ? null : req.user.id, half_day_start, half_day_end]
  );
  const created = await pool.query(`${ABSENCE_SELECT} WHERE a.id = $1`, [rows[0].id]);
  res.status(201).json({ absence: created.rows[0] });
});

// Urlaubsantrag genehmigen oder ablehnen (Admin/Bauleiter); nur für offene Anträge
router.post('/:id/decision', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT id, status FROM absences WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
  if (existing.status !== 'beantragt') {
    throw new HttpError(409, 'Über diesen Urlaubsantrag wurde bereits entschieden.');
  }
  const decision = clean(req.body?.decision);
  if (!['genehmigt', 'abgelehnt'].includes(decision)) {
    throw new HttpError(400, 'Bitte den Antrag genehmigen oder ablehnen.');
  }
  const note = clean(req.body?.decision_note);
  if (note && note.length > 1000) throw new HttpError(400, 'Die Begründung ist zu lang.');
  if (decision === 'abgelehnt' && !note) {
    throw new HttpError(400, 'Bitte bei einer Ablehnung eine Begründung angeben.');
  }
  await pool.query(
    `UPDATE absences SET status = $1, decided_by = $2, decided_at = now(), decision_note = $3 WHERE id = $4`,
    [decision, req.user.id, note || null, id]
  );
  const { rows } = await pool.query(`${ABSENCE_SELECT} WHERE a.id = $1`, [id]);
  res.json({ absence: rows[0] });
});

// Abwesenheit löschen: Admin/Bauleiter alles; Mitarbeiter nur eigene offene Urlaubsanträge (zurückziehen)
router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT id, user_id, status FROM absences WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Abwesenheit nicht gefunden.');
  if (req.user.role === 'mitarbeiter') {
    if (existing.user_id !== req.user.id) {
      throw new HttpError(403, 'Du kannst nur eigene Urlaubsanträge zurückziehen.');
    }
    if (existing.status !== 'beantragt') {
      throw new HttpError(409, 'Nur offene Urlaubsanträge können zurückgezogen werden.');
    }
  }
  await pool.query('DELETE FROM absences WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
