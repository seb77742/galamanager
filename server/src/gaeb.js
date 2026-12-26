import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { HttpError, clean, round2 } from './utils.js';

// GAEB-DA-XML-Parser für Leistungsverzeichnisse (X83, X84, X86, X87, X89 …)
// Unterstützt die gängigen DA-XML-Versionen (Namespace wird ignoriert) mit
// verschachtelten Titeln (BoQCtgy) und Positionen (Itemlist/Item).

const MAX_TITLES = 1000;
const MAX_ITEMS = 20000;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  textNodeName: '#text',
  parseTagValue: false,
  trimValues: true,
  ignoreDeclaration: true,
  ignorePiTags: true,
});

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

// Text innerhalb eines Absatzes/Inline-Elements (span, b, i, br …)
function inlineText(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(inlineText).join('');
  if (typeof node !== 'object') return '';

  let out = '';
  if (node['#text'] !== undefined) out += String(node['#text']);
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('@_') || key === '#text') continue;
    if (key === 'br') {
      out += '\n';
      continue;
    }
    const part = inlineText(value);
    if (!part) continue;
    if (out && !/[\s\n]$/.test(out) && !/^[\s.,;:!?)\]]/.test(part)) out += ' ';
    out += part;
  }
  return out;
}

// Zerlegt einen Textblock in Absätze (ein Eintrag je <p>)
function textBlocks(node) {
  if (node === null || node === undefined) return [];
  if (typeof node === 'string' || typeof node === 'number') {
    const s = String(node);
    return s.trim() === '' ? [] : [s];
  }
  if (Array.isArray(node)) return node.flatMap(textBlocks);
  if (typeof node !== 'object') return [];

  const blocks = [];
  if (node.p !== undefined) {
    for (const p of asArray(node.p)) {
      const t = inlineText(p).trim();
      if (t) blocks.push(t);
    }
  } else if (node['#text'] !== undefined) {
    const t = String(node['#text']).trim();
    if (t) blocks.push(t);
  }
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('@_') || key === '#text' || key === 'p') continue;
    blocks.push(...textBlocks(value));
  }
  return blocks;
}

