import PDFDocument from 'pdfkit';
import { DEFAULT_BIDDER } from './kalkulationCalc.js';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishLetterDocument,
} from './briefpapier.js';

// PDFs für Preisanfragen (Blankett ohne Preise) und Preisspiegel (Lieferantenvergleich)

const GREEN = C.forest;
const INK = C.ink;
const MUTED = C.muted;
const LINE = C.line;
const HEAD_BG = C.tableHead;
const LIGHT_BG = '#F7FAF5';
const RED = C.danger;

const nf2 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nfQty = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });

const fmtEuro = (v) => `${nf2.format(Number(v) || 0)} €`;
const fmtQty = (v) => nfQty.format(Number(v) || 0);
const fmtDateDe = (value) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
};

function todayDe() {
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date());
}

function toBuffer(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function defaultMessage(kalkulation, preisanfrage, contactName = '') {
  const due = fmtDateDe(preisanfrage.due_date);
  const project = preisanfrage.project_name || kalkulation.project_name || kalkulation.title || '';
  return [
    `Guten Tag${contactName ? ` ${contactName}` : ''},`,
    '',
    `für das Projekt „${project}“ bitten wir Sie um Ihre Preisangabe (netto je Einheit) für die angefragten Positionen.`,
    'Bitte tragen Sie Einheitspreis und Gesamtpreis ein und senden Sie uns Ihre Rückmeldung' +
      (due ? ` bis zum ${due}` : '') +
      '.',
    '',
    'Für Rückfragen stehen wir Ihnen gerne zur Verfügung.',
  ].join('\n');
}

// Name des Bieters ohne nachfolgende Anschrift (Straße, Hausnummer, PLZ, Ort)
function bidderName(kalkulation) {
  const raw = String(kalkulation?.bidder || DEFAULT_BIDDER).trim();
  return raw.split(',')[0].trim() || 'Sebastian Abel';
}

export function preisanfrageEmailText(kalkulation, preisanfrage, supplier) {
  const contactName = supplier?.contact_name ? String(supplier.contact_name).trim() : '';
  if (!preisanfrage.message) {
    const lines = [defaultMessage(kalkulation, preisanfrage, contactName)];
    const due = fmtDateDe(preisanfrage.due_date);
    if (due) lines.push('', `Antwortfrist: ${due}`);
    lines.push('', 'Mit freundlichen Grüßen', bidderName(kalkulation));
    return lines.join('\n');
  }
  const lines = [`Guten Tag${contactName ? ` ${contactName}` : ''},`, '', String(preisanfrage.message).trim()];
  const due = fmtDateDe(preisanfrage.due_date);
  if (due) lines.push('', `Antwortfrist: ${due}`);
  lines.push('', 'Mit freundlichen Grüßen', bidderName(kalkulation));
  return lines.join('\n');
}

export function preisanfrageEmailSubject(kalkulation, preisanfrage) {
  if (preisanfrage.subject && String(preisanfrage.subject).trim()) return String(preisanfrage.subject).trim();
  const project = preisanfrage.project_name || kalkulation.project_name || kalkulation.title || '';
  const tender = preisanfrage.tender_number || kalkulation.tender_number || '';
  return `Preisanfrage${project ? ` – ${project}` : ''}${tender ? ` (${tender})` : ''}`;
}

function drawPreisanfrage(doc, { kalkulation, preisanfrage, supplier }) {
  const LEFT = PAGE.left;
  const RIGHT = PAGE.right;
  const WIDTH = PAGE.contentWidth;
  const PAGE_BOTTOM = PAGE.letterBottom;

  // Titelzeile unter dem Briefpapier-Kopf
  doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text('PREISANFRAGE', LEFT, PAGE.titleTop, { lineBreak: false });
  const metaX = RIGHT - 180;
  doc.fillColor(C.ink).font(F.semibold).fontSize(8.6).text(`Datum: ${todayDe()}`, metaX, PAGE.titleTop + 2, {
    width: 180,
    align: 'right',
    lineBreak: false,
  });
  if (kalkulation.kalkulation_number) {
    doc.fillColor(C.muted).font(F.body).fontSize(8.4).text(`Vorgang: ${kalkulation.kalkulation_number}`, metaX, PAGE.titleTop + 15.5, {
      width: 180,
      align: 'right',
      lineBreak: false,
    });
  }
  doc.rect(LEFT, PAGE.ruleTop, WIDTH, 0.6).fill(C.line);

  // Empfänger (Lieferant) links
  let y = PAGE.firstTop;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('AN', LEFT, y, { characterSpacing: 1.2 });
  y += 12.5;
  doc.fillColor(C.ink).font(F.heading).fontSize(10.6);
  doc.text(supplier?.supplier_name || 'Lieferant', LEFT, y, { width: 250, lineGap: 1.5 });
  y = doc.y + 2;
  doc.font(F.body).fontSize(9.5);
  const recLines = [];
  if (supplier?.contact_name) recLines.push(supplier.contact_name);
  if (supplier?.street) recLines.push(supplier.street);
  if (supplier?.zip || supplier?.city) recLines.push([supplier.zip, supplier.city].filter(Boolean).join(' '));
  if (recLines.length) {
    doc.fillColor(C.body).text(recLines.join('\n'), LEFT, y, { width: 250, lineGap: 2.2 });
    y = doc.y;
  }
  if (supplier?.email) {
    doc.fillColor(C.muted).fontSize(8.6).text(supplier.email, LEFT, y + 3, { width: 250 });
    y = doc.y;
  }

  // Vorhaben rechts
  const rx = RIGHT - 215;
  const rw = 215;
  let ry = PAGE.firstTop;
  const project = preisanfrage.project_name || kalkulation.project_name || kalkulation.title || '';
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('VORHABEN', rx, ry, {
    width: rw,
    characterSpacing: 1.2,
  });
  ry += 12.5;
  doc.fillColor(C.ink).font(F.heading).fontSize(10.2);
  const titleH = doc.heightOfString(project || '–', { width: rw, lineGap: 1.5 });
  doc.text(project || '–', rx, ry, { width: rw, lineGap: 1.5 });
  ry += titleH + 5;
  doc.fillColor(C.muted).font(F.body).fontSize(8.6);
  if (kalkulation.kalkulation_number) {
    doc.text(`Kalkulation: ${kalkulation.kalkulation_number}`, rx, ry, { width: rw });
    ry += 11.5;
  }
  if (kalkulation.site_address) {
    const siteH = doc.heightOfString(kalkulation.site_address, { width: rw, lineGap: 1.4 });
    doc.text(`Baustelle: ${kalkulation.site_address}`, rx, ry, { width: rw, lineGap: 1.4 });
    ry += siteH + 4;
  }
  if (kalkulation.project_number) {
    doc.text(`Projekt: ${kalkulation.project_number}`, rx, ry, { width: rw });
    ry += 11.5;
  }

  y = Math.max(y, ry) + 14;

  // Betreff / Projektdaten
  doc.fillColor(C.ink).font(F.heading).fontSize(11.2);
  doc.text(preisanfrageEmailSubject(kalkulation, preisanfrage), LEFT, y, { width: WIDTH, lineGap: 1.5 });
  y = doc.y + 7;
  doc.font(F.body).fontSize(8.8).fillColor(C.muted);
  const meta = [];
  const service = preisanfrage.service_name || kalkulation.service_name;
  if (service) meta.push(`Leistung: ${service}`);
  const tender = preisanfrage.tender_number || kalkulation.tender_number;
  if (tender) meta.push(`Vergabenummer: ${tender}`);
  if (preisanfrage.due_date) meta.push(`Antwortfrist: ${fmtDateDe(preisanfrage.due_date)}`);
  if (meta.length) {
    doc.text(meta.join('   ·   '), LEFT, y, { width: WIDTH, lineGap: 1.4 });
    y = doc.y + 12;
  } else {
    y += 8;
  }

  // Nachricht
  const message = preisanfrage.message ? String(preisanfrage.message).trim() : defaultMessage(kalkulation, preisanfrage);
  doc.fillColor(C.body).font(F.body).fontSize(9.6);
  doc.text(message, LEFT, y, { width: WIDTH, lineGap: 2.8 });
  y = doc.y + 16;

  // Positionstabelle (EP/GP bleiben als Blankett leer)
  const cols = [
    { key: 'pos', label: 'POS.', x: LEFT + 2, w: 38, align: 'left' },
    { key: 'desc', label: 'BEZEICHNUNG', x: LEFT + 44, w: 178, align: 'left' },
    { key: 'qty', label: 'MENGE', x: LEFT + 226, w: 40, align: 'right' },
    { key: 'unit', label: 'EINHEIT', x: LEFT + 274, w: 42, align: 'left' },
    { key: 'ep', label: 'EP NETTO', x: LEFT + 322, w: 56, align: 'right' },
    { key: 'gp', label: 'GP NETTO', x: LEFT + 388, w: 78, align: 'right' },
  ];

  const drawHead = () => {
    doc.rect(LEFT, y, WIDTH, 20).fill(C.tableHead);
    doc.fillColor(C.label).font(F.heading).fontSize(7);
    for (const c of cols) {
      doc.text(c.label, c.x + (c.align === 'right' ? 0 : 2), y + 6.8, {
        width: c.w - (c.align === 'right' ? 0 : 2),
        align: c.align,
        lineBreak: false,
        characterSpacing: 0.45,
      });
    }
    y += 20;
  };

  if (y + 20 + 34 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  drawHead();

  for (const pos of preisanfrage.positions || []) {
    const short = String(pos.short_text || '').trim();
    const desc = String(pos.description || '').trim();
    const name = short || desc.split('\n')[0] || '-';
    const sub = short && desc && desc !== short ? desc : '';
    doc.font(F.semibold).fontSize(8.5);
    const nameH = doc.heightOfString(name, { width: cols[1].w - 4, lineGap: 1.2 });
    let subH = 0;
    if (sub) {
      doc.font(F.body).fontSize(7.3);
      subH = Math.min(34, doc.heightOfString(sub, { width: cols[1].w - 4, lineGap: 1.2 })) + 2;
    }
    const rowH = Math.max(23, nameH + subH + 9);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
      drawHead();
    }
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.5).strokeColor(C.line).stroke();
    doc.fillColor(C.muted).font(F.body).fontSize(8.1).text(pos.position_no || '-', cols[0].x, y + 5.5, {
      width: cols[0].w,
      lineBreak: false,
    });
    doc.fillColor(C.ink).font(F.semibold).fontSize(8.5).text(name, cols[1].x + 2, y + 5, {
      width: cols[1].w - 4,
      height: Math.max(rowH - 6, nameH + 1),
      ellipsis: true,
    });
    if (sub) {
      doc.fillColor(C.muted).font(F.body).fontSize(7.3);
      const subTop = y + 7 + nameH;
      doc.text(sub, cols[1].x + 2, subTop, { width: cols[1].w - 4, height: Math.max(8, subH - 2), ellipsis: true });
    }
    doc.fillColor(C.ink).font(F.medium).fontSize(8.5);
    doc.text(fmtQty(pos.quantity), cols[2].x, y + 5, { width: cols[2].w, align: 'right', lineBreak: false });
    doc.text(pos.unit || '', cols[3].x + 2, y + 5, { width: cols[3].w - 2, lineBreak: false });
    y += rowH;
  }
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(C.line).stroke();
  y += 18;

  if (y + 64 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  doc.fillColor(C.body).font(F.body).fontSize(10).text('Mit freundlichen Grüßen', LEFT, y);
  y += 24;
  doc.fillColor(C.ink).font(F.heading).fontSize(9.6).text('Sebastian Abel', LEFT, y);

  finishLetterDocument(doc, {
    title: 'PREISANFRAGE',
    meta: `Datum: ${todayDe()}${kalkulation.kalkulation_number ? ` · Vorgang: ${kalkulation.kalkulation_number}` : ''}`,
  });
}

export function generatePreisanfragePdfBuffer(input) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, autoFirstPage: true });
  registerBriefpapierFonts(doc);
  drawPreisanfrage(doc, input);
  return toBuffer(doc);
}

