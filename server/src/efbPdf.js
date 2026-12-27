import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb, PDFName, PDFArray, PDFDict } from 'pdf-lib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE_221 = fs.readFileSync(path.join(__dirname, 'assets', 'efb', '221.pdf'));
const TEMPLATE_223 = fs.readFileSync(path.join(__dirname, 'assets', 'efb', '223.pdf'));

const BLACK = rgb(0, 0, 0);

const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfQty = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmtNum = (v) => nf2.format(Number(v) || 0);
const fmtQty = (v) => nfQty.format(Number(v) || 0);

function berlinDateString() {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());
}

function categoryGroup(category) {
  if (category === 'lohn') return 'lohn';
  if (category === 'material' || category === 'pflanze') return 'stoff';
  if (category === 'geraet') return 'geraet';
  if (category === 'sonstiges' || category === 'entsorgung') return 'sonstige';
  if (category === 'fremdunternehmer') return 'nachunternehmer';
  return 'sonstige';
}

function hoursOfLohnComponent(comp) {
  const unit = String(comp.unit || '').trim().toLowerCase();
  const qty = Number(comp.quantity) || 0;
  return /^min/.test(unit) ? qty / 60 : qty;
}

function hourlyRateOfLohnComponent(comp) {
  const unit = String(comp.unit || '').trim().toLowerCase();
  const cost = Number(comp.unit_cost) || 0;
  return /^min/.test(unit) ? cost * 60 : cost;
}

