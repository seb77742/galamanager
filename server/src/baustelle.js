import { pool } from './db.js';
import { HttpError } from './utils.js';
import { calcKalkulation, normalizeKalkulation } from './kalkulationCalc.js';

// Baustellen-Cockpit (Stunden-Soll/Ist, Kosten, Deckungsbeitrag) sowie Daten für
// Zeitvorgabeliste und Bedarfsliste der Baudurchführung.

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;
const nf = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function fmtQty(n) {
  const v = Number(n);
  return Number.isFinite(v) ? nf.format(v) : '0';
}

export async function requireProjectRow(projectId, db = pool) {
  const id = Number(projectId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const row = (
    await db.query(
      'SELECT id, project_number, name, client, address, description, status, planned_hours FROM projects WHERE id = $1',
      [id]
    )
  ).rows[0];
  if (!row) throw new HttpError(404, 'Projekt nicht gefunden.');
  return row;
}

// Leistungsverzeichnis des Projekts als Baum + flache Positionsliste in LV-Reihenfolge
export async function loadLvTree(projectId, db = pool) {
  const titleRows = (
    await db.query(
      `SELECT id, project_id, parent_id, kind, title_no, name, sort_order
         FROM lv_titles WHERE project_id = $1 ORDER BY sort_order, id`,
      [projectId]
    )
  ).rows;
  if (titleRows.length === 0) return { titles: [], items: [] };
  const itemRows = (
    await db.query(
      `SELECT id, title_id, position_no, short_text, description, quantity, unit, hours, unit_price, total_price,
              position_type, sort_order
         FROM lv_items WHERE title_id = ANY($1::int[]) ORDER BY sort_order, id`,
      [titleRows.map((t) => t.id)]
    )
  ).rows.map((it) => ({
    ...it,
    quantity: num(it.quantity),
    hours: it.hours === null || it.hours === undefined ? null : num(it.hours),
    unit_price: it.unit_price === null || it.unit_price === undefined ? null : num(it.unit_price),
    total_price: it.total_price === null || it.total_price === undefined ? null : num(it.total_price),
  }));
  const nodes = new Map(titleRows.map((t) => [t.id, { ...t, items: [], children: [] }]));
  for (const it of itemRows) nodes.get(it.title_id)?.items.push(it);
  const roots = [];
  for (const node of nodes.values()) {
    if (node.parent_id && nodes.has(node.parent_id)) nodes.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  const items = [];
  const walk = (list) => {
    for (const node of list) {
      for (const it of node.items) items.push(it);
      walk(node.children);
    }
  };
  walk(roots);
  return { titles: roots, items };
}

// Mit dem Projekt verknüpfte Vorkalkulation (bevorzugt die zum Auftrag gewordene) inkl. berechneter Kalkulation
export async function loadProjectKalkulation(projectId, db = pool) {
  const kalkRow = (
    await db.query(
      `SELECT * FROM kalkulationen WHERE project_id = $1 AND kind = 'kalkulation'
        ORDER BY (status = 'auftrag_erhalten') DESC, updated_at DESC, id DESC LIMIT 1`,
      [projectId]
    )
  ).rows[0];
  if (!kalkRow) return null;
  const kalk = normalizeKalkulation(kalkRow);
  const positionRows = (
    await db.query(
      `SELECT id, kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type,
              sort_order, ansatz_override, price_override, created_at
         FROM kalkulation_positions WHERE kalkulation_id = $1 ORDER BY title_id, sort_order, id`,
      [kalkRow.id]
    )
  ).rows.map((p) => ({ ...p, quantity: num(p.quantity), components: [] }));

  // Positionen in der Baumreihenfolge der Kalkulationstitel anordnen
  const titles = (
    await db.query(
      'SELECT id, parent_id, sort_order FROM kalkulation_titles WHERE kalkulation_id = $1 ORDER BY sort_order, id',
      [kalkRow.id]
    )
  ).rows;
  const posByTitle = new Map();
  for (const p of positionRows) {
    if (!posByTitle.has(p.title_id)) posByTitle.set(p.title_id, []);
    posByTitle.get(p.title_id).push(p);
  }
  const titleNodes = new Map(titles.map((t) => [t.id, { ...t, children: [], items: posByTitle.get(t.id) || [] }]));
  const roots = [];
  for (const node of titleNodes.values()) {
    if (node.parent_id && titleNodes.has(node.parent_id)) titleNodes.get(node.parent_id).children.push(node);
    else roots.push(node);
  }
  const ordered = [];
  const walkTitles = (list) => {
    for (const node of list) {
      ordered.push(...node.items);
      walkTitles(node.children);
    }
  };
  walkTitles(roots);
  const positions = ordered.length === positionRows.length ? ordered : positionRows;

  const posIds = positions.map((p) => p.id);
  const compRows = posIds.length
    ? (
        await db.query(
          `SELECT id, position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order
             FROM kalkulation_components WHERE position_id = ANY($1::int[]) ORDER BY position_id, sort_order, id`,
          [posIds]
        )
      ).rows
    : [];
  const byPos = new Map();
  for (const c of compRows) {
    if (!byPos.has(c.position_id)) byPos.set(c.position_id, []);
    byPos.get(c.position_id).push(c);
  }
  for (const p of positions) p.components = byPos.get(p.id) || [];

  const calc = calcKalkulation(kalk, positions);
  return { kalk, calc, positions, kalkRow };
}

// Zeitansatz eines Bestandteils in Stunden (Minutenangaben werden umgerechnet)
function componentHours(comp) {
  const qty = num(comp.quantity);
  const unit = String(comp.unit || '').trim().toLowerCase();
  if (unit.startsWith('min')) return qty / 60;
  return qty;
}

// Geräte-Einsatzstunden eines Bestandteils (nur echte Zeitangaben)
function componentEquipmentHours(comp) {
  const qty = num(comp.quantity);
  const unit = String(comp.unit || '').trim().toLowerCase();
  if (unit.startsWith('min')) return qty / 60;
  if (['h', 'std', 'std.', 'stunde', 'stunden', 'hr', 'hrs'].includes(unit)) return qty;
  return 0;
}

// Zuordnung LV-Position -> Kalkulationsposition (über Positionsnummer, ersatzweise über die Reihenfolge)
function buildKalkPositionMatcher(lvItems, kalkPositions) {
  const map = new Map();
  if (!kalkPositions || kalkPositions.length === 0) return map;
  const byNo = new Map();
  for (const p of kalkPositions) {
    const no = String(p.position_no || '').trim();
    if (!no) continue;
    if (!byNo.has(no)) byNo.set(no, []);
    byNo.get(no).push(p);
  }
  const used = new Set();
  lvItems.forEach((it, idx) => {
    const no = String(it.position_no || '').trim();
    let kp = null;
    if (no && byNo.has(no)) kp = byNo.get(no).find((p) => !used.has(p.id)) || null;
    if (!kp && kalkPositions.length === lvItems.length) {
      const candidate = kalkPositions[idx];
      if (
        candidate &&
        !used.has(candidate.id) &&
        String(candidate.position_no || '').trim() === no
      ) {
        kp = candidate;
      }
    }
    if (kp) {
      used.add(kp.id);
      map.set(it.id, kp);
    }
  });
  return map;
}

export async function buildProjectCockpit(projectId, db = pool) {
  const project = await requireProjectRow(projectId, db);
  const pid = project.id;

  const [lv, kalkData, btKindRes, lvAllocRes, matRes, devRes, empRes] = await Promise.all([
    loadLvTree(pid, db),
    loadProjectKalkulation(pid, db),
    db.query(
      `SELECT kind, COUNT(*)::int AS count, COALESCE(SUM(hours), 0) AS hours
         FROM bautagebuch WHERE project_id = $1 GROUP BY kind`,
      [pid]
    ),
    db.query(
      `SELECT lv_item_id, COALESCE(SUM(hours), 0) AS hours
         FROM bautagebuch WHERE project_id = $1 AND lv_item_id IS NOT NULL GROUP BY lv_item_id`,
      [pid]
    ),
    db.query(
      `SELECT COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE price IS NOT NULL)::int AS priced_count,
              COALESCE(SUM(CASE WHEN price IS NOT NULL THEN quantity * price ELSE 0 END), 0) AS cost
         FROM materials WHERE project_id = $1`,
      [pid]
    ),
    db.query(
      `SELECT COUNT(*)::int AS count,
              COUNT(*) FILTER (WHERE d.hourly_rate IS NOT NULL AND pd.hours IS NOT NULL)::int AS priced_count,
              COALESCE(SUM(COALESCE(pd.hours, 0)), 0) AS hours,
              COALESCE(SUM(CASE WHEN d.hourly_rate IS NOT NULL AND pd.hours IS NOT NULL THEN pd.hours * d.hourly_rate ELSE 0 END), 0) AS cost
         FROM project_devices pd
         JOIN devices d ON d.id = pd.device_id
        WHERE pd.project_id = $1`,
      [pid]
    ),
    db.query(
      `SELECT u.id, u.name, u.color, COUNT(*)::int AS entry_count, COALESCE(SUM(t.hours), 0) AS hours
         FROM time_entries t
         JOIN users u ON u.id = t.user_id
        WHERE t.project_id = $1 AND t.status <> 'abgelehnt'
        GROUP BY u.id, u.name, u.color
        ORDER BY hours DESC, u.name`,
      [pid]
    ),
  ]);

  const kindHours = new Map(btKindRes.rows.map((r) => [r.kind, num(r.hours)]));
  const actualContract = round2(kindHours.get('lv') || 0);
  const actualNoncontract = round2(kindHours.get('nicht_vertraglich') || 0);
  const allocMap = new Map(lvAllocRes.rows.map((r) => [r.lv_item_id, round2(num(r.hours))]));
  const actualPositions = round2(lv.items.reduce((s, it) => s + (allocMap.get(it.id) || 0), 0));

  const lvHoursPlanned = round2(lv.items.reduce((s, it) => s + (it.hours !== null ? it.hours : 0), 0));
  const lvNet = round2(lv.items.reduce((s, it) => s + (it.total_price !== null ? it.total_price : 0), 0));
  const kalkHours = kalkData ? round2(num(kalkData.calc.lohn_hours)) : 0;
  const plannedHours = lvHoursPlanned > 0 ? lvHoursPlanned : kalkHours;

  const positions = lv.items.map((it) => {
    const planned = it.hours;
    const actual = round2(allocMap.get(it.id) || 0);
    let status = 'none';
    if (planned !== null && planned > 0) {
      status = actual > planned + 0.004 ? 'over' : actual > 0 ? 'active' : 'open';
    } else if (actual > 0) {
      status = 'extra';
    }
    return {
      id: it.id,
      position_no: it.position_no,
      short_text: it.short_text,
      description: it.description,
      quantity: it.quantity,
      unit: it.unit,
      hours_planned: planned,
      hours_actual: actual,
      hours_remaining: planned !== null ? round2(Math.max(0, planned - actual)) : 0,
      hours_over: planned !== null ? round2(Math.max(0, actual - planned)) : round2(actual),
      percent: planned !== null && planned > 0 ? round2((actual / planned) * 100) : null,
      status,
    };
  });

  const positionSummary = {
    total: positions.length,
    with_plan: positions.filter((p) => p.hours_planned !== null && p.hours_planned > 0).length,
    open: positions.filter((p) => p.status === 'open').length,
    active: positions.filter((p) => p.status === 'active').length,
    over: positions.filter((p) => p.status === 'over').length,
    extra: positions.filter((p) => p.status === 'extra').length,
    over_hours: round2(positions.reduce((s, p) => s + p.hours_over, 0)),
  };

  const hours = {
    planned: plannedHours,
    actual_contract: actualContract,
    actual_positions: actualPositions,
    actual_noncontract: actualNoncontract,
    actual_total: round2(actualContract + actualNoncontract),
    unassigned_contract: round2(Math.max(0, actualContract - actualPositions)),
    remaining: round2(Math.max(0, plannedHours - actualContract)),
    over: round2(Math.max(0, actualContract - plannedHours)),
    percent: plannedHours > 0 ? round2((actualContract / plannedHours) * 100) : null,
  };

  const mat = matRes.rows[0] || {};
  const dev = devRes.rows[0] || {};
  const actual = {
    lohn: { hours: actualContract, rate: null, cost: null },
    material: { count: num(mat.count), priced_count: num(mat.priced_count), cost: round2(num(mat.cost)) },
    geraet: {
      count: num(dev.count),
      priced_count: num(dev.priced_count),
      hours: round2(num(dev.hours)),
      cost: round2(num(dev.cost)),
    },
    employees: empRes.rows.map((e) => ({
      id: e.id,
      name: e.name,
      color: e.color,
      entry_count: num(e.entry_count),
      hours: round2(num(e.hours)),
    })),
    employees_total: round2(empRes.rows.reduce((s, e) => s + num(e.hours), 0)),
  };

  let kalkulation = null;
  let costs = null;
  let result = null;

  if (kalkData) {
    const { kalk, calc } = kalkData;
    const lohnCat = calc.categories.find((c) => c.category === 'lohn');
    const planLohnCost = round2(num(lohnCat?.base));
    const avgRate = calc.lohn_hours > 0 ? round4(planLohnCost / calc.lohn_hours) : null;
    const lohnIstCost = avgRate !== null ? round2(actualContract * avgRate) : null;
    actual.lohn.rate = avgRate !== null ? round2(avgRate) : null;
    actual.lohn.cost = lohnIstCost;
    const lohnMehrkosten = avgRate !== null ? round2(Math.max(0, actualContract - plannedHours) * avgRate) : 0;

    let plannedDeviceHours = 0;
    for (const pos of calc.positions) {
      for (const comp of pos.components || []) {
        if (comp.category === 'geraet') plannedDeviceHours += num(pos.quantity) * componentEquipmentHours(comp);
      }
    }
    plannedDeviceHours = round2(plannedDeviceHours);

    costs = {
      method: calc.method,
      base_total: calc.base_total,
      bgk_total: calc.bgk_total,
      agk_total: calc.agk_total,
      wug_total: calc.wug_total,
      herstellkosten_total: calc.herstellkosten_total,
      selbstkosten_total: calc.selbstkosten_total,
      net_total: calc.net_total,
      categories: calc.categories.map((c) => {
        let actualCost = null;
        if (c.category === 'lohn') actualCost = lohnIstCost;
        else if (c.category === 'material') actualCost = actual.material.cost;
        else if (c.category === 'geraet') actualCost = actual.geraet.cost;
        return {
          category: c.category,
          label: c.label,
          plan_base: c.base,
          plan_surcharge: c.surcharge,
          plan_net: c.net,
          actual_cost: actualCost,
        };
      }),
      planned_device_hours: plannedDeviceHours,
      actual_device_hours: actual.geraet.hours,
    };

    const dbAmount = calc.db ? calc.db.deckungsbeitrag : round2(calc.net_total - calc.selbstkosten_total);
    const ergebnis = calc.db ? calc.db.ergebnis_fixkosten : dbAmount;
    const prognoseDb = round2(dbAmount - lohnMehrkosten);
    result = {
      method: calc.method,
      revenue: calc.net_total,
      herstellkosten: calc.herstellkosten_total,
      selbstkosten: calc.selbstkosten_total,
      is_deckungsbeitrag: Boolean(calc.db),
      db: dbAmount,
      db_pct: calc.net_total > 0 ? round2((dbAmount / calc.net_total) * 100) : null,
      db_per_hour: calc.lohn_hours > 0 ? round2(dbAmount / calc.lohn_hours) : null,
      fixkosten_pct: calc.db ? calc.db.fixkosten_pct_umsatz : null,
      fixkosten: calc.db ? calc.db.fixkosten : null,
      ergebnis,
      baustellenstunden: calc.db ? calc.db.baustellenstunden : calc.lohn_hours,
      soll_db_std: calc.db ? calc.db.soll_db_std : null,
      ziel_db_std: calc.db ? calc.db.ziel_db_std : null,
      soll_db_ergebnis: calc.db ? calc.db.soll_db_ergebnis : null,
      ziel_db_ergebnis: calc.db ? calc.db.ziel_db_ergebnis : null,
      soll_db_stunden: calc.db ? calc.db.soll_db_stunden : null,
      ziel_db_stunden: calc.db ? calc.db.ziel_db_stunden : null,
      lohn_mehrkosten: lohnMehrkosten,
      prognose_db: prognoseDb,
      prognose_db_pct: calc.net_total > 0 ? round2((prognoseDb / calc.net_total) * 100) : null,
      prognose_ergebnis: round2(ergebnis - lohnMehrkosten),
    };

    kalkulation = {
      id: kalk.id,
      kalkulation_number: kalk.kalkulation_number,
      title: kalk.title,
      status: kalk.status,
      method: calc.method,
      net_total: calc.net_total,
      lohn_hours: calc.lohn_hours,
    };
  }

  return {
    project: { id: project.id, project_number: project.project_number, name: project.name, status: project.status },
    lv: { position_count: lv.items.length, net_total: lvNet, hours_planned: lvHoursPlanned },
    kalkulation,
    hours,
    positions,
    position_summary: positionSummary,
    costs,
    result,
    actual,
  };
}

// Daten der Zeitvorgabeliste: LV-Positionen mit Zeitansatz je Einheit und Soll-Stunden (inkl. Lohnansätzen)
export async function buildZeitvorgabeData(projectId, db = pool) {
  const project = await requireProjectRow(projectId, db);
  const lv = await loadLvTree(project.id, db);
  const kalkData = await loadProjectKalkulation(project.id, db);
  const kalkPositions = kalkData?.calc.positions || [];
  const kpMap = buildKalkPositionMatcher(lv.items, kalkPositions);

  const entries = [];
  let totalHours = 0;
  let withHours = 0;

  const itemHours = (it) => {
    if (it.hours !== null && it.hours !== undefined) return num(it.hours);
    const kp = kpMap.get(it.id);
    return kp ? num(kp.lohn_hours) : 0;
  };

  const addTitle = (node, depth) => {
    let subtreeHours = 0;
    const collect = (n) => {
      for (const it of n.items) subtreeHours += itemHours(it);
      for (const child of n.children) collect(child);
    };
    collect(node);
    const label = [node.title_no, node.name].filter(Boolean).join(' · ') || node.name || 'Titel';
    entries.push({ kind: 'title', label, depth, hours: round2(subtreeHours) });

    for (const it of node.items) {
      const kp = kpMap.get(it.id);
      const lohnComps = kp ? (kp.components || []).filter((c) => c.category === 'lohn') : [];
      const ansatz = lohnComps.length ? round2(lohnComps.reduce((s, c) => s + componentHours(c), 0)) : null;
      const hours = it.hours !== null && it.hours !== undefined ? num(it.hours) : kp ? num(kp.lohn_hours) : null;
      if (hours !== null && hours > 0) {
        totalHours += hours;
        withHours += 1;
      }
      const lohnSub = lohnComps
        .map((c) => `${fmtQty(c.quantity)} ${c.unit || 'h'} ${c.description || ''}`.trim())
        .join(' · ');
      entries.push({
        kind: 'position',
        position_no: it.position_no,
        short_text: it.short_text,
        description: it.description,
        quantity: it.quantity,
        unit: it.unit,
        ansatz_per_unit: ansatz,
        hours: hours !== null ? round2(hours) : null,
        lohn_sub: lohnSub,
      });
    }
    for (const child of node.children || []) addTitle(child, depth + 1);
  };

  for (const root of lv.titles) addTitle(root, 0);

  return {
    project,
    kalkulation: kalkData
      ? { kalkulation_number: kalkData.kalk.kalkulation_number, title: kalkData.kalk.title }
      : null,
    entries,
    totals: { hours: round2(totalHours), positions: lv.items.length, with_hours: withHours },
  };
}

const BEDARF_GROUPS = [
  ['material', 'Material'],
  ['pflanze', 'Pflanzen'],
  ['geraet', 'Geräte'],
  ['fremdunternehmer', 'Fremdleistungen'],
  ['entsorgung', 'Entsorgung'],
  ['sonstiges', 'Sonstiges'],
];

// Daten der Bedarfsliste: aggregierte Bestandteile (ohne Lohn) aus der verknüpften Vorkalkulation × LV-Menge
export async function buildBedarfslisteData(projectId, db = pool) {
  const project = await requireProjectRow(projectId, db);
  const kalkData = await loadProjectKalkulation(project.id, db);
  if (!kalkData) {
    throw new HttpError(
      409,
      'Für dieses Projekt ist keine Vorkalkulation verknüpft. Eine Bedarfsliste kann erst nach „Als Auftrag übernehmen“ aus einer Vorkalkulation erstellt werden.'
    );
  }

  const groupMaps = new Map(BEDARF_GROUPS.map(([key]) => [key, new Map()]));
  for (const pos of kalkData.calc.positions) {
    const posQty = num(pos.quantity);
    const posRef = String(pos.position_no || pos.short_text || '').trim();
    for (const comp of pos.components || []) {
      if (comp.category === 'lohn') continue;
      const group = groupMaps.get(comp.category);
      if (!group) continue;
      const total = round2(num(comp.quantity) * posQty);
      if (total <= 0) continue;
      const description = String(comp.description || '').trim() || '–';
      const unit = String(comp.unit || '').trim();
      const key = `${description.toLowerCase()}|${unit.toLowerCase()}`;
      if (!group.has(key)) {
        group.set(key, { description, unit, quantity: 0, positions: new Set() });
      }
      const row = group.get(key);
      row.quantity = round2(row.quantity + total);
      if (posRef) row.positions.add(posRef);
    }
  }

  const groups = [];
  let itemCount = 0;
  for (const [key, label] of BEDARF_GROUPS) {
    const rows = [...(groupMaps.get(key)?.values() || [])]
      .map((r) => ({
        description: r.description,
        unit: r.unit,
        quantity: round2(r.quantity),
        positions: [...r.positions],
      }))
      .sort(
        (a, b) =>
          a.description.localeCompare(b.description, 'de') || a.unit.localeCompare(b.unit, 'de')
      );
    if (rows.length) {
      groups.push({ category: key, label, rows });
      itemCount += rows.length;
    }
  }

  return {
    project,
    kalkulation: { kalkulation_number: kalkData.kalk.kalkulation_number, title: kalkData.kalk.title },
    groups,
    totals: { groups: groups.length, items: itemCount },
  };
}
