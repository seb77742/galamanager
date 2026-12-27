import { XMLParser, XMLValidator } from 'fast-xml-parser';
import iconv from 'iconv-lite';
import { HttpError, clean, round2 } from './utils.js';

// GAEB-Parser für Leistungsverzeichnisse – bildet die GAEB-Struktur ab:
// - Projekt- & Vergabekopf (Bauvorhaben, Auftraggeber, Bieter, Vergabenummer, Phase, Währung, USt.)
// - Gliederungsebenen als Baum (Los / Titel / Untertitel, beliebig tief)
// - Positionen mit OZ, Kurztext, Langtext, Menge, Einheit, EP, GB und Positionsart
//
// Unterstützte Formate:
// - GAEB DA XML (X81–X89)
// - GAEB 90 (D81–D89, 80-Zeichen-Sätze)
// - GAEB DA 2000 (P81–P89, Schlüsselwortformat)

const MAX_TITLES = 1000;
const MAX_ITEMS = 20000;
const round4 = (n) => Math.round(n * 10000) / 10000;

export const POSITION_TYPES = ['normal', 'bedarf', 'wahl', 'zulage'];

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

function normalizeCurrency(...candidates) {
  for (const c of candidates) {
    const s = String(c ?? '').trim();
    if (!s) continue;
    if (/euro/i.test(s)) return 'EUR';
    if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();
  }
  return 'EUR';
}

