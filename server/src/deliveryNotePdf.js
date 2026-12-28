import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';

export function noteNumber(id) {
  return `LS-${String(id).padStart(4, '0')}`;
}

function fmtDate(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

function fmtDateTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function fmtQty(n) {
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(Number(n) || 0);
}

/**
 * Erzeugt das PDF für einen aus Lagermaterial erstellten Lieferschein als Buffer.
 * @param {object} note Lieferschein inkl. items[]
 * @param {object} project { project_number, name, client, address }
 * @returns {Promise<Buffer>}
 */
export function buildDeliveryNotePdf(note, project) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: `Lieferschein ${noteNumber(note.id)}`, Author: 'Galamanager' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 50;
    const right = 545;
    const width = right - left;

    // Kopf: Firmenlogo links, Titel + Nummer/Datum rechts
    doc.image(LOGO_PATH, left, 42, { width: 150 });
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(24).text('LIEFERSCHEIN', 320, 46, { width: 225, align: 'right' });
    doc.fillColor(INK).font('Helvetica').fontSize(10);
    doc.text(`Nr. ${noteNumber(note.id)}`, 320, 76, { width: 225, align: 'right' });
    doc.text(`Datum: ${fmtDate(note.created_at)}`, 320, 90, { width: 225, align: 'right' });
    doc.moveTo(left, 120).lineTo(right, 120).lineWidth(1.5).strokeColor(GREEN).stroke();

    // Empfänger (links)
    let y = 136;
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('EMPFÄNGER', left, y, { characterSpacing: 1 });
    y += 14;
    const recipient =
      (note.recipient || '').trim() || [project.client, project.address].filter(Boolean).join('\n').trim();
    doc.fillColor(INK).font('Helvetica').fontSize(11);
    if (recipient) {
      const h = doc.heightOfString(recipient, { width: 250, lineGap: 2 });
      doc.text(recipient, left, y, { width: 250, lineGap: 2 });
      y += h + 12;
    } else {
      doc.fillColor(MUTED).text('–', left, y);
      y += 20;
    }

    // Projekt (rechts)
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('PROJEKT', 330, 136, { characterSpacing: 1 });
    doc.fillColor(INK).font('Helvetica').fontSize(10);
    doc.text(`${project.project_number || ''} · ${project.name || ''}`, 330, 150, { width: 215 });

    let ty = Math.max(y + 10, 214);

    // Tabellenkopf
    doc.rect(left, ty, width, 22).fill('#edf5ef');
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8);
    doc.text('POS.', left + 6, ty + 7);
    doc.text('MENGE', left + 38, ty + 7, { width: 55, align: 'right' });
    doc.text('EINHEIT', left + 100, ty + 7, { width: 55 });
    doc.text('BEZEICHNUNG', left + 162, ty + 7);
    ty += 22;

    const items = Array.isArray(note.items) ? note.items : [];
    items.forEach((it, idx) => {
      doc.font('Helvetica').fontSize(10);
      const descH = doc.heightOfString(String(it.name || ''), { width: width - 168 });
      const rowH = Math.max(24, descH + 10);

      if (ty + rowH > 760) {
        doc.addPage();
        ty = 60;
        doc.rect(left, ty, width, 22).fill('#edf5ef');
        doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8);
        doc.text('POS.', left + 6, ty + 7);
        doc.text('MENGE', left + 38, ty + 7, { width: 55, align: 'right' });
        doc.text('EINHEIT', left + 100, ty + 7, { width: 55 });
        doc.text('BEZEICHNUNG', left + 162, ty + 7);
        ty += 22;
      }

      doc.fillColor(INK).font('Helvetica').fontSize(10);
      doc.text(String(idx + 1), left + 6, ty + 7);
      doc.text(fmtQty(it.quantity), left + 38, ty + 7, { width: 55, align: 'right' });
      doc.text(String(it.unit || ''), left + 100, ty + 7, { width: 55 });
      doc.text(String(it.name || ''), left + 162, ty + 6, { width: width - 168 });
      ty += rowH;
      doc.moveTo(left, ty).lineTo(right, ty).lineWidth(0.5).strokeColor(LINE).stroke();
    });

    ty += 18;
    if (note.note) {
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('NOTIZ', left, ty, { characterSpacing: 1 });
      ty += 13;
      doc.fillColor(INK).font('Helvetica').fontSize(10);
      const h = doc.heightOfString(note.note, { width });
      if (ty + h > 780) {
        doc.addPage();
        ty = 60;
      }
      doc.text(note.note, left, ty, { width });
      ty += h + 12;
    }

    doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9);
    if (ty + 16 > 780) {
      doc.addPage();
      ty = 60;
    }
    doc.text('Erstellt aus dem Lagermaterial der Firma.', left, ty);
    ty += 24;

    // Unterschriften
    const sigY = Math.max(ty + 34, 660);
    if (sigY < 770) {
      doc.moveTo(left, sigY).lineTo(left + 200, sigY).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
      doc.moveTo(right - 200, sigY).lineTo(right, sigY).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
      doc.fillColor(MUTED).font('Helvetica').fontSize(8);
      doc.text('Überbracht (Fahrer / Lager)', left, sigY + 5, { width: 200 });
      doc.text('Empfangen (Kunde / Bauleitung)', right - 200, sigY + 5, { width: 200 });
    }

    // Fußzeile
    doc.fillColor(MUTED).font('Helvetica').fontSize(8);
    doc.text(
      `Erstellt von ${note.created_by_name || '–'} am ${fmtDateTime(note.created_at)} · Galamanager`,
      left,
      812,
      { width, align: 'left' }
    );

    doc.end();
  });
}

