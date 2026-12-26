import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const KINDS = ['lv', 'nicht_vertraglich'];

function fmtH(n) {
  return (Math.round(Number(n) * 100) / 100).toLocaleString('de-DE', { maximumFractionDigits: 2 });
}

function parseBool(value) {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function lvItemTitle(item) {
  const short = clean(item.short_text);
  if (short) return short;
  const long = clean(item.description);
  if (!long) return null;
  const firstLine = long.split('\n')[0].trim();
  return firstLine.length > 160 ? `${firstLine.slice(0, 157)}…` : firstLine;
}

async function fetchAllocation(id) {
  const { rows } = await pool.query(
    `SELECT b.id, b.project_id, to_char(b.date, 'YYYY-MM-DD') AS date, b.kind, b.lv_item_id,
            b.position_no, b.position_title, b.description, b.hours, b.is_rapport,
            b.created_by, b.created_at, u.name AS created_by_name
       FROM bautagebuch b
       LEFT JOIN users u ON u.id = b.created_by
      WHERE b.id = $1`,
    [id]
  );
  return rows[0] || null;
}

async function recordedHours(projectId, date) {
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(hours), 0) AS h
       FROM time_entries
      WHERE project_id = $1 AND date = $2 AND status <> 'abgelehnt'`,
    [projectId, date]
  );
  return round2(Number(rows[0].h) || 0);
}

async function parseAllocationBody(body, excludeId = null) {
  const project_id = Number(body.project_id);
  const date = clean(body.date);
  const kind = clean(body.kind);
  const rawHours = Number(body.hours);
  const is_rapport = parseBool(body.is_rapport);

  if (!project_id) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  if (!KINDS.includes(kind)) {
    throw new HttpError(400, 'Bitte die Art wählen (LV-Position oder nicht vertragliche Arbeit).');
  }
  if (!Number.isFinite(rawHours) || rawHours <= 0 || rawHours > 24) {
    throw new HttpError(400, 'Die Stunden müssen größer als 0 und höchstens 24 sein.');
  }
  const hours = round2(rawHours);
  if (hours <= 0) throw new HttpError(400, 'Die Stunden müssen größer als 0 sein.');

  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [project_id]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

  let lv_item_id = null;
  let position_no = null;
  let position_title = null;
  let description = null;

  if (kind === 'lv') {
    lv_item_id = Number(body.lv_item_id);
    if (!Number.isInteger(lv_item_id) || lv_item_id <= 0) {
      throw new HttpError(400, 'Bitte eine LV-Position auswählen.');
    }
    const it = (
      await pool.query(
        `SELECT i.id, i.position_no, i.short_text, i.description
           FROM lv_items i
           JOIN lv_titles t ON t.id = i.title_id
          WHERE i.id = $1 AND t.project_id = $2`,
        [lv_item_id, project_id]
      )
    ).rows[0];
    if (!it) throw new HttpError(400, 'Die gewählte LV-Position gehört nicht zu diesem Projekt.');
    position_no = it.position_no || null;
    position_title = lvItemTitle(it);
  } else {
    description = clean(body.description);
    if (!description) throw new HttpError(400, 'Bitte die nicht vertragliche Arbeit beschreiben.');
    if (description.length > 2000) throw new HttpError(400, 'Die Beschreibung ist zu lang (max. 2000 Zeichen).');
  }

  // Die erfassten Stunden aller Mitarbeiter (nicht abgelehnt) müssen auf den Tag verteilt werden:
  // Die Summe der Zuordnungen darf die erfassten Stunden des Tages nicht überschreiten.
  const recorded = await recordedHours(project_id, date);
  if (recorded <= 0) {
    throw new HttpError(400, 'Für diesen Tag sind keine erfassten Stunden vorhanden – bitte zuerst Zeiten erfassen.');
  }
  const usedRes = await pool.query(
    `SELECT COALESCE(SUM(hours), 0) AS h FROM bautagebuch
      WHERE project_id = $1 AND date = $2 AND id <> $3`,
    [project_id, date, excludeId || 0]
  );
  const other = round2(Number(usedRes.rows[0].h) || 0);
  const open = round2(recorded - other);
  if (round2(other + hours) > round2(recorded) + 0.001) {
    if (open <= 0) {
      throw new HttpError(
        409,
        `Alle erfassten Stunden dieses Tages (${fmtH(recorded)} h) sind bereits verteilt. Bitte zuerst eine bestehende Zuordnung ändern oder löschen.`
      );
    }
    throw new HttpError(
      409,
      `An diesem Tag sind nur noch ${fmtH(open)} h offen (erfasst: ${fmtH(recorded)} h). Bitte die Stunden entsprechend anpassen.`
    );
  }

  return { project_id, date, kind, lv_item_id, position_no, position_title, description, hours, is_rapport };
}

// Bautagebuch eines Projekts: Tage mit erfassten Zeiten (alle Mitarbeiter) + Zuordnungen
router.get('/', async (req, res) => {
  const projectId = Number(req.query.project_id);
  if (!projectId) throw new HttpError(400, 'Bitte project_id angeben.');
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

  const entries = (
    await pool.query(
      `SELECT t.id, t.user_id, u.name AS user_name, u.color AS user_color,
              to_char(t.date, 'YYYY-MM-DD') AS date,
              to_char(t.start_time, 'HH24:MI') AS start_time,
              to_char(t.end_time, 'HH24:MI') AS end_time,
              t.break_minutes, t.hours, t.activity, t.note, t.status
         FROM time_entries t
         JOIN users u ON u.id = t.user_id
        WHERE t.project_id = $1 AND t.status <> 'abgelehnt'
        ORDER BY t.date, t.start_time NULLS LAST, t.id`,
      [projectId]
    )
  ).rows;

  const allocations = (
    await pool.query(
      `SELECT b.id, to_char(b.date, 'YYYY-MM-DD') AS date, b.kind, b.lv_item_id,
              b.position_no, b.position_title, b.description, b.hours, b.is_rapport,
              b.created_by, b.created_at, u.name AS created_by_name
         FROM bautagebuch b
         LEFT JOIN users u ON u.id = b.created_by
        WHERE b.project_id = $1
        ORDER BY b.date, b.id`,
      [projectId]
    )
  ).rows;

  // Rapport-Material („Verbucht am“ = Erfassungstag in deutscher Zeit) und Rapport-Geräte (booked_on) je Tag
  const [rapportMatRes, rapportDevRes] = await Promise.all([
    pool.query(
      `SELECT to_char((created_at AT TIME ZONE 'Europe/Berlin')::date, 'YYYY-MM-DD') AS date, COUNT(*)::int AS count
         FROM materials
        WHERE project_id = $1 AND rapport = TRUE
        GROUP BY (created_at AT TIME ZONE 'Europe/Berlin')::date`,
      [projectId]
    ),
    pool.query(
      `SELECT to_char(booked_on, 'YYYY-MM-DD') AS date, COUNT(*)::int AS count
         FROM project_devices
        WHERE project_id = $1 AND rapport = TRUE
        GROUP BY booked_on`,
      [projectId]
    ),
  ]);
  const rapportMaterials = new Map(rapportMatRes.rows.map((r) => [r.date, r.count]));
  const rapportDevices = new Map(rapportDevRes.rows.map((r) => [r.date, r.count]));

  // Eintragungen je Tag (Behinderungen/Bedenken, Anordnungen, Bemerkungen)
  const notesRows = (
    await pool.query(
      `SELECT to_char(n.date, 'YYYY-MM-DD') AS date, n.behinderungen, n.anordnungen, n.bemerkungen,
              n.updated_at, u.name AS updated_by_name
         FROM bautagebuch_notes n
         LEFT JOIN users u ON u.id = n.updated_by
        WHERE n.project_id = $1`,
      [projectId]
    )
  ).rows;
  const notesByDate = new Map(notesRows.map((n) => [n.date, n]));

  const days = new Map();
  const ensureDay = (date) => {
    if (!days.has(date)) days.set(date, { date, entries: [], allocations: [] });
    return days.get(date);
  };
  for (const e of entries) ensureDay(e.date).entries.push(e);
  for (const a of allocations) ensureDay(a.date).allocations.push(a);

  const result = [...days.values()]
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((d) => {
      const recorded_hours = round2(d.entries.reduce((s, e) => s + (Number(e.hours) || 0), 0));
      const allocated_hours = round2(d.allocations.reduce((s, a) => s + (Number(a.hours) || 0), 0));
      const rapport_hours = round2(
        d.allocations.filter((a) => a.is_rapport).reduce((s, a) => s + (Number(a.hours) || 0), 0)
      );
      const open_hours = round2(Math.max(0, recorded_hours - allocated_hours));
      const over_hours = round2(Math.max(0, allocated_hours - recorded_hours));
      const rapport_materials = rapportMaterials.get(d.date) || 0;
      const rapport_devices = rapportDevices.get(d.date) || 0;
      const note = notesByDate.get(d.date) || null;
      return {
        date: d.date,
        recorded_hours,
        allocated_hours,
        rapport_hours,
        rapport_materials,
        rapport_devices,
        behinderungen: note?.behinderungen ?? null,
        anordnungen: note?.anordnungen ?? null,
        bemerkungen: note?.bemerkungen ?? null,
        notes_updated_by_name: note?.updated_by_name ?? null,
        notes_updated_at: note?.updated_at ?? null,
        // Für den Rapport-PDF-Button: nur wenn es an diesem Tag Rapportstunden, Rapport-Material oder Rapport-Geräte gibt
        has_rapport: rapport_hours > 0 || rapport_materials > 0 || rapport_devices > 0,
        open_hours,
        over_hours,
        complete: recorded_hours > 0 && over_hours === 0 && open_hours === 0,
        entries: d.entries,
        allocations: d.allocations,
      };
    });

  res.json({ days: result });
});

router.post('/', async (req, res) => {
  const data = await parseAllocationBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO bautagebuch (project_id, date, kind, lv_item_id, position_no, position_title, description, hours, is_rapport, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [
      data.project_id,
      data.date,
      data.kind,
      data.lv_item_id,
      data.position_no,
      data.position_title,
      data.description,
      data.hours,
      data.is_rapport,
      req.user.id,
    ]
  );
  res.status(201).json({ item: await fetchAllocation(rows[0].id) });
});

// Eintragungen eines Tages speichern: Behinderungen/Bedenken, Anordnungen durch den Auftraggeber, Bemerkungen
// (alle angemeldeten Rollen, wie die übrigen Bautagebuch-Eintragungen)
const NOTE_FIELDS = ['behinderungen', 'anordnungen', 'bemerkungen'];
const NOTE_MAX_LENGTH = 5000;

router.put('/notes', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const date = clean(body.date);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

  const values = {};
  for (const field of NOTE_FIELDS) {
    const value = clean(body[field]);
    if (value && value.length > NOTE_MAX_LENGTH) {
      throw new HttpError(400, `Die Eintragung ist zu lang (max. ${NOTE_MAX_LENGTH} Zeichen).`);
    }
    values[field] = value;
  }

  const { rows } = await pool.query(
    `INSERT INTO bautagebuch_notes (project_id, date, behinderungen, anordnungen, bemerkungen, updated_by, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6, now())
     ON CONFLICT (project_id, date) DO UPDATE
        SET behinderungen = EXCLUDED.behinderungen,
            anordnungen = EXCLUDED.anordnungen,
            bemerkungen = EXCLUDED.bemerkungen,
            updated_by = EXCLUDED.updated_by,
            updated_at = now()
     RETURNING to_char(date, 'YYYY-MM-DD') AS date, behinderungen, anordnungen, bemerkungen, updated_at`,
    [projectId, date, values.behinderungen, values.anordnungen, values.bemerkungen, req.user.id]
  );
  const updatedByName =
    (await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id])).rows[0]?.name || null;
  res.json({ notes: { project_id: projectId, ...rows[0], updated_by_name: updatedByName } });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM bautagebuch WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Zuordnung nicht gefunden.');

  const data = await parseAllocationBody(req.body || {}, id);
  await pool.query(
    `UPDATE bautagebuch
        SET project_id = $1, date = $2, kind = $3, lv_item_id = $4, position_no = $5, position_title = $6,
            description = $7, hours = $8, is_rapport = $9
      WHERE id = $10`,
    [
      data.project_id,
      data.date,
      data.kind,
      data.lv_item_id,
      data.position_no,
      data.position_title,
      data.description,
      data.hours,
      data.is_rapport,
      id,
    ]
  );
  res.json({ item: await fetchAllocation(id) });
});

router.delete('/:id', async (req, res) => {
  const { rowCount } = await pool.query('DELETE FROM bautagebuch WHERE id = $1', [Number(req.params.id)]);
  if (!rowCount) throw new HttpError(404, 'Zuordnung nicht gefunden.');
  res.json({ ok: true });
});

export default router;
