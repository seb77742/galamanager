import { Router } from 'express';
import { pool, isoDate } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate } from '../utils.js';
import { logHistory } from '../history.js';
import {
  MENGEN_FORMEL_MAP,
  evaluateMengenFormel,
  formatMengenFormelText,
} from '../../../shared/mengennachweisFormeln.js';
import { generateMengennachweisPdfBuffer, mengennachweisPdfFilename } from '../mengennachweisPdf.js';
import { sortiereMengenzeilen, sortiereNachOrdnungszahl } from '../../../shared/ordnungszahl.js';

// Mengennachweis je Projekt: mehrere Mengennachweise mit Formel-Mengenzeilen,
// Zusammenfassungen und Mengen-Soll/Ist-Vergleich (Admin/Bauleiter, LV-basiert).
const router = Router();
router.use(requireAuth, requireRole('admin', 'bauleiter'));

const STATUSES = ['entwurf', 'geprueft'];
const REF_KINDS = ['menge', 'hilfswert', 'kommentar'];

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

function parseIdList(raw) {
  if (!Array.isArray(raw)) return [];
  const ids = [];
  for (const v of raw) {
    const n = Number(v);
    if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Ungültige Auswahl.');
    if (!ids.includes(n)) ids.push(n);
  }
  return ids;
}

async function requireSummary(summaryId) {
  const id = Number(summaryId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Zusammenfassungs-ID ist ungültig.');
  const row = (await pool.query('SELECT * FROM lv_aufmass_summaries WHERE id = $1', [id])).rows[0];
  if (!row) throw new HttpError(404, 'Zusammenfassung nicht gefunden.');
  return row;
}

function normalizeLine(row) {
  return {
    ...row,
    quantity: Number(row.quantity) || 0,
    formula_values: row.formula_values && typeof row.formula_values === 'object' ? row.formula_values : {},
    formula_key: row.formula_key || 'freie_menge',
    reference_kind: row.reference_kind || 'menge',
  };
}

// Alle Mengennachweise inkl. Mengenzeilen, Zusammenfassungen und LV-Positionen
async function fetchMengenData(projectId) {
  const sheets = (
    await pool.query(
      `SELECT a.id, a.project_id, a.title, to_char(a.measured_on, 'YYYY-MM-DD') AS measured_on, a.note,
              a.status, a.is_active, a.created_by, u.name AS created_by_name, a.created_at, a.updated_at
         FROM lv_aufmasse a
         LEFT JOIN users u ON u.id = a.created_by
        WHERE a.project_id = $1
        ORDER BY a.is_active DESC, a.measured_on DESC, a.id DESC`,
      [projectId]
    )
  ).rows;
  const sheetIds = sheets.map((s) => s.id);
  const items = sheetIds.length
    ? (
        await pool.query(
          `SELECT p.id, p.aufmass_id, p.lv_item_id, p.position_label, p.description, p.formula,
                  p.formula_key, p.formula_values, p.reference_kind, p.quantity, p.unit, p.note,
                  p.sort_order, p.created_at,
                  i.position_no AS lv_position_no, i.short_text AS lv_short_text, i.unit AS lv_unit,
                  i.quantity AS lv_quantity
             FROM lv_aufmass_positionen p
             LEFT JOIN lv_items i ON i.id = p.lv_item_id
            WHERE p.aufmass_id = ANY($1::int[])
            ORDER BY p.sort_order, p.id`,
          [sheetIds]
        )
      ).rows.map(normalizeLine)
    : [];
  const itemsBySheet = new Map();
  for (const it of items) {
    if (!itemsBySheet.has(it.aufmass_id)) itemsBySheet.set(it.aufmass_id, []);
    itemsBySheet.get(it.aufmass_id).push(it);
  }

  const summaries = (
    await pool.query(
      `SELECT s.id, s.project_id, s.name, s.note, s.created_by, u.name AS created_by_name,
              s.created_at, s.updated_at
         FROM lv_aufmass_summaries s
         LEFT JOIN users u ON u.id = s.created_by
        WHERE s.project_id = $1
        ORDER BY s.name, s.id`,
      [projectId]
    )
  ).rows;
  const summaryIds = summaries.map((s) => s.id);
  const links = summaryIds.length
    ? (
        await pool.query(
          `SELECT summary_id, aufmass_id FROM lv_aufmass_summary_sheets
            WHERE summary_id = ANY($1::int[]) ORDER BY summary_id, aufmass_id`,
          [summaryIds]
        )
      ).rows
    : [];
  const bySummary = new Map();
  for (const l of links) {
    if (!bySummary.has(l.summary_id)) bySummary.set(l.summary_id, []);
    bySummary.get(l.summary_id).push(l.aufmass_id);
  }

  const lvItems = (
    await pool.query(
      `SELECT i.id, i.title_id, i.position_no, i.short_text, i.description, i.quantity, i.unit,
              i.unit_price, t.title_no, t.name AS title_name
         FROM lv_items i
         JOIN lv_titles t ON t.id = i.title_id
        WHERE t.project_id = $1
        ORDER BY t.sort_order, t.id, i.sort_order, i.id`,
      [projectId]
    )
  ).rows.map((r) => ({
    ...r,
    quantity: Number(r.quantity) || 0,
    unit_price: r.unit_price === null || r.unit_price === undefined ? null : Number(r.unit_price),
  }));

  return {
    sheets: sheets.map((s) => ({ ...s, items: sortiereMengenzeilen(itemsBySheet.get(s.id) || []) })),
    summaries: summaries.map((s) => ({ ...s, sheet_ids: bySummary.get(s.id) || [] })),
    lv_items: sortiereNachOrdnungszahl(lvItems, (li) => li.position_no),
  };
}

function logMn(db, { projectId, entityType = 'mengennachweis', entityId = null, action, summary, details = null, userId }) {
  return logHistory(db, { bereich: 'lv', projectId, entityType, entityId, action, summary, details, userId });
}

// --- Mengennachweise (Kopfdaten) ---

function parseSheetBody(body, existing = null) {
  const b = body || {};
  const title = clean(b.title !== undefined ? b.title : existing?.title);
  if (!title) throw new HttpError(400, 'Bitte eine Bezeichnung für den Mengennachweis angeben.');
  if (title.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const note = clean(b.note !== undefined ? b.note : existing?.note);
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz ist zu lang.');
  const measured_on =
    b.measured_on !== undefined
      ? parseDate(b.measured_on, 'Das Aufmaßdatum', existing?.measured_on || isoDate(new Date()))
      : existing?.measured_on || isoDate(new Date());
  const status = b.status !== undefined ? clean(b.status) || existing?.status || 'entwurf' : existing?.status || 'entwurf';
  if (!STATUSES.includes(status)) throw new HttpError(400, 'Bitte einen gültigen Status wählen (Entwurf oder Geprüft).');
  return { title, note, measured_on, status };
}

router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  await requireProject(projectId);
  res.json(await fetchMengenData(projectId));
});

