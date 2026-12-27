import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2, isValidDate } from '../utils.js';
import { calcJahresplanung, jpPeriodLabel } from '../../../shared/jahresplanungCalc.js';

const router = Router();
// Jahresplanung enthält Lohn-/Gehaltsdaten → ausschließlich für Administratoren
router.use(requireAuth, requireRole('admin'));

function numberField(value, label, { min = 0, max = 1000000000, def, integer = false, digits = 2 } = {}) {
  if ((value === undefined || value === null || value === '') && def !== undefined) return def;
  const n = Number(value);
  const ok = Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n));
  if (!ok) {
    const range = max >= 1000000000 ? `mindestens ${min}` : `zwischen ${min} und ${max}`;
    throw new HttpError(400, `${label} muss ${range} liegen.`);
  }
  if (integer) return n;
  const f = 10 ** digits;
  return Math.round(n * f) / f;
}

function parseBase(body) {
  const title = clean(body?.title);
  if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung für die Jahresplanung angeben.');
  if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung darf höchstens 200 Zeichen lang sein.');
  const note = clean(body?.note);
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz darf höchstens 2.000 Zeichen lang sein.');
  const start_year = numberField(body?.start_year, 'Das Startjahr', { min: 2000, max: 2100, integer: true });
  const start_month = numberField(body?.start_month ?? 1, 'Der Startmonat', { min: 1, max: 12, integer: true });
  const productive_weeks = numberField(body?.productive_weeks ?? 42, 'Die Produktivwochen je Jahr', { min: 0, max: 52 });
  const lohnnebenkosten_pct = numberField(body?.lohnnebenkosten_pct ?? 0, 'Die Lohnnebenkosten in %', { min: 0, max: 300 });
  return { title, note, start_year, start_month, productive_weeks, lohnnebenkosten_pct };
}

function parseAreas(raw, masterIds) {
  const arr = raw === undefined ? [] : raw;
  if (!Array.isArray(arr)) throw new HttpError(400, 'Ungültige Arbeitsbereiche.');
  if (arr.length > 100) throw new HttpError(400, 'Zu viele Arbeitsbereiche.');
  const seen = new Set();
  const areas = arr.map((b, idx) => {
    const bereich_id = Number(b?.bereich_id);
    if (!Number.isInteger(bereich_id) || !masterIds.has(bereich_id)) {
      throw new HttpError(400, 'Ein Arbeitsbereich ist ungültig oder existiert nicht mehr.');
    }
    if (seen.has(bereich_id)) throw new HttpError(400, 'Ein Arbeitsbereich wurde mehrfach ausgewählt.');
    seen.add(bereich_id);
    const umlage_pct = numberField(b?.umlage_pct ?? 0, `Die Umlage Verwaltung (${idx + 1}. Arbeitsbereich)`, { min: 0, max: 100 });
    const umsatz = numberField(b?.umsatz ?? 0, `Der Planumsatz (${idx + 1}. Arbeitsbereich)`, { min: 0, max: 1000000000000 });
    return { bereich_id, umlage_pct, umsatz };
  });
  if (areas.length > 0) {
    const sum = areas.reduce((s, a) => s + a.umlage_pct, 0);
    if (Math.abs(sum - 100) > 0.01) {
      throw new HttpError(400, `Die Umlage der Verwaltung muss über alle Arbeitsbereiche insgesamt 100 % ergeben (aktuell ${round2(sum)} %).`);
    }
  }
  return areas;
}

function parseAreaSplit(raw, areaIds) {
  if (raw === undefined || raw === null) return {};
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new HttpError(400, 'Ungültige Verteilung auf Arbeitsbereiche.');
  const out = {};
  let sum = 0;
  for (const [key, val] of Object.entries(raw)) {
    const id = Number(key);
    if (!Number.isInteger(id) || !areaIds.has(id)) continue;
    if (val === '' || val === null || val === undefined) continue;
    const pct = Number(val);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      throw new HttpError(400, 'Die Verteilung auf Arbeitsbereiche muss je Bereich zwischen 0 und 100 % liegen.');
    }
    if (pct > 0) {
      out[String(id)] = Math.round(pct * 100) / 100;
      sum += out[String(id)];
    }
  }
  if (sum > 100.01) {
    throw new HttpError(400, `Die Verteilung eines Mitarbeiters auf Arbeitsbereiche darf insgesamt höchstens 100 % ergeben (aktuell ${round2(sum)} %).`);
  }
  return out;
}

