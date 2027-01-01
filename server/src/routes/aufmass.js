import { Router } from 'express';
import { pool, isoDate } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate } from '../utils.js';

// Aufmaß / Mengennachweis je Projekt: Blätter mit Zeilen, die auf LV-Positionen verweisen.
// Admin/Bauleiter (LV-basiert, wie Kalkulation); Mitarbeiter haben keinen Zugriff.
const router = Router();
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const round3 = (n) => Math.round(n * 1000) / 1000;
const STATUSES = ['entwurf', 'geprueft'];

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

// LV-Position eines Projekts inkl. Anzeigeangaben (oder null)
async function findProjectLvItem(lvItemId, projectId) {
  if (lvItemId === undefined || lvItemId === null || lvItemId === '' || lvItemId === 0) return null;
  const id = Number(lvItemId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'LV-Position ist ungültig.');
  const row = (
    await pool.query(
      `SELECT i.id, i.position_no, i.short_text, i.description, i.unit, i.quantity
         FROM lv_items i
         JOIN lv_titles t ON t.id = i.title_id
        WHERE i.id = $1 AND t.project_id = $2`,
      [id, projectId]
    )
  ).rows[0];
  if (!row) throw new HttpError(400, 'Die gewählte LV-Position gehört nicht zu diesem Projekt.');
  return row;
}

function positionLabel(row) {
  return [row.position_no, row.short_text || row.description].filter(Boolean).join(' ').slice(0, 300) || null;
}

// Alle Aufmaßblätter inkl. Zeilen sowie Abgleich je LV-Position
async function fetchAufmasse(projectId) {
  const sheets = (
    await pool.query(
      `SELECT a.id, a.project_id, a.title, to_char(a.measured_on, 'YYYY-MM-DD') AS measured_on, a.note,
              a.status, a.created_by, u.name AS created_by_name, a.created_at, a.updated_at
         FROM lv_aufmasse a
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.project_id = $1
        ORDER BY a.measured_on DESC, a.id DESC`,
      [projectId]
    )
  ).rows;
  const sheetIds = sheets.map((s) => s.id);
  const items = sheetIds.length
    ? (
        await pool.query(
          `SELECT p.id, p.aufmass_id, p.lv_item_id, p.position_label, p.description, p.formula, p.quantity,
                  p.unit, p.note, p.sort_order, p.created_at,
                  i.position_no AS lv_position_no, i.short_text AS lv_short_text, i.unit AS lv_unit,
                  i.quantity AS lv_quantity
             FROM lv_aufmass_positionen p
             LEFT JOIN lv_items i ON i.id = p.lv_item_id
            WHERE p.aufmass_id = ANY($1::int[])
            ORDER BY p.sort_order, p.id`,
          [sheetIds]
        )
      ).rows.map((r) => ({ ...r, quantity: Number(r.quantity) || 0 }))
    : [];
  const itemsBySheet = new Map();
  for (const it of items) {
    if (!itemsBySheet.has(it.aufmass_id)) itemsBySheet.set(it.aufmass_id, []);
    itemsBySheet.get(it.aufmass_id).push(it);
  }

  const lvItems = (
    await pool.query(
      `SELECT i.id, i.title_id, i.position_no, i.short_text, i.description, i.quantity, i.unit,
              t.title_no, t.name AS title_name
         FROM lv_items i
         JOIN lv_titles t ON t.id = i.title_id
        WHERE t.project_id = $1
        ORDER BY t.sort_order, t.id, i.sort_order, i.id`,
      [projectId]
    )
  ).rows.map((r) => ({ ...r, quantity: Number(r.quantity) || 0 }));

  const measuredByItem = new Map();
  for (const it of items) {
    if (!it.lv_item_id) continue;
    measuredByItem.set(it.lv_item_id, round3((measuredByItem.get(it.lv_item_id) || 0) + it.quantity));
  }
  const summary = lvItems.map((li) => {
    const measured = round3(measuredByItem.get(li.id) || 0);
    const diff = round3(measured - li.quantity);
    let status = 'offen';
    if (measured > 0) status = li.quantity > 0 && measured + 0.0005 < li.quantity ? 'teilweise' : 'voll';
    return {
      lv_item_id: li.id,
      position_no: li.position_no,
      short_text: li.short_text,
      description: li.description,
      title_no: li.title_no,
      title_name: li.title_name,
      lv_quantity: li.quantity,
      unit: li.unit,
      measured_quantity: measured,
      difference: diff,
      percent: li.quantity > 0 ? round3((measured / li.quantity) * 100) : null,
      status,
    };
  });

  return {
    sheets: sheets.map((s) => ({ ...s, items: itemsBySheet.get(s.id) || [] })),
    lv_items: lvItems,
    summary,
  };
}

