import PDFDocument from 'pdfkit';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishFormDocument,
} from './briefpapier.js';
import {
  MENGEN_FORMEL_MAP,
  formatMengenRebAusdruck,
  usedMengenFormeln,
} from '../../shared/mengennachweisFormeln.js';
import { sortiereNachOrdnungszahl, sortiereMengenzeilen } from '../../shared/ordnungszahl.js';

// PDF für einen Mengennachweis nach REB 23.003:
// Seite 1 = Deckblatt (Projekt-/Dokumentdaten, verwendete Formeln, Übersicht),
// Folgeseiten = Mengenverzeichnis (Positionen nach OZ sortiert, je Position die
// Mengenzeilen mit REB-Rechenansatz, Summe, LV-Menge und Abweichung).

const LEFT = PAGE.left;
const RIGHT = PAGE.right;
const WIDTH = PAGE.contentWidth;
const PAGE_BOTTOM = PAGE.formBottom;

// Spalten Mengenzeilen: NR | Ansatz / Formel | Menge | Einheit
const NR_X = LEFT + 4;
const TEXT_X = LEFT + 30;
const TEXT_W = 326;
const QTY_X = LEFT + 366;
const QTY_W = 58;
const UNIT_X = LEFT + 430;
const UNIT_W = 40;

// Spalten Deckblatt: Formel | REB-Ansatz | Einheit | Zeilen
const F_LABEL_X = LEFT + 4;
const F_LABEL_W = 112;
const F_REB_X = LEFT + 128;
const F_REB_W = 250;
const F_UNIT_X = LEFT + 386;
const F_UNIT_W = 42;
const F_COUNT_RIGHT = RIGHT;
const F_COUNT_W = 36;

const nfQty = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });
const nfPct = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });

function fmtQty(n) {
  const v = Number(n);
  return Number.isFinite(v) ? nfQty.format(v) : '0';
}

function fmtDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;

export function mengennachweisPdfFilename(sheet) {
  const safeTitle = String(sheet?.title || 'Mengennachweis')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  const date = String(sheet?.measured_on || '').replace(/[^0-9]/g, '');
  return ['Mengennachweis', safeTitle || 'Mengennachweis', date].filter(Boolean).join('_') + '.pdf';
}

// Mengenzeilen nach LV-Positionen gruppieren (LV-Positionen nach Ordnungszahl sortiert); freie Zeilen separat
function groupItems(sheet, lvItems) {
  const items = sortiereMengenzeilen(sheet.items || []);
  const byItem = new Map();
  const free = [];
  for (const it of items) {
    if (!it.lv_item_id) {
      free.push(it);
      continue;
    }
    if (!byItem.has(it.lv_item_id)) byItem.set(it.lv_item_id, []);
    byItem.get(it.lv_item_id).push(it);
  }
  const groups = [];
  for (const lv of sortiereNachOrdnungszahl(lvItems || [], (item) => item?.position_no)) {
    const lines = byItem.get(lv.id);
    if (!lines || lines.length === 0) continue;
    const measured = round3(
      lines
        .filter((l) => (l.reference_kind || 'menge') === 'menge')
        .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0)
    );
    const lvQty = round3(lv.quantity);
    const diff = round3(measured - lvQty);
    const deviationPct = lvQty > 0 ? Math.round((diff / lvQty) * 1000) / 10 : null;
    groups.push({
      lv,
      lines,
      measured,
      lvQty,
      diff,
      deviationPct,
      warning: lvQty > 0 && Math.abs(deviationPct) > 10,
      unit: lv.unit || lines[0]?.unit || '',
    });
  }
  return { groups, free };
}

function countLines(sheet, free) {
  const counts = { menge: 0, hilfswert: 0, kommentar: 0 };
  for (const it of sheet.items || []) {
    const kind =
      it.formula_key === 'kommentar' || it.reference_kind === 'kommentar'
        ? 'kommentar'
        : it.reference_kind === 'hilfswert'
          ? 'hilfswert'
          : 'menge';
    counts[kind] += 1;
  }
  return { counts, freeCount: free.length };
}

// --- Deckblatt ---

