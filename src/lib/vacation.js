import { addDays, isoDate, parseISO, todayISO } from './format.js';

/**
 * Urlaubstage (Werktage Mo–Fr, ohne Feiertage) im Zeitraum [from, to] als aufsteigende ISO-Datum-Liste.
 * `absences` sind die Abwesenheiten eines Mitarbeiters (auch Krankheit – die wird hier ignoriert).
 */
export function urlaubDates(holidays, absences, from, to) {
  const holidaySet = new Set(holidays.filter((h) => h.date >= from && h.date <= to).map((h) => h.date));
  const days = new Set();
  for (const a of absences) {
    if (a.type !== 'urlaub') continue;
    const start = a.date_from < from ? from : a.date_from;
    const end = a.date_to > to ? to : a.date_to;
    if (start > end) continue;
    for (let d = parseISO(start), stop = parseISO(end); d <= stop; d = addDays(d, 1)) {
      const wd = d.getDay();
      if (wd === 0 || wd === 6) continue;
      const iso = isoDate(d);
      if (holidaySet.has(iso) || days.has(iso)) continue;
      days.add(iso);
    }
  }
  return [...days].sort();
}

/**
 * Urlaubs-Konto eines Kalenderjahres:
 * - Resturlaub aus dem Vorjahr wird übertragen und kann bis zum 31.03. des Folgejahres genommen werden,
 *   danach verfällt er.
 * - Urlaub bis einschließlich 31.03. wird zuerst vom Übertrag abgezogen, der Rest vom Jahresanspruch.
 * - Es gilt der aktuell hinterlegte Jahresanspruch auch für die Vorjahre (keine Historisierung).
 * - Die Übertragshistorie beginnt mit dem ersten Jahr, für das Abwesenheiten erfasst sind (sonst laufendes
 *   Jahr), damit Jahre vor Beginn der Erfassung nicht als „verfallen“ erscheinen.
 *
 * @param {string} [today] Stichtag (YYYY-MM-DD), standardmäßig heute
 */
export function vacationBalance(holidays, absences, entitlement, year, today = todayISO()) {
  const currentYear = Number(today.slice(0, 4));
  const absenceYears = absences.map((a) => Number(a.date_from.slice(0, 4)));
  const firstYear = Math.min(absenceYears.length ? Math.min(...absenceYears) : currentYear, currentYear);

  let carry = 0; // Rest aus dem jeweils vorherigen Jahr
  let result = null;

  for (let y = Math.min(firstYear, year); y <= year; y++) {
    const dates = urlaubDates(holidays, absences, `${y}-01-01`, `${y}-12-31`);
    const cutoff = `${y}-03-31`;
    const early = dates.filter((d) => d <= cutoff).length;
    const usedFromCarry = Math.min(carry, early);
    const carryLeft = Math.round((carry - usedFromCarry) * 100) / 100;
    const usedFromCurrent = dates.length - usedFromCarry;
    const rest = Math.max(0, Math.round((entitlement - usedFromCurrent) * 100) / 100);

    if (y === year) {
      const expired = today > cutoff;
      result = {
        entitlement,
        carryIn: carry, // Rest aus dem Vorjahr, der in dieses Jahr übertragen wurde
        usedFromCarry, // davon in diesem Jahr (bis 31.03.) genommen
        carryAvailable: expired ? 0 : carryLeft, // noch verfügbarer Übertrag
        expiredCarry: expired ? carryLeft : 0, // nach dem 31.03. verfallen
        taken: dates.length,
        planned: dates.filter((d) => d > today).length,
        remaining: Math.round((entitlement - usedFromCurrent + (expired ? 0 : carryLeft)) * 100) / 100,
        projected: carry > 0 && y - 1 >= currentYear, // Vorjahr noch nicht abgeschlossen
      };
    }
    carry = rest; // Rest geht als Übertrag ins Folgejahr
  }
  return result;
}
