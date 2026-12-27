import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#9aa8a0';
const HEAD_BG = '#edf5ef';
const BOX_BG = '#f4faf6';

const LEFT = 40;
const RIGHT = 555;
const WIDTH = RIGHT - LEFT;
const PAGE_BOTTOM = 782;

const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfQty = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const fmtNum = (v) => nf2.format(Number(v) || 0);
const fmtQty = (v) => nfQty.format(Number(v) || 0);
const fmtPct = (v) => `${nf2.format(Number(v) || 0)} %`;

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

// --- PDF-Hilfsfunktionen ---

function createDoc(title) {
  return new PDFDocument({
    size: 'A4',
    margins: { top: 30, left: LEFT, right: 40, bottom: 40 },
    bufferPages: true,
    info: { Title: title, Author: 'Galamanager' },
  });
}

function drawFormTitle(doc, { formNo, formTitle, source, firstPage }) {
  if (firstPage) {
    doc.image(LOGO_PATH, LEFT, 28, { width: 115 });
  }
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(17).text(formNo, LEFT, 28, { width: WIDTH, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor(INK).text(formTitle, LEFT, 50, { width: WIDTH, align: 'right' });
  doc.fontSize(7).fillColor(MUTED).text(source, LEFT, 62, { width: WIDTH, align: 'right' });
  return firstPage ? 84 : 80;
}

function drawCell(doc, x, y, w, h, rawCell, opts = {}) {
  const c = typeof rawCell === 'string' || typeof rawCell === 'number' ? { text: String(rawCell) } : rawCell || {};
  const fill = c.fill || opts.fill || '#ffffff';
  doc.lineWidth(0.6);
  doc.rect(x, y, w, h).fillAndStroke(fill, LINE);
  const pad = c.pad ?? opts.pad ?? 3;
  const align = c.align || opts.align || 'left';
  if (c.title !== undefined) {
    const titleSize = c.titleSize || 8;
    doc.fillColor(c.color || INK).font('Helvetica-Bold').fontSize(titleSize);
    const titleH = doc.heightOfString(String(c.title), { width: w - 2 * pad, align, lineGap: 0.4 });
    doc.text(String(c.title), x + pad, y + pad, {
      width: w - 2 * pad,
      align,
      height: Math.max(0, h - 2 * pad),
      ellipsis: true,
      lineGap: 0.4,
    });
    if (c.sub) {
      const subY = y + pad + titleH + 1.5;
      doc.fillColor(MUTED).font('Helvetica').fontSize(c.subSize || 6.6);
      doc.text(String(c.sub), x + pad, subY, {
        width: w - 2 * pad,
        align,
        height: Math.max(0, y + h - pad - subY),
        ellipsis: true,
        lineGap: 0.4,
      });
    }
    return;
  }
  const bold = c.bold ?? opts.bold ?? false;
  const size = c.size || opts.size || 7.5;
  doc.fillColor(c.color || opts.color || INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size);
  const text = String(c.text ?? '');
  const textH = doc.heightOfString(text, { width: w - 2 * pad, align, lineGap: 0.5 });
  const vAlign = c.valign || opts.valign;
  const ty = vAlign === 'middle' && textH <= h - 2 * pad ? y + (h - textH) / 2 : y + pad;
  doc.text(text, x + pad, ty, {
    width: w - 2 * pad,
    align,
    height: h - 2 * pad,
    ellipsis: true,
    lineGap: 0.5,
  });
}

function drawRow(doc, y, widths, cells, opts = {}) {
  const h = opts.h ?? 22;
  let x = opts.x ?? LEFT;
  let col = 0;
  for (const raw of cells) {
    const c = typeof raw === 'string' || typeof raw === 'number' ? { text: String(raw) } : raw || {};
    const span = c.span || 1;
    const w = widths.slice(col, col + span).reduce((s, v) => s + v, 0);
    if (w > 0) drawCell(doc, x, y, w, h, c, opts);
    x += w;
    col += span;
  }
  while (col < widths.length) {
    drawCell(doc, x, y, widths[col], h, { text: '' }, opts);
    x += widths[col];
    col += 1;
  }
  return y + h;
}

function drawInfoField(doc, x, y, w, h, label, value) {
  doc.lineWidth(0.6);
  doc.rect(x, y, w, h).fillAndStroke('#ffffff', LINE);
  doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(label, x + 4, y + 4, { width: w - 8, lineBreak: false });
  if (value) {
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text(String(value), x + 4, y + 16, {
      width: w - 8,
      height: h - 19,
      ellipsis: true,
      lineGap: 1,
    });
  }
}

function drawInfoRow(doc, y, h, fields) {
  let x = LEFT;
  for (const f of fields) {
    drawInfoField(doc, x, y, f.w, h, f.label, f.value);
    x += f.w;
  }
  return y + h;
}

function addFooters(doc, footerLabel) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.lineWidth(0.5).moveTo(LEFT, 800).lineTo(RIGHT, 800).strokeColor(LINE).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(7);
    doc.text(`${footerLabel} · Galamanager`, LEFT, 807, { width: WIDTH - 70, align: 'left', lineBreak: false });
    doc.text(`Seite ${i + 1} von ${range.count}`, RIGHT - 70, 807, { width: 70, align: 'right', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }
}

function methodLabel(kalkulation) {
  const a = kalkulation.ansatz || {};
  const method = a.method === 'zuschlag2' ? 'Zuschlagskalkulation 2' : 'Zuschlagskalkulation 1';
  const dist = a.distribution === 'gleich' ? 'gleichbelastend' : 'ungleichbelastend';
  return `${method} / ${dist}`;
}

// --- EFB 221 ---

function drawEfb221Page1(doc, kalkulation, data, ctx) {
  const yStart = drawFormTitle(doc, {
    formNo: '221',
    formTitle: '(Preisermittlung bei Zuschlagskalkulation)',
    source: 'VHB-Bund-Ausgabe 2008',
    firstPage: true,
  });
  let y = yStart;
  y = drawInfoRow(doc, y, 40, [
    { label: 'Bieter', value: ctx.bieter, w: 245 },
    { label: 'Vergabenummer', value: kalkulation.tender_number || '', w: 120 },
    { label: 'Datum', value: ctx.dateStr, w: 150 },
  ]);
  y = drawInfoRow(doc, y, 36, [{ label: 'Baumaßnahme', value: kalkulation.title || '', w: WIDTH }]);
  y = drawInfoRow(doc, y, 36, [
    {
      label: 'Angebot für',
      value: [kalkulation.client_name, kalkulation.site_address].filter(Boolean).join(' · '),
      w: WIDTH,
    },
  ]);

  y += 12;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text('Angaben zur Kalkulation mit vorbestimmten Zuschlägen', LEFT, y);
  y += 16;

  const cols1 = [26, 351, 64, 74];
  y = drawRow(
    doc,
    y,
    cols1,
    [
      { text: '1', bold: true },
      { text: 'Angaben über den Verrechnungslohn', bold: true },
      { text: 'Zuschlag\n%', bold: true, align: 'center' },
      { text: '€/h', bold: true, align: 'center' },
    ],
    { h: 26, fill: HEAD_BG }
  );
  y = drawRow(
    doc,
    y,
    cols1,
    [
      '1.1',
      {
        title: 'Mittellohn ML',
        sub: 'einschl. Lohnzulagen u. Lohnerhöhung, wenn keine Lohngleitklausel vereinbart wird',
      },
      '',
      { text: data.ml > 0 ? fmtNum(data.ml) : '–', align: 'right', bold: true },
    ],
    { h: 30 }
  );
  y = drawRow(
    doc,
    y,
    cols1,
    [
      '1.2',
      {
        title: 'Lohnzusatzkosten',
        sub: 'Sozialkosten, Soziallöhne und lohnbezogene Kosten, als Zuschlag auf ML',
      },
      { text: fmtPct(data.lohnzusatzPct), align: 'right' },
      '',
    ],
    { h: 30 }
  );
  y = drawRow(
    doc,
    y,
    cols1,
    [
      '1.3',
      {
        title: 'Lohnnebenkosten',
        sub: 'Auslösungen, Fahrgelder, als Zuschlag auf ML',
      },
      { text: fmtPct(data.lohnnebenPct), align: 'right' },
      '',
    ],
    { h: 30 }
  );
  y = drawRow(
    doc,
    y,
    cols1,
    [
      '1.4',
      { title: 'Kalkulationslohn KL', sub: '(Summe 1.1 bis 1.3)' },
      '',
      { text: data.kl > 0 ? fmtNum(data.kl) : '–', align: 'right', bold: true, fill: BOX_BG },
    ],
    { h: 26 }
  );
  y = drawRow(
    doc,
    y,
    cols1,
    [
      '1.5',
      { title: 'Zuschlag auf Kalkulationslohn', sub: '(aus Zeile 2.4, Spalte 1)' },
      { text: fmtPct(data.zuschlagLohnPct), align: 'right' },
      '',
    ],
    { h: 26 }
  );
  y = drawRow(
    doc,
    y,
    cols1,
    [
      '1.6',
      { title: 'Verrechnungslohn VL', sub: '(Summe 1.4 und 1.5, VL im Formblatt 223 berücksichtigen)' },
      '',
      { text: data.vl > 0 ? fmtNum(data.vl) : '–', align: 'right', bold: true, fill: BOX_BG },
    ],
    { h: 30 }
  );

  y += 12;
  const g = data.groups;
  const cols2 = [26, 174, 63, 63, 63, 63, 63];
  y = drawRow(doc, y, cols2, [
    { text: '2', bold: true },
    { text: 'Zuschläge auf die Einzelkosten der Teilleistungen = unmittelbare Herstellungskosten', bold: true, span: 6 },
  ], { h: 21, fill: HEAD_BG });
  y = drawRow(
    doc,
    y,
    cols2,
    [
      '',
      { text: 'Zuschläge in % auf', align: 'right', size: 6.8, valign: 'middle' },
      { text: 'Lohn', bold: true, align: 'center', valign: 'middle' },
      { text: 'Stoffkosten', bold: true, align: 'center', valign: 'middle' },
      { text: 'Geräte-\nkosten', bold: true, align: 'center', valign: 'middle' },
      { text: 'Sonstige Kos-\nten', bold: true, align: 'center', valign: 'middle' },
      { text: 'Nachunter-\nnehmer-\nleistungen', bold: true, align: 'center', valign: 'middle', size: 6.6 },
    ],
    { h: 32 }
  );
  const groupOrder = ['lohn', 'stoff', 'geraet', 'sonstige', 'nachunternehmer'];
  const surchargeRows = [
    ['2.1', 'Baustellengemeinkosten', 'bgkPct'],
    ['2.2', 'Allgemeine Geschäftskosten', 'agkPct'],
    ['2.3', 'Wagnis und Gewinn', 'wugPct'],
    ['2.4', 'Gesamtzuschläge', 'totalPct'],
  ];
  for (const [no, label, key] of surchargeRows) {
    const totalRow = no === '2.4';
    y = drawRow(
      doc,
      y,
      cols2,
      [
        { text: no, bold: totalRow },
        { text: label, bold: totalRow },
        ...groupOrder.map((k) => ({ text: fmtPct(g[k][key]), align: 'right', bold: totalRow })),
      ],
      { h: 21, fill: totalRow ? BOX_BG : '#ffffff' }
    );
  }
  y += 8;
  doc
    .fillColor(MUTED)
    .font('Helvetica')
    .fontSize(6.8)
    .text(
      'Die Zuschläge werden als effektive Prozentsätze auf die Einzelkosten der jeweiligen Kostenart aus der Vorkalkulation übernommen (auch bei Zuschlagskalkulation 2 und abweichenden Positionszuschlägen).',
      LEFT,
      y,
      { width: WIDTH }
    );
}

function drawEfb221Page2(doc, kalkulation, data, ctx) {
  doc.addPage();
  const yStart = drawFormTitle(doc, {
    formNo: '221',
    formTitle: '(Preisermittlung bei Zuschlagskalkulation)',
    source: 'VHB-Bund-Ausgabe 2008',
    firstPage: false,
  });
  let y = yStart + 2;
  const g = data.groups;
  const cols3 = [26, 225, 86, 82, 96];
  y = drawRow(doc, y, cols3, [
    { text: '3.', bold: true },
    { text: 'Ermittlung der Angebotssumme', bold: true, span: 4 },
  ], { h: 20, fill: HEAD_BG });
  y = drawRow(
    doc,
    y,
    cols3,
    [
      '',
      '',
      {
        text: 'Einzelkosten der Teilleistungen = unmittelbare Herstellungskosten\n€',
        bold: true,
        align: 'center',
        size: 6.8,
      },
      { text: 'Gesamtzuschläge\ngem. 2.4\n%', bold: true, align: 'center', size: 6.8 },
      { text: 'Angebotssumme\n€', bold: true, align: 'center', size: 6.8 },
    ],
    { h: 46, fill: BOX_BG }
  );
  y = drawRow(
    doc,
    y,
    cols3,
    [
      '3.1',
      {
        title: 'Eigene Lohnkosten',
        sub: `Verrechnungslohn (1.6) × Gesamtstunden: ${data.vl > 0 ? `${fmtNum(data.vl)} €/h` : '–'} × ${fmtNum(
          data.totalHours
        )} h`,
      },
      { text: fmtNum(g.lohn.base), align: 'right' },
      { text: fmtPct(g.lohn.totalPct), align: 'right' },
      { text: fmtNum(g.lohn.net), align: 'right', bold: true },
    ],
    { h: 34 }
  );
  const rows3 = [
    ['3.2', 'Stoffkosten', '(einschl. Kosten für Hilfsstoffe)', g.stoff],
    ['3.3', 'Gerätekosten', '(einschließlich Kosten für Energie und Betriebsstoffe)', g.geraet],
    ['3.4', 'Sonstige Kosten', '(vom Bieter zu erläutern)', g.sonstige],
    ['3.5', 'Nachunternehmerleistungen', '', g.nachunternehmer],
  ];
  for (const [no, title, sub, grp] of rows3) {
    y = drawRow(
      doc,
      y,
      cols3,
      [
        no,
        sub ? { title, sub } : { title },
        { text: fmtNum(grp.base), align: 'right' },
        { text: fmtPct(grp.totalPct), align: 'right' },
        { text: fmtNum(grp.net), align: 'right', bold: true },
      ],
      { h: sub ? 30 : 24 }
    );
  }
  y = drawRow(
    doc,
    y,
    cols3,
    [
      '',
      { text: 'Angebotssumme ohne Umsatzsteuer', bold: true },
      { text: fmtNum(data.ektTotal), align: 'right', bold: true },
      '',
      { text: fmtNum(data.netTotal), align: 'right', bold: true, fill: BOX_BG },
    ],
    { h: 27, fill: BOX_BG }
  );

  y += 16;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.5).text('eventuelle Erläuterungen des Bieters:', LEFT, y);
  y += 14;
  const notes = [
    `Automatisch erstellt aus der Vorkalkulation ${kalkulation.kalkulation_number} „${kalkulation.title}“ am ${ctx.dateStr}.`,
    `Kalkulationsverfahren: ${methodLabel(kalkulation)}${ctx.arbeitsbereichName ? ` · Arbeitsbereich ${ctx.arbeitsbereichName}` : ' · Standardansatz'}.`,
    'Zuordnung der Teilleistungen: Stoffkosten = Material + Pflanze; Sonstige Kosten = Sonstiges + Entsorgung; Nachunternehmerleistungen = Fremdleistung.',
    'Mittellohn ML = gewichteter durchschnittlicher Lohnansatz der Lohnbestandteile; Lohnzusatzkosten und Lohnnebenkosten werden in dieser Kalkulation nicht separat ausgewiesen (0 %).',
    `Alle Beträge netto ohne Umsatzsteuer (USt. ${fmtPct(data.vatRate)}).`,
  ];
  doc.font('Helvetica').fontSize(7.5);
  const notesH = Math.max(70, doc.heightOfString(notes.join('\n'), { width: WIDTH - 12, lineGap: 2 }) + 12);
  doc.lineWidth(0.6).rect(LEFT, y, WIDTH, notesH).fillAndStroke('#ffffff', LINE);
  doc.fillColor(INK).font('Helvetica').fontSize(7.5).text(notes.join('\n'), LEFT + 6, y + 6, {
    width: WIDTH - 12,
    lineGap: 2,
  });
}

// --- EFB 223 ---

function drawEfb223TableHeader(doc, y) {
  const cols = [42, 149, 36, 34, 38, 42, 42, 42, 42, 48];
  let ny = drawRow(
    doc,
    y,
    cols,
    [
      { text: '', span: 5 },
      {
        text: 'Teilkosten einschl. Zuschläge in € (ohne Umsatzsteuer) je Mengeneinheit',
        span: 5,
        bold: true,
        align: 'center',
        size: 6.6,
      },
    ],
    { h: 24, valign: 'middle' }
  );
  ny = drawRow(
    doc,
    ny,
    cols,
    [
      { text: 'OZ\ndes LV', bold: true, align: 'center' },
      { text: 'Kurzbezeichnung d. Teilleistung', bold: true, align: 'left' },
      { text: 'Menge', bold: true, align: 'center' },
      { text: 'Mengen-\neinheit', bold: true, align: 'center' },
      { text: 'Zeit-\nansatz', bold: true, align: 'center' },
      { text: 'Löhne', bold: true, align: 'center' },
      { text: 'Stoffe', bold: true, align: 'center' },
      { text: 'Geräte', bold: true, align: 'center' },
      { text: 'Sonstiges', bold: true, align: 'center' },
      { text: 'Angebotener\nEinheitspreis\n(Sp. 6+7+8+9)', bold: true, align: 'center', size: 6.4 },
    ],
    { h: 34, fill: HEAD_BG, size: 6.8, valign: 'middle' }
  );
  ny = drawRow(
    doc,
    ny,
    cols,
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'].map((n) => ({
      text: n,
      align: 'center',
      size: 6.5,
      color: MUTED,
    })),
    { h: 11, fill: BOX_BG }
  );
  return { y: ny, cols };
}

