import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

// Bestellung / Preisvereinbarung als PDF (aus einer Preisanfrage / dem Preisspiegel).

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';
const HEAD_BG = '#edf5ef';
const RED = '#b91c1c';
const COMPANY = 'abel. – Ihr Landschaftsgärtner';

const LEFT = 50;
const RIGHT = 545;
const WIDTH = RIGHT - LEFT;
const PAGE_BOTTOM = 760;

const nfQty = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const nfEuro = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const fmtQty = (v) => nfQty.format(Number(v) || 0);
const fmtEuro = (v) => `${nfEuro.format(Number(v) || 0)} €`;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function fmtDateDe(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

export function bestellungPdfFilename(bestellung) {
  const safeNo = String(bestellung?.bestellnummer || 'Bestellung').replace(/[^A-Za-z0-9._-]+/g, '_');
  return `Bestellung_${safeNo}.pdf`;
}

function drawBestellung(doc, bestellung) {
  const storniert = bestellung.status === 'storniert';

  // Kopf: Logo links, Titel + Nummer/Datum rechts
  if (fs.existsSync(LOGO_PATH)) doc.image(LOGO_PATH, LEFT, 40, { width: 140 });
  doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(22).text('BESTELLUNG', 280, 44, { width: 265, align: 'right' });
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(10).text('Preisvereinbarung', 280, 71, {
    width: 265,
    align: 'right',
    characterSpacing: 0.4,
  });
  doc
    .fillColor(MUTED)
    .font('Helvetica')
    .fontSize(8.5)
    .text(`Nr. ${bestellung.bestellnummer} · Datum: ${fmtDateDe(bestellung.order_date)}`, 250, 88, {
      width: 295,
      align: 'right',
    });
  doc.moveTo(LEFT, 108).lineTo(RIGHT, 108).lineWidth(1.5).strokeColor(GREEN).stroke();

  // Lieferant links
  let y = 122;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('LIEFERANT', LEFT, y, { characterSpacing: 1 });
  y += 14;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11.5).text(bestellung.supplier_name || 'Lieferant', LEFT, y, { width: 260 });
  y = doc.y + 2;
  doc.font('Helvetica').fontSize(9.5).fillColor(INK);
  const recLines = [];
  if (bestellung.supplier_contact) recLines.push(bestellung.supplier_contact);
  if (bestellung.supplier_street) recLines.push(bestellung.supplier_street);
  if (bestellung.supplier_zip || bestellung.supplier_city) {
    recLines.push([bestellung.supplier_zip, bestellung.supplier_city].filter(Boolean).join(' '));
  }
  if (recLines.length) {
    doc.text(recLines.join('\n'), LEFT, y, { width: 260, lineGap: 2 });
    y = doc.y;
  }
  if (bestellung.supplier_email) {
    doc.fillColor(MUTED).fontSize(8.5).text(bestellung.supplier_email, LEFT, y + 3, { width: 260 });
    y = doc.y;
  }

  // Vorhaben / Vorgang rechts
  let ry = 122;
  doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('VORHABEN', 315, ry, { characterSpacing: 1 });
  ry += 14;
  const project = bestellung.project_name || bestellung.kalkulation_title || '';
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10.5);
  const titleH = doc.heightOfString(project || '–', { width: 230, lineGap: 1 });
  doc.text(project || '–', 315, ry, { width: 230, lineGap: 1 });
  ry += titleH + 4;
  doc.fillColor(MUTED).font('Helvetica').fontSize(8.5);
  const metaLines = [];
  if (bestellung.kalkulation_number) metaLines.push(`Kalkulation: ${bestellung.kalkulation_number}`);
  if (bestellung.tender_number) metaLines.push(`Vergabenummer: ${bestellung.tender_number}`);
  if (bestellung.site_address) metaLines.push(`Baustelle: ${bestellung.site_address}`);
  if (bestellung.created_by_name) metaLines.push(`Erstellt von: ${bestellung.created_by_name}`);
  metaLines.push(`Status: ${storniert ? 'Storniert' : 'Bestellt'}`);
  for (const line of metaLines) {
    doc.text(line, 315, ry, { width: 230, lineGap: 1 });
    ry = doc.y + 1;
  }

  y = Math.max(y, ry) + 14;

  // Betreff
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(11.5);
  doc.text(
    `Bestellung / Preisvereinbarung${bestellung.kalkulation_title ? ` – ${bestellung.kalkulation_title}` : ''}`,
    LEFT,
    y,
    { width: WIDTH }
  );
  y = doc.y + 10;

  if (storniert) {
    const boxH = 24;
    doc.roundedRect(LEFT, y, WIDTH, boxH, 5).fillAndStroke('#fdecec', '#fecaca');
    doc.fillColor(RED).font('Helvetica-Bold').fontSize(9.5).text(
      'STORNIERT – diese Bestellung / Preisvereinbarung wurde storniert.',
      LEFT + 10,
      y + 7,
      { width: WIDTH - 20 }
    );
    y += boxH + 10;
  }

  // Positionstabelle
  const cols = [
    { label: 'POS.', x: LEFT + 4, w: 42, align: 'left' },
    { label: 'BEZEICHNUNG', x: LEFT + 50, w: 246, align: 'left' },
    { label: 'MENGE', x: LEFT + 298, w: 44, align: 'right' },
    { label: 'EINHEIT', x: LEFT + 344, w: 40, align: 'left' },
    { label: 'EP NETTO', x: LEFT + 384, w: 54, align: 'right' },
    { label: 'GP NETTO', x: LEFT + 438, w: 53, align: 'right' },
  ];

  const drawHead = () => {
    doc.rect(LEFT, y, WIDTH, 20).fill(HEAD_BG);
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7);
    for (const c of cols) {
      doc.text(c.label, c.x, y + 6.5, { width: c.w, align: c.align, lineBreak: false });
    }
    y += 20;
  };

  if (y + 20 + 30 > PAGE_BOTTOM) {
    doc.addPage();
    y = 50;
  }
  drawHead();

  for (const it of bestellung.items || []) {
    const short = String(it.short_text || '').trim();
    const desc = String(it.description || '').trim();
    const name = short || desc.split('\n')[0] || '–';
    const sub = short && desc && desc !== short ? desc : '';
    doc.font('Helvetica-Bold').fontSize(8.6);
    const nameH = doc.heightOfString(name, { width: cols[1].w, lineGap: 1 });
    let subH = 0;
    if (sub) {
      doc.font('Helvetica').fontSize(7.2);
      subH = Math.min(32, doc.heightOfString(sub, { width: cols[1].w, lineGap: 1 })) + 2;
    }
    const rowH = Math.max(22, nameH + subH + 9);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = 50;
      drawHead();
    }
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.5).strokeColor(LINE).stroke();

    doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.4).text(it.position_no || '–', cols[0].x, y + 5, {
      width: cols[0].w,
      lineBreak: false,
    });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(8.6).text(name, cols[1].x, y + 5, {
      width: cols[1].w,
      height: nameH + 1,
      ellipsis: true,
    });
    if (sub) {
      doc.font('Helvetica').fontSize(7.2).fillColor(MUTED).text(sub, cols[1].x, y + 7 + nameH, {
        width: cols[1].w,
        height: Math.max(8, subH - 2),
        ellipsis: true,
      });
    }
    doc.fillColor(INK).font('Helvetica').fontSize(8.6);
    doc.text(fmtQty(it.quantity), cols[2].x, y + 5, { width: cols[2].w, align: 'right', lineBreak: false });
    doc.text(it.unit || '–', cols[3].x, y + 5, { width: cols[3].w, lineBreak: false });
    doc.text(fmtEuro(it.unit_price), cols[4].x, y + 5, { width: cols[4].w, align: 'right', lineBreak: false });
    doc.text(fmtEuro(it.total_price ?? it.quantity * it.unit_price), cols[5].x, y + 5, {
      width: cols[5].w,
      align: 'right',
      lineBreak: false,
    });
    y += rowH;
  }
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(MUTED).stroke();
  y += 12;

  // Summen
  const net = round2((bestellung.items || []).reduce((s, it) => s + (Number(it.total_price ?? it.quantity * it.unit_price) || 0), 0));
  const vatRate = Number(bestellung.vat_rate) || 0;
  const vat = round2((net * vatRate) / 100);
  const gross = round2(net + vat);
  if (y + 70 > PAGE_BOTTOM) {
    doc.addPage();
    y = 50;
  }
  const sx = RIGHT - 230;
  const sw = 230;
  doc.font('Helvetica').fontSize(9).fillColor(INK);
  doc.text('Nettobetrag', sx, y, { width: 120 });
  doc.text(fmtEuro(net), sx + 120, y, { width: sw - 120, align: 'right' });
  y += 14;
  if (vatRate > 0) {
    doc.text(`zzgl. USt. ${fmtQty(vatRate)} %`, sx, y, { width: 120 });
    doc.text(fmtEuro(vat), sx + 120, y, { width: sw - 120, align: 'right' });
    y += 14;
  }
  doc.moveTo(sx, y).lineTo(RIGHT, y).lineWidth(0.6).strokeColor(LINE).stroke();
  y += 5;
  doc.font('Helvetica-Bold').fontSize(10.5).fillColor(GREEN);
  doc.text('Gesamtbetrag brutto', sx, y, { width: 120 });
  doc.text(fmtEuro(gross), sx + 120, y, { width: sw - 120, align: 'right' });
  y += 24;

  // Hinweis
  if (bestellung.note) {
    doc.font('Helvetica-Bold').fontSize(8).fillColor(MUTED).text('HINWEIS', LEFT, y, { characterSpacing: 0.5 });
    y += 11;
    doc.font('Helvetica').fontSize(9).fillColor(INK);
    doc.text(String(bestellung.note), LEFT, y, { width: WIDTH, lineGap: 2 });
    y = doc.y + 12;
  }

  // Schlusstext
  if (y + 50 > PAGE_BOTTOM) {
    doc.addPage();
    y = 50;
  }
  if (!storniert) {
    doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(
      'Hiermit bestellen wir zu den oben genannten Preisen und Konditionen. Bitte bestätigen Sie uns die Bestellung.',
      LEFT,
      y,
      { width: WIDTH, lineGap: 2 }
    );
    y = doc.y + 12;
  }
  doc.fillColor(INK).font('Helvetica').fontSize(10).text('Mit freundlichen Grüßen', LEFT, y);
  y += 15;
  doc.fillColor(MUTED).font('Helvetica').fontSize(10).text(COMPANY, LEFT, y);
}

export function sendBestellungPdf(res, bestellung) {
  const doc = new PDFDocument({
    size: 'A4',
    margin: 50,
    bufferPages: true,
    info: {
      Title: `Bestellung ${bestellung.bestellnummer || ''}`.trim(),
      Author: 'Galamanager',
      Subject: `Bestellung / Preisvereinbarung ${bestellung.supplier_name || ''}`.trim(),
    },
  });

  const filename = bestellungPdfFilename(bestellung);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  drawBestellung(doc, bestellung);

  // Fußzeile mit Seitenzahlen auf jeder Seite
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const oldBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor(MUTED).font('Helvetica').fontSize(8);
    const leftText = ['Bestellung', bestellung.bestellnummer, 'Galamanager'].filter(Boolean).join(' · ');
    doc.text(leftText, LEFT, 806, { width: 360, lineBreak: false });
    doc.text(`Seite ${i + 1} von ${range.count}`, RIGHT - 120, 806, { width: 120, align: 'right', lineBreak: false });
    doc.page.margins.bottom = oldBottom;
  }

  doc.end();
}
