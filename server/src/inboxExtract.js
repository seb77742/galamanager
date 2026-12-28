import { XMLParser } from 'fast-xml-parser';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
// Legacy-Build von pdf.js: reine Text-Extraktion ohne native Canvas-Abhängigkeit (Docker/Alpine-tauglich)
const pdfjs = require('pdfjs-dist/legacy/build/pdf.js');

const xmlParser = new XMLParser({
  removeNSPrefix: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
  trimValues: true,
});

const MAX_AI_TEXT = 14000;

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function nodeText(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  if (Array.isArray(value)) return nodeText(value[0]);
  if (typeof value === 'object') {
    if (value['#text'] !== undefined) return String(value['#text']).trim();
    return '';
  }
  return '';
}

function getPath(obj, path) {
  let cur = obj;
  for (const key of path.split('.')) {
    if (cur === undefined || cur === null) return undefined;
    cur = Array.isArray(cur) ? cur[0] : cur;
    cur = cur?.[key];
  }
  return cur;
}

export function parseNumberLoose(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 100) / 100 : null;
  let s = String(raw).trim().replace(/[^\d,.-]/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    // Ein Komma ist das Dezimaltrennzeichen (deutsches Format)
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length <= 2 ? `${parts[0]}.${parts[1]}` : parts.join('');
  } else if (lastDot >= 0) {
    const parts = s.split('.');
    // Mehrere Punkte oder genau 3 Nachkommastellen ohne weitere Hinweise → Tausendertrennzeichen
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length <= 3 && Number(parts[0]) < 1000)) {
      const last = parts.pop();
      s = `${parts.join('')}.${last}`;
      if (parts.length > 1) s = parts.join('') + last;
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

export function parseDateLoose(raw) {
  if (!raw) return null;
  const s = String(raw).trim();
  let m = s.match(/(\d{4})-(\d{2})-(\d{2})/) || s.match(/^(\d{4})(\d{2})(\d{2})$/);
  let y;
  let mo;
  let d;
  if (m) {
    y = Number(m[1]);
    mo = Number(m[2]);
    d = Number(m[3]);
  } else {
    m = s.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    if (!m) return null;
    d = Number(m[1]);
    mo = Number(m[2]);
    y = Number(m[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
  }
  if (!y || !mo || !d) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function firstAmount(text, patterns) {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const n = parseNumberLoose(m[1]);
      if (n !== null) return n;
    }
  }
  return null;
}

function firstDate(text, patterns) {
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) {
      const d = parseDateLoose(m[1]);
      if (d) return d;
    }
  }
  return null;
}

/**
 * Parst eine E-Rechnung (XRechnung/ZUGFeRD) im UBL- oder CII-Format.
 * @returns {object|null} erkannte Rechnungsfelder oder null, wenn kein bekanntes E-Rechnungsformat
 */