function drawEfb223TableRow(doc, y, cols, pos) {
  const short = (pos.short_text || pos.description || '').split('\n')[0].trim();
  doc.font('Helvetica').fontSize(7.2);
  const textH = doc.heightOfString(short || '–', { width: cols[1] - 6, lineGap: 0.5 });
  const h = Math.max(18, Math.min(52, textH + 7));
  const cells = [
    { text: pos.position_no || '–', align: 'left', size: 7.2 },
    { text: short || '–', align: 'left', size: 7.2 },
    { text: fmtQty(pos.quantity), align: 'right', size: 7.2 },
    { text: pos.unit || '–', align: 'center', size: 7.2 },
    { text: pos.calculated && pos.hoursPerUnit > 0 ? `${fmtNum(pos.hoursPerUnit)} h` : '–', align: 'right', size: 7.2 },
    { text: pos.calculated ? fmtNum(pos.lohnNetPerUnit) : '–', align: 'right', size: 7.2 },
    { text: pos.calculated ? fmtNum(pos.stoffNetPerUnit) : '–', align: 'right', size: 7.2 },
    { text: pos.calculated ? fmtNum(pos.geraetNetPerUnit) : '–', align: 'right', size: 7.2 },
    { text: pos.calculated ? fmtNum(pos.sonstigesNetPerUnit) : '–', align: 'right', size: 7.2 },
    {
      text: pos.calculated ? fmtNum(pos.angebotenerEP) : '–',
      align: 'right',
      size: 7.2,
      bold: pos.calculated,
    },
  ];
  return drawRow(doc, y, cols, cells, { h, valign: 'middle' });
}