function drawCoverHeader(doc, { project, sheet, generatedBy, generatedAt }) {
  doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text('MENGENNACHWEIS', LEFT, PAGE.titleTop, { lineBreak: false });
  doc
    .fillColor(C.label)
    .font(F.heading)
    .fontSize(8.2)
    .text('REB 23.003 · DECKBLATT', RIGHT - 220, PAGE.titleTop + 9, {
      width: 220,
      align: 'right',
      characterSpacing: 1.1,
      lineBreak: false,
    });
  doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);

  let y = PAGE.firstTop;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('PROJEKT', LEFT, y, { characterSpacing: 1.2 });
  y += 12.5;
  const projectTitle = [project.project_number, project.name].filter(Boolean).join(' · ') || 'Projekt';
  doc.fillColor(C.ink).font(F.heading).fontSize(11.8).text(projectTitle, LEFT, y, { width: 285, lineGap: 1.5 });
  y = doc.y + 2;
  if (project.client) {
    doc.fillColor(C.ink).font(F.body).fontSize(9.6).text(project.client, LEFT, y, { width: 285 });
    y = doc.y + 1;
  }
  if (project.address) {
    doc.fillColor(C.muted).font(F.body).fontSize(9).text(project.address, LEFT, y, { width: 285, lineGap: 1.5 });
    y = doc.y;
  }

  const rx = RIGHT - 190;
  const rw = 190;
  let ry = PAGE.firstTop;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('MENGENNACHWEIS', rx, ry, {
    width: rw,
    align: 'right',
    characterSpacing: 1.2,
  });
  ry += 13;
  doc.fillColor(C.forest).font(F.heading).fontSize(11.8).text(sheet.title || '', rx, ry, { width: rw, align: 'right' });
  ry = doc.y + 3;
  doc.fillColor(C.muted).font(F.body).fontSize(8.6);
  const meta = [
    sheet.measured_on ? `Aufmaßdatum: ${fmtDate(sheet.measured_on)}` : null,
    generatedAt ? `Ausgabe: ${fmtDate(generatedAt)}` : null,
    `Status: ${sheet.status === 'geprueft' ? 'Geprüft' : 'Entwurf'}`,
    sheet.is_active ? 'Aktiver Mengennachweis' : null,
    generatedBy ? `Erstellt von: ${generatedBy}` : null,
  ].filter(Boolean);
  for (const line of meta) {
    doc.text(line, rx, ry, { width: rw, align: 'right', lineGap: 1.4 });
    ry = doc.y + 1.5;
  }

  y = Math.max(y, ry) + 10;
  if (sheet.note) {
    doc.fillColor(C.muted).font(F.italic).fontSize(9).text(`Hinweis: ${sheet.note}`, LEFT, y, { width: WIDTH, lineGap: 1.5 });
    y = doc.y + 10;
  }
  return y;
}

function drawSectionTitle(doc, y, text, rightText = '') {
  doc.fillColor(C.forest).font(F.headingBold).fontSize(11.5).text(text, LEFT, y, { lineBreak: false });
  if (rightText) {
    doc.fillColor(C.label).font(F.heading).fontSize(7.4).text(rightText, RIGHT - 240, y + 3.4, {
      width: 240,
      align: 'right',
      characterSpacing: 0.8,
      lineBreak: false,
    });
  }
  const ny = y + 15;
  doc.rect(LEFT, ny, WIDTH, 0.6).fill(C.line);
  return ny + 8;
}

function drawFormelnTableHead(doc, y) {
  doc.rect(LEFT, y, WIDTH, 20).fill(C.tableHead);
  doc.fillColor(C.label).font(F.heading).fontSize(7.1);
  doc.text('FORMEL', F_LABEL_X, y + 6.6, { lineBreak: false, characterSpacing: 0.45 });
  doc.text('REB-ANSATZ', F_REB_X, y + 6.6, { lineBreak: false, characterSpacing: 0.45 });
  doc.text('EINHEIT', F_UNIT_X, y + 6.6, { lineBreak: false, characterSpacing: 0.45 });
  doc.text('ZEILEN', F_COUNT_RIGHT - F_COUNT_W, y + 6.6, {
    width: F_COUNT_W,
    align: 'right',
    lineBreak: false,
    characterSpacing: 0.45,
  });
  return y + 20;
}

