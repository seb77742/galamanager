import { HttpError } from './utils.js';

// Kalkulation mit Zuschlagskalkulation 1 und 2
// Teilleistungen / Kostenarten: Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung
// (interner Schlüssel der bisherigen Kostenart "Fremdleistung" bleibt 'fremdunternehmer').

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
export const KALK_CATEGORY_LABELS = Object.fromEntries(KALK_CATEGORIES.map((c) => [c.key, c.label]));
export const KALK_ANSATZ_METHODS = ['zuschlag1', 'zuschlag2'];
export const KALK_DISTRIBUTIONS = ['gleich', 'ungleich'];
export const KALK_BGK_KEYS = ['lohn_geraete', 'lohn_rest', ...KALK_CATEGORY_KEYS.filter((k) => k !== 'lohn')];

export const KALK_DOC_TYPES = ['kostenvoranschlag', 'angebot', 'auftragsbestaetigung'];
export const KALK_DOC_PREFIX = {
  kostenvoranschlag: 'KV',
  angebot: 'AN',
  auftragsbestaetigung: 'AB',
};
export const KALK_DOC_LABELS = {
  kostenvoranschlag: 'Kostenvoranschlag',
  angebot: 'Angebot',
  auftragsbestaetigung: 'Auftragsbestätigung',
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

// Standard-Kalkulationsansatz (BGK je Kostenart, AGK und WuG, Pflanzen, Deckungsbeitrag)
export function defaultAnsatz(method = 'zuschlag1') {
  return {
    method: KALK_ANSATZ_METHODS.includes(method) ? method : 'zuschlag1',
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

function cloneAnsatz(a) {
  return {
    ...a,
    gleich: { ...a.gleich },
    bgk: { ...a.bgk },
    agk: { ...a.agk },
    wug: { ...a.wug },
  };
}

function parseJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return typeof value === 'object' ? value : null;
}

function safeNumber(value, fallback, { min = 0, max = 100000000 } = {}) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(String(value).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) return fallback;
  return round2(n);
}

function safeObject(value) {
  const v = parseJson(value);
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

// Gespeicherten Ansatz robust in die vollständige Struktur überführen (Fallback: Standardwerte)
export function normalizeStoredAnsatz(raw) {
  const r = safeObject(raw);
  const method = KALK_ANSATZ_METHODS.includes(r.method) ? r.method : 'zuschlag1';
  const d = defaultAnsatz(method);
  const distribution = KALK_DISTRIBUTIONS.includes(r.distribution) ? r.distribution : d.distribution;
  const equal = safeObject(r.gleich);
  const bgk = safeObject(r.bgk);
  const agk = safeObject(r.agk);
  const wug = safeObject(r.wug);
  const out = cloneAnsatz(d);
  out.method = method;
  out.distribution = distribution;
  out.gleich = {
    bgk: safeNumber(equal.bgk, d.gleich.bgk, { max: 1000 }),
    agk: safeNumber(equal.agk, d.gleich.agk, { max: 1000 }),
    wug: safeNumber(equal.wug, d.gleich.wug, { max: 1000 }),
  };
  for (const key of KALK_BGK_KEYS) {
    out.bgk[key] = safeNumber(bgk[key], d.bgk[key], { max: 1000 });
  }
  for (const key of KALK_CATEGORY_KEYS) {
    out.agk[key] = safeNumber(agk[key], d.agk[key], { max: 1000 });
    out.wug[key] = safeNumber(wug[key], d.wug[key], { max: 1000 });
  }
  out.agk_pct = safeNumber(r.agk_pct, d.agk_pct, { max: 1000 });
  out.wug_pct = safeNumber(r.wug_pct, d.wug_pct, { max: 1000 });
  out.plant_mode = r.plant_mode === 'katalog_vk' ? 'katalog_vk' : 'kalkulieren';
  out.ek_rabatt_pct = safeNumber(r.ek_rabatt_pct, d.ek_rabatt_pct, { max: 100 });
  out.vk_rabatt_pct = safeNumber(r.vk_rabatt_pct, d.vk_rabatt_pct, { max: 100 });
  out.fixkosten_pct_umsatz = safeNumber(r.fixkosten_pct_umsatz, d.fixkosten_pct_umsatz, { max: 100 });
  out.soll_db_std = safeNumber(r.soll_db_std, d.soll_db_std, { max: 1000000 });
  out.ziel_db_std = safeNumber(r.ziel_db_std, d.ziel_db_std, { max: 1000000 });
  return out;
}

export const DEFAULT_BIDDER = 'Sebastian Abel, In der Clamm 14, 68766 Hockenheim';

// Datum (DATE) einheitlich als YYYY-MM-DD oder null zurückgeben
export function isoDateOnly(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());
  return match ? match[1] : null;
}

export const KALK_STATUSES = [
  'angebot_in_bearbeitung',
  'angebot_abgegeben',
  'auftrag_erhalten',
  'auftrag_nicht_erhalten',
];
export const DEFAULT_KALK_STATUS = 'angebot_in_bearbeitung';

export function normalizeKalkulation(row) {
  if (!row) return row;
  const bidder = row.bidder === null || row.bidder === undefined ? '' : String(row.bidder).trim();
  return {
    ...row,
    bidder: bidder || DEFAULT_BIDDER,
    tender_date: isoDateOnly(row.tender_date),
    ansatz: normalizeStoredAnsatz(row.ansatz),
    vat_rate: Number(row.vat_rate) || 0,
    status: KALK_STATUSES.includes(row.status) ? row.status : DEFAULT_KALK_STATUS,
  };
}

export function normalizeComponent(row) {
  return {
    ...row,
    quantity: Number(row.quantity) || 0,
    unit_cost: Number(row.unit_cost) || 0,
  };
}

function readPct(value, fallback, label, max = 1000) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(String(value).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > max) {
    throw new HttpError(400, `${label} muss zwischen 0 und ${max} liegen.`);
  }
  return round2(n);
}

