import { pool } from './db.js';
import { HttpError, clean } from './utils.js';

export const DEFAULT_LEXWARE_BASE_URL = 'https://api.lexware.io';

export const ACCOUNTING_SETTINGS_COLUMNS = `
  id, company_name, company_street, company_zip, company_city, company_country,
  company_email, company_phone, company_website, company_vat_id, company_tax_number,
  company_iban, company_bic, company_bank,
  lexware_api_key, lexware_base_url, lexware_last_test_at, lexware_last_test_ok,
  lexware_last_test_message, updated_at
`;

export async function getAccountingSettings(db = pool) {
  const { rows } = await db.query(`SELECT ${ACCOUNTING_SETTINGS_COLUMNS} FROM accounting_settings WHERE id = 1`);
  return rows[0] || null;
}

export function lexwareConfig(row = {}) {
  const dbKey = clean(row.lexware_api_key);
  const envKey = clean(process.env.LEXWARE_API_KEY);
  const apiKey = dbKey || envKey;
  const dbBase = clean(row.lexware_base_url);
  const envBase = clean(process.env.LEXWARE_BASE_URL);
  const baseUrl = (dbBase || envBase || DEFAULT_LEXWARE_BASE_URL).replace(/\/+$/, '');
  return {
    apiKey,
    baseUrl,
    configured: Boolean(apiKey),
    keySource: dbKey ? 'settings' : envKey ? 'env' : null,
    keyLast4: apiKey ? apiKey.slice(-4) : null,
  };
}

export function publicAccountingSettings(row) {
  const cfg = lexwareConfig(row);
  return {
    company: {
      name: row?.company_name || '',
      street: row?.company_street || '',
      zip: row?.company_zip || '',
      city: row?.company_city || '',
      country: row?.company_country || 'DE',
      email: row?.company_email || '',
      phone: row?.company_phone || '',
      website: row?.company_website || '',
      vat_id: row?.company_vat_id || '',
      tax_number: row?.company_tax_number || '',
      iban: row?.company_iban || '',
      bic: row?.company_bic || '',
      bank: row?.company_bank || '',
    },
    lexware: {
      configured: cfg.configured,
      base_url: cfg.baseUrl,
      key_source: cfg.keySource,
      key_last4: cfg.keyLast4,
      last_test_at: row?.lexware_last_test_at || null,
      last_test_ok: row?.lexware_last_test_ok ?? null,
      last_test_message: row?.lexware_last_test_message || null,
    },
    updated_at: row?.updated_at || null,
  };
}

function errorMessageFromBody(json, text) {
  if (json) {
    if (typeof json.message === 'string' && json.message.trim()) return json.message.trim();
    if (typeof json.error_description === 'string') return json.error_description;
    if (typeof json.error === 'string') return json.error;
    if (Array.isArray(json.errors) && json.errors.length) {
      return json.errors
        .map((e) => (typeof e === 'string' ? e : e?.message || e?.detail || JSON.stringify(e)))
        .join('; ');
    }
  }
  const t = clean(text);
  return t ? t.slice(0, 500) : '';
}

/**
 * Ruft die Lexware-Office-API auf. Liefert Status, Header, Buffer, Text und geparstes JSON.
 * Optional können bestimmte Fehlerstatus (z. B. 404) als Antwort zugelassen werden.
 */