function drawEfb223(doc, kalkulation, data, ctx) {
  const yStart = drawFormTitle(doc, {
    formNo: '223',
    formTitle: '(Aufgliederung der Einheitspreise)',
    source: 'VHB Bayern – Stand August 2012',
    firstPage: true,
  });
  let y = yStart;
  y = drawInfoRow(doc, y, 40, [
    { label: 'Bieter', value: ctx.bieter, w: 245 },
    { label: 'Vergabenummer', value: kalkulation.tender_number || '', w: 120 },
    { label: 'Datum', value: ctx.dateStr, w: 150 },
  ]);
  y = drawInfoRow(doc, y, 36, [{ label: 'Baumaßnahme', value: kalkulation.title || '', w: WIDTH }]);
  y = drawInfoRow(doc, y, 36, [
    {
      label: 'Leistung',
      value: kalkulation.description || kalkulation.title || 'Leistungsverzeichnis',
      w: WIDTH,
    },
  ]);
  y += 12;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text('Aufgliederung der Einheitspreise', LEFT, y);
  y += 16;

  let header = drawEfb223TableHeader(doc, y);
  y = header.y;
  const cols = header.cols;
  for (const pos of data.positions) {
    doc.font('Helvetica').fontSize(7.2);
    const textH = doc.heightOfString((pos.short_text || pos.description || '–').split('\n')[0], {
      width: cols[1] - 6,
      lineGap: 0.5,
    });
    const rowH = Math.max(18, Math.min(52, textH + 7));
    if (y + rowH > PAGE_BOTTOM - 80) {
      doc.addPage();
      const contY = drawFormTitle(doc, {
        formNo: '223',
        formTitle: '(Aufgliederung der Einheitspreise)',
        source: 'VHB Bayern – Stand August 2012',
        firstPage: false,
      });
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('Fortsetzung der Aufgliederung der Einheitspreise', LEFT, contY);
      header = drawEfb223TableHeader(doc, contY + 12);
      y = header.y;
    }
    y = drawEfb223TableRow(doc, y, cols, pos);
  }
  if (data.positions.length === 0) {
    y = drawRow(doc, y, cols, [{ text: 'Keine Positionen im Leistungsverzeichnis vorhanden.', span: 10 }], { h: 22 });
  }

  y += 12;
  const notes = [
    '1  Die Ordnungszahlen werden vom Auftraggeber vorgegeben.',
    '2  Der Zeitansatz ist bei allen Teilleistungen anzugeben, unabhängig davon, ob sie der Auftragnehmer oder ein Nachunternehmer erbringt.',
    '3  Sofern der zugrunde gelegte Verrechnungslohn nicht mit den Angaben in den Formblättern 221 oder 222 übereinstimmt, hat der Bieter dies offenzulegen.',
    '4  Für Gerätekosten einschl. der Betriebsstoffkosten, soweit diese den Einzelkosten der angegebenen Ordnungszahlen zugerechnet worden sind.',
    `Automatisch erstellt aus der Vorkalkulation ${kalkulation.kalkulation_number} „${kalkulation.title}“ am ${ctx.dateStr}. Zeitansatz = Lohnstunden je Mengeneinheit; Löhne/Stoffe/Geräte/Sonstiges = Teilleistungen inkl. Zuschläge je Mengeneinheit; Nachunternehmerleistungen sind in Sonstiges enthalten.`,
  ];
  doc.font('Helvetica').fontSize(6.8);
  const notesH = doc.heightOfString(notes.join('\n'), { width: WIDTH, lineGap: 1.5 });
  if (y + notesH + 12 > PAGE_BOTTOM) {
    doc.addPage();
    y = drawFormTitle(doc, {
      formNo: '223',
      formTitle: '(Aufgliederung der Einheitspreise)',
      source: 'VHB Bayern – Stand August 2012',
      firstPage: false,
    });
  }
  doc.lineWidth(0.5).moveTo(LEFT, y + 2).lineTo(LEFT + 160, y + 2).strokeColor(INK).stroke();
  doc.fillColor(MUTED).font('Helvetica').fontSize(6.8).text(notes.join('\n'), LEFT, y + 8, {
    width: WIDTH,
    lineGap: 1.5,
  });
}