function drawPreisspiegel(doc, { kalkulation, preisanfrage }) {
  const LEFT = 40;
  const PAGE_W = doc.page.width;
  const PAGE_H = doc.page.height;
  const RIGHT = PAGE_W - 40;
  const PAGE_BOTTOM = PAGE_H - 50;
  const WIDTH = RIGHT - LEFT;

  const suppliers = preisanfrage.suppliers || [];
  const positions = preisanfrage.positions || [];

  const today = todayDe();
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(18).text('PREISSPIEGEL', LEFT, 36);
  doc.fillColor(INK).font('Helvetica').fontSize(9);
  doc.text(`Datum: ${today}`, RIGHT - 180, 40, { width: 180, align: 'right' });
  doc.fillColor(MUTED).fontSize(8.5);
  const project = preisanfrage.project_name || kalkulation.project_name || kalkulation.title || '';
  const tender = preisanfrage.tender_number || kalkulation.tender_number || '';
  const sub = [preisanfrage.title, project, tender].filter(Boolean).join('  ·  ');
  doc.text(sub, LEFT, 60, { width: WIDTH });
  doc.text(
    `Vorgang: ${kalkulation.kalkulation_number || ''}${kalkulation.service_name ? `  ·  Leistung: ${kalkulation.service_name}` : ''}`,
    LEFT,
    73,
    { width: WIDTH }
  );
  doc.moveTo(LEFT, 88).lineTo(RIGHT, 88).lineWidth(1.2).strokeColor(GREEN).stroke();

  // Spaltenbreiten: Pos, Bezeichnung, Menge/Einheit, dann je Lieferant eine Spalte
  const posW = 46;
  const qtyW = 58;
  const nameW = suppliers.length >= 5 ? 150 : suppliers.length >= 3 ? 175 : 210;
  const supArea = WIDTH - posW - nameW - qtyW;
  const supW = suppliers.length ? Math.max(52, Math.min(130, supArea / suppliers.length)) : 0;
  const xPos = LEFT;
  const xName = xPos + posW;
  const xQty = xName + nameW;
  const xSup0 = xQty + qtyW;

  let y = 100;

  const drawHead = () => {
    const h = 40;
    doc.rect(LEFT, y, WIDTH, h).fill(HEAD_BG);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7);
    doc.text('POS.', xPos + 4, y + 8, { width: posW - 6, lineBreak: false });
    doc.text('BEZEICHNUNG', xName + 4, y + 8, { width: nameW - 8, lineBreak: false });
    doc.text('MENGE / ME', xQty + 2, y + 8, { width: qtyW - 4, lineBreak: false });
    suppliers.forEach((s, i) => {
      const x = xSup0 + i * supW;
      if (x + supW > RIGHT + 0.5) return;
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.2);
      doc.text(s.supplier_name || 'Lieferant', x + 3, y + 6, {
        width: supW - 6,
        height: 22,
        ellipsis: true,
      });
      doc.fillColor(MUTED).font('Helvetica').fontSize(6.3);
      const statusLabel = s.status === 'angebot' ? 'Angebot' : s.status === 'angefragt' ? 'angefragt' : 'offen';
      doc.text(statusLabel, x + 3, y + 27, { width: supW - 6, lineBreak: false });
    });
    doc.moveTo(LEFT, y + h).lineTo(RIGHT, y + h).lineWidth(0.8).strokeColor(MUTED).stroke();
    y += h;
  };
  drawHead();

  const supplierTotals = suppliers.map(() => 0);
  let anyTotal = false;

  // Ermittelte Preise je Position für Min/Max-Hervorhebung (günstigster fett, teuerster kursiv)
  const positionOffers = positions.map((pos) =>
    suppliers.map((s) => {
      const off = (s.offers || {})[String(pos.id)] || (s.offers || {})[pos.id];
      if (!off || off.unit_price === null || off.unit_price === undefined || off.unit_price === '') return null;
      const price = Number(off.unit_price);
      return Number.isFinite(price) ? price : null;
    })
  );

  positions.forEach((pos, rowIndex) => {
    const offers = positionOffers[rowIndex];
    const valid = offers.filter((v) => v !== null && v !== undefined);
    const minPrice = valid.length >= 1 ? Math.min(...valid) : null;
    const maxPrice = valid.length >= 2 ? Math.max(...valid) : null;

    const name = (pos.short_text || pos.description || '-').split('\n')[0];
    const nameH = 2 * 8; // 2 Zeilen Reservierung
    const rowH = Math.max(24, Math.min(42, nameH + 12));
    if (y + rowH > PAGE_BOTTOM - 28) {
      doc.addPage({ layout: 'landscape', margin: 40 });
      y = 50;
      drawHead();
    }
    if (rowIndex % 2 === 1) doc.rect(LEFT, y, WIDTH, rowH).fill(LIGHT_BG);
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.4).strokeColor(LINE).stroke();

    doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.5);
    doc.text(pos.position_no || '-', xPos + 4, y + 6, { width: posW - 6, lineBreak: false });
    doc.font('Helvetica').fontSize(7.8);
    doc.text(name, xName + 4, y + 5, { width: nameW - 8, height: rowH - 6, ellipsis: true });
    doc.text(`${fmtQty(pos.quantity)} ${pos.unit || ''}`.trim(), xQty + 2, y + 6, {
      width: qtyW - 4,
      align: 'right',
      lineBreak: false,
    });

    suppliers.forEach((s, si) => {
      const x = xSup0 + si * supW;
      if (x + supW > RIGHT + 0.5) return;
      const price = offers[si];
      const off = (s.offers || {})[String(pos.id)] || (s.offers || {})[pos.id];
      if (price === null || price === undefined) {
        doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text('–', x + 3, y + 6, {
          width: supW - 6,
          align: 'right',
          lineBreak: false,
        });
        return;
      }
      const isMin = minPrice !== null && price === minPrice && valid.length >= 2;
      const isMax = maxPrice !== null && price === maxPrice && valid.length >= 2;
      // günstigster Preis fett, teuerster kursiv
      const font = isMin ? 'Helvetica-Bold' : isMax ? 'Helvetica-Oblique' : 'Helvetica';
      doc.fillColor(isMin ? GREEN : isMax ? RED : INK).font(font).fontSize(7.8);
      doc.text(fmtEuro(price), x + 3, y + 5, { width: supW - 6, align: 'right', lineBreak: false });
      const oq = off && off.offered_quantity !== null && off.offered_quantity !== undefined && off.offered_quantity !== ''
        ? Number(off.offered_quantity)
        : Number(pos.quantity) || 0;
      if (oNumberChanged(off, pos, oq)) {
        doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(6.2).text(`Menge: ${fmtQty(oq)} ${pos.unit || ''}`.trim(), x + 3, y + 16, {
          width: supW - 6,
          align: 'right',
          lineBreak: false,
        });
      }
      if (off && off.note) {
        doc.fillColor(MUTED).font('Helvetica').fontSize(6).text(String(off.note), x + 3, y + 23, {
          width: supW - 6,
          height: Math.max(6, rowH - 26),
          ellipsis: true,
        });
      }
      supplierTotals[si] += price * oq;
      anyTotal = true;
    });
    y += rowH;
  });

  // Summenzeile je Lieferant
  const totalRowH = 26;
  if (y + totalRowH > PAGE_BOTTOM) {
    doc.addPage({ layout: 'landscape', margin: 40 });
    y = 50;
    drawHead();
  }
  doc.rect(LEFT, y, WIDTH, totalRowH).fill(HEAD_BG);
  doc.moveTo(LEFT, y + totalRowH).lineTo(RIGHT, y + totalRowH).lineWidth(0.8).strokeColor(MUTED).stroke();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(8).text('SUMME (netto)', xPos + 4, y + 8, { width: nameW + posW - 8 });
  suppliers.forEach((s, si) => {
    const x = xSup0 + si * supW;
    if (x + supW > RIGHT + 0.5) return;
    const hasAnyOffer = positions.some((pos) => {
      const off = (s.offers || {})[String(pos.id)] || (s.offers || {})[pos.id];
      return off && off.unit_price !== null && off.unit_price !== undefined && off.unit_price !== '';
    });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.6).text(
      hasAnyOffer ? fmtEuro(supplierTotals[si]) : '–',
      x + 3,
      y + 8,
      { width: supW - 6, align: 'right', lineBreak: false }
    );
  });
  y += totalRowH + 14;

  doc.fillColor(MUTED).font('Helvetica').fontSize(7.5);
  doc.text(
    'Legende: günstigster Einheitspreis je Position fett, teuerster Preis kursiv. Alle Preise netto ohne Umsatzsteuer.',
    LEFT,
    y,
    { width: WIDTH }
  );
  if (anyTotal) {
    doc.text(
      'Summe je Lieferant = angebotener Einheitspreis × angefragte Menge (bzw. abweichende Angebotsmenge, falls erfasst).',
      LEFT,
      y + 12,
      { width: WIDTH }
    );
  }
  if (!suppliers.length) {
    doc.fillColor(MUTED).fontSize(9).text('Keine Lieferanten hinterlegt.', LEFT, y + 20);
  }
}

