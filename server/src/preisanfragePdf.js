import PDFDocument from 'pdfkit';
import { DEFAULT_BIDDER } from './kalkulationCalc.js';

// PDFs für Preisanfragen (Blankett ohne Preise) und Preisspiegel (Lieferantenvergleich)

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';
const HEAD_BG = '#edf5ef';
const LIGHT_BG = '#f6faf7';
const RED = '#b91c1c';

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
    'Die Positionen finden Sie in der beigefügten Preisanfrage (PDF) sowie in der beigefügten GAEB-Datei (.x83). Bitte tragen Sie Einheitspreis und Gesamtpreis ein und senden Sie uns Ihre Rückmeldung' +
      (due ? ` bis zum ${due}` : '') +
      '.',
    '',
    'Für Rückfragen stehen wir Ihnen gerne zur Verfügung.',
  ].join('\n');
}

export function preisanfrageEmailText(kalkulation, preisanfrage, supplier) {
  const contactName = supplier?.contact_name ? String(supplier.contact_name).trim() : '';
  if (!preisanfrage.message) {
    const lines = [defaultMessage(kalkulation, preisanfrage, contactName)];
    const due = fmtDateDe(preisanfrage.due_date);
    if (due) lines.push('', `Antwortfrist: ${due}`);
    lines.push('', 'Mit freundlichen Grüßen', kalkulation.bidder || DEFAULT_BIDDER);
    return lines.join('\n');
  }
  const lines = [`Guten Tag${contactName ? ` ${contactName}` : ''},`, '', String(preisanfrage.message).trim()];
  const due = fmtDateDe(preisanfrage.due_date);
  if (due) lines.push('', `Antwortfrist: ${due}`);
  lines.push('', 'Mit freundlichen Grüßen', kalkulation.bidder || DEFAULT_BIDDER);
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

  // Absender (Bieter) oben links
  doc.fillColor(MUTED).font('Helvetica').fontSize(8);
  doc.text(String(kalkulation.bidder || DEFAULT_BIDDER), LEFT, 48, { width: 270, lineGap: 1 });

  // Titel rechts
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(21).text('PREISANFRAGE', 315, 46, { width: 230, align: 'right' });
  doc.fillColor(INK).font('Helvetica').fontSize(9.5);
  const today = todayDe();
  doc.text(`Datum: ${today}`, 315, 76, { width: 230, align: 'right' });
  if (kalkulation.kalkulation_number) {
    doc.text(`Vorgang: ${kalkulation.kalkulation_number}`, 315, 90, { width: 230, align: 'right' });
  }

  // Empfänger (Lieferant)
  let y = 120;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text('AN', LEFT, y, { characterSpacing: 1 });
  y += 12;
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

  {
    const lineY = Math.max(y + 14, 205);
    doc.moveTo(LEFT, lineY).lineTo(RIGHT, lineY).lineWidth(1.2).strokeColor(GREEN).stroke();
    y = lineY + 18;
  }

  // Betreff / Projektdaten
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11.5);
  doc.text(preisanfrageEmailSubject(kalkulation, preisanfrage), LEFT, y, { width: WIDTH });
  y = doc.y + 6;
  doc.font('Helvetica').fontSize(9).fillColor(MUTED);
  const meta = [];
  const project = preisanfrage.project_name || kalkulation.project_name || kalkulation.title;
  if (project) meta.push(`Baumaßnahme: ${project}`);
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
  doc.fillColor(INK).font('Helvetica').fontSize(9);
  doc.text(
    'Bitte tragen Sie Ihre Preise (netto, zzgl. gesetzlicher Umsatzsteuer) in die Spalten EP NETTO und GP NETTO ein und senden Sie uns die Preisanfrage ausgefüllt zurück.',
    LEFT,
    y,
    { width: WIDTH, lineGap: 2 }
  );
  y = doc.y + 14;
  doc.fillColor(INK).font('Helvetica').fontSize(9.5);
  doc.text('Mit freundlichen Grüßen', LEFT, y);
  doc.y += 3;
  doc.font('Helvetica-Bold').text(String(kalkulation.bidder || DEFAULT_BIDDER), LEFT, doc.y + 2, { width: WIDTH });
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