// Neuer Mengennachweis (erster wird automatisch aktiv)
router.post('/', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  await requireProject(projectId);
  const data = parseSheetBody(body);
  const countRes = await pool.query('SELECT COUNT(*)::int AS c FROM lv_aufmasse WHERE project_id = $1', [projectId]);
  const makeActive = Number(countRes.rows[0].c) === 0 || body.is_active === true;
  const client = await pool.connect();
  let sheet;
  try {
    await client.query('BEGIN');
    if (makeActive) {
      await client.query('UPDATE lv_aufmasse SET is_active = FALSE WHERE project_id = $1 AND is_active', [projectId]);
    }
    const { rows } = await client.query(
      `INSERT INTO lv_aufmasse (project_id, title, measured_on, note, status, is_active, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, project_id, title, to_char(measured_on, 'YYYY-MM-DD') AS measured_on, note, status,
                 is_active, created_by, created_at, updated_at`,
      [projectId, data.title, data.measured_on, data.note, data.status, makeActive, req.user.id]
    );
    sheet = rows[0];
    await logMn(client, {
      projectId,
      entityId: sheet.id,
      action: 'angelegt',
      summary: `Mengennachweis angelegt: „${sheet.title}“${makeActive ? ' (aktiv)' : ''}`,
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ sheet: { ...sheet, items: [] } });
});

