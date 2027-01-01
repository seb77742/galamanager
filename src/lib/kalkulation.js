// Kalkulation: Teilleistungen/Kostenarten, Arbeitsbereiche, Kalkulationsansatz,
// Zuschlagskalkulation 1 und 2 (BGK/AGK/WuG), Pflanzen EK-/VK-Rabatt, Deckungsbeitrag

export const KALK_CATEGORIES = [
  { key: 'lohn', label: 'Lohn', tone: 'blue' },
  { key: 'geraet', label: 'Gerät', tone: 'amber' },
  { key: 'material', label: 'Material', tone: 'green' },
  { key: 'sonstiges', label: 'Sonstiges', tone: 'gray' },
  { key: 'pflanze', label: 'Pflanze', tone: 'teal' },
  { key: 'entsorgung', label: 'Entsorgung', tone: 'red' },
  { key: 'fremdunternehmer', label: 'Fremdleistung', tone: 'purple' },
];

export const KALK_CATEGORY_KEYS = KALK_CATEGORIES.map((c) => c.key);
export const KALK_CATEGORY_MAP = Object.fromEntries(KALK_CATEGORIES.map((c) => [c.key, c]));
export const KALK_CATEGORY_LABELS = Object.fromEntries(KALK_CATEGORIES.map((c) => [c.key, c.label]));
export const KALK_BGK_KEYS = ['lohn_geraete', 'lohn_rest', ...KALK_CATEGORY_KEYS.filter((k) => k !== 'lohn')];

export const KALK_ANSATZ_METHODS = [
  ['zuschlag1', 'Zuschlagskalkulation 1'],
  ['zuschlag2', 'Zuschlagskalkulation 2'],
];
export const KALK_DISTRIBUTIONS = [
  ['gleich', 'Gleichbelastend'],
  ['ungleich', 'Ungleichbelastend'],
];
export const KALK_UNITS = ['h', 'min', 'm²', 'm³', 'lfm', 'Stück', 'kg', 't', 'l', 'Sack', 'Palette', 'pauschal'];

export const KALK_DOCS = [
  { key: 'kostenvoranschlag', label: 'Kostenvoranschlag', filename: 'Kostenvoranschlag' },
  { key: 'angebot', label: 'Angebot', filename: 'Angebot' },
  { key: 'auftragsbestaetigung', label: 'Auftragsbestätigung', filename: 'Auftragsbestaetigung' },
];
export const KALK_DOC_MAP = Object.fromEntries(KALK_DOCS.map((d) => [d.key, d]));

export const plantModeLabel = (mode) =>
  mode === 'katalog_vk' ? 'Katalogpreis abzgl. VK-Rabatt' : 'Preis kalkulieren (EK-Rabatt + Zuschläge)';

export function defaultAnsatz(method = 'zuschlag1') {
  return {
    method: method === 'zuschlag2' ? 'zuschlag2' : 'zuschlag1',
    distribution: 'ungleich',
    gleich: { bgk: 10, agk: 8, wug: 5 },
    bgk: {
      lohn_geraete: 15,
      lohn_rest: 55,
      geraet: 20,
      material: 8,
      sonstiges: 10,
      pflanze: 10,
      entsorgung: 8,
      fremdunternehmer: 5,
    },
    agk: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, 8])),
    wug: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, 5])),
    agk_pct: 8,
    wug_pct: 5,
    plant_mode: 'kalkulieren',
    ek_rabatt_pct: 0,
    vk_rabatt_pct: 0,
    fixkosten_pct_umsatz: 12,
    soll_db_std: 35,
    ziel_db_std: 45,
  };
}

const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