export async function lexwareFetch(
  settingsRow,
  path,
  { method = 'GET', body, headers = {}, allowStatus = [], timeoutMs = 25000 } = {}
) {
  const cfg = lexwareConfig(settingsRow);
  if (!cfg.configured) {
    throw new HttpError(400, 'Lexware Office ist nicht verbunden. Bitte zuerst den API-Schlüssel hinterlegen.');
  }
  const url = `${cfg.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const requestHeaders = {
    Authorization: `Bearer ${cfg.apiKey}`,
    Accept: 'application/json',
    ...headers,
  };
  let requestBody;
  if (body !== undefined && body !== null) {
    if (isForm) {
      requestBody = body;
    } else if (typeof body === 'string' || Buffer.isBuffer(body)) {
      requestBody = body;
    } else {
      requestHeaders['Content-Type'] = 'application/json';
      requestBody = JSON.stringify(body);
    }
  }

  let res;
  try {
    res = await fetch(url, {
      method,
      headers: requestHeaders,
      body: requestBody,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const reason = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'Zeitüberschreitung' : err?.message || 'Netzwerkfehler';
    throw new HttpError(502, `Lexware Office ist nicht erreichbar (${reason}).`);
  }

  const buffer = Buffer.from(await res.arrayBuffer());
  const text = buffer.toString('utf8');
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }

  if (!res.ok && !allowStatus.includes(res.status)) {
    const detail = errorMessageFromBody(json, text);
    if (res.status === 401) {
      throw new HttpError(400, 'Lexware Office: API-Schlüssel ungültig oder abgelaufen.');
    }
    if (res.status === 403) {
      throw new HttpError(400, 'Lexware Office: Keine Berechtigung für diese Aktion (API-Schlüssel prüfen).');
    }
    if (res.status === 404) {
      throw new HttpError(404, `Lexware Office: Eintrag nicht gefunden${detail ? ` (${detail})` : ''}.`);
    }
    if (res.status === 406 || res.status === 409 || res.status === 422 || res.status === 400) {
      throw new HttpError(400, `Lexware Office: ${detail || 'Die Anfrage wurde abgelehnt.'}`);
    }
    throw new HttpError(502, `Lexware Office: Fehler ${res.status}${detail ? ` – ${detail}` : ''}`);
  }

  return { status: res.status, ok: res.ok, headers: res.headers, buffer, text, json };
}

export function contactRoleForAddressType(type) {
  return type === 'lieferant' ? 'vendor' : 'customer';
}

export function buildLexwareContactPayload(address, role) {
  const name = clean(address.name) || 'Unbekannt';
  const noteParts = [
    clean(address.contact_name) ? `Ansprechpartner: ${clean(address.contact_name)}` : '',
    clean(address.phone) ? `Telefon: ${clean(address.phone)}` : '',
    clean(address.mobile) ? `Mobil: ${clean(address.mobile)}` : '',
    clean(address.email) ? `E-Mail: ${clean(address.email)}` : '',
    clean(address.website) ? `Web: ${clean(address.website)}` : '',
    clean(address.note) ? `Notiz: ${clean(address.note)}` : '',
  ].filter(Boolean);
  const company = {
    name,
    countryCode: 'DE',
  };
  if (clean(address.street)) company.street = clean(address.street);
  if (clean(address.zip)) company.zip = clean(address.zip);
  if (clean(address.city)) company.city = clean(address.city);
  return {
    version: 0,
    roles: { [role]: {} },
    company,
    note: noteParts.join('\n').slice(0, 2000) || undefined,
  };
}

// Adresse als Kontakt in Lexware Office anlegen/aktualisieren und Verknüpfung in Galamanager speichern.
export async function syncAddressContact(address, settingsRow) {
  const role = contactRoleForAddressType(address.type);
  const payload = buildLexwareContactPayload(address, role);
  let contactId = address.lexware_contact_id || null;

  if (contactId) {
    const existingRes = await lexwareFetch(settingsRow, `/v1/contacts/${encodeURIComponent(contactId)}`, {
      allowStatus: [404],
    });
    if (existingRes.status !== 404 && existingRes.json) {
      const existing = existingRes.json;
      const updatePayload = {
        version: existing.version ?? address.lexware_version ?? 0,
        roles: existing.roles && Object.keys(existing.roles).length ? existing.roles : payload.roles,
        company: { ...(existing.company || {}), ...payload.company },
        ...(payload.note ? { note: payload.note } : {}),
      };
      const updated = await lexwareFetch(settingsRow, `/v1/contacts/${encodeURIComponent(contactId)}`, {
        method: 'PUT',
        body: updatePayload,
      });
      await pool.query(
        `UPDATE addresses SET lexware_contact_id = $1, lexware_version = $2, lexware_synced_at = now() WHERE id = $3`,
        [contactId, updated.json?.version ?? existing.version ?? null, address.id]
      );
      return { action: 'updated', contact_id: contactId };
    }
    // In Lexware nicht mehr vorhanden → neu anlegen
    contactId = null;
  }

  const created = await lexwareFetch(settingsRow, '/v1/contacts', { method: 'POST', body: payload });
  contactId = created.json?.id || null;
  if (!contactId) throw new HttpError(502, 'Lexware Office hat keine Kontakt-ID zurückgegeben.');
  await pool.query(
    `UPDATE addresses SET lexware_contact_id = $1, lexware_version = $2, lexware_synced_at = now() WHERE id = $3`,
    [contactId, created.json?.version ?? 1, address.id]
  );
  return { action: 'created', contact_id: contactId };
}

// Lexware-Kontakt für einen Rechnungsempfänger anlegen (ohne bestehende Adressverknüpfung)
export async function createLexwareContactForInvoice(invoice, settingsRow) {
  const role = 'customer';
  const snapshot = {
    type: 'kunde',
    name: invoice.recipient_name,
    contact_name: invoice.recipient_contact,
    street: invoice.recipient_street,
    zip: invoice.recipient_zip,
    city: invoice.recipient_city,
    email: invoice.recipient_email,
  };
  const payload = buildLexwareContactPayload(snapshot, role);
  const created = await lexwareFetch(settingsRow, '/v1/contacts', { method: 'POST', body: payload });
  const contactId = created.json?.id || null;
  if (!contactId) throw new HttpError(502, 'Lexware Office hat keine Kontakt-ID zurückgegeben.');
  if (invoice.address_id) {
    await pool.query(
      `UPDATE addresses SET lexware_contact_id = $1, lexware_version = $2, lexware_synced_at = now() WHERE id = $3 AND lexware_contact_id IS NULL`,
      [contactId, created.json?.version ?? 1, invoice.address_id]
    );
  }
  return contactId;
}

export function buildLexwareInvoicePayload(invoice, items, contactId) {
  const issueDate = invoice.issue_date;
  const serviceDate = invoice.service_date || issueDate;
  const toIsoDateTime = (date) => `${date}T00:00:00.000+01:00`;
  const lineItems = items.map((it) => ({
    type: 'custom',
    name: it.description,
    quantity: Number(it.quantity),
    unitName: it.unit || 'Stück',
    unitPrice: {
      currency: invoice.currency || 'EUR',
      netAmount: Number(it.unit_price),
      taxRatePercentage: Number(invoice.tax_rate),
    },
    discountPercentage: 0,
  }));
  const payload = {
    archived: false,
    voucherDate: toIsoDateTime(issueDate),
    address: { contactId },
    lineItems,
    totalPrice: { currency: invoice.currency || 'EUR' },
    taxConditions: { taxType: 'net' },
    paymentConditions: {
      paymentTermDuration: Number(invoice.payment_term_days) || 0,
      paymentTermLabel: `Zahlbar innerhalb von ${Number(invoice.payment_term_days) || 0} Tagen`,
    },
    shippingConditions: {
      shippingDate: toIsoDateTime(serviceDate),
      shippingType: 'delivery',
    },
    title: invoice.title || 'Rechnung',
    introduction: invoice.introduction || '',
    remark: invoice.remark || '',
  };
  if (invoice.e_invoice_format === 'xrechnung') {
    payload.xRechnung = { buyerReference: clean(invoice.buyer_reference) || invoice.invoice_number };
  }
  return payload;
}

export async function uploadInboxDocumentToLexware(doc, settingsRow) {
  const allowed = ['application/pdf', 'image/jpeg', 'image/png', 'application/xml', 'text/xml'];
  if (!allowed.includes(doc.mime_type)) {
    throw new HttpError(400, 'Lexware Office akzeptiert für Belege nur PDF, JPG, PNG oder XML.');
  }
  if (Buffer.byteLength(doc.data) > 5 * 1024 * 1024) {
    throw new HttpError(400, 'Für die Übertragung an Lexware Office darf der Beleg höchstens 5 MB groß sein.');
  }
  const form = new FormData();
  const blob = new Blob([doc.data], { type: doc.mime_type === 'text/xml' ? 'application/xml' : doc.mime_type });
  form.append('file', blob, doc.filename || 'beleg.pdf');
  form.append('type', 'voucher');
  const res = await lexwareFetch(settingsRow, '/v1/files', { method: 'POST', body: form });
  const fileId = res.json?.id || null;
  const voucherId = res.json?.voucherId || null;
  if (!fileId && !voucherId) throw new HttpError(502, 'Lexware Office hat keine Beleg-ID zurückgegeben.');
  return { file_id: fileId, voucher_id: voucherId };
}