function parseEmployees(raw, areaIds, usersById) {
  const arr = raw === undefined ? [] : raw;
  if (!Array.isArray(arr)) throw new HttpError(400, 'Ungültige Mitarbeiterdaten.');
  if (arr.length > 1000) throw new HttpError(400, 'Zu viele Mitarbeiter in der Jahresplanung.');
  return arr.map((e, idx) => {
    const label = `Mitarbeiter ${idx + 1}`;
    const rawUserId = e?.user_id;
    let user_id = Number.isInteger(Number(rawUserId)) && Number(rawUserId) > 0 ? Number(rawUserId) : null;
    if (user_id !== null && !usersById.has(user_id)) user_id = null;
    let name = clean(e?.name);
    if (!name && user_id !== null) name = usersById.get(user_id);
    if (!name) throw new HttpError(400, `${label}: Bitte einen Namen angeben.`);
    if (name.length > 200) throw new HttpError(400, `${label}: Der Name darf höchstens 200 Zeichen lang sein.`);

    const rawType = clean(e?.pay_type);
    if (rawType && rawType !== 'lohn' && rawType !== 'gehalt') {
      throw new HttpError(400, `${label}: Bitte Lohn oder Gehalt auswählen.`);
    }
    const pay_type = rawType || null;
    let pay_amount = null;
    if (pay_type) {
      pay_amount = numberField(e?.pay_amount, `${label}: Der Betrag für Lohn/Gehalt`, { min: 0.01, max: 10000000 });
    } else if (e?.pay_amount !== undefined && e?.pay_amount !== null && String(e.pay_amount).trim() !== '') {
      throw new HttpError(400, `${label}: Bitte Lohn oder Gehalt auswählen.`);
    }

    const employed_from = clean(e?.employed_from);
    const employed_to = clean(e?.employed_to);
    if (employed_from && !isValidDate(employed_from)) throw new HttpError(400, `${label}: Bitte ein gültiges Beschäftigungsbeginn-Datum angeben.`);
    if (employed_to && !isValidDate(employed_to)) throw new HttpError(400, `${label}: Bitte ein gültiges Beschäftigungsende-Datum angeben.`);
    if (employed_from && employed_to && employed_to < employed_from) {
      throw new HttpError(400, `${label}: Das Beschäftigungsende darf nicht vor dem Beschäftigungsbeginn liegen.`);
    }
    const productive_hours = numberField(e?.productive_hours ?? 0, `${label}: Die Produktivstunden je Jahr`, { min: 0, max: 20000 });
    const area_split = parseAreaSplit(e?.area_split, areaIds);
    return { user_id, name, pay_type, pay_amount, employed_from: employed_from || null, employed_to: employed_to || null, productive_hours, area_split };
  });
}

function parseDevices(raw, areaIds, devicesById) {
  const arr = raw === undefined ? [] : raw;
  if (!Array.isArray(arr)) throw new HttpError(400, 'Ungültige Gerätedaten.');
  if (arr.length > 1000) throw new HttpError(400, 'Zu viele Geräte in der Jahresplanung.');
  return arr.map((d, idx) => {
    const label = `Gerät ${idx + 1}`;
    const rawDeviceId = d?.device_id;
    let device_id = Number.isInteger(Number(rawDeviceId)) && Number(rawDeviceId) > 0 ? Number(rawDeviceId) : null;
    if (device_id !== null && !devicesById.has(device_id)) device_id = null;
    let name = clean(d?.name);
    if (!name && device_id !== null) name = devicesById.get(device_id);
    if (!name) throw new HttpError(400, `${label}: Bitte eine Bezeichnung angeben.`);
    if (name.length > 200) throw new HttpError(400, `${label}: Die Bezeichnung darf höchstens 200 Zeichen lang sein.`);
    let bereich_id = Number.isInteger(Number(d?.bereich_id)) && Number(d?.bereich_id) > 0 ? Number(d.bereich_id) : null;
    if (bereich_id !== null && !areaIds.has(bereich_id)) bereich_id = null;
    const hours_year = numberField(d?.hours_year ?? 0, `${label}: Die Einsatzstunden je Jahr`, { min: 0, max: 100000 });
    const fixed_cost = numberField(d?.fixed_cost ?? 0, `${label}: Die fixen Kosten je Jahr`, { min: 0, max: 1000000000 });
    const variable_rate = numberField(d?.variable_rate ?? 0, `${label}: Die variablen Kosten je Stunde`, { min: 0, max: 100000 });
    return { device_id, name, bereich_id, hours_year, fixed_cost, variable_rate };
  });
}

