import { XMLParser, XMLValidator } from 'fast-xml-parser';
import iconv from 'iconv-lite';
import { HttpError, clean, round2 } from './utils.js';

// GAEB-Parser für Leistungsverzeichnisse:
// - GAEB DA XML (X83, X84, X86, X87, X89 …)
// - GAEB 90 (D83, D84, D86 …, 80-Zeichen-Sätze)
// - GAEB DA 2000 (P83, P84, P86 …, Schlüsselwortformat)
// Preise (Einheitspreis EP, Gesamtbetrag GB) werden übernommen, sofern vorhanden.

const MAX_TITLES = 1000;
const MAX_ITEMS = 20000;
const round4 = (n) => Math.round(n * 10000) / 10000;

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

function checkLimits(titles, itemCount) {
  if (titles.length > MAX_TITLES || itemCount > MAX_ITEMS) {
    throw new HttpError(
      400,
      `Die GAEB-Datei enthält zu viele Positionen (max. ${MAX_ITEMS.toLocaleString('de-DE')}).`
    );
  }
}

// Zahlen aus GAEB lesen (englische Punkt-Dezimalzahlen, zur Sicherheit auch deutsche Kommas)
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

function parseOptionalPrice(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  const n = parseGaebNumber(text);
  return n !== null && n >= 0 ? n : null;
}

// ---------------------------------------------------------------------------
// GAEB DA XML
// ---------------------------------------------------------------------------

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

export function parseGaebContent(xml) {
  const text = String(xml || '').replace(/^\uFEFF/, '').trim();
  if (!text) throw new HttpError(400, 'Die Datei ist leer.');
  if (!text.startsWith('<')) {
    throw new HttpError(400, 'Die Datei ist keine GAEB-DA-XML-Datei.');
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
    const index = clean(node['@_RNoIndex']);
    let positionNo = [...(parts || []), rno].filter(Boolean).join('.');
    if (index) positionNo = positionNo ? `${positionNo}.${index}` : index;
    positionNo = positionNo || null;

    let quantity = parseGaebNumber(rawValue(node.Qty));
    if (quantity === null || !Number.isFinite(quantity) || quantity < 0) quantity = 0;
    quantity = round2(Math.min(quantity, 100000000));

    const unit = (rawValue(node.QU) || '').trim().slice(0, 20);
    let description = extractDescription(node.Description);
    if (!description) description = positionNo ? `Position ${positionNo}` : 'Position';

    // Preise (X84/X86/X87/X89 …): UP = Einheitspreis, IT = Gesamtbetrag
    const up = parseOptionalPrice(rawValue(node.UP));
    const it = parseOptionalPrice(rawValue(node.IT));
    const unit_price = up !== null ? round4(up) : null;
    let total_price = it !== null ? round2(it) : null;
    if (total_price === null && unit_price !== null) total_price = round2(quantity * unit_price);

    return {
      position_no: positionNo ? positionNo.slice(0, 80) : null,
      description: description.slice(0, 20000),
      quantity,
      unit,
      unit_price,
      total_price,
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
    titles.push({
      title_no: titleNo ? String(titleNo).slice(0, 50) : null,
      name: (name || 'Titel').trim().slice(0, 200) || 'Titel',
      items,
    });
    checkLimits(titles, itemCount);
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

  for (const title of titles) {
    title.items = title.items.map((item, index) => ({ ...item, sort_order: index + 1 }));
  }

  return { titles, titleCount: titles.length, itemCount, format: 'GAEB DA XML' };
}

// ---------------------------------------------------------------------------
// Dekodierung (XML: UTF-8/ISO-8859-1; alte Textformate: DOS/CP850 oder ANSI/CP1252)
// ---------------------------------------------------------------------------

export function decodeGaebBuffer(buf) {
  const head = buf.subarray(0, 300).toString('latin1');
  const m = /<\?xml[^>]*encoding\s*=\s*["']([^"']+)["']/i.exec(head);
  const enc = (m?.[1] || 'utf-8').toLowerCase();
  let content;
  if (/^(iso-8859-1|latin-?1|windows-1252|cp1252)$/.test(enc)) {
    content = iconv.decode(buf, 'windows-1252');
  } else {
    content = buf.toString('utf8');
  }
  return content.replace(/^\uFEFF/, '');
}

function decodeLegacyBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.toString('utf8').replace(/^\uFEFF/, '');
  }
  const raw = buf.toString('latin1');
  const winGerman = /[\xC4\xD6\xDC\xE4\xF6\xFC\xDF]/.test(raw);
  const dosGerman = /[\x81\x84\x8E\x94\x99\x9A\xE1]/.test(raw);
  if (winGerman && !dosGerman) return iconv.decode(buf, 'windows-1252');
  if (dosGerman && !winGerman) return iconv.decode(buf, 'cp850');
  if (dosGerman && winGerman) {
    // Typische DOS-Steuerzeichen (z. B. 0x81 für ü) sprechen für CP850
    if (/[\x81\x8E\x99\x9A]/.test(raw)) return iconv.decode(buf, 'cp850');
    return iconv.decode(buf, 'windows-1252');
  }
  if (/[\x80-\x9F]/.test(raw)) return iconv.decode(buf, 'cp850');
  return iconv.decode(buf, 'windows-1252');
}

