// Kalkulation: Kostenarten, Zuschlagssätze und Berechnung der Vorkalkulation (differenzierte Zuschlagskalkulation)

export const KALK_CATEGORIES = [
  { key: 'lohn', label: 'Lohn', surchargeField: 'surcharge_lohn', defaultSurcharge: 80 },
  { key: 'material', label: 'Material', surchargeField: 'surcharge_material', defaultSurcharge: 15 },
  { key: 'geraet', label: 'Gerät', surchargeField: 'surcharge_geraet', defaultSurcharge: 20 },
  { key: 'pflanze', label: 'Pflanze', surchargeField: 'surcharge_pflanze', defaultSurcharge: 15 },
  { key: 'fremdunternehmer', label: 'Fremdunternehmer', surchargeField: 'surcharge_fremdunternehmer', defaultSurcharge: 10 },
  { key: 'sonstiges', label: 'Sonstiges', surchargeField: 'surcharge_sonstiges', defaultSurcharge: 10 },
];

export const KALK_CATEGORY_KEYS = KALK_CATEGORIES.map((c) => c.key);
export const KALK_CATEGORY_LABELS = Object.fromEntries(KALK_CATEGORIES.map((c) => [c.key, c.label]));
export const SURCHARGE_FIELDS = KALK_CATEGORIES.map((c) => c.surchargeField);

export const KALK_DOC_TYPES = ['kostenvoranschlag', 'angebot', 'auftragsbestaetigung', 'rechnung'];
export const KALK_DOC_PREFIX = {
  kostenvoranschlag: 'KV',
  angebot: 'AN',
  auftragsbestaetigung: 'AB',
  rechnung: 'RE',
};
export const KALK_DOC_LABELS = {
  kostenvoranschlag: 'Kostenvoranschlag',
  angebot: 'Angebot',
  auftragsbestaetigung: 'Auftragsbestätigung',
  rechnung: 'Rechnung',
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

// Zahlen aus der Datenbank (NUMERIC kommt als String) in Number umwandeln
export function normalizeKalkulation(row) {
  if (!row) return row;
  const out = { ...row, vat_rate: Number(row.vat_rate) || 0 };
  for (const c of KALK_CATEGORIES) {
    out[c.surchargeField] = Number(row[c.surchargeField]) || 0;
  }
  return out;
}

export function normalizeItem(row) {
  return {
    ...row,
    quantity: Number(row.quantity) || 0,
    unit_cost: Number(row.unit_cost) || 0,
  };
}

/**
 * Differenzierte Zuschlagskalkulation:
 * - Einzelkosten je Position = Menge × Einzelkostenpreis (unit_cost, netto)
 * - Verkaufspreis je Einheit = Einzelkostenpreis × (1 + Zuschlagssatz der Kostenart / 100), auf 4 Stellen gerundet
 * - Netto je Position = Menge × Verkaufspreis je Einheit (auf 2 Stellen gerundet)
 * - Zuschlag = Netto − Einzelkosten (Summe der gerundeten Positionswerte)
 * - Summen je Kostenart, Netto gesamt, USt. und Brutto gesamt
 */
export function calcKalkulation(kalk, items) {
  const k = normalizeKalkulation(kalk);
  const catMap = new Map(
    KALK_CATEGORIES.map((c) => [
      c.key,
      {
        category: c.key,
        label: c.label,
        surcharge_pct: Number(k[c.surchargeField]) || 0,
        item_count: 0,
        base: 0,
        surcharge: 0,
        net: 0,
      },
    ])
  );

  const lines = (items || []).map((raw) => {
    const it = normalizeItem(raw);
    const cat = catMap.get(it.category) || catMap.get('sonstiges');
    const pct = cat.surcharge_pct;
    const unitPrice = round4(it.unit_cost * (1 + pct / 100));
    const baseCost = round2(it.quantity * it.unit_cost);
    const netPrice = round2(it.quantity * unitPrice);
    const surchargeAmount = round2(netPrice - baseCost);
    cat.item_count += 1;
    cat.base += baseCost;
    cat.surcharge += surchargeAmount;
    cat.net += netPrice;
    return {
      ...it,
      category_label: cat.label,
      surcharge_pct: pct,
      unit_price: unitPrice,
      base_cost: baseCost,
      surcharge_amount: surchargeAmount,
      net_price: netPrice,
      total_price: netPrice,
    };
  });

  const categories = KALK_CATEGORIES.map((c) => {
    const cat = catMap.get(c.key);
    return { ...cat, base: round2(cat.base), surcharge: round2(cat.surcharge), net: round2(cat.net) };
  });

  const base_total = round2(categories.reduce((sum, c) => sum + c.base, 0));
  const surcharge_total = round2(categories.reduce((sum, c) => sum + c.surcharge, 0));
  const net_total = round2(base_total + surcharge_total);
  const vat_rate = Number(k.vat_rate) || 0;
  const vat_amount = round2((net_total * vat_rate) / 100);
  const gross_total = round2(net_total + vat_amount);

  return {
    items: lines,
    categories,
    base_total,
    surcharge_total,
    net_total,
    vat_rate,
    vat_amount,
    gross_total,
  };
}
