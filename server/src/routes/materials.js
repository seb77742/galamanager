import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { decodeProjectDocumentBase64 } from '../imageUtils.js';
import { saveDeliveryNotePdf } from '../deliveryNotePdf.js';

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
         dn.mime_type AS delivery_note_mime_type,
         CASE
           WHEN dn.id IS NULL THEN NULL
           WHEN dn.is_stock THEN 'stock'
           WHEN dn.mime_type = 'application/pdf' THEN 'pdf'
           WHEN dn.mime_type IN ('image/jpeg', 'image/png', 'image/webp') THEN 'image'
           ELSE 'file'
         END AS delivery_note_kind
    FROM materials m
    JOIN projects p ON p.id = m.project_id
    LEFT JOIN LATERAL (
      SELECT d.id, d.filename, d.mime_type, d.created_at, d.is_stock FROM delivery_notes d
       WHERE d.material_id = m.id
          OR EXISTS (
            SELECT 1 FROM delivery_note_items i
             WHERE i.delivery_note_id = d.id AND i.material_id = m.id
          )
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

// Optionale Lieferschein-Datei (für Art „Lieferant“) aus dem Request lesen:
// PDF, Bilder (JPG/PNG/WebP), Word, Excel, PowerPoint oder DWG – wie in der Bauakte, max. 15 MB.
const NOTE_MIME_EXT = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'image/vnd.dwg': 'dwg',
};

function parseDeliveryNote(body) {
  const dn = body && typeof body.delivery_note === 'object' ? body.delivery_note : null;
  if (!dn || (!dn.data_base64 && !dn.data)) return null;
  const filenameInput = clean(dn.filename);
  const { buf, mime } = decodeProjectDocumentBase64(dn.data_base64 || dn.data, filenameInput);
  const filename = (filenameInput || `lieferschein.${NOTE_MIME_EXT[mime] || 'bin'}`).slice(0, 200);
  return { buf, mime, filename };
}