// --- Öffentliche Funktionen ---

function prepareContext(kalkulation, calc) {
  const data = buildEfbData(kalkulation, calc);
  const ctx = {
    bieter: kalkulation.bidder || 'abel. – Ihr Landschaftsgärtner',
    dateStr: berlinDateString(),
    arbeitsbereichName: null,
  };
  return { data, ctx };
}

export function efbPdfFilename(form, kalkulation) {
  const num = String(kalkulation.kalkulation_number || '').replace(/[^A-Za-z0-9_-]/g, '_');
  return `EFB_${form}_${num}.pdf`;
}

export function sendEfb221Pdf(res, { kalkulation, calc, arbeitsbereichName = null }) {
  const { data, ctx } = prepareContext(kalkulation, calc);
  ctx.arbeitsbereichName = arbeitsbereichName;
  const filename = efbPdfFilename('221', kalkulation);
  const doc = createDoc(`EFB 221 · ${kalkulation.kalkulation_number}`);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);
  drawEfb221Page1(doc, kalkulation, data, ctx);
  drawEfb221Page2(doc, kalkulation, data, ctx);
  addFooters(doc, `EFB 221 – Preisermittlung bei Zuschlagskalkulation · Vorkalkulation ${kalkulation.kalkulation_number}`);
  doc.end();
}

export function sendEfb223Pdf(res, { kalkulation, calc, arbeitsbereichName = null }) {
  const { data, ctx } = prepareContext(kalkulation, calc);
  ctx.arbeitsbereichName = arbeitsbereichName;
  const filename = efbPdfFilename('223', kalkulation);
  const doc = createDoc(`EFB 223 · ${kalkulation.kalkulation_number}`);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);
  drawEfb223(doc, kalkulation, data, ctx);
  addFooters(doc, `EFB 223 – Aufgliederung der Einheitspreise · Vorkalkulation ${kalkulation.kalkulation_number}`);
  doc.end();
}
