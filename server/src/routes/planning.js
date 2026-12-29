import { Router } from 'express';
import { pool, currentWeekRange } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, isValidTime, toMinutes } from '../utils.js';

const router = Router();
router.use(requireAuth);

const DEVICE_JSON = `json_build_object('id', d.id, 'name', d.name, 'kind', d.kind, 'hourly_rate', d.hourly_rate)`;

const PLAN_SELECT = `
  SELECT pl.id, pl.project_id, p.name AS project_name, p.project_number, p.color AS project_color, p.status AS project_status,
         pl.user_id, u.name AS user_name, u.color AS user_color,
         to_char(pl.date, 'YYYY-MM-DD') AS date,
         to_char(pl.start_time, 'HH24:MI') AS start_time,
         to_char(pl.end_time, 'HH24:MI') AS end_time,
         pl.note, pl.crew_id, c.name AS crew_name,
         COALESCE(
           (SELECT json_agg(${DEVICE_JSON} ORDER BY d.name, d.id)
              FROM crew_devices cd JOIN devices d ON d.id = cd.device_id
             WHERE cd.crew_id = pl.crew_id),
           (SELECT json_agg(${DEVICE_JSON} ORDER BY d.name, d.id)
              FROM planning_devices pdev JOIN devices d ON d.id = pdev.device_id
             WHERE pdev.planning_id = pl.id),
           '[]'::json
         ) AS devices
    FROM planning pl
    JOIN projects p ON p.id = pl.project_id
    JOIN users u ON u.id = pl.user_id
    LEFT JOIN crews c ON c.id = pl.crew_id
`;

async function fetchPlan(id) {
  const { rows } = await pool.query(`${PLAN_SELECT} WHERE pl.id = $1`, [id]);
  return rows[0] || null;
}

function parseIntList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const v of value) {
    const n = Number(v);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

function parseTimes(date, rawStart, rawEnd) {
  const start_time = clean(rawStart);
  const end_time = clean(rawEnd);
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  if (start_time && !isValidTime(start_time)) throw new HttpError(400, 'Startzeit ist ungültig.');
  if (end_time && !isValidTime(end_time)) throw new HttpError(400, 'Endzeit ist ungültig.');
  if (!!start_time !== !!end_time) throw new HttpError(400, 'Bitte Start- und Endzeit gemeinsam angeben oder leer lassen.');
  if (start_time && toMinutes(end_time) <= toMinutes(start_time)) {
    throw new HttpError(400, 'Die Endzeit muss nach der Startzeit liegen.');
  }
  return { start_time, end_time };
}

function parsePlanBody(body) {
  const project_id = Number(body.project_id);
  const user_id = Number(body.user_id);
  const date = clean(body.date);
  const note = clean(body.note);

  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!user_id) throw new HttpError(400, 'Bitte einen Mitarbeiter auswählen.');
  const { start_time, end_time } = parseTimes(date, body.start_time, body.end_time);
  return { project_id, user_id, date, start_time, end_time, note };
}

function parseCrewBody(body) {
  const name = clean(body.name);
  const project_id = Number(body.project_id);
  const date = clean(body.date);
  const note = clean(body.note);
  const user_ids = parseIntList(body.user_ids);
  const device_ids = parseIntList(body.device_ids);

  if (!name) throw new HttpError(400, 'Bitte einen Namen für die Kolonne angeben.');
  if (name.length > 100) throw new HttpError(400, 'Der Name der Kolonne ist zu lang.');
  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const { start_time, end_time } = parseTimes(date, body.start_time, body.end_time);
  if (user_ids.length === 0) throw new HttpError(400, 'Bitte mindestens einen Mitarbeiter für die Kolonne auswählen.');
  return { name, project_id, date, start_time, end_time, note, user_ids, device_ids };
}

async function assertProjectAndUsers(client, projectId, userIds) {
  const proj = await client.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  if (userIds.length === 0) return;
  const users = await client.query('SELECT id, active FROM users WHERE id = ANY($1::int[])', [userIds]);
  if (users.rowCount !== userIds.length) throw new HttpError(400, 'Mindestens ein ausgewählter Mitarbeiter existiert nicht mehr.');
  if (users.rows.some((u) => !u.active)) throw new HttpError(400, 'Mindestens ein ausgewählter Mitarbeiter ist deaktiviert.');
}

