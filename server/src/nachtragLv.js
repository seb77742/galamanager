import { logHistory } from './history.js';
import { calcKalkulation, normalizeKalkulation } from './kalkulationCalc.js';

// Übernimmt das LV eines beauftragten Nachtrags (kalkulierte Vorkalkulation mit kind = 'nachtrag')
// als Kopie in das Projekt-Leistungsverzeichnis (lv_titles / lv_items, markiert mit nachtrag_kalkulation_id).
// Dadurch stehen die Nachtragspositionen im Bautagebuch zur Zeiterfassung zur Verfügung und können
// in den Projektdetails wie das normale LV dargestellt werden.

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export async function removeNachtragLvCopy(db, nachtragId) {
  // Löscht die kopierten Titel (CASCADE entfernt Untertitel und lv_items);
  // zusätzlich verbliebene markierte Positionen entfernen.
  await db.query('DELETE FROM lv_titles WHERE nachtrag_kalkulation_id = $1', [nachtragId]);
  await db.query('DELETE FROM lv_items WHERE nachtrag_kalkulation_id = $1', [nachtragId]);
}

export async function syncNachtragLv(db, nachtragId, { userId = null } = {}) {
  const id = Number(nachtragId);
  if (!Number.isInteger(id) || id <= 0) return { synced: false };
  const row = (await db.query('SELECT * FROM kalkulationen WHERE id = $1', [id])).rows[0];
  if (!row || row.kind !== 'nachtrag') return { synced: false };

  const existing = (
    await db.query('SELECT 1 FROM lv_titles WHERE nachtrag_kalkulation_id = $1 LIMIT 1', [id])
  ).rows[0];
  const shouldExist = row.status === 'auftrag_erhalten' && Boolean(row.project_id);

  if (!shouldExist) {
    if (existing) {
      await removeNachtragLvCopy(db, id);
      await logHistory(db, {
        bereich: 'lv',
        projectId: row.project_id || null,
        entityType: 'lv',
        action: 'geloescht',
        summary: `Nachtrag ${row.kalkulation_number} „${row.title}“ aus dem Leistungsverzeichnis entfernt`,
        details: { kalkulation_id: id },
        userId,
      });
    }
    return { synced: false, removed: Boolean(existing) };
  }

  // Bestehende Kopie nicht anfassen (Bautagebuch-Zuordnungen bleiben erhalten)
  if (existing) return { synced: true, existing: true };

  const titleRows = (
    await db.query('SELECT * FROM kalkulation_titles WHERE kalkulation_id = $1 ORDER BY sort_order, id', [id])
  ).rows;
  const posRows = (
    await db.query('SELECT * FROM kalkulation_positions WHERE kalkulation_id = $1 ORDER BY sort_order, id', [id])
  ).rows.map((p) => ({
    ...p,
    quantity: Number(p.quantity) || 0,
    price_override:
      p.price_override === null || p.price_override === undefined ? null : Number(p.price_override) || 0,
    components: [],
  }));
  const posIds = posRows.map((p) => p.id);
  if (posIds.length > 0) {
    const compRows = (
      await db.query(
        `SELECT position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order
           FROM kalkulation_components
          WHERE position_id = ANY($1::int[])
          ORDER BY position_id, sort_order, id`,
        [posIds]
      )
    ).rows;
    const byPos = new Map();
    for (const c of compRows) {
      if (!byPos.has(c.position_id)) byPos.set(c.position_id, []);
      byPos.get(c.position_id).push(c);
    }
    for (const p of posRows) p.components = byPos.get(p.id) || [];
  }
  const calc = calcKalkulation(normalizeKalkulation(row), posRows);
  const calcByPosition = new Map((calc.positions || []).map((p) => [p.id, p]));

  const childrenByParent = new Map();
  for (const t of titleRows) {
    const key = t.parent_id || null;
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(t);
  }
  const maxRoot = (
    await db.query(
      'SELECT COALESCE(MAX(sort_order), 0) AS m FROM lv_titles WHERE project_id = $1 AND parent_id IS NULL',
      [row.project_id]
    )
  ).rows[0];
  let rootOrder = Number(maxRoot?.m) || 0;
  let titleCount = 0;
  let positionCount = 0;

  async function insertTitle(t, parentId, order) {
    const tr = await db.query(
      `INSERT INTO lv_titles (project_id, parent_id, kind, title_no, name, sort_order, nachtrag_kalkulation_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [row.project_id, parentId, t.kind || 'titel', t.title_no, t.name, order, id]
    );
    const newTitleId = tr.rows[0].id;
    titleCount += 1;
    const positions = posRows.filter((p) => p.title_id === t.id);
    for (let i = 0; i < positions.length; i += 1) {
      const p = positions[i];
      const calcPos = calcByPosition.get(p.id);
      const lohnHours = calcPos ? Number(calcPos.lohn_hours) || 0 : 0;
      const hours = lohnHours > 0 ? round2(lohnHours) : null;
      const unitPrice = calcPos?.calculated ? calcPos.unit_price : null;
      const totalPrice = calcPos?.calculated ? calcPos.total_price : null;
      await db.query(
        `INSERT INTO lv_items (
           title_id, position_no, short_text, description, quantity, unit, hours,
           unit_price, total_price, position_type, sort_order, nachtrag_kalkulation_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          newTitleId,
          p.position_no,
          p.short_text,
          p.description,
          p.quantity,
          p.unit || '',
          hours,
          unitPrice,
          totalPrice,
          p.position_type || 'normal',
          i + 1,
          id,
        ]
      );
      positionCount += 1;
    }
    const children = childrenByParent.get(t.id) || [];
    for (let i = 0; i < children.length; i += 1) {
      await insertTitle(children[i], newTitleId, i + 1);
    }
  }

  const roots = childrenByParent.get(null) || [];
  for (let i = 0; i < roots.length; i += 1) {
    rootOrder += 1;
    await insertTitle(roots[i], null, rootOrder);
  }

  await logHistory(db, {
    bereich: 'lv',
    projectId: row.project_id,
    entityType: 'lv',
    action: 'uebernommen',
    summary: `Nachtrag ${row.kalkulation_number} „${row.title}“ ins Leistungsverzeichnis übernommen (${titleCount} Titel, ${positionCount} Positionen)`,
    details: {
      kalkulation_id: id,
      kalkulation_number: row.kalkulation_number,
      titles: titleCount,
      positions: positionCount,
    },
    userId,
  });
  return { synced: true, titles: titleCount, positions: positionCount };
}