function oNumberChanged(off, pos, oq) {
  const original = Number(pos.quantity) || 0;
  return Boolean(off) && Math.abs(oq - original) > 0.0001;
}

function comparePositionKey(pos) {
  const no = String(pos.position_no || '').trim().toLowerCase();
  if (no) return `no:${no}`;
  return `txt:${String(pos.short_text || pos.description || '').trim().toLowerCase()}`;
}

function compareOfferPrice(off) {
  if (!off || off.unit_price === null || off.unit_price === undefined || off.unit_price === '') return null;
  const n = Number(off.unit_price);
  return Number.isFinite(n) ? n : null;
}

function compareOfferTotal(pos, off) {
  const price = compareOfferPrice(off);
  if (price === null) return null;
  const qty =
    off.offered_quantity !== null && off.offered_quantity !== undefined && off.offered_quantity !== ''
      ? Number(off.offered_quantity)
      : Number(pos.quantity) || 0;
  return Number.isFinite(qty) ? price * qty : null;
}

function compareSupplierTotals(pf) {
  return (pf.suppliers || [])
    .map((s) => {
      let sum = 0;
      let any = false;
      for (const pos of pf.positions || []) {
        const off = (s.offers || {})[String(pos.id)] || (s.offers || {})[pos.id];
        const total = compareOfferTotal(pos, off);
        if (total === null) continue;
        sum += total;
        any = true;
      }
      return { name: s.supplier_name || 'Lieferant', total: any ? sum : null };
    })
    .filter((x) => x.total !== null)
    .sort((a, b) => a.total - b.total);
}

