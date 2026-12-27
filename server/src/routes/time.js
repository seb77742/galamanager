import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, computeHours } from '../utils.js';

const router = Router();
const STATUSES = ['eingereicht', 'genehmigt', 'abgelehnt'];

router.use(requireAuth);

const ENTRY_SELECT = `
  SELECT t.id, t.user_id, u.name AS user_name, u.color AS user_color,
         t.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
         to_char(t.date, 'YYYY-MM-DD') AS date,
         to_char(t.start_time, 'HH24:MI') AS start_time,
         to_char(t.end_time, 'HH24:MI') AS end_time,
         t.break_minutes, t.hours, t.activity, t.note, t.status, t.review_note,
         rv.name AS reviewed_by_name, t.reviewed_at, t.created_at
    FROM time_entries t
    JOIN users u ON u.id = t.user_id
    JOIN projects p ON p.id = t.project_id
    LEFT JOIN users rv ON rv.id = t.reviewed_by
`;

async function fetchEntry(id) {
  const { rows } = await pool.query(`${ENTRY_SELECT} WHERE t.id = $1`, [id]);
  return rows[0] || null;
}

function parseEntryBody(body) {
  const project_id = Number(body.project_id);
  const date = clean(body.date);
  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  const hours = computeHours(body);
  return {
    project_id,
    date,
    start_time: clean(body.start_time),
    end_time: clean(body.end_time),
    break_minutes: Number(body.break_minutes || 0),
    hours,
    activity: clean(body.activity),
    note: clean(body.note),
  };
}

function fmtDateDE(date) {
  const [y, m, d] = date.split('-');
  return `${d}.${m}.${y}`;
}

/**
 * Sucht einen bestehenden Eintrag desselben Mitarbeiters am selben Tag, dessen Zeitspanne sich
 * mit der neuen Zeitspanne überschneidet. Einträge ohne Von/Bis sowie abgelehnte Einträge zählen nicht.
 */
async function findOverlap({ userId, date, startTime, endTime, excludeId = null }) {
  if (!startTime || !endTime) return null;
  const params = [userId, date, endTime, startTime];
  let exclude = '';
  if (excludeId) {
    params.push(excludeId);
    exclude = `AND t.id <> $${params.length}`;
  }
  const { rows } = await pool.query(
    `SELECT t.id, u.name AS user_name, p.name AS project_name,
            to_char(t.start_time, 'HH24:MI') AS start_time,
            to_char(t.end_time, 'HH24:MI') AS end_time
       FROM time_entries t
       JOIN users u ON u.id = t.user_id
       JOIN projects p ON p.id = t.project_id
      WHERE t.user_id = $1
        AND t.date = $2
        AND t.start_time IS NOT NULL
        AND t.end_time IS NOT NULL
        AND t.status <> 'abgelehnt'
        AND t.start_time < $3::time
        AND t.end_time > $4::time
        ${exclude}
      ORDER BY t.start_time
      LIMIT 1`,
    params
  );
  return rows[0] || null;
}

async function assertNoOverlap(data, userId, excludeId = null) {
  const overlap = await findOverlap({
    userId,
    date: data.date,
    startTime: data.start_time,
    endTime: data.end_time,
    excludeId,
  });
  if (!overlap) return;
  throw new HttpError(
    409,
    `Zeitüberschneidung: ${overlap.user_name} hat am ${fmtDateDE(data.date)} bereits einen Eintrag von ` +
      `${overlap.start_time} bis ${overlap.end_time} Uhr (${overlap.project_name}). Bitte die Zeiten anpassen.`
  );
}

// Ändert sich an den erfassten Zeiten eines Tages etwas, verliert der Bautagebuch-Tag seine Prüfung/Genehmigung
async function invalidateBautagebuchReview(projectId, date) {
  if (!projectId || !date) return;
  await pool.query('DELETE FROM bautagebuch_reviews WHERE project_id = $1 AND date = $2', [projectId, date]);
}

// Zeiteinträge im Zeitraum (Mitarbeiter sehen nur die eigenen)
router.get('/', async (req, res) => {
  const where = [];
  const params = [];
  const add = (sql, val) => {
    params.push(val);
    where.push(sql.replace('?', `$${params.length}`));
  };

  if (req.user.role === 'mitarbeiter') {
    // Die Zeitenliste in den Projektdetails (Filter project_id) ist nur für Admin/Bauleiter sichtbar;
    // in der eigenen Zeiterfassung (ohne Projektfilter) sehen Mitarbeiter weiterhin nur die eigenen Einträge.
    if (req.query.project_id) {
      throw new HttpError(403, 'Die Zeitenliste eines Projekts ist nur für Admin und Bauleiter sichtbar.');
    }
    add('t.user_id = ?', req.user.id);
  } else if (req.query.user_id) {
    add('t.user_id = ?', Number(req.query.user_id));
  }
  if (req.query.from) {
    if (!isValidDate(req.query.from)) throw new HttpError(400, 'from ist ungültig.');
    add('t.date >= ?', req.query.from);
  }
  if (req.query.to) {
    if (!isValidDate(req.query.to)) throw new HttpError(400, 'to ist ungültig.');
    add('t.date <= ?', req.query.to);
  }
  if (req.query.project_id) add('t.project_id = ?', Number(req.query.project_id));
  if (req.query.status && STATUSES.includes(req.query.status)) add('t.status = ?', req.query.status);

  const sql = `${ENTRY_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY t.date DESC, t.start_time DESC NULLS LAST, t.id DESC`;
  const { rows } = await pool.query(sql, params);
  res.json({ entries: rows });
});

