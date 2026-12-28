import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { clean } from './utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.join(__dirname, 'assets', 'abel-logo.png');

const GREEN = '#14532d';
const INK = '#152a1e';
const MUTED = '#5b6f62';
const LINE = '#cfd9d2';

function fmtDate(value) {
  const d = value instanceof Date ? value : new Date(`${value}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
}

function fmtNum(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0,00';
  return n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function fmtEuro(value) {
  return `${fmtNum(value, 2)} €`;
}

function addText(doc, text, x, y, opts = {}) {
  doc.text(String(text ?? ''), x, y, opts);
}

export function buildInvoicePdf(invoice, items, company) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      info: { Title: `Rechnung ${invoice.invoice_number}`, Author: clean(company?.name) || 'Galamanager' },
    });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 50;
    const right = 545;
    const width = right - left;

    // Kopf
    try {
      doc.image(LOGO_PATH, left, 42, { width: 140 });
    } catch {
      // Logo optional
    }
    doc.fillColor(GREEN).font('Helvetica-Bold').fontSize(24).text('RECHNUNG', 320, 46, { width: 225, align: 'right' });
    doc.fillColor(INK).font('Helvetica').fontSize(10);
    doc.text(`Nr. ${invoice.invoice_number}`, 320, 76, { width: 225, align: 'right' });
    doc.text(`Datum: ${fmtDate(invoice.issue_date)}`, 320, 90, { width: 225, align: 'right' });
    if (invoice.due_date) doc.text(`Fällig: ${fmtDate(invoice.due_date)}`, 320, 104, { width: 225, align: 'right' });

    // Absenderzeile
    const senderLine = [company?.name, company?.street, [company?.zip, company?.city].filter(Boolean).join(' ')]
      .filter(Boolean)
      .join(' · ');
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5);
    addText(doc, senderLine, left, 142, { width });
    doc.moveTo(left, 154).lineTo(right, 154).lineWidth(0.6).strokeColor(LINE).stroke();

    // Empfänger
    let y = 174;
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('RECHNUNGSEMPFÄNGER', left, y, { characterSpacing: 1 });
    y += 14;
    doc.fillColor(INK).font('Helvetica').fontSize(11);
    doc.text(invoice.recipient_name || '–', left, y, { width: 250 });
    y = doc.y + 2;
    doc.font('Helvetica').fontSize(10);
    if (invoice.recipient_contact) {
      doc.text(invoice.recipient_contact, left, y, { width: 250 });
      y = doc.y + 1;
    }
    if (invoice.recipient_street) {
      doc.text(invoice.recipient_street, left, y, { width: 250 });
      y = doc.y + 1;
    }
    if (invoice.recipient_zip || invoice.recipient_city) {
      doc.text(`${invoice.recipient_zip || ''} ${invoice.recipient_city || ''}`.trim(), left, y, { width: 250 });
      y = doc.y + 1;
    }
    if (invoice.recipient_country && invoice.recipient_country !== 'DE') {
      doc.text(invoice.recipient_country, left, y, { width: 250 });
      y = doc.y + 1;
    }

    // Projektdaten rechts
    doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('PROJEKT', 330, 174, { characterSpacing: 1 });
    doc.fillColor(INK).font('Helvetica').fontSize(10);
    doc.text(
      [invoice.project_number, invoice.project_name].filter(Boolean).join(' · ') || '–',
      330,
      188,
      { width: 215 }
    );
    if (invoice.buyer_reference) {
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('LEITWEG-ID / REFERENZ', 330, 226, { characterSpacing: 1 });
      doc.fillColor(INK).font('Helvetica').fontSize(10).text(invoice.buyer_reference, 330, 240, { width: 215 });
    }

    y = Math.max(y + 18, 254);
    if (invoice.introduction) {
      doc.fillColor(INK).font('Helvetica').fontSize(10.5);
      const h = doc.heightOfString(invoice.introduction, { width });
      if (y + h > 700) {
        doc.addPage();
        y = 60;
      }
      doc.text(invoice.introduction, left, y, { width });
      y = doc.y + 16;
    }

    // Positionstabelle
    const colNo = left + 4;
    const colDesc = left + 34;

    const drawTableHead = (top) => {
      doc.rect(left, top, width, 22).fill('#edf5ef');
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8);
      doc.text('POS.', colNo, top + 7);
      doc.text('BEZEICHNUNG', left + 34, top + 7);
      doc.text('MENGE', left + 330, top + 7, { width: 35, align: 'right' });
      doc.text('EINHEIT', left + 372, top + 7, { width: 45 });
      doc.text('EP NETTO', left + 410, top + 7, { width: 55, align: 'right' });
      doc.text('GESAMT', left + 465, top + 7, { width: 76, align: 'right' });
    };
    drawTableHead(y);
    let ty = y + 22;

    (items || []).forEach((it, idx) => {
      doc.font('Helvetica').fontSize(9.5);
      const descW = 280;
      const descH = doc.heightOfString(String(it.description || ''), { width: descW });
      const rowH = Math.max(24, descH + 10);
      if (ty + rowH > 770) {
        doc.addPage();
        ty = 60;
        drawTableHead(ty);
        ty += 22;
      }
      doc.fillColor(INK).font('Helvetica').fontSize(9.5);
      doc.text(String(idx + 1), colNo, ty + 7);
      doc.text(String(it.description || ''), colDesc, ty + 6, { width: descW });
      doc.text(fmtNum(it.quantity, Number(it.quantity) % 1 === 0 ? 0 : 2), left + 320, ty + 7, { width: 45, align: 'right' });
      doc.text(String(it.unit || ''), left + 372, ty + 7, { width: 45 });
      doc.text(fmtEuro(it.unit_price), left + 400, ty + 7, { width: 65, align: 'right' });
      doc.text(fmtEuro(it.total_net), left + 465, ty + 7, { width: 76, align: 'right' });
      ty += rowH;
      doc.moveTo(left, ty).lineTo(right, ty).lineWidth(0.5).strokeColor(LINE).stroke();
    });

    // Summen
    ty += 14;
    if (ty > 690) {
      doc.addPage();
      ty = 60;
    }
    const sumX = 340;
    const sumW = 205;
    const sumRow = (label, value, bold = false) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 10).fillColor(INK);
      doc.text(label, sumX, ty, { width: 115, align: 'right' });
      doc.text(value, sumX + 120, ty, { width: sumW - 120, align: 'right' });
      ty += bold ? 20 : 16;
    };
    sumRow('Zwischensumme netto', fmtEuro(invoice.net_total));
    sumRow(`USt. ${fmtNum(invoice.tax_rate, Number(invoice.tax_rate) % 1 === 0 ? 0 : 1)} %`, fmtEuro(invoice.tax_total));
    doc.moveTo(sumX, ty - 2).lineTo(right, ty - 2).lineWidth(0.8).strokeColor(GREEN).stroke();
    ty += 4;
    sumRow('Rechnungsbetrag', fmtEuro(invoice.gross_total), true);

    ty += 12;
    if (invoice.remark) {
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text('HINWEIS', left, ty, { characterSpacing: 1 });
      ty += 12;
      doc.fillColor(INK).font('Helvetica').fontSize(9.5);
      const h = doc.heightOfString(invoice.remark, { width: 280 });
      if (ty + h > 780) {
        doc.addPage();
        ty = 60;
      }
      doc.text(invoice.remark, left, ty, { width: 280 });
    }

    // Zahlung / Fußzeile
    let fy = Math.max(ty + 50, 720);
    if (fy > 760) {
      doc.addPage();
      fy = 70;
    }
    doc.moveTo(left, fy - 14).lineTo(right, fy - 14).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5);
    const bank = [company?.bank, company?.iban ? `IBAN ${company.iban}` : '', company?.bic ? `BIC ${company.bic}` : '']
      .filter(Boolean)
      .join(' · ');
    const taxLine = [company?.vat_id ? `USt-IdNr. ${company.vat_id}` : '', company?.tax_number ? `Steuer-Nr. ${company.tax_number}` : '']
      .filter(Boolean)
      .join(' · ');
    doc.text(
      [
        `Zahlbar innerhalb von ${Number(invoice.payment_term_days) || 0} Tagen${invoice.due_date ? ` bis ${fmtDate(invoice.due_date)}` : ''}.`,
        bank,
        [company?.email, company?.phone].filter(Boolean).join(' · '),
        taxLine,
      ]
        .filter(Boolean)
        .join('\n'),
      left,
      fy,
      { width, lineGap: 3 }
    );
    doc.end();
  });
}