// ---------------------------------------------------------------------------
// GAEB 90 (D83/D84/D86 …): Sätze mit 80 Zeichen, Satzart in Spalte 1–2
// ---------------------------------------------------------------------------

function parseOzMask(mask) {
  let m = String(mask || '').trim().toUpperCase().replace(/0+$/, '');
  if (!m || !/^[1-4PI]+$/.test(m)) m = '1122PPPPI';
  const segments = [];
  let cur = m[0];
  let len = 1;
  for (let i = 1; i < m.length; i++) {
    if (m[i] === cur) len++;
    else {
      segments.push({ type: cur, width: len });
      cur = m[i];
      len = 1;
    }
  }
  segments.push({ type: cur, width: len });
  return segments;
}

// OZ aus 9 Zeichen gemäß OZ-Maske formatieren (z. B. „0101  30 “ → „01.01.0030“)
function formatOzGaeb90(raw, segments) {
  const s = String(raw || '').padEnd(9, ' ').slice(0, 9);
  if (!s.trim()) return '';
  const parts = [];
  let pos = 0;
  for (const seg of segments) {
    if (pos >= 9) break;
    const chunk = s.slice(pos, pos + seg.width);
    pos += seg.width;
    if (seg.type === 'I') {
      const idx = chunk.trim();
      if (idx && idx !== '0') parts.push(idx);
      continue;
    }
    if (/^[ 0]+$/.test(chunk)) continue; // nicht belegte Stufe (Leerzeichen/Nullen)
    parts.push(chunk.replace(/ /g, '0'));
  }
  return parts.join('.');
}

function looksLikeGaeb90(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  if (lines.length === 0) return false;
  const longCount = lines.filter((l) => l.length >= 74).length;
  const hasHeader = lines.some((l) => l.startsWith('00') && l.length >= 70);
  const hasPosition = lines.some((l) => /^21/.test(l) && l.length >= 50);
  const hasGroup = lines.some((l) => /^(11|12|2[12356])/.test(l));
  return longCount >= Math.max(2, Math.ceil(lines.length * 0.5)) && hasHeader && hasPosition && hasGroup;
}

