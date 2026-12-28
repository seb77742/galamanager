import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { sendDeliveryNotePdf, sendDeliveryNotePdfBuffer, saveDeliveryNotePdf } from '../deliveryNotePdf.js';
import { decodeProjectDocumentBase64 } from '../imageUtils.js';
import { fetchBestellungDetail } from '../bestellungen.js';

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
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

const router = Router();

router.use(requireAuth);

const NOTE_SELECT = `
  SELECT n.id, n.project_id, n.title, n.recipient, n.note, n.filename, n.mime_type, n.size_bytes, n.created_by,
         u.name AS created_by_name, n.created_at,
         CASE WHEN n.is_stock THEN 'stock' ELSE 'image' END AS kind,
         n.is_stock,
         n.bestellung_id, b.bestellnummer AS bestellung_nummer,
         n.check_status, n.check_note, n.checked_by, n.checked_at, n.check_result, cu.name AS checked_by_name,
         COALESCE((
           SELECT json_agg(json_build_object(
                    'id', i.id, 'stock_item_id', i.stock_item_id, 'name', i.name,
                    'quantity', i.quantity, 'unit', i.unit) ORDER BY i.sort_order, i.id)
             FROM delivery_note_items i WHERE i.delivery_note_id = n.id
         ), '[]'::json) AS items
    FROM delivery_notes n
    LEFT JOIN users u ON u.id = n.created_by
    LEFT JOIN kalkulation_bestellungen b ON b.id = n.bestellung_id
    LEFT JOIN users cu ON cu.id = n.checked_by
`;

// Mitarbeiter sehen keine Bestelldaten/Preise aus der Lieferscheinprüfung.
function noteSelectFor(user) {
  if (user && user.role === 'mitarbeiter') {
    return NOTE_SELECT.replace('n.bestellung_id, b.bestellnummer AS bestellung_nummer,', 'NULL::int AS bestellung_id, NULL::text AS bestellung_nummer,')
      .replace('n.check_result,', 'NULL::jsonb AS check_result,');
  }
  return NOTE_SELECT;
}

async function fetchNoteWithDb(id, user) {
  const { rows } = await pool.query(`${noteSelectFor(user)} WHERE n.id = $1`, [id]);
  return rows[0] || null;
}

// Lieferscheinliste eines Projekts (ohne Bilddaten)
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const { rows } = await pool.query(
    `${noteSelectFor(req.user)} WHERE n.project_id = $1 ORDER BY n.created_at DESC, n.id DESC`,
    [projectId]
  );
  res.json({ notes: rows });
});

