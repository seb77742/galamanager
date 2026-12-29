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

// --- Übergabe des Projekt-Leistungsverzeichnisses an Lexware Office (Rechnungsentwurf) ---

// Permanent-Link zum Bearbeiten eines Lexware-Rechnungsentwurfs (Lexware Office Deeplink)
export function lexwareInvoiceEditUrl(invoiceId) {
  return invoiceId ? `https://app.lexware.de/permalink/invoices/edit/${encodeURIComponent(invoiceId)}` : null;
}

// Datum (YYYY-MM-DD) als Mitternacht in der Zeitzone Europe/Berlin (RFC-3339-Format für Lexware)
export function lexwareMidnightIso(dateStr) {
  let offset = '+01:00';
  try {
    const noon = new Date(`${dateStr}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Berlin',
      timeZoneName: 'longOffset',
    }).formatToParts(noon);
    const tz = parts.find((p) => p.type === 'timeZoneName')?.value || '';
    const m = /GMT([+-]\d{2}:\d{2})/.exec(tz);
    if (m) offset = m[1];
  } catch {
    offset = '+01:00';
  }
  return `${dateStr}T00:00:00.000${offset}`;
}

function truncateLexwareText(value, max) {
  const s = String(value ?? '').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1).trimEnd()}…`;
}

function singleLineText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

const LV_KIND_TEXT = { los: 'Los', titel: 'Titel', untertitel: 'Untertitel' };

// Gliederungsebene (Los / Titel / Untertitel) als informative Textzeile im Rechnungsentwurf
export function lexwareLvTitleLine(node) {
  const kind = LV_KIND_TEXT[node?.kind] || 'Titel';
  const name = [kind, clean(node?.title_no), clean(node?.name)].filter(Boolean).join(' ');
  return { type: 'text', name: truncateLexwareText(singleLineText(name), 255) };
}

// LV-Position als benutzerdefinierte Rechnungsposition (OZ + Kurztext als Name, Langtext als Beschreibung)
export function lexwareLvItemLine(item, { index = 0, currency = 'EUR', taxRate = 19 } = {}) {
  const descriptionRaw = String(item?.description ?? '').trim();
  const firstLine = singleLineText(descriptionRaw.split(/\r?\n/)[0] || '');
  const shortText = singleLineText(clean(item?.short_text) || firstLine || 'Leistung');
  const positionNo = clean(item?.position_no) || String(index + 1).padStart(2, '0');
  const cur = (clean(currency) || 'EUR').toUpperCase().slice(0, 3);
  const line = {
    type: 'custom',
    name: truncateLexwareText(singleLineText(`${positionNo} ${shortText}`), 255),
    quantity: Math.round(Number(item?.quantity || 0) * 10000) / 10000,
    unitName: truncateLexwareText(singleLineText(clean(item?.unit) || 'Stück'), 30),
    unitPrice: {
      currency: cur,
      netAmount: Math.round(Number(item?.unit_price || 0) * 10000) / 10000,
      taxRatePercentage: Number(taxRate) || 0,
    },
    discountPercentage: 0,
  };
  if (descriptionRaw) {
    const desc = truncateLexwareText(descriptionRaw, 2000);
    if (desc && desc !== shortText) line.description = desc;
  }
  return line;
}

// Request-Body für POST /v1/invoices (Entwurf; Nummerierung und Finalisierung erfolgen in Lexware Office)
export function buildLexwareLvInvoicePayload({
  issueDate,
  serviceDate = null,
  paymentTermDays = 14,
  currency = 'EUR',
  address,
  lineItems,
  title = 'Rechnung',
  introduction = '',
  remark = '',
}) {
  const days = Number.isInteger(Number(paymentTermDays)) && Number(paymentTermDays) >= 0 ? Number(paymentTermDays) : 0;
  const cur = (clean(currency) || 'EUR').toUpperCase().slice(0, 3);
  const payload = {
    archived: false,
    voucherDate: lexwareMidnightIso(issueDate),
    address,
    lineItems,
    totalPrice: { currency: cur },
    taxConditions: { taxType: 'net' },
    paymentConditions: {
      paymentTermDuration: days,
      paymentTermLabel: `Zahlbar innerhalb von ${days} Tagen`,
    },
    shippingConditions: {
      shippingDate: lexwareMidnightIso(serviceDate || issueDate),
      shippingType: 'service',
    },
    title: truncateLexwareText(singleLineText(clean(title) || 'Rechnung'), 25),
  };
  const intro = clean(introduction);
  if (intro) payload.introduction = truncateLexwareText(intro, 2000);
  const rem = clean(remark);
  if (rem) payload.remark = truncateLexwareText(rem, 2000);
  return payload;
}