export function extractEInvoiceFromXml(xmlText) {
  let parsed;
  try {
    parsed = xmlParser.parse(xmlText);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  // UBL (Invoice / CreditNote)
  const ublRoot = parsed.Invoice || parsed.CreditNote;
  if (ublRoot) {
    const isCredit = Boolean(parsed.CreditNote);
    const id = nodeText(getPath(ublRoot, 'ID'));
    const issueDate = parseDateLoose(nodeText(getPath(ublRoot, 'IssueDate')));
    const dueDate = parseDateLoose(nodeText(getPath(ublRoot, 'DueDate')));
    const currency = nodeText(getPath(ublRoot, 'DocumentCurrencyCode')) || 'EUR';
    const supplierName =
      nodeText(getPath(ublRoot, 'AccountingSupplierParty.Party.PartyLegalEntity.RegistrationName')) ||
      nodeText(getPath(ublRoot, 'AccountingSupplierParty.Party.PartyName.Name'));
    const buyerName =
      nodeText(getPath(ublRoot, 'AccountingCustomerParty.Party.PartyLegalEntity.RegistrationName')) ||
      nodeText(getPath(ublRoot, 'AccountingCustomerParty.Party.PartyName.Name'));
    const grand = parseNumberLoose(nodeText(getPath(ublRoot, 'LegalMonetaryTotal.PayableAmount')));
    const net = parseNumberLoose(nodeText(getPath(ublRoot, 'LegalMonetaryTotal.TaxExclusiveAmount')));
    const tax = parseNumberLoose(nodeText(getPath(ublRoot, 'TaxTotal.TaxAmount')));
    const typeCode = nodeText(getPath(ublRoot, 'InvoiceTypeCode'));
    const lines = asArray(getPath(ublRoot, 'InvoiceLine') || getPath(ublRoot, 'CreditNoteLine'));
    const serviceDateCandidates = lines
      .map((l) => parseDateLoose(nodeText(getPath(l, 'InvoicePeriod.StartDate'))))
      .filter(Boolean);
    const serviceDate = serviceDateCandidates[0] || null;
    const taxRateRaw = getPath(ublRoot, 'TaxTotal.TaxSubtotal.TaxCategory.Percent');
    const taxRate = parseNumberLoose(nodeText(asArray(taxRateRaw)[0]));
    let gross = grand;
    let netAmount = net;
    let taxAmount = tax;
    if (gross !== null && netAmount === null && taxRate !== null) {
      netAmount = Math.round((gross / (1 + taxRate / 100)) * 100) / 100;
    }
    if (netAmount !== null && taxRate !== null && taxAmount === null) {
      taxAmount = Math.round(netAmount * (taxRate / 100) * 100) / 100;
    }
    if (gross === null && netAmount !== null && taxAmount !== null) {
      gross = Math.round((netAmount + taxAmount) * 100) / 100;
    }
    return {
      document_type: isCredit || typeCode === '381' ? 'gutschrift' : 'rechnung',
      supplier_name: supplierName || null,
      buyer_name: buyerName || null,
      invoice_number: id || null,
      invoice_date: issueDate,
      due_date: dueDate,
      service_date: serviceDate,
      net_amount: netAmount,
      tax_amount: taxAmount,
      gross_amount: gross,
      tax_rate: taxRate,
      currency,
      extraction_source: 'e-rechnung-xml',
    };
  }

  // CII (CrossIndustryInvoice, z. B. ZUGFeRD)
  const ciiRoot = parsed.CrossIndustryInvoice;
  if (ciiRoot) {
    const exDoc = getPath(ciiRoot, 'ExchangedDocument');
    const transaction = getPath(ciiRoot, 'SupplyChainTradeTransaction');
    const agreement = getPath(transaction, 'ApplicableHeaderTradeAgreement');
    const settlement = getPath(transaction, 'ApplicableHeaderTradeSettlement');
    const sums = getPath(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    const id = nodeText(getPath(exDoc, 'ID'));
    const typeCode = nodeText(getPath(exDoc, 'TypeCode'));
    const issueRaw = nodeText(getPath(exDoc, 'IssueDateTime.DateTimeString')) || nodeText(getPath(exDoc, 'IssueDateTime'));
    const invoiceDate = parseDateLoose(issueRaw.replace(/(\d{8})/, '$1'));
    const dueRaw = nodeText(getPath(settlement, 'SpecifiedTradePaymentTerms.DueDateDateTime.DateTimeString'));
    const currency = nodeText(getPath(settlement, 'InvoiceCurrencyCode')) || 'EUR';
    const supplierName =
      nodeText(getPath(agreement, 'SellerTradeParty.Name')) ||
      nodeText(getPath(agreement, 'SellerTradeParty.SpecifiedLegalOrganization.TradeName'));
    const buyerName = nodeText(getPath(agreement, 'BuyerTradeParty.Name'));
    const grand = parseNumberLoose(nodeText(getPath(sums, 'GrandTotalAmount')));
    const net = parseNumberLoose(nodeText(getPath(sums, 'TaxBasisTotalAmount')));
    const tax = parseNumberLoose(nodeText(getPath(sums, 'TaxTotalAmount')));
    const lineItems = asArray(getPath(transaction, 'IncludedSupplyChainTradeLineItem'));
    const serviceDates = lineItems
      .map((l) => parseDateLoose(nodeText(getPath(l, 'SpecifiedLineTradeSettlement.BillingSpecifiedPeriod.StartDateTime.DateTimeString'))))
      .filter(Boolean);
    const taxRate = parseNumberLoose(
      nodeText(
        getPath(settlement, 'ApplicableTradeTax.RateApplicablePercent') ||
          getPath(transaction, 'ApplicableHeaderTradeSettlement.ApplicableTradeTax.RateApplicablePercent')
      )
    );
    return {
      document_type: typeCode === '381' ? 'gutschrift' : 'rechnung',
      supplier_name: supplierName || null,
      buyer_name: buyerName || null,
      invoice_number: id || null,
      invoice_date: invoiceDate,
      due_date: parseDateLoose(dueRaw),
      service_date: serviceDates[0] || null,
      net_amount: net,
      tax_amount: tax,
      gross_amount: grand,
      tax_rate: taxRate,
      currency,
      extraction_source: 'e-rechnung-xml',
    };
  }

  // Generisches XML mit eindeutigen Rechnungsfeldern (z. B. eigenes Importformat)
  const flat = JSON.stringify(parsed);
  if (!/rechnung|invoice/i.test(flat)) return null;
  const findTag = (names) => {
    for (const name of names) {
      const re = new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*"|\\{[^}]*\\})`, 'i');
      const m = flat.match(re);
      if (m) {
        const val = m[1];
        if (val.startsWith('"')) {
          try {
            return JSON.parse(val);
          } catch {
            return val.replace(/^"|"$/g, '');
          }
        }
      }
    }
    return null;
  };
  const root = Object.values(parsed).find((v) => v && typeof v === 'object');
  const supplier =
    nodeText(getPath(root, 'Lieferant')) ||
    nodeText(getPath(root, 'Supplier')) ||
    nodeText(getPath(root, 'Rechnungssteller')) ||
    findTag(['Lieferant', 'Supplier', 'Rechnungssteller']);
  const invNo = nodeText(getPath(root, 'Rechnungsnummer')) || nodeText(getPath(root, 'InvoiceNumber')) || findTag(['Rechnungsnummer', 'InvoiceNumber']);
  const invDate = parseDateLoose(nodeText(getPath(root, 'Rechnungsdatum')) || nodeText(getPath(root, 'InvoiceDate')) || findTag(['Rechnungsdatum', 'InvoiceDate']));
  const gross = parseNumberLoose(nodeText(getPath(root, 'Gesamtbetrag')) || nodeText(getPath(root, 'GrossAmount')) || findTag(['Gesamtbetrag', 'GrossAmount', 'Brutto']));
  if (!invNo && !gross && !invDate) return null;
  return {
    document_type: /gutschrift|creditnote/i.test(flat) ? 'gutschrift' : 'rechnung',
    supplier_name: supplier || null,
    buyer_name: null,
    invoice_number: invNo || null,
    invoice_date: invDate,
    due_date: null,
    service_date: null,
    net_amount: null,
    tax_amount: null,
    gross_amount: gross,
    tax_rate: null,
    currency: 'EUR',
    extraction_source: 'xml',
  };
}

/**
 * Regelbasierte Rechnungserkennung aus extrahiertem PDF-Text (deutsche Rechnungsfelder).
 */
export function extractFromText(text, { addresses = [] } = {}) {
  const raw = String(text || '').replace(/\r/g, '');
  const flat = raw.replace(/\s+/g, ' ').trim();
  if (!flat) {
    return {
      document_type: 'rechnung',
      currency: 'EUR',
      extraction_source: 'pdf-text',
      extraction_confidence: 0,
      extraction_note: 'Kein Text im PDF gefunden (evtl. Scan) – bitte Felder prüfen oder KI/OCR konfigurieren.',
    };
  }
  const lines = raw
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  // Lieferant: bevorzugt passende Adresse aus dem Adressverzeichnis, sonst Kopfzeile des Dokuments
  let supplierName = null;
  let matchedAddressId = null;
  const lowerFlat = flat.toLowerCase();
  const sortedAddresses = [...addresses].sort((a, b) => (a.type === 'lieferant' ? -1 : 0) - (b.type === 'lieferant' ? -1 : 0));
  for (const a of sortedAddresses) {
    const n = String(a.name || '').trim();
    if (n.length >= 4 && lowerFlat.includes(n.toLowerCase())) {
      supplierName = n;
      matchedAddressId = a.id;
      break;
    }
  }
  const supplierLabelMatch = flat.match(/(?:Rechnungssteller|Lieferant|Von)\s*:\s*([^|]{2,80}?)(?=\s+(?:Rechnung|Rechnungsnummer|Datum|Anschrift|USt|Steuer)|$)/i);
  if (!supplierName && supplierLabelMatch) supplierName = supplierLabelMatch[1].trim();
  if (!supplierName) {
    const candidate = lines.slice(0, 8).find((l) => {
      if (l.length < 3 || l.length > 90) return false;
      if (/^(rechnung|gutschrift|angebot|auftrag|seite|datum|rechnungsnummer|rechnungsdatum)\b/i.test(l)) return false;
      if (/^[\d\s.,:/-]+$/.test(l)) return false;
      return /[a-zA-ZäöüÄÖÜß]/.test(l);
    });
    supplierName = candidate || null;
  }

  const invoiceNumber = (() => {
    const patterns = [
      /(?:Rechnungs?(?:nummer|[- ]?nr\.?)|Beleg(?:nummer|[- ]?nr\.?)|Dokumenten?(?:nummer|[- ]?nr\.?)|Rechnung\s*Nr\.?)\s*[:#]?\s*([A-Za-z0-9][A-Za-z0-9/._-]{0,39})/i,
      /(?:Rechnungs?(?:nummer|[- ]?nr\.?))\s+([A-Z0-9][A-Z0-9/._-]{1,39})/i,
      /\b(RE[- ]?\d{2,4}[-/]\d{1,6})\b/i,
    ];
    for (const re of patterns) {
      const m = flat.match(re);
      if (m) return m[1].replace(/[.,;:]$/, '');
    }
    return null;
  })();

  const invoiceDate = firstDate(flat, [
    /(?:Rechnungsdatum|Belegdatum|Ausstellungsdatum|Datum der Rechnung)\s*[:]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})/i,
    /(?:Datum)\s*[:]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})/i,
  ]);
  const dueDate = firstDate(flat, [
    /(?:Fällig(?:keit)?(?:sdatum)?(?:\s+am)?|Zahlbar bis|Zahlungsziel(?:\s*bis)?|Zahlung bis)\s*[:]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})/i,
  ]);
  const serviceDate = firstDate(flat, [
    /(?:Leistungsdatum|Lieferdatum|Leistungszeitraum(?:\s*bis)?|Leistung(?:s)?zeitraum)\s*[:]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})/i,
  ]);

  const grossAmount = firstAmount(flat, [
    /(?:Gesamtbetrag|Bruttobetrag|Rechnungsbetrag|Endbetrag|Zahlbetrag|Gesamtsumme|Brutto(?:summe)?|Total)\s*(?:EUR|€)?\s*[:]?\s*([\d.,]+)\s*(?:EUR|€)?/i,
    /([\d.,]+)\s*(?:EUR|€)\s*(?:Gesamtbetrag|Bruttobetrag|Rechnungsbetrag|Brutto)/i,
  ]);
  const netAmount = firstAmount(flat, [
    /(?:Nettobetrag|Netto(?:summe)?|Summe netto|Zwischensumme(?: netto)?|Netto)\s*(?:EUR|€)?\s*[:]?\s*([\d.,]+)\s*(?:EUR|€)?/i,
  ]);
  const taxAmount = firstAmount(flat, [
    /(?:MwSt\.?|USt\.?|Umsatzsteuer|Mehrwertsteuer|Steuerbetrag)\s*(?:\(?\s*\d{1,2}(?:[.,]\d+)?\s*%\s*\)?)?\s*(?:EUR|€)?\s*[:]?\s*([\d.,]+)\s*(?:EUR|€)?/i,
    /(?:zzgl\.?|enthaltene)\s*(?:MwSt\.?|USt\.?)\s*(?:\(?\s*\d{1,2}(?:[.,]\d+)?\s*%\s*\)?)?\s*[:]?\s*([\d.,]+)/i,
  ]);
  let taxRate = null;
  const rateMatch = flat.match(/(?:MwSt\.?|USt\.?|Umsatzsteuer|Mehrwertsteuer)\s*\(?\s*(\d{1,2}(?:[.,]\d+)?)\s*%/i) || flat.match(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:MwSt\.?|USt\.?|Umsatzsteuer)/i);
  if (rateMatch) taxRate = parseNumberLoose(rateMatch[1]);
  if (taxRate === null && /(?:steuerfrei|ohne\s+(?:MwSt|USt)|§\s*19|§19)/i.test(flat)) taxRate = 0;

  let gross = grossAmount;
  let net = netAmount;
  let tax = taxAmount;
  if (gross !== null && net === null && taxRate !== null && taxRate > 0) {
    net = Math.round((gross / (1 + taxRate / 100)) * 100) / 100;
    tax = Math.round((gross - net) * 100) / 100;
  } else if (gross !== null && net !== null && tax === null) {
    tax = Math.round((gross - net) * 100) / 100;
  } else if (gross === null && net !== null && tax !== null) {
    gross = Math.round((net + tax) * 100) / 100;
  } else if (gross === null && net !== null && taxRate !== null) {
    tax = Math.round(net * (taxRate / 100) * 100) / 100;
    gross = Math.round((net + tax) * 100) / 100;
  } else if (gross !== null && net === null && tax !== null) {
    net = Math.round((gross - tax) * 100) / 100;
  }
  if (taxRate === null && net !== null && tax !== null && net > 0) {
    taxRate = Math.round((tax / net) * 100 * 10) / 10;
  }

  const currency = /€|\bEUR\b/.test(flat) ? 'EUR' : /\bCHF\b/.test(flat) ? 'CHF' : /\bUSD\b/.test(flat) ? 'USD' : 'EUR';
  const documentType = /gutschrift|storno-?rechnung/i.test(flat) ? 'gutschrift' : 'rechnung';

  const values = [supplierName, invoiceNumber, invoiceDate, dueDate, gross, net, tax, taxRate].filter(
    (v) => v !== null && v !== undefined && v !== ''
  );
  const confidence = Math.round((values.length / 8) * 100) / 100;
  return {
    document_type: documentType,
    supplier_name: supplierName || null,
    invoice_number: invoiceNumber || null,
    invoice_date: invoiceDate,
    due_date: dueDate,
    service_date: serviceDate,
    net_amount: net,
    tax_amount: tax,
    gross_amount: gross,
    tax_rate: taxRate,
    currency,
    extraction_source: 'pdf-text',
    extraction_confidence: confidence,
    extraction_note:
      confidence >= 0.6
        ? `Automatisch aus dem PDF-Text erkannt (${values.length} von 8 Feldern).`
        : `Nur ${values.length} von 8 Feldern automatisch erkannt – bitte Angaben prüfen und ergänzen.`,
    matched_address_id: matchedAddressId,
  };
}