// Ansatz (z. B. aus API/Arbeitsbereich) in die vollständige Struktur bringen
export function normalizeAnsatz(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const d = defaultAnsatz(r.method);
  const equal = r.gleich && typeof r.gleich === 'object' ? r.gleich : {};
  const bgk = r.bgk && typeof r.bgk === 'object' ? r.bgk : {};
  const agk = r.agk && typeof r.agk === 'object' ? r.agk : {};
  const wug = r.wug && typeof r.wug === 'object' ? r.wug : {};
  return {
    ...d,
    method: r.method === 'zuschlag2' ? 'zuschlag2' : 'zuschlag1',
    distribution: r.distribution === 'gleich' ? 'gleich' : 'ungleich',
    gleich: {
      bgk: num(equal.bgk, d.gleich.bgk),
      agk: num(equal.agk, d.gleich.agk),
      wug: num(equal.wug, d.gleich.wug),
    },
    bgk: Object.fromEntries(KALK_BGK_KEYS.map((k) => [k, num(bgk[k], d.bgk[k])])),
    agk: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, num(agk[k], d.agk[k])])),
    wug: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, num(wug[k], d.wug[k])])),
    agk_pct: num(r.agk_pct, d.agk_pct),
    wug_pct: num(r.wug_pct, d.wug_pct),
    plant_mode: r.plant_mode === 'katalog_vk' ? 'katalog_vk' : 'kalkulieren',
    ek_rabatt_pct: num(r.ek_rabatt_pct, d.ek_rabatt_pct),
    vk_rabatt_pct: num(r.vk_rabatt_pct, d.vk_rabatt_pct),
    fixkosten_pct_umsatz: num(r.fixkosten_pct_umsatz, d.fixkosten_pct_umsatz),
    soll_db_std: num(r.soll_db_std, d.soll_db_std),
    ziel_db_std: num(r.ziel_db_std, d.ziel_db_std),
  };
}

// Effektive Zuschlagssätze einer Kostenart (LV-Ansatz bzw. Positions-Override mit vollständigen Sätzen)
export function effectiveRates(ansatz, category, override = null) {
  const a = normalizeAnsatz(ansatz);
  const ov = override && typeof override === 'object' ? override : null;
  const hasBgk = ov?.bgk && ov.bgk[category] !== undefined && ov.bgk[category] !== null && ov.bgk[category] !== '';
  let bgk;
  if (hasBgk) bgk = num(ov.bgk[category], 0);
  else if (a.distribution === 'gleich') bgk = a.gleich.bgk;
  else if (category === 'lohn') bgk = a.bgk.lohn_geraete + a.bgk.lohn_rest;
  else bgk = a.bgk[category];

  let agk;
  let wug;
  if (a.method === 'zuschlag2') {
    const hasAgkPct = ov && ov.agk_pct !== undefined && ov.agk_pct !== null && ov.agk_pct !== '';
    const hasWugPct = ov && ov.wug_pct !== undefined && ov.wug_pct !== null && ov.wug_pct !== '';
    agk = hasAgkPct ? num(ov.agk_pct, 0) : a.agk_pct;
    wug = hasWugPct ? num(ov.wug_pct, 0) : a.wug_pct;
  } else {
    const hasAgk = ov?.agk && ov.agk[category] !== undefined && ov.agk[category] !== null && ov.agk[category] !== '';
    const hasWug = ov?.wug && ov.wug[category] !== undefined && ov.wug[category] !== null && ov.wug[category] !== '';
    if (hasAgk) agk = num(ov.agk[category], 0);
    else agk = a.distribution === 'gleich' ? a.gleich.agk : a.agk[category];
    if (hasWug) wug = num(ov.wug[category], 0);
    else wug = a.distribution === 'gleich' ? a.gleich.wug : a.wug[category];
  }
  return { bgk: num(bgk, 0), agk: num(agk, 0), wug: num(wug, 0) };
}