// EFB 221 (Zuschlagskalkulation) und EFB 223 (Aufgliederung der Einheitspreise) aus der Vorkalkulation aufbereiten
export function buildEfbData(kalkulation, calc) {
  const positions = calc.positions || kalkulation.positions || [];
  const totals = {
    lohn: { base: 0, bgk: 0, agk: 0, wug: 0, net: 0, rateBgk: 0, rateAgk: 0, rateWug: 0 },
    stoff: { base: 0, bgk: 0, agk: 0, wug: 0, net: 0, rateBgk: 0, rateAgk: 0, rateWug: 0 },
    geraet: { base: 0, bgk: 0, agk: 0, wug: 0, net: 0, rateBgk: 0, rateAgk: 0, rateWug: 0 },
    sonstige: { base: 0, bgk: 0, agk: 0, wug: 0, net: 0, rateBgk: 0, rateAgk: 0, rateWug: 0 },
    nachunternehmer: { base: 0, bgk: 0, agk: 0, wug: 0, net: 0, rateBgk: 0, rateAgk: 0, rateWug: 0 },
  };
  let lohnHours = 0;
  let lohnCostWeighted = 0;
  const efbPositions = [];

  for (const pos of positions) {
    const qty = Number(pos.quantity) || 0;
    const perUnit = {
      lohn: { base: 0, net: 0 },
      stoff: { base: 0, net: 0 },
      geraet: { base: 0, net: 0 },
      sonstige: { base: 0, net: 0 },
      nachunternehmer: { base: 0, net: 0 },
    };
    let hoursPerUnit = 0;
    for (const comp of pos.components || []) {
      const group = categoryGroup(comp.category);
      const base = Number(comp.base_cost) || 0;
      const bgk = Number(comp.bgk_amount) || 0;
      const agk = Number(comp.agk_amount) || 0;
      const wug = Number(comp.wug_amount) || 0;
      const net = Number(comp.net_price) || 0;
      perUnit[group].base += base;
      perUnit[group].net += net;
      totals[group].base += qty * base;
      totals[group].bgk += qty * bgk;
      totals[group].agk += qty * agk;
      totals[group].wug += qty * wug;
      totals[group].net += qty * net;
      totals[group].rateBgk += qty * base * (Number(comp.bgk_pct) || 0);
      totals[group].rateAgk += qty * base * (Number(comp.agk_pct) || 0);
      totals[group].rateWug += qty * base * (Number(comp.wug_pct) || 0);
      if (comp.category === 'lohn') {
        const h = hoursOfLohnComponent(comp);
        hoursPerUnit += h;
        const totalH = qty * h;
        lohnHours += totalH;
        lohnCostWeighted += totalH * hourlyRateOfLohnComponent(comp);
      }
    }
    const lohnNetPerUnit = round2(perUnit.lohn.net);
    const stoffNetPerUnit = round2(perUnit.stoff.net);
    const geraetNetPerUnit = round2(perUnit.geraet.net);
    let sonstigesNetPerUnit = round2(perUnit.sonstige.net + perUnit.nachunternehmer.net);
    let angebotenerEP = round2(lohnNetPerUnit + stoffNetPerUnit + geraetNetPerUnit + sonstigesNetPerUnit);
    if (pos.calculated && Math.abs(angebotenerEP - (Number(pos.unit_price) || 0)) >= 0.005) {
      // Rundungsdifferenz aus der Gruppenbildung ausgleichen, damit Sp. 6+7+8+9 = EP gilt
      sonstigesNetPerUnit = round2(sonstigesNetPerUnit + (Number(pos.unit_price) - angebotenerEP));
      angebotenerEP = round2(lohnNetPerUnit + stoffNetPerUnit + geraetNetPerUnit + sonstigesNetPerUnit);
    }
    efbPositions.push({
      id: pos.id,
      position_no: pos.position_no || '',
      short_text: pos.short_text || '',
      description: pos.description || '',
      quantity: qty,
      unit: pos.unit || '',
      position_type: pos.position_type || 'normal',
      calculated: Boolean(pos.calculated),
      hoursPerUnit: round2(hoursPerUnit),
      lohnNetPerUnit,
      stoffNetPerUnit,
      geraetNetPerUnit,
      sonstigesNetPerUnit,
      angebotenerEP,
    });
  }

  const groups = {};
  for (const key of Object.keys(totals)) {
    const t = totals[key];
    const base = round2(t.base);
    const bgk = round2(t.bgk);
    const agk = round2(t.agk);
    const wug = round2(t.wug);
    const net = round2(t.net);
    // Bei Zuschlagskalkulation 1 sind die Zuschlagssätze unmittelbar % der EKT (gewichtete Nominalsätze);
    // bei Zuschlagskalkulation 2 werden die effektiven Zuschläge auf die EKT umgerechnet.
    let bgkPct;
    let agkPct;
    let wugPct;
    if (calc.method === 'zuschlag1') {
      bgkPct = base > 0 ? round2(t.rateBgk / base) : 0;
      agkPct = base > 0 ? round2(t.rateAgk / base) : 0;
      wugPct = base > 0 ? round2(t.rateWug / base) : 0;
    } else {
      bgkPct = base > 0 ? round2((bgk / base) * 100) : 0;
      agkPct = base > 0 ? round2((agk / base) * 100) : 0;
      wugPct = base > 0 ? round2((wug / base) * 100) : 0;
    }
    groups[key] = {
      base,
      bgk,
      agk,
      wug,
      net,
      bgkPct,
      agkPct,
      wugPct,
      totalPct: round2(bgkPct + agkPct + wugPct),
    };
  }

  const calcNet = round2(calc.net_total);
  const groupNetSum = round2(Object.values(groups).reduce((s, g) => s + g.net, 0));
  const diff = round2(calcNet - groupNetSum);
  if (diff !== 0) {
    // Zent-Rundungsdifferenz den Sonstigen Kosten zuordnen, damit die Angebotssumme exakt der Kalkulation entspricht
    groups.sonstige.net = round2(groups.sonstige.net + diff);
  }
  const ektTotal = round2(Object.values(groups).reduce((s, g) => s + g.base, 0));
  const totalHours = round2(calc.lohn_hours ?? lohnHours);
  const ml = totalHours > 0 ? round2(lohnCostWeighted / (lohnHours || totalHours)) : 0;
  const lohnzusatzPct = 0;
  const lohnnebenPct = 0;
  const kl = round2(ml * (1 + (lohnzusatzPct + lohnnebenPct) / 100));
  const zuschlagLohnPct = groups.lohn.totalPct;
  const vl = round2(kl * (1 + zuschlagLohnPct / 100));

  return {
    positions: efbPositions,
    groups,
    totalHours,
    ml,
    lohnzusatzPct,
    lohnnebenPct,
    kl,
    zuschlagLohnPct,
    vl,
    ektTotal,
    netTotal: calcNet,
    vatRate: Number(kalkulation.vat_rate) || 0,
  };
}

function methodLabel(kalkulation) {
  const a = kalkulation.ansatz || {};
  const method = a.method === 'zuschlag2' ? 'Zuschlagskalkulation 2' : 'Zuschlagskalkulation 1';
  const dist = a.distribution === 'gleich' ? 'gleichbelastend' : 'ungleichbelastend';
  return `${method} / ${dist}`;
}