export async function extractPdfText(buffer) {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  });
  const pdf = await loadingTask.promise;
  try {
    const parts = [];
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      for (const item of content.items || []) {
        if (typeof item?.str === 'string') parts.push(item.str);
        if (item?.hasEOL) parts.push('\n');
        else parts.push(' ');
      }
      parts.push('\n');
    }
    return parts.join('');
  } finally {
    await pdf.destroy().catch(() => {});
  }
}

function aiConfig() {
  const apiKey = (process.env.AI_OCR_API_KEY || process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return null;
  const baseUrl = (process.env.AI_OCR_BASE_URL || process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = (process.env.AI_OCR_MODEL || process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
  return { apiKey, baseUrl, model };
}

async function callAiJson({ text = '', imageDataUrl = null, filename = '' }) {
  const cfg = aiConfig();
  if (!cfg) return null;
  const prompt = `Du analysierst ein deutsches Rechnungsdokument (${filename || 'Dokument'}). Antworte ausschließlich mit einem JSON-Objekt ohne Erklärung mit diesen Feldern:
{"supplier_name": string|null, "invoice_number": string|null, "invoice_date": "YYYY-MM-DD"|null, "due_date": "YYYY-MM-DD"|null, "service_date": "YYYY-MM-DD"|null, "net_amount": number|null, "tax_amount": number|null, "gross_amount": number|null, "tax_rate": number|null, "currency": string, "document_type": "rechnung"|"gutschrift"|"sonstiges"}
Beträge als Zahl mit Punkt als Dezimaltrennzeichen (z. B. 119.0). Wenn ein Wert nicht erkennbar ist, setze null.`;
  const userContent = imageDataUrl
    ? [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: imageDataUrl } },
      ]
    : `${prompt}\n\nDokumenttext:\n${String(text).slice(0, MAX_AI_TEXT)}`;
  let res;
  try {
    res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0,
        messages: [
          { role: 'system', content: 'Du bist ein präziser Extraktor für deutsche Buchhaltungsbelege. Gib nur gültiges JSON zurück.' },
          { role: 'user', content: userContent },
        ],
      }),
      signal: AbortSignal.timeout(35000),
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  let content = data?.choices?.[0]?.message?.content;
  if (Array.isArray(content)) content = content.map((c) => (typeof c === 'string' ? c : c?.text || '')).join('');
  if (typeof content !== 'string') return null;
  let cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) cleaned = cleaned.slice(start, end + 1);
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  return {
    supplier_name: parsed.supplier_name ? String(parsed.supplier_name).slice(0, 200) : null,
    invoice_number: parsed.invoice_number ? String(parsed.invoice_number).slice(0, 100) : null,
    invoice_date: parseDateLoose(parsed.invoice_date),
    due_date: parseDateLoose(parsed.due_date),
    service_date: parseDateLoose(parsed.service_date),
    net_amount: parseNumberLoose(parsed.net_amount),
    tax_amount: parseNumberLoose(parsed.tax_amount),
    gross_amount: parseNumberLoose(parsed.gross_amount),
    tax_rate: parseNumberLoose(parsed.tax_rate),
    currency: typeof parsed.currency === 'string' && parsed.currency.trim() ? parsed.currency.trim().toUpperCase().slice(0, 3) : 'EUR',
    document_type: ['rechnung', 'gutschrift', 'sonstiges'].includes(parsed.document_type) ? parsed.document_type : 'rechnung',
  };
}

