import { HttpError } from './utils.js';

export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

// Nur echte Bilddaten (JPG/PNG/WebP) anhand der Magic Bytes akzeptieren
export function detectImageMime(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// PDF anhand der Dateisignatur erkennen
export function detectPdfMime(buf) {
  if (buf.length > 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

function decodeBase64Buffer(raw) {
  let base64 = typeof raw === 'string' ? raw : '';
  const comma = base64.indexOf(',');
  if (base64.startsWith('data:') && comma >= 0) base64 = base64.slice(comma + 1);
  if (!base64) return null;
  try {
    return Buffer.from(base64, 'base64');
  } catch {
    return Buffer.alloc(0);
  }
}

/**
 * Dekodiert ein Bild aus Base64 (optional mit Data-URL-Präfix), prüft Größe und Dateisignatur.
 * @returns {{ buf: Buffer, mime: string }}
 */
export function decodeImageBase64(raw) {
  const buf = decodeBase64Buffer(raw);
  if (buf === null) throw new HttpError(400, 'Bitte ein Bild auswählen.');
  if (!buf || buf.length === 0) throw new HttpError(400, 'Das Bild konnte nicht gelesen werden.');
  if (buf.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Das Bild ist zu groß (max. 15 MB).');

  const mime = detectImageMime(buf);
  if (!mime) throw new HttpError(400, 'Nur Bilder im Format JPG, PNG oder WebP werden unterstützt.');
  return { buf, mime };
}

/**
 * Dekodiert eine Lieferschein-Datei aus Base64: Bilder (JPG/PNG/WebP) oder PDF, max. 15 MB.
 * @returns {{ buf: Buffer, mime: string }}
 */
export function decodeDeliveryNoteFileBase64(raw) {
  const buf = decodeBase64Buffer(raw);
  if (buf === null) throw new HttpError(400, 'Bitte eine Bild- oder PDF-Datei auswählen.');
  if (!buf || buf.length === 0) throw new HttpError(400, 'Die Datei konnte nicht gelesen werden.');
  if (buf.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'Die Datei ist zu groß (max. 15 MB).');

  const mime = detectImageMime(buf) || detectPdfMime(buf);
  if (!mime) {
    throw new HttpError(400, 'Nur Bilder im Format JPG, PNG oder WebP oder PDF-Dateien werden unterstützt.');
  }
  return { buf, mime };
}