async function assertDevicesExist(client, deviceIds) {
  if (deviceIds.length === 0) return;
  const { rowCount } = await client.query('SELECT 1 FROM devices WHERE id = ANY($1::int[])', [deviceIds]);
  if (rowCount !== deviceIds.length) throw new HttpError(400, 'Mindestens ein ausgewähltes Gerät existiert nicht mehr.');
}

// Zugeordnete Geräte erscheinen automatisch auch in der Geräteliste des Projekts
// (Verbucht am = Datum des Einsatzes; pro Gerät und Tag wird keine doppelte Buchung angelegt,
// weitere Einsatztage erhalten eine eigene Buchung).
async function linkProjectDevices(client, projectId, deviceIds, userId, bookedOn) {
  if (deviceIds.length === 0) return;
  await client.query(
    `INSERT INTO project_devices (project_id, device_id, booked_on, created_by)
     SELECT $1, d, $4::date, $3 FROM unnest($2::int[]) AS d
      WHERE NOT EXISTS (
        SELECT 1 FROM project_devices pd
         WHERE pd.project_id = $1 AND pd.device_id = d AND pd.booked_on = $4::date
      )`,
    [projectId, deviceIds, userId, bookedOn]
  );
}

// Mehrere Einsätze (Projekte) pro Mitarbeiter und Tag sind erlaubt.
// Nur wenn beide Einsätze mit Von/Bis-Zeiten geplant sind, dürfen sich die Zeiten nicht überschneiden.
async function assertNoOverlap(client, userId, date, startTime, endTime, { excludeId = 0, excludeCrewId = 0 } = {}) {
  if (!startTime || !endTime) return;
  const { rows } = await client.query(
    `SELECT p.name AS project_name, u.name AS user_name,
            to_char(pl.start_time, 'HH24:MI') AS start_time,
            to_char(pl.end_time, 'HH24:MI') AS end_time
       FROM planning pl
       JOIN projects p ON p.id = pl.project_id
       JOIN users u ON u.id = pl.user_id
      WHERE pl.user_id = $1 AND pl.date = $2
        AND pl.id <> $5
        AND ($6::int = 0 OR pl.crew_id IS DISTINCT FROM $6)
        AND pl.start_time IS NOT NULL AND pl.end_time IS NOT NULL
        AND pl.start_time < $4::time AND pl.end_time > $3::time
      ORDER BY pl.start_time
      LIMIT 1`,
    [userId, date, startTime, endTime, excludeId, excludeCrewId]
  );
  if (rows[0]) {
    const o = rows[0];
    throw new HttpError(
      409,
      `Zeitüberschneidung: ${o.user_name} ist an diesem Tag bereits von ${o.start_time} bis ${o.end_time} Uhr für „${o.project_name}“ eingeplant. Bitte die Zeiten anpassen.`
    );
  }
}

