import PDFDocument from 'pdfkit';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishFormDocument,
} from './briefpapier.js';

const LEFT = PAGE.left;
const RIGHT = PAGE.right;
const WIDTH = PAGE.contentWidth;
const PAGE_BOTTOM = PAGE.formBottom;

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
 * Kopf: Briefpapier (Foto-Kopf auf Seite 1, kompakter Kopf auf Folgeseiten).
 * Fußzeile: nur Dokumentinfo und Seitenzahl (keine Kontakt-, Steuer- oder Bankdaten).
 * @param {object} note Lieferschein inkl. items[]
 * @param {object} project { project_number, name, client, address }
 * @returns {Promise<Buffer>}
 */
export function buildDeliveryNotePdf(note, project = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      bufferPages: true,
      info: { Title: `Lieferschein ${noteNumber(note.id)}`, Author: 'Galamanager' },
    });
    registerBriefpapierFonts(doc);

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const drawTableHead = (y) => {
      doc.rect(LEFT, y, WIDTH, 22).fill(C.tableHead);
      doc.fillColor(C.label).font(F.heading).fontSize(7.1);
      doc.text('POS.', LEFT + 4, y + 7.5, { lineBreak: false, characterSpacing: 0.4 });
      doc.text('MENGE', LEFT + 38, y + 7.5, { width: 50, align: 'right', lineBreak: false, characterSpacing: 0.4 });
      doc.text('EINHEIT', LEFT + 96, y + 7.5, { width: 54, lineBreak: false, characterSpacing: 0.4 });
      doc.text('BEZEICHNUNG', LEFT + 158, y + 7.5, { lineBreak: false, characterSpacing: 0.4 });
      return y + 22;
    };

    // Titelzeile unter dem Briefpapier-Kopf
    const noteNo = noteNumber(note.id);
    doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text('LIEFERSCHEIN', LEFT, PAGE.titleTop, {
      lineBreak: false,
    });
    doc.fillColor(C.ink).font(F.semibold).fontSize(8.6).text(`Nr. ${noteNo}`, RIGHT - 180, PAGE.titleTop + 2, {
      width: 180,
      align: 'right',
      lineBreak: false,
    });
    doc
      .fillColor(C.muted)
      .font(F.body)
      .fontSize(8.4)
      .text(`Datum: ${fmtDate(note.created_at)}`, RIGHT - 180, PAGE.titleTop + 15.5, {
        width: 180,
        align: 'right',
        lineBreak: false,
      });
    doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);

    // Empfänger (links)
    let y = PAGE.firstTop;
    doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('EMPFÄNGER', LEFT, y, { characterSpacing: 1.2 });
    y += 12.5;
    const recipient =
      (note.recipient || '').trim() || [project.client, project.address].filter(Boolean).join('\n').trim();
    doc.fillColor(C.ink).font(F.body).fontSize(10.4);
    if (recipient) {
      const h = doc.heightOfString(recipient, { width: 250, lineGap: 2.4 });
      doc.text(recipient, LEFT, y, { width: 250, lineGap: 2.4 });
      y += h + 12;
    } else {
      doc.fillColor(C.muted).text('–', LEFT, y);
      y += 20;
    }

    // Projekt (rechts)
    let ry = PAGE.firstTop;
    const rx = RIGHT - 215;
    doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('PROJEKT', rx, ry, {
      width: 215,
      characterSpacing: 1.2,
    });
    ry += 12.5;
    doc.fillColor(C.ink).font(F.body).fontSize(9.8);
    doc.text([project.project_number, project.name].filter(Boolean).join(' · '), rx, ry, { width: 215, lineGap: 2 });
    ry = doc.y;

    let ty = Math.max(y + 10, ry + 14, 282);

    // Positionstabelle
    ty = drawTableHead(ty);

    const items = Array.isArray(note.items) ? note.items : [];
    const POS_SIZE = 10;
    const LINE_GAP = 0.4;
    items.forEach((it, idx) => {
      doc.font(F.semibold).fontSize(POS_SIZE);
      const descH = doc.heightOfString(String(it.name || ''), { width: WIDTH - 164, lineGap: LINE_GAP });
      const rowH = Math.max(22, descH + 8);

      if (ty + rowH > PAGE_BOTTOM) {
        doc.addPage();
        ty = PAGE.followTop;
        ty = drawTableHead(ty);
      }

      doc.fillColor(C.muted).font(F.body).fontSize(POS_SIZE);
      doc.text(String(idx + 1), LEFT + 4, ty + 5, { lineBreak: false });
      doc.fillColor(C.ink).font(F.medium).fontSize(POS_SIZE);
      doc.text(fmtQty(it.quantity), LEFT + 38, ty + 5, { width: 50, align: 'right', lineBreak: false });
      doc.text(String(it.unit || ''), LEFT + 96, ty + 5, { width: 54, lineBreak: false });
      doc.fillColor(C.ink).font(F.semibold).fontSize(POS_SIZE);
      doc.text(String(it.name || ''), LEFT + 158, ty + 5, { width: WIDTH - 164, lineGap: LINE_GAP });
      ty += rowH;
      doc.moveTo(LEFT, ty).lineTo(RIGHT, ty).lineWidth(0.5).strokeColor(C.line).stroke();
    });

    ty += 18;
    if (note.note) {
      if (ty + 36 > PAGE_BOTTOM) {
        doc.addPage();
        ty = PAGE.followTop;
      }
      doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('NOTIZ', LEFT, ty, { characterSpacing: 1.2 });
      ty += 12.5;
      doc.fillColor(C.body).font(F.body).fontSize(9.6);
      const h = doc.heightOfString(String(note.note), { width: WIDTH, lineGap: 2.2 });
      if (ty + h > PAGE_BOTTOM) {
        doc.addPage();
        ty = PAGE.followTop;
      }
      doc.text(String(note.note), LEFT, ty, { width: WIDTH, lineGap: 2.2 });
      ty += h + 12;
    }

    doc.fillColor(C.muted).font(F.italic).fontSize(8.8);
    if (ty + 16 > PAGE_BOTTOM) {
      doc.addPage();
      ty = PAGE.followTop;
    }
    doc.text('Erstellt aus dem Lagermaterial der Firma.', LEFT, ty);
    ty += 24;

    // Unterschriften
    const sigW = 190;
    let sigY = Math.max(ty + 34, 660);
    if (sigY + 18 > PAGE_BOTTOM) {
      doc.addPage();
      sigY = PAGE.followTop + 30;
    }
    doc.moveTo(LEFT, sigY).lineTo(LEFT + sigW, sigY).lineWidth(0.7).strokeColor('#9AA99F').stroke();
    doc.moveTo(RIGHT - sigW, sigY).lineTo(RIGHT, sigY).lineWidth(0.7).strokeColor('#9AA99F').stroke();
    doc.fillColor(C.muted).font(F.body).fontSize(8);
    doc.text('Überbracht (Fahrer / Lager)', LEFT, sigY + 5, { width: sigW, lineBreak: false });
    doc.text('Empfangen (Kunde / Bauleitung)', RIGHT - sigW, sigY + 5, {
      width: sigW,
      align: 'right',
      lineBreak: false,
    });

    const footerLeft = [
      `Lieferschein ${noteNo}`,
      `Erstellt von ${note.created_by_name || '–'} am ${fmtDateTime(note.created_at)}`,
      'Galamanager',
    ]
      .filter(Boolean)
      .join(' · ');
    finishFormDocument(doc, {
      title: 'LIEFERSCHEIN',
      meta: [`Nr. ${noteNo}`, project.project_number].filter(Boolean).join(' · '),
      footerLeft,
    });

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