function drawFormelnSection(doc, y, formeln) {
  y = drawSectionTitle(doc, y, 'Verwendete Formeln', 'MENGENVERMITTLUNG NACH REB 23.003');
  if (formeln.length === 0) {
    doc.fillColor(C.muted).font(F.italic).fontSize(9.5).text('Keine Formeln verwendet (noch keine Mengenzeilen).', LEFT, y + 4, {
      width: WIDTH,
    });
    return doc.y + 8;
  }
  if (y + 40 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  y = drawFormelnTableHead(doc, y);
  for (const row of formeln) {
    const lines = [row.reb || '–'];
    if (row.key === 'freie_formel') {
      for (const ex of row.expressions) lines.push(`• ${ex}`);
    }
    doc.font(F.semibold).fontSize(10);
    const labelH = doc.heightOfString(row.label, { width: F_LABEL_W, lineGap: 0.5 });
    doc.font(F.body).fontSize(9.2);
    let rebH = 0;
    for (const line of lines) {
      rebH += doc.heightOfString(line, { width: F_REB_W, lineGap: 1.1 }) + (rebH > 0 ? 1.5 : 0);
    }
    const rowH = Math.max(22, Math.ceil(Math.max(labelH, rebH)) + 12);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = drawFormelnTableHead(doc, PAGE.followTop);
    }
    const cy = y + 6;
    doc.fillColor(C.ink).font(F.semibold).fontSize(10).text(row.label, F_LABEL_X, cy, {
      width: F_LABEL_W,
      lineGap: 0.5,
    });
    let ry = cy;
    lines.forEach((line, i) => {
      doc.fillColor(i === 0 ? C.ink : C.muted).font(i === 0 ? F.body : F.italic).fontSize(i === 0 ? 9.2 : 8.8);
      doc.text(line, F_REB_X, ry, { width: F_REB_W, lineGap: i === 0 ? 1.1 : 1.2 });
      ry = doc.y + 1.5;
    });
    doc.fillColor(C.muted).font(F.body).fontSize(9.2).text(row.unit || '–', F_UNIT_X, cy + 0.5, {
      width: F_UNIT_W,
      lineBreak: false,
    });
    doc.fillColor(C.ink).font(F.semibold).fontSize(10).text(String(row.count), F_COUNT_RIGHT - F_COUNT_W, cy, {
      width: F_COUNT_W,
      align: 'right',
      lineBreak: false,
    });
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.4).strokeColor(C.line).stroke();
    y += rowH;
  }
  return y + 10;
}