function applyAiResult(base, ai, { source = 'ki' } = {}) {
  if (!ai) return base;
  const merged = { ...base };
  for (const transient of ['buyer_name', 'matched_address_id']) delete merged[transient];
  for (const key of [
    'supplier_name',
    'invoice_number',
    'invoice_date',
    'due_date',
    'service_date',
    'net_amount',
    'tax_amount',
    'gross_amount',
    'tax_rate',
    'currency',
    'document_type',
  ]) {
    if (ai[key] !== null && ai[key] !== undefined && ai[key] !== '') merged[key] = ai[key];
  }
  const filled = ['supplier_name', 'invoice_number', 'invoice_date', 'due_date', 'gross_amount', 'net_amount', 'tax_amount', 'tax_rate'].filter(
    (k) => merged[k] !== null && merged[k] !== undefined && merged[k] !== ''
  ).length;
  merged.extraction_source = source;
  merged.extraction_confidence = Math.round((filled / 8) * 100) / 100;
  merged.extraction_note = `KI-gestützt erkannt (${filled} von 8 Feldern) – bitte Angaben prüfen.`;
  return merged;
}

function matchProject(text, projects) {
  const flat = String(text || '').toLowerCase();
  if (!flat) return null;
  for (const p of projects) {
    const num = String(p.project_number || '').trim().toLowerCase();
    if (num.length >= 4 && flat.includes(num)) return p.id;
  }
  for (const p of projects) {
    const client = String(p.client || '').trim().toLowerCase();
    if (client.length >= 4 && flat.includes(client)) return p.id;
  }
  return null;
}

