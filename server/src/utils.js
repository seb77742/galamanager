export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function clean(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

export function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function isValidTime(s) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

export function toMinutes(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Berechnet die Stunden aus Start-/Endzeit und Pause – oder nutzt die direkt
 * übergebene Stundenzahl, wenn keine Zeiten angegeben sind.
 */
export function computeHours({ start_time, end_time, break_minutes, hours }) {
  const start = clean(start_time);
  const end = clean(end_time);
  const pause = Number(break_minutes || 0);

  if (!Number.isFinite(pause) || pause < 0 || pause > 600) {
    throw new HttpError(400, 'Pause muss zwischen 0 und 600 Minuten liegen.');
  }

  if (start && end) {
    if (!isValidTime(start) || !isValidTime(end)) {
      throw new HttpError(400, 'Bitte gültige Zeiten im Format HH:MM angeben.');
    }
    let diff = toMinutes(end) - toMinutes(start) - pause;
    if (diff <= 0) {
      throw new HttpError(400, 'Die Arbeitszeit muss größer als die Pause sein (Endzeit nach Startzeit).');
    }
    const h = round2(diff / 60);
    if (h > 24) throw new HttpError(400, 'Maximal 24 Stunden pro Eintrag.');
    return h;
  }

  if (start || end) {
    throw new HttpError(400, 'Bitte Start- und Endzeit gemeinsam angeben – oder nur die Stunden.');
  }

  const h = Number(hours);
  if (!Number.isFinite(h) || h <= 0 || h > 24) {
    throw new HttpError(400, 'Bitte gültige Stunden zwischen 0,25 und 24 angeben.');
  }
  return round2(h);
}