router.put('/sheets/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Mengennachweis nicht gefunden.');
  const data = parseSheetBody(req.body || {}, existing);
  const { rows } = await pool.query(
    `UPDATE lv_aufmasse SET title = $1, measured_on = $2, note = $3, status = $4, updated_at = now()
      WHERE id = $5
      RETURNING id, project_id, title, to_char(measured_on, 'YYYY-MM-DD') AS measured_on, note, status,
                is_active, created_by, created_at, updated_at`,
    [data.title, data.measured_on, data.note, data.status, id]
  );
  await logMn(pool, {
    projectId: existing.project_id,
    entityId: id,
    action: 'geaendert',
    summary: `Mengennachweis geändert: „${data.title}“`,
    details: { status: data.status, measured_on: data.measured_on },
    userId: req.user.id,
  });
  res.json({ sheet: rows[0] });
});

// Mengennachweis als aktiv setzen (je Projekt ist einer aktiv)
router.post('/sheets/:id/activate', async (req, res) => {
  const id = Number(req.params.id);
  const sheet = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [id])).rows[0];
  if (!sheet) throw new HttpError(404, 'Mengennachweis nicht gefunden.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('UPDATE lv_aufmasse SET is_active = FALSE WHERE project_id = $1 AND id <> $2 AND is_active', [
      sheet.project_id,
      id,
    ]);
    await client.query('UPDATE lv_aufmasse SET is_active = TRUE WHERE id = $1', [id]);
    await logMn(client, {
      projectId: sheet.project_id,
      entityId: id,
      action: 'aktiv',
      summary: `Mengennachweis aktiv gesetzt: „${sheet.title}“`,
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ ok: true, active_id: id });
});

