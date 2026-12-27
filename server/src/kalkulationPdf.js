import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { KALK_DOC_LABELS } from './kalkulationCalc.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';
const HEAD_BG = '#edf5ef';

const LEFT = 50;
const RIGHT = 545;
const WIDTH = RIGHT - LEFT;
const PAGE_BOTTOM = 760;
const COMPANY = 'abel. – Ihr Landschaftsgärtner';

const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfQty = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

function fmtEuro(value) {
  return `${nf2.format(Number(value) || 0)} €`;
}

function fmtEuroUnit(value) {
  return `${new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(
    Number(value) || 0
  )} €`;
}

function fmtQty(value) {
  return nfQty.format(Number(value) || 0);
}

function fmtDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

const INTRO_TEXT = {
  kostenvoranschlag:
    'wir erstellen Ihnen nachfolgend einen Kostenvoranschlag für die aufgeführten Leistungen. Alle Preise verstehen sich netto zuzüglich der gesetzlichen Umsatzsteuer.',
  angebot:
    'wir bieten Ihnen die nachfolgend aufgeführten Leistungen zu den angegebenen Preisen an. Alle Preise verstehen sich netto zuzüglich der gesetzlichen Umsatzsteuer.',
  auftragsbestaetigung:
    'wir bestätigen Ihnen den Auftrag für die nachfolgend aufgeführten Leistungen zu den vereinbarten Preisen. Alle Preise verstehen sich netto zuzüglich der gesetzlichen Umsatzsteuer.',
  rechnung:
    'wir berechnen Ihnen die nachfolgend aufgeführten Leistungen. Alle Preise verstehen sich netto zuzüglich der gesetzlichen Umsatzsteuer.',
};

const CLOSING_TEXT = {
  kostenvoranschlag:
    'Dieser Kostenvoranschlag ist 30 Tage gültig. Die Ausführung erfolgt nach Auftragserteilung und terminlicher Abstimmung.',
  angebot: 'Wir freuen uns auf Ihren Auftrag. Für Rückfragen stehen wir Ihnen gerne zur Verfügung.',
  auftragsbestaetigung:
    'Wir danken für Ihren Auftrag und freuen uns auf die gemeinsame Zusammenarbeit. Bei Rückfragen stehen wir Ihnen gerne zur Verfügung.',
  rechnung:
    'Bitte überweisen Sie den Gesamtbetrag innerhalb von 14 Tagen ohne Abzug unter Angabe der Rechnungsnummer.',
};

// Spalten der Positionstabelle (LV-Positionen mit Netto-Verkaufspreisen)
const COLUMNS = [
  { key: 'pos', label: 'POS.', x: LEFT + 5, w: 48, align: 'left' },
  { key: 'desc', label: 'BEZEICHNUNG', x: LEFT + 58, w: 192, align: 'left' },
  { key: 'qty', label: 'MENGE', x: LEFT + 254, w: 42, align: 'right' },
  { key: 'unit', label: 'EINHEIT', x: LEFT + 300, w: 50, align: 'left' },
  { key: 'ep', label: 'EP NETTO', x: LEFT + 354, w: 60, align: 'right' },
  { key: 'gp', label: 'GP NETTO', x: LEFT + 418, w: 72, align: 'right' },
];

function drawTableHead(doc, y) {
  doc.rect(LEFT, y, WIDTH, 22).fill(HEAD_BG);
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5);
  for (const col of COLUMNS) {
    doc.text(col.label, col.x, y + 7, { width: col.w, align: col.align, lineBreak: false });
  }
  return y + 22;
}

const DOC_FILENAMES = {
  kostenvoranschlag: 'Kostenvoranschlag',
  angebot: 'Angebot',
  auftragsbestaetigung: 'Auftragsbestaetigung',
  rechnung: 'Rechnung',
};

export function kalkulationPdfFilename(docType, docNumber) {
  const base = DOC_FILENAMES[docType] || 'Dokument';
  const safe = String(docNumber || '').replace(/[^A-Za-z0-9_-]/g, '_');
  return `${base}_${safe}.pdf`;
}

