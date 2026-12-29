import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Gemeinsames Erscheinungsbild für alle Galamanager-PDFs auf Basis des Briefpapiers
// "Variante 02 · Blattwerk" (Foto-Kopf, grüner Abschluss, klare Fußzeile).

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(__dirname, 'assets');

export const mm = (value) => (value * 72) / 25.4;

export const C = {
  brand: '#86BF59',
  brandBright: '#9AD06C',
  forest: '#123D2E',
  ink: '#1E2B24',
  body: '#26332C',
  muted: '#65746B',
  label: '#377257',
  footerInk: '#1A2A21',
  footerText: '#4C5C53',
  line: '#D6E3D3',
  footerLine: '#CFE0C5',
  soft: '#F3F8EF',
  tableHead: '#EEF5E9',
  white: '#FFFFFF',
  danger: '#B91C1C',
  dangerBg: '#FDECEC',
  dangerLine: '#FECACA',
  amber: '#B45309',
};

export const F = {
  body: 'SS3',
  medium: 'SS3-Medium',
  semibold: 'SS3-Semibold',
  bold: 'SS3-Bold',
  italic: 'SS3-Italic',
  heading: 'Manrope-SemiBold',
  headingBold: 'Manrope-Bold',
  headingMedium: 'Manrope-Medium',
};

const FONT_FILES = {
  [F.body]: 'SourceSans3-Regular.ttf',
  [F.medium]: 'SourceSans3-Medium.ttf',
  [F.semibold]: 'SourceSans3-Semibold.ttf',
  [F.bold]: 'SourceSans3-Bold.ttf',
  [F.italic]: 'SourceSans3-Italic.ttf',
  [F.heading]: 'Manrope-SemiBold.ttf',
  [F.headingBold]: 'Manrope-Bold.ttf',
  [F.headingMedium]: 'Manrope-Medium.ttf',
};

export const PAGE = {
  width: mm(210),
  height: mm(297),
  left: mm(22),
  right: mm(188),
  contentWidth: mm(166),
  headerHeight: mm(54),
  stripeTop: mm(53.2),
  stripeHeight: mm(1.4),
  footerLineY: mm(266),
  footerTextY: mm(270.6),
  // Erste Seite: großer Dokumenttitel unter dem Briefpapier-Kopf
  titleTop: 170,
  ruleTop: 202,
  firstTop: 214,
  // Folgeseiten: kompakter Kopf
  compactLineTop: 82,
  followTop: 108,
  // Untergrenzen für Inhalte
  letterBottom: 736,
  formBottom: 768,
  docFooterTop: 806,
};

export const IMAGES = {
  header: path.join(ASSETS, 'briefpapier-kopf.jpg'),
  logoWhite: path.join(ASSETS, 'abel-logo-weiss.png'),
  logoGreen: path.join(ASSETS, 'abel-logo.png'),
};

/** Registriert die Briefpapier-Schriften auf einem PDFKit-Dokument. */
export function registerBriefpapierFonts(doc) {
  for (const [name, file] of Object.entries(FONT_FILES)) {
    doc.registerFont(name, path.join(ASSETS, 'fonts', file));
  }
  return doc;
}

/** Vollständiger Briefpapier-Kopf (Foto, weißes Logo, Kontakt, grüner Abschluss). */
export function drawFullLetterheadHeader(doc) {
  doc.save();
  if (fs.existsSync(IMAGES.header)) {
    doc.image(IMAGES.header, 0, 0, { width: PAGE.width, height: PAGE.headerHeight });
  } else {
    doc.rect(0, 0, PAGE.width, PAGE.headerHeight).fill(C.forest);
  }
  // Grüner Abschlussstreifen
  doc.rect(0, PAGE.stripeTop, PAGE.width, PAGE.stripeHeight).fill(C.brand);
  // Weiße Wortmarke
  if (fs.existsSync(IMAGES.logoWhite)) {
    doc.image(IMAGES.logoWhite, PAGE.left, mm(13), { width: mm(46) });
  }
  // Kontaktblock rechts
  const blockW = mm(86);
  const bx = PAGE.right - blockW;
  let by = mm(14.2);
  doc.fillColor(C.white).font(F.heading).fontSize(8.7).text('Sebastian Abel', bx, by, {
    width: blockW,
    align: 'right',
    lineBreak: false,
  });
  by += 10.9 + 3.2;
  doc.font(F.body).fontSize(8.05);
  const lines = [
    'In der Clamm 14 · 68766 Hockenheim',
    'Tel.: 0176 45605713 · info@abel-galabau.de',
    'www.abel-galabau.de',
  ];
  for (const line of lines) {
    doc.fillColor(C.white).text(line, bx, by, { width: blockW, align: 'right', lineBreak: false });
    by += 12.24;
  }
  doc.restore();
}

/** Kompakter Kopf für Folgeseiten (grüne Wortmarke, Titel/Metadaten, feine Linie). */
export function drawCompactHeader(doc, { title = '', meta = '' } = {}) {
  doc.save();
  if (fs.existsSync(IMAGES.logoGreen)) {
    doc.image(IMAGES.logoGreen, PAGE.left, 29, { width: 94 });
  }
  const rightW = PAGE.contentWidth - 110;
  const rx = PAGE.right - rightW;
  if (title) {
    doc.fillColor(C.forest).font(F.heading).fontSize(9).text(title, rx, 35, {
      width: rightW,
      align: 'right',
      lineBreak: false,
    });
  }
  if (meta) {
    doc.fillColor(C.muted).font(F.body).fontSize(8).text(meta, rx, 48.5, {
      width: rightW,
      align: 'right',
      lineBreak: false,
    });
  }
  doc.rect(PAGE.left, PAGE.compactLineTop, PAGE.contentWidth, 0.5).fill(C.footerLine);
  doc.rect(PAGE.left, PAGE.compactLineTop - 0.4, mm(22), 1.3).fill(C.forest);
  doc.restore();
}

