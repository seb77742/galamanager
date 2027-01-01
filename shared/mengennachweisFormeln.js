// Formeln und Mengen-Soll/Ist-Vergleich für den Mengennachweis (gemeinsam für Frontend und Backend)
import { sortiereNachOrdnungszahl } from './ordnungszahl.js';

const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function fmtNumber(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return String(n ?? '');
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(v);
}

export const REFERENCE_KINDS = [
  { value: 'menge', label: 'Mengenzeile' },
  { value: 'hilfswert', label: 'Hilfswert (H) – zählt nicht zur Positionsmenge' },
  { value: 'kommentar', label: 'Kommentarzeile' },
];

const ANZAHL_FIELD = { key: 'anzahl', label: 'Anzahl', default: 1, unit: '' };

export const MENGEN_FORMELN = [
  {
    key: 'laenge',
    label: 'Länge',
    defaultUnit: 'm',
    fields: [
      { key: 'laenge', label: 'Länge', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => v.laenge * (v.anzahl ?? 1),
  },
  {
    key: 'rechteck',
    label: 'Rechteck / Fläche',
    defaultUnit: 'm²',
    fields: [
      { key: 'laenge', label: 'Länge', unit: 'm' },
      { key: 'breite', label: 'Breite', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => v.laenge * v.breite * (v.anzahl ?? 1),
  },
  {
    key: 'dreieck',
    label: 'Dreieck / Fläche',
    defaultUnit: 'm²',
    fields: [
      { key: 'grundseite', label: 'Grundseite', unit: 'm' },
      { key: 'hoehe', label: 'Höhe', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => 0.5 * v.grundseite * v.hoehe * (v.anzahl ?? 1),
  },
  {
    key: 'trapez',
    label: 'Trapez / Fläche',
    defaultUnit: 'm²',
    fields: [
      { key: 'seite_a', label: 'Seite a', unit: 'm' },
      { key: 'seite_b', label: 'Seite b', unit: 'm' },
      { key: 'hoehe', label: 'Höhe', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => ((v.seite_a + v.seite_b) / 2) * v.hoehe * (v.anzahl ?? 1),
  },
  {
    key: 'kreis',
    label: 'Kreis / Rundfläche',
    defaultUnit: 'm²',
    fields: [
      { key: 'durchmesser', label: 'Durchmesser', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => (Math.PI / 4) * v.durchmesser * v.durchmesser * (v.anzahl ?? 1),
  },
  {
    key: 'quader',
    label: 'Quader / Volumen',
    defaultUnit: 'm³',
    fields: [
      { key: 'laenge', label: 'Länge', unit: 'm' },
      { key: 'breite', label: 'Breite', unit: 'm' },
      { key: 'hoehe', label: 'Höhe', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => v.laenge * v.breite * v.hoehe * (v.anzahl ?? 1),
  },
  {
    key: 'zylinder',
    label: 'Zylinder / Rundvolumen',
    defaultUnit: 'm³',
    fields: [
      { key: 'durchmesser', label: 'Durchmesser', unit: 'm' },
      { key: 'hoehe', label: 'Höhe', unit: 'm' },
      ANZAHL_FIELD,
    ],
    calc: (v) => (Math.PI / 4) * v.durchmesser * v.durchmesser * v.hoehe * (v.anzahl ?? 1),
  },
  {
    key: 'anzahl',
    label: 'Stückzahl',
    defaultUnit: 'Stück',
    fields: [{ key: 'anzahl', label: 'Anzahl', default: 1, unit: '' }],
    calc: (v) => v.anzahl,
  },
  {
    key: 'freie_formel',
    label: 'Freie Formel',
    defaultUnit: '',
    fields: [
      {
        key: 'ausdruck',
        label: 'Rechenausdruck',
        type: 'text',
        placeholder: 'z. B. (12,5 * 4,2) - (3 * 2)',
      },
    ],
    calc: (v) => evalAusdruck(v.ausdruck),
  },
  {
    key: 'freie_menge',
    label: 'Freie Menge',
    defaultUnit: '',
    fields: [{ key: 'menge', label: 'Menge', unit: '' }],
    calc: (v) => v.menge,
  },
  {
    key: 'kommentar',
    label: 'Kommentarzeile',
    defaultUnit: '',
    fields: [],
    calc: () => 0,
  },
];

export const MENGEN_FORMEL_MAP = Object.fromEntries(MENGEN_FORMELN.map((f) => [f.key, f]));

export function getMengenFormel(key) {
  return MENGEN_FORMEL_MAP[key] || null;
}

// Sicherer Rechenausdruck-Parser: Zahlen (auch mit Komma), + - * / und Klammern
function evalAusdruck(expr) {
  const s = String(expr ?? '').trim().replace(/,/g, '.');
  if (!s) throw new Error('Bitte einen Rechenausdruck angeben.');
  if (s.length > 200) throw new Error('Der Rechenausdruck ist zu lang.');
  if (!/^[0-9+\-*/().\s]+$/.test(s)) {
    throw new Error('Der Rechenausdruck enthält ungültige Zeichen (erlaubt: Zahlen, + - * / und Klammern).');
  }
  let pos = 0;
  const skipWs = () => {
    while (pos < s.length && /\s/.test(s[pos])) pos += 1;
  };
  const parseFactor = () => {
    skipWs();
    if (s[pos] === '+') {
      pos += 1;
      return parseFactor();
    }
    if (s[pos] === '-') {
      pos += 1;
      return -parseFactor();
    }
    if (s[pos] === '(') {
      pos += 1;
      const v = parseExpr();
      skipWs();
      if (s[pos] !== ')') throw new Error('Klammer im Rechenausdruck nicht geschlossen.');
      pos += 1;
      return v;
    }
    const start = pos;
    while (pos < s.length && /[0-9.]/.test(s[pos])) pos += 1;
    if (start === pos) throw new Error('Der Rechenausdruck ist unvollständig.');
    const num = Number(s.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('Eine Zahl im Rechenausdruck ist ungültig.');
    return num;
  };
  const parseTerm = () => {
    let v = parseFactor();
    skipWs();
    while (pos < s.length && (s[pos] === '*' || s[pos] === '/')) {
      const op = s[pos];
      pos += 1;
      const r = parseFactor();
      if (op === '/') {
        if (r === 0) throw new Error('Division durch 0 im Rechenausdruck.');
        v /= r;
      } else {
        v *= r;
      }
      skipWs();
    }
    return v;
  };
  const parseExpr = () => {
    let v = parseTerm();
    skipWs();
    while (pos < s.length && (s[pos] === '+' || s[pos] === '-')) {
      const op = s[pos];
      pos += 1;
      const r = parseTerm();
      v = op === '+' ? v + r : v - r;
      skipWs();
    }
    return v;
  };
  const value = parseExpr();
  skipWs();
  if (pos < s.length) throw new Error('Der Rechenausdruck ist ungültig.');
  return value;
}

// REB-Ansatzmuster je Formel (REB 23.003: Rechenzeichen +, -, *, / und Klammern)
export const MENGEN_FORMEL_REB = {
  laenge: 'Länge * Anzahl',
  rechteck: 'Länge * Breite * Anzahl',
  dreieck: '0,5 * Grundseite * Höhe * Anzahl',
  trapez: '(Seite a + Seite b) / 2 * Höhe * Anzahl',
  kreis: '0,7854 * Durchmesser² * Anzahl',
  quader: 'Länge * Breite * Höhe * Anzahl',
  zylinder: '0,7854 * Durchmesser² * Höhe * Anzahl',
  anzahl: 'Anzahl',
  freie_formel: 'Rechenausdruck (+, −, *, /, Klammern)',
  freie_menge: 'Menge',
  kommentar: '–',
};

// Rechenansatz mit den tatsächlichen Werten im REB-Format, z. B. „12,5 * 4,2 * 2“
export function formatMengenRebAusdruck(key, values = {}) {
  const v = values || {};
  const num = (k) => {
    const raw = v[k];
    if (raw === undefined || raw === null || String(raw).trim() === '') return '';
    const n = Number(String(raw).trim().replace(',', '.'));
    return Number.isFinite(n) ? fmtNumber(n) : String(raw).trim();
  };
  const anzahl = () => {
    const raw = v.anzahl;
    if (raw === undefined || raw === null || String(raw).trim() === '') return '';
    const n = Number(String(raw).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n === 1) return '';
    return ` * ${fmtNumber(n)}`;
  };
  switch (key) {
    case 'laenge': {
      const l = num('laenge');
      return l ? `${l}${anzahl()}` : '';
    }
    case 'rechteck': {
      const l = num('laenge');
      const b = num('breite');
      return l && b ? `${l} * ${b}${anzahl()}` : '';
    }
    case 'dreieck': {
      const g = num('grundseite');
      const h = num('hoehe');
      return g && h ? `0,5 * ${g} * ${h}${anzahl()}` : '';
    }
    case 'trapez': {
      const a = num('seite_a');
      const b = num('seite_b');
      const h = num('hoehe');
      return a && b && h ? `(${a} + ${b}) / 2 * ${h}${anzahl()}` : '';
    }
    case 'kreis': {
      const d = num('durchmesser');
      return d ? `0,7854 * ${d} * ${d}${anzahl()}` : '';
    }
    case 'quader': {
      const l = num('laenge');
      const b = num('breite');
      const h = num('hoehe');
      return l && b && h ? `${l} * ${b} * ${h}${anzahl()}` : '';
    }
    case 'zylinder': {
      const d = num('durchmesser');
      const h = num('hoehe');
      return d && h ? `0,7854 * ${d} * ${d} * ${h}${anzahl()}` : '';
    }
    case 'anzahl':
      return num('anzahl');
    case 'freie_formel':
      return String(v.ausdruck ?? '').trim();
    case 'freie_menge':
      return num('menge');
    default:
      return '';
  }
}

// Formel auswerten: liefert gerundete Menge, bereinigte Werte, Standard-Einheit und REB-Ansatz
export function evaluateMengenFormel(key, values = {}) {
  const def = getMengenFormel(key);
  if (!def) throw new Error('Unbekannte Formel.');
  if (key === 'kommentar') return { quantity: 0, values: {}, unit: def.defaultUnit || '', ansatz: '' };
  const parsed = {};
  for (const f of def.fields) {
    if (f.type === 'text') {
      const text = String(values?.[f.key] ?? '').trim();
      if (!text) throw new Error(`Bitte „${f.label}“ angeben.`);
      parsed[f.key] = text;
    } else {
      const raw = values?.[f.key];
      const isEmpty = raw === undefined || raw === null || String(raw).trim() === '';
      const n = isEmpty ? f.default ?? NaN : Number(String(raw).trim().replace(',', '.'));
      if (!Number.isFinite(n)) throw new Error(`Bitte „${f.label}“ als Zahl angeben.`);
      if (n < 0) throw new Error(`„${f.label}“ darf nicht negativ sein.`);
      parsed[f.key] = n;
    }
  }
  let quantity;
  try {
    quantity = def.calc(parsed);
  } catch (err) {
    throw new Error(err.message || 'Die Formel konnte nicht berechnet werden.');
  }
  if (!Number.isFinite(quantity)) throw new Error('Die Formel konnte nicht berechnet werden.');
  quantity = round3(quantity);
  if (Math.abs(quantity) > 1e9) throw new Error('Das Ergebnis ist zu groß.');
  return {
    quantity,
    values: parsed,
    unit: def.defaultUnit || '',
    ansatz: formatMengenRebAusdruck(key, parsed),
  };
}

// Klartext der Formel im REB-Format (z. B. „Rechteck / Fläche: 12,5 * 4,2“)
export function formatMengenFormelText(key, values = {}) {
  const def = getMengenFormel(key);
  if (!def) return '';
  if (key === 'kommentar') return def.label;
  const expr = formatMengenRebAusdruck(key, values);
  return expr ? `${def.label}: ${expr}` : def.label;
}

// In einem Mengennachweis verwendete Formeln (mit Anzahl Zeilen und ggf. freien Rechenausdrücken)
export function usedMengenFormeln(items = []) {
  const counts = new Map();
  const expressions = new Map();
  for (const it of items || []) {
    let key = it.formula_key;
    if (!MENGEN_FORMEL_MAP[key]) {
      if (!it.formula) continue;
      key = 'freie_formel';
    }
    counts.set(key, (counts.get(key) || 0) + 1);
    if (key === 'freie_formel') {
      const expr = String(it.formula_values?.ausdruck || it.formula || '').trim();
      if (!expr) continue;
      if (!expressions.has(key)) expressions.set(key, []);
      if (!expressions.get(key).includes(expr)) expressions.get(key).push(expr);
    }
  }
  return MENGEN_FORMELN.filter((def) => counts.has(def.key)).map((def) => ({
    key: def.key,
    label: def.label,
    count: counts.get(def.key),
    unit: def.defaultUnit || '',
    reb: MENGEN_FORMEL_REB[def.key] || '',
    expressions: expressions.get(def.key) || [],
  }));
}

// Mengen-Soll/Ist-Vergleich für die ausgewählten Mengennachweise berechnen.
// lvItems: [{ id, position_no, short_text, description, quantity, unit, unit_price }]
// sheets: [{ id, items: [{ lv_item_id, quantity, reference_kind }] }]
export function computeMengenVergleich(lvItems = [], sheets = [], sheetIds = null) {
  const sortedLvItems = sortiereNachOrdnungszahl(lvItems, (li) => li?.position_no);
  const selected =
    sheetIds && sheetIds.length > 0
      ? sheets.filter((s) => sheetIds.map(Number).includes(Number(s.id)))
      : sheets;
  const measuredByItem = new Map();
  const freeLines = [];
  for (const sheet of selected) {
    for (const it of sheet.items || []) {
      if ((it.reference_kind || 'menge') !== 'menge') continue;
      if (!it.lv_item_id) {
        freeLines.push(it);
        continue;
      }
      measuredByItem.set(it.lv_item_id, round3((measuredByItem.get(it.lv_item_id) || 0) + (Number(it.quantity) || 0)));
    }
  }
  const positions = sortedLvItems.map((li) => {
    const lvQty = round3(li.quantity);
    const mnQty = round3(measuredByItem.get(li.id) || 0);
    const diff = round3(mnQty - lvQty);
    const deviationPct = lvQty > 0 ? Math.round((diff / lvQty) * 1000) / 10 : null;
    const warning = lvQty > 0 && Math.abs(deviationPct) > 10;
    const percent = lvQty > 0 ? Math.round((mnQty / lvQty) * 1000) / 10 : null;
    const unitPrice =
      li.unit_price === null || li.unit_price === undefined || li.unit_price === '' ? null : Number(li.unit_price);
    const sollBetrag = unitPrice !== null ? round2(unitPrice * lvQty) : null;
    const istBetrag = unitPrice !== null ? round2(unitPrice * mnQty) : null;
    const betragDiff = unitPrice !== null ? round2(istBetrag - sollBetrag) : null;
    let status = 'offen';
    if (mnQty > 0) status = lvQty > 0 && mnQty + 0.0005 < lvQty ? 'teilweise' : 'voll';
    return {
      lv_item_id: li.id,
      position_no: li.position_no,
      short_text: li.short_text,
      description: li.description,
      title_no: li.title_no || null,
      title_name: li.title_name || null,
      lv_quantity: lvQty,
      measured_quantity: mnQty,
      difference: diff,
      deviation_pct: deviationPct,
      percent,
      warning,
      unit: li.unit || '',
      unit_price: unitPrice,
      soll_betrag: sollBetrag,
      ist_betrag: istBetrag,
      betrag_diff: betragDiff,
      status,
    };
  });
  const priced = positions.filter((p) => p.unit_price !== null);
  const totals = {
    position_count: positions.length,
    measured_count: positions.filter((p) => p.measured_quantity !== 0).length,
    warning_count: positions.filter((p) => p.warning).length,
    free_line_count: freeLines.length,
    free_quantity: round3(freeLines.reduce((s, it) => s + (Number(it.quantity) || 0), 0)),
    soll_betrag: round2(priced.reduce((s, p) => s + (p.soll_betrag || 0), 0)),
    ist_betrag: round2(priced.reduce((s, p) => s + (p.ist_betrag || 0), 0)),
    betrag_diff: round2(priced.reduce((s, p) => s + (p.betrag_diff || 0), 0)),
  };
  return { positions, totals };
}
