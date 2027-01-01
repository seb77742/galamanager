import PDFDocument from 'pdfkit';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishFormDocument,
} from './briefpapier.js';

const GREEN = C.forest;
const INK = C.ink;
const MUTED = C.muted;
const LINE = C.line;
const AMBER = C.amber;
const HEAD_BG = C.tableHead;
const LABEL = C.label;

const LEFT = PAGE.left;
const RIGHT = PAGE.right;
const WIDTH = PAGE.contentWidth;
const PAGE_BOTTOM = PAGE.formBottom;

const ORIGIN_LABEL = {
  vom_lager: 'Vom Lager',
  zum_lager: 'Zum Lager',
  lieferant: 'Lieferant',
};
const KIND_LABEL = { geraet: 'Gerät', kleingeraet: 'Kleingerät' };

const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const hf = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function fmtQty(n) {
  const v = Number(n);
  return Number.isFinite(v) ? nf.format(v) : '0';
}

// Stunden immer mit zwei Nachkommastellen (wie in der Oberfläche: „4,00 h“)
function fmtHours(n) {
  const v = Number(n);
  return Number.isFinite(v) ? hf.format(v) : '0,00';
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

// 'YYYY-MM-DD' → 'dd.MM.yyyy' (ohne Zeitzonen-Umrechnung)
function fmtDateParts(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

// 'YYYY-MM-DD' → 'Montag, 3. Juni 2031'
function fmtDateLong(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

function fmtDate(value) {
  const d = value instanceof Date ? value : new Date(value);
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

function sectionHeading(doc, y, title, subtitle) {
  // Platz für Überschrift + Tabellenkopf + mindestens eine Zeile
  if (y + 112 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(GREEN).font(F.heading).fontSize(12.3).text(title, LEFT, y);
  if (subtitle) {
    doc.fillColor(MUTED).font(F.body).fontSize(8.5).text(subtitle, LEFT, y + 16, { width: WIDTH });
  }
  y += subtitle ? 31 : 20;
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(LINE).stroke();
  return y + 7;
}

function emptyBlock(doc, y, text) {
  if (y + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(MUTED).font(F.italic).fontSize(9).text(text, LEFT + 2, y + 2);
  return y + 22;
}

function drawTable(doc, y, columns, rows, emptyText) {
  if (!rows.length) return emptyBlock(doc, y, emptyText);
  if (y + 20 + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  y = drawHeaderRow(doc, y, columns);
  for (const cells of rows) {
    const h = measureRow(doc, cells, columns);
    if (y + h > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
      y = drawHeaderRow(doc, y, columns);
    }
    drawCells(doc, y, cells, columns);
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

function drawSummary(doc, y, items) {
  const gap = 10;
  const boxH = 54;
  const boxW = (WIDTH - gap * 2) / 3;
  items.forEach((it, i) => {
    const x = LEFT + i * (boxW + gap);
    doc.lineWidth(0.8);
    doc.roundedRect(x, y, boxW, boxH, 6).fillAndStroke(C.soft, LINE);
    doc.fillColor(LABEL).font(F.heading).fontSize(7).text(it.label, x + 10, y + 8, {
      width: boxW - 20,
      characterSpacing: 0.7,
      lineBreak: false,
    });
    doc.fillColor(it.color || INK).font(F.headingBold).fontSize(14.5).text(it.value, x + 10, y + 21, {
      width: boxW - 20,
      lineBreak: false,
    });
    if (it.sub) {
      doc.fillColor(MUTED).font(F.body).fontSize(7.9).text(it.sub, x + 10, y + 40, {
        width: boxW - 20,
        lineBreak: false,
      });
    }
  });
  return y + boxH;
}

// Unterschriftenfelder am Dokumentende: Ort/Datum sowie Auftraggeber und Auftragnehmer
function drawSignatures(doc, y) {
  const sigW = 220;
  if (y + 112 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(MUTED).font(F.semibold).fontSize(8).text('ORT, DATUM', LEFT, y, { characterSpacing: 1 });
  doc.moveTo(LEFT, y + 26).lineTo(LEFT + sigW, y + 26).lineWidth(0.7).strokeColor('#9AA99F').stroke();
  const sy = y + 58;
  doc.moveTo(LEFT, sy).lineTo(LEFT + sigW, sy).lineWidth(0.7).strokeColor('#9AA99F').stroke();
  doc.moveTo(RIGHT - sigW, sy).lineTo(RIGHT, sy).lineWidth(0.7).strokeColor('#9AA99F').stroke();
  doc.fillColor(INK).font(F.body).fontSize(9);
  doc.text('Auftraggeber', LEFT, sy + 5, { width: sigW });
  doc.text('Auftragnehmer', RIGHT - sigW, sy + 5, { width: sigW });
  return sy + 24;
}

const HOUR_COLS = [
  { label: 'DATUM', x: LEFT + 4, w: 52, style: 'value' },
  { label: 'ART', x: LEFT + 60, w: 70, style: 'value' },
  { label: 'POSITION / BESCHREIBUNG', x: LEFT + 134, w: 190, style: 'text' },
  { label: 'MITARBEITER', x: LEFT + 328, w: 82, style: 'value' },
  { label: 'STUNDEN', x: LEFT + 414, w: 52, align: 'right', style: 'value' },
];
const MAT_COLS = [
  { label: 'POS.', x: LEFT + 4, w: 24, style: 'pos' },
  { label: 'MATERIAL', x: LEFT + 32, w: 180, style: 'text' },
  { label: 'MENGE', x: LEFT + 216, w: 42, align: 'right', style: 'value' },
  { label: 'EINHEIT', x: LEFT + 262, w: 38, style: 'value' },
  { label: 'ART', x: LEFT + 304, w: 82, style: 'value' },
  { label: 'VERBUCHT AM', x: LEFT + 390, w: 76, style: 'value' },
];
const DEV_COLS = [
  { label: 'POS.', x: LEFT + 4, w: 24, style: 'pos' },
  { label: 'GERÄT', x: LEFT + 32, w: 126, style: 'text' },
  { label: 'ART', x: LEFT + 162, w: 58, style: 'value' },
  { label: 'VERBUCHT AM', x: LEFT + 224, w: 64, style: 'value' },
  { label: 'EINSATZZEIT', x: LEFT + 292, w: 58, align: 'right', style: 'value' },
  { label: 'NOTIZ', x: LEFT + 354, w: 112, style: 'value' },
];

/**
 * Zeichnet einen Tagesrapport (eigene Seite je Tag): Kopf, Tageskennzahlen und die drei Bereiche
 * Rapportstunden, Material und Geräte - jeweils nur für diesen Tag.
 * day.date === null zeichnet die leere Übersicht (wenn keine Rapportdaten vorhanden sind).
 */
function renderDay(doc, { project, day, generatedBy, firstPage = false }) {
  const isDay = Boolean(day.date);

  let y;
  let ry;
  if (firstPage) {
    doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text('RAPPORTARBEITEN', LEFT, PAGE.titleTop, { lineBreak: false });
    doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);
    y = PAGE.firstTop;
    ry = PAGE.firstTop;
  } else {
    y = PAGE.followTop;
    ry = PAGE.followTop;
  }

  // Projekt (links)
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

  // Rechts: Tagesrapport mit Datum (bzw. „Übersicht“ ohne Daten)
  const rx = RIGHT - 215;
  if (isDay) {
    doc.fillColor(LABEL).font(F.heading).fontSize(7.2).text('TAGESRAPPORT', rx, ry, {
      width: 215,
      align: 'right',
      characterSpacing: 1.2,
    });
    ry += 13;
    doc.fillColor(C.forest).font(F.heading).fontSize(12.6).text(fmtDateLong(day.date), rx, ry, {
      width: 215,
      align: 'right',
    });
    ry = doc.y + 3;
  } else {
    doc.fillColor(LABEL).font(F.heading).fontSize(7.2).text('ÜBERSICHT', rx, ry, {
      width: 215,
      align: 'right',
      characterSpacing: 1.2,
    });
    ry += 16;
  }
  doc.fillColor(MUTED).font(F.body).fontSize(8.6).text(`Erstellt von: ${generatedBy || '–'}`, rx, ry, {
    width: 215,
    align: 'right',
  });
  ry = doc.y;

  let ty = Math.max(y, ry) + 14;

  const hoursTotal = round2(day.hours.reduce((s, h) => s + (Number(h.hours) || 0), 0));
  const deviceHours = round2(day.devices.reduce((s, d) => s + (Number(d.hours) || 0), 0));

  ty = drawSummary(doc, ty, [
    {
      label: 'RAPPORTSTUNDEN',
      value: `${fmtHours(hoursTotal)} h`,
      sub: `${day.hours.length} ${day.hours.length === 1 ? 'Eintrag' : 'Einträge'} im Bautagebuch`,
      color: hoursTotal > 0 ? AMBER : INK,
    },
    {
      label: 'MATERIAL',
      value: `${day.materials.length} ${day.materials.length === 1 ? 'Position' : 'Positionen'}`,
      sub: 'als Rapport gekennzeichnet',
    },
    {
      label: 'GERÄTE',
      value: `${day.devices.length} ${day.devices.length === 1 ? 'Gerät' : 'Geräte'}`,
      sub: `${fmtHours(deviceHours)} h Einsatzzeit`,
    },
  ]);
  ty += 18;

  // 1) Rapportstunden aus dem Bautagebuch
  ty = sectionHeading(doc, ty, 'Rapportstunden');
  const hourRows = day.hours.map((h) => {
    const lv = h.kind === 'lv';
    const lvRef = [h.position_no, h.position_title].filter(Boolean).join(' · ');
    return [
      fmtDateParts(h.date),
      lv ? (lvRef ? 'LV-Position' : 'Vertragsarbeit') : 'Nicht vertraglich',
      lv ? lvRef || h.description || 'Vertragsarbeit' : h.description || '',
      h.created_by_name || '–',
      `${fmtHours(h.hours)} h`,
    ];
  });
  ty = drawTable(
    doc,
    ty,
    HOUR_COLS,
    hourRows,
    isDay ? 'Keine Rapportstunden an diesem Tag.' : 'Keine Rapportstunden im Bautagebuch eingetragen.'
  );
  if (day.hours.length) ty = totalLine(doc, ty, `Summe Rapportstunden: ${fmtHours(hoursTotal)} h`);
  ty += 18;

  // 2) Material mit Rapport-Kennzeichnung (Verbucht am = Tag des Materialeintrags)
  ty = sectionHeading(doc, ty, 'Material');
  const matRows = day.materials.map((m, i) => [
    String(i + 1),
    { text: m.name || '', sub: m.note || '' },
    fmtQty(m.quantity),
    m.unit || '',
    ORIGIN_LABEL[m.origin] || m.origin || '–',
    fmtDate(m.created_at),
  ]);
  ty = drawTable(
    doc,
    ty,
    MAT_COLS,
    matRows,
    isDay ? 'Kein Material mit Rapport an diesem Tag.' : 'Kein Material als Rapport gekennzeichnet.'
  );
  ty += 18;

  // 3) Geräte mit Rapport-Kennzeichnung (Verbucht am = booked_on)
  ty = sectionHeading(doc, ty, 'Geräte');
  const devRows = day.devices.map((d, i) => [
    String(i + 1),
    d.device_name || '',
    KIND_LABEL[d.kind] || d.kind || '–',
    fmtDateParts(d.booked_on),
    d.hours !== null && d.hours !== undefined ? `${fmtHours(d.hours)} h` : '–',
    d.note || '',
  ]);
  ty = drawTable(
    doc,
    ty,
    DEV_COLS,
    devRows,
    isDay ? 'Keine Geräte mit Rapport an diesem Tag.' : 'Keine Geräte als Rapport gekennzeichnet.'
  );
  if (day.devices.length) ty = totalLine(doc, ty, `Summe Einsatzzeit (Geräte): ${fmtHours(deviceHours)} h`);

  // Unterschriftenfelder am Ende des Dokuments
  drawSignatures(doc, ty + 14);
}

/**
 * Erzeugt das Rapport-PDF eines Projekts und schickt es als Download.
 * Jeder Tag wird einzeln auf einer eigenen Seite exportiert (Tagesrapport mit den Rapportstunden
 * des Tages, dem an diesem Tag verbuchten Rapport-Material und den an diesem Tag verbuchten Rapport-Geräten).
 * @param {import('express').Response} res
 * @param {{ project: { project_number?: string, name?: string, client?: string, address?: string },
 *           days: Array<{ date: string|null, hours: object[], materials: object[], devices: object[] }>,
 *           generatedBy?: string }} data
 */
export function sendRapportPdf(res, { project, days = [], generatedBy = '' }) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: {
      Title: `Rapportarbeiten ${project.project_number || ''}`.trim(),
      Author: 'Galamanager',
      Subject: `Rapportarbeiten ${project.name || ''}`.trim(),
    },
  });
  registerBriefpapierFonts(doc);

  const safeNo = String(project.project_number || 'Projekt').replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `Rapportarbeiten_${safeNo}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  if (!days.length) {
    renderDay(doc, {
      project,
      day: { date: null, hours: [], materials: [], devices: [] },
      generatedBy,
      firstPage: true,
    });
  } else {
    days.forEach((day, idx) => {
      if (idx > 0) doc.addPage();
      renderDay(doc, { project, day, generatedBy, firstPage: idx === 0 });
    });
  }

  finishFormDocument(doc, {
    title: 'RAPPORTARBEITEN',
    meta: [project.project_number, project.name].filter(Boolean).join(' · '),
    footerLeft: ['Rapportarbeiten', project.project_number, 'Galamanager'].filter(Boolean).join(' · '),
  });

  doc.end();
}