// Beim Serverstart: fehlende Kopien für bereits beauftragte Nachträge nachholen,
// verwaiste Kopien (nicht mehr beauftragt) entfernen. Bestehende Kopien bleiben unangetastet.
export async function ensureCommissionedNachtragLv(db) {
  const commissioned = (
    await db.query("SELECT id FROM kalkulationen WHERE kind = 'nachtrag' AND status = 'auftrag_erhalten' AND project_id IS NOT NULL ORDER BY id")
  ).rows;
  for (const r of commissioned) {
    const existing = await db.query('SELECT 1 FROM lv_titles WHERE nachtrag_kalkulation_id = $1 LIMIT 1', [r.id]);
    if (existing.rowCount === 0) {
      try {
        await syncNachtragLv(db, r.id);
      } catch (err) {
        console.error(`Nachtrag ${r.id} konnte nicht ins LV übernommen werden:`, err.message);
      }
    }
  }
  const markerRows = (
    await db.query('SELECT DISTINCT nachtrag_kalkulation_id AS id FROM lv_titles WHERE nachtrag_kalkulation_id IS NOT NULL')
  ).rows;
  for (const m of markerRows) {
    const k = (await db.query('SELECT kind, status FROM kalkulationen WHERE id = $1', [m.id])).rows[0];
    if (!k || k.kind !== 'nachtrag' || k.status !== 'auftrag_erhalten') {
      await removeNachtragLvCopy(db, m.id);
    }
  }
}
