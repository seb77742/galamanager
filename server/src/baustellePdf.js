import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

// PDFs für die Baudurchführung: Zeitvorgabeliste (Stundenansatz je LV-Position) und
// Bedarfsliste (Material, Pflanzen, Geräte, Fremdleistungen, Entsorgung, Sonstiges).

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';
const HEAD_BG = '#edf5ef';
const GROUP_BG = '#f4f8f5';

const LEFT = 50;
const RIGHT = 545;
const WIDTH = RIGHT - LEFT;
const PAGE_BOTTOM = 752;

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

function measureRow(doc, cells, columns) {
  let max = 0;
  cells.forEach((cell, i) => {
    const col = columns[i];
    const { text, sub } = cellParts(cell);
    doc.font('Helvetica').fontSize(9);
    let h = doc.heightOfString(String(text || ' '), { width: col.w, lineGap: 1 });
    if (sub) {
      doc.font('Helvetica').fontSize(8);
      h += 1 + doc.heightOfString(String(sub), { width: col.w, lineGap: 1 });
    }
    if (h > max) max = h;
  });
  return Math.ceil(max) + 10;
}

function drawHeaderRow(doc, y, columns) {
  doc.rect(LEFT, y, WIDTH, 20).fill(HEAD_BG);
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5);
  for (const col of columns) {
    doc.text(col.label, col.x, y + 6.5, { width: col.w, align: col.align || 'left', lineBreak: false });
  }
  return y + 20;
}

function drawCells(doc, y, cells, columns) {
  cells.forEach((cell, i) => {
    const col = columns[i];
    const { text, sub } = cellParts(cell);
    const cy = y + 5;
    doc.font('Helvetica').fontSize(9).fillColor(col.color || INK);
    doc.text(String(text ?? ''), col.x, cy, { width: col.w, align: col.align || 'left', lineGap: 1 });
    if (sub) {
      const hMain = doc.heightOfString(String(text || ' '), { width: col.w, lineGap: 1 });
      doc.font('Helvetica').fontSize(8).fillColor(MUTED);
      doc.text(String(sub), col.x, cy + hMain + 1, { width: col.w, align: col.align || 'left', lineGap: 1 });
    }
  });
}