// --- Text-Overlay auf den amtlichen VHB-Formblättern (Stand 2023) ---

function cleanWinAnsi(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/\t/g, ' ')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(
      /[^\n\x20-\x7E\u00A0-\u00FF\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178]/g,
      ''
    );
}

function fitSingleLine(text, font, maxWidth, maxSize, minSize = 6) {
  let s = cleanWinAnsi(text).replace(/\s+/g, ' ').trim();
  let size = maxSize;
  while (size > minSize && font.widthOfTextAtSize(s, size) > maxWidth) size -= 0.25;
  if (font.widthOfTextAtSize(s, size) > maxWidth) {
    while (s.length > 1 && font.widthOfTextAtSize(`${s}...`, size) > maxWidth) s = s.slice(0, -1);
    s = `${s}...`;
  }
  return { text: s, size };
}

function wrapLines(text, font, size, maxWidth, maxLines = Infinity) {
  const clean = cleanWinAnsi(text);
  const lines = [];
  for (const para of clean.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let cur = '';
    for (const word of words) {
      const test = cur ? `${cur} ${word}` : word;
      if (font.widthOfTextAtSize(test, size) <= maxWidth) {
        cur = test;
        continue;
      }
      if (cur) {
        lines.push(cur);
        cur = '';
      }
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        cur = word;
      } else {
        let part = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(part + ch, size) <= maxWidth) part += ch;
          else {
            if (part) lines.push(part);
            part = ch;
          }
        }
        cur = part;
      }
    }
    if (cur) lines.push(cur);
  }
  if (lines.length > maxLines) {
    const out = lines.slice(0, maxLines);
    let last = out[maxLines - 1] || '';
    while (last && font.widthOfTextAtSize(`${last}...`, size) > maxWidth) last = last.slice(0, -1);
    out[maxLines - 1] = `${last}...`;
    return out;
  }
  return lines;
}

function drawBoxText(
  page,
  text,
  font,
  { x, y, w, h, padX = 3, align = 'left', size = 10, minSize = 6, valign = 'middle' }
) {
  const innerWidth = Math.max(1, w - 2 * padX);
  const fitted = fitSingleLine(text, font, innerWidth, size, minSize);
  if (!fitted.text) return;
  const width = font.widthOfTextAtSize(fitted.text, fitted.size);
  let tx = x + padX;
  if (align === 'right') tx = x + w - padX - width;
  else if (align === 'center') tx = x + (w - width) / 2;
  const ty = valign === 'middle' ? y + (h - fitted.size * 0.72) / 2 : y + padX;
  page.drawText(fitted.text, { x: tx, y: ty, size: fitted.size, font, color: BLACK });
}

function drawCellNumber(page, font, text, xLeft, xRight, yBottom, yTop, opts = {}) {
  drawBoxText(page, text, font, {
    x: xLeft,
    y: yBottom,
    w: xRight - xLeft,
    h: yTop - yBottom,
    padX: opts.padX ?? 4,
    align: 'right',
    size: opts.size ?? 9.5,
    minSize: opts.minSize ?? 6.5,
  });
}

function drawHeader(page, fonts, values) {
  // Kopfzeilenfelder laut VHB-Formblatt (Stand 2023)
  drawBoxText(page, values.bieter, fonts.bold, {
    x: 64.1,
    y: 731.5,
    w: 340.6 - 64.1,
    h: 748.6 - 731.5,
    padX: 2.5,
    align: 'left',
    size: 9.5,
    minSize: 7,
  });
  drawBoxText(page, values.vergabenummer, fonts.bold, {
    x: 341.1,
    y: 731.5,
    w: 469.9 - 341.1,
    h: 748.6 - 731.5,
    padX: 2.5,
    align: 'left',
    size: 9.5,
    minSize: 7,
  });
  drawBoxText(page, values.datum, fonts.bold, {
    x: 470.5,
    y: 731.5,
    w: 559.7 - 470.5,
    h: 748.6 - 731.5,
    padX: 2.5,
    align: 'left',
    size: 9.5,
    minSize: 7,
  });

  // Baumaßnahme: zwei Zeilen im Feld zwischen y=680 und y=731.5
  const maxTitleWidth = 495.6 - 5;
  let titleSize = 9.5;
  let titleLines = wrapLines(values.baumassnahme, fonts.bold, titleSize, maxTitleWidth);
  while (titleLines.length > 2 && titleSize > 7) {
    titleSize -= 0.25;
    titleLines = wrapLines(values.baumassnahme, fonts.bold, titleSize, maxTitleWidth);
  }
  if (titleLines.length > 2) titleLines = wrapLines(values.baumassnahme, fonts.bold, titleSize, maxTitleWidth, 2);
  titleLines.slice(0, 2).forEach((line, i) => {
    page.drawText(line, { x: 66.5, y: i === 0 ? 701.5 : 684.5, size: titleSize, font: fonts.bold, color: BLACK });
  });

  // Leistung: einzeiliges Feld zwischen y=639.8 und y=680
  drawBoxText(page, values.leistung, fonts.bold, {
    x: 64.1,
    y: 640.6,
    w: 495.6,
    h: 18.4,
    padX: 2.5,
    align: 'left',
    size: 9.5,
    minSize: 6.5,
  });
}