export function parseGaeb90Content(content) {
  const rawLines = String(content || '').split(/\r?\n/);
  const lines = rawLines
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim() !== '')
    .map((l) => (l.length < 80 ? l.padEnd(80, ' ') : l));

  const rec00 = lines.find((l) => l.startsWith('00'));
  const segments = parseOzMask(rec00 ? rec00.slice(62, 71) : '1122PPPPI');
  const formatOz = (raw) => formatOzGaeb90(raw, segments);

  const groups = [];
  let currentGroup = null;
  let currentItem = null;
  let inSub = false;

  const ensureGroup = () => {
    if (!currentGroup) {
      currentGroup = { title_no: null, nameLines: [], items: [] };
      groups.push(currentGroup);
    }
    return currentGroup;
  };

  function applyPrice(line) {
    const oz = formatOz(line.slice(2, 11));
    const item =
      (currentItem && currentItem.position_no === oz ? currentItem : null) ||
      groups.flatMap((g) => g.items).reverse().find((it) => it.position_no === oz);
    if (!item) return;

    const epRaw = line.slice(12, 22).replace(/ /g, ''); // Spalten 13–22: EP (8,2)
    const epzpfRaw = line.slice(22, 23).trim(); // Spalte 23: Zehntel-Cent
    const gbRaw = line.slice(24, 36).replace(/ /g, ''); // Spalten 25–36: GB (12-stellig, 2 Dezimalen)

    if (/^\d+$/.test(epRaw)) {
      let ep = parseInt(epRaw, 10) / 100;
      const tenth = parseInt(epzpfRaw, 10);
      if (Number.isFinite(tenth)) ep += tenth / 1000;
      item.unit_price = round4(ep);
    }
    if (/^\d+$/.test(gbRaw)) item.total_price = round2(parseInt(gbRaw, 10) / 100);
    if (item.total_price === null && item.unit_price !== null) {
      item.total_price = round2(item.quantity * item.unit_price);
    }
  }

  for (const line of lines) {
    const type = line.slice(0, 2);
    if (type === '11') {
      currentGroup = { title_no: formatOz(line.slice(2, 11)) || null, nameLines: [], items: [] };
      groups.push(currentGroup);
      currentItem = null;
      inSub = false;
    } else if (type === '12') {
      if (currentGroup) {
        const t = line.slice(2, 74).trim();
        if (t) currentGroup.nameLines.push(t);
      }
    } else if (type === '21') {
      const group = ensureGroup();
      const position_no = formatOz(line.slice(2, 11)) || null;
      const qtyRaw = line.slice(23, 34).replace(/ /g, ''); // Spalten 24–34: Menge (8,3)
      const quantity = /^\d+$/.test(qtyRaw) ? round2(parseInt(qtyRaw, 10) / 1000) : 0;
      const unit = line.slice(34, 38).trim().slice(0, 20); // Spalten 35–38: Einheit
      currentItem = {
        position_no,
        quantity,
        unit,
        shortLines: [],
        longLines: [],
        unit_price: null,
        total_price: null,
      };
      group.items.push(currentItem);
      inSub = false;
    } else if (type === '22' || type === '23') {
      applyPrice(line);
    } else if (type === '24') {
      inSub = true;
      if (currentItem) currentItem.longLines.push('');
    } else if (type === '25') {
      const t = line.slice(2, 74).trim();
      if (currentItem && t) {
        if (inSub) currentItem.longLines.push(t);
        else currentItem.shortLines.push(t);
      }
    } else if (type === '26') {
      const t = line.slice(2, 74).trimEnd();
      if (currentItem && t.trim()) currentItem.longLines.push(t);
    } else if (type === '31') {
      currentItem = null;
      inSub = false;
    }
  }

  const titles = [];
  let itemCount = 0;
  for (const g of groups) {
    if (g.items.length === 0) continue;
    const items = g.items.map((it, index) => {
      const longText = it.longLines
        .map((s) => s.replace(/[ \t]+$/, ''))
        .join('\n')
        .replace(/^\n+|\n+$/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      const shortText = it.shortLines
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' ')
        .trim();
      const description = longText || shortText || (it.position_no ? `Position ${it.position_no}` : 'Position');
      itemCount += 1;
      return {
        position_no: it.position_no,
        description: description.slice(0, 20000),
        quantity: it.quantity,
        unit: it.unit,
        unit_price: it.unit_price,
        total_price: it.total_price,
        sort_order: index + 1,
      };
    });
    const name =
      g.nameLines
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' ')
        .trim() || 'Leistungsverzeichnis';
    titles.push({ title_no: g.title_no ? g.title_no.slice(0, 50) : null, name: name.slice(0, 200), items });
    checkLimits(titles, itemCount);
  }

  if (titles.length === 0 || itemCount === 0) {
    throw new HttpError(400, 'In der GAEB-90-Datei wurden keine Leistungspositionen gefunden.');
  }
  return { titles, titleCount: titles.length, itemCount, format: 'GAEB 90' };
}

// ---------------------------------------------------------------------------
// GAEB DA 2000 (P83/P84/P86 …): Schlüsselwortformat [KEY]Wert[end]
// ---------------------------------------------------------------------------