// Datei eines hochgeladenen Lieferscheins: PDF/Bilder inline, Office/DWG als Download
async function sendUploadedNoteFile(req, res) {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT filename, mime_type, data, is_stock FROM delivery_notes WHERE id = $1', [id]);
  const note = rows[0];
  if (!note) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (!note.data) throw new HttpError(404, 'Dieser Lieferschein hat keine Datei (aus Lagermaterial erstellt).');
  const name = note.filename || 'lieferschein';
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  res.setHeader('Content-Type', note.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (note.mime_type === 'application/pdf') {
    res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  } else if (!IMAGE_MIMES.includes(note.mime_type)) {
    // Word, Excel, PowerPoint, DWG: zum Herunterladen ausliefern
    res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  res.send(note.data);
}

// Bild eines hochgeladenen Lieferscheins
router.get('/:id/image', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT mime_type, data, is_stock FROM delivery_notes WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (rows[0].is_stock || !rows[0].data) {
    throw new HttpError(404, 'Dieser Lieferschein hat kein Bild (aus Lagermaterial erstellt).');
  }
  res.setHeader('Content-Type', rows[0].mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(rows[0].data);
});

// Hochgeladene Lieferschein-Datei (Bild oder PDF) für die Anzeige
router.get('/:id/file', sendUploadedNoteFile);

// PDF eines aus Lagermaterial erstellten Lieferscheins – direkt (inline) im Browser öffnen;
// mit ?download=1 als Download. Gespeicherte PDF-Dateien werden direkt ausgeliefert, ältere
// Lieferscheine ohne Datei werden weiterhin aus ihren Positionen erzeugt.
router.get('/:id/pdf', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(`${NOTE_SELECT} WHERE n.id = $1`, [id]);
  const note = rows[0];
  if (!note) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (note.kind !== 'stock') throw new HttpError(400, 'Ein PDF gibt es nur für erstellte Lieferscheine aus dem Lager.');
  const inline = !['1', 'true', 'ja'].includes(String(req.query.download || '').toLowerCase());
  const file = (await pool.query('SELECT data FROM delivery_notes WHERE id = $1', [id])).rows[0];
  if (file?.data) {
    sendDeliveryNotePdfBuffer(res, file.data, note, { inline });
    return;
  }
  const proj = await pool.query('SELECT project_number, name, client, address FROM projects WHERE id = $1', [note.project_id]);
  await sendDeliveryNotePdf(res, note, proj.rows[0] || {}, { inline });
});

// Lieferschein-Datei hochladen (Base64) – alle angemeldeten Rollen; in der Kategorie „Lieferscheine“
// sind dieselben Dateitypen erlaubt wie in den übrigen Bauakte-Kategorien (PDF, JPG/PNG/WebP,
// Word/Excel/PowerPoint, DWG; Signaturprüfung).
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  const filenameInput = clean(body.filename);
  const { buf, mime } = decodeProjectDocumentBase64(body.data_base64, filenameInput);

  const title = clean(body.title);
  const note = clean(body.note);
  const filename = (filenameInput || `lieferschein.${NOTE_MIME_EXT[mime] || 'bin'}`).slice(0, 200);

  // Optionale Verknüpfung mit einer Bestellung / Preisvereinbarung des Projekts (nur Admin/Bauleiter)
  let bestellungId = null;
  if (body.bestellung_id !== undefined && body.bestellung_id !== null && String(body.bestellung_id).trim() !== '') {
    if (req.user.role === 'mitarbeiter') {
      throw new HttpError(403, 'Nur Admin/Bauleiter können einen Lieferschein einer Bestellung zuordnen.');
    }
    bestellungId = Number(body.bestellung_id);
    if (!Number.isInteger(bestellungId) || bestellungId <= 0) {
      throw new HttpError(400, 'Die ausgewählte Bestellung ist ungültig.');
    }
    const linked = await pool.query(
      `SELECT b.id FROM kalkulation_bestellungen b
         JOIN kalkulationen k ON k.id = b.kalkulation_id
        WHERE b.id = $1 AND k.project_id = $2`,
      [bestellungId, projectId]
    );
    if (!linked.rows[0]) throw new HttpError(400, 'Die Bestellung gehört nicht zu diesem Projekt.');
  }

  const { rows } = await pool.query(
    `INSERT INTO delivery_notes (project_id, title, note, filename, mime_type, size_bytes, data, created_by, bestellung_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
    [projectId, title, note, filename, mime, buf.length, buf, req.user.id, bestellungId]
  );
  const created = await fetchNoteWithDb(rows[0].id, req.user);
  res.status(201).json({ note: created });
});

// Wareneingang prüfen: Lieferschein mit der verknüpften Bestellung vergleichen (Menge/Preis) und als
// geprüft oder beanstandet kennzeichnen. status 'offen' setzt die Prüfung zurück (nur Admin/Bauleiter).
router.put('/:id/check', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const note = (
    await pool.query('SELECT id, project_id, bestellung_id, is_stock FROM delivery_notes WHERE id = $1', [id])
  ).rows[0];
  if (!note) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (note.is_stock) {
    throw new HttpError(400, 'Aus Lagermaterial erstellte Lieferscheine werden nicht geprüft.');
  }

  const b = req.body || {};
  const status = clean(b.status);
  if (!['offen', 'geprueft', 'beanstandet'].includes(status)) {
    throw new HttpError(400, 'Bitte einen gültigen Prüfstatus wählen (offen, geprueft oder beanstandet).');
  }
  if (status === 'offen') {
    await pool.query(
      `UPDATE delivery_notes
          SET check_status = 'offen', check_note = NULL, check_result = NULL, checked_by = NULL, checked_at = NULL
        WHERE id = $1`,
      [id]
    );
    return res.json({ note: await fetchNoteWithDb(id, req.user) });
  }

  const checkNote = clean(b.check_note);
  if (checkNote && checkNote.length > 2000) throw new HttpError(400, 'Die Prüfnotiz ist zu lang.');

  let result = null;
  if (note.bestellung_id) {
    const detail = await fetchBestellungDetail(note.bestellung_id);
    if (!detail) throw new HttpError(409, 'Die verknüpfte Bestellung existiert nicht mehr.');
    const rawItems = Array.isArray(b.items) ? b.items : [];
    const byId = new Map(detail.items.map((it) => [it.id, it]));
    const delivered = new Map();
    for (const raw of rawItems) {
      const itemId = Number(raw?.item_id);
      const ordered = byId.get(itemId);
      if (!ordered) throw new HttpError(400, 'Position gehört nicht zur verknüpften Bestellung.');
      let qty = ordered.quantity;
      if (raw.quantity_delivered !== undefined && raw.quantity_delivered !== null && String(raw.quantity_delivered).trim() !== '') {
        qty = Number(String(raw.quantity_delivered).trim().replace(',', '.'));
        if (!Number.isFinite(qty) || qty < 0 || qty > 100000000) {
          throw new HttpError(400, 'Die gelieferte Menge ist ungültig.');
        }
      }
      let price = ordered.unit_price;
      if (raw.price_delivered !== undefined && raw.price_delivered !== null && String(raw.price_delivered).trim() !== '') {
        price = Number(String(raw.price_delivered).trim().replace(',', '.'));
        if (!Number.isFinite(price) || price < 0 || price > 100000000) {
          throw new HttpError(400, 'Der gelieferte Preis ist ungültig.');
        }
      }
      delivered.set(itemId, { qty: Math.round(qty * 100) / 100, price: Math.round(price * 10000) / 10000 });
    }
    const items = detail.items.map((it) => {
      const d = delivered.get(it.id) || { qty: it.quantity, price: it.unit_price };
      const qtyDiff = Math.round((d.qty - it.quantity) * 100) / 100;
      const priceDiff = Math.round((d.price - it.unit_price) * 10000) / 10000;
      const deviation = Math.abs(qtyDiff) > 0.004 || Math.abs(priceDiff) > 0.00004;
      return {
        item_id: it.id,
        position_no: it.position_no,
        description: it.short_text || it.description || '',
        unit: it.unit,
        quantity_ordered: it.quantity,
        quantity_delivered: d.qty,
        price_ordered: it.unit_price,
        price_delivered: d.price,
        qty_diff: qtyDiff,
        price_diff: priceDiff,
        deviation,
      };
    });
    const deviations = items.filter((it) => it.deviation).length;
    if (status === 'geprueft' && deviations > 0) {
      throw new HttpError(400, 'Es gibt Abweichungen bei Menge oder Preis – bitte als „beanstandet“ speichern.');
    }
    result = { bestellung_nummer: detail.bestellnummer, items, deviations };
  }

  await pool.query(
    `UPDATE delivery_notes
        SET check_status = $1, check_note = $2, check_result = $3::jsonb, checked_by = $4, checked_at = now()
      WHERE id = $5`,
    [status, checkNote || null, result ? JSON.stringify(result) : null, req.user.id, id]
  );
  res.json({ note: await fetchNoteWithDb(id, req.user) });
});

// Lieferschein aus Lagermaterial erstellen – alle angemeldeten Rollen; bucht den Bestand ab
router.post('/stock', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [projectId]);
  const project = p.rows[0];
  if (!project) throw new HttpError(400, 'Projekt nicht gefunden.');

  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0) {
    throw new HttpError(400, 'Bitte mindestens eine Materialposition aus dem Lager auswählen.');
  }

  // Gleiche Lagermaterialien zusammenfassen
  const wanted = new Map();
  for (const it of rawItems) {
    const stockId = Number(it?.stock_item_id);
    const qty = Number(it?.quantity);
    if (!stockId) throw new HttpError(400, 'Bitte für jede Zeile ein Lagermaterial auswählen.');
    if (!Number.isFinite(qty) || qty <= 0) throw new HttpError(400, 'Bitte für jede Zeile eine Menge größer als 0 angeben.');
    wanted.set(stockId, round2((wanted.get(stockId) || 0) + qty));
  }

  const title = clean(body.title);
  const recipient = clean(body.recipient);
  const note = clean(body.note);

  const client = await pool.connect();
  let noteId = null;
  try {
    await client.query('BEGIN');
    const lines = [];
    for (const [stockId, qty] of wanted) {
      const upd = await client.query(
        `UPDATE stock_items SET stock = stock - $1 WHERE id = $2 AND stock >= $1 RETURNING id, name, unit`,
        [qty, stockId]
      );
      if (!upd.rows[0]) {
        const cur = await client.query('SELECT name, unit, stock FROM stock_items WHERE id = $1', [stockId]);
        await client.query('ROLLBACK');
        if (!cur.rows[0]) throw new HttpError(400, 'Lagermaterial nicht gefunden.');
        const s = cur.rows[0];
        throw new HttpError(
          409,
          `Nicht genügend Bestand für „${s.name}“: verfügbar ${s.stock} ${s.unit}, angefordert ${qty} ${s.unit}.`
        );
      }
      lines.push({ stock_item_id: stockId, name: upd.rows[0].name, unit: upd.rows[0].unit, quantity: qty });
    }

    const ins = await client.query(
      `INSERT INTO delivery_notes (project_id, title, recipient, note, created_by, is_stock)
       VALUES ($1,$2,$3,$4,$5,true) RETURNING id`,
      [projectId, title, recipient, note, req.user.id]
    );
    noteId = ins.rows[0].id;
    let order = 0;
    for (const l of lines) {
      order += 1;
      await client.query(
        `INSERT INTO delivery_note_items (delivery_note_id, stock_item_id, name, quantity, unit, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [noteId, l.stock_item_id, l.name, l.quantity, l.unit, order]
      );
    }
    await saveDeliveryNotePdf(client, noteId, project);
    await client.query('COMMIT');
  } catch (err) {
    if (!(err instanceof HttpError)) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    client.release();
  }

  const created = await pool.query(`${NOTE_SELECT} WHERE n.id = $1`, [noteId]);
  res.status(201).json({ note: created.rows[0] });
});

// Lieferschein löschen (bei erstellten Lieferscheinen wird der Lagerbestand wieder gutgeschrieben)
router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT id, created_by, is_stock FROM delivery_notes WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (req.user.role === 'mitarbeiter' && rows[0].created_by !== req.user.id) {
    throw new HttpError(403, 'Du kannst nur eigene Lieferscheine löschen.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (rows[0].is_stock) {
      // Pro Lagerartikel die Summe aller Positionen zurückbuchen (mehrere Positionen können denselben Artikel betreffen)
      await client.query(
        `UPDATE stock_items s
            SET stock = s.stock + t.qty
           FROM (
             SELECT i.stock_item_id, SUM(i.quantity) AS qty
               FROM delivery_note_items i
              WHERE i.delivery_note_id = $1 AND i.stock_item_id IS NOT NULL
              GROUP BY i.stock_item_id
           ) t
          WHERE s.id = t.stock_item_id`,
        [id]
      );
    }
    await client.query('DELETE FROM delivery_notes WHERE id = $1', [id]);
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
