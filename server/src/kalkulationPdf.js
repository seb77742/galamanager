import PDFDocument from 'pdfkit';
import { KALK_DOC_LABELS } from './kalkulationCalc.js';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishLetterDocument,
} from './briefpapier.js';

const LEFT = PAGE.left;
const RIGHT = PAGE.right;
const WIDTH = PAGE.contentWidth;
const PAGE_BOTTOM = PAGE.letterBottom;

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
};

const CLOSING_TEXT = {
  kostenvoranschlag:
    'Dieser Kostenvoranschlag ist 30 Tage gültig. Die Ausführung erfolgt nach Auftragserteilung und terminlicher Abstimmung.',
  angebot: 'Wir freuen uns auf Ihren Auftrag. Für Rückfragen stehen wir Ihnen gerne zur Verfügung.',
  auftragsbestaetigung:
    'Wir danken für Ihren Auftrag und freuen uns auf die gemeinsame Zusammenarbeit. Bei Rückfragen stehen wir Ihnen gerne zur Verfügung.',
};

// Spalten der Positionstabelle (LV-Positionen mit Netto-Verkaufspreisen)
const COLUMNS = [
  { key: 'pos', label: 'POS.', x: LEFT + 2, w: 38, align: 'left' },
  { key: 'desc', label: 'BEZEICHNUNG', x: LEFT + 44, w: 178, align: 'left' },
  { key: 'qty', label: 'MENGE', x: LEFT + 226, w: 40, align: 'right' },
  { key: 'unit', label: 'EINHEIT', x: LEFT + 274, w: 44, align: 'left' },
  { key: 'ep', label: 'EP NETTO', x: LEFT + 324, w: 60, align: 'right' },
  { key: 'gp', label: 'GP NETTO', x: LEFT + 390, w: 76, align: 'right' },
];

function drawTableHead(doc, y) {
  doc.rect(LEFT, y, WIDTH, 22).fill(C.tableHead);
  doc.fillColor(C.label).font(F.heading).fontSize(7.1);
  for (const col of COLUMNS) {
    doc.text(col.label, col.x, y + 7.5, {
      width: col.w,
      align: col.align,
      lineBreak: false,
      characterSpacing: 0.45,
    });
  }
  return y + 22;
}

const LV_KIND_LABELS = { los: 'Los', titel: 'Titel', untertitel: 'Untertitel' };

function lvTitleText(node) {
  const kind = ['los', 'titel', 'untertitel'].includes(node?.kind) ? node.kind : 'titel';
  const no = String(node?.title_no || '').trim();
  const name = String(node?.name || '').trim();
  const prefix = [LV_KIND_LABELS[kind], no].filter(Boolean).join(' ');
  return [prefix, name].filter(Boolean).join('  ');
}

// LV-Zeilen in Gliederungsreihenfolge: Los/Titel/Untertitel als Überschriften, dazwischen die Positionen.
function collectLvRows(kalkulation, calc) {
  const rows = [];
  const walk = (nodes, depth = 0) => {
    for (const node of nodes || []) {
      rows.push({ type: 'title', title: node, depth });
      for (const item of node.items || []) rows.push({ type: 'position', item });
      walk(node.children || [], depth + 1);
    }
  };
  if (Array.isArray(kalkulation?.titles) && kalkulation.titles.length > 0) {
    walk(kalkulation.titles);
  } else {
    for (const item of calc?.positions || []) rows.push({ type: 'position', item });
  }
  return rows;
}

// Überschriftenzeile für Los / Titel / Untertitel (volle Tabellenbreite, keine Beträge)
function drawLvTitleRow(doc, y, node, depth) {
  const kind = ['los', 'titel', 'untertitel'].includes(node?.kind) ? node.kind : 'titel';
  const text = lvTitleText(node);
  const isLos = kind === 'los';
  const isSub = kind === 'untertitel';
  const indent = 4 + (isSub ? 8 + Math.max(0, depth - 1) * 10 : 0);
  const font = isLos ? F.headingBold : kind === 'titel' ? F.heading : F.headingMedium;
  const size = isLos ? 10.2 : kind === 'titel' ? 9.6 : 8.7;
  const textW = WIDTH - indent - 6;
  doc.font(font).fontSize(size);
  const textH = doc.heightOfString(text || ' ', { width: textW, lineGap: 1.4 });
  const rowH = Math.max(isSub ? 19 : 24, Math.ceil(textH) + (isSub ? 9 : 11));
  // Überschrift nicht allein am Seitenende stehen lassen
  if (y + rowH + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
    y = drawTableHead(doc, y);
  }
  if (isLos) {
    doc.rect(LEFT, y, WIDTH, rowH).fill(C.tableHead);
    doc.rect(LEFT, y, WIDTH, 1.1).fill(C.forest);
  } else if (kind === 'titel') {
    doc.rect(LEFT, y, WIDTH, rowH).fill(C.soft);
    doc.rect(LEFT, y, WIDTH, 0.7).fill(C.brand);
  }
  doc
    .fillColor(isSub ? C.ink : C.forest)
    .font(font)
    .fontSize(size)
    .text(text, LEFT + indent, y + (rowH - textH) / 2 - 0.5, {
      width: textW,
      lineGap: 1.4,
    });
  doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.5).strokeColor(C.line).stroke();
  return y + rowH;
}

