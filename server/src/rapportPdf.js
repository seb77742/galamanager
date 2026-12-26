import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';
const AMBER = '#b45309';
const HEAD_BG = '#edf5ef';

const LEFT = 50;
const RIGHT = 545;
const WIDTH = RIGHT - LEFT;
const PAGE_BOTTOM = 752;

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

function sectionHeading(doc, y, title, subtitle) {
  // Platz für Überschrift + Tabellenkopf + mindestens eine Zeile
  if (y + 112 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(12.5).text(title, LEFT, y);
  if (subtitle) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(subtitle, LEFT, y + 16, { width: WIDTH });
  }
  y += subtitle ? 31 : 20;
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(LINE).stroke();
  return y + 7;
}

function emptyBlock(doc, y, text) {
  if (y + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(text, LEFT + 2, y + 2);
  return y + 22;
}

function drawTable(doc, y, columns, rows, emptyText) {
  if (!rows.length) return emptyBlock(doc, y, emptyText);
  if (y + 20 + 24 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  y = drawHeaderRow(doc, y, columns);
  for (const cells of rows) {
    const h = measureRow(doc, cells, columns);
    if (y + h > PAGE_BOTTOM) {
      doc.addPage();
      y = 60;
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
    y = 60;
  }
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(text, LEFT, y + 8, { width: WIDTH, align: 'right' });
  return y + 28;
}

function drawSummary(doc, y, items) {
  const gap = 10;
  const boxH = 54;
  const boxW = (WIDTH - gap * 2) / 3;
  items.forEach((it, i) => {
    const x = LEFT + i * (boxW + gap);
    doc.lineWidth(0.8);
    doc.roundedRect(x, y, boxW, boxH, 6).fillAndStroke('#fbfdfb', LINE);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(it.label, x + 10, y + 8, {
      width: boxW - 20,
      characterSpacing: 0.6,
      lineBreak: false,
    });
    doc.fillColor(it.color || INK).font('Helvetica-Bold').fontSize(15).text(it.value, x + 10, y + 21, {
      width: boxW - 20,
      lineBreak: false,
    });
    if (it.sub) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(it.sub, x + 10, y + 40, {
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
    y = 60;
  }
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('ORT, DATUM', LEFT, y, { characterSpacing: 1 });
  doc.moveTo(LEFT, y + 26).lineTo(LEFT + sigW, y + 26).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
  const sy = y + 58;
  doc.moveTo(LEFT, sy).lineTo(LEFT + sigW, sy).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
  doc.moveTo(RIGHT - sigW, sy).lineTo(RIGHT, sy).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
  doc.fillColor(INK).font('Helvetica').fontSize(9);
  doc.text('Auftraggeber', LEFT, sy + 5, { width: sigW });
  doc.text('Auftragnehmer', RIGHT - sigW, sy + 5, { width: sigW });
  return sy + 24;
}

const HOUR_COLS = [
  { label: 'DATUM', x: LEFT + 6, w: 50 },
  { label: 'ART', x: LEFT + 58, w: 72 },
  { label: 'POSITION / BESCHREIBUNG', x: LEFT + 134, w: 200 },
  { label: 'MITARBEITER', x: LEFT + 338, w: 88 },
  { label: 'STUNDEN', x: LEFT + 430, w: 59, align: 'right' },
];
const MAT_COLS = [
  { label: 'POS.', x: LEFT + 6, w: 24 },
  { label: 'MATERIAL', x: LEFT + 34, w: 190 },
  { label: 'MENGE', x: LEFT + 228, w: 46, align: 'right' },
  { label: 'EINHEIT', x: LEFT + 278, w: 42 },
  { label: 'ART', x: LEFT + 324, w: 88 },
  { label: 'VERBUCHT AM', x: LEFT + 416, w: 73 },
];
const DEV_COLS = [
  { label: 'POS.', x: LEFT + 6, w: 24 },
  { label: 'GERÄT', x: LEFT + 34, w: 130 },
  { label: 'ART', x: LEFT + 168, w: 58 },
  { label: 'VERBUCHT AM', x: LEFT + 230, w: 64 },
  { label: 'EINSATZZEIT', x: LEFT + 298, w: 56, align: 'right' },
  { label: 'NOTIZ', x: LEFT + 360, w: 129 },
];

/**
 * Zeichnet einen Tagesrapport (eigene Seite je Tag): Kopf, Tageskennzahlen und die drei Bereiche
 * Rapportstunden, Material und Geräte - jeweils nur für diesen Tag.
 * day.date === null zeichnet die leere Übersicht (wenn keine Rapportdaten vorhanden sind).
 */
function renderDay(doc, { project, day, generatedBy }) {
  const isDay = Boolean(day.date);

  // Kopf: Logo links, Titel rechts
  if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, LEFT, 40, { width: 132 });
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(22).text('RAPPORTARBEITEN', 300, 44, { width: 245, align: 'right' });
  doc.moveTo(LEFT, 108).lineTo(RIGHT, 108).lineWidth(1.5).strokeColor(GREEN).stroke();

  // Projekt (links)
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

  // Rechts: Tagesrapport mit Datum (bzw. „Übersicht“ ohne Daten)
  let ry = 122;
  if (isDay) {
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('TAGESRAPPORT', 330, ry, {
      width: 215,
      align: 'right',
      characterSpacing: 1,
    });
    ry += 14;
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(13).text(fmtDateLong(day.date), 310, ry, {
      width: 235,
      align: 'right',
    });
    ry = doc.y + 3;
  } else {
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('ÜBERSICHT', 330, ry, {
      width: 215,
      align: 'right',
      characterSpacing: 1,
    });
    ry += 17;
  }
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`Erstellt von: ${generatedBy || '–'}`, 330, ry, {
    width: 215,
    align: 'right',
  });
  ry = doc.y;

  let ty = Math.max(y, ry) + 12;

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

  const dayShort = isDay ? fmtDateParts(day.date) : '';

  // 1) Rapportstunden aus dem Bautagebuch
  ty = sectionHeading(
    doc,
    ty,
    'Rapportstunden',
    isDay
      ? `Als Rapportstunden gekennzeichnete Zuordnungen · ${dayShort}`
      : 'Als Rapportstunden gekennzeichnete Zuordnungen aus dem Bautagebuch'
  );
  const hourRows = day.hours.map((h) => {
    const lv = h.kind === 'lv';
    return [
      fmtDateParts(h.date),
      lv ? 'LV-Position' : 'Nicht vertraglich',
      lv ? [h.position_no, h.position_title].filter(Boolean).join(' · ') || 'LV-Position' : h.description || '',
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
  ty = sectionHeading(
    doc,
    ty,
    'Material',
    isDay
      ? `Als Rapport gekennzeichnet · Verbucht am ${dayShort}`
      : 'Als Rapportleistung gekennzeichnetes Material'
  );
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
  ty = sectionHeading(
    doc,
    ty,
    'Geräte',
    isDay
      ? `Als Rapport gekennzeichnet · Verbucht am ${dayShort}`
      : 'Als Rapportleistung gekennzeichnete Geräte'
  );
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
    });
  } else {
    days.forEach((day, idx) => {
      if (idx > 0) doc.addPage();
      renderDay(doc, { project, day, generatedBy });
    });
  }

  // Fußzeile mit Seitenzahlen auf jeder Seite
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8);
    const leftText = ['Rapportarbeiten', project.project_number, 'Galamanager'].filter(Boolean).join(' · ');
    doc.text(leftText, LEFT, 806, { width: 330, lineBreak: false });
    doc.text(`Seite ${i + 1} von ${range.count}`, RIGHT - 150, 806, { width: 150, align: 'right', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
}
