import { Router } from 'express';
import { pool, isoDate } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const KINDS = ['geraet', 'kleingeraet'];
const MAINT_KINDS = ['wartung', 'pruefung', 'reparatur', 'sonstiges'];
const PLANNER = requireRole('admin', 'bauleiter');
const DEVICE_COLUMNS =
  'id, name, kind, hourly_rate, serial_number, note, inspection_due, inspection_interval_months, maintenance_due, maintenance_interval_months, reminder_days, created_at';

function parseDateField(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const s = String(value).trim();
  if (!isValidDate(s)) throw new HttpError(400, `${label} muss ein gültiges Datum sein (JJJJ-MM-TT).`);
  return s;
}

function parseMonths(value, label) {
  if (value === undefined || value === null || String(value).trim() === '') return null;
  const n = Number(String(value).trim().replace(',', '.'));
  if (!Number.isInteger(n) || n < 1 || n > 120) {
    throw new HttpError(400, `${label} muss eine ganze Zahl zwischen 1 und 120 Monaten sein.`);
  }
  return n;
}

function parseReminderDays(value) {
  if (value === undefined || value === null || String(value).trim() === '') return 30;
  const n = Number(String(value).trim());
  if (!Number.isInteger(n) || n < 0 || n > 365) {
    throw new HttpError(400, 'Der Erinnerungsvorlauf muss eine ganze Zahl zwischen 0 und 365 Tagen sein.');
  }
  return n;
}

function parseDeviceBody(body) {
  const name = clean(body.name);
  const kind = clean(body.kind) || 'geraet';
  const note = clean(body.note);
  const serial_number = clean(body.serial_number);

  if (!name) throw new HttpError(400, 'Bitte eine Gerätebezeichnung angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Gerätebezeichnung ist zu lang.');
  if (serial_number && serial_number.length > 100) throw new HttpError(400, 'Die Seriennummer ist zu lang.');
  if (!KINDS.includes(kind)) throw new HttpError(400, 'Bitte die Art wählen (Gerät oder Kleingerät).');

  // Kleingeräte werden pauschal erfasst – ohne Zeitwert.
  let hourly_rate = null;
  if (kind === 'geraet' && body.hourly_rate !== undefined && body.hourly_rate !== null && body.hourly_rate !== '') {
    const rate = Number(body.hourly_rate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100000) {
      throw new HttpError(400, 'Der Zeitwert muss 0 oder größer sein.');
    }
    hourly_rate = round2(rate);
  }

  return {
    name,
    kind,
    hourly_rate,
    serial_number,
    note,
    inspection_due: parseDateField(body.inspection_due, 'Die nächste Prüfung'),
    inspection_interval_months: parseMonths(body.inspection_interval_months, 'Das Prüfintervall'),
    maintenance_due: parseDateField(body.maintenance_due, 'Die nächste Wartung'),
    maintenance_interval_months: parseMonths(body.maintenance_interval_months, 'Das Wartungsintervall'),
    reminder_days: parseReminderDays(body.reminder_days),
  };
}

// Datum um Monate verschieben (Tagesdatum wird auf Monatsende begrenzt), Ergebnis als YYYY-MM-DD
function addMonths(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

// Geräteliste der Firma – alle angemeldeten Rollen dürfen lesen
router.get('/', async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.kind) {
    const kind = String(req.query.kind);
    if (!KINDS.includes(kind)) throw new HttpError(400, 'Ungültige Geräteart.');
    params.push(kind);
    where.push(`kind = $${params.length}`);
  }
  // Mitarbeiter sehen den Zeitwert (Stundensatz) nicht – das Backend liefert ihn für sie nicht mit.
  const cols =
    req.user.role === 'mitarbeiter'
      ? 'id, name, kind, NULL::numeric AS hourly_rate, serial_number, note, inspection_due, inspection_interval_months, maintenance_due, maintenance_interval_months, reminder_days, created_at'
      : DEVICE_COLUMNS;
  const { rows } = await pool.query(
    `SELECT ${cols} FROM devices ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY CASE kind WHEN 'geraet' THEN 0 ELSE 1 END, name, id`,
    params
  );
  res.json({ devices: rows });
});