function drawPreisspiegelVergleich(doc, { kalkulation, preisanfragen }) {
  const LEFT = 40;
  const PAGE_W = doc.page.width;
  const PAGE_H = doc.page.height;
  const RIGHT = PAGE_W - 40;
  const PAGE_BOTTOM = PAGE_H - 46;
  const WIDTH = RIGHT - LEFT;

  const pfs = preisanfragen || [];
  const today = todayDe();

  // Gemeinsame Positionsliste (Vereinigung aller ausgewählten Preisanfragen, in LV-Reihenfolge)
  const rows = [];
  const rowByKey = new Map();
  for (const pf of pfs) {
    for (const pos of pf.positions || []) {
      const key = comparePositionKey(pos);
      if (!rowByKey.has(key)) {
        const row = {
          key,
          position_no: pos.position_no || '',
          short_text: pos.short_text || '',
          description: pos.description || '',
          quantity: Number(pos.quantity) || 0,
          unit: pos.unit || '',
        };
        rowByKey.set(key, row);
        rows.push(row);
      }
    }
  }

  // Angebote je Zeile/Preisanfrage: [{ supplierName, price, qty, changedQty }]
  const rowOffers = rows.map((row) => {
    const perPf = pfs.map((pf) => {
      const matches = (pf.positions || []).filter((pos) => comparePositionKey(pos) === row.key);
      const lines = [];
      for (const pos of matches) {
        for (const s of pf.suppliers || []) {
          const off = (s.offers || {})[String(pos.id)] || (s.offers || {})[pos.id];
          const price = compareOfferPrice(off);
          if (price === null) continue;
          const qty =
            off.offered_quantity !== null && off.offered_quantity !== undefined && off.offered_quantity !== ''
              ? Number(off.offered_quantity)
              : Number(pos.quantity) || 0;
          const origQty = Number(pos.quantity) || 0;
          lines.push({
            supplierName: s.supplier_name || 'Lieferant',
            price,
            qty,
            changedQty: Math.abs(qty - origQty) > 0.0001,
            total: price * (Number.isFinite(qty) ? qty : origQty),
          });
        }
      }
      lines.sort((a, b) => a.price - b.price);
      return lines;
    });
    const allPrices = perPf.flat().map((l) => l.price);
    const minPrice = allPrices.length >= 1 ? Math.min(...allPrices) : null;
    const maxPrice = allPrices.length >= 2 ? Math.max(...allPrices) : null;
    return { perPf, minPrice, maxPrice, maxLines: Math.max(0, ...perPf.map((l) => l.length)) };
  });

  const pfTotals = pfs.map((pf) => compareSupplierTotals(pf));

  const drawPageHeader = () => {
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(18).text('PREISSPIEGEL – VERGLEICH', LEFT, 34);
    doc.fillColor(INK).font('Helvetica').fontSize(9);
    doc.text(`Datum: ${today}`, RIGHT - 180, 38, { width: 180, align: 'right' });
    doc.fillColor(MUTED).fontSize(8.3);
    const project = kalkulation.project_name || kalkulation.title || '';
    const tender = kalkulation.tender_number || '';
    const sub = [kalkulation.kalkulation_number, project, tender, `${pfs.length} Preisanfrage(n)`]
      .filter(Boolean)
      .join('  ·  ');
    doc.text(sub, LEFT, 58, { width: WIDTH });
    doc.moveTo(LEFT, 72).lineTo(RIGHT, 72).lineWidth(1.2).strokeColor(GREEN).stroke();
  };

  // Spaltenbreiten: Pos, Bezeichnung, Menge/ME, dann je Preisanfrage eine Spalte
  const posW = 42;
  const qtyW = 56;
  const minNameW = pfs.length <= 3 ? 180 : 120;
  const supW = Math.max(58, Math.min(150, (WIDTH - posW - qtyW - minNameW) / Math.max(1, pfs.length)));
  const nameW = Math.max(80, WIDTH - posW - qtyW - supW * pfs.length);
  const xPos = LEFT;
  const xName = xPos + posW;
  const xQty = xName + nameW;
  const xPf0 = xQty + qtyW;

  let y = 82;
  drawPageHeader();
  y = 82;
  const drawTableHead = () => {
    const h = 46;
    doc.rect(LEFT, y, WIDTH, h).fill(HEAD_BG);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7);
    doc.text('POS.', xPos + 4, y + 8, { width: posW - 6, lineBreak: false });
    doc.text('BEZEICHNUNG', xName + 4, y + 8, { width: nameW - 8, lineBreak: false });
    doc.text('MENGE / ME', xQty + 2, y + 8, { width: qtyW - 4, lineBreak: false });
    pfs.forEach((pf, i) => {
      const x = xPf0 + i * supW;
      if (x + supW > RIGHT + 0.5) return;
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.4);
      doc.text(pf.title || `Preisanfrage ${pf.id}`, x + 3, y + 6, {
        width: supW - 6,
        height: 22,
        ellipsis: true,
      });
      doc.fillColor(MUTED).font('Helvetica').fontSize(6.2);
      const names = (pf.suppliers || []).map((s) => s.supplier_name).filter(Boolean).join(', ');
      doc.text(names || '–', x + 3, y + 28, {
        width: supW - 6,
        height: 16,
        ellipsis: true,
      });
    });
    doc.moveTo(LEFT, y + h).lineTo(RIGHT, y + h).lineWidth(0.8).strokeColor(MUTED).stroke();
    y += h;
  };
  drawTableHead();

  rows.forEach((row, rowIndex) => {
    const data = rowOffers[rowIndex];
    const name = (row.short_text || row.description || '-').split('\n')[0];
    const linesCount = Math.max(1, data.maxLines);
    const rowH = Math.max(22, 9 + linesCount * 10.5);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage({ layout: 'landscape', margin: 40 });
      drawPageHeader();
      y = 82;
      drawTableHead();
    }
    if (rowIndex % 2 === 1) doc.rect(LEFT, y, WIDTH, rowH).fill(LIGHT_BG);
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.4).strokeColor(LINE).stroke();
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.4);
    doc.text(row.position_no || '-', xPos + 4, y + 5, { width: posW - 6, lineBreak: false });
    doc.font('Helvetica').fontSize(7.6);
    doc.text(name, xName + 4, y + 5, { width: nameW - 8, height: rowH - 6, ellipsis: true });
    doc.font('Helvetica').fontSize(7.4);
    doc.text(`${fmtQty(row.quantity)} ${row.unit || ''}`.trim(), xQty + 2, y + 5, {
      width: qtyW - 4,
      align: 'right',
      lineBreak: false,
    });

    pfs.forEach((pf, pi) => {
      const x = xPf0 + pi * supW;
      if (x + supW > RIGHT + 0.5) return;
      const lines = data.perPf[pi] || [];
      if (lines.length === 0) {
        doc.fillColor(MUTED).font('Helvetica').fontSize(7.2).text('–', x + 3, y + 5, {
          width: supW - 6,
          align: 'right',
          lineBreak: false,
        });
        return;
      }
      lines.forEach((line, li) => {
        const ly = y + 4 + li * 10.5;
        const isMin =
          data.minPrice !== null && line.price === data.minPrice && data.maxPrice !== null && data.minPrice !== data.maxPrice;
        const isMax =
          data.maxPrice !== null && line.price === data.maxPrice && data.maxPrice !== data.minPrice;
        // Lieferantenname klein links, Preis rechts (günstigster fett, teuerster kursiv)
        doc.fillColor(MUTED).font('Helvetica').fontSize(5.9);
        const label = line.supplierName.length > 22 ? `${line.supplierName.slice(0, 21)}…` : line.supplierName;
        doc.text(label, x + 3, ly + 1, {
          width: Math.max(10, supW - 42),
          height: 9,
          ellipsis: true,
        });
        doc.fillColor(isMin ? GREEN : isMax ? RED : INK)
          .font(isMin ? 'Helvetica-Bold' : isMax ? 'Helvetica-Oblique' : 'Helvetica')
          .fontSize(7.3);
        doc.text(fmtEuro(line.price), x + supW - 44, ly, {
          width: 41,
          align: 'right',
          lineBreak: false,
        });
      });
    });
    y += rowH;
  });

  // Summen je Preisanfrage (eine Zeile je Lieferant mit Angebot)
  const totalLines = Math.max(1, ...pfTotals.map((t) => t.length));
  const totalRowH = Math.max(28, 11 + totalLines * 10.5);
  if (y + totalRowH > PAGE_BOTTOM) {
    doc.addPage({ layout: 'landscape', margin: 40 });
    drawPageHeader();
    y = 82;
    drawTableHead();
  }
  doc.rect(LEFT, y, WIDTH, totalRowH).fill(HEAD_BG);
  doc.moveTo(LEFT, y + totalRowH).lineTo(RIGHT, y + totalRowH).lineWidth(0.8).strokeColor(MUTED).stroke();
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.6).text('SUMME (netto)', xPos + 4, y + 7, {
    width: posW + nameW + qtyW - 8,
  });
  pfs.forEach((pf, pi) => {
    const x = xPf0 + pi * supW;
    if (x + supW > RIGHT + 0.5) return;
    const totals = pfTotals[pi];
    if (totals.length === 0) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(7.2).text('–', x + 3, y + 7, {
        width: supW - 6,
        align: 'right',
        lineBreak: false,
      });
      return;
    }
    totals.forEach((t, li) => {
      const ly = y + 6 + li * 10.5;
      doc.fillColor(MUTED).font('Helvetica').fontSize(5.9);
      const label = t.name.length > 22 ? `${t.name.slice(0, 21)}…` : t.name;
      doc.text(label, x + 3, ly + 1, {
        width: Math.max(10, supW - 46),
        height: 9,
        ellipsis: true,
      });
      doc.fillColor(li === 0 && totals.length > 1 ? GREEN : INK)
        .font(li === 0 && totals.length > 1 ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(7.4);
      doc.text(fmtEuro(t.total), x + supW - 48, ly, {
        width: 45,
        align: 'right',
        lineBreak: false,
      });
    });
  });
  y += totalRowH + 10;

  doc.fillColor(MUTED).font('Helvetica').fontSize(7.3);
  doc.text(
    'Legende: Preise der ausgewählten Preisanfragen nebeneinander; günstigster Preis je Position fett, teuerster kursiv. Alle Preise netto ohne Umsatzsteuer. Summe je Lieferant = Angebots-EP × Menge (bzw. abweichende Angebotsmenge).',
    LEFT,
    y,
    { width: WIDTH }
  );
}

export function generatePreisspiegelVergleichPdfBuffer(input) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40, autoFirstPage: true });
  drawPreisspiegelVergleich(doc, input);
  return toBuffer(doc);
}

export function preisspiegelVergleichFilename(kalkulation) {
  const num = String(kalkulation?.kalkulation_number || 'LV').replace(/[^A-Za-z0-9_-]/g, '_');
  return `Preisspiegel_Vergleich_${num}.pdf`;
}

export function generatePreisspiegelPdfBuffer(input) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 40, autoFirstPage: true });
  drawPreisspiegel(doc, input);
  return toBuffer(doc);
}

export function preisanfragePdfFilename(preisanfrage, supplier) {
  const base = `Preisanfrage_${preisanfrage.id || ''}_${supplier?.supplier_name || 'Lieferant'}`
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  return `${base}.pdf`;
}

export function preisspiegelPdfFilename(preisanfrage) {
  const base = `Preisspiegel_${preisanfrage.id || ''}_${preisanfrage.title || ''}`
    .replace(/[^A-Za-z0-9_.-]+/g, '_')
    .replace(/_+/g, '_')
    .slice(0, 80);
  return `${base}.pdf`;
}