// Ansatz aus Request-Eingaben prüfen und vollständig normalisieren; fehlende Felder kommen aus `base`
export function parseAnsatzInput(input, base = defaultAnsatz()) {
  const b = input && typeof input === 'object' ? input : {};
  const out = cloneAnsatz(normalizeStoredAnsatz(base));
  if (b.method !== undefined) {
    if (!KALK_ANSATZ_METHODS.includes(b.method)) {
      throw new HttpError(400, 'Bitte das Kalkulationsverfahren wählen (Zuschlagskalkulation 1 oder 2).');
    }
    out.method = b.method;
  }
  if (b.distribution !== undefined) {
    if (!KALK_DISTRIBUTIONS.includes(b.distribution)) {
      throw new HttpError(400, 'Bitte die Verteilung wählen (gleichbelastend oder ungleichbelastend).');
    }
    out.distribution = b.distribution;
  }
  const equal = b.gleich && typeof b.gleich === 'object' ? b.gleich : {};
  out.gleich.bgk = readPct(equal.bgk, out.gleich.bgk, 'Zuschlag BGK (gleichbelastend)');
  out.gleich.agk = readPct(equal.agk, out.gleich.agk, 'Zuschlag AGK (gleichbelastend)');
  out.gleich.wug = readPct(equal.wug, out.gleich.wug, 'Zuschlag WuG (gleichbelastend)');

  const bgk = b.bgk && typeof b.bgk === 'object' ? b.bgk : {};
  const bgkLabels = {
    lohn_geraete: 'BGK Lohn – Gemeinkostengeräte/Kleingeräte',
    lohn_rest: 'BGK Lohn – variable Restgemeinkosten/sonstige Kosten',
    geraet: 'BGK Gerät',
    material: 'BGK Material',
    sonstiges: 'BGK Sonstiges',
    pflanze: 'BGK Pflanze',
    entsorgung: 'BGK Entsorgung',
    fremdunternehmer: 'BGK Fremdleistung',
  };
  for (const key of KALK_BGK_KEYS) {
    out.bgk[key] = readPct(bgk[key], out.bgk[key], bgkLabels[key]);
  }
  const agk = b.agk && typeof b.agk === 'object' ? b.agk : {};
  const wug = b.wug && typeof b.wug === 'object' ? b.wug : {};
  for (const key of KALK_CATEGORY_KEYS) {
    const label = KALK_CATEGORY_LABELS[key];
    out.agk[key] = readPct(agk[key], out.agk[key], `AGK ${label}`);
    out.wug[key] = readPct(wug[key], out.wug[key], `WuG ${label}`);
  }
  out.agk_pct = readPct(b.agk_pct, out.agk_pct, 'Zuschlag AGK in % der Herstellkosten');
  out.wug_pct = readPct(b.wug_pct, out.wug_pct, 'Zuschlag WuG in % der Selbstkosten');
  if (b.plant_mode !== undefined) {
    if (!['kalkulieren', 'katalog_vk'].includes(b.plant_mode)) {
      throw new HttpError(400, 'Bitte die Preisberechnung für Pflanzen wählen (kalkulieren oder Katalogpreis abzgl. VK-Rabatt).');
    }
    out.plant_mode = b.plant_mode;
  }
  out.ek_rabatt_pct = readPct(b.ek_rabatt_pct, out.ek_rabatt_pct, 'EK-Rabatt Pflanzen (%)', 100);
  out.vk_rabatt_pct = readPct(b.vk_rabatt_pct, out.vk_rabatt_pct, 'VK-Rabatt Pflanzen (%)', 100);
  out.fixkosten_pct_umsatz = readPct(b.fixkosten_pct_umsatz, out.fixkosten_pct_umsatz, 'Fixkosten (AGK) in % vom Umsatz', 100);
  out.soll_db_std = readPct(b.soll_db_std, out.soll_db_std, 'Soll-DB je Stunde', 1000000);
  out.ziel_db_std = readPct(b.ziel_db_std, out.ziel_db_std, 'Ziel-DB je Stunde', 1000000);
  return out;
}