// Mengennachweis kopieren (Kopf + alle Mengenzeilen; Kopie ist nicht aktiv)
router.post('/sheets/:id/copy', async (req, res) => {
  const id = Number(req.params.id);
  const source = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [id])).rows[0];
  if (!source) throw new HttpError(404, 'Mengennachweis nicht gefunden.');
  const title = `${source.title} (Kopie)`.slice(0, 200);
  const client = await pool.connect();
  let copied;
  try {
    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO lv_aufmasse (project_id, title, measured_on, note, status, is_active, created_by)
       VALUES ($1,$2,$3,$4,$5,FALSE,$6)
       RETURNING id, project_id, title, to_char(measured_on, 'YYYY-MM-DD') AS measured_on, note, status,
                 is_active, created_by, created_at, updated_at`,
      [source.project_id, title, isoDate(new Date()), source.note, 'entwurf', req.user.id]
    );
    copied = ins.rows[0];
    const lines = (await client.query('SELECT * FROM lv_aufmass_positionen WHERE aufmass_id = $1 ORDER BY sort_order, id', [id]))
      .rows;
    for (const l of lines) {
      await client.query(
        `INSERT INTO lv_aufmass_positionen
           (aufmass_id, lv_item_id, position_label, description, formula, formula_key, formula_values,
            reference_kind, quantity, unit, note, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,$12)`,
        [
          copied.id,
          l.lv_item_id,
          l.position_label,
          l.description,
          l.formula,
          l.formula_key || 'freie_menge',
          JSON.stringify(l.formula_values || (l.formula_key ? {} : { menge: Number(l.quantity) || 0 })),
          l.reference_kind || 'menge',
          l.quantity,
          l.unit,
          l.note,
          l.sort_order,
        ]
      );
    }
    await logMn(client, {
      projectId: source.project_id,
      entityId: copied.id,
      action: 'kopiert',
      summary: `Mengennachweis kopiert: „${source.title}“ → „${title}“ (${lines.length} Zeilen)`,
      details: { source_id: id, lines: lines.length },
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ sheet: { ...copied, items: [] } });
});

router.delete('/sheets/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [id])).rows[0];
  if (!existing) throw new HttpError(404, 'Mengennachweis nicht gefunden.');
  const used = await pool.query(
    `SELECT s.name FROM lv_aufmass_summary_sheets x
       JOIN lv_aufmass_summaries s ON s.id = x.summary_id
      WHERE x.aufmass_id = $1 LIMIT 1`,
    [id]
  );
  if (used.rows[0]) {
    throw new HttpError(
      409,
      `Der Mengennachweis wird in der Zusammenfassung „${used.rows[0].name}“ verwendet und kann nicht gelöscht werden.`
    );
  }
  await pool.query('DELETE FROM lv_aufmasse WHERE id = $1', [id]);
  await logMn(pool, {
    projectId: existing.project_id,
    entityId: id,
    action: 'geloescht',
    summary: `Mengennachweis gelöscht: „${existing.title}“`,
    userId: req.user.id,
  });
  res.json({ ok: true });
});

// Mengennachweis als PDF ausgeben und automatisch eine Kopie in der Bauakte (Kategorie „Aufmaße“) ablegen
router.get('/sheets/:id/pdf', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Mengennachweis-ID ist ungültig.');
  const sheetRow = (
    await pool.query(
      `SELECT a.id, a.project_id, a.title, to_char(a.measured_on, 'YYYY-MM-DD') AS measured_on, a.note,
              a.status, a.is_active
         FROM lv_aufmasse a WHERE a.id = $1`,
      [id]
    )
  ).rows[0];
  if (!sheetRow) throw new HttpError(404, 'Mengennachweis nicht gefunden.');
  const project = (
    await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [sheetRow.project_id])
  ).rows[0];
  if (!project) throw new HttpError(404, 'Projekt nicht gefunden.');

  const items = sortiereMengenzeilen(
    (
      await pool.query(
        `SELECT p.id, p.aufmass_id, p.lv_item_id, p.position_label, p.description, p.formula,
                p.formula_key, p.formula_values, p.reference_kind, p.quantity, p.unit, p.note,
                p.sort_order, p.created_at, i.position_no AS lv_position_no
           FROM lv_aufmass_positionen p
           LEFT JOIN lv_items i ON i.id = p.lv_item_id
          WHERE p.aufmass_id = $1
          ORDER BY p.sort_order, p.id`,
        [id]
      )
    ).rows.map(normalizeLine)
  );
  const lvItems = sortiereNachOrdnungszahl(
    (
      await pool.query(
        `SELECT i.id, i.position_no, i.short_text, i.description, i.quantity, i.unit,
                t.title_no, t.name AS title_name
           FROM lv_items i
           JOIN lv_titles t ON t.id = i.title_id
          WHERE t.project_id = $1
          ORDER BY t.sort_order, t.id, i.sort_order, i.id`,
        [sheetRow.project_id]
      )
    ).rows.map((r) => ({ ...r, quantity: Number(r.quantity) || 0 })),
    (li) => li.position_no
  );

  const pdfBuf = await generateMengennachweisPdfBuffer({
    project,
    sheet: { ...sheetRow, items },
    lvItems,
    generatedBy: req.user?.name || '',
  });
  const filename = mengennachweisPdfFilename(sheetRow);
  await pool.query(
    `INSERT INTO project_files (
       project_id, kind, title, note, filename, mime_type, size_bytes, data, visible_to_employees, created_by)
     VALUES ($1, 'aufmass', $2, $3, $4, 'application/pdf', $5, $6, FALSE, $7)`,
    [
      sheetRow.project_id,
      `Mengennachweis ${sheetRow.title}`.slice(0, 200),
      `Automatisch aus Mengennachweis „${sheetRow.title}“ als PDF ausgegeben.`.slice(0, 1000),
      filename,
      pdfBuf.length,
      pdfBuf,
      req.user.id,
    ]
  );
  await logMn(pool, {
    projectId: sheetRow.project_id,
    entityType: 'mengennachweis',
    entityId: id,
    action: 'pdf',
    summary: `Mengennachweis „${sheetRow.title}“ als PDF ausgegeben und in der Bauakte abgelegt`,
    userId: req.user.id,
  });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`
  );
  res.setHeader('Cache-Control', 'no-store');
  res.send(pdfBuf);
});

// --- Mengenzeilen (Formel-basiert) ---