const DOC_FILENAMES = {
  kostenvoranschlag: 'Kostenvoranschlag',
  angebot: 'Angebot',
  auftragsbestaetigung: 'Auftragsbestaetigung',
};

export function kalkulationPdfFilename(docType, docNumber) {
  const base = DOC_FILENAMES[docType] || 'Dokument';
  const safe = String(docNumber || '').replace(/[^A-Za-z0-9_-]/g, '_');
  return `${base}_${safe}.pdf`;
}

// Zeichnet ein Kunden-Dokument (Kostenvoranschlag, Angebot oder Auftragsbestätigung) in ein PDFDocument
function drawKalkulationPdf(doc, { kalkulation, calc, document: docMeta, docType }) {
  const docLabel = KALK_DOC_LABELS[docType] || 'Dokument';
  const title = String(docLabel || 'Dokument').toUpperCase();

  // Titelzeile unter dem Briefpapier-Kopf: Dokumenttyp links, Nummer/Datum rechts
  doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text(title, LEFT, PAGE.titleTop, { lineBreak: false });
  const metaX = RIGHT - 190;
  doc.fillColor(C.ink).font(F.semibold).fontSize(8.6).text(`Nr. ${docMeta.doc_number}`, metaX, PAGE.titleTop + 2, {
    width: 190,
    align: 'right',
    lineBreak: false,
  });
  doc.fillColor(C.muted).font(F.body).fontSize(8.4).text(`Datum: ${fmtDate(docMeta.doc_date)}`, metaX, PAGE.titleTop + 15.5, {
    width: 190,
    align: 'right',
    lineBreak: false,
  });
  doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);

  // Empfänger links
  let y = PAGE.firstTop;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('EMPFÄNGER', LEFT, y, { characterSpacing: 1.2 });
  y += 12.5;
  const recipientLines = [kalkulation.client_name, kalkulation.client_address].filter(Boolean);
  const recipient = recipientLines.join('\n').trim();
  doc.fillColor(C.ink).font(F.body).fontSize(10.4);
  if (recipient) {
    const h = doc.heightOfString(recipient, { width: 250, lineGap: 2.4 });
    doc.text(recipient, LEFT, y, { width: 250, lineGap: 2.4 });
    y += h + 12;
  } else {
    doc.fillColor(C.muted).text('–', LEFT, y);
    y += 20;
  }

  // Vorhaben / Kalkulation rechts
  const rx = RIGHT - 215;
  const rw = 215;
  let ry = PAGE.firstTop;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('VORHABEN', rx, ry, { width: rw, characterSpacing: 1.2 });
  ry += 12.5;
  doc.fillColor(C.ink).font(F.heading).fontSize(10.4);
  const titleH = doc.heightOfString(kalkulation.title || '', { width: rw, lineGap: 1.5 });
  doc.text(kalkulation.title || '', rx, ry, { width: rw, lineGap: 1.5 });
  ry += titleH + 5;
  doc.fillColor(C.muted).font(F.body).fontSize(8.6);
  doc.text(`Kalkulation: ${kalkulation.kalkulation_number}`, rx, ry, { width: rw });
  ry += 11.5;
  if (kalkulation.site_address) {
    const siteH = doc.heightOfString(kalkulation.site_address, { width: rw, lineGap: 1.5 });
    doc.text(`Baustelle: ${kalkulation.site_address}`, rx, ry, { width: rw, lineGap: 1.5 });
    ry += siteH + 4;
  }
  if (kalkulation.project_number) {
    doc.text(`Projekt: ${kalkulation.project_number}`, rx, ry, { width: rw });
    ry += 11.5;
  }

  y = Math.max(y, ry) + 14;
  doc.fillColor(C.body).font(F.body).fontSize(10);
  const intro = INTRO_TEXT[docType] || INTRO_TEXT.angebot;
  const introH = doc.heightOfString(intro, { width: WIDTH, lineGap: 2.5 });
  if (y + introH > PAGE_BOTTOM - 40) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.text(intro, LEFT, y, { width: WIDTH, lineGap: 2.5 });
  y += introH + 16;

  // Positionstabelle: Gliederung (Los/Titel/Untertitel) und LV-Positionen (Kurz-/Langtext, Menge, Einheit, EP/GP netto)
  const lvRows = collectLvRows(kalkulation, calc);
  let positionCounter = 0;
  y = drawTableHead(doc, y);
  lvRows.forEach((row) => {
    if (row.type === 'title') {
      y = drawLvTitleRow(doc, y, row.title, row.depth);
      return;
    }
    positionCounter += 1;
    const it = row.item;
    const mainText = String(it.short_text || it.description || '');
    const subText =
      it.short_text && it.description && it.description !== it.short_text ? String(it.description) : '';
    doc.font(F.body).fontSize(9.5);
    const mainH = doc.heightOfString(mainText || ' ', { width: COLUMNS[1].w, lineGap: 1.4 });
    let subH = 0;
    if (subText) {
      doc.font(F.body).fontSize(8.4);
      subH = doc.heightOfString(subText, { width: COLUMNS[1].w, lineGap: 1.4 }) + 1;
    }
    const rowH = Math.max(22, Math.ceil(mainH + subH) + 10);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
      y = drawTableHead(doc, y);
    }
    doc.fillColor(C.muted).font(F.body).fontSize(8.4);
    doc.text(String(it.position_no || positionCounter), COLUMNS[0].x, y + 7, {
      width: COLUMNS[0].w,
      lineBreak: false,
    });
    doc.fillColor(C.ink).font(F.body).fontSize(9.5);
    doc.text(mainText, COLUMNS[1].x, y + 5.5, { width: COLUMNS[1].w, lineGap: 1.4 });
    if (subText) {
      doc.fillColor(C.muted).font(F.body).fontSize(8.4);
      doc.text(subText, COLUMNS[1].x, y + 5.5 + mainH + 1, { width: COLUMNS[1].w, lineGap: 1.4 });
    }
    doc.fillColor(C.ink).font(F.medium).fontSize(9.5);
    doc.text(fmtQty(it.quantity), COLUMNS[2].x, y + 5.5, { width: COLUMNS[2].w, align: 'right', lineBreak: false });
    doc.text(String(it.unit || ''), COLUMNS[3].x, y + 5.5, { width: COLUMNS[3].w, lineBreak: false });
    doc.text(fmtEuroUnit(it.unit_price), COLUMNS[4].x, y + 5.5, { width: COLUMNS[4].w, align: 'right', lineBreak: false });
    doc.text(fmtEuro(it.total_price), COLUMNS[5].x, y + 5.5, {
      width: COLUMNS[5].w,
      align: 'right',
      lineBreak: false,
    });
    y += rowH;
    doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.5).strokeColor(C.line).stroke();
  });

  // Summenblock rechts
  const totalsH = 82;
  if (y + totalsH + 10 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  y += 14;
  const tx = RIGHT - 245;
  const labelW = 140;
  const valueW = RIGHT - (tx + labelW);
  const totalRow = (label, value, { bold = false, strong = false } = {}) => {
    doc
      .font(bold ? F.semibold : F.body)
      .fontSize(strong ? 11.5 : 9.6)
      .fillColor(bold ? C.ink : C.muted);
    doc.text(label, tx, y, { width: labelW, align: 'left', lineBreak: false });
    doc
      .fillColor(C.ink)
      .font(strong ? F.headingBold : bold ? F.semibold : F.medium)
      .fontSize(strong ? 11.5 : 9.6);
    doc.text(value, tx + labelW, y, { width: valueW, align: 'right', lineBreak: false });
    y += strong ? 19 : 15;
  };
  totalRow('Zwischensumme netto', fmtEuro(calc?.net_total), { bold: true });
  totalRow(`Umsatzsteuer ${fmtQty(calc?.vat_rate)} %`, fmtEuro(calc?.vat_amount));
  doc.moveTo(tx, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(C.forest).stroke();
  y += 6;
  totalRow('Gesamtbetrag brutto', fmtEuro(calc?.gross_total), { bold: true, strong: true });

  // Hinweise
  y = Math.max(y + 12, y);
  if (kalkulation.note) {
    const note = String(kalkulation.note);
    doc.font(F.body).fontSize(9.4);
    const noteH = doc.heightOfString(note, { width: WIDTH, lineGap: 2.2 });
    if (y + 16 + noteH > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
    }
    doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('HINWEISE', LEFT, y, { characterSpacing: 1.2 });
    y += 12.5;
    doc.fillColor(C.body).font(F.body).fontSize(9.4);
    doc.text(note, LEFT, y, { width: WIDTH, lineGap: 2.2 });
    y += noteH + 14;
  }

  // Schlusstext + Gruß
  const closing = CLOSING_TEXT[docType] || CLOSING_TEXT.angebot;
  doc.font(F.body).fontSize(9.5);
  const closingH = doc.heightOfString(closing, { width: WIDTH, lineGap: 2.2 });
  if (y + closingH + 62 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(C.body).font(F.body).fontSize(9.5).text(closing, LEFT, y, { width: WIDTH, lineGap: 2.2 });
  y += closingH + 18;
  doc.fillColor(C.body).font(F.body).fontSize(10).text('Mit freundlichen Grüßen', LEFT, y);
  y += 24;
  doc.fillColor(C.ink).font(F.heading).fontSize(9.6).text('Sebastian Abel', LEFT, y);
  y += 13;
  if (kalkulation.project_number) {
    doc.fillColor(C.muted).font(F.body).fontSize(8.2).text(`Ihr Projekt: ${kalkulation.project_number}`, LEFT, y);
  }

  finishLetterDocument(doc, { title, meta: `Nr. ${docMeta.doc_number} · ${fmtDate(docMeta.doc_date)}` });
}

function createDocument(input) {
  const docLabel = KALK_DOC_LABELS[input.docType] || 'Dokument';
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: { Title: `${docLabel} ${input.document.doc_number}`, Author: 'Galamanager' },
  });
  registerBriefpapierFonts(doc);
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
