import { Router } from 'express';
import exifr from 'exifr';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { HttpError, clean } from '../utils.js';
import { decodeProjectDocumentBase64 } from '../imageUtils.js';

const router = Router();
router.use(requireAuth);

// Kategorien der Bauakte für hochgeladene Projektdateien (Spalte project_files.kind):
// - bild:           Bilder
// - aufmass:        Aufmaße
// - plan:           Pläne und Dateien
// - schriftverkehr: Schriftverkehr
// - dokumentation:  Dokumentation
// In allen Kategorien sind dieselben Dateitypen erlaubt: PDF, Bilder (JPG/PNG/WebP),
// Word/Excel/PowerPoint und DWG. Alle Rollen dürfen hochladen; bei den Dokument-Kategorien
// (plan, schriftverkehr, dokumentation) ist je Datei einstellbar (Admin/Bauleiter), ob
// Mitarbeiter sie einsehen dürfen. GPS-Daten werden nur bei Bildern in der Kategorie „bild“ übernommen.
const FILE_CATEGORIES = ['bild', 'aufmass', 'plan', 'schriftverkehr', 'dokumentation'];
const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const DOCUMENT_CATEGORIES = ['plan', 'schriftverkehr', 'dokumentation'];
const CATEGORY_LABELS = {
  bild: 'Bilder',
  aufmass: 'Aufmaße',
  plan: 'Pläne und Dateien',
  schriftverkehr: 'Schriftverkehr',
  dokumentation: 'Dokumentation',
};

function isDocumentCategory(kind) {
  return DOCUMENT_CATEGORIES.includes(kind);
}

// Kategorie aus Anfrage lesen: neuer Name `category`, alter Name `kind` bleibt als Alias gültig
function readCategory(value) {
  const category = clean(value);
  return FILE_CATEGORIES.includes(category) ? category : '';
}

// Datei-Metadaten inkl. Kategorie und Kategorie-Bezeichnung für die Bauakte
function withCategory(row) {
  if (!row) return row;
  return { ...row, category: row.kind, category_label: CATEGORY_LABELS[row.kind] || row.kind };
}

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'image/vnd.dwg': 'dwg',
};

const FILE_SELECT = `
  SELECT f.id, f.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
         f.kind, f.title, f.note, f.filename, f.mime_type, f.size_bytes, f.latitude, f.longitude,
         f.visible_to_employees, f.created_by, u.name AS created_by_name, f.created_at,
         f.kalkulation_id, f.kalkulation_doc_type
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

// Freigabe für Mitarbeiter (nur „Pläne und Dateien“): standardmäßig sichtbar, nur ausdrückliche Negation blendet aus
function parseVisibleToEmployees(value) {
  return !(value === false || value === 'false' || value === 0 || value === '0');
}

// Dateien eines Projekts (optional gefiltert nach category bzw. kind), ohne Dateiinhalt.
// Mitarbeiter sehen nur Dateien, die für sie freigegeben sind (bei Dokumenten je Datei einstellbar).
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const rawCategory = req.query.category !== undefined ? req.query.category : req.query.kind;
  const category = clean(rawCategory);
  if (category && !FILE_CATEGORIES.includes(category)) {
    throw new HttpError(
      400,
      'Bitte eine gültige Kategorie angeben (bild, aufmass, plan, schriftverkehr oder dokumentation).'
    );
  }
  const params = [projectId];
  let where = 'WHERE f.project_id = $1';
  if (category) {
    params.push(category);
    where += ` AND f.kind = $${params.length}`;
  }
  if (req.user.role === 'mitarbeiter') {
    // Dokumente aus der Vorkalkulation (Kostenvoranschlag, Angebot, Auftragsbestätigung) sind nie für Mitarbeiter sichtbar
    where += ' AND f.visible_to_employees = TRUE AND f.kalkulation_doc_type IS NULL';
  }
  const { rows } = await pool.query(`${FILE_SELECT} ${where} ORDER BY f.created_at DESC, f.id DESC`, params);
  res.json({
    files: rows.map(withCategory),
    categories: FILE_CATEGORIES.map((key) => ({ key, label: CATEGORY_LABELS[key] })),
  });
});

// Datei hochladen (Base64) und einer Bauakte-Kategorie zuordnen – alle angemeldeten Rollen.
// In jeder Kategorie erlaubt: PDF, Bilder (JPG/PNG/WebP), Word/Excel/PowerPoint und DWG.
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const rawCategory = body.category !== undefined && body.category !== null && body.category !== '' ? body.category : body.kind;
  const category = readCategory(rawCategory);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!category) {
    throw new HttpError(
      400,
      'Bitte eine Kategorie wählen (Bilder, Aufmaße, Pläne und Dateien, Schriftverkehr oder Dokumentation).'
    );
  }
  const isDoc = isDocumentCategory(category);
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(400, 'Projekt nicht gefunden.');

  const filenameInput = clean(body.filename);
  // Einheitliche Dateityp-Prüfung (Signatur + Endung) für alle Kategorien
  const { buf, mime } = decodeProjectDocumentBase64(body.data_base64, filenameInput);
  // GPS-Daten nur bei Bild-Uploads in der Kategorie „Bilder“: zuerst EXIF aus dem Foto, sonst vom Gerät übermittelter
  // Standort (Browser-Standortabfrage beim Fotografieren/„Standort abfragen“, falls das Foto keine GPS-Daten enthält)
  let latitude = null;
  let longitude = null;
  if (category === 'bild' && IMAGE_MIMES.includes(mime)) {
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

  // Sichtbarkeit für Mitarbeiter: bei Dokument-Kategorien wählbar (Standard: freigegeben), sonst immer sichtbar;
  // von Mitarbeitern hochgeladene Dateien sind immer für Mitarbeiter sichtbar (Freigabe steuern Admin/Bauleiter)
  const visibleToEmployees =
    isDoc && req.user.role !== 'mitarbeiter' ? parseVisibleToEmployees(body.visible_to_employees) : true;

  const title = clean(body.title);
  const note = clean(body.note);
  const fallback = `${category}.${MIME_EXT[mime] || 'bin'}`;
  const filename = (filenameInput || fallback).slice(0, 200);

  const { rows } = await pool.query(
    `INSERT INTO project_files
       (project_id, kind, title, note, filename, mime_type, size_bytes, data, latitude, longitude, visible_to_employees, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [projectId, category, title, note, filename, mime, buf.length, buf, latitude, longitude, visibleToEmployees, req.user.id]
  );
  const created = await pool.query(`${FILE_SELECT} WHERE f.id = $1`, [rows[0].id]);
  res.status(201).json({ file: withCategory(created.rows[0]) });
});