async function buildLineData(body, existing, projectId) {
  const b = body || {};
  const lvItem = await findProjectLvItem(
    b.lv_item_id !== undefined ? b.lv_item_id : existing?.lv_item_id,
    projectId
  );
  const existingKey = existing ? existing.formula_key || 'freie_menge' : null;
  const formula_key = clean(b.formula_key) || existingKey || 'freie_menge';
  if (!MENGEN_FORMEL_MAP[formula_key]) throw new HttpError(400, 'Bitte eine gültige Formel auswählen.');

  const reference_kind =
    formula_key === 'kommentar'
      ? 'kommentar'
      : clean(b.reference_kind) || (existing && existing.reference_kind !== 'kommentar' ? existing.reference_kind : 'menge');
  if (formula_key !== 'kommentar' && !['menge', 'hilfswert'].includes(reference_kind)) {
    throw new HttpError(400, 'Bitte eine gültige Zeilenart wählen (Mengenzeile oder Hilfswert).');
  }
  if (!REF_KINDS.includes(reference_kind)) throw new HttpError(400, 'Bitte eine gültige Zeilenart wählen.');

  let formula_values;
  if (b.formula_values !== undefined) {
    if (b.formula_values && typeof b.formula_values !== 'object') {
      throw new HttpError(400, 'Die Formelwerte sind ungültig.');
    }
    formula_values = b.formula_values || {};
  } else if (existing && (existing.formula_key || 'freie_menge') === formula_key) {
    formula_values = existing.formula_values && Object.keys(existing.formula_values).length
      ? existing.formula_values
      : existingKey === 'freie_menge'
        ? { menge: Number(existing.quantity) || 0 }
        : {};
  } else {
    formula_values = {};
  }

  let evaluated;
  try {
    evaluated = evaluateMengenFormel(formula_key, formula_values);
  } catch (err) {
    throw new HttpError(400, err.message);
  }

  let description = clean(b.description !== undefined ? b.description : existing?.description);
  if (formula_key === 'kommentar' && !description) {
    throw new HttpError(400, 'Bitte einen Kommentartext angeben.');
  }
  if (!description) {
    description = lvItem?.short_text || lvItem?.description || MENGEN_FORMEL_MAP[formula_key].label;
  }
  if (description.length > 1000) throw new HttpError(400, 'Die Beschreibung ist zu lang.');
  const note = clean(b.note !== undefined ? b.note : existing?.note);
  if (note && note.length > 1000) throw new HttpError(400, 'Die Notiz ist zu lang.');

  let unit;
  if (lvItem) unit = lvItem.unit || '';
  else if (b.unit !== undefined) unit = clean(b.unit) || '';
  else if (existing) unit = existing.unit || evaluated.unit || '';
  else unit = evaluated.unit || '';
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');

  const formulaText = formula_key === 'kommentar' ? 'Kommentarzeile' : formatMengenFormelText(formula_key, evaluated.values);
  return {
    lv_item_id: lvItem ? lvItem.id : null,
    position_label: lvItem ? [lvItem.position_no, lvItem.short_text || lvItem.description].filter(Boolean).join(' ').slice(0, 300) : null,
    description,
    formula_key,
    formula_values: evaluated.values,
    reference_kind: formula_key === 'kommentar' ? 'kommentar' : reference_kind,
    formula: formulaText.slice(0, 1000),
    quantity: formula_key === 'kommentar' ? 0 : evaluated.quantity,
    unit,
    note,
  };
}

const LINE_RETURNING = `id, aufmass_id, lv_item_id, position_label, description, formula, formula_key, formula_values,
  reference_kind, quantity, unit, note, sort_order, created_at`;

router.post('/sheets/:id/items', async (req, res) => {
  const sheetId = Number(req.params.id);
  const sheet = (await pool.query('SELECT * FROM lv_aufmasse WHERE id = $1', [sheetId])).rows[0];
  if (!sheet) throw new HttpError(404, 'Mengennachweis nicht gefunden.');
  const data = await buildLineData(req.body || {}, null, sheet.project_id);
  const { rows } = await pool.query(
    `INSERT INTO lv_aufmass_positionen
       (aufmass_id, lv_item_id, position_label, description, formula, formula_key, formula_values,
        reference_kind, quantity, unit, note, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,
             COALESCE((SELECT MAX(sort_order) + 1 FROM lv_aufmass_positionen WHERE aufmass_id = $1), 1))
     RETURNING ${LINE_RETURNING}`,
    [
      sheetId,
      data.lv_item_id,
      data.position_label,
      data.description,
      data.formula,
      data.formula_key,
      JSON.stringify(data.formula_values),
      data.reference_kind,
      data.quantity,
      data.unit,
      data.note,
    ]
  );
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [sheetId]);
  const item = normalizeLine(rows[0]);
  await logMn(pool, {
    projectId: sheet.project_id,
    entityType: 'mengenzeile',
    entityId: item.id,
    action: 'angelegt',
    summary: `Mengenzeile angelegt in „${sheet.title}“: ${data.formula} = ${String(data.quantity).replace('.', ',')} ${data.unit}`.trim(),
    userId: req.user.id,
  });
  res.status(201).json({ item });
});