router.post('/', async (req, res) => {
  const body = req.body || {};
  let userId = req.user.id;
  if (req.user.role !== 'mitarbeiter' && body.user_id) {
    userId = Number(body.user_id);
    const u = await pool.query('SELECT id, active FROM users WHERE id = $1', [userId]);
    if (!u.rows[0]) throw new HttpError(400, 'Mitarbeiter nicht gefunden.');
    if (!u.rows[0].active) throw new HttpError(400, 'Mitarbeiter ist deaktiviert.');
  }

  const data = parseEntryBody(body);
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  await assertNoOverlap(data, userId);

  // Eigene Einträge der Bauleitung/des Admins gelten direkt als genehmigt
  const autoApprove = req.user.role !== 'mitarbeiter' && userId === req.user.id;
  const status = autoApprove ? 'genehmigt' : 'eingereicht';

  const { rows } = await pool.query(
    `INSERT INTO time_entries (user_id, project_id, date, start_time, end_time, break_minutes, hours, activity, note, status, reviewed_by, reviewed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [
      userId, data.project_id, data.date, data.start_time, data.end_time, data.break_minutes,
      data.hours, data.activity, data.note, status,
      autoApprove ? req.user.id : null, autoApprove ? new Date() : null,
    ]
  );
  await invalidateBautagebuchReview(data.project_id, data.date);
  res.status(201).json({ entry: await fetchEntry(rows[0].id) });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(
    `SELECT *, to_char(date, 'YYYY-MM-DD') AS date_str FROM time_entries WHERE id = $1`,
    [id]
  );
  const entry = rows[0];
  if (!entry) throw new HttpError(404, 'Zeiteintrag nicht gefunden.');

  const isApprover = req.user.role !== 'mitarbeiter';
  if (!isApprover) {
    if (entry.user_id !== req.user.id) throw new HttpError(403, 'Du kannst nur eigene Einträge bearbeiten.');
    if (entry.status === 'genehmigt') throw new HttpError(403, 'Genehmigte Einträge können nur von der Bauleitung geändert werden.');
  }

  const data = parseEntryBody(req.body || {});
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  await assertNoOverlap(data, entry.user_id, id);

  let status = entry.status;
  let reviewNote = entry.review_note;
  let reviewedBy = entry.reviewed_by;
  let reviewedAt = entry.reviewed_at;

  if (!isApprover) {
    // Bearbeitung durch Mitarbeiter = erneut zur Freigabe eingereicht
    status = 'eingereicht';
    reviewNote = null;
    reviewedBy = null;
    reviewedAt = null;
  } else if (entry.status === 'abgelehnt') {
    // Von der Bauleitung überarbeitet → wieder offen für Freigabe
    status = 'eingereicht';
    reviewNote = null;
    reviewedBy = null;
    reviewedAt = null;
  }

  await pool.query(
    `UPDATE time_entries SET project_id=$1, date=$2, start_time=$3, end_time=$4, break_minutes=$5, hours=$6,
            activity=$7, note=$8, status=$9, review_note=$10, reviewed_by=$11, reviewed_at=$12
      WHERE id=$13`,
    [
      data.project_id, data.date, data.start_time, data.end_time, data.break_minutes, data.hours,
      data.activity, data.note, status, reviewNote, reviewedBy, reviewedAt, id,
    ]
  );
  await invalidateBautagebuchReview(entry.project_id, entry.date_str);
  await invalidateBautagebuchReview(data.project_id, data.date);
  res.json({ entry: await fetchEntry(id) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(
    `SELECT *, to_char(date, 'YYYY-MM-DD') AS date_str FROM time_entries WHERE id = $1`,
    [id]
  );
  const entry = rows[0];
  if (!entry) throw new HttpError(404, 'Zeiteintrag nicht gefunden.');

  if (req.user.role === 'mitarbeiter') {
    if (entry.user_id !== req.user.id) throw new HttpError(403, 'Du kannst nur eigene Einträge löschen.');
    if (entry.status === 'genehmigt') throw new HttpError(403, 'Genehmigte Einträge können nicht gelöscht werden.');
  }

  await pool.query('DELETE FROM time_entries WHERE id = $1', [id]);
  await invalidateBautagebuchReview(entry.project_id, entry.date_str);
  res.json({ ok: true });
});

router.post('/:id/review', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const decision = req.body?.decision;
  if (!['genehmigt', 'abgelehnt'].includes(decision)) throw new HttpError(400, 'Ungültige Entscheidung.');

  const { rows } = await pool.query(
    `SELECT *, to_char(date, 'YYYY-MM-DD') AS date_str FROM time_entries WHERE id = $1`,
    [id]
  );
  const entry = rows[0];
  if (!entry) throw new HttpError(404, 'Zeiteintrag nicht gefunden.');
  if (entry.status === 'genehmigt') throw new HttpError(409, 'Dieser Eintrag ist bereits genehmigt.');

  const note = decision === 'abgelehnt' ? clean(req.body?.review_note) : null;
  await pool.query(
    `UPDATE time_entries SET status = $1, review_note = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $4`,
    [decision, note, req.user.id, id]
  );
  if (decision === 'abgelehnt') {
    // Abgelehnte Zeiten zählen nicht mehr zum Bautagebuch-Tag → Genehmigung des Tages zurücksetzen
    await invalidateBautagebuchReview(entry.project_id, entry.date_str);
  }
  res.json({ entry: await fetchEntry(id) });
});

export default router;