function removeFormFields(pdfDoc) {
  // AcroForm-Felder samt Widget-Annotationen entfernen (die Bedruckung/Struktur der Formularseiten bleibt unverändert)
  for (const page of pdfDoc.getPages()) {
    const annots = page.node.lookup(PDFName.of('Annots'));
    if (!(annots instanceof PDFArray)) continue;
    const keep = [];
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const obj = pdfDoc.context.lookup(ref);
      const subtype = obj instanceof PDFDict ? obj.lookup(PDFName.of('Subtype')) : null;
      if (!(subtype instanceof PDFName) || subtype.asString() !== '/Widget') keep.push(ref);
    }
    if (keep.length) page.node.set(PDFName.of('Annots'), pdfDoc.context.obj(keep));
    else page.node.delete(PDFName.of('Annots'));
  }
  if (pdfDoc.catalog.get(PDFName.of('AcroForm'))) pdfDoc.catalog.delete(PDFName.of('AcroForm'));
}

function baseHeaderValues(kalkulation) {
  return {
    bieter: kalkulation.bidder || 'abel. – Ihr Landschaftsgärtner',
    vergabenummer: kalkulation.tender_number || '',
    datum: berlinDateString(),
    baumassnahme: kalkulation.title || '',
    leistung: kalkulation.description || kalkulation.title || 'Leistungsverzeichnis',
  };
}

// --- EFB 221 ---

