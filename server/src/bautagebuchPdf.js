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
const HEAD_BG = C.tableHead;
const WEATHER_BORDER = C.line;
const WEATHER_BG = '#F8FBF8';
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
  doc.fillColor(MUTED).font(F.italic).fontSize(9).text(text, LEFT + 2, y + 2, { width: WIDTH - 4 });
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
      doc.fillColor(it.subColor || MUTED).font(F.body).fontSize(7.5).text(it.sub, x + 9, y + 38, {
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
    y = PAGE.followTop;
  }
  doc.lineWidth(0.8);
  doc.roundedRect(LEFT, y, WIDTH, boxH, 6).fillAndStroke(WEATHER_BG, WEATHER_BORDER);

  const loc = weather?.location || city || '';
  doc.fillColor(LABEL).font(F.heading).fontSize(7.1).text(`WETTER${loc ? ` · ${loc}` : ''}`, LEFT + 10, y + 8, {
    width: WIDTH - 160,
    characterSpacing: 0.7,
    lineBreak: false,
  });

  if (!weather) {
    doc.fillColor(INK).font(F.body).fontSize(9.5).text('Keine Wetterdaten für diesen Tag verfügbar.', LEFT + 10, y + 30);
    return y + boxH;
  }

  doc.fillColor(MUTED).font(F.body).fontSize(8).text('Quelle: Open-Meteo', LEFT + WIDTH - 180, y + 8, {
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
    doc.fillColor(LABEL).font(F.heading).fontSize(6.9).text(label, x, y + 24, {
      width: colW - 8,
      characterSpacing: 0.6,
      lineBreak: false,
    });
    doc.fillColor(INK).font(F.heading).fontSize(10.6).text(value, x, y + 37, {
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
    y = PAGE.followTop;
  }
  doc.fillColor(MUTED).font(F.semibold).fontSize(8).text('ORT, DATUM', LEFT, y, { characterSpacing: 1 });
  doc.moveTo(LEFT, y + 26).lineTo(LEFT + sigW, y + 26).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
  const sy = y + 58;
  doc.moveTo(LEFT, sy).lineTo(LEFT + sigW, sy).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
  doc.moveTo(RIGHT - sigW, sy).lineTo(RIGHT, sy).lineWidth(0.7).strokeColor('#8a9a8f').stroke();
  doc.fillColor(INK).font(F.body).fontSize(9);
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
    doc.font(value ? F.body : F.italic).fontSize(9.5);
    const bodyH = doc.heightOfString(text, { width: WIDTH, lineGap: 1.5 });
    // Überschrift und mindestens die erste Zeile zusammenhalten
    if (ty + 14 + Math.min(bodyH, 30) > PAGE_BOTTOM) {
      doc.addPage();
      ty = PAGE.followTop;
    }
    doc.fillColor(MUTED).font(F.semibold).fontSize(7.5).text(label, LEFT, ty, { characterSpacing: 0.5 });
    ty += 13;
    doc
      .fillColor(value ? INK : MUTED)
      .font(value ? F.body : F.italic)
      .fontSize(9.5)
      .text(text, LEFT, ty, { width: WIDTH, lineGap: 1.5 });
    ty = doc.y + 9;
  }
  return ty;
}

const EMP_COLS = [
  { label: 'MITARBEITER', x: LEFT + 4, w: 92, style: 'text' },
  { label: 'ZEIT', x: LEFT + 100, w: 80, style: 'value' },
  { label: 'PAUSE', x: LEFT + 184, w: 36, style: 'value' },
  { label: 'STUNDEN', x: LEFT + 224, w: 46, align: 'right', style: 'value' },
  { label: 'TÄTIGKEIT', x: LEFT + 276, w: 190, style: 'text' },
];
const ALLOC_COLS = [
  { label: 'ART', x: LEFT + 4, w: 88, style: 'value' },
  { label: 'POSITION / BESCHREIBUNG', x: LEFT + 96, w: 188, style: 'text' },
  { label: 'ERFASST VON', x: LEFT + 288, w: 72, style: 'value' },
  { label: 'STUNDEN', x: LEFT + 364, w: 46, align: 'right', style: 'value' },
  { label: 'RAPPORT', x: LEFT + 418, w: 48, style: 'value' },
];
const MAT_COLS = [
  { label: 'POS.', x: LEFT + 4, w: 24, style: 'pos' },
  { label: 'MATERIAL', x: LEFT + 32, w: 186, style: 'text' },
  { label: 'MENGE', x: LEFT + 222, w: 42, align: 'right', style: 'value' },
  { label: 'EINHEIT', x: LEFT + 268, w: 38, style: 'value' },
  { label: 'ART', x: LEFT + 310, w: 80, style: 'value' },
  { label: 'RAPPORT', x: LEFT + 394, w: 72, style: 'value' },
];
const DEV_COLS = [
  { label: 'POS.', x: LEFT + 4, w: 24, style: 'pos' },
  { label: 'GERÄT', x: LEFT + 32, w: 124, style: 'text' },
  { label: 'ART', x: LEFT + 160, w: 50, style: 'value' },
  { label: 'EINSATZZEIT', x: LEFT + 216, w: 58, align: 'right', style: 'value' },
  { label: 'RAPPORT', x: LEFT + 280, w: 46, style: 'value' },
  { label: 'NOTIZ', x: LEFT + 332, w: 134, style: 'value' },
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
  registerBriefpapierFonts(doc);

  const safeNo = String(project.project_number || 'Projekt').replace(/[^A-Za-z0-9._-]+/g, '_');
  const filename = `Bautagebuch_${safeNo}_${date}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  // Titelzeile unter dem Briefpapier-Kopf
  doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text('BAUTAGEBUCH', LEFT, PAGE.titleTop, { lineBreak: false });
  doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);

  // Projekt (links)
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

  // Rechts: Tagesbericht mit Datum
  const rx = RIGHT - 215;
  let ry = PAGE.firstTop;
  doc.fillColor(LABEL).font(F.heading).fontSize(7.2).text('TAGESBERICHT', rx, ry, {
    width: 215,
    align: 'right',
    characterSpacing: 1.2,
  });
  ry += 13;
  doc.fillColor(GREEN).font(F.heading).fontSize(12.6).text(fmtDateLong(date), rx, ry, { width: 215, align: 'right' });
  ry = doc.y + 3;
  doc.fillColor(MUTED).font(F.body).fontSize(8.6).text(`Erstellt von: ${generatedBy || '–'}`, rx, ry, {
    width: 215,
    align: 'right',
  });
  ry = doc.y;

  let ty = Math.max(y, ry) + 14;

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
    const lvRef = [a.position_no, a.position_title].filter(Boolean).join(' · ');
    return [
      lv ? (lvRef ? 'LV-Position' : 'Vertragsarbeit') : 'Nicht vertraglich',
      lv ? lvRef || a.description || 'Vertragsarbeit' : a.description || '',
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

  finishFormDocument(doc, {
    title: 'BAUTAGEBUCH',
    meta: [project.project_number, fmtDateParts(date)].filter(Boolean).join(' · '),
    footerLeft: ['Bautagebuch', project.project_number, fmtDateParts(date), 'Galamanager'].filter(Boolean).join(' · '),
  });

  doc.end();
}
