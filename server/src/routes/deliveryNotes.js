import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { HttpError, clean } from '../utils.js';

const router = Router();
const MAX_BYTES = 15 * 1024 * 1024;

router.use(requireAuth);

// Nur echte Bilddaten (JPG/PNG/WebP) anhand der Magic Bytes akzeptieren
function detectImageMime(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const NOTE_SELECT = `
  SELECT n.id, n.project_id, n.title, n.note, n.filename, n.mime_type, n.size_bytes, n.created_by,
         u.name AS created_by_name, n.created_at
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

// Bild eines Lieferscheins
router.get('/:id/image', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT mime_type, data FROM delivery_notes WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  res.setHeader('Content-Type', rows[0].mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(rows[0].data);
});

// Lieferschein hochladen (Bild als Base64) – alle angemeldeten Rollen
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!p.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  let base64 = typeof body.data_base64 === 'string' ? body.data_base64 : '';
  const comma = base64.indexOf(',');
  if (base64.startsWith('data:') && comma >= 0) base64 = base64.slice(comma + 1);
  if (!base64) throw new HttpError(400, 'Bitte ein Bild des Lieferscheins auswählen.');

  let buf;
  try {
    buf = Buffer.from(base64, 'base64');
  } catch {
    buf = Buffer.alloc(0);
  }
  if (!buf || buf.length === 0) throw new HttpError(400, 'Das Bild konnte nicht gelesen werden.');
  if (buf.length > MAX_BYTES) throw new HttpError(413, 'Das Bild ist zu groß (max. 15 MB).');

  const mime = detectImageMime(buf);
  if (!mime) throw new HttpError(400, 'Nur Bilder im Format JPG, PNG oder WebP werden unterstützt.');

  const title = clean(body.title);
  const note = clean(body.note);
  const filename = (clean(body.filename) || 'lieferschein').slice(0, 200);

  const { rows } = await pool.query(
    `INSERT INTO delivery_notes (project_id, title, note, filename, mime_type, size_bytes, data, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [projectId, title, note, filename, mime, buf.length, buf, req.user.id]
  );
  const created = await pool.query(`${NOTE_SELECT} WHERE n.id = $1`, [rows[0].id]);
  res.status(201).json({ note: created.rows[0] });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT id, created_by FROM delivery_notes WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Lieferschein nicht gefunden.');
  if (req.user.role === 'mitarbeiter' && rows[0].created_by !== req.user.id) {
    throw new HttpError(403, 'Du kannst nur eigene Lieferscheine löschen.');
  }
  await pool.query('DELETE FROM delivery_notes WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
