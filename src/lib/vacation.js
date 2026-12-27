import { addDays, isoDate, parseISO, todayISO } from './format.js';

/** Nur genehmigte Abwesenheiten zählen (offene Anträge und abgelehnte Anträge nicht). */
export function isApprovedAbsence(a) {
  return !a || a.status === undefined || a.status === 'genehmigt';
}

/**
 * Urlaubstage (Werktage Mo-Fr, ohne Feiertage) im Zeitraum [from, to] als aufsteigende ISO-Datum-Liste.
 * Berücksichtigt nur genehmigte Urlaubs-Abwesenheiten (Krankheit wird hier ignoriert).
 */
export function urlaubDates(holidays, absences, from, to) {
  const holidaySet = new Set(holidays.filter((h) => h.date >= from && h.date <= to).map((h) => h.date));
  const days = new Set();
  for (const a of absences) {
    if (a.type !== 'urlaub' || !isApprovedAbsence(a)) continue;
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

function round2(n) {
  return Math.round(n * 100) / 100;
}

/**
 * Anzahl der Kalendermonate im Jahr, in denen das Arbeitsverhältnis besteht (Eintritt/Austritt).
 * Angefangene Monate zählen voll: Eintritt 15.07. → 6 Monate (Juli–Dezember), Austritt 31.03. → 3 Monate.
 */
export function monthsEmployedInYear(year, entryDate = null, exitDate = null) {
  const y = String(year);
  if (entryDate && entryDate.slice(0, 4) > y) return 0;
  if (exitDate && exitDate.slice(0, 4) < y) return 0;
  const firstMonth = entryDate && entryDate.slice(0, 4) === y ? Number(entryDate.slice(5, 7)) - 1 : 0;
  const lastMonth = exitDate && exitDate.slice(0, 4) === y ? Number(exitDate.slice(5, 7)) - 1 : 11;
  return Math.max(0, lastMonth - firstMonth + 1);
}

/** Anteiliger Jahresurlaub: voller Anspruch bei 12 Monaten, sonst Anspruch × Monate ÷ 12. */
export function entitlementForYear(entitlement, year, entryDate = null, exitDate = null) {
  const months = monthsEmployedInYear(year, entryDate, exitDate);
  if (months === 12) return entitlement;
  return round2((entitlement * months) / 12);
}

/**
 * Urlaubs-Konto eines Kalenderjahres:
 * - Resturlaub aus dem Vorjahr wird übertragen und kann bis zum 31.03. des Folgejahres genommen werden,
 *   danach verfällt er.
 * - Urlaub bis einschließlich 31.03. wird zuerst vom Übertrag abgezogen, der Rest vom Jahresanspruch.
 * - Eintritt/Austritt: Der Jahresanspruch wird für das Eintritts- und Austrittsjahr anteilig nach
 *   Kalendermonaten berechnet (angefangene Monate zählen voll); Urlaubstage außerhalb der Beschäftigung zählen
 *   nicht, und vor Eintritt/nach Austritt gibt es keinen Übertrag.
 * - Es gilt der aktuell hinterlegte Jahresanspruch auch für die Vorjahre (keine Historisierung).
 * - Die Übertragshistorie beginnt mit dem ersten Jahr, für das Abwesenheiten erfasst sind (sonst laufendes
 *   Jahr), damit Jahre vor Beginn der Erfassung nicht als „verfallen“ erscheinen.
 *
 * @param {object} [options]
 * @param {string} [options.today] Stichtag (YYYY-MM-DD), standardmäßig heute
 * @param {string|null} [options.entryDate] Eintrittsdatum (YYYY-MM-DD)
 * @param {string|null} [options.exitDate] Austrittsdatum (YYYY-MM-DD)
 */
export function vacationBalance(
  holidays,
  absences,
  entitlement,
  year,
  { today = todayISO(), entryDate = null, exitDate = null } = {}
) {
  const currentYear = Number(today.slice(0, 4));
  const absenceYears = absences.map((a) => Number(a.date_from.slice(0, 4)));
  const firstYear = Math.min(absenceYears.length ? Math.min(...absenceYears) : currentYear, currentYear);

  let carry = 0; // Rest aus dem jeweils vorherigen Jahr
  let result = null;

  for (let y = Math.min(firstYear, year); y <= year; y++) {
    const months = monthsEmployedInYear(y, entryDate, exitDate);
    const employed = months > 0;
    const yearCarry = employed ? carry : 0;
    const yearEntitlement = entitlementForYear(entitlement, y, entryDate, exitDate);
    const dates = urlaubDates(holidays, absences, `${y}-01-01`, `${y}-12-31`).filter(
      (d) => (!entryDate || d >= entryDate) && (!exitDate || d <= exitDate)
    );
    const cutoff = `${y}-03-31`;
    const early = dates.filter((d) => d <= cutoff).length;
    const usedFromCarry = Math.min(yearCarry, early);
    const carryLeft = round2(yearCarry - usedFromCarry);
    const usedFromCurrent = dates.length - usedFromCarry;
    const rest = Math.max(0, round2(yearEntitlement - usedFromCurrent));

    if (y === year) {
      const expired = today > cutoff;
      result = {
        entitlement: yearEntitlement,
        entitlementFull: entitlement,
        monthsEmployed: months,
        carryIn: yearCarry, // Rest aus dem Vorjahr, der in dieses Jahr übertragen wurde
        usedFromCarry, // davon in diesem Jahr (bis 31.03.) genommen
        carryAvailable: expired ? 0 : carryLeft, // noch verfügbarer Übertrag
        expiredCarry: expired ? carryLeft : 0, // nach dem 31.03. verfallen
        taken: dates.length,
        planned: dates.filter((d) => d > today).length,
        remaining: employed ? round2(yearEntitlement - usedFromCurrent + (expired ? 0 : carryLeft)) : 0,
        projected: yearCarry > 0 && y - 1 >= currentYear, // Vorjahr noch nicht abgeschlossen
      };
    }
    carry = employed ? rest : 0; // Rest geht als Übertrag ins Folgejahr
  }
  return result;
}
