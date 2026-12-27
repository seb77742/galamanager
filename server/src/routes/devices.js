import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const KINDS = ['geraet', 'kleingeraet'];
const DEVICE_COLUMNS = 'id, name, kind, hourly_rate, note, created_at';

function parseDeviceBody(body) {
  const name = clean(body.name);
  const kind = clean(body.kind) || 'geraet';
  const note = clean(body.note);

  if (!name) throw new HttpError(400, 'Bitte eine Gerätebezeichnung angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Gerätebezeichnung ist zu lang.');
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

  return { name, kind, hourly_rate, note };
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
      ? 'id, name, kind, NULL::numeric AS hourly_rate, note, created_at'
      : DEVICE_COLUMNS;
  const { rows } = await pool.query(
    `SELECT ${cols} FROM devices ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY CASE kind WHEN 'geraet' THEN 0 ELSE 1 END, name, id`,
    params
  );
  res.json({ devices: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parseDeviceBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO devices (name, kind, hourly_rate, note, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING ${DEVICE_COLUMNS}`,
    [data.name, data.kind, data.hourly_rate, data.note, req.user.id]
  );
  res.status(201).json({ device: rows[0] });
});

// Preis / Zeitwert (Stundensatz) direkt in der Zeile ändern (Projektseite, nur Admin/Bauleiter);
// leer/null entfernt den Zeitwert. Kleingeräte werden pauschal erfasst und haben keinen Zeitwert.
router.put('/:id/hourly-rate', requireRole('admin', 'bauleiter'), async (req, res) => {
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

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM devices WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Gerät nicht gefunden.');

  const data = parseDeviceBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE devices SET name=$1, kind=$2, hourly_rate=$3, note=$4 WHERE id=$5 RETURNING ${DEVICE_COLUMNS}`,
    [data.name, data.kind, data.hourly_rate, data.note, id]
  );
  res.json({ device: rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM devices WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Gerät nicht gefunden.');
  res.json({ ok: true });
});

export default router;
