// Kalkulation: Kostenarten, Zuschlagssätze und Berechnung der Vorkalkulation (differenzierte Zuschlagskalkulation)
// Eine Vorkalkulation hat ein Leistungsverzeichnis (Gliederungsebenen + Positionen). Jede LV-Position wird über
// Kalkulationsbestandteile (Stammdaten bzw. manuelle Kostenart-Zeilen) kalkuliert.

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

export function normalizeKalkulation(row) {
  if (!row) return row;
  const out = { ...row, vat_rate: Number(row.vat_rate) || 0 };
  for (const c of KALK_CATEGORIES) {
    out[c.surchargeField] = Number(row[c.surchargeField]) || 0;
  }
  return out;
}

export function normalizeComponent(row) {
  return {
    ...row,
    quantity: Number(row.quantity) || 0,
    unit_cost: Number(row.unit_cost) || 0,
  };
}

/**
 * Differenzierte Zuschlagskalkulation auf Basis eines LV (Positionen mit Kalkulationsbestandteilen):
 * - Bestandteil: Einzelkosten = Menge × Einzelkostenpreis (unit_cost, netto), 2 Stellen
 *   Verkaufspreis je Einheit = Einzelkostenpreis × (1 + Zuschlagssatz der Kostenart / 100), 4 Stellen
 *   Verkaufspreis netto = Menge × Verkaufspreis je Einheit, 2 Stellen; Zuschlag = Netto − Einzelkosten
 * - LV-Position: Einzelkosten/Zuschlag/Netto = Summe ihrer Bestandteile (Mengen gelten für die gesamte Position);
 *   Gesamtpreis netto (GP) = Netto; kalkulierter Einheitspreis (EP) = Netto / Menge (4 Stellen)
 * - Kostenart-Summen über alle Bestandteile, daraus Einzelkosten, Zuschläge, Netto gesamt, USt. und Brutto.
 *
 * @param {object} kalk Zeile aus kalkulationen (Zuschlagssätze, USt.)
 * @param {Array} positions LV-Positionen, je Position `components` (Rohzeilen)
 */
export function calcKalkulation(kalk, positions) {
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

  const calcPositions = (positions || []).map((rawPos) => {
    const catAcc = { base: 0, surcharge: 0, net: 0 };
    const components = (rawPos.components || []).map((rawComp) => {
      const comp = normalizeComponent(rawComp);
      const cat = catMap.get(comp.category) || catMap.get('sonstiges');
      const pct = cat.surcharge_pct;
      const unitPrice = round4(comp.unit_cost * (1 + pct / 100));
      const baseCost = round2(comp.quantity * comp.unit_cost);
      const netPrice = round2(comp.quantity * unitPrice);
      const surchargeAmount = round2(netPrice - baseCost);
      cat.item_count += 1;
      cat.base += baseCost;
      cat.surcharge += surchargeAmount;
      cat.net += netPrice;
      catAcc.base += baseCost;
      catAcc.surcharge += surchargeAmount;
      catAcc.net += netPrice;
      return {
        ...comp,
        category_label: cat.label,
        surcharge_pct: pct,
        unit_price: unitPrice,
        base_cost: baseCost,
        surcharge_amount: surchargeAmount,
        net_price: netPrice,
        total_price: netPrice,
      };
    });
    const quantity = Number(rawPos.quantity) || 0;
    const einzelkosten = round2(catAcc.base);
    const zuschlag = round2(catAcc.surcharge);
    const netto = round2(catAcc.net);
    return {
      ...rawPos,
      quantity,
      components,
      component_count: components.length,
      calculated: components.length > 0,
      einzelkosten,
      zuschlag,
      netto,
      unit_price: quantity > 0 ? round4(netto / quantity) : 0,
      total_price: netto,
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
  const calculated = calcPositions.filter((p) => p.calculated).length;

  return {
    positions: calcPositions,
    categories,
    base_total,
    surcharge_total,
    net_total,
    vat_rate,
    vat_amount,
    gross_total,
    position_count: calcPositions.length,
    calculated_position_count: calculated,
    open_position_count: calcPositions.length - calculated,
  };
}