function drawUebersicht(doc, y, { groupsCount, counts, freeCount }) {
  const rows = [
    ['LV-Positionen mit Mengenzeilen', groupsCount],
    ['Mengenzeilen', counts.menge],
    ['Hilfswerte (H)', counts.hilfswert],
    ['Kommentarzeilen', counts.kommentar],
    ['Freie Mengenzeilen', freeCount],
  ];
  const note = [
    'Die Mengenermittlung ist nach REB 23.003 aufgebaut: Die Positionen sind nach Ordnungszahl (OZ) sortiert.',
    'Jede Position zeigt Kurz-/Langtext und LV-Menge; die Mengenzeilen nennen den Rechenansatz mit den Rechenzeichen +, −, * und / sowie das Ergebnis.',
    'Hilfswerte (H) und Kommentarzeilen zählen nicht zur Positionsmenge.',
  ];
  const gridH = Math.ceil(rows.length / 2) * 15 + 10;
  let noteH = 0;
  doc.font(F.body).fontSize(8.8);
  for (const line of note) noteH += doc.heightOfString(line, { width: WIDTH - 16, lineGap: 1.4 }) + 1.5;
  const totalH = 24 + gridH + 8 + Math.ceil(noteH) + 4;
  if (y + totalH > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  y = drawSectionTitle(doc, y, 'Übersicht');
  doc.rect(LEFT, y, WIDTH, gridH).fill(C.soft);
  rows.forEach(([label, value], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const cx = LEFT + 8 + col * 224;
    const cy = y + 7 + row * 15;
    doc.fillColor(C.muted).font(F.body).fontSize(9.2).text(label, cx, cy, { width: 170, lineBreak: false });
    doc.fillColor(C.ink).font(F.semibold).fontSize(10).text(String(value), cx + 170, cy - 0.5, {
      width: 42,
      align: 'right',
      lineBreak: false,
    });
  });
  y += gridH + 8;
  doc.fillColor(C.muted).font(F.italic).fontSize(8.8);
  for (const line of note) {
    doc.text(line, LEFT + 2, y, { width: WIDTH - 16, lineGap: 1.4 });
    y = doc.y + 1.5;
  }
  return y + 4;
}

// --- Mengenverzeichnis (REB) ---

function drawTableHead(doc, y) {
  doc.rect(LEFT, y, WIDTH, 20).fill(C.tableHead);
  doc.fillColor(C.label).font(F.heading).fontSize(7.1);
  doc.text('NR', NR_X, y + 6.6, { lineBreak: false, characterSpacing: 0.45 });
  doc.text('ANSATZ / FORMEL (REB)', TEXT_X, y + 6.6, { lineBreak: false, characterSpacing: 0.45 });
  doc.text('MENGE', QTY_X, y + 6.6, { width: QTY_W, align: 'right', lineBreak: false, characterSpacing: 0.45 });
  doc.text('EINHEIT', UNIT_X, y + 6.6, { width: UNIT_W, lineBreak: false, characterSpacing: 0.45 });
  return y + 20;
}

function newPage(doc) {
  doc.addPage();
  return drawTableHead(doc, PAGE.followTop);
}

function lineTexts(line) {
  const isComment = line.formula_key === 'kommentar' || line.reference_kind === 'kommentar';
  const isHelper = line.reference_kind === 'hilfswert';
  const def = MENGEN_FORMEL_MAP[line.formula_key] || null;
  const rebExpr = line.formula_key
    ? formatMengenRebAusdruck(line.formula_key, line.formula_values || {})
    : String(line.formula || '').trim();
  let main = String(
    line.description || (isComment ? 'Kommentar' : def?.label || (line.formula ? 'Freie Formel' : 'Mengenzeile')) || 'Mengenzeile'
  ).trim();
  if (isHelper) main = `(H) ${main}`;
  let sub = '';
  if (isComment) {
    if (line.formula && line.formula !== 'Kommentarzeile' && line.formula !== main) sub = line.formula;
  } else if (line.formula_key === 'freie_formel') {
    const expr = rebExpr || line.formula || '';
    if (expr) sub = `Ansatz: ${expr}`;
  } else if (line.formula_key === 'freie_menge') {
    sub = '';
  } else if (rebExpr && def) {
    sub = `${def.label}: ${rebExpr}`;
  } else if (line.formula) {
    sub = `Ansatz: ${line.formula}`;
  }
  if (line.note) sub = [sub, `Notiz: ${line.note}`].filter(Boolean).join(' · ');
  if (line.reference_kind === 'hilfswert') sub = [sub, 'Hilfswert – zählt nicht zur Positionsmenge'].filter(Boolean).join(' · ');
  return { main, sub, isComment, isHelper };
}

function drawPositionHeader(doc, y, group) {
  const { lv, lvQty, unit } = group;
  const no = String(lv.position_no || '').trim();
  const title = String(lv.short_text || lv.description || '').trim();
  const longText = lv.short_text && lv.description && lv.description !== lv.short_text ? String(lv.description).trim() : '';
  const rightText = `LV-Menge: ${fmtQty(lvQty)}${unit ? ` ${unit}` : ''}`;
  const boxW = WIDTH;
  const innerW = boxW - 8;
  const leftW = innerW - 132;
  doc.font(F.semibold).fontSize(10);
  const titleH = doc.heightOfString(title || ' ', { width: leftW, lineGap: 0.6 });
  let longH = 0;
  if (longText) {
    doc.font(F.body).fontSize(8.8);
    longH = doc.heightOfString(longText, { width: leftW, lineGap: 1.2 }) + 2;
  }
  const boxH = Math.max(28, Math.ceil(titleH + longH) + 12);
  const padTop = 7;
  doc.rect(LEFT, y, boxW, boxH).fill(C.soft);
  let tx = TEXT_X;
  if (no) {
    doc.fillColor(C.muted).font(F.body).fontSize(9.2).text(`OZ ${no}`, tx, y + padTop + 0.7, { lineBreak: false });
    tx += Math.max(68, doc.widthOfString(`OZ ${no}`) + 8);
  }
  doc.fillColor(C.ink).font(F.semibold).fontSize(10).text(title, tx, y + padTop, {
    width: Math.max(80, TEXT_X + leftW - tx),
    lineGap: 0.6,
  });
  if (longText) {
    doc.fillColor(C.muted).font(F.body).fontSize(8.8).text(longText, tx, y + padTop + titleH + 2, {
      width: Math.max(80, TEXT_X + leftW - tx),
      lineGap: 1.2,
    });
  }
  doc.fillColor(C.muted).font(F.body).fontSize(8.6).text(rightText, LEFT + boxW - 132, y + padTop + 0.5, {
    width: 124,
    align: 'right',
    lineBreak: false,
  });
  return y + boxH;
}

function drawLineRow(doc, y, line, lineNo) {
  const { main, sub, isComment, isHelper } = lineTexts(line);
  doc.font(F.semibold).fontSize(10);
  const mainH = doc.heightOfString(main || ' ', { width: TEXT_W, lineGap: 0.5 });
  let subH = 0;
  if (sub) {
    doc.font(F.body).fontSize(8.8);
    subH = doc.heightOfString(sub, { width: TEXT_W, lineGap: 1.2 });
  }
  const rowH = Math.max(20, Math.ceil(mainH + subH) + 8);
  if (y + rowH > PAGE_BOTTOM) {
    y = newPage(doc);
  }
  const cy = y + 4;
  doc.fillColor(C.muted).font(F.body).fontSize(9).text(String(lineNo), NR_X, cy + 0.5, {
    lineBreak: false,
  });
  doc
    .fillColor(isComment ? C.muted : C.ink)
    .font(isComment ? F.italic : F.semibold)
    .fontSize(10)
    .text(main, TEXT_X, cy, { width: TEXT_W, lineGap: 0.5 });
  if (sub) {
    doc.fillColor(C.muted).font(F.body).fontSize(8.8).text(sub, TEXT_X, cy + mainH + 0.8, {
      width: TEXT_W,
      lineGap: 1.2,
    });
  }
  const qtyColor = isComment || isHelper ? C.muted : C.ink;
  const qtyText = isComment ? '–' : `${fmtQty(line.quantity)}${isHelper ? ' (H)' : ''}`;
  doc.fillColor(qtyColor).font(isComment ? F.body : F.medium).fontSize(10).text(qtyText, QTY_X, cy, {
    width: QTY_W,
    align: 'right',
    lineBreak: false,
  });
  doc.fillColor(C.muted).font(F.body).fontSize(9.2).text(line.unit || '', UNIT_X, cy + 0.5, {
    width: UNIT_W,
    lineBreak: false,
  });
  doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.4).strokeColor(C.line).stroke();
  return y + rowH;
}