/**
 * Analysiert einen hochgeladenen Beleg (XML-E-Rechnung, PDF-Text, optional KI/OCR für Bilder oder Text).
 */
export async function analyzeInboxBuffer({ buffer, filename, mimeType, addresses = [], projects = [] }) {
  const base = {
    document_type: 'rechnung',
    supplier_name: null,
    invoice_number: null,
    invoice_date: null,
    due_date: null,
    service_date: null,
    net_amount: null,
    tax_amount: null,
    gross_amount: null,
    tax_rate: null,
    currency: 'EUR',
    extraction_source: null,
    extraction_confidence: 0,
    extraction_note: null,
    matched_address_id: null,
    matched_project_id: null,
  };
  const isXml = mimeType === 'application/xml' || mimeType === 'text/xml';
  const isPdf = mimeType === 'application/pdf';
  const isImage = ['image/jpeg', 'image/png', 'image/webp'].includes(mimeType);
  if (isXml) {
    const xmlText = buffer.toString('utf8');
    const xmlFields = extractEInvoiceFromXml(xmlText);
    if (xmlFields) {
      const merged = { ...base, ...xmlFields };
      merged.extraction_confidence = 1;
      merged.extraction_note = 'E-Rechnung (XML) automatisch ausgelesen.';
      if (merged.supplier_name) {
        const matched = addresses.find(
          (a) => String(a.name || '').trim().toLowerCase() === String(merged.supplier_name).trim().toLowerCase()
        );
        if (matched) merged.matched_address_id = matched.id;
      }
      if (merged.buyer_name) merged.matched_project_id = matchProject(merged.buyer_name, projects);
      delete merged.buyer_name;
      return merged;
    }
    const textFields = extractFromText(xmlText.replace(/<[^>]+>/g, ' '), { addresses });
    return { ...base, ...textFields, extraction_source: 'xml', extraction_note: 'XML-Inhalt gelesen – keine standardisierte E-Rechnung erkannt.' };
  }

  if (isPdf) {
    let text = '';
    let note = '';
    try {
      text = await extractPdfText(buffer);
    } catch {
      note = 'PDF-Text konnte nicht gelesen werden.';
    }
    let result = extractFromText(text, { addresses });
    result.extraction_note = [result.extraction_note, note].filter(Boolean).join(' ');
    // Optional KI-Unterstützung, wenn kein/zu wenig Text erkannt wurde
    if (aiConfig() && (result.extraction_confidence || 0) < 0.6) {
      const ai = await callAiJson({ text, filename });
      if (ai) {
        const before = { ...result };
        result = applyAiResult({ ...base, ...before }, ai, { source: 'pdf-text+ki' });
        if (!result.matched_address_id && before.matched_address_id) result.matched_address_id = before.matched_address_id;
        if (!result.supplier_name && before.supplier_name) result.supplier_name = before.supplier_name;
      }
    }
    if (aiConfig() && !result.supplier_name) {
      const ai = await callAiJson({ text, filename });
      if (ai) result = applyAiResult({ ...base, ...result }, ai, { source: 'ki' });
    }
    result.matched_project_id = matchProject(text, projects);
    return { ...base, ...result };
  }

  if (isImage) {
    if (!aiConfig()) {
      return {
        ...base,
        extraction_source: 'manuell',
        extraction_note: 'Für Bilder ist kein KI-/OCR-Dienst konfiguriert (AI_OCR_API_KEY). Bitte Felder manuell prüfen und ergänzen.',
      };
    }
    const dataUrl = `data:${mimeType};base64,${buffer.toString('base64')}`;
    const ai = await callAiJson({ imageDataUrl: dataUrl, filename });
    if (ai) {
      const result = applyAiResult({ ...base }, ai, { source: 'ki-ocr' });
      if (result.supplier_name) {
        const matched = addresses.find(
          (a) => String(a.name || '').trim().toLowerCase() === String(result.supplier_name).trim().toLowerCase()
        );
        if (matched) result.matched_address_id = matched.id;
      }
      return { ...base, ...result };
    }
    return {
      ...base,
      extraction_source: 'manuell',
      extraction_note: 'KI-/OCR-Dienst war nicht erreichbar – bitte Felder manuell prüfen und ergänzen.',
    };
  }

  return { ...base, extraction_source: 'manuell', extraction_note: 'Dateityp wird nicht automatisch ausgelesen.' };
}