async function buildEfb221Pdf({ kalkulation, calc, arbeitsbereichName = null }) {
  const data = buildEfbData(kalkulation, calc);
  const dateStr = berlinDateString();
  const pdfDoc = await PDFDocument.load(TEMPLATE_221);
  removeFormFields(pdfDoc);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fonts = { font, bold };
  const pages = pdfDoc.getPages();
  const page1 = pages[0];
  const page2 = pages[1];

  drawHeader(page1, fonts, baseHeaderValues(kalkulation));

  // Abschnitt 1: Verrechnungslohn
  drawCellNumber(page1, font, fmtNum(data.ml), 495.7, 560.0, 541.6, 573.2);
  drawCellNumber(page1, font, fmtNum(data.lohnzusatzPct), 440.5, 495.7, 509.9, 541.6);
  drawCellNumber(page1, font, fmtNum(data.lohnnebenPct), 440.5, 495.7, 478.5, 509.9);
  drawCellNumber(page1, font, fmtNum(data.kl), 495.7, 560.0, 447.1, 478.5);
  drawCellNumber(page1, font, fmtNum(data.zuschlagLohnPct), 440.5, 495.7, 415.7, 447.1);
  drawCellNumber(page1, font, fmtNum(data.vl), 495.7, 560.0, 384.3, 415.7);

  // Abschnitt 2: Zuschläge (2.3 ist im Formblatt durchgestrichen und bleibt unverändert)
  const g = data.groups;
  const groupOrder = ['lohn', 'stoff', 'geraet', 'sonstige', 'nachunternehmer'];
  const colEdges = [233.8, 293.6, 357.9, 422.2, 495.7, 560.0];
  const drawSurchargeRow = (yBottom, yTop, values) => {
    groupOrder.forEach((key, i) => {
      drawCellNumber(page1, font, values(key), colEdges[i], colEdges[i + 1], yBottom, yTop);
    });
  };
  drawSurchargeRow(266.0, 288.8, (k) => fmtNum(g[k].bgkPct));
  drawSurchargeRow(243.1, 266.0, (k) => fmtNum(g[k].agkPct));
  // Wagnis und Gewinn: im Kalkulationsansatz eine gemeinsame Quote -> Zeile 2.3.1 (Gewinn), 2.3.2/2.3.3 = 0
  drawSurchargeRow(197.3, 220.1, (k) => fmtNum(g[k].wugPct));
  drawSurchargeRow(174.4, 197.3, () => fmtNum(0));
  drawSurchargeRow(151.2, 174.4, () => fmtNum(0));
  drawSurchargeRow(127.8, 151.2, (k) => fmtNum(g[k].totalPct));

  // Seite 2: Ermittlung der Angebotssumme
  // 3.1 Eigene Lohnkosten: Verrechnungslohn und Gesamtstunden auf der zweiten Zeile neben dem vorgedruckten "x";
  // die Angebotssumme (VL x Gesamtstunden) steht in der Spalte Angebotssumme der zweiten Zeile (erste Zeile ist im Formblatt ausgekreuzt).
  const vlText = `${fmtNum(data.vl)} €/h`;
  const vlWidth = font.widthOfTextAtSize(vlText, 8.5);
  page2.drawText(vlText, { x: 207 - vlWidth, y: 637.3, size: 8.5, font, color: BLACK });
  page2.drawText(`${fmtNum(data.totalHours)} h`, { x: 226, y: 637.3, size: 8.5, font, color: BLACK });
  drawCellNumber(page2, font, fmtNum(g.lohn.net), 468.3, 559.7, 621.5, 653.2, { size: 9.5 });

  const p2rows = [
    [589.9, 621.5, g.stoff],
    [552.1, 589.9, g.geraet],
    [520.4, 552.1, g.sonstige],
    [489.5, 520.4, g.nachunternehmer],
  ];
  for (const [yBottom, yTop, grp] of p2rows) {
    drawCellNumber(page2, font, fmtNum(grp.base), 312.1, 412.7, yBottom, yTop);
    drawCellNumber(page2, font, fmtNum(grp.totalPct), 413.2, 467.8, yBottom, yTop);
    drawCellNumber(page2, font, fmtNum(grp.net), 468.3, 559.7, yBottom, yTop);
  }
  drawCellNumber(page2, font, fmtNum(data.netTotal), 468.3, 559.7, 459.1, 489.5, { size: 10 });

  // Erläuterungen des Bieters (Zeilen im vorgedruckten Kasten, y=423.1 bis 85.1, Zeilenabstand 26)
  const notes = [
    `Automatisch erstellt aus der Vorkalkulation ${kalkulation.kalkulation_number} „${kalkulation.title}“ am ${dateStr}; Verfahren: ${methodLabel(
      kalkulation
    )}${arbeitsbereichName ? ` · Arbeitsbereich ${arbeitsbereichName}` : ' · Standardansatz'}.`,
    'Zuordnung der Teilleistungen: Stoffkosten = Material + Pflanze; Sonstige Kosten = Sonstiges + Entsorgung; Nachunternehmerleistungen = Fremdleistung.',
    'Mittellohn ML = gewichteter durchschnittlicher Lohnansatz der Lohnbestandteile; Lohnzusatzkosten und Lohnnebenkosten werden nicht separat ausgewiesen (0 %).',
    'Wagnis und Gewinn gemäß Kalkulationsansatz zusammengefasst in Zeile 2.3.1 (2.3.2 und 2.3.3 = 0 %). Alle Beträge netto ohne Umsatzsteuer.',
  ];
  const noteLines = [];
  for (const note of notes) {
    for (const line of wrapLines(note, font, 6.6, 490)) noteLines.push(line);
  }
  noteLines.slice(0, 13).forEach((line, i) => {
    page2.drawText(line, { x: 66.5, y: 406.8 - i * 26, size: 6.6, font, color: BLACK });
  });

  return { bytes: await pdfDoc.save(), data };
}

// --- EFB 223 ---