function normalizeStoredOverride(raw) {
  const r = parseJson(raw);
  if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
  const hasRates =
    (r.bgk && typeof r.bgk === 'object') ||
    (r.agk && typeof r.agk === 'object') ||
    (r.wug && typeof r.wug === 'object') ||
    r.agk_pct !== undefined ||
    r.wug_pct !== undefined;
  if (!hasRates) return null;
  return {
    bgk: safeObject(r.bgk),
    agk: safeObject(r.agk),
    wug: safeObject(r.wug),
    agk_pct: r.agk_pct === undefined || r.agk_pct === null ? undefined : safeNumber(r.agk_pct, 0, { max: 1000 }),
    wug_pct: r.wug_pct === undefined || r.wug_pct === null ? undefined : safeNumber(r.wug_pct, 0, { max: 1000 }),
  };
}

// Effektive Zuschlagssätze einer Kostenart für den LV-Ansatz bzw. eine Position mit abweichenden Zuschlägen
export function effectiveRates(ansatz, category, override = null) {
  const a = normalizeStoredAnsatz(ansatz);
  const ov = normalizeStoredOverride(override);
  let bgk;
  if (ov && ov.bgk[category] !== undefined) bgk = Number(ov.bgk[category]) || 0;
  else if (a.distribution === 'gleich') bgk = a.gleich.bgk;
  else if (category === 'lohn') bgk = a.bgk.lohn_geraete + a.bgk.lohn_rest;
  else bgk = a.bgk[category];

  let agk;
  let wug;
  if (a.method === 'zuschlag2') {
    agk = ov && ov.agk_pct !== undefined ? ov.agk_pct : a.agk_pct;
    wug = ov && ov.wug_pct !== undefined ? ov.wug_pct : a.wug_pct;
  } else {
    if (ov && ov.agk[category] !== undefined) agk = Number(ov.agk[category]) || 0;
    else agk = a.distribution === 'gleich' ? a.gleich.agk : a.agk[category];
    if (ov && ov.wug[category] !== undefined) wug = Number(ov.wug[category]) || 0;
    else wug = a.distribution === 'gleich' ? a.gleich.wug : a.wug[category];
  }
  return { bgk: Number(bgk) || 0, agk: Number(agk) || 0, wug: Number(wug) || 0 };
}

