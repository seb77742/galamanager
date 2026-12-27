import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { DEFAULT_BIDDER } from './kalkulationCalc.js';

// PDFs für Preisanfragen (Blankett ohne Preise) und Preisspiegel (Lieferantenvergleich)

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';
const HEAD_BG = '#edf5ef';
const LIGHT_BG = '#f6faf7';
const RED = '#b91c1c';
const COMPANY = 'abel. – Ihr Landschaftsgärtner';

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
  const LEFT = 50;
  const RIGHT = 545;
  const WIDTH = RIGHT - LEFT;
  const PAGE_BOTTOM = 760;

  // Kopf wie beim Angebot: Logo links (groß, ohne Namen), Titel + Datum/Vorgang rechts
  try {
    doc.image(LOGO_PATH, LEFT, 42, { width: 150 });
  } catch {
    // Logo-Datei nicht verfügbar
  }
  let titleSize = 22;
  doc.font('Helvetica-Bold');
  while (titleSize > 12 && doc.fontSize(titleSize).widthOfString('PREISANFRAGE') > 232) titleSize -= 1;
  doc.fillColor(GREEN).fontSize(titleSize).text('PREISANFRAGE', 313, 46, { width: 232, align: 'right' });
  doc.fillColor(INK).font('Helvetica').fontSize(10);
  doc.text(`Datum: ${todayDe()}`, 313, 78, { width: 232, align: 'right' });
  if (kalkulation.kalkulation_number) {
    doc.text(`Vorgang: ${kalkulation.kalkulation_number}`, 313, 92, { width: 232, align: 'right' });
  }
  doc.moveTo(LEFT, 120).lineTo(RIGHT, 120).lineWidth(1.5).strokeColor(GREEN).stroke();

  // Empfänger (Lieferant) links
  let y = 136;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('AN', LEFT, y, { characterSpacing: 1 });
  y += 14;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11);
  doc.text(supplier?.supplier_name || 'Lieferant', LEFT, y, { width: 260 });
  y = doc.y + 2;
  doc.font('Helvetica').fontSize(10);
  const recLines = [];
  if (supplier?.contact_name) recLines.push(supplier.contact_name);
  if (supplier?.street) recLines.push(supplier.street);
  if (supplier?.zip || supplier?.city) recLines.push([supplier.zip, supplier.city].filter(Boolean).join(' '));
  if (recLines.length) {
    doc.fillColor(INK).text(recLines.join('\n'), LEFT, y, { width: 260, lineGap: 2 });
    y = doc.y;
  }
  if (supplier?.email) {
    doc.fillColor(MUTED).fontSize(8.5).text(supplier.email, LEFT, y + 4, { width: 260 });
    y = doc.y;
  }

  // Vorhaben rechts (wie beim Angebot)
  let ry = 136;
  const project = preisanfrage.project_name || kalkulation.project_name || kalkulation.title || '';
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('VORHABEN', 315, ry, { characterSpacing: 1 });
  ry += 14;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5);
  const titleH = doc.heightOfString(project || '–', { width: 230, lineGap: 1 });
  doc.text(project || '–', 315, ry, { width: 230, lineGap: 1 });
  ry += titleH + 4;
  doc.fillColor(MUTED).font('Helvetica').fontSize(9);
  if (kalkulation.kalkulation_number) {
    doc.text(`Kalkulation: ${kalkulation.kalkulation_number}`, 315, ry, { width: 230 });
    ry += 12;
  }
  if (kalkulation.site_address) {
    const siteH = doc.heightOfString(kalkulation.site_address, { width: 230, lineGap: 1 });
    doc.text(`Baustelle: ${kalkulation.site_address}`, 315, ry, { width: 230, lineGap: 1 });
    ry += siteH + 4;
  }
  if (kalkulation.project_number) {
    doc.text(`Projekt: ${kalkulation.project_number}`, 315, ry, { width: 230 });
    ry += 12;
  }

  y = Math.max(y, ry) + 14;

  // Betreff / Projektdaten
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11.5);
  doc.text(preisanfrageEmailSubject(kalkulation, preisanfrage), LEFT, y, { width: WIDTH });
  y = doc.y + 6;
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  const meta = [];
  const service = preisanfrage.service_name || kalkulation.service_name;
  if (service) meta.push(`Leistung: ${service}`);
  const tender = preisanfrage.tender_number || kalkulation.tender_number;
  if (tender) meta.push(`Vergabenummer: ${tender}`);
  if (preisanfrage.due_date) meta.push(`Antwortfrist: ${fmtDateDe(preisanfrage.due_date)}`);
  if (meta.length) {
    doc.text(meta.join('   ·   '), LEFT, y, { width: WIDTH });
    y = doc.y + 12;
  } else {
    y += 8;
  }

  // Nachricht
  const message = preisanfrage.message ? String(preisanfrage.message).trim() : defaultMessage(kalkulation, preisanfrage);
  doc.fillColor(INK).font('Helvetica').fontSize(9.5);
  doc.text(message, LEFT, y, { width: WIDTH, lineGap: 3 });
  y = doc.y + 16;

  // Positionstabelle
  const cols = [
    { key: 'pos', label: 'POS.', x: LEFT, w: 48, align: 'left' },
    { key: 'desc', label: 'BEZEICHNUNG', x: LEFT + 48, w: 252, align: 'left' },
    { key: 'qty', label: 'MENGE', x: LEFT + 300, w: 42, align: 'right' },
    { key: 'unit', label: 'EINHEIT', x: LEFT + 342, w: 42, align: 'left' },
    { key: 'ep', label: 'EP NETTO', x: LEFT + 384, w: 54, align: 'right' },
    { key: 'gp', label: 'GP NETTO', x: LEFT + 438, w: 57, align: 'right' },
  ];

  const drawHead = () => {
    doc.rect(LEFT, y, WIDTH, 20).fill(HEAD_BG);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7);
    for (const c of cols) {
      doc.text(c.label, c.x + (c.align === 'right' ? 0 : 4), y + 6.5, {
        width: c.w - (c.align === 'right' ? 4 : 0),
        align: c.align,
        lineBreak: false,
      });
    }
    y += 20;
  };

  drawHead();

  for (const pos of preisanfrage.positions || []) {
    const short = String(pos.short_text || '').trim();
    const desc = String(pos.description || '').trim();
    let name = short || desc.split('\n')[0] || '-';
    let sub = short && desc && desc !== short ? desc : '';
    doc.font('Helvetica').fontSize(8.5);
    const nameH = doc.heightOfString(name, { width: cols[1].w - 8, lineGap: 1 });
    let subH = 0;
    if (sub) {
      doc.fontSize(7.2);
      subH = Math.min(34, doc.heightOfString(sub, { width: cols[1].w - 8, lineGap: 1 })) + 2;
    }
    const rowH = Math.max(22, nameH + subH + 8, 22);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = 50;
      drawHead();
    }
    // Zeilentrennlinie
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.5).strokeColor(LINE).stroke();
    // Zellinhalte
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.2);
    doc.text(pos.position_no || '-', cols[0].x + 4, y + 5, { width: cols[0].w - 8, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(8.5);
    doc.text(name, cols[1].x + 4, y + 5, { width: cols[1].w - 8, height: rowH - 6, ellipsis: true });
    if (sub) {
      doc.font('Helvetica').fontSize(7.2).fillColor(MUTED);
      const subTop = y + 7 + nameH;
      doc.text(sub, cols[1].x + 4, subTop, { width: cols[1].w - 8, height: Math.max(8, subH - 2), ellipsis: true });
    }
    doc.fillColor(INK).font('Helvetica').fontSize(8.5);
    doc.text(fmtQty(pos.quantity), cols[2].x, y + 5, { width: cols[2].w - 4, align: 'right', lineBreak: false });
    doc.text(pos.unit || '', cols[3].x + 2, y + 5, { width: cols[3].w - 4, lineBreak: false });
    // EP/GP bleiben als Blankett leer
    y += rowH;
  }
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(MUTED).stroke();
  y += 18;

  if (y > PAGE_BOTTOM - 80) {
    doc.addPage();
    y = 60;
  }
  if (y + 50 > PAGE_BOTTOM) {
    doc.addPage();
    y = 60;
  }
  doc.fillColor(INK).font('Helvetica').fontSize(10).text('Mit freundlichen Grüßen', LEFT, y);
  y += 16;
  doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(COMPANY, LEFT, y);
}

export function generatePreisanfragePdfBuffer(input) {
  const doc = new PDFDocument({ size: 'A4', margin: 50, autoFirstPage: true });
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
      // günstigster Preis fett, teuerster kursiv (wie in DATAflor)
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
