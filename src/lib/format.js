export const ROLE_LABELS = {
  admin: 'Administrator',
  bauleiter: 'Bauleiter',
  mitarbeiter: 'Mitarbeiter',
};

export const PROJECT_COLORS = [
  '#2f855a',
  '#0e7490',
  '#b45309',
  '#7c3aed',
  '#be123c',
  '#4338ca',
  '#0f766e',
  '#a16207',
];

export const STATUS_LABELS = {
  geplant: 'Geplant',
  laufend: 'Laufend',
  pausiert: 'Pausiert',
  abgeschlossen: 'Abgeschlossen',
};

export const ACTIVITY_SUGGESTIONS = [
  'Pflasterarbeiten',
  'Bepflanzung',
  'Erdarbeiten',
  'Rasen mähen',
  'Heckenschnitt',
  'Baustellenvorbereitung',
  'Mauerarbeiten',
  'Bewässerung montieren',
  'Sonstiges',
];

export function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function todayISO() {
  return isoDate(new Date());
}

export function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

export function startOfWeek(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (x.getDay() + 6) % 7;
  x.setDate(x.getDate() - offset);
  return x;
}

export function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export function fmtDate(iso) {
  if (!iso) return '–';
  return new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(parseISO(iso));
}

export function fmtDateShort(iso) {
  if (!iso) return '–';
  return new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }).format(parseISO(iso));
}

// Datum aus einem Zeitstempel (z. B. created_at) in lokaler Zeit als TT.MM.JJJJ
export function fmtTimestampDate(value) {
  if (!value) return '–';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '–';
  return fmtDate(isoDate(d));
}

export function fmtDateLong(iso) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parseISO(iso));
}

export function fmtRange(from, to) {
  const a = parseISO(from);
  const b = parseISO(to);
  const sameMonth = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (sameMonth) {
    return `${a.getDate()}. – ${b.getDate()}. ${new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(b)}`;
  }
  const left = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' }).format(a);
  const right = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }).format(b);
  return `${left} – ${right}`;
}

export function fmtNum(n, digits = 1) {
  const v = Number(n) || 0;
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(v);
}

export function fmtHours(n) {
  return `${fmtNum(n, 2)} Std.`;
}

export function fmtEuro(n) {
  const v = Number(n);
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number.isFinite(v) ? v : 0);
}

// Einheitspreis: GAEB erlaubt bis zu 3 Nachkommastellen (z. B. 12,345 €)
export function fmtEuroUnit(n) {
  const v = Number(n);
  return new Intl.NumberFormat('de-DE', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(Number.isFinite(v) ? v : 0);
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function greet() {
  const h = new Date().getHours();
  if (h < 11) return 'Guten Morgen';
  if (h < 18) return 'Guten Tag';
  return 'Guten Abend';
}

export function weekDays(monday) {
  const names = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const today = todayISO();
  return names.map((label, i) => {
    const d = addDays(monday, i);
    const iso = isoDate(d);
    return {
      label,
      iso,
      day: d.getDate(),
      month: new Intl.DateTimeFormat('de-DE', { month: 'short' }).format(d).replace('.', ''),
      isToday: iso === today,
      isWeekend: i >= 5,
    };
  });
}

export function projectProgress(p) {
  if (!p.planned_hours || p.planned_hours <= 0) return null;
  return Math.round((p.logged_hours / p.planned_hours) * 100);
}