// Positions-Ansatz (abweichende Zuschläge) aus Request prüfen und vollständig speichern
export function parsePositionOverride(input, lvAnsatz) {
  const a = normalizeStoredAnsatz(lvAnsatz);
  const b = input && typeof input === 'object' ? input : {};
  const out = { bgk: {}, agk: {}, wug: {}, agk_pct: a.agk_pct, wug_pct: a.wug_pct };
  for (const key of KALK_CATEGORY_KEYS) {
    const eff = effectiveRates(a, key);
    const label = KALK_CATEGORY_LABELS[key];
    out.bgk[key] = readPct(b.bgk?.[key], eff.bgk, `BGK ${label}`);
    out.agk[key] = readPct(b.agk?.[key], eff.agk, `AGK ${label}`);
    out.wug[key] = readPct(b.wug?.[key], eff.wug, `WuG ${label}`);
  }
  out.agk_pct = readPct(b.agk_pct, a.agk_pct, 'AGK in % der Herstellkosten');
  out.wug_pct = readPct(b.wug_pct, a.wug_pct, 'WuG in % der Selbstkosten');
  return out;
}

function lohnHours(component) {
  if (component.category !== 'lohn') return 0;
  const qty = Number(component.quantity) || 0;
  const unit = String(component.unit || '').trim().toLowerCase();
  if (/^min/.test(unit)) return qty / 60;
  return qty;
}

/**
 * Differenzierte Zuschlagskalkulation:
 * - Bestandteile (Teilleistungen) je LV-Position mit Menge (gesamt für die Position) und Einzelkostenpreis (netto/Einheit)
 * - Pflanzen: "kalkulieren" (EK-Rabatt auf Katalogpreis, danach Zuschläge) oder "katalog_vk" (Katalogpreis abzgl. VK-Rabatt, ohne Zuschläge)
 * - Zuschlagskalkulation 1: EKT + BGK (% EKT) + AGK (% EKT) + WuG (% EKT) = Kalkulationspreis;
 *   zusätzlich Deckungsbeitragsrechnung (Umsatz − Herstellkosten = DB; Fixkosten/AGK in % Umsatz bzw. Soll-DB/Ziel-DB je Stunde)
 * - Zuschlagskalkulation 2: EKT + BGK (% EKT) = Herstellkosten; + AGK (% HK) = Selbstkosten; + WuG (% SK) = Kalkulationspreis
 * - LV-Ansatz (ansatz) und positionsweise abweichende Zuschläge (ansatz_override)
 */