router.put('/items/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existingRow = (
    await pool.query(
      `SELECT p.*, a.project_id, a.title AS sheet_title
         FROM lv_aufmass_positionen p JOIN lv_aufmasse a ON a.id = p.aufmass_id WHERE p.id = $1`,
      [id]
    )
  ).rows[0];
  if (!existingRow) throw new HttpError(404, 'Mengenzeile nicht gefunden.');
  const existing = normalizeLine(existingRow);
  const data = await buildLineData(req.body || {}, existing, existingRow.project_id);
  const { rows } = await pool.query(
    `UPDATE lv_aufmass_positionen
        SET lv_item_id = $1, position_label = $2, description = $3, formula = $4, formula_key = $5,
            formula_values = $6::jsonb, reference_kind = $7, quantity = $8, unit = $9, note = $10
      WHERE id = $11 RETURNING ${LINE_RETURNING}`,
    [
      data.lv_item_id,
      data.position_label,
      data.description,
      data.formula,
      data.formula_key,
      JSON.stringify(data.formula_values),
      data.reference_kind,
      data.quantity,
      data.unit,
      data.note,
      id,
    ]
  );
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [existing.aufmass_id]);
  const item = normalizeLine(rows[0]);
  await logMn(pool, {
    projectId: existingRow.project_id,
    entityType: 'mengenzeile',
    entityId: id,
    action: 'geaendert',
    summary: `Mengenzeile geändert in „${existingRow.sheet_title}“: ${data.formula} = ${String(data.quantity).replace('.', ',')} ${data.unit}`.trim(),
    userId: req.user.id,
  });
  res.json({ item });
});

// Mengenzeile kopieren (wird am Ende angehängt)
router.post('/items/:id/copy', async (req, res) => {
  const id = Number(req.params.id);
  const existingRow = (
    await pool.query(
      `SELECT p.*, a.project_id, a.title AS sheet_title
         FROM lv_aufmass_positionen p JOIN lv_aufmasse a ON a.id = p.aufmass_id WHERE p.id = $1`,
      [id]
    )
  ).rows[0];
  if (!existingRow) throw new HttpError(404, 'Mengenzeile nicht gefunden.');
  const l = normalizeLine(existingRow);
  const { rows } = await pool.query(
    `INSERT INTO lv_aufmass_positionen
       (aufmass_id, lv_item_id, position_label, description, formula, formula_key, formula_values,
        reference_kind, quantity, unit, note, sort_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11,
             COALESCE((SELECT MAX(sort_order) + 1 FROM lv_aufmass_positionen WHERE aufmass_id = $1), 1))
     RETURNING ${LINE_RETURNING}`,
    [
      l.aufmass_id,
      l.lv_item_id,
      l.position_label,
      l.description,
      l.formula,
      l.formula_key,
      JSON.stringify(l.formula_values),
      l.reference_kind,
      l.quantity,
      l.unit,
      l.note,
    ]
  );
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [l.aufmass_id]);
  const item = normalizeLine(rows[0]);
  await logMn(pool, {
    projectId: existingRow.project_id,
    entityType: 'mengenzeile',
    entityId: item.id,
    action: 'kopiert',
    summary: `Mengenzeile kopiert in „${existingRow.sheet_title}“: ${l.formula || l.description}`,
    userId: req.user.id,
  });
  res.status(201).json({ item });
});

router.delete('/items/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = (
    await pool.query(
      `SELECT p.id, p.aufmass_id, p.description, a.project_id, a.title AS sheet_title
         FROM lv_aufmass_positionen p JOIN lv_aufmasse a ON a.id = p.aufmass_id WHERE p.id = $1`,
      [id]
    )
  ).rows[0];
  if (!existing) throw new HttpError(404, 'Mengenzeile nicht gefunden.');
  await pool.query('DELETE FROM lv_aufmass_positionen WHERE id = $1', [id]);
  await pool.query('UPDATE lv_aufmasse SET updated_at = now() WHERE id = $1', [existing.aufmass_id]);
  await logMn(pool, {
    projectId: existing.project_id,
    entityType: 'mengenzeile',
    entityId: id,
    action: 'geloescht',
    summary: `Mengenzeile gelöscht in „${existing.sheet_title}“: ${existing.description}`,
    userId: req.user.id,
  });
  res.json({ ok: true });
});

// --- Mengennachweiszusammenfassungen ---