async function buildEfb223Pdf({ kalkulation, calc }) {
  const data = buildEfbData(kalkulation, calc);
  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.Helvetica);
  const bold = await outDoc.embedFont(StandardFonts.HelveticaBold);
  const fonts = { font, bold };

  const rowsY = [
    565.0, 536.2, 507.3, 478.4, 449.6, 420.7, 391.9, 363.1, 334.2, 305.3, 276.5, 247.6, 218.8, 190.0, 161.1, 132.2,
  ];
  const colsX = [63.8, 121.7, 229.2, 272.2, 302.7, 339.5, 376.2, 413.0, 458.9, 497.2, 560.0];
  const positions = data.positions;
  const chunks = [];
  for (let i = 0; i < positions.length; i += 15) chunks.push(positions.slice(i, i + 15));
  if (chunks.length === 0) chunks.push([]);

  const headerValues = baseHeaderValues(kalkulation);
  for (const chunk of chunks) {
    const tpl = await PDFDocument.load(TEMPLATE_223);
    removeFormFields(tpl);
    const [copied] = await outDoc.copyPages(tpl, [0]);
    const page = outDoc.addPage(copied);
    drawHeader(page, fonts, headerValues);

    chunk.forEach((pos, rowIndex) => {
      const yTop = rowsY[rowIndex];
      const yBottom = rowsY[rowIndex + 1];
      // Die amtlichen Formularfelder liegen in den Zeilen 1–4 oberhalb der Zeilenmitte; Text dort zentriert einsetzen
      const centerY = yTop - 10.9;

      const short = (pos.short_text || pos.description || '').split('\n')[0].trim();
      // Spalte 1: OZ
      drawBoxText(page, pos.position_no || '', font, {
        x: colsX[0],
        y: centerY - 7,
        w: colsX[1] - colsX[0],
        h: 14,
        padX: 4,
        align: 'left',
        size: 8.5,
        minSize: 6.5,
      });
      // Spalte 2: Kurzbezeichnung (ein- oder zweizeilig, in der Zeile zentriert)
      let nameSize = 8.5;
      let nameLines = wrapLines(short, font, nameSize, colsX[2] - colsX[1] - 6);
      while (nameLines.length > 2 && nameSize > 6.5) {
        nameSize -= 0.25;
        nameLines = wrapLines(short, font, nameSize, colsX[2] - colsX[1] - 6);
      }
      if (nameLines.length > 2) nameLines = wrapLines(short, font, nameSize, colsX[2] - colsX[1] - 6, 2);
      const lineHeight = nameSize * 1.2;
      const blockH = nameLines.length * lineHeight;
      const firstBaseline = yBottom + (yTop - yBottom - blockH) / 2 + blockH - nameSize * 0.85;
      nameLines.forEach((line, i) => {
        page.drawText(line, { x: colsX[1] + 3, y: firstBaseline - i * lineHeight, size: nameSize, font, color: BLACK });
      });

      const drawCell = (colIndex, text, opts = {}) => {
        drawBoxText(page, text, opts.bold ? bold : font, {
          x: colsX[colIndex],
          y: centerY - 7,
          w: colsX[colIndex + 1] - colsX[colIndex],
          h: 14,
          padX: opts.padX ?? 3,
          align: opts.align ?? 'right',
          size: opts.size ?? 8.8,
          minSize: 6.2,
        });
      };
      drawCell(2, fmtQty(pos.quantity));
      drawCell(3, pos.unit || '', { align: 'center', padX: 1, size: 8 });
      drawCell(4, pos.calculated && pos.hoursPerUnit > 0 ? fmtNum(pos.hoursPerUnit) : '');
      drawCell(5, pos.calculated ? fmtNum(pos.lohnNetPerUnit) : '');
      drawCell(6, pos.calculated ? fmtNum(pos.stoffNetPerUnit) : '');
      drawCell(7, pos.calculated ? fmtNum(pos.geraetNetPerUnit) : '');
      drawCell(8, pos.calculated ? fmtNum(pos.sonstigesNetPerUnit) : '');
      drawCell(9, pos.calculated ? fmtNum(pos.angebotenerEP) : '', { padX: 4, size: 9 });
    });
  }

  return { bytes: await outDoc.save(), data };
}

export function efbPdfFilename(form, kalkulation) {
  const num = String(kalkulation.kalkulation_number || '').replace(/[^A-Za-z0-9_-]/g, '_');
  return `EFB_${form}_${num}.pdf`;
}

export async function generateEfb221Pdf(input) {
  return buildEfb221Pdf(input);
}

export async function generateEfb223Pdf(input) {
  return buildEfb223Pdf(input);
}

export async function sendEfb221Pdf(res, input) {
  const { bytes } = await buildEfb221Pdf(input);
  const filename = efbPdfFilename('221', input.kalkulation);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(Buffer.from(bytes));
}

export async function sendEfb223Pdf(res, input) {
  const { bytes } = await buildEfb223Pdf(input);
  const filename = efbPdfFilename('223', input.kalkulation);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(Buffer.from(bytes));
}