export function calcKalkulation(kalk, positions) {
  const k = normalizeKalkulation(kalk);
  const ansatz = k.ansatz;
  const method = ansatz.method;
  const catMap = new Map(
    KALK_CATEGORIES.map((c) => {
      const r = effectiveRates(ansatz, c.key);
      return [
        c.key,
        {
          category: c.key,
          label: c.label,
          rate_bgk: r.bgk,
          rate_agk: r.agk,
          rate_wug: r.wug,
          item_count: 0,
          baseRaw: 0,
          bgkRaw: 0,
          agkRaw: 0,
          wugRaw: 0,
          netRaw: 0,
        },
      ];
    })
  );

  const calcPositions = (positions || []).map((rawPos) => {
    const override = normalizeStoredOverride(rawPos.ansatz_override);
    const quantity = Number(rawPos.quantity) || 0;
    const sums = { base: 0, bgk: 0, agk: 0, wug: 0, net: 0 };
    let lohnAnsatzHours = 0;
    const hasPriceOverride =
      rawPos.price_override !== null && rawPos.price_override !== undefined && rawPos.price_override !== '';
    const priceOverride = hasPriceOverride ? round2(Number(rawPos.price_override) || 0) : null;

    // Bestandteile (Teilleistungen) kalkulieren EINE Einheit der LV-Position (Mengen = Mengen-/Zeitansatz je LE)
    const components = (rawPos.components || []).map((rawComp) => {
      const comp = normalizeComponent(rawComp);
      const cat = catMap.get(comp.category) || catMap.get('sonstiges');
      let rates = effectiveRates(ansatz, comp.category, override);
      const isPlant = comp.category === 'pflanze';
      let baseUnitPrice = comp.unit_cost;
      let plantMode = null;
      if (isPlant) {
        plantMode = ansatz.plant_mode;
        if (plantMode === 'katalog_vk') {
          baseUnitPrice = comp.unit_cost * (1 - ansatz.vk_rabatt_pct / 100);
          rates = { bgk: 0, agk: 0, wug: 0 };
        } else {
          baseUnitPrice = comp.unit_cost * (1 - ansatz.ek_rabatt_pct / 100);
        }
      }
      // EKT-Anteil je Einheit der LV-Position (Menge je LE × EKT-Preis je Einheit)
      const base = round2(comp.quantity * baseUnitPrice);
      let bgkAmt = 0;
      let agkAmt = 0;
      let wugAmt = 0;
      let net = base;
      if (method === 'zuschlag2') {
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
      // Kostenarten-Summen für das gesamte LV = Anteil je LE × LV-Menge der Position
      cat.item_count += 1;
      cat.baseRaw += quantity * base;
      cat.bgkRaw += quantity * bgkAmt;
      cat.agkRaw += quantity * agkAmt;
      cat.wugRaw += quantity * wugAmt;
      cat.netRaw += quantity * net;
      sums.base += base;
      sums.bgk += bgkAmt;
      sums.agk += agkAmt;
      sums.wug += wugAmt;
      sums.net += net;
      lohnAnsatzHours += lohnHours(comp);
      return {
        ...comp,
        category_label: cat.label,
        plant_mode: plantMode,
        base_unit_price: round4(baseUnitPrice),
        bgk_pct: rates.bgk,
        agk_pct: rates.agk,
        wug_pct: rates.wug,
        // Alle Beträge der Bestandteile beziehen sich auf EINE Einheit der LV-Position
        base_cost: base,
        bgk_amount: bgkAmt,
        agk_amount: agkAmt,
        wug_amount: wugAmt,
        surcharge_amount: round2(bgkAmt + agkAmt + wugAmt),
        surcharge_pct: round2(rates.bgk + rates.agk + rates.wug),
        herstellkosten: round2(base + bgkAmt),
        selbstkosten: round2(base + bgkAmt + agkAmt),
        net_price: net,
        unit_price: net,
        total_price: round2(quantity * net),
      };
    });

    const position = { ...rawPos };
    delete position.components;
    const einzelkosten = round2(sums.base);
    const bgk = round2(sums.bgk);
    const agk = round2(sums.agk);
    const wug = round2(sums.wug);
    const componentNet = round2(sums.net);
    // EP netto: aus Bestandteilen kalkuliert oder manuell überschrieben (price_override)
    const unit_price = hasPriceOverride ? priceOverride : componentNet;
    const price_adjustment = round2(unit_price - componentNet);
    const herstellkosten = round2(einzelkosten + bgk);
    const selbstkosten = round2(herstellkosten + agk);
    const total_price = round2(quantity * unit_price);
    return {
      ...position,
      ansatz_override: override,
      quantity,
      price_override: hasPriceOverride ? priceOverride : null,
      has_price_override: hasPriceOverride,
      components,
      component_count: components.length,
      calculated: components.length > 0 || hasPriceOverride,
      has_custom_ansatz: Boolean(override),
      // Werte je Einheit der LV-Position (EP-Anteile)
      einzelkosten,
      bgk,
      agk,
      wug,
      component_net: componentNet,
      price_adjustment,
      zuschlag: round2(unit_price - einzelkosten),
      herstellkosten,
      selbstkosten,
      unit_price,
      // Gesamtpreis der Position = LV-Menge × EP netto
      netto: total_price,
      total_price,
      lohn_hours: round2(quantity * lohnAnsatzHours),
    };
  });

  const categories = KALK_CATEGORIES.map((c) => {
    const cat = catMap.get(c.key);
    const base = round2(cat.baseRaw);
    const bgk = round2(cat.bgkRaw);
    const agk = round2(cat.agkRaw);
    const wug = round2(cat.wugRaw);
    const net = round2(cat.netRaw);
    return {
      category: cat.category,
      label: cat.label,
      rate_bgk: cat.rate_bgk,
      rate_agk: cat.rate_agk,
      rate_wug: cat.rate_wug,
      item_count: cat.item_count,
      base,
      bgk,
      agk,
      wug,
      surcharge: round2(bgk + agk + wug),
      net,
    };
  });

  const base_total = round2(categories.reduce((s, c) => s + c.base, 0));
  const bgk_total = round2(categories.reduce((s, c) => s + c.bgk, 0));
  const agk_total = round2(categories.reduce((s, c) => s + c.agk, 0));
  const wug_total = round2(categories.reduce((s, c) => s + c.wug, 0));
  const component_net_total = round2(categories.reduce((s, c) => s + c.net, 0));
  const herstellkosten_total = round2(base_total + bgk_total);
  const selbstkosten_total = round2(herstellkosten_total + agk_total);
  // Gesamtpreis aus den Positions-Gesamtpreisen (LV-Menge × EP netto) – LV/Auftrag/PDF sind exakt diese Summe
  const net_total = round2(calcPositions.reduce((s, p) => s + (Number(p.total_price) || 0), 0));
  // Manuelle EP-Überschreibungen (price_override) als eigene Preisabweichung ausweisen
  const price_adjustment_total = round2(net_total - component_net_total);
  const surcharge_total = round2(
    categories.reduce((s, c) => s + c.surcharge, 0) + price_adjustment_total
  );
  const vat_rate = Number(k.vat_rate) || 0;
  const vat_amount = round2((net_total * vat_rate) / 100);
  const gross_total = round2(net_total + vat_amount);
  const lohn_hours = round2(calcPositions.reduce((s, p) => s + (Number(p.lohn_hours) || 0), 0));
  const calculated = calcPositions.filter((p) => p.calculated).length;

  // Deckungsbeitragsrechnung (Zuschlagskalkulation 1)
  let db = null;
  if (method === 'zuschlag1') {
    const umsatz = net_total;
    const deckungsbeitrag = round2(umsatz - herstellkosten_total);
    const fixkosten = round2((umsatz * ansatz.fixkosten_pct_umsatz) / 100);
    const ergebnis_fixkosten = round2(deckungsbeitrag - fixkosten);
    const soll_db_ergebnis = round2(deckungsbeitrag - ansatz.soll_db_std * lohn_hours);
    const ziel_db_ergebnis = round2(deckungsbeitrag - ansatz.ziel_db_std * lohn_hours);
    db = {
      umsatz,
      herstellkosten: herstellkosten_total,
      deckungsbeitrag,
      fixkosten_pct_umsatz: ansatz.fixkosten_pct_umsatz,
      fixkosten,
      ergebnis_fixkosten,
      baustellenstunden: lohn_hours,
      soll_db_std: ansatz.soll_db_std,
      soll_db_ergebnis,
      ziel_db_std: ansatz.ziel_db_std,
      ziel_db_ergebnis,
      soll_db_stunden: ansatz.soll_db_std > 0 ? round2(deckungsbeitrag / ansatz.soll_db_std) : null,
      ziel_db_stunden: ansatz.ziel_db_std > 0 ? round2(deckungsbeitrag / ansatz.ziel_db_std) : null,
    };
  }

  return {
    positions: calcPositions,
    categories,
    method,
    distribution: ansatz.distribution,
    base_total,
    bgk_total,
    agk_total,
    wug_total,
    surcharge_total,
    herstellkosten_total,
    selbstkosten_total,
    component_net_total,
    price_adjustment_total,
    net_total,
    vat_rate,
    vat_amount,
    gross_total,
    position_count: calcPositions.length,
    calculated_position_count: calculated,
    open_position_count: calcPositions.length - calculated,
    lohn_hours,
    db,
  };
}
