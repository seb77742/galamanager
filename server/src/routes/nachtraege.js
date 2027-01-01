import { Router } from 'express';
import { pool, isoDate } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';

// Nachträge je Projekt mit Status und Begründung (Admin/Bauleiter, LV-basiert)
const router = Router();
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const STATUSES = ['entwurf', 'eingereicht', 'beauftragt', 'abgelehnt'];
const OPEN_STATUSES = ['entwurf', 'eingereicht'];

const round4 = (n) => Math.round(n * 10000) / 10000;

function parseDate(value, label, fallback = null) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback;
  const s = String(value).trim();
  if (!isValidDate(s)) throw new HttpError(400, `${label} muss ein gültiges Datum sein (JJJJ-MM-TT).`);
  return s;
}

async function requireProject(projectId) {
  if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  const p = (await pool.query('SELECT id FROM projects WHERE id = $1', [projectId])).rows[0];
  if (!p) throw new HttpError(404, 'Projekt nicht gefunden.');
  return p;
}

async function findProjectLvItem(lvItemId, projectId) {
  if (lvItemId === undefined || lvItemId === null || lvItemId === '' || lvItemId === 0) return null;
  const id = Number(lvItemId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'LV-Bezug ist ungültig.');
  const row = (
    await pool.query(
      `SELECT i.id, i.position_no, i.short_text, i.description, i.unit
         FROM lv_items i
         JOIN lv_titles t ON t.id = i.title_id
        WHERE i.id = $1 AND t.project_id = $2`,
      [id, projectId]
    )
  ).rows[0];
  if (!row) throw new HttpError(400, 'Die gewählte LV-Position gehört nicht zu diesem Projekt.');
  return row;
}

const NACHTRAG_SELECT = `
  SELECT n.id, n.project_id, n.lv_item_id, n.number, n.title, n.reason, n.quantity, n.unit,
         n.unit_price, n.total_price, n.status, to_char(n.requested_on, 'YYYY-MM-DD') AS requested_on,
         to_char(n.decided_on, 'YYYY-MM-DD') AS decided_on, n.decision_note,
         n.created_by, u.name AS created_by_name, n.created_at, n.updated_at,
         i.position_no AS lv_position_no, i.short_text AS lv_short_text
    FROM lv_nachtraege n
    LEFT JOIN users u ON u.id = n.created_by
    LEFT JOIN lv_items i ON i.id = n.lv_item_id
`;

function normalizeNachtrag(row) {
  return {
    ...row,
    quantity: Number(row.quantity) || 0,
    unit_price: row.unit_price === null || row.unit_price === undefined ? null : Number(row.unit_price),
    total_price: row.total_price === null || row.total_price === undefined ? null : Number(row.total_price),
  };
}

function summarize(rows) {
  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  const sums = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  let openSum = 0;
  let orderedSum = 0;
  for (const r of rows) {
    counts[r.status] = (counts[r.status] || 0) + 1;
    const t = Number(r.total_price) || 0;
    sums[r.status] = round2((sums[r.status] || 0) + t);
    if (OPEN_STATUSES.includes(r.status)) openSum += t;
    if (r.status === 'beauftragt') orderedSum += t;
  }
  return {
    total: rows.length,
    counts,
    sums,
    open_sum: round2(openSum),
    ordered_sum: round2(orderedSum),
  };
}