router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  await requireProject(projectId);
  res.json(await fetchAufmasse(projectId));
});

// Aufmaßblatt anlegen
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  await requireProject(projectId);
  const title = clean(body.title);
  if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung für das Aufmaßblatt angeben.');
  if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const note = clean(body.note);
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz ist zu lang.');
  const measured_on = parseDate(body.measured_on, 'Das Aufmaßdatum', isoDate(new Date()));
  const { rows } = await pool.query(
    `INSERT INTO lv_aufmasse (project_id, title, measured_on, note, created_by)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING id, project_id, title, to_char(measured_on, 'YYYY-MM-DD') AS measured_on, note, status, created_by, created_at, updated_at`,
    [projectId, title, measured_on, note, req.user.id]
  );
  res.status(201).json({ sheet: { ...rows[0], items: [] } });
});

// Aufmaßblatt ändern (Bezeichnung, Datum, Notiz, Status)
router.put('/sheets/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Aufmaßblatt nicht gefunden.');
  const body = req.body || {};
  const title = body.title !== undefined ? clean(body.title) : existing.title;
  if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung für das Aufmaßblatt angeben.');
  if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const note = body.note !== undefined ? clean(body.note) : existing.note;
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz ist zu lang.');
  const measured_on =
    body.measured_on !== undefined
      ? parseDate(body.measured_on, 'Das Aufmaßdatum', existing.measured_on)
      : existing.measured_on;
  const status = body.status !== undefined ? clean(body.status) || existing.status : existing.status;
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Bitte einen gültigen Status wählen (Entwurf oder Geprüft).');
  const { rows } = await pool.query(
    `UPDATE lv_aufmasse SET title = $1, measured_on = $2, note = $3, status = $4, updated_at = now()
      WHERE id = $5
      RETURNING id, project_id, title, to_char(measured_on, 'YYYY-MM-DD') AS measured_on, note, status, created_by, created_at, updated_at`,
    [title, measured_on, note, status, id]
  );
  res.json({ sheet: rows[0] });
});

router.delete('/sheets/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM lv_aufmasse WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Aufmaßblatt nicht gefunden.');
  res.json({ ok: true });
});

function parseAufmassItem(body, existing = null) {
  const rawQty = body.quantity !== undefined ? body.quantity : existing?.quantity;
  const quantity = Number(String(rawQty ?? '').replace(',', '.'));
  if (!Number.isFinite(quantity) || quantity < 0 || quantity > 100000000) {
    throw new HttpError(400, 'Bitte eine gültige Menge angeben (0 oder größer).');
  }
  const formula = clean(body.formula !== undefined ? body.formula : existing?.formula);
  if (formula && formula.length > 300) throw new HttpError(400, 'Die Formel/Maße sind zu lang.');
  const note = clean(body.note !== undefined ? body.note : existing?.note);
  if (note && note.length > 500) throw new HttpError(400, 'Die Notiz ist zu lang.');
  const description = clean(body.description !== undefined ? body.description : existing?.description);
  const unit = clean(body.unit !== undefined ? body.unit : existing?.unit) || '';
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  return { quantity: round3(quantity), formula, note, description, unit };
}