// Aktuell zugeteiltes Projekt des angemeldeten Benutzers für heute (Europe/Berlin).
// Grundlage für die automatische Projektauswahl in der Zeiterfassung, im Bautagebuch, bei Fotos
// und für den Projekte-Button der unteren Navigationsleiste.
router.get('/active-project', async (req, res) => {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (type) => parts.find((p) => p.type === type)?.value;
  const today = `${pick('year')}-${pick('month')}-${pick('day')}`;
  const nowMinutes = Number(pick('hour')) * 60 + Number(pick('minute'));
  const toMin = (t) => {
    const [h, m] = String(t).split(':').map(Number);
    return h * 60 + m;
  };

  const { rows } = await pool.query(
    `SELECT pl.id, pl.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
            to_char(pl.start_time, 'HH24:MI') AS start_time,
            to_char(pl.end_time, 'HH24:MI') AS end_time
       FROM planning pl
       JOIN projects p ON p.id = pl.project_id
      WHERE pl.user_id = $1 AND pl.date = $2
      ORDER BY pl.start_time NULLS FIRST, pl.id`,
    [req.user.id, today]
  );

  let selected =
    rows.find(
      (r) =>
        !r.start_time ||
        (r.end_time && toMin(r.start_time) <= nowMinutes && nowMinutes < toMin(r.end_time))
    ) ||
    rows.find((r) => r.start_time && toMin(r.start_time) > nowMinutes) ||
    rows
      .filter((r) => r.end_time)
      .sort((a, b) => toMin(b.end_time) - toMin(a.end_time))[0] ||
    rows[rows.length - 1] ||
    null;

  res.json({
    date: today,
    project: selected
      ? {
          id: selected.project_id,
          name: selected.project_name,
          project_number: selected.project_number,
          color: selected.project_color,
          start_time: selected.start_time,
          end_time: selected.end_time,
        }
      : null,
  });
});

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
  // Mitarbeiter sehen den Zeitwert der Geräte nicht.
  const planning =
    req.user.role === 'mitarbeiter'
      ? rows.map((p) => ({ ...p, devices: (p.devices || []).map((d) => ({ ...d, hourly_rate: null })) }))
      : rows;

  // Genehmigte Abwesenheiten im Zeitraum (Anzeige + Konfliktprüfung in der Einsatzplanung);
  // Mitarbeiter sehen nur die eigenen.
  const absenceParams = [from, to];
  let absenceWhere = `a.date_from <= $2 AND a.date_to >= $1 AND a.status = 'genehmigt'`;
  if (req.user.role === 'mitarbeiter') {
    absenceParams.push(req.user.id);
    absenceWhere += ` AND a.user_id = $${absenceParams.length}`;
  }
  const absences = (
    await pool.query(
      `SELECT a.id, a.user_id, u.name AS user_name, a.type,
              to_char(a.date_from, 'YYYY-MM-DD') AS date_from, to_char(a.date_to, 'YYYY-MM-DD') AS date_to
         FROM absences a
         JOIN users u ON u.id = a.user_id
        WHERE ${absenceWhere}
        ORDER BY a.date_from, u.name`,
      absenceParams
    )
  ).rows;

  res.json({ planning, absences });
});