function looksLikeGaeb2000(text) {
  return /#begin\[GAEB\]/i.test(text) || (/#begin\[LV\]/i.test(text) && /\[OZ\]/i.test(text) && /\[end\]/i.test(text));
}

function stripRtf(text) {
  let s = String(text ?? '');
  if (!/^\s*\{\\rtf/i.test(s)) return s.trim();
  s = s.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) =>
    iconv.decode(Buffer.from([parseInt(hex, 16)]), 'windows-1252')
  );
  s = s.replace(/\\par[d]?\b/g, '\n').replace(/\\line\b/g, '\n').replace(/\\tab\b/g, '\t');
  s = s.replace(/\\[a-zA-Z]+-?\d* ?/g, '');
  s = s.replace(/[{}]/g, '').replace(/\\/g, '');
  return s.replace(/\r/g, '').trim();
}

function formatOzGaeb2000(raw, stufeLengths, positionLength) {
  const digits = String(raw || '').replace(/\s+/g, '');
  if (!digits) return '';
  const lengths = [...stufeLengths, ...(positionLength ? [positionLength] : [])].filter((n) => n > 0);
  if (lengths.length === 0) return digits;
  const parts = [];
  let pos = 0;
  for (const len of lengths) {
    if (pos >= digits.length) break;
    parts.push(digits.slice(pos, pos + len));
    pos += len;
  }
  if (pos < digits.length) parts.push(digits.slice(pos));
  return parts.join('.');
}