function drawKeyValue(doc, x, y, key, value) {
  doc.font(F.semibold).fontSize(7.05).fillColor(C.footerText).text(key, x, y, { lineBreak: false });
  const keyW = doc.widthOfString(key);
  doc.font(F.body).fontSize(7.05).fillColor(C.footerText).text(value, x + keyW, y, { lineBreak: false });
}

/** Vollständige Briefpapier-Fußzeile (Kontakt, Steuer, Bank) wie auf dem Briefpapier. */
export function drawLetterFooter(doc, { page = 1, pages = 1 } = {}) {
  doc.save();
  const oldBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;

  doc.rect(PAGE.left, PAGE.footerLineY, PAGE.contentWidth, mm(0.3)).fill(C.footerLine);

  const y0 = PAGE.footerTextY;
  const lineGap = 10.1;

  // Spalte 1: Kontakt
  doc.fillColor(C.footerInk).font(F.headingBold).fontSize(7.35).text('Sebastian Abel', PAGE.left, y0, {
    lineBreak: false,
  });
  doc.fillColor(C.footerText).font(F.body).fontSize(7.05);
  let y = y0 + lineGap + 1.0;
  for (const line of ['In der Clamm 14 · 68766 Hockenheim', 'Tel.: 0176 45605713', 'info@abel-galabau.de']) {
    doc.text(line, PAGE.left, y, { lineBreak: false });
    y += lineGap;
  }

  // Spalte 2: Steuer
  const xTax = mm(79);
  drawKeyValue(doc, xTax, y0, 'USt-IdNr.:', ' DE462917795');
  drawKeyValue(doc, xTax, y0 + lineGap, 'Steuernummer:', ' 43100/02301');
  doc.font(F.body).fontSize(7.05).fillColor(C.footerText).text('Amtsgericht Schwetzingen', xTax, y0 + lineGap * 2, {
    lineBreak: false,
  });

  // Spalte 3: Bankverbindung
  const xBank = mm(126);
  doc.font(F.body).fontSize(7.05).fillColor(C.footerText).text('Postbank Ndl der Deutsche Bank', xBank, y0, {
    lineBreak: false,
  });
  drawKeyValue(doc, xBank, y0 + lineGap, 'IBAN:', ' DE58 5707 0395 0068 3466 00');
  drawKeyValue(doc, xBank, y0 + lineGap * 2, 'BIC:', ' DEUTDE5MP28');

  if (pages > 1) {
    doc
      .font(F.body)
      .fontSize(7.05)
      .fillColor(C.muted)
      .text(`Seite ${page} von ${pages}`, xBank, y0 + lineGap * 2 + 11, {
        width: mm(62),
        align: 'right',
        lineBreak: false,
      });
  }

  doc.page.margins.bottom = oldBottom;
  doc.restore();
}

/** Schmale Dokument-Fußzeile für Formulare und interne Dokumente (ohne Kontakt/Steuer/Bank). */
export function drawDocFooter(doc, { page = 1, pages = 1, leftText = '' } = {}) {
  doc.save();
  const oldBottom = doc.page.margins.bottom;
  doc.page.margins.bottom = 0;
  doc.fillColor(C.muted).font(F.body).fontSize(7.05);
  doc.text(leftText, PAGE.left, PAGE.docFooterTop, {
    width: PAGE.contentWidth - 92,
    align: 'left',
    lineBreak: false,
  });
  doc.text(`Seite ${page} von ${pages}`, PAGE.right - 92, PAGE.docFooterTop, {
    width: 92,
    align: 'right',
    lineBreak: false,
  });
  doc.page.margins.bottom = oldBottom;
  doc.restore();
}

/**
 * Briefpapier-Kopf und -Fußzeile nach dem Zeichnen des Inhalts auf alle Seiten legen.
 * Seite 1 erhält den Foto-Kopf, Folgeseiten den kompakten Kopf; die Fußzeile enthält
 * Kontaktdaten, Steuer und Bankverbindung.
 */
export function finishLetterDocument(doc, { title = '', meta = '' } = {}) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    if (i === 0) drawFullLetterheadHeader(doc);
    else drawCompactHeader(doc, { title, meta });
    drawLetterFooter(doc, { page: i + 1, pages: range.count });
  }
  doc.switchToPage(range.start);
}

/**
 * Kopfzeile für Formulare und interne Dokumente: Foto-Kopf auf Seite 1,
 * kompakter Kopf auf Folgeseiten und schmale Dokument-Fußzeile ohne Kontakt/Steuer/Bank.
 */
export function finishFormDocument(doc, { title = '', meta = '', footerLeft = '' } = {}) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    if (i === 0) drawFullLetterheadHeader(doc);
    else drawCompactHeader(doc, { title, meta });
    drawDocFooter(doc, { page: i + 1, pages: range.count, leftText: footerLeft });
  }
  doc.switchToPage(range.start);
}
