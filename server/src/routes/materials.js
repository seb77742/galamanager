import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { decodeImageBase64 } from '../imageUtils.js';

const router = Router();
router.use(requireAuth);

// Art/Herkunft des Materials:
// - vom_lager:  Material kommt aus dem eigenen Lager
// - zum_lager:  Material geht ins Lager (z. B. zur Entsorgung) → wird dem Lagermaterial zugerechnet
// - lieferant:  Material wurde von einem Lieferanten direkt vor Ort angeliefert (mit Lieferschein)
const MATERIAL_ORIGINS = ['vom_lager', 'zum_lager', 'lieferant'];

const MATERIAL_SELECT = `
  SELECT m.id, m.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
         m.name, m.quantity, m.unit, m.origin, m.rapport, m.note, m.price, m.created_at,
         dn.id AS delivery_note_id, dn.filename AS delivery_note_filename, dn.created_at AS delivery_note_created_at,
         CASE WHEN dn.id IS NULL THEN NULL WHEN dn.is_stock THEN 'stock' ELSE 'image' END AS delivery_note_kind
    FROM materials m
    JOIN projects p ON p.id = m.project_id
    LEFT JOIN LATERAL (
      SELECT d.id, d.filename, d.created_at, (d.data IS NULL) AS is_stock FROM delivery_notes d
       WHERE d.material_id = m.id
       ORDER BY d.id DESC LIMIT 1
    ) dn ON true
`;

// Mitarbeiter sehen keine Preise – das Backend liefert den Preis für sie nicht mit.
function materialSelectFor(user) {
  return user && user.role === 'mitarbeiter' ? MATERIAL_SELECT.replace('m.price', 'NULL::numeric AS price') : MATERIAL_SELECT;
}

function parseMaterialBody(body) {
  const project_id = Number(body.project_id);
  const name = clean(body.name);
  const quantity = Number(body.quantity);
  const unit = clean(body.unit);
  const origin = clean(body.origin) || 'vom_lager';
  const note = clean(body.note);
  let price = null;
  if (body.price !== undefined && body.price !== null && String(body.price).trim() !== '') {
    const n = Number(String(body.price).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100000000) {
      throw new HttpError(400, 'Der Preis muss 0 oder größer sein.');
    }
    price = Math.round(n * 10000) / 10000;
  }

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
  return { project_id, name, quantity: round2(quantity), unit, origin, note, price };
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

/** Passenden Lagerartikel finden: bevorzugt die bisher verknüpfte ID (wenn Name/Einheit gleich), sonst gleicher Name + Einheit. */
async function findStockItem(client, data, preferStockItemId = null) {
  if (preferStockItemId) {
    const pre = await client.query(
      'SELECT id FROM stock_items WHERE id = $1 AND lower(name) = lower($2) AND unit = $3',
      [preferStockItemId, data.name, data.unit]
    );
    if (pre.rows[0]) return pre.rows[0].id;
  }
  const found = await client.query(
    'SELECT id FROM stock_items WHERE lower(name) = lower($1) AND unit = $2 ORDER BY id LIMIT 1',
    [data.name, data.unit]
  );
  return found.rows[0]?.id || null;
}

/** Lagermaterial um eine Menge erhöhen; legt den Artikel bei Bedarf neu an. Gibt die Lagerartikel-ID zurück. */
async function addToStock(client, data, stockItemId = null) {
  let stockId = stockItemId || (await findStockItem(client, data, null));
  if (stockId) {
    await client.query('UPDATE stock_items SET stock = stock + $1 WHERE id = $2', [data.quantity, stockId]);
    return stockId;
  }
  const ins = await client.query(
    'INSERT INTO stock_items (name, unit, stock, note) VALUES ($1,$2,$3,$4) RETURNING id',
    [data.name, data.unit, data.quantity, data.note]
  );
  return ins.rows[0].id;
}

/** Zuvor zugerechnete Lagermenge wieder abziehen (nie unter 0). */
async function removeFromStock(client, stockItemId, quantity) {
  if (!stockItemId) return;
  await client.query('UPDATE stock_items SET stock = GREATEST(0, stock - $1) WHERE id = $2', [quantity, stockItemId]);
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
    `${materialSelectFor(req.user)} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.name, m.name, m.id`,
    params
  );
  res.json({ materials: rows });
});

