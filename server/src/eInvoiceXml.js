import { HttpError, clean } from './utils.js';

const UNIT_CODES = {
  stück: 'C62',
  stueck: 'C62',
  stk: 'C62',
  c62: 'C62',
  'm²': 'MTK',
  m2: 'MTK',
  'm³': 'MTQ',
  m3: 'MTQ',
  lfm: 'MTR',
  m: 'MTR',
  kg: 'KGM',
  t: 'TNE',
  l: 'LTR',
  ltr: 'LTR',
  h: 'HUR',
  std: 'HUR',
  stunde: 'HUR',
  stunden: 'HUR',
  sack: 'C62',
  palette: 'C62',
  pauschale: 'C62',
  ps: 'C62',
};

export function unitCodeFor(unit) {
  const key = (clean(unit) || '').toLowerCase();
  return UNIT_CODES[key] || 'C62';
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function money(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toFixed(2) : '0.00';
}

function qty(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  return String(Math.round(v * 1000) / 1000);
}

/**
 * Erzeugt eine E-Rechnung im XRechnung-3.0.1-UBL-Format (EN 16931).
 * Hinweis: Die XML-Struktur folgt der XRechnung/UBL-Spezifikation; die finalen
 * Stammdaten (Steuernummer/USt-IdNr., Bankverbindung) kommen aus den Buchhaltungs-Einstellungen.
 */
export function buildXRechnungXml({ invoice, items, company }) {
  const sellerName = clean(company?.name);
  const sellerStreet = clean(company?.street);
  const sellerZip = clean(company?.zip);
  const sellerCity = clean(company?.city);
  const sellerCountry = clean(company?.country) || 'DE';
  const sellerVat = clean(company?.vat_id);
  const sellerTax = clean(company?.tax_number);
  if (!sellerName || !sellerStreet || !sellerZip || !sellerCity) {
    throw new HttpError(400, 'Bitte zuerst die Rechnungssteller-Daten (Name, Straße, PLZ, Ort) unter Buchhaltung → Lexware Office hinterlegen.');
  }
  if (!sellerVat && !sellerTax) {
    throw new HttpError(400, 'Für die E-Rechnung (XRechnung) braucht der Rechnungssteller eine USt-IdNr. oder Steuernummer (Buchhaltung → Lexware Office).');
  }
  const buyerName = clean(invoice.recipient_name);
  const buyerStreet = clean(invoice.recipient_street);
  const buyerZip = clean(invoice.recipient_zip);
  const buyerCity = clean(invoice.recipient_city);
  const buyerCountry = clean(invoice.recipient_country) || 'DE';
  if (!buyerName || !buyerStreet || !buyerZip || !buyerCity) {
    throw new HttpError(400, 'Für die E-Rechnung sind Name, Straße, PLZ und Ort des Rechnungsempfängers erforderlich.');
  }
  if (!items || items.length === 0) {
    throw new HttpError(400, 'Die Rechnung enthält keine Positionen.');
  }

  const currency = clean(invoice.currency) || 'EUR';
  const taxRate = Number(invoice.tax_rate) || 0;
  const taxCategory = taxRate === 0 ? 'Z' : 'S';
  const net = money(invoice.net_total);
  const tax = money(invoice.tax_total);
  const gross = money(invoice.gross_total);
  const taxSchemeId = sellerVat ? 'VAT' : 'FC';
  const sellerTaxId = sellerVat || sellerTax;
  const buyerReference = clean(invoice.buyer_reference) || invoice.invoice_number;

  const linesXml = items
    .map((it, idx) => {
      const lineNet = Number(it.total_net);
      const unitPrice = Number(it.unit_price);
      return `  <cac:InvoiceLine>
    <cbc:ID>${esc(`${invoice.invoice_number}-${idx + 1}`)}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${unitCodeFor(it.unit)}">${qty(it.quantity)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${esc(currency)}">${money(lineNet)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${esc((clean(it.description) || '').slice(0, 100))}</cbc:Name>
      ${(clean(it.description) || '').length > 100 ? `<cbc:Description>${esc(it.description)}</cbc:Description>` : ''}
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${taxCategory}</cbc:ID>
        <cbc:Percent>${qty(taxRate)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${esc(currency)}">${money(unitPrice)}</cbc:PriceAmount>
      <cbc:BaseQuantity unitCode="${unitCodeFor(it.unit)}">1</cbc:BaseQuantity>
    </cac:Price>
  </cac:InvoiceLine>`;
    })
    .join('\n');

  const paymentMeans = clean(company?.iban)
    ? `  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount>
      <cbc:ID>${esc(company.iban)}</cbc:ID>
      ${clean(company?.bic) ? `<cac:FinancialInstitutionBranch><cbc:ID>${esc(company.bic)}</cbc:ID></cac:FinancialInstitutionBranch>` : ''}
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>`
    : '';
  const dueDateXml = invoice.due_date ? `  <cbc:DueDate>${esc(invoice.due_date)}</cbc:DueDate>\n` : '';
  const periodXml =
    invoice.service_date && invoice.issue_date
      ? `  <cac:InvoicePeriod>\n    <cbc:StartDate>${esc(invoice.issue_date)}</cbc:StartDate>\n    <cbc:EndDate>${esc(invoice.service_date)}</cbc:EndDate>\n  </cac:InvoicePeriod>\n`
      : '';
  const buyerContact =
    clean(invoice.recipient_contact) || clean(invoice.recipient_email)
      ? `    <cac:Contact>\n${clean(invoice.recipient_contact) ? `      <cbc:Name>${esc(invoice.recipient_contact)}</cbc:Name>\n` : ''}${clean(invoice.recipient_email) ? `      <cbc:ElectronicMail>${esc(invoice.recipient_email)}</cbc:ElectronicMail>\n` : ''}    </cac:Contact>\n`
      : '';
  const sellerContact =
    clean(company?.email) || clean(company?.phone)
      ? `    <cac:Contact>\n${clean(company?.phone) ? `      <cbc:Telephone>${esc(company.phone)}</cbc:Telephone>\n` : ''}${clean(company?.email) ? `      <cbc:ElectronicMail>${esc(company.email)}</cbc:ElectronicMail>\n` : ''}    </cac:Contact>\n`
      : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
             xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
             xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kost:3.0.1</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>${esc(invoice.invoice_number)}</cbc:ID>
  <cbc:IssueDate>${esc(invoice.issue_date)}</cbc:IssueDate>
${dueDateXml}  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${esc(currency)}</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>${esc(buyerReference)}</cbc:BuyerReference>
${clean(invoice.remark) ? `  <cbc:Note>${esc(invoice.remark)}</cbc:Note>\n` : ''}${periodXml}  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>${esc(sellerName)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${esc(sellerStreet)}</cbc:StreetName>
        <cbc:CityName>${esc(sellerCity)}</cbc:CityName>
        <cbc:PostalZone>${esc(sellerZip)}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${esc(sellerCountry)}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${esc(sellerTaxId)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>${taxSchemeId}</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${esc(sellerName)}</cbc:RegistrationName>
        ${clean(company?.website) ? `<cbc:CompanyLegalForm>${esc(company.website)}</cbc:CompanyLegalForm>` : ''}
      </cac:PartyLegalEntity>
${sellerContact}    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>${esc(buyerName)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${esc(buyerStreet)}</cbc:StreetName>
        <cbc:CityName>${esc(buyerCity)}</cbc:CityName>
        <cbc:PostalZone>${esc(buyerZip)}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${esc(buyerCountry)}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>${esc(buyerName)}</cbc:RegistrationName>
      </cac:PartyLegalEntity>
${buyerContact}    </cac:Party>
  </cac:AccountingCustomerParty>
${paymentMeans ? `${paymentMeans}\n` : ''}  <cac:PaymentTerms>
    <cbc:Note>Zahlbar innerhalb von ${Number(invoice.payment_term_days) || 0} Tagen${invoice.due_date ? ` bis ${esc(invoice.due_date)}` : ''}</cbc:Note>
  </cac:PaymentTerms>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${esc(currency)}">${tax}</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${esc(currency)}">${net}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${esc(currency)}">${tax}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${taxCategory}</cbc:ID>
        <cbc:Percent>${qty(taxRate)}</cbc:Percent>
        ${taxRate === 0 ? '<cbc:TaxExemptionReason>Steuerbefreit bzw. 0 % Umsatzsteuer</cbc:TaxExemptionReason>' : ''}
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${esc(currency)}">${net}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${esc(currency)}">${net}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${esc(currency)}">${gross}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${esc(currency)}">${gross}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${linesXml}
</ubl:Invoice>
`;
}

export function xrechnungFilename(invoice) {
  const safe = String(invoice?.invoice_number || 'Rechnung').replace(/[^A-Za-z0-9._-]+/g, '_');
  return `Rechnung_${safe}_xrechnung.xml`;
}
