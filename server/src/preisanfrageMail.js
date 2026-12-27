import { buildGaebXml } from './gaebExport.js';
import {
  generatePreisanfragePdfBuffer,
  preisanfrageEmailSubject,
  preisanfrageEmailText,
  preisanfragePdfFilename,
} from './preisanfragePdf.js';

// Preisanfrage als GAEB-DA-XML (X83, Angebotsaufforderung ohne Preise) mit den ausgewählten Positionen.
// Die Positions-Momentaufnahme enthält den ursprünglichen Titelpfad, damit die OZ-/Titelstruktur erhalten bleibt.
export function buildPreisanfrageGaebXml(kalkulation, preisanfrage) {
  const roots = [];
  const byKey = new Map();

  for (const pos of preisanfrage.positions || []) {
    let path = Array.isArray(pos.title_path) ? pos.title_path.filter(Boolean) : [];
    if (path.length === 0) {
      path = [{ title_no: null, name: preisanfrage.title || 'Preisanfrage', kind: 'titel' }];
    }
    let parentKey = '';
    let siblings = roots;
    let node = null;
    for (let i = 0; i < path.length; i++) {
      const seg = path[i] || {};
      const key = `${parentKey}/${seg.title_no || ''}|${seg.name || i}`;
      node = byKey.get(key);
      if (!node) {
        node = {
          title_no: seg.title_no || null,
          name: seg.name || (i === 0 ? 'Preisanfrage' : 'Titel'),
          kind: seg.kind || (i === 0 ? 'titel' : 'untertitel'),
          items: [],
          children: [],
        };
        byKey.set(key, node);
        siblings.push(node);
      }
      parentKey = key;
      siblings = node.children;
    }
    node.items.push({
      position_no: pos.position_no || null,
      short_text: pos.short_text || null,
      description: pos.description || pos.short_text || '',
      quantity: Number(pos.quantity) || 0,
      unit: pos.unit || '',
      unit_price: null,
      total_price: null,
      position_type: ['normal', 'bedarf', 'wahl', 'zulage'].includes(pos.position_type)
        ? pos.position_type
        : 'normal',
    });
  }

  return buildGaebXml({ kalkulation, titles: roots, format: 'x83' });
}

export function preisanfrageGaebFilename(kalkulation, preisanfrage) {
  const num = String(kalkulation?.kalkulation_number || 'LV').replace(/[^A-Za-z0-9_-]/g, '_');
  return `Preisanfrage_${String(preisanfrage?.id || '').replace(/[^A-Za-z0-9_-]/g, '') || 'LV'}_${num}.x83`;
}

export async function buildPreisanfrageMailBundle({ kalkulation, preisanfrage, supplier }) {
  const pdfBuffer = await generatePreisanfragePdfBuffer({ kalkulation, preisanfrage, supplier });
  const gaebXml = buildPreisanfrageGaebXml(kalkulation, preisanfrage);
  return {
    subject: preisanfrageEmailSubject(kalkulation, preisanfrage),
    text: preisanfrageEmailText(kalkulation, preisanfrage, supplier),
    attachments: [
      {
        filename: preisanfragePdfFilename(preisanfrage, supplier),
        content: pdfBuffer,
        contentType: 'application/pdf',
      },
      {
        filename: preisanfrageGaebFilename(kalkulation, preisanfrage),
        content: Buffer.from(gaebXml, 'utf8'),
        contentType: 'application/xml',
      },
    ],
  };
}

function wrapBase64(buf, width = 76) {
  const b64 = Buffer.isBuffer(buf) ? buf.toString('base64') : Buffer.from(String(buf), 'utf8').toString('base64');
  const lines = [];
  for (let i = 0; i < b64.length; i += width) lines.push(b64.slice(i, i + width));
  return lines.join('\r\n');
}

function encodeWord(value) {
  const s = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  if (!s) return '';
  // Nur ASCII ohne Sonderzeichen direkt; sonst RFC-2047 UTF-8 Base64
  if (/^[\x20-\x7E]*$/.test(s) && !s.includes('=?')) return s;
  return `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`;
}

function sanitizeHeaderValue(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

function quoteFilename(filename) {
  return String(filename || 'datei.bin').replace(/["\r\n\\]/g, '_');
}

// Erzeugt eine vollständige E-Mail-Entwurfsdatei (.eml) mit Text, PDF- und GAEB-Anhang.
// X-Unsent kennzeichnet die Nachricht als Entwurf (z. B. Outlook/Thunderbird öffnen sie zum Senden).
export function buildPreisanfrageEml({ toName, toEmail, subject, text, attachments }) {
  const boundary = `----=_Galamanager_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
  const lines = [];
  lines.push(`To: ${toName ? `${encodeWord(toName)} ` : ''}<${sanitizeHeaderValue(toEmail)}>`);
  lines.push(`Subject: ${encodeWord(subject)}`);
  lines.push(`Date: ${new Date().toUTCString()}`);
  lines.push(`Message-ID: <preisanfrage-${Date.now()}-${Math.random().toString(36).slice(2)}@galamanager.local>`);
  lines.push('X-Unsent: 1');
  lines.push('MIME-Version: 1.0');
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  lines.push('');
  lines.push('This is a multi-part message in MIME format.');
  lines.push(`--${boundary}`);
  lines.push('Content-Type: text/plain; charset=UTF-8');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(wrapBase64(text));
  for (const att of attachments || []) {
    const filename = quoteFilename(att.filename);
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: ${att.contentType || 'application/octet-stream'}; name="${filename}"`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-Disposition: attachment; filename="${filename}"`);
    lines.push('');
    lines.push(wrapBase64(att.content));
  }
  lines.push(`--${boundary}--`);
  lines.push('');
  return lines.join('\r\n');
}