// Material für ein Projekt verbuchen – alle angemeldeten Rollen (Preise nur Admin/Bauleiter);
// dasselbe Material kann mehrfach (z. B. an verschiedenen Tagen) verbucht werden.
// Optional `create_delivery_note: true` bei „vom_lager“/„zum_lager“: legt zusätzlich einen
// Lieferschein (PDF, aus Lager) mit dieser Materialposition an (bei „vom_lager“ wird die Menge
// vom passenden Lagerartikel abgebucht, bei „zum_lager“ erhöht die Materialbuchung den Bestand).
router.post('/', async (req, res) => {
  const body = req.body || {};
  const data = parseMaterialBody(req.user.role === 'mitarbeiter' ? { ...body, price: undefined } : body);
  const proj = await pool.query('SELECT id, client, address FROM projects WHERE id = $1', [data.project_id]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const image = parseDeliveryNote(body);
  const createDeliveryNote = [true, 'true', 1, '1'].includes(body.create_delivery_note);
  const withNote = createDeliveryNote && (data.origin === 'vom_lager' || data.origin === 'zum_lager');

  const client = await pool.connect();
  let materialId = null;
  try {
    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO materials (project_id, name, quantity, unit, origin, note, price, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [data.project_id, data.name, data.quantity, data.unit, data.origin, data.note, data.price, req.user.id]
    );
    materialId = ins.rows[0].id;
    let stockId = null;

    // Art „zum Lager“: dem Lagermaterial hinzufügen (Bestand aufstocken oder Artikel neu anlegen)
    if (data.origin === 'zum_lager') {
      stockId = await addToStock(client, data);
      await client.query('UPDATE materials SET stock_item_id = $1 WHERE id = $2', [stockId, materialId]);
    }

    if (withNote) {
      if (data.origin === 'vom_lager') {
        // Lieferschein aus dem Lager: passenden Lagerartikel suchen und Menge abbuchen
        stockId = await findStockItem(client, data, null);
        if (!stockId) {
          throw new HttpError(
            400,
            `Kein passender Lagerartikel für „${data.name}“ (${data.unit}) gefunden. Bitte den Artikel im Lagermaterial anlegen oder die Lieferschein-Erstellung abwählen.`
          );
        }
        const upd = await client.query(
          'UPDATE stock_items SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING id',
          [data.quantity, stockId]
        );
        if (!upd.rows[0]) {
          const cur = await client.query('SELECT name, unit, stock FROM stock_items WHERE id = $1', [stockId]);
          const s = cur.rows[0];
          throw new HttpError(
            409,
            `Nicht genügend Bestand für „${s.name}“: verfügbar ${s.stock} ${s.unit}, angefordert ${data.quantity} ${data.unit}.`
          );
        }
        await client.query('UPDATE materials SET stock_item_id = $1 WHERE id = $2', [stockId, materialId]);
      }
      // Lieferschein (PDF) mit genau dieser Materialposition anlegen und mit dem Material verknüpfen;
      // bei „Zum Lager“ wurde der Bestand bereits durch die Materialbuchung erhöht (kein weiterer Bestandseffekt).
      const recipient = [proj.rows[0].client, proj.rows[0].address].filter(Boolean).join('\n');
      const noteIns = await client.query(
        `INSERT INTO delivery_notes (project_id, material_id, title, recipient, note, created_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [
          data.project_id,
          materialId,
          `Lieferschein – ${data.name}`.slice(0, 200),
          recipient || null,
          data.note || null,
          req.user.id,
        ]
      );
      await client.query(
        `INSERT INTO delivery_note_items (delivery_note_id, stock_item_id, name, quantity, unit, sort_order)
         VALUES ($1,$2,$3,$4,$5,1)`,
        [noteIns.rows[0].id, stockId, data.name, data.quantity, data.unit]
      );
    }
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

  const created = await pool.query(`${materialSelectFor(req.user)} WHERE m.id = $1`, [materialId]);
  res.status(201).json({ material: created.rows[0] });
});

// Rapport-Kennzeichnung setzen/aufheben – alle angemeldeten Rollen (wie im Bautagebuch)
router.put('/:id/rapport', async (req, res) => {
  const id = Number(req.params.id);
  const body = req.body || {};
  const raw = body.rapport;
  if (![true, false, 'true', 'false', 1, 0].includes(raw)) {
    throw new HttpError(400, 'Bitte rapport (true/false) angeben.');
  }
  const rapport = raw === true || raw === 'true' || raw === 1;
  const upd = await pool.query('UPDATE materials SET rapport = $1 WHERE id = $2 RETURNING id', [rapport, id]);
  if (!upd.rows[0]) throw new HttpError(404, 'Material nicht gefunden.');
  const { rows } = await pool.query(`${materialSelectFor(req.user)} WHERE m.id = $1`, [id]);
  res.json({ material: rows[0] });
});

// Preis (netto je Einheit) direkt in der Zeile ändern (Projektseite, nur Admin/Bauleiter);
// leer/null entfernt den Preis. Lagerbuchungen bleiben unberührt.
router.put('/:id/price', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM materials WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Material nicht gefunden.');

  const raw = req.body?.price;
  let price = null;
  if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
    const n = Number(String(raw).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100000000) {
      throw new HttpError(400, 'Der Preis muss 0 oder größer sein.');
    }
    price = Math.round(n * 10000) / 10000;
  }

  await pool.query('UPDATE materials SET price = $1 WHERE id = $2', [price, id]);
  const { rows } = await pool.query(`${materialSelectFor(req.user)} WHERE m.id = $1`, [id]);
  res.json({ material: rows[0] });
});

// Material bearbeiten – alle angemeldeten Rollen (Preise nur Admin/Bauleiter: Mitarbeiter behalten den vorhandenen Preis)
router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (
    await pool.query('SELECT id, origin, quantity, stock_item_id, price FROM materials WHERE id = $1', [id])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Material nicht gefunden.');

  const body = req.body || {};
  const data = parseMaterialBody(req.user.role === 'mitarbeiter' ? { ...body, price: undefined } : body);
  if (req.user.role === 'mitarbeiter') {
    data.price = existing.price === null ? null : Number(existing.price);
  }
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [data.project_id]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const image = parseDeliveryNote(body);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const oldStockItemId = existing.origin === 'zum_lager' ? existing.stock_item_id : null;
    let stockItemId = null;

    if (data.origin === 'zum_lager') {
      const target = await findStockItem(client, data, oldStockItemId);
      if (oldStockItemId && target === oldStockItemId) {
        // Gleicher Lagerartikel: nur die Differenz buchen
        const delta = round2(data.quantity - existing.quantity);
        if (delta > 0) await client.query('UPDATE stock_items SET stock = stock + $1 WHERE id = $2', [delta, target]);
        else if (delta < 0) await removeFromStock(client, target, -delta);
        stockItemId = target;
      } else {
        if (oldStockItemId) await removeFromStock(client, oldStockItemId, existing.quantity);
        stockItemId = await addToStock(client, data, target);
      }
    } else if (oldStockItemId) {
      // Nicht mehr „zum Lager“: bisherige Zurechnung zurücknehmen
      await removeFromStock(client, oldStockItemId, existing.quantity);
    }

    await client.query(
      `UPDATE materials SET project_id=$1, name=$2, quantity=$3, unit=$4, origin=$5, note=$6, price=$7, stock_item_id=$8 WHERE id=$9`,
      [data.project_id, data.name, data.quantity, data.unit, data.origin, data.note, data.price, stockItemId, id]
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

  const updated = await pool.query(`${materialSelectFor(req.user)} WHERE m.id = $1`, [id]);
  res.json({ material: updated.rows[0] });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (
    await pool.query('SELECT id, origin, quantity, stock_item_id FROM materials WHERE id = $1', [id])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Material nicht gefunden.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (existing.origin === 'zum_lager' && existing.stock_item_id) {
      await removeFromStock(client, existing.stock_item_id, existing.quantity);
    }
    await client.query('DELETE FROM materials WHERE id = $1', [id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true });
});

export default router;
