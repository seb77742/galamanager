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
const HEAD_BG = '#edf5ef';
const WEATHER_BORDER = '#cfe0ef';
const WEATHER_BG = '#f8fbfe';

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

// 'YYYY-MM-DD' → 'Sonntag, 20. Dezember 2026'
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

function fmtDateTime(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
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
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(9).text(text, LEFT + 2, y + 2, { width: WIDTH - 4 });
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
      doc.fillColor(it.subColor || MUTED).font('Helvetica').fontSize(7.5).text(it.sub, x + 9, y + 38, {
        width: boxW - 16,
        lineBreak: false,
      });
    }
  });
  return y + boxH;
}

function tempValue(v) {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? `${fmtQty(n)} °C` : null;
}

function weatherTempText(w) {
  const min = tempValue(w.temperature_min);
  const max = tempValue(w.temperature_max);
  if (min && max) return `Min ${min} · Max ${max}`;
  if (min || max) return min ? `Min ${min}` : `Max ${max}`;
  return tempValue(w.temperature) || '–';
}

function weatherPrecipText(w) {
  const mm =
    w.precipitation !== null && w.precipitation !== undefined && Number.isFinite(Number(w.precipitation))
      ? `${fmtQty(w.precipitation)} mm`
      : null;
  const prob =
    w.precipitation_probability !== null &&
    w.precipitation_probability !== undefined &&
    Number.isFinite(Number(w.precipitation_probability))
      ? `${Math.round(Number(w.precipitation_probability))} %`
      : null;
  if (mm && prob) return `${mm} · ${prob}`;
  return mm || prob || '–';
}

