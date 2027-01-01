// Zahlungsbedingungen für Vorkalkulationen / Nachträge (gemeinsam für Frontend und PDF)

export const PAYMENT_TERMS_TYPES = [
  { value: 'sofort_netto', label: 'Sofort rein netto' },
  { value: 'netto_tage', label: 'Zahlbar in … Tagen rein netto' },
  { value: 'skonto', label: 'Skonto bei Zahlung innerhalb … Tagen' },
  { value: 'nachlass', label: 'Nachlass bei Zahlung innerhalb … Tagen' },
  { value: 'freitext', label: 'Freitext (eigene Zahlungsbedingungen)' },
];

export const PAYMENT_TERMS_LABELS = Object.fromEntries(PAYMENT_TERMS_TYPES.map((t) => [t.value, t.label]));

function fmtPct(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(n);
}

// Fertigen Text der Zahlungsbedingungen aus den Einstellungen erzeugen
export function paymentTermsText(kalkulation) {
  const k = kalkulation || {};
  const allowed = PAYMENT_TERMS_TYPES.map((t) => t.value);
  const type = allowed.includes(k.payment_terms_type) ? k.payment_terms_type : 'sofort_netto';
  const rawDays = k.payment_terms_days;
  const days =
    rawDays !== null && rawDays !== undefined && String(rawDays).trim() !== '' && Number.isFinite(Number(rawDays)) && Number(rawDays) > 0
      ? Math.round(Number(rawDays))
      : null;
  const rawPct = k.payment_terms_pct;
  const pct =
    rawPct !== null && rawPct !== undefined && String(rawPct).trim() !== '' && Number.isFinite(Number(rawPct))
      ? Number(rawPct)
      : null;
  const extra = String(k.payment_terms_text || '').trim();
  const daysText = days !== null ? `${days} ${days === 1 ? 'Tag' : 'Tagen'}` : '… Tagen';
  const pctText = pct !== null ? `${fmtPct(pct)} %` : '… %';

  let text;
  switch (type) {
    case 'netto_tage':
      text = `Zahlbar in ${daysText} rein netto.`;
      break;
    case 'skonto':
      text = `Bei Zahlung innerhalb von ${daysText} gewähren wir ${pctText} Skonto, danach rein netto.`;
      break;
    case 'nachlass':
      text = `Bei Zahlung innerhalb von ${daysText} gewähren wir ${pctText} Nachlass, danach rein netto.`;
      break;
    case 'freitext':
      text = extra || 'Sofort rein netto.';
      break;
    case 'sofort_netto':
    default:
      text = 'Sofort rein netto.';
      break;
  }
  if (type !== 'freitext' && extra) text = `${text} ${extra}`;
  return text;
}
