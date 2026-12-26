// Kalkulation: Kostenarten (Stammdaten), Zuschlagssätze und Dokumenttypen

export const KALK_CATEGORIES = [
  { key: 'lohn', label: 'Lohn', tone: 'blue', surchargeField: 'surcharge_lohn', defaultSurcharge: 80 },
  { key: 'material', label: 'Material', tone: 'green', surchargeField: 'surcharge_material', defaultSurcharge: 15 },
  { key: 'geraet', label: 'Gerät', tone: 'amber', surchargeField: 'surcharge_geraet', defaultSurcharge: 20 },
  { key: 'pflanze', label: 'Pflanze', tone: 'teal', surchargeField: 'surcharge_pflanze', defaultSurcharge: 15 },
  {
    key: 'fremdunternehmer',
    label: 'Fremdunternehmer',
    tone: 'purple',
    surchargeField: 'surcharge_fremdunternehmer',
    defaultSurcharge: 10,
  },
  { key: 'sonstiges', label: 'Sonstiges', tone: 'gray', surchargeField: 'surcharge_sonstiges', defaultSurcharge: 10 },
];

export const KALK_CATEGORY_MAP = Object.fromEntries(KALK_CATEGORIES.map((c) => [c.key, c]));

export const KALK_UNITS = ['h', 'm²', 'm³', 'lfm', 'Stück', 'kg', 't', 'l', 'Sack', 'Palette', 'pauschal'];

export const KALK_DOCS = [
  { key: 'kostenvoranschlag', label: 'Kostenvoranschlag', filename: 'Kostenvoranschlag' },
  { key: 'angebot', label: 'Angebot', filename: 'Angebot' },
  { key: 'auftragsbestaetigung', label: 'Auftragsbestätigung', filename: 'Auftragsbestaetigung' },
  { key: 'rechnung', label: 'Rechnung', filename: 'Rechnung' },
];

export const KALK_DOC_MAP = Object.fromEntries(KALK_DOCS.map((d) => [d.key, d]));

export function customerAddress(a) {
  const line2 = [a?.zip, a?.city].filter(Boolean).join(' ');
  return [a?.street, line2].filter(Boolean).join('\n');
}