function drawWeatherBox(doc, y, weather, city) {
  const boxH = 60;
  if (y + boxH > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.lineWidth(0.8);
  doc.roundedRect(LEFT, y, WIDTH, boxH, 6).fillAndStroke(WEATHER_BG, WEATHER_BORDER);

  const loc = weather?.location || city || '';
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(`WETTER${loc ? ` · ${loc}` : ''}`, LEFT + 10, y + 8, {
    width: WIDTH - 160,
    characterSpacing: 0.6,
    lineBreak: false,
  });

  if (!weather) {
    doc.fillColor(INK).font('Helvetica').fontSize(9.5).text('Keine Wetterdaten für diesen Tag verfügbar.', LEFT + 10, y + 30);
    return y + boxH;
  }

  doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('Quelle: Open-Meteo', LEFT + WIDTH - 180, y + 8, {
    width: 170,
    align: 'right',
    lineBreak: false,
  });

  const colW = (WIDTH - 20) / 3;
  const items = [
    ['WETTER', weather.weather_label || '–'],
    ['TEMPERATUR', weatherTempText(weather)],
    ['NIEDERSCHLAG', weatherPrecipText(weather)],
  ];
  items.forEach(([label, value], i) => {
    const x = LEFT + 10 + i * colW;
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7).text(label, x, y + 24, {
      width: colW - 8,
      characterSpacing: 0.5,
      lineBreak: false,
    });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(value, x, y + 37, {
      width: colW - 8,
      lineBreak: false,
    });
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

// Eintragungen des Tages: Behinderungen/Bedenken, Anordnungen durch den Auftraggeber, Bemerkungen
function drawNotesSection(doc, y, notes) {
  let ty = sectionHeading(doc, y, 'Behinderungen, Anordnungen & Bemerkungen');
  const items = [
    ['BEHINDERUNGEN / BEDENKEN', notes?.behinderungen],
    ['ANORDNUNGEN DURCH DEN AUFTRAGGEBER', notes?.anordnungen],
    ['BEMERKUNGEN', notes?.bemerkungen],
  ];
  for (const [label, raw] of items) {
    const value = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    const text = value || '–';
    doc.font(value ? 'Helvetica' : 'Helvetica-Oblique').fontSize(9.5);
    const bodyH = doc.heightOfString(text, { width: WIDTH, lineGap: 1.5 });
    // Überschrift und mindestens die erste Zeile zusammenhalten
    if (ty + 14 + Math.min(bodyH, 30) > PAGE_BOTTOM) {
      doc.addPage();
      ty = 60;
    }
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text(label, LEFT, ty, { characterSpacing: 0.5 });
    ty += 13;
    doc
      .fillColor(value ? INK : MUTED)
      .font(value ? 'Helvetica' : 'Helvetica-Oblique')
      .fontSize(9.5)
      .text(text, LEFT, ty, { width: WIDTH, lineGap: 1.5 });
    ty = doc.y + 9;
  }
  return ty;
}

const EMP_COLS = [
  { label: 'MITARBEITER', x: LEFT + 6, w: 95 },
  { label: 'ZEIT', x: LEFT + 106, w: 82 },
  { label: 'PAUSE', x: LEFT + 192, w: 38 },
  { label: 'STUNDEN', x: LEFT + 234, w: 46, align: 'right' },
  { label: 'TÄTIGKEIT', x: LEFT + 290, w: 199 },
];
const ALLOC_COLS = [
  { label: 'ART', x: LEFT + 6, w: 72 },
  { label: 'POSITION / BESCHREIBUNG', x: LEFT + 82, w: 216 },
  { label: 'ERFASST VON', x: LEFT + 302, w: 74 },
  { label: 'STUNDEN', x: LEFT + 380, w: 46, align: 'right' },
  { label: 'RAPPORT', x: LEFT + 436, w: 53 },
];
const MAT_COLS = [
  { label: 'POS.', x: LEFT + 6, w: 24 },
  { label: 'MATERIAL', x: LEFT + 34, w: 200 },
  { label: 'MENGE', x: LEFT + 238, w: 46, align: 'right' },
  { label: 'EINHEIT', x: LEFT + 288, w: 42 },
  { label: 'ART', x: LEFT + 334, w: 84 },
  { label: 'RAPPORT', x: LEFT + 422, w: 67 },
];
const DEV_COLS = [
  { label: 'POS.', x: LEFT + 6, w: 24 },
  { label: 'GERÄT', x: LEFT + 34, w: 130 },
  { label: 'ART', x: LEFT + 168, w: 52 },
  { label: 'EINSATZZEIT', x: LEFT + 224, w: 58, align: 'right' },
  { label: 'RAPPORT', x: LEFT + 294, w: 46 },
  { label: 'NOTIZ', x: LEFT + 346, w: 143 },
];

/**
 * Erzeugt das Bautagebuch-PDF für einen Tag und schickt es als Download.
 * Inhalt: Wetter, Mitarbeiter mit Zeiten und ausgeführten Arbeiten, Material und Maschineneinsatz des Tages
 * sowie Unterschriftenfelder (Ort/Datum, Auftraggeber, Auftragnehmer) am Ende.
 * @param {import('express').Response} res
 * @param {{ project: { project_number?: string, name?: string, client?: string, address?: string },
 *           date: string, city?: string, weather?: object|null, entries: object[], allocations: object[],
 *           materials: object[], devices: object[], generatedBy?: string }} data
 */
export function sendBautagebuchPdf(
  res,
  {
    project,
    date,
    city = '',
    weather = null,
    entries = [],
    allocations = [],
    materials = [],
    devices = [],
    notes = null,
    review = null,
    generatedBy = '',
  }
) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: {
      Title: `Bautagebuch ${project.project_number || ''} ${date}`.trim(),
      Author: 'Galamanager',
      Subject: `Bautagebuch ${project.name || ''} – ${fmtDateParts(date)}`.trim(),
    },
  });

  const safeNo = String(project.project_number || 'Projekt').replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `Bautagebuch_${safeNo}_${date}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  // Kopf: Logo links, Titel rechts
  if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, LEFT, 40, { width: 132 });
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(22).text('BAUTAGEBUCH', 300, 44, { width: 245, align: 'right' });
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

  // Rechts: Tagesbericht mit Datum
  let ry = 122;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('TAGESBERICHT', 330, ry, {
    width: 215,
    align: 'right',
    characterSpacing: 1,
  });
  ry += 14;
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(13).text(fmtDateLong(date), 310, ry, { width: 235, align: 'right' });
  ry = doc.y + 3;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(`Erstellt von: ${generatedBy || '–'}`, 330, ry, {
    width: 215,
    align: 'right',
  });
  ry = doc.y + 2;
  const reviewStatus = review?.status || 'offen';
  if (reviewStatus === 'genehmigt') {
    doc
      .fillColor(GREEN)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(
        `Genehmigt am ${fmtDateTime(review.reviewed_at)}${review.reviewed_by_name ? ` von ${review.reviewed_by_name}` : ''}`,
        300,
        ry,
        { width: 245, align: 'right' }
      );
    ry = doc.y;
  } else if (reviewStatus === 'abgelehnt') {
    doc
      .fillColor('#b91c1c')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(
        `Abgelehnt am ${fmtDateTime(review.reviewed_at)}${review.reviewed_by_name ? ` von ${review.reviewed_by_name}` : ''}`,
        300,
        ry,
        { width: 245, align: 'right' }
      );
    ry = doc.y + 1;
    if (review.review_note) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(`Begründung: ${review.review_note}`, 300, ry, {
        width: 245,
        align: 'right',
      });
      ry = doc.y;
    }
  } else {
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('Prüfung: offen', 300, ry, { width: 245, align: 'right' });
    ry = doc.y;
  }

  let ty = Math.max(y, ry) + 12;

  // Wetter für den Tag
  ty = drawWeatherBox(doc, ty, weather, city) + 12;

  // Tageskennzahlen
  const recorded = round2(entries.reduce((s, e) => s + (Number(e.hours) || 0), 0));
  const allocated = round2(allocations.reduce((s, a) => s + (Number(a.hours) || 0), 0));
  const open = round2(Math.max(0, recorded - allocated));
  const over = round2(Math.max(0, allocated - recorded));
  const employees = new Set(entries.map((e) => e.user_name)).size;
  const materialRapport = materials.filter((m) => m.rapport).length;
  const deviceHours = round2(devices.reduce((s, d) => s + (Number(d.hours) || 0), 0));

  ty = drawBoxes(doc, ty, [
    {
      label: 'ERFASST',
      value: `${fmtHours(recorded)} h`,
      sub: `${entries.length} ${entries.length === 1 ? 'Eintrag' : 'Einträge'} · ${employees} Mitarbeiter`,
    },
    {
      label: 'MATERIAL',
      value: `${materials.length} ${materials.length === 1 ? 'Position' : 'Positionen'}`,
      sub: materialRapport > 0 ? `davon ${materialRapport} Rapport` : 'am Tag verbucht',
    },
    {
      label: 'GERÄTE',
      value: `${devices.length} ${devices.length === 1 ? 'Gerät' : 'Geräte'}`,
      sub: `${fmtHours(deviceHours)} h Einsatzzeit`,
    },
  ]);
  ty += 18;

  // 1) Mitarbeiter
  ty = sectionHeading(doc, ty, 'Mitarbeiter');
  const empRows = entries.map((e) => [
    e.user_name || '–',
    e.start_time && e.end_time ? `${e.start_time}–${e.end_time}` : '–',
    Number(e.break_minutes) > 0 ? `${Number(e.break_minutes)} Min.` : '–',
    `${fmtHours(e.hours)} h`,
    { text: e.activity || '–', sub: e.note || '' },
  ]);
  ty = drawTable(doc, ty, EMP_COLS, empRows, 'Keine erfassten Arbeitszeiten an diesem Tag.');
  if (entries.length) ty = totalLine(doc, ty, `Summe erfasste Stunden: ${fmtHours(recorded)} h`);
  ty += 18;

  // 2) Ausgeführte Arbeiten (Bautagebuch)
  ty = sectionHeading(doc, ty, 'Ausgeführte Arbeiten');
  const allocRows = allocations.map((a) => {
    const lv = a.kind === 'lv';
    return [
      lv ? 'LV-Position' : 'Nicht vertraglich',
      lv ? [a.position_no, a.position_title].filter(Boolean).join(' · ') || 'LV-Position' : a.description || '',
      a.created_by_name || '–',
      `${fmtHours(a.hours)} h`,
      a.is_rapport ? 'Ja' : '–',
    ];
  });
  const allocEmpty =
    recorded > 0
      ? `Keine Zuordnungen an diesem Tag. Es sind ${fmtHours(recorded)} h zu verteilen.`
      : 'Keine Zuordnungen an diesem Tag.';
  ty = drawTable(doc, ty, ALLOC_COLS, allocRows, allocEmpty);
  if (allocations.length) {
    const status = over > 0 ? `${fmtHours(over)} h überverteilt` : open > 0 ? `${fmtHours(open)} h offen` : 'vollständig verteilt';
    ty = totalLine(doc, ty, `Summe verteilte Stunden: ${fmtHours(allocated)} h · ${status}`);
  }
  ty += 18;

  // 3) Material (alle Materialien mit „Verbucht am“ an diesem Tag)
  ty = sectionHeading(doc, ty, 'Material');
  const matRows = materials.map((m, i) => [
    String(i + 1),
    { text: m.name || '', sub: m.note || '' },
    fmtQty(m.quantity),
    m.unit || '',
    ORIGIN_LABEL[m.origin] || m.origin || '–',
    m.rapport ? 'Ja' : '–',
  ]);
  ty = drawTable(doc, ty, MAT_COLS, matRows, 'Kein Material an diesem Tag verbucht.');
  ty += 18;

  // 4) Maschineneinsatz (alle Geräte mit „Verbucht am“ an diesem Tag)
  ty = sectionHeading(doc, ty, 'Maschineneinsatz');
  const devRows = devices.map((d, i) => [
    String(i + 1),
    d.device_name || '',
    KIND_LABEL[d.kind] || d.kind || '–',
    d.hours !== null && d.hours !== undefined ? `${fmtHours(d.hours)} h` : '–',
    d.rapport ? 'Ja' : '–',
    d.note || '',
  ]);
  ty = drawTable(doc, ty, DEV_COLS, devRows, 'Keine Geräte an diesem Tag verbucht.');
  if (devices.length) ty = totalLine(doc, ty, `Summe Einsatzzeit: ${fmtHours(deviceHours)} h`);

  // Eintragungen des Tages (Behinderungen/Bedenken, Anordnungen, Bemerkungen)
  ty = drawNotesSection(doc, ty + 18, notes);

  // Unterschriftenfelder am Ende des Dokuments
  drawSignatures(doc, ty + 14);

  // Fußzeile mit Seitenzahlen auf jeder Seite
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8);
    const leftText = ['Bautagebuch', project.project_number, fmtDateParts(date), 'Galamanager'].filter(Boolean).join(' · ');
    doc.text(leftText, LEFT, 806, { width: 360, lineBreak: false });
    doc.text(`Seite ${i + 1} von ${range.count}`, RIGHT - 120, 806, { width: 120, align: 'right', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
}