function parseDirectCosts(raw, areaIds) {
  const arr = raw === undefined ? [] : raw;
  if (!Array.isArray(arr)) throw new HttpError(400, 'Ungültige Einzelkosten.');
  if (arr.length > 2000) throw new HttpError(400, 'Zu viele Einzelkostenpositionen.');
  const cats = ['material', 'pflanze', 'fremdunternehmer', 'sonstiges'];
  return arr.map((dc, idx) => {
    const label = `Einzelkosten ${idx + 1}`;
    const category = cats.includes(dc?.category) ? dc.category : 'sonstiges';
    const description = clean(dc?.description);
    if (!description) throw new HttpError(400, `${label}: Bitte eine Bezeichnung angeben.`);
    if (description.length > 300) throw new HttpError(400, `${label}: Die Bezeichnung darf höchstens 300 Zeichen lang sein.`);
    let bereich_id = Number.isInteger(Number(dc?.bereich_id)) && Number(dc?.bereich_id) > 0 ? Number(dc.bereich_id) : null;
    if (bereich_id !== null && !areaIds.has(bereich_id)) bereich_id = null;
    const amount_year = numberField(dc?.amount_year ?? 0, `${label}: Der Betrag je Jahr`, { min: 0, max: 1000000000000 });
    return { category, description, amount_year, bereich_id };
  });
}

function parseOverheads(raw, areaIds) {
  const arr = raw === undefined ? [] : raw;
  if (!Array.isArray(arr)) throw new HttpError(400, 'Ungültige Gemeinkosten.');
  if (arr.length > 2000) throw new HttpError(400, 'Zu viele Gemeinkostenpositionen.');
  return arr.map((oh, idx) => {
    const label = `Gemeinkosten ${idx + 1}`;
    const kind = oh?.kind === 'bgk' ? 'bgk' : 'agk';
    const description = clean(oh?.description);
    if (!description) throw new HttpError(400, `${label}: Bitte eine Bezeichnung angeben.`);
    if (description.length > 300) throw new HttpError(400, `${label}: Die Bezeichnung darf höchstens 300 Zeichen lang sein.`);
    let bereich_id = Number.isInteger(Number(oh?.bereich_id)) && Number(oh?.bereich_id) > 0 ? Number(oh.bereich_id) : null;
    if (kind === 'agk' || (bereich_id !== null && !areaIds.has(bereich_id))) bereich_id = null;
    const amount_year = numberField(oh?.amount_year ?? 0, `${label}: Der Betrag je Jahr`, { min: 0, max: 1000000000000 });
    return { kind, description, amount_year, bereich_id };
  });
}

async function loadRefs(db = pool) {
  const [areas, users, devices] = await Promise.all([
    db.query('SELECT id FROM kalkulation_arbeitsbereiche'),
    db.query('SELECT id, name FROM users'),
    db.query('SELECT id, name FROM devices'),
  ]);
  return {
    masterAreaIds: new Set(areas.rows.map((r) => r.id)),
    usersById: new Map(users.rows.map((r) => [r.id, r.name])),
    devicesById: new Map(devices.rows.map((r) => [r.id, r.name])),
  };
}

function parsePlanBody(body, refs) {
  const base = parseBase(body);
  const bereiche = parseAreas(body?.bereiche, refs.masterAreaIds);
  const areaIds = new Set(bereiche.map((b) => b.bereich_id));
  return {
    ...base,
    bereiche,
    mitarbeiter: parseEmployees(body?.mitarbeiter, areaIds, refs.usersById),
    geraete: parseDevices(body?.geraete, areaIds, refs.devicesById),
    einzelkosten: parseDirectCosts(body?.einzelkosten, areaIds),
    gemeinkosten: parseOverheads(body?.gemeinkosten, areaIds),
  };
}

function normalizeSplit(raw) {
  const out = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) out[String(k)] = n;
    }
  }
  return out;
}

