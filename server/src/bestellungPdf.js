import PDFDocument from 'pdfkit';
import {
  C,
  F,
  PAGE,
  registerBriefpapierFonts,
  finishLetterDocument,
} from './briefpapier.js';

// Bestellung / Preisvereinbarung als PDF (aus einer Preisanfrage / dem Preisspiegel).

const LEFT = PAGE.left;
const RIGHT = PAGE.right;
const WIDTH = PAGE.contentWidth;
const PAGE_BOTTOM = PAGE.letterBottom;
const RULE_Y = 212;
const FIRST_Y = 224;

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

  // Titelzeile unter dem Briefpapier-Kopf
  doc.fillColor(C.forest).font(F.headingBold).fontSize(20).text('BESTELLUNG', LEFT, PAGE.titleTop, { lineBreak: false });
  doc.fillColor(C.muted).font(F.body).fontSize(9.4).text('Preisvereinbarung', LEFT, PAGE.titleTop + 24.5, {
    lineBreak: false,
  });
  const metaX = RIGHT - 190;
  doc.fillColor(C.ink).font(F.semibold).fontSize(8.6).text(`Nr. ${bestellung.bestellnummer}`, metaX, PAGE.titleTop + 2, {
    width: 190,
    align: 'right',
    lineBreak: false,
  });
  const dateText = `Datum: ${fmtDateDe(bestellung.order_date)}${storniert ? ' · Storniert' : ''}`;
  doc.fillColor(C.muted).font(F.body).fontSize(8.4).text(dateText, metaX, PAGE.titleTop + 15.5, {
    width: 190,
    align: 'right',
    lineBreak: false,
  });
  doc.rect(LEFT, RULE_Y, WIDTH, 0.6).fill(C.line);

  // Lieferant links
  let y = FIRST_Y;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('LIEFERANT', LEFT, y, { characterSpacing: 1.2 });
  y += 12.5;
  doc.fillColor(C.ink).font(F.heading).fontSize(10.8).text(bestellung.supplier_name || 'Lieferant', LEFT, y, {
    width: 250,
    lineGap: 1.5,
  });
  y = doc.y + 2;
  doc.font(F.body).fontSize(9.4).fillColor(C.body);
  const recLines = [];
  if (bestellung.supplier_contact) recLines.push(bestellung.supplier_contact);
  if (bestellung.supplier_street) recLines.push(bestellung.supplier_street);
  if (bestellung.supplier_zip || bestellung.supplier_city) {
    recLines.push([bestellung.supplier_zip, bestellung.supplier_city].filter(Boolean).join(' '));
  }
  if (recLines.length) {
    doc.text(recLines.join('\n'), LEFT, y, { width: 250, lineGap: 2 });
    y = doc.y;
  }
  if (bestellung.supplier_email) {
    doc.fillColor(C.muted).fontSize(8.6).text(bestellung.supplier_email, LEFT, y + 3, { width: 250 });
    y = doc.y;
  }

  // Vorhaben / Vorgang rechts
  const rx = RIGHT - 215;
  const rw = 215;
  let ry = FIRST_Y;
  doc.fillColor(C.label).font(F.heading).fontSize(7.2).text('VORHABEN', rx, ry, {
    width: rw,
    characterSpacing: 1.2,
  });
  ry += 12.5;
  const project = bestellung.project_name || bestellung.kalkulation_title || '';
  doc.fillColor(C.ink).font(F.heading).fontSize(10.2);
  const titleH = doc.heightOfString(project || '–', { width: rw, lineGap: 1.5 });
  doc.text(project || '–', rx, ry, { width: rw, lineGap: 1.5 });
  ry += titleH + 5;
  doc.fillColor(C.muted).font(F.body).fontSize(8.6);
  const metaLines = [];
  if (bestellung.kalkulation_number) metaLines.push(`Kalkulation: ${bestellung.kalkulation_number}`);
  if (bestellung.tender_number) metaLines.push(`Vergabenummer: ${bestellung.tender_number}`);
  if (bestellung.site_address) metaLines.push(`Baustelle: ${bestellung.site_address}`);
  if (bestellung.created_by_name) metaLines.push(`Erstellt von: ${bestellung.created_by_name}`);
  metaLines.push(`Status: ${storniert ? 'Storniert' : 'Bestellt'}`);
  for (const line of metaLines) {
    doc.text(line, rx, ry, { width: rw, lineGap: 1.4 });
    ry = doc.y + 1.5;
  }

  y = Math.max(y, ry) + 14;

  // Betreff
  doc.fillColor(C.ink).font(F.heading).fontSize(11.2);
  doc.text(
    `Bestellung / Preisvereinbarung${bestellung.kalkulation_title ? ` – ${bestellung.kalkulation_title}` : ''}`,
    LEFT,
    y,
    { width: WIDTH, lineGap: 1.5 }
  );
  y = doc.y + 10;

  if (storniert) {
    const boxH = 24;
    doc.roundedRect(LEFT, y, WIDTH, boxH, 5).fillAndStroke(C.dangerBg, C.dangerLine);
    doc.fillColor(C.danger).font(F.semibold).fontSize(9.2).text(
      'STORNIERT – diese Bestellung / Preisvereinbarung wurde storniert.',
      LEFT + 10,
      y + 7,
      { width: WIDTH - 20, lineBreak: false }
    );
    y += boxH + 12;
  }

  // Positionstabelle (einheitlich Source Sans 3, 10 pt, enger Zeilenabstand wie in den LV-Dokumenten)
  const POS_SIZE = 10;
  const LINE_GAP = 0.4;
  const cols = [
    { label: 'POS.', x: LEFT + 2, w: 54, align: 'left' },
    { label: 'BEZEICHNUNG', x: LEFT + 60, w: 160, align: 'left' },
    { label: 'MENGE', x: LEFT + 224, w: 42, align: 'right' },
    { label: 'EINHEIT', x: LEFT + 274, w: 38, align: 'left' },
    { label: 'EP NETTO', x: LEFT + 320, w: 60, align: 'right' },
    { label: 'GP NETTO', x: LEFT + 388, w: 80, align: 'right' },
  ];

  const drawHead = () => {
    doc.rect(LEFT, y, WIDTH, 20).fill(C.tableHead);
    doc.fillColor(C.label).font(F.heading).fontSize(7);
    for (const c of cols) {
      doc.text(c.label, c.x, y + 6.8, {
        width: c.w,
        align: c.align,
        lineBreak: false,
        characterSpacing: 0.45,
      });
    }
    y += 20;
  };

  if (y + 20 + 30 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  drawHead();

  for (const it of bestellung.items || []) {
    const short = String(it.short_text || '').trim();
    const desc = String(it.description || '').trim();
    const name = short || desc.split('\n')[0] || '–';
    const sub = short && desc && desc !== short ? desc : '';
    doc.font(F.semibold).fontSize(POS_SIZE);
    const nameH = doc.heightOfString(name, { width: cols[1].w, lineGap: LINE_GAP });
    let subH = 0;
    if (sub) {
      doc.font(F.body).fontSize(POS_SIZE);
      subH = Math.min(48, doc.heightOfString(sub, { width: cols[1].w, lineGap: LINE_GAP })) + 0.6;
    }
    const rowH = Math.max(20, nameH + subH + 8);
    if (y + rowH > PAGE_BOTTOM) {
      doc.addPage();
      y = PAGE.followTop;
      drawHead();
    }
    doc.moveTo(LEFT, y + rowH).lineTo(RIGHT, y + rowH).lineWidth(0.5).strokeColor(C.line).stroke();

    doc.fillColor(C.muted).font(F.body).fontSize(POS_SIZE).text(it.position_no || '–', cols[0].x, y + 5, {
      lineBreak: false,
    });
    doc.fillColor(C.ink).font(F.semibold).fontSize(POS_SIZE).text(name, cols[1].x, y + 5, {
      width: cols[1].w,
      height: Math.max(rowH - 5, nameH + 1),
      ellipsis: true,
    });
    if (sub) {
      doc.font(F.body).fontSize(POS_SIZE).fillColor(C.muted).text(sub, cols[1].x, y + 5 + nameH, {
        width: cols[1].w,
        height: Math.max(10, subH - 0.6),
        ellipsis: true,
      });
    }
    doc.fillColor(C.ink).font(F.medium).fontSize(POS_SIZE);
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
  doc.moveTo(LEFT, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(C.line).stroke();
  y += 12;

  // Summen
  const net = round2((bestellung.items || []).reduce((s, it) => s + (Number(it.total_price ?? it.quantity * it.unit_price) || 0), 0));
  const vatRate = Number(bestellung.vat_rate) || 0;
  const vat = round2((net * vatRate) / 100);
  const gross = round2(net + vat);
  if (y + 70 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  const sx = RIGHT - 230;
  const sw = 230;
  doc.font(F.body).fontSize(10).fillColor(C.body);
  doc.text('Nettobetrag', sx, y, { width: 120, lineBreak: false });
  doc.font(F.medium).fillColor(C.ink).text(fmtEuro(net), sx + 120, y, { width: sw - 120, align: 'right', lineBreak: false });
  y += 15;
  if (vatRate > 0) {
    doc.font(F.body).fillColor(C.body).text(`zzgl. USt. ${fmtQty(vatRate)} %`, sx, y, { width: 120, lineBreak: false });
    doc.font(F.medium).fillColor(C.ink).text(fmtEuro(vat), sx + 120, y, { width: sw - 120, align: 'right', lineBreak: false });
    y += 15;
  }
  doc.moveTo(sx, y).lineTo(RIGHT, y).lineWidth(0.8).strokeColor(C.forest).stroke();
  y += 6;
  doc.font(F.headingBold).fontSize(11.5).fillColor(C.forest);
  doc.text('Gesamtbetrag brutto', sx, y, { width: 150, lineBreak: false });
  doc.text(fmtEuro(gross), sx + 150, y, { width: sw - 150, align: 'right', lineBreak: false });
  y += 24;

  // Hinweis
  if (bestellung.note) {
    doc.font(F.heading).fontSize(7.2).fillColor(C.label).text('HINWEIS', LEFT, y, { characterSpacing: 1.2 });
    y += 12;
    doc.font(F.body).fontSize(9.2).fillColor(C.body);
    doc.text(String(bestellung.note), LEFT, y, { width: WIDTH, lineGap: 2.2 });
    y = doc.y + 12;
  }

  // Schlusstext
  if (y + 62 > PAGE_BOTTOM) {
    doc.addPage();
    y = PAGE.followTop;
  }
  if (!storniert) {
    doc.fillColor(C.body).font(F.body).fontSize(9.5).text(
      'Hiermit bestellen wir zu den oben genannten Preisen und Konditionen. Bitte bestätigen Sie uns die Bestellung.',
      LEFT,
      y,
      { width: WIDTH, lineGap: 2.2 }
    );
    y = doc.y + 14;
  }
  doc.fillColor(C.body).font(F.body).fontSize(10).text('Mit freundlichen Grüßen', LEFT, y);
  y += 24;
  doc.fillColor(C.ink).font(F.heading).fontSize(9.6).text('Sebastian Abel', LEFT, y);

  finishLetterDocument(doc, {
    title: 'BESTELLUNG',
    meta: [`Nr. ${bestellung.bestellnummer}`, fmtDateDe(bestellung.order_date)].filter(Boolean).join(' · '),
  });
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
  registerBriefpapierFonts(doc);

  const filename = bestellungPdfFilename(bestellung);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);

  drawBestellung(doc, bestellung);
  doc.end();
}