// Zeile zu einem Aufmaßblatt hinzufügen (optional mit LV-Position verknüpft)
router.post('/sheets/:id/items', async (req, res) => {
  const sheetId = Number(req.params.id);
  const sheet = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [sheetId])).rows[0];
  if (!sheet) throw new HttpError(404, 'Aufmaßblatt nicht gefunden.');
  const body = req.body || {};
  const lvItem = await findProjectLvItem(body.lv_item_id, sheet.project_id);
  const data = parseAufmassItem(body);
  const description = data.description || (lvItem ? lvItem.short_text || lvItem.description : null);
  if (!description) throw new HttpError(400, 'Bitte eine Beschreibung oder eine LV-Position angeben.');
  if (description.length > 1000) throw new HttpError(400, 'Die Beschreibung ist zu lang.');
  const unit = data.unit || (lvItem?.unit ?? '');
  const { rows } = await pool.query(
    `INSERT INTO lv_aufmass_positionen
       (aufmass_id, lv_item_id, position_label, description, formula, quantity, unit, note, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
             COALESCE((SELECT MAX(sort_order) + 1 FROM lv_aufmass_positionen WHERE aufmass_id = $1), 1))
     RETURNING id, aufmass_id, lv_item_id, position_label, description, formula, quantity, unit, note, sort_order, created_at`,
    [sheetId, lvItem?.id || null, lvItem ? positionLabel(lvItem) : null, description, data.formula, data.quantity, unit, data.note]
  );
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [sheetId]);
  res.status(201).json({ item: { ...rows[0], quantity: Number(rows[0].quantity) || 0 } });
});

router.put('/items/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (
    await pool.query(
      `SELECT p.*, a.project_id FROM lv_aufmass_positionen p JOIN lv_aufmasse a ON a.id = p.aufmass_id WHERE p.id = $1`,
      [id]
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Aufmaßzeile nicht gefunden.');
  const body = req.body || {};
  const lvItemId = body.lv_item_id !== undefined ? body.lv_item_id : existing.lv_item_id;
  const lvItem = await findProjectLvItem(lvItemId, existing.project_id);
  const data = parseAufmassItem(body, existing);
  const description = clean(body.description !== undefined ? body.description : existing.description || (lvItem ? lvItem.short_text || lvItem.description : null));
  if (!description) throw new HttpError(400, 'Bitte eine Beschreibung oder eine LV-Position angeben.');
  if (description.length > 1000) throw new HttpError(400, 'Die Beschreibung ist zu lang.');
  const unit =
    body.unit !== undefined && clean(body.unit) !== null
      ? data.unit
      : existing.unit || lvItem?.unit || data.unit || '';
  const { rows } = await pool.query(
    `UPDATE lv_aufmass_positionen
        SET lv_item_id = $1, position_label = $2, description = $3, formula = $4, quantity = $5, unit = $6, note = $7
      WHERE id = $8
      RETURNING id, aufmass_id, lv_item_id, position_label, description, formula, quantity, unit, note, sort_order, created_at`,
    [
      lvItem?.id || null,
      lvItem ? positionLabel(lvItem) : existing.position_label,
      description,
      data.formula,
      data.quantity,
      unit,
      data.note,
      id,
    ]
  );
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [existing.aufmass_id]);
  res.json({ item: { ...rows[0], quantity: Number(rows[0].quantity) || 0 } });
});

router.delete('/items/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (
    await pool.query('SELECT id, aufmass_id FROM lv_aufmass_positionen WHERE id = $1', [id])
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Aufmaßzeile nicht gefunden.');
  await pool.query('DELETE FROM lv_aufmass_positionen WHERE id = $1', [id]);
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [existing.aufmass_id]);
  res.json({ ok: true });
});

export default router;