async function insertDeliveryNote(client, { projectId, materialId, materialName, file, userId }) {
  await client.query(
    `INSERT INTO delivery_notes (project_id, material_id, title, note, filename, mime_type, size_bytes, data, created_by)
     VALUES ($1,$2,$3,NULL,$4,$5,$6,$7,$8)`,
    [projectId, materialId, `Lieferschein – ${materialName}`, file.filename, file.mime, file.buf.length, file.buf, userId]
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

/**
 * Bestandsseite einer Materialposition für einen Lieferschein (PDF, aus Lager):
 * - „vom_lager“: passenden Lagerartikel suchen und Menge abbuchen (fehlt er → 400, zu wenig → 409);
 *   der Lagerartikel wird am Material vermerkt.
 * - „zum_lager“: Bestand wurde bei der Materialbuchung bereits erhöht – keine weitere Bestandsänderung.
 * Gibt die Position für delivery_note_items zurück.
 */
async function prepareMaterialNoteItem(client, material) {
  let noteStockItemId = null;
  if (material.origin === 'vom_lager') {
    // Passenden Lagerartikel suchen und Menge abbuchen
    const stockItemId = await findStockItem(client, { name: material.name, unit: material.unit }, material.stock_item_id || null);
    if (!stockItemId) {
      throw new HttpError(
        400,
        `Kein passender Lagerartikel für „${material.name}“ (${material.unit}) gefunden. Bitte den Artikel im Lagermaterial anlegen oder die Lieferschein-Erstellung abwählen.`
      );
    }
    const upd = await client.query(
      'UPDATE stock_items SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING id',
      [material.quantity, stockItemId]
    );
    if (!upd.rows[0]) {
      const cur = await client.query('SELECT name, unit, stock FROM stock_items WHERE id = $1', [stockItemId]);
      const s = cur.rows[0];
      throw new HttpError(
        409,
        `Nicht genügend Bestand für „${s.name}“: verfügbar ${s.stock} ${s.unit}, angefordert ${material.quantity} ${material.unit}.`
      );
    }
    await client.query('UPDATE materials SET stock_item_id = $1 WHERE id = $2', [stockItemId, material.id]);
    noteStockItemId = stockItemId;
  }
  // „Zum Lager“: kein stock_item_id an der Lieferscheinposition – der Bestand wurde bereits bei der
  // Materialbuchung erhöht; ein späteres Löschen des Lieferscheins darf den Bestand nicht erneut verändern.
  return {
    material_id: material.id,
    stock_item_id: noteStockItemId,
    name: material.name,
    quantity: material.quantity,
    unit: material.unit,
  };
}

/**
 * Legt einen Lieferschein (PDF, aus Lager) mit den Positionen der übergebenen Materialien an
 * und verknüpft ihn mit dem Projekt sowie über delivery_note_items.material_id mit den Materialien.
 */
async function createMaterialDeliveryNote(client, { project, materials, title, recipient, note, userId, bookedOn }) {
  const items = [];
  for (const material of materials) {
    items.push(await prepareMaterialNoteItem(client, material));
  }
  let defaultTitle = `Lieferschein – ${materials[0].name}`;
  if (materials.length > 1) {
    const dateLabel = bookedOn ? bookedOn.split('-').reverse().join('.') : '';
    defaultTitle = dateLabel ? `Lieferschein – ${dateLabel}` : `Lieferschein – ${materials.length} Materialien`;
  }
  const finalTitle = (title || defaultTitle).slice(0, 200);
  const finalRecipient =
    recipient || [project.client, project.address].filter(Boolean).join('\n');
  const noteIns = await client.query(
    `INSERT INTO delivery_notes (project_id, material_id, title, recipient, note, created_by, is_stock)
     VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id`,
    [project.id, materials.length === 1 ? materials[0].id : null, finalTitle, finalRecipient || null, note || null, userId]
  );
  const noteId = noteIns.rows[0].id;
  let order = 0;
  for (const it of items) {
    order += 1;
    await client.query(
      `INSERT INTO delivery_note_items (delivery_note_id, material_id, stock_item_id, name, quantity, unit, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [noteId, it.material_id, it.stock_item_id, it.name, it.quantity, it.unit, order]
    );
  }
  // PDF direkt erzeugen und als Datei am Lieferschein hinterlegen (Bauakte)
  await saveDeliveryNotePdf(client, noteId, project);
  return noteId;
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
  const proj = await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [
    data.project_id,
  ]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const noteFile = parseDeliveryNote(body);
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
      await createMaterialDeliveryNote(client, {
        project: proj.rows[0],
        materials: [
          {
            id: materialId,
            name: data.name,
            quantity: data.quantity,
            unit: data.unit,
            origin: data.origin,
            stock_item_id: stockId,
          },
        ],
        note: data.note,
        userId: req.user.id,
      });
    }
    if (noteFile) {
      await insertDeliveryNote(client, {
        projectId: data.project_id,
        materialId,
        materialName: data.name,
        file: noteFile,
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

// Lieferschein (PDF, aus Lager) für mehrere Materialien desselben Tages erstellen – alle Rollen.
// Die Materialien müssen zum Projekt gehören, vom Typ „vom_lager“ oder „zum_lager“ sein, am selben Tag
// verbucht sein und dürfen noch keinen Lieferschein haben. Der Lieferschein erscheint zusätzlich in der Bauakte.
router.post('/delivery-note', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const rawIds = Array.isArray(body.material_ids) ? body.material_ids : [];
  const materialIds = [
    ...new Set(rawIds.map((x) => Number(x)).filter((n) => Number.isInteger(n) && n > 0)),
  ];
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (materialIds.length === 0) throw new HttpError(400, 'Bitte mindestens ein Material auswählen.');
  const proj = await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');
  const project = proj.rows[0];

  const client = await pool.connect();
  let noteId = null;
  try {
    await client.query('BEGIN');
    const matsRes = await client.query(
      `SELECT id, name, quantity, unit, origin, stock_item_id,
              to_char((created_at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS booked_on
         FROM materials
        WHERE id = ANY($1::int[]) AND project_id = $2
        ORDER BY id`,
      [materialIds, projectId]
    );
    const mats = matsRes.rows;
    if (mats.length !== materialIds.length) {
      throw new HttpError(400, 'Mindestens ein ausgewähltes Material wurde nicht gefunden.');
    }
    const ineligible = mats.find((m) => m.origin !== 'vom_lager' && m.origin !== 'zum_lager');
    if (ineligible) {
      throw new HttpError(
        400,
        `Für „${ineligible.name}“ kann kein Lieferschein aus dem Lager erstellt werden (nur „Vom Lager“ oder „Zum Lager“).`
      );
    }
    const days = [...new Set(mats.map((m) => m.booked_on))];
    if (days.length > 1) {
      throw new HttpError(400, 'Es können nur Materialien vom selben Tag zu einem Lieferschein zusammengefasst werden.');
    }
    const linked = await client.query(
      `SELECT m.name FROM materials m
        WHERE m.id = ANY($1::int[])
          AND (EXISTS (SELECT 1 FROM delivery_notes d WHERE d.material_id = m.id)
               OR EXISTS (SELECT 1 FROM delivery_note_items i WHERE i.material_id = m.id))
        ORDER BY m.id LIMIT 1`,
      [materialIds]
    );
    if (linked.rows[0]) {
      throw new HttpError(409, `Für „${linked.rows[0].name}“ existiert bereits ein Lieferschein.`);
    }
    noteId = await createMaterialDeliveryNote(client, {
      project,
      materials: mats,
      title: clean(body.title),
      recipient: clean(body.recipient),
      note: clean(body.note),
      userId: req.user.id,
      bookedOn: days[0],
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ note_id: noteId });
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
  const noteFile = parseDeliveryNote(body);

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

    if (noteFile) {
      // Eine neue Lieferschein-Datei ersetzt die Zuordnung bisheriger Lieferscheine (die Dokumente bleiben in der Projektliste)
      await client.query('UPDATE delivery_notes SET material_id = NULL WHERE material_id = $1', [id]);
      await insertDeliveryNote(client, {
        projectId: data.project_id,
        materialId: id,
        materialName: data.name,
        file: noteFile,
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