async function loadPlanDetail(id, db = pool) {
  const planRes = await db.query(
    `SELECT j.id, j.title, j.note, j.start_year, j.start_month, j.productive_weeks, j.lohnnebenkosten_pct,
            j.created_by, j.updated_by, j.created_at, j.updated_at,
            cu.name AS created_by_name, uu.name AS updated_by_name
       FROM jahresplanungen j
       LEFT JOIN users cu ON cu.id = j.created_by
       LEFT JOIN users uu ON uu.id = j.updated_by
      WHERE j.id = $1`,
    [id]
  );
  const p = planRes.rows[0];
  if (!p) return null;
  const [areasRes, empRes, devRes, dcRes, ohRes] = await Promise.all([
    db.query(
      `SELECT b.bereich_id, b.umlage_pct, b.umsatz, a.number, a.name
         FROM jahresplanung_bereiche b
         JOIN kalkulation_arbeitsbereiche a ON a.id = b.bereich_id
        WHERE b.plan_id = $1
        ORDER BY b.sort_order, a.number, a.name`,
      [id]
    ),
    db.query(
      `SELECT id, user_id, name, pay_type, pay_amount,
              to_char(employed_from, 'YYYY-MM-DD') AS employed_from,
              to_char(employed_to, 'YYYY-MM-DD') AS employed_to,
              productive_hours, area_split
         FROM jahresplanung_mitarbeiter WHERE plan_id = $1 ORDER BY sort_order, id`,
      [id]
    ),
    db.query(
      `SELECT id, device_id, name, bereich_id, hours_year, fixed_cost, variable_rate
         FROM jahresplanung_geraete WHERE plan_id = $1 ORDER BY sort_order, id`,
      [id]
    ),
    db.query(
      `SELECT id, category, description, amount_year, bereich_id
         FROM jahresplanung_einzelkosten WHERE plan_id = $1 ORDER BY sort_order, id`,
      [id]
    ),
    db.query(
      `SELECT id, kind, description, amount_year, bereich_id
         FROM jahresplanung_gemeinkosten WHERE plan_id = $1 ORDER BY sort_order, id`,
      [id]
    ),
  ]);

  const plan = {
    id: p.id,
    title: p.title,
    note: p.note || '',
    start_year: Number(p.start_year),
    start_month: Number(p.start_month),
    productive_weeks: Number(p.productive_weeks),
    lohnnebenkosten_pct: Number(p.lohnnebenkosten_pct),
    created_by: p.created_by,
    updated_by: p.updated_by,
    created_by_name: p.created_by_name || null,
    updated_by_name: p.updated_by_name || null,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
  const bereiche = areasRes.rows.map((r) => ({
    bereich_id: r.bereich_id,
    number: r.number,
    name: r.name,
    umlage_pct: Number(r.umlage_pct),
    umsatz: Number(r.umsatz),
  }));
  const mitarbeiter = empRes.rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    name: r.name,
    pay_type: r.pay_type,
    pay_amount: r.pay_amount === null ? null : Number(r.pay_amount),
    employed_from: r.employed_from || '',
    employed_to: r.employed_to || '',
    productive_hours: Number(r.productive_hours),
    area_split: normalizeSplit(r.area_split),
  }));
  const geraete = devRes.rows.map((r) => ({
    id: r.id,
    device_id: r.device_id,
    name: r.name,
    bereich_id: r.bereich_id,
    hours_year: Number(r.hours_year),
    fixed_cost: Number(r.fixed_cost),
    variable_rate: Number(r.variable_rate),
  }));
  const einzelkosten = dcRes.rows.map((r) => ({
    id: r.id,
    category: r.category,
    description: r.description,
    amount_year: Number(r.amount_year),
    bereich_id: r.bereich_id,
  }));
  const gemeinkosten = ohRes.rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    description: r.description,
    amount_year: Number(r.amount_year),
    bereich_id: r.bereich_id,
  }));
  const calc = calcJahresplanung({ plan, bereiche, mitarbeiter, geraete, einzelkosten, gemeinkosten });
  return { ...plan, bereiche, mitarbeiter, geraete, einzelkosten, gemeinkosten, calc };
}