function drawPositionSummary(doc, y, group) {
  const { measured, lvQty, diff, deviationPct, warning, unit } = group;
  const withUnit = (val) => (unit ? `${val} ${unit}` : val);
  const parts = [`Summe Mengenermittlung: ${withUnit(fmtQty(measured))}`];
  if (lvQty > 0 || measured > 0) {
    parts.push(`LV-Menge: ${withUnit(fmtQty(lvQty))}`);
    if (deviationPct !== null) {
      parts.push(`Abweichung: ${diff > 0 ? '+' : ''}${withUnit(fmtQty(diff))} (${nfPct.format(deviationPct)} %)`);
    } else {
      parts.push(`Abweichung: ${diff > 0 ? '+' : ''}${withUnit(fmtQty(diff))}`);
    }
  }
  const text = parts.join(' · ');
  if (y + 26 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(warning ? C.danger : C.ink).font(F.semibold).fontSize(9.4).text(text, LEFT, y + 5, {
    width: WIDTH,
    align: 'right',
  });
  y += 18;
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.5).strokeColor(C.line).stroke();
  y += 10;
  return y;
}

function drawFreeHeader(doc, y) {
  const text = 'Freie Mengenzeilen (ohne LV-Position)';
  doc.rect(LEFT, y, WIDTH, 24).fill(C.soft);
  doc.fillColor(C.ink).font(F.semibold).fontSize(10).text(text, TEXT_X, y + 7, { lineBreak: false });
  return y + 24;
}