function parseSummaryBody(body, existing = null) {
  const b = body || {};
  const name = clean(b.name !== undefined ? b.name : existing?.name);
  if (!name) throw new HttpError(400, 'Bitte eine Bezeichnung für die Zusammenfassung angeben.');
  if (name.length > 200) throw new HttpError(400, 'Die Bezeichnung ist zu lang.');
  const note = clean(b.note !== undefined ? b.note : existing?.note);
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz ist zu lang.');
  return { name, note };
}

async function validateSummarySheets(projectId, sheetIds) {
  if (sheetIds.length === 0) return [];
  const found = (
    await pool.query('SELECT id FROM lv_aufmasse WHERE project_id = $1 AND id = ANY($2::int[])', [projectId, sheetIds])
  ).rows.map((r) => r.id);
  if (found.length !== sheetIds.length) {
    throw new HttpError(400, 'Mindestens ein ausgewählter Mengennachweis gehört nicht zu diesem Projekt.');
  }
  return sheetIds;
}

router.post('/summaries', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  await requireProject(projectId);
  const data = parseSummaryBody(body);
  const sheetIds = await validateSummarySheets(projectId, parseIdList(body.sheet_ids || []));
  const client = await pool.connect();
  let summary;
  try {
    await client.query('BEGIN');
    const ins = await client.query(
      `INSERT INTO lv_aufmass_summaries (project_id, name, note, created_by)
       VALUES ($1,$2,$3,$4) RETURNING id, project_id, name, note, created_at, updated_at`,
      [projectId, data.name, data.note, req.user.id]
    );
    summary = ins.rows[0];
    for (const sid of sheetIds) {
      await client.query('INSERT INTO lv_aufmass_summary_sheets (summary_id, aufmass_id) VALUES ($1,$2)', [summary.id, sid]);
    }
    await logMn(client, {
      projectId,
      entityType: 'mengennachweis_summary',
      entityId: summary.id,
      action: 'angelegt',
      summary: `Zusammenfassung angelegt: „${data.name}“ (${sheetIds.length} Mengennachweise)`,
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ summary: { ...summary, sheet_ids: sheetIds } });
});

router.put('/summaries/:id', async (req, res) => {
  const existing = await requireSummary(req.params.id);
  const body = req.body || {};
  const data = parseSummaryBody(body, existing);
  const client = await pool.connect();
  let summary;
  let sheetIds;
  try {
    await client.query('BEGIN');
    const upd = await client.query(
      `UPDATE lv_aufmass_summaries SET name = $1, note = $2, updated_at = now() WHERE id = $3
       RETURNING id, project_id, name, note, created_at, updated_at`,
      [data.name, data.note, existing.id]
    );
    summary = upd.rows[0];
    if (body.sheet_ids !== undefined) {
      sheetIds = await validateSummarySheets(existing.project_id, parseIdList(body.sheet_ids));
      await client.query('DELETE FROM lv_aufmass_summary_sheets WHERE summary_id = $1', [existing.id]);
      for (const sid of sheetIds) {
        await client.query('INSERT INTO lv_aufmass_summary_sheets (summary_id, aufmass_id) VALUES ($1,$2)', [existing.id, sid]);
      }
    } else {
      sheetIds = (
        await client.query('SELECT aufmass_id FROM lv_aufmass_summary_sheets WHERE summary_id = $1 ORDER BY aufmass_id', [existing.id])
      ).rows.map((r) => r.aufmass_id);
    }
    await logMn(client, {
      projectId: existing.project_id,
      entityType: 'mengennachweis_summary',
      entityId: existing.id,
      action: 'geaendert',
      summary: `Zusammenfassung geändert: „${data.name}“ (${sheetIds.length} Mengennachweise)`,
      userId: req.user.id,
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.json({ summary: { ...summary, sheet_ids: sheetIds } });
});

router.delete('/summaries/:id', async (req, res) => {
  const existing = await requireSummary(req.params.id);
  await pool.query('DELETE FROM lv_aufmass_summaries WHERE id = $1', [existing.id]);
  await logMn(pool, {
    projectId: existing.project_id,
    entityType: 'mengennachweis_summary',
    entityId: existing.id,
    action: 'geloescht',
    summary: `Zusammenfassung gelöscht: „${existing.name}“`,
    userId: req.user.id,
  });
  res.json({ ok: true });
});

export default router;
