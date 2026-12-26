import { Router } from 'express';
import exifr from 'exifr';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { HttpError, clean } from '../utils.js';
import { decodeImageBase64, decodeDeliveryNoteFileBase64 } from '../imageUtils.js';

const router = Router();
router.use(requireAuth);

// Art der Projektdatei:
// - bild:    Bilder („Bilder“) – nur JPG/PNG/WebP
// - aufmass: Aufmaße – Bilder (JPG/PNG/WebP) oder PDF
const FILE_KINDS = ['bild', 'aufmass'];

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const FILE_SELECT = `
  SELECT f.id, f.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
         f.kind, f.title, f.note, f.filename, f.mime_type, f.size_bytes, f.latitude, f.longitude,
         f.created_by, u.name AS created_by_name, f.created_at
    FROM project_files f
    JOIN projects p ON p.id = f.project_id
    LEFT JOIN users u ON u.id = f.created_by
`;

// GPS-Koordinaten aus den EXIF-Daten eines Bildes lesen (z. B. Smartphone-Fotos); sonst null
async function readImageGps(buf) {
  try {
    const gps = await exifr.gps(buf);
    const lat = gps?.latitude;
    const lon = gps?.longitude;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { latitude: null, longitude: null };
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return { latitude: null, longitude: null };
    return { latitude: Number(lat.toFixed(6)), longitude: Number(lon.toFixed(6)) };
  } catch {
    return { latitude: null, longitude: null };
  }
}

// Vom Gerät übermittelte Koordinaten (Browser-Standortabfrage) prüfen; ungültig/fehlend → null
function parseCoordinate(value, min, max) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Number(n.toFixed(6));
}

// Dateien eines Projekts (optional gefiltert nach kind=bild|aufmass), ohne Dateiinhalt
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const kind = clean(req.query.kind);
  if (kind && !FILE_KINDS.includes(kind)) {
    throw new HttpError(400, 'Bitte kind=bild oder kind=aufmass angeben.');
  }
  const params = [projectId];
  let where = 'WHERE f.project_id = $1';
  if (kind) {
    params.push(kind);
    where += ' AND f.kind = $2';
  }
  const { rows } = await pool.query(`${FILE_SELECT} ${where} ORDER BY f.created_at DESC, f.id DESC`, params);
  res.json({ files: rows });
});

// Datei hochladen (Base64) – alle angemeldeten Rollen:
// „bild“: nur Bilder; „aufmass“: Bilder oder PDF
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const kind = clean(body.kind);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!FILE_KINDS.includes(kind)) {
    throw new HttpError(400, 'Bitte die Art wählen (Bild oder Aufmaß).');
  }
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  const { buf, mime } = kind === 'bild' ? decodeImageBase64(body.data_base64) : decodeDeliveryNoteFileBase64(body.data_base64);
  // GPS-Daten nur bei „Bilder“-Uploads: zuerst EXIF aus dem Foto, sonst vom Gerät übermittelter Standort
  // (Browser-Standortabfrage beim Fotografieren/„Standort abfragen“, falls das Foto keine GPS-Daten enthält)
  let latitude = null;
  let longitude = null;
  if (kind === 'bild') {
    const exif = await readImageGps(buf);
    latitude = exif.latitude;
    longitude = exif.longitude;
    if (latitude === null || longitude === null) {
      const deviceLat = parseCoordinate(body.latitude, -90, 90);
      const deviceLon = parseCoordinate(body.longitude, -180, 180);
      if (deviceLat !== null && deviceLon !== null) {
        latitude = deviceLat;
        longitude = deviceLon;
      }
    }
  }

  const title = clean(body.title);
  const note = clean(body.note);
  const fallback = `${kind === 'bild' ? 'bild' : 'aufmass'}.${MIME_EXT[mime] || 'jpg'}`;
  const filename = (clean(body.filename) || fallback).slice(0, 200);

  const { rows } = await pool.query(
    `INSERT INTO project_files (project_id, kind, title, note, filename, mime_type, size_bytes, data, latitude, longitude, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [projectId, kind, title, note, filename, mime, buf.length, buf, latitude, longitude, req.user.id]
  );
  const created = await pool.query(`${FILE_SELECT} WHERE f.id = $1`, [rows[0].id]);
  res.status(201).json({ file: created.rows[0] });
});

// Datei ausliefern (Bild oder PDF)
router.get('/:id/file', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT filename, mime_type, data FROM project_files WHERE id = $1', [id]);
  const file = rows[0];
  if (!file) throw new HttpError(404, 'Datei nicht gefunden.');
  res.setHeader('Content-Type', file.mime_type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (file.mime_type === 'application/pdf') {
    const name = file.filename || 'aufmass.pdf';
    const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    res.setHeader('Content-Disposition', `inline; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  res.send(file.data);
});

// Datei löschen: Admin/Bauleiter alle, Mitarbeiter nur eigene
router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT id, created_by FROM project_files WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Datei nicht gefunden.');
  if (req.user.role === 'mitarbeiter' && rows[0].created_by !== req.user.id) {
    throw new HttpError(403, 'Du kannst nur eigene Dateien löschen.');
  }
  await pool.query('DELETE FROM project_files WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