// Datei ausliefern (Bild, PDF oder Dokument). Mitarbeiter bekommen nicht freigegebene Dokumente nicht.
router.get('/:id/file', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query(
    'SELECT filename, mime_type, kind, visible_to_employees, kalkulation_doc_type, data FROM project_files WHERE id = $1',
    [id]
  );
  const file = rows[0];
  if (!file) throw new HttpError(404, 'Datei nicht gefunden.');
  if (
    req.user.role === 'mitarbeiter' &&
    file.kalkulation_doc_type
  ) {
    throw new HttpError(403, 'Diese Datei ist für Mitarbeiter nicht freigegeben.');
  }
  if (req.user.role === 'mitarbeiter' && isDocumentCategory(file.kind) && !file.visible_to_employees) {
    throw new HttpError(403, 'Diese Datei ist für Mitarbeiter nicht freigegeben.');
  }
  const mime = file.mime_type || 'application/octet-stream';
  const name = file.filename || (mime === 'application/pdf' ? 'datei.pdf' : 'datei');
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const disposition = family => `${family}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
  const viewable = mime === 'application/pdf' || ['image/jpeg', 'image/png', 'image/webp'].includes(mime);
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // PDFs und Bilder direkt anzeigen, alle anderen Dokumente (Word, Excel, PowerPoint, DWG) zum Herunterladen
  if (viewable) {
    if (mime === 'application/pdf') res.setHeader('Content-Disposition', disposition('inline'));
  } else {
    res.setHeader('Content-Disposition', disposition('attachment'));
  }
  res.send(file.data);
});

// Freigabe für Mitarbeiter ändern (nur Dokument-Kategorien; nur Admin/Bauleiter)
router.patch('/:id/visibility', async (req, res) => {
  if (req.user.role === 'mitarbeiter') {
    throw new HttpError(403, 'Nur Admin und Bauleiter können festlegen, welche Dateien Mitarbeiter einsehen dürfen.');
  }
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT id, kind, kalkulation_doc_type FROM project_files WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Datei nicht gefunden.');
  if (!isDocumentCategory(rows[0].kind)) {
    throw new HttpError(
      400,
      'Die Sichtbarkeit für Mitarbeiter lässt sich nur bei Dokumenten (Pläne und Dateien, Schriftverkehr, Dokumentation) einstellen.'
    );
  }
  const visible = req.body?.visible_to_employees;
  if (typeof visible !== 'boolean') {
    throw new HttpError(400, 'Bitte visible_to_employees (true oder false) angeben.');
  }
  if (rows[0].kalkulation_doc_type && visible) {
    throw new HttpError(
      400,
      'Kostenvoranschlag, Angebot und Auftragsbestätigung aus der Vorkalkulation sind für Mitarbeiter nicht freigebbar.'
    );
  }
  await pool.query('UPDATE project_files SET visible_to_employees = $1 WHERE id = $2', [visible, id]);
  const updated = await pool.query(`${FILE_SELECT} WHERE f.id = $1`, [id]);
  res.json({ file: withCategory(updated.rows[0]) });
});

// Datei löschen: Admin/Bauleiter alle, Mitarbeiter nur eigene (in allen Kategorien)
router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('SELECT id, kind, created_by FROM project_files WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Datei nicht gefunden.');
  if (req.user.role === 'mitarbeiter' && rows[0].created_by !== req.user.id) {
    throw new HttpError(403, 'Du kannst nur eigene Dateien löschen.');
  }
  await pool.query('DELETE FROM project_files WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