// ---------- Einsätze (einzelne Mitarbeiter, optional mit Geräten) ----------

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const body = req.body || {};
  const data = parsePlanBody(body);
  const device_ids = parseIntList(body.device_ids);

  const client = await pool.connect();
  let planId;
  try {
    await client.query('BEGIN');
    await assertProjectAndUsers(client, data.project_id, [data.user_id]);
    await assertDevicesExist(client, device_ids);
    await assertNoOverlap(client, data.user_id, data.date, data.start_time, data.end_time);

    const { rows } = await client.query(
      `INSERT INTO planning (project_id, user_id, date, start_time, end_time, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [data.project_id, data.user_id, data.date, data.start_time, data.end_time, data.note, req.user.id]
    );
    planId = rows[0].id;
    for (const deviceId of device_ids) {
      await client.query('INSERT INTO planning_devices (planning_id, device_id) VALUES ($1,$2)', [planId, deviceId]);
    }
    await linkProjectDevices(client, data.project_id, device_ids, req.user.id, data.date);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ plan: await fetchPlan(planId) });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT id, crew_id FROM planning WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Einsatz nicht gefunden.');
  if (existing.crew_id) throw new HttpError(409, 'Dieser Einsatz gehört zu einer Kolonne. Bitte bearbeite die Kolonne.');

  const body = req.body || {};
  const data = parsePlanBody(body);
  const device_ids = parseIntList(body.device_ids);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await assertProjectAndUsers(client, data.project_id, [data.user_id]);
    await assertDevicesExist(client, device_ids);
    await assertNoOverlap(client, data.user_id, data.date, data.start_time, data.end_time, { excludeId: id });

    await client.query(
      `UPDATE planning SET project_id=$1, user_id=$2, date=$3, start_time=$4, end_time=$5, note=$6 WHERE id=$7`,
      [data.project_id, data.user_id, data.date, data.start_time, data.end_time, data.note, id]
    );
    await client.query('DELETE FROM planning_devices WHERE planning_id = $1', [id]);
    for (const deviceId of device_ids) {
      await client.query('INSERT INTO planning_devices (planning_id, device_id) VALUES ($1,$2)', [id, deviceId]);
    }
    await linkProjectDevices(client, data.project_id, device_ids, req.user.id, data.date);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ plan: await fetchPlan(id) });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT id, crew_id FROM planning WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Einsatz nicht gefunden.');
  if (existing.crew_id) throw new HttpError(409, 'Dieser Einsatz gehört zu einer Kolonne. Bitte entferne die Kolonne.');
  await pool.query('DELETE FROM planning WHERE id = $1', [id]);
  res.json({ ok: true });
});

// ---------- Kolonnen (mehrere Mitarbeiter und Geräte gemeinsam) ----------

router.post('/crews', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parseCrewBody(req.body || {});
  const client = await pool.connect();
  let crewId;
  try {
    await client.query('BEGIN');
    await assertProjectAndUsers(client, data.project_id, data.user_ids);
    await assertDevicesExist(client, data.device_ids);

    const crewRes = await client.query(
      `INSERT INTO crews (name, project_id, date, start_time, end_time, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [data.name, data.project_id, data.date, data.start_time, data.end_time, data.note, req.user.id]
    );
    crewId = crewRes.rows[0].id;

    for (const userId of data.user_ids) {
      await assertNoOverlap(client, userId, data.date, data.start_time, data.end_time, { excludeCrewId: crewId });
      await client.query('INSERT INTO crew_members (crew_id, user_id) VALUES ($1,$2)', [crewId, userId]);
      await client.query(
        `INSERT INTO planning (project_id, user_id, date, start_time, end_time, note, crew_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [data.project_id, userId, data.date, data.start_time, data.end_time, data.note, crewId, req.user.id]
      );
    }
    for (const deviceId of data.device_ids) {
      await client.query('INSERT INTO crew_devices (crew_id, device_id) VALUES ($1,$2)', [crewId, deviceId]);
    }
    await linkProjectDevices(client, data.project_id, data.device_ids, req.user.id, data.date);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ crew_id: crewId });
});

router.put('/crews/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM crews WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Kolonne nicht gefunden.');

  const data = parseCrewBody(req.body || {});
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await assertProjectAndUsers(client, data.project_id, data.user_ids);
    await assertDevicesExist(client, data.device_ids);
    for (const userId of data.user_ids) {
      await assertNoOverlap(client, userId, data.date, data.start_time, data.end_time, { excludeCrewId: id });
    }

    await client.query(
      `UPDATE crews SET name=$1, project_id=$2, date=$3, start_time=$4, end_time=$5, note=$6 WHERE id=$7`,
      [data.name, data.project_id, data.date, data.start_time, data.end_time, data.note, id]
    );

    await client.query('DELETE FROM crew_members WHERE crew_id = $1', [id]);
    for (const userId of data.user_ids) {
      await client.query('INSERT INTO crew_members (crew_id, user_id) VALUES ($1,$2)', [id, userId]);
    }
    await client.query('DELETE FROM crew_devices WHERE crew_id = $1', [id]);
    for (const deviceId of data.device_ids) {
      await client.query('INSERT INTO crew_devices (crew_id, device_id) VALUES ($1,$2)', [id, deviceId]);
    }

    // Einsätze der Kolonne neu aufbauen (Mitglieder können hinzukommen/entfallen)
    await client.query('DELETE FROM planning WHERE crew_id = $1', [id]);
    for (const userId of data.user_ids) {
      await client.query(
        `INSERT INTO planning (project_id, user_id, date, start_time, end_time, note, crew_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [data.project_id, userId, data.date, data.start_time, data.end_time, data.note, id, req.user.id]
      );
    }
    await linkProjectDevices(client, data.project_id, data.device_ids, req.user.id, data.date);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ crew_id: id });
});

router.delete('/crews/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('DELETE FROM crews WHERE id = $1 RETURNING id', [id]);
  if (!rows[0]) throw new HttpError(404, 'Kolonne nicht gefunden.');
  res.json({ ok: true });
});

export default router;