router.post('/', PLANNER, async (req, res) => {
  const data = parseDeviceBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO devices (
       name, kind, hourly_rate, serial_number, note, inspection_due, inspection_interval_months,
       maintenance_due, maintenance_interval_months, reminder_days, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING ${DEVICE_COLUMNS}`,
    [
      data.name,
      data.kind,
      data.hourly_rate,
      data.serial_number,
      data.note,
      data.inspection_due,
      data.inspection_interval_months,
      data.maintenance_due,
      data.maintenance_interval_months,
      data.reminder_days,
      req.user.id,
    ]
  );
  res.status(201).json({ device: rows[0] });
});

// Preis / Zeitwert (Stundensatz) direkt in der Zeile ändern (Projektseite, nur Admin/Bauleiter);
// leer/null entfernt den Zeitwert. Kleingeräte werden pauschal erfasst und haben keinen Zeitwert.
router.put('/:id/hourly-rate', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT id, kind FROM devices WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Gerät nicht gefunden.');
  if (existing.kind !== 'geraet') {
    throw new HttpError(400, 'Kleingeräte werden pauschal erfasst – ein Preis/Zeitwert ist nur für Geräte möglich.');
  }

  const raw = req.body?.hourly_rate;
  let hourly_rate = null;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const n = Number(String(raw).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100000) {
      throw new HttpError(400, 'Der Zeitwert muss 0 oder größer sein.');
    }
    hourly_rate = round2(n);
  }

  const { rows } = await pool.query(
    `UPDATE devices SET hourly_rate = $1 WHERE id = $2 RETURNING ${DEVICE_COLUMNS}`,
    [hourly_rate, id]
  );
  res.json({ device: rows[0] });
});

router.put('/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM devices WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Gerät nicht gefunden.');

  const data = parseDeviceBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE devices SET
       name=$1, kind=$2, hourly_rate=$3, serial_number=$4, note=$5,
       inspection_due=$6, inspection_interval_months=$7,
       maintenance_due=$8, maintenance_interval_months=$9, reminder_days=$10
     WHERE id=$11 RETURNING ${DEVICE_COLUMNS}`,
    [
      data.name,
      data.kind,
      data.hourly_rate,
      data.serial_number,
      data.note,
      data.inspection_due,
      data.inspection_interval_months,
      data.maintenance_due,
      data.maintenance_interval_months,
      data.reminder_days,
      id,
    ]
  );
  res.json({ device: rows[0] });
});

// Wartungs-/Prüfprotokoll eines Geräts
router.get('/:id/maintenance', async (req, res) => {
  const id = Number(req.params.id);
  const device = await pool.query('SELECT id FROM devices WHERE id = $1', [id]);
  if (!device.rows[0]) throw new HttpError(404, 'Gerät nicht gefunden.');
  const { rows } = await pool.query(
    `SELECT m.id, m.device_id, m.kind, m.performed_on, m.next_due, m.cost, m.note, m.created_at,
            m.created_by, u.name AS created_by_name
       FROM device_maintenance m
       LEFT JOIN users u ON u.id = m.created_by
      WHERE m.device_id = $1
      ORDER BY m.performed_on DESC, m.id DESC`,
    [id]
  );
  res.json({ entries: rows });
});

// Wartung/Prüfung/Reparatur erfassen und nächste Fälligkeit fortschreiben
router.post('/:id/maintenance', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const device = (await pool.query('SELECT id, inspection_interval_months, maintenance_interval_months FROM devices WHERE id = $1', [id]))
    .rows[0];
  if (!device) throw new HttpError(404, 'Gerät nicht gefunden.');

  const body = req.body || {};
  const kind = clean(body.kind) || 'wartung';
  if (!MAINT_KINDS.includes(kind)) throw new HttpError(400, 'Bitte die Art der Maßnahme wählen.');

  const performed_on = parseDateField(body.performed_on, 'Das Datum der Maßnahme') || isoDate(new Date());
  const next_due = parseDateField(body.next_due, 'Die nächste Fälligkeit');

  let cost = null;
  if (body.cost !== undefined && body.cost !== null && String(body.cost).trim() !== '') {
    const n = Number(String(body.cost).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 1000000) throw new HttpError(400, 'Die Kosten müssen 0 oder größer sein.');
    cost = round2(n);
  }
  const note = clean(body.note);
  if (note && note.length > 1000) throw new HttpError(400, 'Die Notiz ist zu lang.');

  const effectiveNext =
    next_due ||
    (kind === 'pruefung' && device.inspection_interval_months
      ? addMonths(performed_on, device.inspection_interval_months)
      : kind === 'wartung' && device.maintenance_interval_months
        ? addMonths(performed_on, device.maintenance_interval_months)
        : null);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const entryRes = await client.query(
      `INSERT INTO device_maintenance (device_id, kind, performed_on, next_due, cost, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, device_id, kind, performed_on, next_due, cost, note, created_at, created_by`,
      [id, kind, performed_on, effectiveNext, cost, note, req.user.id]
    );
    let updated;
    if (kind === 'pruefung' && effectiveNext) {
      updated = await client.query(
        `UPDATE devices SET inspection_due = $1 WHERE id = $2 RETURNING ${DEVICE_COLUMNS}`,
        [effectiveNext, id]
      );
    } else if (kind === 'wartung' && effectiveNext) {
      updated = await client.query(
        `UPDATE devices SET maintenance_due = $1 WHERE id = $2 RETURNING ${DEVICE_COLUMNS}`,
        [effectiveNext, id]
      );
    } else {
      updated = await client.query(`SELECT ${DEVICE_COLUMNS} FROM devices WHERE id = $1`, [id]);
    }
    await client.query('COMMIT');
    res.status(201).json({ entry: entryRes.rows[0], device: updated.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});

router.delete('/:id/maintenance/:entryId', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const entryId = Number(req.params.entryId);
  const { rowCount } = await pool.query('DELETE FROM device_maintenance WHERE id = $1 AND device_id = $2', [
    entryId,
    id,
  ]);
  if (!rowCount) throw new HttpError(404, 'Eintrag nicht gefunden.');
  res.json({ ok: true });
});

router.delete('/:id', PLANNER, async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM devices WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Gerät nicht gefunden.');
  res.json({ ok: true });
});

export default router;