export function generateMengennachweisPdfBuffer({ project, sheet, lvItems = [], generatedBy = '' }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      bufferPages: true,
      info: {
        Title: `Mengennachweis ${project?.project_number || ''}`.trim(),
        Author: 'Galamanager',
        Subject: `Mengennachweis ${sheet?.title || ''} (REB 23.003)`.trim(),
      },
    });
    registerBriefpapierFonts(doc);
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const generatedAt = todayISO();
    const { groups, free } = groupItems(sheet, lvItems);
    const formeln = usedMengenFormeln(sheet.items || []);
    const { counts, freeCount } = countLines(sheet, free);

    // Seite 1: Deckblatt mit verwendeten Formeln und Übersicht
    let y = drawCoverHeader(doc, { project, sheet, generatedBy, generatedAt });
    y = drawFormelnSection(doc, y, formeln);
    y = drawUebersicht(doc, y, { groupsCount: groups.length, counts, freeCount });

    // Folgeseiten: Mengenverzeichnis nach REB 23.003
    doc.addPage();
    y = drawSectionTitle(doc, PAGE.followTop, 'Mengenverzeichnis', 'MENGENVERMITTLUNG NACH REB 23.003');
    if (y + 40 > PAGE_BOTTOM) {
      y = newPage(doc);
    } else {
      y = drawTableHead(doc, y);
    }

    for (const group of groups) {
      if (y + 100 > PAGE_BOTTOM) y = newPage(doc);
      y = drawPositionHeader(doc, y, group);
      let lineNo = 0;
      for (const line of group.lines) {
        lineNo += 1;
        y = drawLineRow(doc, y, line, lineNo);
      }
      y = drawPositionSummary(doc, y, group);
    }
    if (free.length > 0) {
      if (y + 70 > PAGE_BOTTOM) y = newPage(doc);
      y = drawFreeHeader(doc, y);
      let lineNo = 0;
      for (const line of free) {
        lineNo += 1;
        y = drawLineRow(doc, y, line, lineNo);
      }
      const freeSum = round3(
        free
          .filter((l) => (l.reference_kind || 'menge') === 'menge')
          .reduce((sum, l) => sum + (Number(l.quantity) || 0), 0)
      );
      if (y + 26 > PAGE_BOTTOM) {
        doc.addPage();
        y = PAGE.followTop;
      }
      y += 6;
      doc.fillColor(C.ink).font(F.semibold).fontSize(9.4).text(`Summe freie Mengenzeilen: ${fmtQty(freeSum)}`, LEFT, y, {
        width: WIDTH,
        align: 'right',
      });
      y += 18;
    }
    if (groups.length === 0 && free.length === 0) {
      doc.fillColor(C.muted).font(F.italic).fontSize(9.5).text('Noch keine Mengenzeilen vorhanden.', LEFT, y + 4, {
        width: WIDTH,
      });
    }

    finishFormDocument(doc, {
      title: 'MENGENNACHWEIS · REB 23.003',
      meta: [
        project?.project_number,
        sheet?.title,
        sheet?.measured_on ? fmtDate(sheet.measured_on) : '',
      ]
        .filter(Boolean)
        .join(' · '),
      footerLeft: ['Mengennachweis (REB 23.003)', project?.project_number, 'Galamanager'].filter(Boolean).join(' · '),
    });
    doc.end();
  });
}