function blockText(node) {
  return textBlocks(node)
    .map((s) => s.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function rawValue(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(rawValue).filter(Boolean).join(' ');
  if (typeof node === 'object') {
    if (node['#text'] !== undefined) return String(node['#text']);
    return inlineText(node);
  }
  return '';
}

// Zahl aus GAEB lesen (englische Punkt-Dezimalzahlen, zur Sicherheit auch deutsche Kommas)
function parseGaebNumber(value) {
  let s = String(value ?? '')
    .trim()
    .replace(/\s/g, '')
    .replace(/[^\d.,+-]/g, '');
  if (!s) return null;
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (s.includes(',')) {
    const parts = s.split(',');
    s = parts.length === 2 ? `${parts[0]}.${parts[1]}` : s.replace(/,/g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function extractDescription(desc) {
  if (!desc) return '';
  if (typeof desc === 'string') return blockText(desc);
  const complete = desc.CompleteText || desc;
  let text = blockText(complete?.DetailTxt);
  if (!text) text = blockText(complete?.OutlineText);
  if (!text) text = blockText(complete);
  if (!text) text = blockText(desc);
  return text;
}

function extractLabel(category) {
  for (const candidate of [category?.LblTx, category?.BoQCtgyLbl, category?.Label]) {
    if (!candidate) continue;
    const text = textBlocks(candidate)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .join(' ')
      .trim();
    if (text) return text;
  }
  return '';
}

// Datei-Bytes dekodieren (GAEB-XML ist meist UTF-8, teils ISO-8859-1/Windows-1252)
export function decodeGaebBuffer(buf) {
  const head = buf.subarray(0, 300).toString('latin1');
  const m = /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head);
  const enc = (m?.[1] || 'utf-8').toLowerCase();
  let content;
  if (/^(iso-8859-1|latin-?1|windows-1252|cp1252)$/.test(enc)) {
    try {
      content = new TextDecoder('windows-1252').decode(buf);
    } catch {
      content = buf.toString('latin1');
    }
  } else {
    content = buf.toString('utf8');
  }
  return content.replace(/^\uFEFF/, '');
}

export function parseGaebContent(xml) {
  const text = String(xml || '').replace(/^\uFEFF/, '').trim();
  if (!text) throw new HttpError(400, 'Die Datei ist leer.');
  if (!text.startsWith('<')) {
    throw new HttpError(
      400,
      'Bitte eine GAEB-DA-XML-Datei (.x83, .x84, .x86 …) importieren. Das alte GAEB-Textformat (.d83/.d84) wird nicht unterstützt.'
    );
  }
  const valid = XMLValidator.validate(text);
  if (valid !== true) {
    throw new HttpError(400, 'Die Datei ist keine gültige XML-Datei (GAEB-DA-XML erwartet).');
  }
  let parsed;
  try {
    parsed = parser.parse(text);
  } catch {
    throw new HttpError(400, 'Die GAEB-Datei konnte nicht gelesen werden.');
  }
  const gaeb = parsed?.GAEB;
  if (!gaeb) throw new HttpError(400, 'Die Datei enthält keine GAEB-Daten (GAEB-DA-XML erwartet).');

  const titles = [];
  let itemCount = 0;

  function parseItemNode(node, parts) {
    const rno = clean(node['@_RNoPart'] || node['@_RNo']) || '';
    const positionNo = [...(parts || []), rno].filter(Boolean).join('.') || null;

    let quantity = parseGaebNumber(rawValue(node.Qty));
    if (quantity === null || !Number.isFinite(quantity) || quantity < 0) quantity = 0;
    quantity = round2(Math.min(quantity, 100000000));

    const unit = (rawValue(node.QU) || '').trim().slice(0, 20);
    let description = extractDescription(node.Description);
    if (!description) description = positionNo ? `Position ${positionNo}` : 'Position';

    return {
      position_no: positionNo ? positionNo.slice(0, 80) : null,
      description: description.slice(0, 20000),
      quantity,
      unit,
    };
  }

  function addTitle(titleNo, name, itemNodes, parts) {
    const items = [];
    for (const node of itemNodes) {
      if (!node || typeof node !== 'object') continue;
      items.push(parseItemNode(node, parts));
    }
    if (items.length === 0) return;
    itemCount += items.length;
    if (titles.length >= MAX_TITLES || itemCount > MAX_ITEMS) {
      throw new HttpError(
        400,
        `Die GAEB-Datei enthält zu viele Positionen (max. ${MAX_ITEMS.toLocaleString('de-DE')}).`
      );
    }
    titles.push({
      title_no: titleNo ? String(titleNo).slice(0, 50) : null,
      name: (name || 'Titel').trim().slice(0, 200) || 'Titel',
      items,
    });
  }

  function collectItems(container) {
    const list = [];
    if (!container || typeof container !== 'object') return list;
    for (const itemlist of asArray(container.Itemlist)) {
      if (!itemlist || typeof itemlist !== 'object') continue;
      list.push(...asArray(itemlist.Item));
      if (itemlist.Itemlist) list.push(...collectItems(itemlist));
    }
    list.push(...asArray(container.Item));
    return list;
  }

  function processCategory(category, parent) {
    if (!category || typeof category !== 'object') return;
    const partNo = clean(category['@_RNoPart'] || category['@_RNo']) || '';
    const parts = [...(parent?.parts || []), partNo].filter(Boolean);
    const label = extractLabel(category);
    const info = { parts, label: label || parent?.label || '' };

    const bodies = asArray(category.BoQBody);
    const ownItems = [];
    for (const body of bodies) ownItems.push(...collectItems(body));

    if (ownItems.length > 0) {
      addTitle(parts.join('.') || null, info.label || 'Titel', ownItems, parts);
    }
    for (const body of bodies) {
      if (!body || typeof body !== 'object') continue;
      for (const child of asArray(body.BoQCtgy)) processCategory(child, info);
    }
  }

  function processBody(body, parent) {
    for (const part of asArray(body)) {
      if (!part || typeof part !== 'object') continue;
      const ownItems = collectItems(part);
      if (ownItems.length > 0) {
        const parts = parent?.parts || [];
        addTitle(parts.join('.') || null, parent?.label || 'Leistungsverzeichnis', ownItems, parts);
      }
      for (const category of asArray(part.BoQCtgy)) processCategory(category, parent);
    }
  }

  const root = { parts: [], label: '' };
  for (const award of asArray(gaeb.Award)) {
    if (!award || typeof award !== 'object') continue;
    for (const boq of asArray(award.BoQ)) {
      if (!boq || typeof boq !== 'object') continue;
      for (const body of asArray(boq.BoQBody)) processBody(body, root);
      for (const category of asArray(boq.BoQCtgy)) processCategory(category, root);
      const rootItems = collectItems(boq);
      if (rootItems.length > 0) addTitle(null, 'Leistungsverzeichnis', rootItems, []);
    }
  }

  if (titles.length === 0 || itemCount === 0) {
    throw new HttpError(400, 'In der GAEB-Datei wurden keine Leistungspositionen gefunden.');
  }

  // Sortierreihenfolge innerhalb der Titel
  for (const title of titles) {
    title.items = title.items.map((item, index) => ({ ...item, sort_order: index + 1 }));
  }

  return { titles, titleCount: titles.length, itemCount };
}

export function parseGaebBuffer(buf) {
  return parseGaebContent(decodeGaebBuffer(buf));
}
