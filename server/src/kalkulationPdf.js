import PDFDocument from 'pdfkit';
import { KALK_DOC_LABELS } from './kalkulationCalc.js';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishLetterDocument,
} from './briefpapier.js';
import { paymentTermsText } from '../../shared/zahlungsbedingungen.js';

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

// Absatztext mit Seitenumbruch zeichnen (Leerzeilen trennen Absätze)
function drawFlowText(doc, text, y, { fontSize = 10, lineGap = 2.5, color = C.body, width = WIDTH, x = LEFT, gapAfter = 14 } = {}) {
  const value = String(text || '').trim();
  if (!value) return y;
  const paragraphs = value
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (paragraphs.length === 0) return y;
  for (const para of paragraphs) {
    doc.font(F.body).fontSize(fontSize);
    const h = doc.heightOfString(para, { width, lineGap });
    if (y + h > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
    }
    doc.fillColor(color).font(F.body).fontSize(fontSize);
    doc.text(para, x, y, { width, lineGap });
    y += h + 5;
  }
  return y + gapAfter - 5;
}

// Abschnitt mit kleiner Überschrift (z. B. VORBEMERKUNGEN, NACHBEMERKUNGEN, ZAHLUNGSBEDINGUNGEN)
function drawSectionText(doc, label, text, y, options = {}) {
  const value = String(text || '').trim();
  if (!value) return y;
  if (label) {
    if (y + 26 > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
    }
    doc.fillColor(C.label).font(F.heading).fontSize(7.2).text(label, LEFT, y, { characterSpacing: 1.2 });
    y += 12.5;
  }
  return drawFlowText(doc, value, y, { fontSize: 9.6, lineGap: 2.3, ...options });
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
  // POS-Spalte breit genug für 10-stellige OZ bei 10 pt (z. B. 01.01.0010)
  { key: 'pos', label: 'POS.', x: LEFT + 2, w: 54, align: 'left' },
  { key: 'desc', label: 'BEZEICHNUNG', x: LEFT + 60, w: 162, align: 'left' },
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

// Überschriftenzeile für Los / Titel / Untertitel: Text beginnt in der Spalte „Bezeichnung“ wie die Positionen,
// schlicht in 10 pt ohne Farbfläche (Lexware-Stil)
function drawLvTitleRow(doc, y, node) {
  const kind = ['los', 'titel', 'untertitel'].includes(node?.kind) ? node.kind : 'titel';
  const isSub = kind === 'untertitel';
  const no = String(node?.title_no || '').trim();
  const name = String(node?.name || '').trim();
  // Ordnungszahl in der Spalte „POS.“ (linksbündig wie die Positionsnummern), Bezeichnung in der Spalte „BEZEICHNUNG“
  const numX = COLUMNS[0].x;
  const nameX = COLUMNS[1].x;
  const nameW = RIGHT - nameX - 2;
  // Einheitlich Source Sans 3 wie die Positionstexte (statt Manrope), nur Gewicht/Schnitt variiert
  const font = isSub ? F.semibold : F.bold;
  const size = 10;
  doc.font(font).fontSize(size);
  const textH = doc.heightOfString(name || ' ', { width: nameW, lineGap: 0.8 });
  const padTop = isSub ? 3 : 4;
  const padBottom = 2;
  const rowH = Math.max(isSub ? 16 : 19, Math.ceil(textH) + padTop + padBottom);
  // Überschrift nicht allein am Seitenende stehen lassen
  if (y + rowH + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
    y = drawTableHead(doc, y);
  }
  if (no) doc.fillColor(C.ink).font(font).fontSize(size).text(no, numX, y + padTop, { lineBreak: false });
  if (name) {
    doc.fillColor(C.ink).font(font).fontSize(size).text(name, nameX, y + padTop, {
      width: nameW,
      lineGap: 0.8,
    });
  }
  return y + rowH;
}

const DOC_FILENAMES = {
  kostenvoranschlag: 'Kostenvoranschlag',
  angebot: 'Angebot',
  auftragsbestaetigung: 'Auftragsbestaetigung',
};

const NACHTRAG_DOC_FILENAMES = {
  kostenvoranschlag: 'Nachtragskostenvoranschlag',
  angebot: 'Nachtragsangebot',
  auftragsbestaetigung: 'Nachtragsauftragsbestaetigung',
};

// Dokumentbezeichnung für die PDF-Ausgabe (Nachträge mit Vorsatz „Nachtrags…“)
export function kalkulationDocumentLabel(docType, kind = 'kalkulation') {
  if (kind === 'nachtrag') {
    if (docType === 'kostenvoranschlag') return 'Nachtragskostenvoranschlag';
    if (docType === 'angebot') return 'Nachtragsangebot';
    if (docType === 'auftragsbestaetigung') return 'Nachtragsauftragsbestaetigung';
    return `Nachtrag – ${KALK_DOC_LABELS[docType] || 'Dokument'}`;
  }
  return KALK_DOC_LABELS[docType] || 'Dokument';
}

export function kalkulationPdfFilename(docType, docNumber, kind = 'kalkulation') {
  const base =
    kind === 'nachtrag'
      ? NACHTRAG_DOC_FILENAMES[docType] || 'Nachtrag'
      : DOC_FILENAMES[docType] || 'Dokument';
  const safe = String(docNumber || '').replace(/[^A-Za-z0-9_-]/g, '_');
  return `${base}_${safe}.pdf`;
}

// Zeichnet ein Kunden-Dokument (Kostenvoranschlag, Angebot oder Auftragsbestätigung) in ein PDFDocument
function drawKalkulationPdf(doc, { kalkulation, calc, document: docMeta, docType }) {
  const docLabel = kalkulationDocumentLabel(docType, kalkulation?.kind);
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
  // Anschreiben auf Seite 1 (eigener Text ersetzt den Standardtext)
  const anschreibenText = String(kalkulation.anschreiben || '').trim() || INTRO_TEXT[docType] || INTRO_TEXT.angebot;
  y = drawFlowText(doc, anschreibenText, y, { fontSize: 10, lineGap: 2.5, gapAfter: 14 });
  // Vorbemerkungen vor dem LV
  y = drawSectionText(doc, 'VORBEMERKUNGEN', kalkulation.vorbemerkungen, y, { gapAfter: 14 });

  // Positionstabelle: Gliederung (Los/Titel/Untertitel) und LV-Positionen (Kurz-/Langtext, Menge, Einheit, EP/GP netto)
  if (y + 64 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  const lvRows = collectLvRows(kalkulation, calc);
  let positionCounter = 0;
  y = drawTableHead(doc, y);
  const POS_SIZE = 10;
  const LINE_GAP = 0.4;
  lvRows.forEach((row) => {
    if (row.type === 'title') {
      y = drawLvTitleRow(doc, y, row.title);
      return;
    }
    positionCounter += 1;
    const it = row.item;
    const mainText = String(it.short_text || it.description || '');
    const subText =
      it.short_text && it.description && it.description !== it.short_text ? String(it.description) : '';
    doc.font(F.semibold).fontSize(POS_SIZE);
    const mainH = doc.heightOfString(mainText || ' ', { width: COLUMNS[1].w, lineGap: LINE_GAP });
    let subH = 0;
    if (subText) {
      doc.font(F.body).fontSize(POS_SIZE);
      subH = doc.heightOfString(subText, { width: COLUMNS[1].w, lineGap: LINE_GAP });
    }
    const rowH = Math.max(20, Math.ceil(mainH + subH) + 8);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
      y = drawTableHead(doc, y);
    }
    // Positionsnummern alle linksbündig auf einer Zeile, gleiche Schriftgröße (10 pt) wie der übrige Tabellentext
    doc.fillColor(C.muted).font(F.body).fontSize(POS_SIZE);
    doc.text(String(it.position_no || positionCounter), COLUMNS[0].x, y + 5, { lineBreak: false });
    doc.fillColor(C.ink).font(F.semibold).fontSize(POS_SIZE);
    doc.text(mainText, COLUMNS[1].x, y + 5, { width: COLUMNS[1].w, lineGap: LINE_GAP });
    if (subText) {
      doc.fillColor(C.muted).font(F.body).fontSize(POS_SIZE);
      doc.text(subText, COLUMNS[1].x, y + 5 + mainH + 0.1, { width: COLUMNS[1].w, lineGap: LINE_GAP });
    }
    doc.fillColor(C.ink).font(F.medium).fontSize(POS_SIZE);
    doc.text(fmtQty(it.quantity), COLUMNS[2].x, y + 5, { width: COLUMNS[2].w, align: 'right', lineBreak: false });
    doc.text(String(it.unit || ''), COLUMNS[3].x, y + 5, { width: COLUMNS[3].w, lineBreak: false });
    doc.text(fmtEuroUnit(it.unit_price), COLUMNS[4].x, y + 5, { width: COLUMNS[4].w, align: 'right', lineBreak: false });
    doc.text(fmtEuro(it.total_price), COLUMNS[5].x, y + 5, {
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

  // Nachbemerkungen (nach dem LV), Hinweise und Zahlungsbedingungen
  y = Math.max(y + 12, y);
  y = drawSectionText(doc, 'NACHBEMERKUNGEN', kalkulation.nachbemerkungen, y, { gapAfter: 14 });
  y = drawSectionText(doc, 'HINWEISE', kalkulation.note, y, { gapAfter: 14 });
  y = drawSectionText(doc, 'ZAHLUNGSBEDINGUNGEN', paymentTermsText(kalkulation), y, { gapAfter: 16 });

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
  const docLabel = kalkulationDocumentLabel(input.docType, input.kalkulation?.kind);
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