export function parseGaeb2000Content(content) {
  const lines = String(content || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const stufeLengths = [];
  let positionLength = 0;
  let inGlied = false;
  let glied = null;

  const groups = [];
  const groupStack = [];
  let currentGroup = null;
  let currentItem = null;
  let inBeschreibung = false;

  function finalizeItem() {
    if (!currentItem) return;
    const longText = currentItem.longLines.filter((s) => s.trim() !== '').join('\n').trim();
    const shortText = currentItem.shortLines.filter((s) => s.trim() !== '').join(' ').trim();
    const description = longText || shortText || (currentItem.position_no ? `Position ${currentItem.position_no}` : 'Position');
    const unitPrice = parseOptionalPrice(currentItem.epRaw);
    const gb = parseOptionalPrice(currentItem.gbRaw);
    currentItem.description = description.slice(0, 20000);
    currentItem.unit_price = unitPrice !== null ? round4(unitPrice) : null;
    currentItem.total_price = gb !== null ? round2(gb) : null;
    if (currentItem.total_price === null && currentItem.unit_price !== null) {
      currentItem.total_price = round2(currentItem.quantity * currentItem.unit_price);
    }
    currentItem = null;
  }

  for (const line of lines) {
    if (line.startsWith('#begin[LVGlied]')) {
      inGlied = true;
      glied = {};
      continue;
    }
    if (line.startsWith('#end[LVGlied]')) {
      if (glied) {
        if (glied.typ === 'LVStufe' && glied.laenge > 0) stufeLengths.push(glied.laenge);
        if (glied.typ === 'Position' && glied.laenge > 0) positionLength = glied.laenge;
      }
      inGlied = false;
      glied = null;
      continue;
    }
    if (inGlied) {
      const gm = /^\[([^\]]+)\]([\s\S]*?)\[end\]$/.exec(line);
      if (gm && glied) {
        if (gm[1] === 'Typ') glied.typ = gm[2].trim();
        if (gm[1] === 'Laenge') glied.laenge = Number(gm[2].trim());
      }
      continue;
    }

    if (line.startsWith('#begin[LVBereich]')) {
      const parent = groupStack[groupStack.length - 1] || null;
      currentGroup = {
        ozRaw: '',
        nameLines: [],
        items: [],
        parentName: parent ? parent.nameLines.join(' ').trim() || parent.parentName || '' : '',
      };
      groups.push(currentGroup);
      groupStack.push(currentGroup);
      currentItem = null;
      continue;
    }
    if (line.startsWith('#end[LVBereich]')) {
      groupStack.pop();
      currentGroup = groupStack[groupStack.length - 1] || null;
      continue;
    }
    if (line.startsWith('#begin[Position]')) {
      if (!currentGroup) {
        currentGroup = { ozRaw: '', nameLines: [], items: [], parentName: '' };
        groups.push(currentGroup);
      }
      currentItem = {
        ozRaw: '',
        quantity: 0,
        unit: '',
        epRaw: '',
        gbRaw: '',
        shortLines: [],
        longLines: [],
      };
      currentGroup.items.push(currentItem);
      inBeschreibung = false;
      continue;
    }
    if (line.startsWith('#end[Position]')) {
      finalizeItem();
      inBeschreibung = false;
      continue;
    }
    if (line.startsWith('#begin[Beschreibung]')) {
      inBeschreibung = true;
      continue;
    }
    if (line.startsWith('#end[Beschreibung]')) {
      inBeschreibung = false;
      continue;
    }

    const m = /^\[([^\]]+)\]([\s\S]*?)\[end\]$/.exec(line);
    if (!m) continue;
    const key = m[1];
    const value = m[2];

    if (currentItem) {
      if (key === 'OZ') currentItem.ozRaw = value.trim();
      else if (key === 'Menge') {
        const n = parseGaebNumber(value);
        currentItem.quantity = n !== null && n >= 0 ? round2(Math.min(n, 100000000)) : 0;
      } else if (key === 'ME') currentItem.unit = value.trim().slice(0, 20);
      else if (key === 'EP') currentItem.epRaw = value.trim();
      else if (key === 'GB') currentItem.gbRaw = value.trim();
      else if (inBeschreibung && key === 'Langtext') {
        const t = stripRtf(value);
        if (t) currentItem.longLines.push(t);
      } else if (inBeschreibung && key === 'Kurztext') {
        const t = stripRtf(value);
        if (t) currentItem.shortLines.push(t);
      }
    } else if (currentGroup) {
      if (key === 'OZ' && !currentGroup.ozRaw) currentGroup.ozRaw = value.trim();
      else if (key === 'BezTx' || key === 'Bez') {
        const t = value.trim();
        if (t) currentGroup.nameLines.push(t);
      }
    }
  }
  finalizeItem();

  const titles = [];
  let itemCount = 0;
  for (const g of groups) {
    if (g.items.length === 0) continue;
    const items = g.items.map((it, index) => {
      itemCount += 1;
      return {
        position_no: formatOzGaeb2000(it.ozRaw, stufeLengths, positionLength) || null,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        unit_price: it.unit_price,
        total_price: it.total_price,
        sort_order: index + 1,
      };
    });
    const name = g.nameLines.join(' ').trim() || g.parentName || 'Leistungsverzeichnis';
    titles.push({
      title_no: formatOzGaeb2000(g.ozRaw, stufeLengths, 0) || null,
      name: name.slice(0, 200),
      items,
    });
    checkLimits(titles, itemCount);
  }

  if (titles.length === 0 || itemCount === 0) {
    throw new HttpError(400, 'In der GAEB-2000-Datei wurden keine Leistungspositionen gefunden.');
  }
  return { titles, titleCount: titles.length, itemCount, format: 'GAEB 2000' };
}

// ---------------------------------------------------------------------------
// Einstieg: Format automatisch erkennen und parsen
// ---------------------------------------------------------------------------

export function parseGaebBuffer(buf) {
  if (!buf || buf.length === 0) throw new HttpError(400, 'Die Datei ist leer.');
  const probe = buf
    .subarray(0, 700)
    .toString('latin1')
    .replace(/^\xEF\xBB\xBF/, '')
    .replace(/^\uFEFF/, '')
    .trimStart();

  if (probe.startsWith('<') || /^<\?xml/i.test(probe)) {
    return parseGaebContent(decodeGaebBuffer(buf));
  }

  const legacy = decodeLegacyBuffer(buf);
  if (looksLikeGaeb90(legacy)) return parseGaeb90Content(legacy);
  if (looksLikeGaeb2000(legacy)) return parseGaeb2000Content(legacy);

  throw new HttpError(
    400,
    'Bitte eine GAEB-Datei im unterstützten Format wählen: GAEB DA XML (.x83/.x84 …), GAEB 90 (.d83/.d84 …) oder GAEB 2000 (.p83/.p84 …).'
  );
}
