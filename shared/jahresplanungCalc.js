// Gemeinsame Berechnung der Jahresplanung (Plankostenrechnung) für Server und Oberfläche.
// Reine Funktionen ohne Abhängigkeiten von Node oder dem Browser.

export const JP_MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export const JP_DIRECT_CATEGORIES = ['material', 'pflanze', 'fremdunternehmer', 'sonstiges'];
export const JP_DIRECT_CATEGORY_LABELS = {
  material: 'Material',
  pflanze: 'Pflanzen',
  fremdunternehmer: 'Fremdleistungen',
  sonstiges: 'Sonstige Einzelkosten',
};

const DAY_MS = 86400000;

export function jpRound2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function jpRound(value, digits = 2) {
  const f = 10 ** digits;
  return Math.round((Number(value) || 0) * f) / f;
}

function parseISO(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (!m) return null;
  const ts = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ts) ? ts : null;
}

function formatISO(ts) {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function jpPeriodLabel(plan) {
  const p = jpPeriod(plan);
  return p.months.length ? `${p.months[0].label} – ${p.months[p.months.length - 1].label}` : '';
}

export function jpPeriod(plan) {
  const startYear = Math.trunc(Number(plan?.start_year) || new Date().getFullYear());
  const rawMonth = Math.trunc(Number(plan?.start_month) || 1);
  const startMonth = rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 1;
  const months = [];
  for (let i = 0; i < 12; i++) {
    const idx = startMonth - 1 + i;
    const year = startYear + Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const startTs = Date.UTC(year, month - 1, 1);
    const endTs = Date.UTC(year, month - 1, days);
    months.push({
      key: `${year}-${String(month).padStart(2, '0')}`,
      year,
      month,
      days,
      start: formatISO(startTs),
      end: formatISO(endTs),
      label: `${JP_MONTHS[month - 1]} ${year}`,
      startTs,
      endTs,
    });
  }
  const startTs = months[0].startTs;
  const endTs = months[11].endTs;
  return { start: formatISO(startTs), end: formatISO(endTs), startTs, endTs, totalDays: Math.round((endTs - startTs) / DAY_MS) + 1, months };
}

function toFinite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Berechnet Personal-, Geräte-, Einzel- und Gemeinkosten, deren Verteilung auf die
 * Arbeitsbereiche sowie Deckungsbeitrag, Zuschlagssätze und Kennzahlen.
 */
export function calcJahresplanung(input = {}) {
  const plan = input.plan || {};
  const period = jpPeriod(plan);
  const pctNeben = Math.max(0, toFinite(plan.lohnnebenkosten_pct, 0));

  const areas = (Array.isArray(input.bereiche) ? input.bereiche : []).map((b) => ({
    bereich_id: Number(b.bereich_id),
    number: b.number || '',
    name: b.name || '',
    umlage_pct: jpRound2(Math.max(0, toFinite(b.umlage_pct, 0))),
    umsatz: jpRound2(Math.max(0, toFinite(b.umsatz, 0))),
    productive_hours: 0,
    lohn: 0,
    geraet: 0,
    material: 0,
    pflanze: 0,
    fremdunternehmer: 0,
    sonstiges: 0,
    ekt: 0,
    bgk_direkt: 0,
    bgk_allgemein: 0,
    bgk: 0,
    hk: 0,
    agk: 0,
    sk: 0,
    db: 0,
    ergebnis: 0,
    bgk_pct: null,
    agk_pct: null,
    wug_pct: null,
    fixkosten_pct_umsatz: null,
    db_quote: null,
    umsatz_pro_stunde: null,
    ekt_pro_stunde: null,
    soll_db_std: null,
    ziel_db_std: null,
  }));
  const areaMap = new Map();
  for (const a of areas) {
    if (Number.isInteger(a.bereich_id) && a.bereich_id > 0 && !areaMap.has(a.bereich_id)) areaMap.set(a.bereich_id, a);
  }
  const validAreas = [...areaMap.values()];
  const areaIds = new Set(validAreas.map((a) => a.bereich_id));

  const totals = {
    productive_hours_all: 0,
    productive_hours_areas: 0,
    lohn_basis: 0,
    lohn_nebenkosten: 0,
    lohn_gesamt: 0,
    geraete: 0,
    material: 0,
    pflanze: 0,
    fremdunternehmer: 0,
    sonstiges: 0,
    einzelkosten_summe: 0,
    bgk_direkt: 0,
    bgk_allgemein: 0,
    bgk: 0,
    agk_zeilen: 0,
    verwaltung_lohn: 0,
    verwaltung_geraete: 0,
    verwaltung_einzelkosten: 0,
    verwaltung_gesamt: 0,
    ekt: 0,
    hk: 0,
    agk: 0,
    sk: 0,
    umsatz: 0,
    db: 0,
    ergebnis: 0,
    kosten_gesamt: 0,
  };

  // ---------- Mitarbeiter (Lohn / Gehalt) ----------
  const employees = [];
  for (const e of Array.isArray(input.mitarbeiter) ? input.mitarbeiter : []) {
    const fromTs = parseISO(e.employed_from);
    const toTs = parseISO(e.employed_to);
    const effStart = Math.max(period.startTs, fromTs ?? period.startTs);
    const effEnd = Math.min(period.endTs, toTs ?? period.endTs);
    const activeDays = effEnd >= effStart ? Math.round((effEnd - effStart) / DAY_MS) + 1 : 0;
    const activeRatio = period.totalDays > 0 ? activeDays / period.totalDays : 0;
    const payType = e.pay_type === 'gehalt' || e.pay_type === 'lohn' ? e.pay_type : null;
    const payAmount = Math.max(0, toFinite(e.pay_amount, 0));
    const productiveHoursYear = Math.max(0, toFinite(e.productive_hours, 0));

    const monthly = period.months.map((mo) => {
      if (!payType || payAmount <= 0 || activeDays <= 0) return 0;
      const mStart = Math.max(mo.startTs, effStart);
      const mEnd = Math.min(mo.endTs, effEnd);
      const overlapDays = mEnd >= mStart ? Math.round((mEnd - mStart) / DAY_MS) + 1 : 0;
      if (overlapDays <= 0) return 0;
      if (payType === 'gehalt') return jpRound2(payAmount * (overlapDays / mo.days));
      return jpRound2(payAmount * productiveHoursYear * (overlapDays / period.totalDays));
    });
    if (payType === 'lohn' && payAmount > 0 && activeDays > 0) {
      // Rundungsdifferenz der Monatswerte im letzten aktiven Monat ausgleichen,
      // damit die Jahressumme exakt Stundenlohn × Produktivstunden × Beschäftigungsanteil entspricht.
      const target = jpRound2(payAmount * productiveHoursYear * activeRatio);
      const sumMonthly = jpRound2(monthly.reduce((s, v) => s + v, 0));
      const diff = jpRound2(target - sumMonthly);
      if (diff !== 0) {
        for (let i = monthly.length - 1; i >= 0; i--) {
          if (monthly[i] > 0) {
            monthly[i] = jpRound2(monthly[i] + diff);
            break;
          }
        }
      }
    }
    const lohnBasis = jpRound2(monthly.reduce((s, v) => s + v, 0));
    const lohnNeben = jpRound2((lohnBasis * pctNeben) / 100);
    const lohnGesamt = jpRound2(lohnBasis + lohnNeben);
    const productiveHours = jpRound2(productiveHoursYear * activeRatio);

    // Verteilung auf Arbeitsbereiche (Rest = Verwaltung / Umlage)
    const rawSplit = e.area_split && typeof e.area_split === 'object' && !Array.isArray(e.area_split) ? e.area_split : {};
    const shares = [];
    let sumPct = 0;
    for (const a of validAreas) {
      const raw = rawSplit[a.bereich_id] ?? rawSplit[String(a.bereich_id)] ?? 0;
      const pct = Math.max(0, Math.min(100, toFinite(raw, 0)));
      if (pct > 0) {
        shares.push({ bereich_id: a.bereich_id, pct });
        sumPct += pct;
      }
    }
    if (sumPct > 100) {
      for (const s of shares) s.pct = (s.pct / sumPct) * 100;
      sumPct = 100;
    }
    for (const s of shares) {
      s.pct = jpRound2(s.pct);
      s.cost = jpRound2((lohnGesamt * s.pct) / 100);
      s.hours = jpRound2((productiveHours * s.pct) / 100);
    }
    const totalSharePct = shares.reduce((s, x) => s + x.pct, 0);
    if (shares.length > 0 && Math.abs(totalSharePct - 100) < 0.01) {
      const assigned = shares.reduce((s, x) => s + x.cost, 0);
      const diff = jpRound2(lohnGesamt - assigned);
      if (diff !== 0) shares[shares.length - 1].cost = jpRound2(shares[shares.length - 1].cost + diff);
    }
    let assignedCost = 0;
    let assignedHours = 0;
    for (const s of shares) {
      const st = areaMap.get(s.bereich_id);
      if (!st) continue;
      st.lohn = jpRound2(st.lohn + s.cost);
      st.productive_hours = jpRound2(st.productive_hours + s.hours);
      assignedCost = jpRound2(assignedCost + s.cost);
      assignedHours = jpRound2(assignedHours + s.hours);
    }
    const verwaltungPct = jpRound2(Math.max(0, 100 - totalSharePct));
    const verwaltungCost = jpRound2(lohnGesamt - assignedCost);

    totals.lohn_basis = jpRound2(totals.lohn_basis + lohnBasis);
    totals.lohn_nebenkosten = jpRound2(totals.lohn_nebenkosten + lohnNeben);
    totals.lohn_gesamt = jpRound2(totals.lohn_gesamt + lohnGesamt);
    totals.productive_hours_all = jpRound2(totals.productive_hours_all + productiveHours);
    totals.verwaltung_lohn = jpRound2(totals.verwaltung_lohn + verwaltungCost);

    employees.push({
      index: employees.length,
      user_id: e.user_id ?? null,
      name: e.name || '',
      pay_type: payType,
      pay_amount: payAmount,
      productive_hours_year: productiveHoursYear,
      active_days: activeDays,
      active_ratio: activeRatio,
      productive_hours: productiveHours,
      monthly,
      lohn_basis: lohnBasis,
      lohn_nebenkosten: lohnNeben,
      lohn_gesamt: lohnGesamt,
      shares,
      assigned_cost: assignedCost,
      assigned_hours: assignedHours,
      verwaltung_pct: verwaltungPct,
      verwaltung_cost: verwaltungCost,
    });
  }

  // ---------- Gerätekosten ----------
  const devices = [];
  for (const d of Array.isArray(input.geraete) ? input.geraete : []) {
    const fixedCost = jpRound2(Math.max(0, toFinite(d.fixed_cost, 0)));
    const hoursYear = jpRound2(Math.max(0, toFinite(d.hours_year, 0)));
    const variableRate = jpRound2(Math.max(0, toFinite(d.variable_rate, 0)));
    const variableCost = jpRound2(hoursYear * variableRate);
    const totalCost = jpRound2(fixedCost + variableCost);
    const rawArea = d.bereich_id !== null && d.bereich_id !== undefined && d.bereich_id !== '' ? Number(d.bereich_id) : null;
    const st = rawArea !== null && areaIds.has(rawArea) ? areaMap.get(rawArea) : null;
    if (st) st.geraet = jpRound2(st.geraet + totalCost);
    totals.geraete = jpRound2(totals.geraete + totalCost);
    if (!st) totals.verwaltung_geraete = jpRound2(totals.verwaltung_geraete + totalCost);
    devices.push({
      index: devices.length,
      device_id: d.device_id ?? null,
      name: d.name || '',
      bereich_id: st ? rawArea : null,
      assigned: Boolean(st),
      hours_year: hoursYear,
      fixed_cost: fixedCost,
      variable_rate: variableRate,
      variable_cost: variableCost,
      total_cost: totalCost,
    });
  }

  // ---------- Sonstige Einzelkosten ----------
  const directCosts = [];
  for (const dc of Array.isArray(input.einzelkosten) ? input.einzelkosten : []) {
    const category = JP_DIRECT_CATEGORIES.includes(dc.category) ? dc.category : 'sonstiges';
    const amount = jpRound2(Math.max(0, toFinite(dc.amount_year, 0)));
    const rawArea = dc.bereich_id !== null && dc.bereich_id !== undefined && dc.bereich_id !== '' ? Number(dc.bereich_id) : null;
    const st = rawArea !== null && areaIds.has(rawArea) ? areaMap.get(rawArea) : null;
    if (st) st[category] = jpRound2(st[category] + amount);
    else totals.verwaltung_einzelkosten = jpRound2(totals.verwaltung_einzelkosten + amount);
    totals[category] = jpRound2(totals[category] + amount);
    totals.einzelkosten_summe = jpRound2(totals.einzelkosten_summe + amount);
    directCosts.push({
      index: directCosts.length,
      category,
      description: dc.description || '',
      bereich_id: st ? rawArea : null,
      assigned: Boolean(st),
      amount_year: amount,
    });
  }

  // ---------- Gemeinkosten ----------
  const overheads = [];
  for (const oh of Array.isArray(input.gemeinkosten) ? input.gemeinkosten : []) {
    const kind = oh.kind === 'bgk' ? 'bgk' : 'agk';
    const amount = jpRound2(Math.max(0, toFinite(oh.amount_year, 0)));
    if (kind === 'agk') {
      totals.agk_zeilen = jpRound2(totals.agk_zeilen + amount);
      overheads.push({ index: overheads.length, kind, description: oh.description || '', bereich_id: null, assigned: false, amount_year: amount });
    } else {
      const rawArea = oh.bereich_id !== null && oh.bereich_id !== undefined && oh.bereich_id !== '' ? Number(oh.bereich_id) : null;
      const st = rawArea !== null && areaIds.has(rawArea) ? areaMap.get(rawArea) : null;
      if (st) st.bgk_direkt = jpRound2(st.bgk_direkt + amount);
      else totals.bgk_allgemein = jpRound2(totals.bgk_allgemein + amount);
      overheads.push({
        index: overheads.length,
        kind,
        description: oh.description || '',
        bereich_id: st ? rawArea : null,
        assigned: Boolean(st),
        amount_year: amount,
      });
    }
  }

  // ---------- Verteilung allgemeine BGK nach Produktivstunden (Fallback: gleich) ----------
  if (validAreas.length > 0) {
    const hoursTotal = validAreas.reduce((s, a) => s + a.productive_hours, 0);
    let remaining = totals.bgk_allgemein;
    validAreas.forEach((a, idx) => {
      const isLast = idx === validAreas.length - 1;
      let share;
      if (isLast) share = remaining;
      else if (hoursTotal > 0) share = jpRound2((totals.bgk_allgemein * a.productive_hours) / hoursTotal);
      else share = jpRound2(totals.bgk_allgemein / validAreas.length);
      share = Math.max(0, Math.min(remaining, share));
      a.bgk_allgemein = share;
      remaining = jpRound2(remaining - share);
    });
  }

  // ---------- Verwaltungskosten auf Arbeitsbereiche umlegen (Umlage in %) ----------
  totals.verwaltung_gesamt = jpRound2(
    totals.verwaltung_lohn + totals.verwaltung_geraete + totals.verwaltung_einzelkosten + totals.agk_zeilen
  );
  if (validAreas.length > 0) {
    const umlageSum = validAreas.reduce((s, a) => s + a.umlage_pct, 0);
    const equal = umlageSum <= 0;
    let remaining = totals.verwaltung_gesamt;
    validAreas.forEach((a, idx) => {
      const isLast = idx === validAreas.length - 1;
      let share;
      if (isLast) share = remaining;
      else if (equal) share = jpRound2(totals.verwaltung_gesamt / validAreas.length);
      else share = jpRound2((totals.verwaltung_gesamt * a.umlage_pct) / umlageSum);
      share = Math.max(0, Math.min(remaining, share));
      a.agk = share;
      remaining = jpRound2(remaining - share);
    });
  }

  // ---------- Ergebnis je Arbeitsbereich ----------
  for (const a of validAreas) {
    a.ekt = jpRound2(a.lohn + a.geraet + a.material + a.pflanze + a.fremdunternehmer + a.sonstiges);
    a.bgk = jpRound2(a.bgk_direkt + a.bgk_allgemein);
    a.hk = jpRound2(a.ekt + a.bgk);
    a.sk = jpRound2(a.hk + a.agk);
    a.db = jpRound2(a.umsatz - a.hk);
    a.ergebnis = jpRound2(a.umsatz - a.sk);
    const h = a.productive_hours;
    a.bgk_pct = a.ekt > 0 ? jpRound2((a.bgk / a.ekt) * 100) : null;
    a.agk_pct = a.ekt > 0 ? jpRound2((a.agk / a.ekt) * 100) : null;
    a.wug_pct = a.ekt > 0 ? jpRound2((a.ergebnis / a.ekt) * 100) : null;
    a.fixkosten_pct_umsatz = a.umsatz > 0 ? jpRound2((a.agk / a.umsatz) * 100) : null;
    a.db_quote = a.umsatz > 0 ? jpRound2((a.db / a.umsatz) * 100) : null;
    a.umsatz_pro_stunde = h > 0 ? jpRound2(a.umsatz / h) : null;
    a.ekt_pro_stunde = h > 0 ? jpRound2(a.ekt / h) : null;
    a.soll_db_std = h > 0 ? jpRound2(a.agk / h) : null;
    a.ziel_db_std = h > 0 ? jpRound2((a.agk + a.ergebnis) / h) : null;

    totals.productive_hours_areas = jpRound2(totals.productive_hours_areas + a.productive_hours);
    totals.bgk_direkt = jpRound2(totals.bgk_direkt + a.bgk_direkt);
    totals.bgk = jpRound2(totals.bgk + a.bgk);
    totals.ekt = jpRound2(totals.ekt + a.ekt);
    totals.hk = jpRound2(totals.hk + a.hk);
    totals.agk = jpRound2(totals.agk + a.agk);
    totals.sk = jpRound2(totals.sk + a.sk);
    totals.umsatz = jpRound2(totals.umsatz + a.umsatz);
    totals.db = jpRound2(totals.db + a.db);
    totals.ergebnis = jpRound2(totals.ergebnis + a.ergebnis);
  }

  totals.kosten_gesamt = jpRound2(
    totals.lohn_gesamt +
      totals.geraete +
      totals.einzelkosten_summe +
      totals.bgk_direkt +
      totals.bgk_allgemein +
      totals.agk_zeilen
  );

  return { period, areas: validAreas, totals, employees, devices, directCosts, overheads };
}