async function nextNachtragNumber(projectId) {
  const rows = (await pool.query('SELECT number FROM lv_nachtraege WHERE project_id = $1', [projectId])).rows;
  let max = 0;
  for (const r of rows) {
    const m = /(\d+)\s*$/.exec(String(r.number || ''));
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `N-${String(max + 1).padStart(2, '0')}`;
}

function parseNachtragBody(body, existing = null) {
  const b = body || {};
  const title = clean(b.title !== undefined ? b.title : existing?.title);
  if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung für den Nachtrag angeben.');
  if (title.length > 300) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const reason = clean(b.reason !== undefined ? b.reason : existing?.reason);
  if (reason && reason.length > 3000) throw new HttpError(400, 'Die Begründung ist zu lang.');
  const quantityRaw = b.quantity !== undefined ? b.quantity : existing?.quantity ?? 0;
  const quantity = Number(String(quantityRaw).replace(',', '.'));
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) {
    throw new HttpError(400, 'Bitte eine gültige Menge angeben (0 oder größer).');
  }
  const unit = clean(b.unit !== undefined ? b.unit : existing?.unit) || '';
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  let unit_price = null;
  const priceRaw = b.unit_price !== undefined ? b.unit_price : existing?.unit_price;
  if (priceRaw !== undefined && priceRaw !== null && String(priceRaw).trim() !== '') {
    const p = Number(String(priceRaw).trim().replace(',', '.'));
    if (!Number.isFinite(p) || p < 0 || p > 100000000) throw new HttpError(400, 'Der Einheitspreis ist ungültig.');
    unit_price = round4(p);
  }
  const status = clean(b.status !== undefined ? b.status : existing?.status) || 'entwurf';
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Bitte einen gültigen Status wählen.');
  const decision_note = clean(b.decision_note !== undefined ? b.decision_note : existing?.decision_note);
  if (decision_note && decision_note.length > 2000) throw new HttpError(400, 'Die Entscheidungsnotiz ist zu lang.');
  const requested_on = parseDate(
    b.requested_on !== undefined ? b.requested_on : undefined,
    'Das Nachtragsdatum',
    existing?.requested_on || isoDate(new Date())
  );
  let decided_on = existing?.decided_on || null;
  if (b.decided_on !== undefined) decided_on = parseDate(b.decided_on, 'Das Entscheidungsdatum', null);
  if (status === 'beauftragt' || status === 'abgelehnt') {
    if (!decided_on) decided_on = isoDate(new Date());
  } else {
    decided_on = null;
  }
  const qty = round2(quantity);
  const total_price = unit_price === null ? null : round2(qty * unit_price);
  return { title, reason, quantity: qty, unit, unit_price, total_price, status, requested_on, decided_on, decision_note };
}

router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  await requireProject(projectId);
  const rows = (
    await pool.query(`${NACHTRAG_SELECT} WHERE n.project_id = $1 ORDER BY n.requested_on DESC, n.id DESC`, [projectId])
  ).rows.map(normalizeNachtrag);
  res.json({ nachtraege: rows, summary: summarize(rows) });
});

router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  await requireProject(projectId);
  const lvItem = await findProjectLvItem(body.lv_item_id, projectId);
  const data = parseNachtragBody(body);
  const unit = data.unit || lvItem?.unit || '';
  const number = await nextNachtragNumber(projectId);
  const { rows } = await pool.query(
    `INSERT INTO lv_nachtraege
       (project_id, lv_item_id, number, title, reason, quantity, unit, unit_price, total_price,
        status, requested_on, decided_on, decision_note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     RETURNING id`,
    [
      projectId,
      lvItem?.id || null,
      number,
      data.title,
      data.reason,
      data.quantity,
      unit,
      data.unit_price,
      data.total_price,
      data.status,
      data.requested_on,
      data.decided_on,
      data.decision_note,
      req.user.id,
    ]
  );
  const created = normalizeNachtrag(
    (await pool.query(`${NACHTRAG_SELECT} WHERE n.id = $1`, [rows[0].id])).rows[0]
  );
  res.status(201).json({ nachtrag: created });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Nachtrags-ID ist ungültig.');
  const existing = (await pool.query('SELECT * FROM lv_nachtraege WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Nachtrag nicht gefunden.');
  const body = req.body || {};
  const lvItemId = body.lv_item_id !== undefined ? body.lv_item_id : existing.lv_item_id;
  const lvItem = await findProjectLvItem(lvItemId, existing.project_id);
  const data = parseNachtragBody(body, existing);
  const unit = data.unit || lvItem?.unit || '';
  await pool.query(
    `UPDATE lv_nachtraege
        SET lv_item_id = $1, title = $2, reason = $3, quantity = $4, unit = $5, unit_price = $6, total_price = $7,
            status = $8, requested_on = $9, decided_on = $10, decision_note = $11, updated_at = now()
      WHERE id = $12`,
    [
      lvItem?.id || null,
      data.title,
      data.reason,
      data.quantity,
      unit,
      data.unit_price,
      data.total_price,
      data.status,
      data.requested_on,
      data.decided_on,
      data.decision_note,
      id,
    ]
  );
  const updated = normalizeNachtrag(
    (await pool.query(`${NACHTRAG_SELECT} WHERE n.id = $1`, [id])).rows[0]
  );
  res.json({ nachtrag: updated });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM lv_nachtraege WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Nachtrag nicht gefunden.');
  res.json({ ok: true });
});

export default router;
