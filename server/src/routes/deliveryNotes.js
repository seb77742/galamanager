import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';
import { sendDeliveryNotePdf } from '../deliveryNotePdf.js';
import { decodeDeliveryNoteFileBase64 } from '../imageUtils.js';

const router = Router();

router.use(requireAuth);

const NOTE_SELECT = `
  SELECT n.id, n.project_id, n.title, n.recipient, n.note, n.filename, n.mime_type, n.size_bytes, n.created_by,
         u.name AS created_by_name, n.created_at,
         CASE WHEN n.data IS NULL THEN 'stock' ELSE 'image' END AS kind,
         COALESCE((
           SELECT json_agg(json_build_object(
                    'id', i.id, 'stock_item_id', i.stock_item_id, 'name', i.name,
                    'quantity', i.quantity, 'unit', i.unit) ORDER BY i.sort_order, i.id)
             FROM delivery_note_items i WHERE i.delivery_note_id = n.id
         ), '[]'::json) AS items
    FROM delivery_notes n
    LEFT JOIN users u ON u.id = n.created_by
`;

// Lieferscheinliste eines Projekts (ohne Bilddaten)
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const { rows } = await pool.query(
    `${NOTE_SELECT} WHERE n.project_id = $1 ORDER BY n.created_at DESC, n.id DESC`,
    [projectId]
  );
  res.json({ notes: rows });
});

// Datei eines hochgeladenen Lieferscheins: Bild (JPG/PNG/WebP) oder PDF
async function sendUploadedNoteFile(req, res) {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT filename, mime_type, data FROM delivery_notes WHERE id = $1', [id]);
  const note = rows[0];
  if (!note) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (!note.data) throw new HttpError(404, 'Dieser Lieferschein hat keine Datei (aus Lagermaterial erstellt).');
  res.setHeader('Content-Type', note.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (note.mime_type === 'application/pdf') {
    const name = note.filename || 'lieferschein.pdf';
    const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  res.send(note.data);
}

// Bild eines hochgeladenen Lieferscheins
router.get('/:id/image', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT mime_type, data FROM delivery_notes WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (!rows[0].data) throw new HttpError(404, 'Dieser Lieferschein hat kein Bild (aus Lagermaterial erstellt).');
  res.setHeader('Content-Type', rows[0].mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(rows[0].data);
});

// Hochgeladene Lieferschein-Datei (Bild oder PDF) für die Anzeige
router.get('/:id/file', sendUploadedNoteFile);

// PDF eines aus Lagermaterial erstellten Lieferscheins
router.get('/:id/pdf', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(`${NOTE_SELECT} WHERE n.id = $1`, [id]);
  const note = rows[0];
  if (!note) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (note.kind !== 'stock') throw new HttpError(400, 'Ein PDF gibt es nur für erstellte Lieferscheine aus dem Lager.');
  const proj = await pool.query('SELECT project_number, name, client, address FROM projects WHERE id = $1', [note.project_id]);
  sendDeliveryNotePdf(res, note, proj.rows[0] || {});
});

// Lieferschein-Datei hochladen (Bild oder PDF als Base64) – alle angemeldeten Rollen
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  const { buf, mime } = decodeDeliveryNoteFileBase64(body.data_base64);

  const title = clean(body.title);
  const note = clean(body.note);
  const filename = (clean(body.filename) || (mime === 'application/pdf' ? 'lieferschein.pdf' : 'lieferschein')).slice(0, 200);

  const { rows } = await pool.query(
    `INSERT INTO delivery_notes (project_id, title, note, filename, mime_type, size_bytes, data, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [projectId, title, note, filename, mime, buf.length, buf, req.user.id]
  );
  const created = await pool.query(`${NOTE_SELECT} WHERE n.id = $1`, [rows[0].id]);
  res.status(201).json({ note: created.rows[0] });
});

// Lieferschein aus Lagermaterial erstellen (Admin/Bauleiter) – bucht den Bestand ab
router.post('/stock', requireRole('admin', 'bauleiter'), async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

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
      `INSERT INTO delivery_notes (project_id, title, recipient, note, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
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
  const { rows } = await pool.query('SELECT id, created_by, data IS NULL AS is_stock FROM delivery_notes WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (req.user.role === 'mitarbeiter' && rows[0].created_by !== req.user.id) {
    throw new HttpError(403, 'Du kannst nur eigene Lieferscheine löschen.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (rows[0].is_stock) {
      await client.query(
        `UPDATE stock_items s SET stock = s.stock + i.quantity
           FROM delivery_note_items i
          WHERE i.delivery_note_id = $1 AND i.stock_item_id = s.id`,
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