// Datum aus GAEB (XML: YYYY-MM-DD, GAEB 90/2000: DD.MM.YY oder DD.MM.YYYY) -> YYYY-MM-DD
function normalizeGaebDate(value) {
  const s = String(value ?? '').trim();
  if (!s) return null;
  let year;
  let month;
  let day;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (m) {
    year = Number(m[1]);
    month = Number(m[2]);
    day = Number(m[3]);
  } else {
    m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(s);
    if (m) {
      day = Number(m[1]);
      month = Number(m[2]);
      const y = Number(m[3]);
      year = m[3].length === 2 ? (y < 70 ? 2000 + y : 1900 + y) : y;
    } else {
      m = /^(\d{2})(\d{2})(\d{2})$/.exec(s);
      if (!m) return null;
      day = Number(m[1]);
      month = Number(m[2]);
      const y = Number(m[3]);
      year = y < 70 ? 2000 + y : 1900 + y;
    }
  }
  if (!Number.isInteger(year) || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function emptyHeader() {
  return {
    project_name: null,
    service_name: null,
    tender_date: null,
    client: null,
    bidder: null,
    tender_number: null,
    phase: null,
    currency: 'EUR',
    tax_rate: null,
  };
}

// ---------------------------------------------------------------------------
// Baum-Hilfen
// ---------------------------------------------------------------------------

function finalizeTree(titles) {
  let titleCount = 0;
  let itemCount = 0;
  const walk = (nodes, depth) => {
    const result = [];
    for (const node of nodes || []) {
      if (!node) continue;
      const items = Array.isArray(node.items) ? node.items : [];
      const children = walk(node.children || [], depth + 1);
      if (items.length === 0 && children.length === 0) continue;
      titleCount += 1;
      itemCount += items.length;
      result.push({
        title_no: node.title_no ? String(node.title_no).slice(0, 50) : null,
        name: (node.name || (depth === 0 ? 'Titel' : 'Untertitel')).toString().trim().slice(0, 200) || 'Titel',
        kind: ['los', 'titel', 'untertitel'].includes(node.kind) ? node.kind : depth === 0 ? 'titel' : 'untertitel',
        items: items.map((it, index) => ({ ...it, sort_order: index + 1 })),
        children,
      });
    }
    return result;
  };
  const tree = walk(titles, 0);
  if (tree.length === 0 || itemCount === 0) return null;
  if (titleCount > MAX_TITLES || itemCount > MAX_ITEMS) {
    throw new HttpError(
      400,
      `Die GAEB-Datei enthält zu viele Positionen (max. ${MAX_ITEMS.toLocaleString('de-DE')}).`
    );
  }
  return { titles: tree, titleCount, itemCount };
}

function makeItem({
  position_no,
  short_text,
  description,
  quantity,
  unit,
  unit_price,
  total_price,
  position_type,
}) {
  const shortText = clean(short_text);
  let desc = clean(description);
  if (!desc && shortText) desc = shortText;
  if (!desc) desc = position_no ? `Position ${position_no}` : 'Position';
  return {
    position_no: position_no ? String(position_no).slice(0, 80) : null,
    short_text: shortText ? shortText.slice(0, 500) : null,
    description: desc.slice(0, 20000),
    quantity,
    unit: (unit || '').trim().slice(0, 20),
    unit_price: unit_price !== null && unit_price !== undefined ? round4(unit_price) : null,
    total_price: total_price !== null && total_price !== undefined ? round2(total_price) : null,
    position_type: POSITION_TYPES.includes(position_type) ? position_type : 'normal',
  };
}

function fallbackTotal(quantity, unitPrice, type, withTotal) {
  if (unitPrice === null) return null;
  if (type === 'normal' || withTotal) return round2(quantity * unitPrice);
  return null;
}

// ---------------------------------------------------------------------------
// GAEB DA XML
// ---------------------------------------------------------------------------

// Technische Kennzeichen in GAEB-Textblöcken (kein Anzeigetext)
const GAEB_TEXT_FLAGS = new Set(['ComplTSA', 'ComplTSB', 'OutlTSA', 'OutlTSB']);

// Text innerhalb eines Absatzes/Inline-Elements (span, b, i, br …)
function inlineText(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(inlineText).join('');
  if (typeof node !== 'object') return '';

  let out = '';
  if (node['#text'] !== undefined) out += String(node['#text']);
  for (const [key, value] of Object.entries(node)) {
    if (key.startsWith('@_') || key === '#text' || GAEB_TEXT_FLAGS.has(key)) continue;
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
    if (key.startsWith('@_') || key === '#text' || key === 'p' || GAEB_TEXT_FLAGS.has(key)) continue;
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

function extractTexts(desc) {
  if (!desc) return { short_text: null, description: '' };
  if (typeof desc === 'string') return { short_text: null, description: blockText(desc) };
  const complete = desc.CompleteText || desc;
  let description = blockText(complete?.DetailTxt);
  let short_text = blockText(complete?.OutlineText) || blockText(complete?.BriefText);
  if (!short_text) short_text = blockText(desc.OutlineText) || blockText(desc.BriefText);
  if (!description) description = blockText(complete) || blockText(desc);
  if (!description && short_text) description = short_text;
  return { short_text: short_text || null, description };
}

function extractLabel(node) {
  for (const candidate of [node?.LblTx, node?.BoQCtgyLbl, node?.Label]) {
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

function partyName(party) {
  for (const p of asArray(party)) {
    if (!p) continue;
    if (typeof p === 'string') {
      if (p.trim()) return p.trim();
      continue;
    }
    const addr = p.Address || p;
    const name =
      clean(rawValue(addr.Name1)) ||
      clean(rawValue(addr.Name)) ||
      clean(rawValue(addr.Name2)) ||
      clean(rawValue(addr.Name3)) ||
      clean(rawValue(p.Name));
    if (name) return name;
  }
  return null;
}

function partyAwardNo(party) {
  for (const p of asArray(party)) {
    if (!p || typeof p !== 'object') continue;
    const value = clean(rawValue(p.AwardNo));
    if (value) return value;
  }
  return null;
}

function extractXmlHeader(gaeb) {
  const header = emptyHeader();
  const prj = gaeb?.PrjInfo || {};
  const awards = asArray(gaeb?.Award);
  const award = awards[0] || {};
  const awardInfo = award.AwardInfo || {};
  const boqs = awards.flatMap((a) => asArray(a?.BoQ));
  const boqInfo = boqs[0]?.BoQInfo || {};
  const dp = clean(rawValue(award.DP)) || clean(rawValue(gaeb?.GAEBInfo?.DPType)) || clean(rawValue(gaeb?.GAEBInfo?.DP));

  // Bauvorhaben / Baumaßnahme: Bezeichnung (LblPrj) vor Kurzname (NamePrj)
  header.project_name = clean(rawValue(prj.LblPrj)) || clean(rawValue(prj.NamePrj)) || null;
  // Leistung: Bezeichnung des Leistungsverzeichnisses (LblBoQ) vor Name
  header.service_name = clean(rawValue(boqInfo.LblBoQ)) || clean(rawValue(boqInfo.Name)) || null;
  // Datum: LV-Datum (BoQInfo/Date), ersatzweise Angebotsdatum (BidDate) bzw. GAEBInfo/Date
  header.tender_date =
    normalizeGaebDate(rawValue(boqInfo.Date)) ||
    normalizeGaebDate(rawValue(awardInfo.BidDate)) ||
    normalizeGaebDate(rawValue(gaeb?.GAEBInfo?.Date)) ||
    null;
  // Vergabenummer: AwardNo des Auftraggebers (OWN) bzw. Bieters (CTR), danach bekannte Kurzformen
  header.tender_number =
    partyAwardNo(award.OWN) ||
    partyAwardNo(award.CTR) ||
    clean(rawValue(awardInfo.TenderNo)) ||
    clean(rawValue(award.TenderNo)) ||
    clean(rawValue(awardInfo.AwardNo)) ||
    clean(rawValue(awardInfo.OrderNo)) ||
    clean(rawValue(award.OrderNo)) ||
    null;
  header.client = partyName(award.OWN) || partyName(award.AG) || partyName(award.Client);
  header.bidder = partyName(award.CTR) || partyName(award.AN) || partyName(award.Bidder);
  header.phase = dp || null;
  header.currency = normalizeCurrency(
    rawValue(awardInfo.Cur),
    rawValue(awardInfo.CurLbl),
    rawValue(prj.Cur),
    rawValue(prj.CurLbl)
  );
  const vat = parseOptionalPrice(rawValue(boqInfo?.Totals?.VAT));
  if (vat !== null && vat >= 0 && vat <= 100) header.tax_rate = round2(vat);
  return header;
}

export function parseGaebContent(xml) {
  const text = String(xml || '').replace(/^\uFEFF/, '').trim();
  if (!text) throw new HttpError(400, 'Die Datei ist leer.');
  if (!text.startsWith('<')) throw new HttpError(400, 'Die Datei ist keine GAEB-DA-XML-Datei.');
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

  const header = extractXmlHeader(gaeb);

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
    const texts = extractTexts(node.Description);

    // Positionsart: Provis = Bedarfsposition (WithoutTotal/WithTotal), ALNSerNo > 0 = Wahl-/Alternativposition
    const provis = clean(rawValue(node.Provis));
    const alnSer = clean(rawValue(node.ALNSerNo));
    let position_type = 'normal';
    if (provis) position_type = 'bedarf';
    else if (alnSer && alnSer !== '0') position_type = 'wahl';

    // Preise: UP = Einheitspreis, IT = Gesamtbetrag
    const up = parseOptionalPrice(rawValue(node.UP));
    const it = parseOptionalPrice(rawValue(node.IT));
    const unit_price = up !== null ? round4(up) : null;
    let total_price = it !== null ? round2(it) : null;
    if (total_price === null) {
      total_price = fallbackTotal(quantity, unit_price, position_type, /withtotal/i.test(provis || ''));
    }

    return makeItem({
      position_no: positionNo,
      short_text: texts.short_text,
      description: texts.description,
      quantity,
      unit,
      unit_price,
      total_price,
      position_type,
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

  function buildCategory(category, parentParts, kind, fallbackLabel) {
    if (!category || typeof category !== 'object') return null;
    const partNo = clean(category['@_RNoPart'] || category['@_RNo']) || '';
    const parts = [...parentParts, partNo].filter(Boolean);
    const label = extractLabel(category) || fallbackLabel || '';
    const bodies = asArray(category.BoQBody);

    const items = [];
    for (const body of bodies) {
      if (!body || typeof body !== 'object') continue;
      for (const node of collectItems(body)) {
        if (node && typeof node === 'object') items.push(parseItemNode(node, parts));
      }
    }

    const children = [];
    for (const body of bodies) {
      if (!body || typeof body !== 'object') continue;
      for (const child of asArray(body.BoQCtgy)) {
        const childNode = buildCategory(child, parts, 'untertitel', label);
        if (childNode) children.push(childNode);
      }
    }

    if (items.length === 0 && children.length === 0) return null;
    return {
      title_no: parts.join('.') || null,
      name: label || 'Titel',
      kind,
      items,
      children,
    };
  }

  const rootTitles = [];
  const allBoqs = [];
  for (const award of asArray(gaeb.Award)) {
    if (!award || typeof award !== 'object') continue;
    for (const boq of asArray(award.BoQ)) {
      if (boq && typeof boq === 'object') allBoqs.push(boq);
    }
  }
  const multiBoq = allBoqs.length > 1;

  for (const boq of allBoqs) {
    const boqInfo = boq.BoQInfo || {};
    const boqName =
      clean(rawValue(boqInfo.LblBoQ)) || clean(rawValue(boqInfo.Name)) || clean(rawValue(boq.Name)) || 'Los';
    const rootItems = [];
    const cats = [];
    for (const body of asArray(boq.BoQBody)) {
      if (!body || typeof body !== 'object') continue;
      for (const node of collectItems(body)) {
        if (node && typeof node === 'object') rootItems.push(parseItemNode(node, []));
      }
      for (const cat of asArray(body.BoQCtgy)) {
        const catNode = buildCategory(cat, [], 'titel', '');
        if (catNode) cats.push(catNode);
      }
    }
    for (const cat of asArray(boq.BoQCtgy)) {
      const catNode = buildCategory(cat, [], 'titel', '');
      if (catNode) cats.push(catNode);
    }

    if (multiBoq) {
      if (rootItems.length > 0 || cats.length > 0) {
        rootTitles.push({ title_no: null, name: boqName, kind: 'los', items: rootItems, children: cats });
      }
    } else if (rootItems.length > 0) {
      rootTitles.push({
        title_no: null,
        name: 'Leistungsverzeichnis',
        kind: 'titel',
        items: rootItems,
        children: cats,
      });
    } else {
      rootTitles.push(...cats);
    }
  }

  const tree = finalizeTree(rootTitles);
  if (!tree) throw new HttpError(400, 'In der GAEB-Datei wurden keine Leistungspositionen gefunden.');
  return { ...tree, header, format: 'GAEB DA XML' };
}

// ---------------------------------------------------------------------------
// Dekodierung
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
    if (/[\x81\x8E\x99\x9A]/.test(raw)) return iconv.decode(buf, 'cp850');
    return iconv.decode(buf, 'windows-1252');
  }
  if (/[\x80-\x9F]/.test(raw)) return iconv.decode(buf, 'cp850');
  return iconv.decode(buf, 'windows-1252');
}

// ---------------------------------------------------------------------------
// GAEB 90 (D81–D89): 80-Zeichen-Sätze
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
    if (/^[ 0]+$/.test(chunk)) continue;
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
  const lines = String(content || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim() !== '')
    .map((l) => (l.length < 80 ? l.padEnd(80, ' ') : l));

  const rec00 = lines.find((l) => l.startsWith('00'));
  const segments = parseOzMask(rec00 ? rec00.slice(62, 71) : '1122PPPPI');
  const formatOz = (raw) => formatOzGaeb90(raw, segments);

  // --- Kopfdaten (Sätze 00–08) ---
  const header = emptyHeader();
  for (const line of lines) {
    const type = line.slice(0, 2);
    if (type === '00') {
      const dp = line.slice(10, 12).trim();
      if (/^\d{2}$/.test(dp)) header.phase = dp;
      // Satz 00: VERGAG (Spalten 14-28) / VERGAN (Spalten 40-54)
      const vergag = line.slice(13, 28).trim();
      const vergan = line.slice(39, 54).trim();
      if (vergag) header.tender_number = vergag;
      else if (vergan && !header.tender_number) header.tender_number = vergan;
    } else if (type === '01') {
      // Satz 01: LVBEZ (Spalten 3-42), LVDATUM (Spalten 43-50)
      const lvbez = line.slice(2, 42).trim();
      if (lvbez) header.service_name = lvbez;
      const lvdatum = normalizeGaebDate(line.slice(42, 50));
      if (lvdatum) header.tender_date = lvdatum;
    } else if (type === '02') {
      // Satz 02: PROBEZ (Projektbezeichnung, Spalten 3-62) – erster nichtleerer Satz zählt
      const v = line.slice(2, 62).trim();
      if (v && !header.project_name) header.project_name = v;
    } else if (type === '03') {
      const v = line.slice(2, 62).trim();
      if (v) header.client = v;
    } else if (type === '04') {
      const v = line.slice(2, 62).trim();
      if (v) header.bidder = v;
    } else if (type === '08') {
      // Satz 08: WAEKU (Spalten 3-8), WAEBEZ (Spalten 9-58)
      header.currency = normalizeCurrency(line.slice(2, 8).trim(), line.slice(8, 58).trim());
    } else if (type === '99') {
      // Abschlusssatz
    }
  }

  // --- Gliederung / Positionen ---
  const rootGroups = [];
  const stack = [];
  let currentGroup = null;
  let currentItem = null;
  let inSub = false;

  function ensureGroup() {
    if (!currentGroup) {
      currentGroup = { title_no: null, depth: 1, nameLines: [], items: [], children: [], kind: 'titel' };
      rootGroups.push(currentGroup);
      stack.push(currentGroup);
    }
    return currentGroup;
  }

  function applyPrice(line) {
    const oz = formatOz(line.slice(2, 11));
    const allItems = [];
    const collect = (groups) => {
      for (const g of groups) {
        allItems.push(...g.items);
        collect(g.children);
      }
    };
    collect(rootGroups);
    const item =
      (currentItem && currentItem.position_no === oz ? currentItem : null) ||
      allItems.reverse().find((it) => it.position_no === oz);
    if (!item) return;

    const epRaw = line.slice(12, 22).replace(/ /g, '');
    const epzpfRaw = line.slice(22, 23).trim();
    const gbRaw = line.slice(24, 36).replace(/ /g, '');

    if (/^\d+$/.test(epRaw)) {
      let ep = parseInt(epRaw, 10) / 100;
      const tenth = parseInt(epzpfRaw, 10);
      if (Number.isFinite(tenth)) ep += tenth / 1000;
      item.unit_price = round4(ep);
    }
    if (/^\d+$/.test(gbRaw)) item.total_price = round2(parseInt(gbRaw, 10) / 100);
    if (item.total_price === null) {
      item.total_price = fallbackTotal(
        item.quantity,
        item.unit_price,
        item.position_type,
        item.provisWithGb
      );
    }
  }

  for (const line of lines) {
    const type = line.slice(0, 2);
    if (type === '11') {
      const oz = formatOz(line.slice(2, 11));
      const depth = oz ? oz.split('.').length : 1;
      while (stack.length > 0 && stack[stack.length - 1].depth >= depth) stack.pop();
      const parent = stack[stack.length - 1] || null;
      currentGroup = {
        title_no: oz || null,
        depth,
        nameLines: [],
        items: [],
        children: [],
        kind: depth <= 1 ? 'titel' : 'untertitel',
      };
      if (parent) parent.children.push(currentGroup);
      else rootGroups.push(currentGroup);
      stack.push(currentGroup);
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
      const p1 = line.slice(11, 12).trim().toUpperCase(); // Positionsart 1: N/G/A
      const p2 = line.slice(12, 13).trim().toUpperCase(); // Positionsart 2: N/E/M
      const p3 = line.slice(13, 14).trim().toUpperCase();
      let position_type = 'normal';
      if (p2 === 'E' || p2 === 'M') position_type = 'bedarf';
      else if (p1 === 'A') position_type = 'wahl';
      else if (p1 === 'Z' || p2 === 'Z' || p3 === 'Z') position_type = 'zulage';

      const qtyRaw = line.slice(23, 34).replace(/ /g, '');
      const quantity = /^\d+$/.test(qtyRaw) ? round2(parseInt(qtyRaw, 10) / 1000) : 0;
      const unit = line.slice(34, 38).trim().slice(0, 20);
      currentItem = {
        position_no,
        quantity,
        unit,
        position_type,
        provisWithGb: p2 === 'M',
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

  const convert = (groups) => {
    const result = [];
    for (const g of groups) {
      const children = convert(g.children);
      const items = g.items.map((it) => {
        const shortText = it.shortLines.map((s) => s.trim()).filter(Boolean).join(' ').trim();
        const longText = it.longLines
          .map((s) => s.replace(/[ \t]+$/, ''))
          .join('\n')
          .replace(/^\n+|\n+$/g, '')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        return makeItem({
          position_no: it.position_no,
          short_text: shortText || null,
          description: longText || shortText || '',
          quantity: it.quantity,
          unit: it.unit,
          unit_price: it.unit_price,
          total_price: it.total_price,
          position_type: it.position_type,
        });
      });
      if (items.length === 0 && children.length === 0) continue;
      const name = g.nameLines.map((s) => s.trim()).filter(Boolean).join(' ').trim() || 'Titel';
      result.push({
        title_no: g.title_no,
        name,
        kind: g.kind,
        items,
        children,
      });
    }
    return result;
  };

  const tree = finalizeTree(convert(rootGroups));
  if (!tree) throw new HttpError(400, 'In der GAEB-90-Datei wurden keine Leistungspositionen gefunden.');
  return { ...tree, header, format: 'GAEB 90' };
}

// ---------------------------------------------------------------------------
// GAEB DA 2000 (P81–P89): Schlüsselwortformat [KEY]Wert[end]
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

function extractGaeb2000Block(text, tag) {
  const re = new RegExp(`#begin\\[${tag}\\]([\\s\\S]*?)#end\\[${tag}\\]`, 'i');
  const m = re.exec(text);
  return m ? m[1] : '';
}

function extractGaeb2000Header(content) {
  const header = emptyHeader();
  const prj = extractGaeb2000Block(content, 'PrjInfo');
  const vergabe = extractGaeb2000Block(content, 'Vergabe');
  const lv = extractGaeb2000Block(content, 'LV');
  const lvInfo = extractGaeb2000Block(content, 'LVInfo');
  const ag = extractGaeb2000Block(content, 'AG');
  const an = extractGaeb2000Block(content, 'AN');

  const valueOf = (block, key) => {
    const m = new RegExp(`\\[${key}\\]([\\s\\S]*?)\\[end\\]`).exec(block || '');
    return m ? m[1].trim() : '';
  };

  // Projektbezeichnung: [Bez] vor [Name] (Name ist oft nur die Projektnummer/Kurzbezeichnung)
  header.project_name =
    valueOf(prj, 'Bez') ||
    valueOf(prj, 'Bezeichnung') ||
    valueOf(prj, 'LblPrj') ||
    valueOf(prj, 'Name') ||
    valueOf(lv, 'Bez') ||
    null;
  // LV-Bezeichnung (Leistung) und LV-Datum aus [LVInfo]
  header.service_name =
    valueOf(lvInfo, 'Bez') ||
    valueOf(lvInfo, 'BezTx') ||
    valueOf(lvInfo, 'LblBoQ') ||
    valueOf(lvInfo, 'Name') ||
    null;
  header.tender_date = normalizeGaebDate(valueOf(lvInfo, 'Datum')) || null;
  header.phase = valueOf(vergabe, 'DP') || null;
  const cur =
    valueOf(vergabe, 'Wae') ||
    valueOf(extractGaeb2000Block(vergabe, 'VergabeInfo'), 'Wae') ||
    valueOf(prj, 'Wae');
  const curLbl =
    valueOf(vergabe, 'WaeBez') ||
    valueOf(extractGaeb2000Block(vergabe, 'VergabeInfo'), 'WaeBez') ||
    valueOf(prj, 'WaeBez');
  header.currency = normalizeCurrency(cur, curLbl);
  header.client = valueOf(ag, 'Name1') || valueOf(ag, 'Name') || null;
  header.bidder = valueOf(an, 'Name1') || valueOf(an, 'Name') || null;
  header.tender_number =
    valueOf(vergabe, 'VergabeNr') ||
    valueOf(vergabe, 'VergabeNummer') ||
    valueOf(vergabe, 'AusschreibungsNr') ||
    valueOf(vergabe, 'TenderNo') ||
    valueOf(vergabe, 'AwardNo') ||
    valueOf(extractGaeb2000Block(vergabe, 'VergabeInfo'), 'VergabeNr') ||
    valueOf(extractGaeb2000Block(vergabe, 'VergabeInfo'), 'AwardNo') ||
    null;
  const ust = parseGaebNumber(valueOf(lvInfo, 'USt'));
  if (ust !== null && ust >= 0 && ust <= 100) header.tax_rate = round2(ust);
  return header;
}

export function parseGaeb2000Content(content) {
  const text = String(content || '');
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const header = extractGaeb2000Header(text);

  const stufeLengths = [];
  let positionLength = 0;
  let inGlied = false;
  let glied = null;

  const rootGroups = [];
  const groupStack = [];
  let currentGroup = null;
  let currentItem = null;
  let inBeschreibung = false;

  function finalizeItem() {
    if (!currentItem) return;
    const longText = currentItem.longLines
      .filter((s) => s.trim() !== '')
      .join('\n')
      .trim();
    const shortText = currentItem.shortLines
      .filter((s) => s.trim() !== '')
      .join(' ')
      .trim();

    const provis = clean(currentItem.provis);
    const alnSer = clean(currentItem.alnSer);
    const art = String(currentItem.posArt || '').toLowerCase();
    let position_type = 'normal';
    if (provis) position_type = 'bedarf';
    else if (alnSer && alnSer !== '0') position_type = 'wahl';
    else if (art.includes('eventual') || art.includes('bedarf')) position_type = 'bedarf';
    else if (art.includes('alternativ') || art.includes('wahl')) position_type = 'wahl';
    else if (art.includes('zulage') || art.includes('zuschlag')) position_type = 'zulage';

    const unitPrice = parseOptionalPrice(currentItem.epRaw);
    const gb = parseOptionalPrice(currentItem.gbRaw);
    let total = gb !== null ? round2(gb) : null;
    if (total === null) {
      total = fallbackTotal(
        currentItem.quantity,
        unitPrice !== null ? round4(unitPrice) : null,
        position_type,
        /withtotal/i.test(provis || '')
      );
    }
    const position_no = currentItem.ozRaw
      ? formatOzGaeb2000(currentItem.ozRaw, stufeLengths, positionLength) || null
      : null;
    currentItem.parsed = makeItem({
      position_no,
      short_text: shortText || null,
      description: longText || shortText || '',
      quantity: currentItem.quantity,
      unit: currentItem.unit,
      unit_price: unitPrice !== null ? round4(unitPrice) : null,
      total_price: total,
      position_type,
    });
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
      const depth = groupStack.length + 1;
      const node = {
        ozRaw: '',
        nameLines: [],
        items: [],
        children: [],
        kind: depth === 1 ? 'titel' : 'untertitel',
        parentName: groupStack.length ? groupStack[groupStack.length - 1].nameText() : '',
      };
      node.nameText = () =>
        node.nameLines.join(' ').trim() || node.parentName || '';
      const parent = groupStack[groupStack.length - 1] || null;
      if (parent) parent.children.push(node);
      else rootGroups.push(node);
      groupStack.push(node);
      currentGroup = node;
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
        currentGroup = {
          ozRaw: '',
          nameLines: [],
          items: [],
          children: [],
          kind: 'titel',
          parentName: '',
          nameText: () => '',
        };
        rootGroups.push(currentGroup);
      }
      currentItem = {
        ozRaw: '',
        quantity: 0,
        unit: '',
        epRaw: '',
        gbRaw: '',
        provis: '',
        alnSer: '',
        posArt: '',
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
      else if (key === 'Provis') currentItem.provis = value.trim();
      else if (key === 'ALNSerNo') currentItem.alnSer = value.trim();
      else if (key === 'PosArt' || key === 'Art') currentItem.posArt = value.trim();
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

  const convert = (groups) => {
    const result = [];
    for (const g of groups) {
      const children = convert(g.children);
      const items = g.items.map((it) => it.parsed).filter(Boolean);
      if (items.length === 0 && children.length === 0) continue;
      const name = g.nameLines.join(' ').trim() || g.parentName || 'Titel';
      result.push({
        title_no: formatOzGaeb2000(g.ozRaw, stufeLengths, 0) || null,
        name,
        kind: g.kind || 'titel',
        items,
        children,
      });
    }
    return result;
  };

  const tree = finalizeTree(convert(rootGroups));
  if (!tree) throw new HttpError(400, 'In der GAEB-2000-Datei wurden keine Leistungspositionen gefunden.');
  return { ...tree, header, format: 'GAEB 2000' };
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