// Vollständige, effektive Sätze für Positions-Overrides (Startwerte für die Bearbeitung)
export function overrideFromLV(ansatz) {
  const a = normalizeAnsatz(ansatz);
  const out = { bgk: {}, agk: {}, wug: {}, agk_pct: a.agk_pct, wug_pct: a.wug_pct };
  for (const cat of KALK_CATEGORY_KEYS) {
    const r = effectiveRates(a, cat);
    out.bgk[cat] = r.bgk;
    out.agk[cat] = r.agk;
    out.wug[cat] = r.wug;
  }
  return out;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

// Vorschauberechnung eines Bestandteils je Einheit der LV-Position (identisch zur Serverberechnung):
// quantity = Mengen-/Zeitansatz je LE, unitCost = EKT-Preis je Einheit; Ergebnis = Anteile je LE
export function calcComponent({ category, quantity, unitCost, ansatz, override = null }) {
  const a = normalizeAnsatz(ansatz);
  const qty = Number(quantity) || 0;
  const catalog = Number(unitCost) || 0;
  const isPlant = category === 'pflanze';
  let rates = effectiveRates(a, category, override);
  let baseUnitPrice = catalog;
  let plantMode = null;
  if (isPlant) {
    plantMode = a.plant_mode;
    if (plantMode === 'katalog_vk') {
      baseUnitPrice = catalog * (1 - a.vk_rabatt_pct / 100);
      rates = { bgk: 0, agk: 0, wug: 0 };
    } else {
      baseUnitPrice = catalog * (1 - a.ek_rabatt_pct / 100);
    }
  }
  const base = round2(qty * baseUnitPrice);
  let bgkAmt;
  let agkAmt;
  let wugAmt;
  let net;
  if (a.method === 'zuschlag2') {
    bgkAmt = round2((base * rates.bgk) / 100);
    const hk = round2(base + bgkAmt);
    agkAmt = round2((hk * rates.agk) / 100);
    const sk = round2(hk + agkAmt);
    wugAmt = round2((sk * rates.wug) / 100);
    net = round2(sk + wugAmt);
  } else {
    bgkAmt = round2((base * rates.bgk) / 100);
    agkAmt = round2((base * rates.agk) / 100);
    wugAmt = round2((base * rates.wug) / 100);
    net = round2(base + bgkAmt + agkAmt + wugAmt);
  }
  return {
    baseUnitPrice: round4(baseUnitPrice),
    plantMode,
    rates,
    base,
    bgk: bgkAmt,
    agk: agkAmt,
    wug: wugAmt,
    herstellkosten: round2(base + bgkAmt),
    selbstkosten: round2(base + bgkAmt + agkAmt),
    net,
    epUnit: net,
    surchargePct: round2(rates.bgk + rates.agk + rates.wug),
  };
}

// Status einer Vorkalkulation / eines Angebots
export const KALK_STATUS_OPTIONS = [
  { value: 'angebot_in_bearbeitung', label: 'Angebot in Bearbeitung', tone: 'blue' },
  { value: 'angebot_abgegeben', label: 'Angebot abgegeben', tone: 'amber' },
  { value: 'auftrag_erhalten', label: 'Auftrag erhalten', tone: 'green' },
  { value: 'auftrag_nicht_erhalten', label: 'Auftrag nicht erhalten', tone: 'red' },
];

export function kalkStatusMeta(status) {
  return KALK_STATUS_OPTIONS.find((o) => o.value === status) || KALK_STATUS_OPTIONS[0];
}

export function customerAddress(a) {
  const line2 = [a?.zip, a?.city].filter(Boolean).join(' ');
  return [a?.street, line2].filter(Boolean).join('\n');
}

// --- Externe Quellen für „Aus Stammdaten“ im Bestandteil-Dialog ---
// Materialien/Lagermaterial und Geräte mit hinterlegtem Preis aus den Hauptbereichen
// (Navigation „Material“ bzw. „Geräte“) erscheinen zusätzlich zu den Kalkulations-Stammdaten.
export const EXTERNAL_STAMMDATEN_PREFIX = 'ext:';

export function isExternalStammdatenKey(value) {
  return typeof value === 'string' && value.startsWith(EXTERNAL_STAMMDATEN_PREFIX);
}

export function buildExternalQuellen({
  materialQuellen = [],
  stockQuellen = [],
  deviceQuellen = [],
  kataloge = [],
} = {}) {
  const validPrice = (v) => v !== null && v !== undefined && String(v).trim() !== '';
  const material = [];
  const seenMat = new Set();
  const addMaterial = (key, source, item, rawPrice) => {
    const name = String(item?.name || '').trim();
    if (!name) return;
    const price = Number(rawPrice);
    if (!Number.isFinite(price)) return;
    const unit = String(item?.unit || '').trim();
    const dedupe = `${name.toLowerCase()}|${unit.toLowerCase()}|${price}`;
    if (seenMat.has(dedupe)) return;
    seenMat.add(dedupe);
    material.push({
      key: `${EXTERNAL_STAMMDATEN_PREFIX}${key}`,
      source,
      name,
      unit,
      price,
      note: item?.note || '',
    });
  };
  for (const s of stockQuellen) {
    if (validPrice(s?.price)) addMaterial(`stock-${s.id}`, 'Lagermaterial', s, s.price);
  }
  for (const m of materialQuellen) {
    if (validPrice(m?.price)) addMaterial(`material-${m.id}`, 'Material', m, m.price);
  }

  const geraet = [];
  const seenDev = new Set();
  for (const d of deviceQuellen) {
    if (!validPrice(d?.hourly_rate)) continue;
    const name = String(d?.name || '').trim();
    const price = Number(d.hourly_rate);
    if (!name || !Number.isFinite(price)) continue;
    const dedupe = `${name.toLowerCase()}|${price}`;
    if (seenDev.has(dedupe)) continue;
    seenDev.add(dedupe);
    geraet.push({
      key: `${EXTERNAL_STAMMDATEN_PREFIX}device-${d.id}`,
      source: 'Geräte',
      name,
      unit: 'h',
      price,
      note: d?.note || '',
    });
  }
  // Katalog-Materialien (z. B. je Baustoffhändler), gruppiert nach Katalog
  const katalogGroups = [];
  const seenKatalog = new Set();
  for (const k of kataloge) {
    const items = [];
    for (const a of k?.artikel || k?.articles || []) {
      const name = String(a?.name || '').trim();
      if (!name) continue;
      const price = Number(a?.unit_price ?? a?.price);
      if (!Number.isFinite(price)) continue;
      const unit = String(a?.unit || '').trim();
      const dedupe = `${k?.id}|${name.toLowerCase()}|${unit.toLowerCase()}|${price}`;
      if (seenKatalog.has(dedupe)) continue;
      seenKatalog.add(dedupe);
      const staffelpreise = Array.isArray(a?.staffelpreise)
        ? a.staffelpreise
            .map((s) => ({ min_quantity: Number(s?.min_quantity) || 0, unit_price: Number(s?.unit_price) || 0 }))
            .filter((s) => s.min_quantity > 0)
            .sort((x, y) => x.min_quantity - y.min_quantity)
        : [];
      items.push({
        key: `${EXTERNAL_STAMMDATEN_PREFIX}katalog-${a.id}`,
        category: a?.category || 'material',
        source: k?.name || 'Katalog',
        name,
        unit,
        price,
        article_no: a?.article_no || '',
        matchcode: a?.matchcode || '',
        warengruppe: a?.warengruppe || '',
        supplier: a?.supplier_address_name || a?.supplier_name || '',
        staffelpreise,
        note: a?.note || '',
      });
    }
    if (items.length > 0) {
      katalogGroups.push({ katalog_id: k?.id, name: k?.name || 'Katalog', items });
    }
  }

  return { material, geraet, kataloge: katalogGroups };
}

// Staffelpreis für eine Menge ermitteln: günstigste/höchste Staffel, deren Mindestmenge erreicht ist, sonst Grundpreis
export function resolveStaffelPrice(basePrice, staffelpreise, quantity) {
  const qty = Number(String(quantity ?? '').replace(',', '.'));
  const base = Number(basePrice);
  if (!Array.isArray(staffelpreise) || staffelpreise.length === 0) return base;
  let best = null;
  for (const s of staffelpreise) {
    const min = Number(s?.min_quantity);
    const price = Number(s?.unit_price);
    if (!Number.isFinite(min) || !Number.isFinite(price)) continue;
    if (!Number.isFinite(qty) || qty < min) continue;
    if (!best || min > best.min) best = { min, price };
  }
  return best ? best.price : base;
}
