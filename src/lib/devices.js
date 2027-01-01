import { fmtNum, todayISO } from './format.js';

// Art des Geräts: Gerät (mit Zeitwert) oder Kleingerät (pauschal, ohne Zeitwert)
export const DEVICE_KINDS = [
  ['geraet', 'Gerät', 'blue'],
  ['kleingeraet', 'Kleingerät', 'amber'],
];

export const DEVICE_KIND_MAP = Object.fromEntries(
  DEVICE_KINDS.map(([value, label, tone]) => [value, { label, tone }])
);

// Zeitwert eines Geräts als Text: Kleingeräte sind pauschal, Geräte zeigen ihren Stundensatz.
export function fmtDeviceValue(device) {
  if (!device) return '–';
  if (device.kind === 'kleingeraet') return 'pauschal';
  if (device.hourly_rate === null || device.hourly_rate === undefined || device.hourly_rate === '') return '–';
  const rate = Number(device.hourly_rate);
  if (!Number.isFinite(rate)) return '–';
  return `${fmtNum(rate, 2)} €/h`;
}

export function deviceSubtitle(device) {
  if (!device) return '';
  const label = DEVICE_KIND_MAP[device.kind]?.label || device.kind || '';
  if (device.kind === 'kleingeraet') return `${label} · pauschal`;
  if (device.hourly_rate !== null && device.hourly_rate !== undefined && device.hourly_rate !== '') {
    return `${label} · ${fmtDeviceValue(device)}`;
  }
  return label;
}

// Wartungs- und Prüfarten (Geräteprotokoll)
export const MAINT_KINDS = [
  ['wartung', 'Wartung'],
  ['pruefung', 'Prüfung (TÜV/UVV)'],
  ['reparatur', 'Reparatur'],
  ['sonstiges', 'Sonstiges'],
];

export const MAINT_KIND_MAP = Object.fromEntries(MAINT_KINDS.map(([value, label]) => [value, label]));

function isoToDayNumber(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// Fristen eines Geräts mit Status: overdue (rot), soon (gelb, innerhalb Erinnerungsvorlauf), ok (grün)
export function deviceDueEntries(device, today = todayISO()) {
  if (!device) return [];
  const todayNum = isoToDayNumber(today);
  const reminder = Number.isInteger(Number(device.reminder_days)) ? Number(device.reminder_days) : 30;
  const out = [];
  if (device.inspection_due) {
    const days = isoToDayNumber(device.inspection_due) - todayNum;
    out.push({
      key: 'inspection',
      label: 'Prüfung',
      due: device.inspection_due,
      interval: device.inspection_interval_months,
      days,
      status: days < 0 ? 'overdue' : days <= reminder ? 'soon' : 'ok',
    });
  }
  if (device.maintenance_due) {
    const days = isoToDayNumber(device.maintenance_due) - todayNum;
    out.push({
      key: 'maintenance',
      label: 'Wartung',
      due: device.maintenance_due,
      interval: device.maintenance_interval_months,
      days,
      status: days < 0 ? 'overdue' : days <= reminder ? 'soon' : 'ok',
    });
  }
  return out;
}

export function dueStatusText(entry) {
  if (!entry) return '';
  if (entry.days < 0) return `${Math.abs(entry.days)} ${Math.abs(entry.days) === 1 ? 'Tag' : 'Tage'} überfällig`;
  if (entry.days === 0) return 'heute fällig';
  return `in ${entry.days} ${entry.days === 1 ? 'Tag' : 'Tagen'}`;
}

export const DUE_STATUS_META = {
  overdue: { label: 'Überfällig', tone: 'red' },
  soon: { label: 'Bald fällig', tone: 'amber' },
  ok: { label: 'Aktuell', tone: 'green' },
};