// Zeichnet ein Kunden-Dokument (Kostenvoranschlag, Angebot, Auftragsbestätigung oder Rechnung) in ein PDFDocument
function drawKalkulationPdf(doc, { kalkulation, calc, document: docMeta, docType }) {
  const docLabel = KALK_DOC_LABELS[docType] || 'Dokument';

  // Kopf: Logo links, Dokumenttyp + Nummer/Datum rechts
  doc.image(LOGO_PATH, LEFT, 42, { width: 150 });
  let titleSize = 22;
  doc.font('Helvetica-Bold');
  while (titleSize > 12 && doc.fontSize(titleSize).widthOfString(docLabel.toUpperCase()) > 232) titleSize -= 1;
  doc.fillColor(GREEN).fontSize(titleSize).text(docLabel.toUpperCase(), 313, 46, { width: 232, align: 'right' });
  doc.fillColor(INK).font('Helvetica').fontSize(10);
  doc.text(`Nr. ${docMeta.doc_number}`, 313, 78, { width: 232, align: 'right' });
  doc.text(`Datum: ${fmtDate(docMeta.doc_date)}`, 313, 92, { width: 232, align: 'right' });
  doc.moveTo(LEFT, 120).lineTo(RIGHT, 120).lineWidth(1.5).strokeColor(GREEN).stroke();

  // Empfänger links
  let y = 136;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('EMPFÄNGER', LEFT, y, { characterSpacing: 1 });
  y += 14;
  const recipientLines = [kalkulation.client_name, kalkulation.client_address].filter(Boolean);
  const recipient = recipientLines.join('\n').trim();
  doc.fillColor(INK).font('Helvetica').fontSize(11);
  if (recipient) {
    const h = doc.heightOfString(recipient, { width: 250, lineGap: 2 });
    doc.text(recipient, LEFT, y, { width: 250, lineGap: 2 });
    y += h + 12;
  } else {
    doc.fillColor(MUTED).text('–', LEFT, y);
    y += 20;
  }

  // Vorhaben / Kalkulation rechts
  let ry = 136;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('VORHABEN', 325, ry, { characterSpacing: 1 });
  ry += 14;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5);
  const titleH = doc.heightOfString(kalkulation.title || '', { width: 220, lineGap: 1 });
  doc.text(kalkulation.title || '', 325, ry, { width: 220, lineGap: 1 });
  ry += titleH + 4;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9);
  doc.text(`Kalkulation: ${kalkulation.kalkulation_number}`, 325, ry, { width: 220 });
  ry += 12;
  if (kalkulation.site_address) {
    const siteH = doc.heightOfString(kalkulation.site_address, { width: 220, lineGap: 1 });
    doc.text(`Baustelle: ${kalkulation.site_address}`, 325, ry, { width: 220, lineGap: 1 });
    ry += siteH + 4;
  }
  if (kalkulation.project_number) {
    doc.text(`Projekt: ${kalkulation.project_number}`, 325, ry, { width: 220 });
    ry += 12;
  }

  y = Math.max(y, ry) + 14;
  doc.fillColor(INK).font('Helvetica').fontSize(10);
  const intro = INTRO_TEXT[docType] || INTRO_TEXT.angebot;
  const introH = doc.heightOfString(intro, { width: WIDTH, lineGap: 2 });
  if (y + introH > PAGE_BOTTOM - 40) {
    doc.addPage();
    y = 60;
  }
  doc.text(intro, LEFT, y, { width: WIDTH, lineGap: 2 });
  y += introH + 16;

  // Positionstabelle: LV-Positionen (Kurz-/Langtext, Menge, Einheit, kalkulierter EP/GP netto)
  const positions = calc?.positions || [];
  y = drawTableHead(doc, y);
  positions.forEach((it, idx) => {
    const mainText = String(it.short_text || it.description || '');
    const subText =
      it.short_text && it.description && it.description !== it.short_text ? String(it.description) : '';
    doc.font('Helvetica').fontSize(9.5);
    const mainH = doc.heightOfString(mainText || ' ', { width: COLUMNS[1].w, lineGap: 1 });
    let subH = 0;
    if (subText) {
      doc.font('Helvetica').fontSize(8.5);
      subH = doc.heightOfString(subText, { width: COLUMNS[1].w, lineGap: 1 }) + 1;
    }
    const rowH = Math.max(22, Math.ceil(mainH + subH) + 10);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = 60;
      y = drawTableHead(doc, y);
    }
    doc.fillColor(INK).font('Helvetica').fontSize(8.5);
    doc.text(String(it.position_no || idx + 1), COLUMNS[0].x, y + 6, {
      width: COLUMNS[0].w,
      lineBreak: false,
    });
    doc.font('Helvetica').fontSize(9.5);
    doc.text(mainText, COLUMNS[1].x, y + 5, { width: COLUMNS[1].w, lineGap: 1 });
    if (subText) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5);
      doc.text(subText, COLUMNS[1].x, y + 5 + mainH + 1, { width: COLUMNS[1].w, lineGap: 1 });
      doc.fillColor(INK).font('Helvetica').fontSize(9.5);
    }
    doc.text(fmtQty(it.quantity), COLUMNS[2].x, y + 6, { width: COLUMNS[2].w, align: 'right', lineBreak: false });
    doc.text(String(it.unit || ''), COLUMNS[3].x, y + 6, { width: COLUMNS[3].w, lineBreak: false });
    doc.text(fmtEuroUnit(it.unit_price), COLUMNS[4].x, y + 6, { width: COLUMNS[4].w, align: 'right', lineBreak: false });
    doc.text(fmtEuro(it.total_price), COLUMNS[5].x, y + 6, { width: COLUMNS[5].w, align: 'right', lineBreak: false });
    y += rowH;
    doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.5).strokeColor(LINE).stroke();
  });

  // Summenblock rechts
  const totalsH = 82;
  if (y + totalsH + 10 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  y += 14;
  const tx = 300;
  const labelW = 138;
  const valueW = RIGHT - (tx + labelW);
  const totalRow = (label, value, { bold = false, strong = false } = {}) => {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10).fillColor(bold ? INK : MUTED);
    doc.text(label, tx, y, { width: labelW, align: 'left', lineBreak: false });
    doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10);
    doc.text(value, tx + labelW, y, { width: valueW, align: 'right', lineBreak: false });
    y += strong ? 18 : 15;
  };
  totalRow('Zwischensumme netto', fmtEuro(calc?.net_total), { bold: true });
  totalRow(`Umsatzsteuer ${fmtQty(calc?.vat_rate)} %`, fmtEuro(calc?.vat_amount));
  doc.moveTo(tx, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(GREEN).stroke();
  y += 6;
  totalRow('Gesamtbetrag brutto', fmtEuro(calc?.gross_total), { bold: true, strong: true });

  // Hinweise
  y = Math.max(y + 12, y);
  if (kalkulation.note) {
    const note = String(kalkulation.note);
    doc.font('Helvetica').fontSize(9.5);
    const noteH = doc.heightOfString(note, { width: WIDTH, lineGap: 2 });
    if (y + 16 + noteH > PAGE_BOTTOM) {
      doc.addPage();
      y = 60;
    }
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('HINWEISE', LEFT, y, { characterSpacing: 1 });
    y += 13;
    doc.fillColor(INK).font('Helvetica').fontSize(9.5);
    doc.text(note, LEFT, y, { width: WIDTH, lineGap: 2 });
    y += noteH + 14;
  }

  // Schlusstext + Gruß
  const closing = CLOSING_TEXT[docType] || CLOSING_TEXT.angebot;
  doc.font('Helvetica').fontSize(9.5);
  const closingH = doc.heightOfString(closing, { width: WIDTH, lineGap: 2 });
  if (y + closingH + 60 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(closing, LEFT, y, { width: WIDTH, lineGap: 2 });
  y += closingH + 18;
  if (y + 50 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.fillColor(INK).font('Helvetica').fontSize(10).text('Mit freundlichen Grüßen', LEFT, y);
  y += 16;
  doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(COMPANY, LEFT, y);
  y += 12;
  if (kalkulation.project_number) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(`Ihr Projekt: ${kalkulation.project_number}`, LEFT, y);
  }

  // Fußzeile auf allen Seiten
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8);
    doc.text(`${docLabel} ${docMeta.doc_number} · Galamanager`, LEFT, 812, {
      width: WIDTH - 80,
      align: 'left',
      lineBreak: false,
    });
    doc.text(`Seite ${i + 1} von ${range.count}`, RIGHT - 80, 812, { width: 80, align: 'right', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }
}

function createDocument(input) {
  const docLabel = KALK_DOC_LABELS[input.docType] || 'Dokument';
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: { Title: `${docLabel} ${input.document.doc_number}`, Author: 'Galamanager' },
  });
  drawKalkulationPdf(doc, input);
  return doc;
}

/**
 * Erzeugt ein Kunden-Dokument als PDF-Puffer (z. B. zum Archivieren in project_files).
 * @returns {Promise<Buffer>}
 */
export function generateKalkulationPdfBuffer(input) {
  return new Promise((resolve, reject) => {
    const doc = createDocument(input);
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

/**
 * Erzeugt ein Kunden-Dokument und sendet es als PDF-Download.
 */
export function sendKalkulationPdf(res, input) {
  const filename = kalkulationPdfFilename(input.docType, input.document.doc_number);
  const doc = createDocument(input);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);
  doc.end();
}
