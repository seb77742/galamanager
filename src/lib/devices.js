import { fmtNum } from './format.js';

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