async function insertChildren(client, planId, data) {
  for (let i = 0; i < data.bereiche.length; i++) {
    const b = data.bereiche[i];
    await client.query(
      `INSERT INTO jahresplanung_bereiche (plan_id, bereich_id, umlage_pct, umsatz, sort_order)
       VALUES ($1,$2,$3,$4,$5)`,
      [planId, b.bereich_id, b.umlage_pct, b.umsatz, i]
    );
  }
  for (let i = 0; i < data.mitarbeiter.length; i++) {
    const e = data.mitarbeiter[i];
    await client.query(
      `INSERT INTO jahresplanung_mitarbeiter
         (plan_id, user_id, name, pay_type, pay_amount, employed_from, employed_to, productive_hours, area_split, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
      [planId, e.user_id, e.name, e.pay_type, e.pay_amount, e.employed_from, e.employed_to, e.productive_hours, JSON.stringify(e.area_split), i]
    );
  }
  for (let i = 0; i < data.geraete.length; i++) {
    const d = data.geraete[i];
    await client.query(
      `INSERT INTO jahresplanung_geraete
         (plan_id, device_id, name, bereich_id, hours_year, fixed_cost, variable_rate, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [planId, d.device_id, d.name, d.bereich_id, d.hours_year, d.fixed_cost, d.variable_rate, i]
    );
  }
  for (let i = 0; i < data.einzelkosten.length; i++) {
    const dc = data.einzelkosten[i];
    await client.query(
      `INSERT INTO jahresplanung_einzelkosten (plan_id, category, description, amount_year, bereich_id, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [planId, dc.category, dc.description, dc.amount_year, dc.bereich_id, i]
    );
  }
  for (let i = 0; i < data.gemeinkosten.length; i++) {
    const oh = data.gemeinkosten[i];
    await client.query(
      `INSERT INTO jahresplanung_gemeinkosten (plan_id, kind, description, amount_year, bereich_id, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [planId, oh.kind, oh.description, oh.amount_year, oh.bereich_id, i]
    );
  }
}

function shiftDateOneYear(dateStr) {
  if (!dateStr) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetYear = y + 1;
  let day = d;
  if (m === 2 && d === 29) {
    const leap = (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0;
    if (!leap) day = 28;
  }
  return `${targetYear}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

router.get('/', async (req, res) => {
  const ids = (await pool.query('SELECT id FROM jahresplanungen ORDER BY start_year DESC, start_month DESC, id DESC')).rows;
  const planungen = [];
  for (const row of ids) {
    const plan = await loadPlanDetail(row.id);
    if (!plan) continue;
    const { calc: c } = plan;
    planungen.push({
      id: plan.id,
      title: plan.title,
      note: plan.note,
      start_year: plan.start_year,
      start_month: plan.start_month,
      productive_weeks: plan.productive_weeks,
      lohnnebenkosten_pct: plan.lohnnebenkosten_pct,
      period_label: jpPeriodLabel(plan),
      created_by_name: plan.created_by_name,
      updated_by_name: plan.updated_by_name,
      created_at: plan.created_at,
      updated_at: plan.updated_at,
      kennzahlen: {
        umsatz: c.totals.umsatz,
        ergebnis: c.totals.ergebnis,
        kosten: c.totals.kosten_gesamt,
        produktivstunden: c.totals.productive_hours_all,
        mitarbeiter: plan.mitarbeiter.length,
        arbeitsbereiche: plan.bereiche.length,
      },
    });
  }
  res.json({ planungen });
});

router.post('/', async (req, res) => {
  const base = parseBase(req.body || {});
  const client = await pool.connect();
  let newId;
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO jahresplanungen (title, note, start_year, start_month, productive_weeks, lohnnebenkosten_pct, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
      [base.title, base.note, base.start_year, base.start_month, base.productive_weeks, base.lohnnebenkosten_pct, req.user.id]
    );
    newId = inserted.rows[0].id;
    // Alle vorhandenen Arbeitsbereiche übernehmen, Umlage Verwaltung gleichmäßig verteilen
    const master = (
      await client.query('SELECT id FROM kalkulation_arbeitsbereiche ORDER BY number, name')
    ).rows;
    if (master.length > 0) {
      const share = round2(100 / master.length);
      let assigned = 0;
      for (let i = 0; i < master.length; i++) {
        const umlage = i === master.length - 1 ? round2(100 - assigned) : share;
        assigned = round2(assigned + umlage);
        await client.query(
          `INSERT INTO jahresplanung_bereiche (plan_id, bereich_id, umlage_pct, umsatz, sort_order)
           VALUES ($1,$2,$3,0,$4)`,
          [newId, master[i].id, umlage, i]
        );
      }
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ plan: await loadPlanDetail(newId) });
});

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Ungültige Jahresplanung.');
  const plan = await loadPlanDetail(id);
  if (!plan) throw new HttpError(404, 'Jahresplanung nicht gefunden.');
  res.json({ plan });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Ungültige Jahresplanung.');
  const refs = await loadRefs();
  const data = parsePlanBody(req.body || {}, refs);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const exists = await client.query('SELECT id FROM jahresplanungen WHERE id = $1 FOR UPDATE', [id]);
    if (!exists.rows[0]) throw new HttpError(404, 'Jahresplanung nicht gefunden.');
    await client.query(
      `UPDATE jahresplanungen
          SET title=$1, note=$2, start_year=$3, start_month=$4, productive_weeks=$5, lohnnebenkosten_pct=$6,
              updated_by=$7, updated_at=now()
        WHERE id=$8`,
      [data.title, data.note, data.start_year, data.start_month, data.productive_weeks, data.lohnnebenkosten_pct, req.user.id, id]
    );
    await client.query('DELETE FROM jahresplanung_bereiche WHERE plan_id=$1', [id]);
    await client.query('DELETE FROM jahresplanung_mitarbeiter WHERE plan_id=$1', [id]);
    await client.query('DELETE FROM jahresplanung_geraete WHERE plan_id=$1', [id]);
    await client.query('DELETE FROM jahresplanung_einzelkosten WHERE plan_id=$1', [id]);
    await client.query('DELETE FROM jahresplanung_gemeinkosten WHERE plan_id=$1', [id]);
    await insertChildren(client, id, data);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ plan: await loadPlanDetail(id) });
});

router.post('/:id/copy', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Ungültige Jahresplanung.');
  const mode = req.body?.mode === 'folgejahr' ? 'folgejahr' : req.body?.mode === 'variante' || !req.body?.mode ? 'variante' : null;
  if (!mode) throw new HttpError(400, 'Unbekannte Kopierart.');
  const src = await loadPlanDetail(id);
  if (!src) throw new HttpError(404, 'Jahresplanung nicht gefunden.');
  const folgejahr = mode === 'folgejahr';
  const newStartYear = src.start_year + (folgejahr ? 1 : 0);
  let title = folgejahr ? `${src.title} (Folgejahr ${newStartYear})` : `${src.title} (Variante)`;
  if (title.length > 200) title = title.slice(0, 200);

  const client = await pool.connect();
  let newId;
  try {
    await client.query('BEGIN');
    const inserted = await client.query(
      `INSERT INTO jahresplanungen (title, note, start_year, start_month, productive_weeks, lohnnebenkosten_pct, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7) RETURNING id`,
      [title, src.note, newStartYear, src.start_month, src.productive_weeks, src.lohnnebenkosten_pct, req.user.id]
    );
    newId = inserted.rows[0].id;
    const data = {
      bereiche: src.bereiche.map((b) => ({ bereich_id: b.bereich_id, umlage_pct: b.umlage_pct, umsatz: b.umsatz })),
      mitarbeiter: src.mitarbeiter.map((e) => ({
        user_id: e.user_id,
        name: e.name,
        pay_type: e.pay_type,
        pay_amount: e.pay_amount,
        employed_from: folgejahr ? shiftDateOneYear(e.employed_from) : e.employed_from || null,
        employed_to: folgejahr ? shiftDateOneYear(e.employed_to) : e.employed_to || null,
        productive_hours: e.productive_hours,
        area_split: e.area_split || {},
      })),
      geraete: src.geraete.map((d) => ({
        device_id: d.device_id,
        name: d.name,
        bereich_id: d.bereich_id,
        hours_year: d.hours_year,
        fixed_cost: d.fixed_cost,
        variable_rate: d.variable_rate,
      })),
      einzelkosten: src.einzelkosten.map((dc) => ({
        category: dc.category,
        description: dc.description,
        amount_year: dc.amount_year,
        bereich_id: dc.bereich_id,
      })),
      gemeinkosten: src.gemeinkosten.map((oh) => ({
        kind: oh.kind,
        description: oh.description,
        amount_year: oh.amount_year,
        bereich_id: oh.bereich_id,
      })),
    };
    await insertChildren(client, newId, data);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ plan: await loadPlanDetail(newId) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Ungültige Jahresplanung.');
  const del = await pool.query('DELETE FROM jahresplanungen WHERE id = $1 RETURNING id', [id]);
  if (!del.rows[0]) throw new HttpError(404, 'Jahresplanung nicht gefunden.');
  res.json({ ok: true });
});

export default router;
