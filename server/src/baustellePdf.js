import PDFDocument from 'pdfkit';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishFormDocument,
} from './briefpapier.js';

// PDFs für die Baudurchführung: Zeitvorgabeliste (Stundenansatz je LV-Position) und
// Bedarfsliste (Material, Pflanzen, Geräte, Fremdleistungen, Entsorgung, Sonstiges).

const GREEN = C.forest;
const INK = C.ink;
const MUTED = C.muted;
const LINE = C.line;
const HEAD_BG = C.tableHead;
const LABEL = C.label;

const LEFT = PAGE.left;
const RIGHT = PAGE.right;
const WIDTH = PAGE.contentWidth;
const PAGE_BOTTOM = PAGE.formBottom;

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const hf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmtQty(n) {
  const v = Number(n);
  return Number.isFinite(v) ? nf.format(v) : '0';
}

function fmtHours(n) {
  const v = Number(n);
  return Number.isFinite(v) ? hf.format(v) : '0,00';
}

function fmtDate(value) {
  const d = value instanceof Date ? value : new Date(value || Date.now());
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

function cellParts(cell) {
  if (cell && typeof cell === 'object') return { text: cell.text ?? '', sub: cell.sub ?? '' };
  return { text: cell ?? '', sub: '' };
}

// Einheitliche Tabellenschrift wie in den LV-Dokumenten: Source Sans 3, 10 pt, enger Zeilenabstand
const TABLE_SIZE = 10;
const TABLE_LINE_GAP = 0.4;

function cellFontFor(col) {
  if (col.style === 'text') return F.semibold;
  if (col.style === 'pos') return F.body;
  return col.align === 'right' ? F.medium : F.body;
}

function measureRow(doc, cells, columns) {
  let max = 0;
  cells.forEach((cell, i) => {
    const col = columns[i];
    const { text, sub } = cellParts(cell);
    doc.font(cellFontFor(col)).fontSize(TABLE_SIZE);
    let h = doc.heightOfString(String(text || ' '), { width: col.w, lineGap: TABLE_LINE_GAP });
    if (sub) {
      doc.font(F.body).fontSize(TABLE_SIZE);
      h += 0.1 + doc.heightOfString(String(sub), { width: col.w, lineGap: TABLE_LINE_GAP });
    }
    if (h > max) max = h;
  });
  return Math.max(20, Math.ceil(max) + 8);
}

function drawHeaderRow(doc, y, columns) {
  doc.rect(LEFT, y, WIDTH, 20).fill(HEAD_BG);
  doc.fillColor(LABEL).font(F.heading).fontSize(7.1);
  for (const col of columns) {
    doc.text(col.label, col.x, y + 6.8, {
      width: col.w,
      align: col.align || 'left',
      lineBreak: false,
      characterSpacing: 0.45,
    });
  }
  return y + 20;
}

function drawCells(doc, y, cells, columns) {
  cells.forEach((cell, i) => {
    const col = columns[i];
    const { text, sub } = cellParts(cell);
    const cy = y + 5;
    const font = cellFontFor(col);
    const color = col.style === 'pos' ? MUTED : col.color || INK;
    doc.font(font).fontSize(TABLE_SIZE).fillColor(color);
    const hMain = doc.heightOfString(String(text || ' '), { width: col.w, lineGap: TABLE_LINE_GAP });
    doc.text(String(text ?? ''), col.x, cy, { width: col.w, align: col.align || 'left', lineGap: TABLE_LINE_GAP });
    if (sub) {
      doc.font(F.body).fontSize(TABLE_SIZE).fillColor(MUTED);
      doc.text(String(sub), col.x, cy + hMain + 0.1, {
        width: col.w,
        align: col.align || 'left',
        lineGap: TABLE_LINE_GAP,
      });
    }
  });
}

function emptyBlock(doc, y, text) {
  if (y + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(MUTED).font(F.italic).fontSize(9).text(text, LEFT + 2, y + 2, { width: WIDTH - 4 });
  return y + 22;
}

// Tabelle mit optionalen Gruppenzeilen ({ group: 'Titel', right: 'Summe' })
function drawTable(doc, y, columns, rows, emptyText) {
  if (!rows.length) return emptyBlock(doc, y, emptyText);
  if (y + 20 + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  y = drawHeaderRow(doc, y, columns);
  for (const row of rows) {
    if (row && row.group !== undefined) {
      const groupH = 20;
      if (y + groupH > PAGE_BOTTOM) {
        doc.addPage();
        y = PAGE.followTop;
        y = drawHeaderRow(doc, y, columns);
      }
      // Gliederungs-/Gruppenzeile schlicht wie im LV-PDF: kein Farbhintergrund, 10 pt
      doc.fillColor(INK).font(F.bold).fontSize(TABLE_SIZE);
      doc.text(String(row.group), LEFT + 4, y + 4, { width: WIDTH - 124, lineBreak: false, ellipsis: true });
      if (row.right) {
        doc.fillColor(INK).font(F.semibold).fontSize(TABLE_SIZE);
        doc.text(String(row.right), RIGHT - 114, y + 4, { width: 108, align: 'right', lineBreak: false });
      }
      doc.moveTo(LEFT, y + groupH).lineTo(RIGHT, y + groupH).lineWidth(0.5).strokeColor(LINE).stroke();
      y += groupH;
      continue;
    }
    const h = measureRow(doc, row, columns);
    if (y + h > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
      y = drawHeaderRow(doc, y, columns);
    }
    drawCells(doc, y, row, columns);
    doc.moveTo(LEFT, y + h).lineTo(RIGHT, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
    y += h;
  }
  return y;
}

function totalLine(doc, y, text) {
  if (y + 28 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(INK).font(F.semibold).fontSize(TABLE_SIZE).text(text, LEFT, y + 8, { width: WIDTH, align: 'right' });
  return y + 28;
}

function drawBoxes(doc, y, items) {
  const gap = 8;
  const boxH = 52;
  const boxW = (WIDTH - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const x = LEFT + i * (boxW + gap);
    doc.lineWidth(0.8);
    doc.roundedRect(x, y, boxW, boxH, 6).fillAndStroke(C.soft, LINE);
    doc.fillColor(LABEL).font(F.heading).fontSize(6.9).text(it.label, x + 9, y + 8, {
      width: boxW - 16,
      characterSpacing: 0.6,
      lineBreak: false,
    });
    doc.fillColor(it.color || INK).font(F.headingBold).fontSize(12.8).text(it.value, x + 9, y + 20, {
      width: boxW - 16,
      lineBreak: false,
    });
    if (it.sub) {
      doc.fillColor(MUTED).font(F.body).fontSize(7.5).text(it.sub, x + 9, y + 38, {
        width: boxW - 16,
        lineBreak: false,
      });
    }
  });
  return y + boxH;
}

function drawNote(doc, y, text) {
  if (y + 44 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(MUTED).font(F.italic).fontSize(8.5).text(text, LEFT, y, { width: WIDTH, lineGap: 1.5 });
  return doc.y;
}

// Dokumentkopf: Titel links, Projektinfos links, Stand/Metadaten rechts
function drawDocHeader(doc, { title, docLabel, project, metaLines = [], generatedAt }) {
  doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text(title, LEFT, PAGE.titleTop, { lineBreak: false });
  doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);

  let y = PAGE.firstTop;
  doc.fillColor(LABEL).font(F.heading).fontSize(7.2).text('PROJEKT', LEFT, y, { characterSpacing: 1.2 });
  y += 12.5;
  const projectTitle = [project.project_number, project.name].filter(Boolean).join(' · ') || 'Projekt';
  doc.fillColor(INK).font(F.heading).fontSize(11.8).text(projectTitle, LEFT, y, { width: 295, lineGap: 1.5 });
  y = doc.y + 2;
  if (project.client) {
    doc.fillColor(INK).font(F.body).fontSize(9.6).text(project.client, LEFT, y, { width: 295 });
    y = doc.y + 1;
  }
  if (project.address) {
    doc.fillColor(MUTED).font(F.body).fontSize(9).text(project.address, LEFT, y, { width: 295, lineGap: 1.5 });
    y = doc.y;
  }

  const rx = RIGHT - 215;
  let ry = PAGE.firstTop;
  doc.fillColor(LABEL).font(F.heading).fontSize(7.2).text(docLabel, rx, ry, {
    width: 215,
    align: 'right',
    characterSpacing: 1.2,
  });
  ry += 13;
  doc.fillColor(GREEN).font(F.heading).fontSize(11.8).text(`Stand: ${generatedAt || fmtDate(new Date())}`, rx, ry, {
    width: 215,
    align: 'right',
  });
  ry = doc.y + 3;
  doc.fillColor(MUTED).font(F.body).fontSize(8.6);
  for (const line of metaLines) {
    doc.text(line, rx, ry, { width: 215, align: 'right', lineGap: 1.4 });
    ry = doc.y + 1.5;
  }
  return Math.max(y, ry) + 12;
}

const ZV_COLS = [
  { label: 'POS.', x: LEFT + 4, w: 54, style: 'pos' },
  { label: 'KURZTEXT / BESCHREIBUNG', x: LEFT + 60, w: 202, style: 'text' },
  { label: 'MENGE', x: LEFT + 270, w: 44, align: 'right', style: 'value' },
  { label: 'EINHEIT', x: LEFT + 322, w: 36, style: 'value' },
  { label: 'h / EINHEIT', x: LEFT + 364, w: 46, align: 'right', style: 'value' },
  { label: 'STUNDEN', x: LEFT + 416, w: 50, align: 'right', style: 'value' },
];

const BL_COLS = [
  { label: 'BESCHREIBUNG', x: LEFT + 4, w: 304, style: 'text' },
  { label: 'MENGE', x: LEFT + 312, w: 68, align: 'right', style: 'value' },
  { label: 'EINHEIT', x: LEFT + 386, w: 80, style: 'value' },
];

/**
 * Zeitvorgabeliste als PDF: LV-Positionen mit Zeitansatz je Einheit und Soll-Stunden.
 */
export function sendZeitvorgabePdf(
  res,
  { project, kalkulation = null, entries = [], totals = {}, generatedBy = '', generatedAt = '' }
) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: {
      Title: `Zeitvorgabeliste ${project.project_number || ''}`.trim(),
      Author: 'Galamanager',
      Subject: `Zeitvorgabeliste ${project.name || ''}`.trim(),
    },
  });
  registerBriefpapierFonts(doc);

  const safeNo = String(project.project_number || 'Projekt').replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `Zeitvorgabeliste_${safeNo}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  let y = drawDocHeader(doc, {
    title: 'ZEITVORGABELISTE',
    docLabel: 'ZEITVORGABE',
    project,
    generatedAt,
    metaLines: [
      kalkulation ? `Vorkalkulation: ${kalkulation.kalkulation_number}` : 'Ohne verknüpfte Vorkalkulation',
      `Erstellt von: ${generatedBy || '–'}`,
    ],
  });

  y = drawBoxes(doc, y, [
    {
      label: 'POSITIONEN MIT ZEITANSATZ',
      value: `${fmtQty(totals.with_hours || 0)} von ${fmtQty(totals.positions || 0)}`,
      sub: kalkulation ? `Vorkalkulation ${kalkulation.kalkulation_number}` : 'aus dem Leistungsverzeichnis',
    },
    {
      label: 'SOLL-STUNDEN GESAMT',
      value: `${fmtHours(totals.hours || 0)} h`,
      sub: 'Summe der Positionsstunden',
    },
  ]);
  y += 16;

  const rows = entries.map((e) => {
    if (e.kind === 'title') {
      return {
        group: `${'   '.repeat(e.depth || 0)}${e.label}`,
        right: e.hours > 0 ? `${fmtHours(e.hours)} h` : '',
      };
    }
    const subParts = [];
    if (e.short_text && e.description) subParts.push(e.description);
    if (e.lohn_sub) subParts.push(`Lohnansatz: ${e.lohn_sub}`);
    const ansatz =
      e.ansatz_per_unit !== null && e.ansatz_per_unit !== undefined
        ? fmtQty(e.ansatz_per_unit)
        : e.hours !== null && e.quantity > 0
          ? fmtQty(e.hours / e.quantity)
          : '–';
    return [
      e.position_no || '–',
      { text: e.short_text || e.description || '–', sub: subParts.join(' · ') },
      fmtQty(e.quantity),
      e.unit || '–',
      ansatz,
      e.hours !== null && e.hours !== undefined ? `${fmtHours(e.hours)} h` : '–',
    ];
  });

  y = drawTable(doc, y, ZV_COLS, rows, 'Keine Positionen im Leistungsverzeichnis vorhanden.');
  if (entries.length) y = totalLine(doc, y, `Summe Soll-Stunden: ${fmtHours(totals.hours || 0)} h`);
  drawNote(
    doc,
    y + 14,
    'Hinweis: Der Zeitansatz je Einheit und die Soll-Stunden stammen aus der Vorkalkulation. Die Zeitvorgabe dient als Orientierung für die Baudurchführung; tatsächlich geleistete Stunden werden im Bautagebuch erfasst.'
  );

  finishFormDocument(doc, {
    title: 'ZEITVORGABELISTE',
    meta: [project.project_number, generatedAt ? `Stand: ${generatedAt}` : ''].filter(Boolean).join(' · '),
    footerLeft: ['Zeitvorgabeliste', project.project_number, 'Galamanager'].filter(Boolean).join(' · '),
  });
  doc.end();
}

/**
 * Bedarfsliste als PDF: aggregierte Material-, Pflanzen-, Geräte- und sonstige Bedarfe aus der Vorkalkulation.
 */
export function sendBedarfslistePdf(
  res,
  { project, kalkulation = null, groups = [], totals = {}, generatedBy = '', generatedAt = '' }
) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: {
      Title: `Bedarfsliste ${project.project_number || ''}`.trim(),
      Author: 'Galamanager',
      Subject: `Bedarfsliste ${project.name || ''}`.trim(),
    },
  });
  registerBriefpapierFonts(doc);

  const safeNo = String(project.project_number || 'Projekt').replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `Bedarfsliste_${safeNo}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  let y = drawDocHeader(doc, {
    title: 'BEDARFSLISTE',
    docLabel: 'BEDARF',
    project,
    generatedAt,
    metaLines: [
      kalkulation ? `Vorkalkulation: ${kalkulation.kalkulation_number}` : '',
      `Erstellt von: ${generatedBy || '–'}`,
    ].filter(Boolean),
  });

  y = drawBoxes(doc, y, [
    {
      label: 'BEDARFSPOSITIONEN',
      value: fmtQty(totals.items || 0),
      sub: `${fmtQty(totals.groups || 0)} ${Number(totals.groups) === 1 ? 'Kostenart' : 'Kostenarten'}`,
    },
    {
      label: 'VORKALKULATION',
      value: kalkulation?.kalkulation_number || '–',
      sub: kalkulation?.title || 'mit dem Projekt verknüpft',
    },
  ]);
  y += 16;

  const rows = [];
  for (const group of groups) {
    rows.push({ group: `${group.label} (${group.rows.length})` });
    for (const r of group.rows) {
      rows.push([
        {
          text: r.description || '–',
          sub: r.positions?.length ? `LV-Pos. ${r.positions.join(', ')}` : '',
        },
        fmtQty(r.quantity),
        r.unit || '–',
      ]);
    }
  }

  y = drawTable(
    doc,
    y,
    BL_COLS,
    rows,
    'In der verknüpften Vorkalkulation sind keine Bedarfsbestandteile (Material, Pflanzen, Geräte usw.) hinterlegt.'
  );
  drawNote(
    doc,
    y + 14,
    'Hinweis: Die Mengen ergeben sich aus den Bestandteilen der Vorkalkulation × LV-Menge, ohne Verluste, Verschnitt und Zuschläge. Lohnansätze und Zeitvorgaben enthält die Zeitvorgabeliste.'
  );

  finishFormDocument(doc, {
    title: 'BEDARFSLISTE',
    meta: [project.project_number, generatedAt ? `Stand: ${generatedAt}` : ''].filter(Boolean).join(' · '),
    footerLeft: ['Bedarfsliste', project.project_number, 'Galamanager'].filter(Boolean).join(' · '),
  });
  doc.end();
}
