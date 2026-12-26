import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { decodeImageBase64 } from '../imageUtils.js';

const router = Router();
router.use(requireAuth);

// Art/Herkunft des Materials:
// - vom_lager:  Material kommt aus dem eigenen Lager
// - zum_lager:  Material geht ins Lager (z. B. zur Entsorgung)
// - lieferant:  Material wurde von einem Lieferanten direkt vor Ort angeliefert (mit Lieferschein)
export const MATERIAL_ORIGINS = ['vom_lager', 'zum_lager', 'lieferant'];

const MATERIAL_SELECT = `
  SELECT m.id, m.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
         m.name, m.quantity, m.unit, m.origin, m.note, m.created_at,
         dn.id AS delivery_note_id, dn.filename AS delivery_note_filename, dn.created_at AS delivery_note_created_at
    FROM materials m
    JOIN projects p ON p.id = m.project_id
    LEFT JOIN LATERAL (
      SELECT d.id, d.filename, d.created_at FROM delivery_notes d
       WHERE d.material_id = m.id AND d.data IS NOT NULL
       ORDER BY d.id DESC LIMIT 1
    ) dn ON true
`;

function parseMaterialBody(body) {
  const project_id = Number(body.project_id);
  const name = clean(body.name);
  const quantity = Number(body.quantity);
  const unit = clean(body.unit);
  const origin = clean(body.origin) || 'vom_lager';
  const note = clean(body.note);

  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!name) throw new HttpError(400, 'Bitte eine Materialbezeichnung angeben.');
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
    throw new HttpError(400, 'Die Menge muss größer als 0 sein.');
  }
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  if (!MATERIAL_ORIGINS.includes(origin)) {
    throw new HttpError(400, 'Bitte die Art wählen (vom Lager, zum Lager oder Lieferant).');
  }
  return { project_id, name, quantity: round2(quantity), unit, origin, note };
}

// Optionales Lieferschein-Bild (für Art „Lieferant“) aus dem Request lesen
function parseDeliveryNote(body) {
  const dn = body && typeof body.delivery_note === 'object' ? body.delivery_note : null;
  if (!dn || (!dn.data_base64 && !dn.data)) return null;
  const { buf, mime } = decodeImageBase64(dn.data_base64 || dn.data);
  const filename = (clean(dn.filename) || 'lieferschein').slice(0, 200);
  return { buf, mime, filename };
}

async function insertDeliveryNote(client, { projectId, materialId, materialName, image, userId }) {
  await client.query(
    `INSERT INTO delivery_notes (project_id, material_id, title, note, filename, mime_type, size_bytes, data, created_by)
     VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8)`,
    [projectId, materialId, `Lieferschein – ${materialName}`, image.filename, image.mime, image.buf.length, image.buf, userId]
  );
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
  const body = req.body || {};
  const data = parseMaterialBody(body);
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const image = parseDeliveryNote(body);

  const client = await pool.connect();
  let materialId = null;
  try {
    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO materials (project_id, name, quantity, unit, origin, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [data.project_id, data.name, data.quantity, data.unit, data.origin, data.note, req.user.id]
    );
    materialId = ins.rows[0].id;
    if (image) {
      await insertDeliveryNote(client, {
        projectId: data.project_id,
        materialId,
        materialName: data.name,
        image,
        userId: req.user.id,
      });
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const created = await pool.query(`${MATERIAL_SELECT} WHERE m.id = $1`, [materialId]);
  res.status(201).json({ material: created.rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM materials WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Material nicht gefunden.');

  const body = req.body || {};
  const data = parseMaterialBody(body);
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const image = parseDeliveryNote(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE materials SET project_id=$1, name=$2, quantity=$3, unit=$4, origin=$5, note=$6 WHERE id=$7`,
      [data.project_id, data.name, data.quantity, data.unit, data.origin, data.note, id]
    );
    if (image) {
      // Ein neues Lieferschein-Bild ersetzt die Zuordnung bisheriger Lieferscheine (die Dokumente bleiben in der Projektliste)
      await client.query('UPDATE delivery_notes SET material_id = NULL WHERE material_id = $1', [id]);
      await insertDeliveryNote(client, {
        projectId: data.project_id,
        materialId: id,
        materialName: data.name,
        image,
        userId: req.user.id,
      });
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const updated = await pool.query(`${MATERIAL_SELECT} WHERE m.id = $1`, [id]);
  res.json({ material: updated.rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM materials WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Material nicht gefunden.');
  res.json({ ok: true });
});

export default router;