/**
 * Erzeugt das PDF für einen aus Lagermaterial erstellten Lieferschein und speichert es direkt
 * am Lieferschein (Datei, MIME-Typ, Größe), damit es in der Bauakte als PDF hinterlegt ist.
 */
export async function saveDeliveryNotePdf(client, noteId, project) {
  const { rows } = await client.query(
    `SELECT n.id, n.project_id, n.title, n.recipient, n.note, n.created_by, n.created_at,
            u.name AS created_by_name,
            COALESCE((
              SELECT json_agg(json_build_object(
                       'id', i.id, 'name', i.name, 'quantity', i.quantity, 'unit', i.unit) ORDER BY i.sort_order, i.id)
                FROM delivery_note_items i WHERE i.delivery_note_id = n.id
            ), '[]'::json) AS items
       FROM delivery_notes n
       LEFT JOIN users u ON u.id = n.created_by
      WHERE n.id = $1`,
    [noteId]
  );
  const note = rows[0];
  if (!note) throw new Error('Lieferschein nicht gefunden.');
  const pdf = await buildDeliveryNotePdf(note, project || {});
  const filename = `Lieferschein_${noteNumber(note.id)}.pdf`;
  await client.query(
    `UPDATE delivery_notes
        SET filename = $1, mime_type = 'application/pdf', size_bytes = $2, data = $3, is_stock = true
      WHERE id = $4`,
    [filename, pdf.length, pdf, noteId]
  );
  return pdf.length;
}

/** PDF-Buffer als Antwort senden – standardmäßig inline (öffnet sich direkt im Browser). */
export function sendDeliveryNotePdfBuffer(res, pdf, note, { inline = true } = {}) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="Lieferschein_${noteNumber(note.id)}.pdf"`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdf);
}

/**
 * Erzeugt das PDF für einen aus Lagermaterial erstellten Lieferschein (Fallback für ältere
 * Lieferscheine ohne gespeicherte Datei) und schickt es direkt an den Browser.
 */
export async function sendDeliveryNotePdf(res, note, project, { inline = true } = {}) {
  const pdf = await buildDeliveryNotePdf(note, project);
  sendDeliveryNotePdfBuffer(res, pdf, note, { inline });
}