function emptyBlock(doc, y, text) {
  if (y + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(text, LEFT + 2, y + 2, { width: WIDTH - 4 });
  return y + 22;
}

// Tabelle mit optionalen Gruppenzeilen ({ group: 'Titel', right: 'Summe' })
function drawTable(doc, y, columns, rows, emptyText) {
  if (!rows.length) return emptyBlock(doc, y, emptyText);
  if (y + 20 + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  y = drawHeaderRow(doc, y, columns);
  for (const row of rows) {
    if (row && row.group !== undefined) {
      if (y + 24 > PAGE_BOTTOM) {
        doc.addPage();
        y = 60;
        y = drawHeaderRow(doc, y, columns);
      }
      doc.rect(LEFT, y, WIDTH, 24).fill(GROUP_BG);
      doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(9.5);
      doc.text(String(row.group), LEFT + 6, y + 7, { width: WIDTH - 124, lineBreak: false, ellipsis: true });
      if (row.right) {
        doc.fillColor(INK).font('Helvetica-Bold').fontSize(9);
        doc.text(String(row.right), RIGHT - 114, y + 7.5, { width: 108, align: 'right', lineBreak: false });
      }
      doc.moveTo(LEFT, y + 24).lineTo(RIGHT, y + 24).lineWidth(0.5).strokeColor(LINE).stroke();
      y += 24;
      continue;
    }
    const h = measureRow(doc, row, columns);
    if (y + h > PAGE_BOTTOM) {
      doc.addPage();
      y = 60;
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
    y = 60;
  }
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(text, LEFT, y + 8, { width: WIDTH, align: 'right' });
  return y + 28;
}

function drawBoxes(doc, y, items) {
  const gap = 8;
  const boxH = 52;
  const boxW = (WIDTH - gap * (items.length - 1)) / items.length;
  items.forEach((it, i) => {
    const x = LEFT + i * (boxW + gap);
    doc.lineWidth(0.8);
    doc.roundedRect(x, y, boxW, boxH, 6).fillAndStroke('#fbfdfb', LINE);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7).text(it.label, x + 9, y + 8, {
      width: boxW - 16,
      characterSpacing: 0.5,
      lineBreak: false,
    });
    doc.fillColor(it.color || INK).font('Helvetica-Bold').fontSize(13).text(it.value, x + 9, y + 20, {
      width: boxW - 16,
      lineBreak: false,
    });
    if (it.sub) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(it.sub, x + 9, y + 38, {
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
    y = 60;
  }
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5).text(text, LEFT, y, { width: WIDTH, lineGap: 1.5 });
  return doc.y;
}

// Dokumentkopf: Logo links, Titel rechts, Projektinfos links, Stand/Metadaten rechts
function drawDocHeader(doc, { title, docLabel, project, metaLines = [], generatedAt }) {
  if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, LEFT, 40, { width: 132 });
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(22).text(title, 280, 44, { width: 265, align: 'right' });
  doc.moveTo(LEFT, 108).lineTo(RIGHT, 108).lineWidth(1.5).strokeColor(GREEN).stroke();

  let y = 122;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('PROJEKT', LEFT, y, { characterSpacing: 1 });
  y += 13;
  const projectTitle = [project.project_number, project.name].filter(Boolean).join(' · ') || 'Projekt';
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(12.5).text(projectTitle, LEFT, y, { width: 300 });
  y = doc.y + 2;
  if (project.client) {
    doc.fillColor(INK).font('Helvetica').fontSize(10).text(project.client, LEFT, y, { width: 300 });
    y = doc.y + 1;
  }
  if (project.address) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(9.5).text(project.address, LEFT, y, { width: 300, lineGap: 1 });
    y = doc.y;
  }

  let ry = 122;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text(docLabel, 330, ry, {
    width: 215,
    align: 'right',
    characterSpacing: 1,
  });
  ry += 14;
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(12).text(`Stand: ${generatedAt || fmtDate(new Date())}`, 310, ry, {
    width: 235,
    align: 'right',
  });
  ry = doc.y + 3;
  for (const line of metaLines) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(line, 300, ry, { width: 245, align: 'right' });
    ry = doc.y + 1;
  }
  return Math.max(y, ry) + 12;
}

function drawFooters(doc, leftParts) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8);
    const leftText = leftParts.filter(Boolean).join(' · ');
    doc.text(leftText, LEFT, 806, { width: 360, lineBreak: false });
    doc.text(`Seite ${i + 1} von ${range.count}`, RIGHT - 120, 806, { width: 120, align: 'right', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }
}

const ZV_COLS = [
  { label: 'POS.', x: LEFT + 6, w: 38 },
  { label: 'KURZTEXT / BESCHREIBUNG', x: LEFT + 48, w: 240 },
  { label: 'MENGE', x: LEFT + 296, w: 48, align: 'right' },
  { label: 'EINHEIT', x: LEFT + 350, w: 42 },
  { label: 'h / EINHEIT', x: LEFT + 396, w: 46, align: 'right' },
  { label: 'STUNDEN', x: LEFT + 446, w: 49, align: 'right' },
];

const BL_COLS = [
  { label: 'BESCHREIBUNG', x: LEFT + 6, w: 330 },
  { label: 'MENGE', x: LEFT + 340, w: 70, align: 'right' },
  { label: 'EINHEIT', x: LEFT + 416, w: 79 },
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

  drawFooters(doc, ['Zeitvorgabeliste', project.project_number, 'Galamanager']);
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

  drawFooters(doc, ['Bedarfsliste', project.project_number, 'Galamanager']);
  doc.end();
}
