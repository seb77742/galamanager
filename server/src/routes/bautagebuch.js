import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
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
    const rawLvItemId = body.lv_item_id;
    const hasLvItemId =
      rawLvItemId !== undefined &&
      rawLvItemId !== null &&
      String(rawLvItemId).trim() !== '' &&
      Number(rawLvItemId) > 0;
    if (hasLvItemId) {
      lv_item_id = Number(rawLvItemId);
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
      // Vertragsarbeit ohne Leistungsverzeichnis: Tätigkeiten frei beschreiben
      lv_item_id = null;
      description = clean(body.description);
      if (!description) {
        throw new HttpError(400, 'Bitte eine LV-Position auswählen oder die Tätigkeiten beschreiben.');
      }
      if (description.length > 2000) throw new HttpError(400, 'Die Beschreibung ist zu lang (max. 2000 Zeichen).');
    }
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

// Prüfung/Genehmigung je Tag (nur Bauleiter/Admin); genehmigte Tage sind gegen Änderungen gesperrt
const REVIEW_MAX_NOTE = 2000;

async function getDayReview(projectId, date) {
  const { rows } = await pool.query(
    `SELECT r.status, r.review_note, r.reviewed_at, u.name AS reviewed_by_name
       FROM bautagebuch_reviews r
       LEFT JOIN users u ON u.id = r.reviewed_by
      WHERE r.project_id = $1 AND r.date = $2`,
    [projectId, date]
  );
  const row = rows[0];
  if (!row) return { status: 'offen', review_note: null, reviewed_by_name: null, reviewed_at: null };
  return row;
}

async function assertDayEditable(projectId, date) {
  const { rows } = await pool.query(
    'SELECT status FROM bautagebuch_reviews WHERE project_id = $1 AND date = $2',
    [projectId, date]
  );
  if (rows[0]?.status === 'genehmigt') {
    throw new HttpError(
      409,
      'Dieser Bautagebuch-Tag ist genehmigt und gesperrt. Bitte zuerst die Genehmigung zurücknehmen.'
    );
  }
}

// Wird ein abgelehnter Tag geändert, gilt er wieder als ungeprüft (offen)
async function resetRejectedReview(projectId, date) {
  await pool.query(
    `DELETE FROM bautagebuch_reviews WHERE project_id = $1 AND date = $2 AND status = 'abgelehnt'`,
    [projectId, date]
  );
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

  // Prüfung/Genehmigung je Tag
  const reviewRows = (
    await pool.query(
      `SELECT to_char(r.date, 'YYYY-MM-DD') AS date, r.status, r.review_note, r.reviewed_at,
              u.name AS reviewed_by_name
         FROM bautagebuch_reviews r
         LEFT JOIN users u ON u.id = r.reviewed_by
        WHERE r.project_id = $1`,
      [projectId]
    )
  ).rows;
  const reviewByDate = new Map(reviewRows.map((r) => [r.date, r]));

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
      const review = reviewByDate.get(d.date) || null;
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
        review_status: review?.status || 'offen',
        review_note: review?.review_note ?? null,
        reviewed_by_name: review?.reviewed_by_name ?? null,
        reviewed_at: review?.reviewed_at ?? null,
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
  await assertDayEditable(data.project_id, data.date);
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
  await resetRejectedReview(data.project_id, data.date);
  res.status(201).json({ item: await fetchAllocation(rows[0].id) });
});

// Eintragungen eines Tages speichern: Behinderungen/Bedenken, Anordnungen durch den Auftraggeber, Bemerkungen
// (alle angemeldeten Rollen, wie die übrigen Bautagebuch-Eintragungen)
const NOTE_FIELDS = ['behinderungen', 'anordnungen', 'bemerkungen'];
const NOTE_MAX_LENGTH = 5000;

// Bestehende Eintragungen eines Tages abrufen (z. B. für die mobile PWA-Ansicht)
router.get('/notes', async (req, res) => {
  const projectId = Number(req.query.project_id);
  const date = clean(req.query.date);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  const { rows } = await pool.query(
    `SELECT n.behinderungen, n.anordnungen, n.bemerkungen, n.updated_at, u.name AS updated_by_name
       FROM bautagebuch_notes n
       LEFT JOIN users u ON u.id = n.updated_by
      WHERE n.project_id = $1 AND n.date = $2`,
    [projectId, date]
  );
  res.json({
    notes: rows[0]
      ? { project_id: projectId, date, ...rows[0] }
      : { project_id: projectId, date, behinderungen: null, anordnungen: null, bemerkungen: null, updated_at: null, updated_by_name: null },
  });
});

router.put('/notes', async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const date = clean(body.date);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  await assertDayEditable(projectId, date);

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
  await resetRejectedReview(projectId, date);
  res.json({ notes: { project_id: projectId, ...rows[0], updated_by_name: updatedByName } });
});

// Bautagebuch-Tag prüfen und genehmigen bzw. ablehnen oder auf „offen“ zurücksetzen (nur Admin/Bauleiter)
router.post('/review', requireRole('admin', 'bauleiter'), async (req, res) => {
  const body = req.body || {};
  const projectId = Number(body.project_id);
  const date = clean(body.date);
  const decision = clean(body.decision);
  if (!projectId) throw new HttpError(400, 'Bitte ein Projekt auswählen.');
  if (!isValidDate(date)) throw new HttpError(400, 'Bitte ein gültiges Datum angeben.');
  if (!['genehmigt', 'abgelehnt', 'offen'].includes(decision)) {
    throw new HttpError(400, 'Bitte decision (genehmigt, abgelehnt oder offen) angeben.');
  }
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

  if (decision === 'offen') {
    await pool.query('DELETE FROM bautagebuch_reviews WHERE project_id = $1 AND date = $2', [projectId, date]);
  } else {
    const note = clean(body.review_note);
    if (note && note.length > REVIEW_MAX_NOTE) {
      throw new HttpError(400, `Der Prüfvermerk ist zu lang (max. ${REVIEW_MAX_NOTE} Zeichen).`);
    }
    await pool.query(
      `INSERT INTO bautagebuch_reviews (project_id, date, status, review_note, reviewed_by, reviewed_at)
       VALUES ($1,$2,$3,$4,$5, now())
       ON CONFLICT (project_id, date) DO UPDATE
          SET status = EXCLUDED.status, review_note = EXCLUDED.review_note,
              reviewed_by = EXCLUDED.reviewed_by, reviewed_at = now()`,
      [projectId, date, decision, note, req.user.id]
    );
  }
  const review = await getDayReview(projectId, date);
  res.json({ review: { project_id: projectId, date, ...review } });
});

router.put('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query(
    `SELECT id, project_id, to_char(date, 'YYYY-MM-DD') AS date FROM bautagebuch WHERE id = $1`,
    [id]
  );
  if (!existing.rows[0]) throw new HttpError(404, 'Zuordnung nicht gefunden.');
  const old = existing.rows[0];

  const data = await parseAllocationBody(req.body || {}, id);
  await assertDayEditable(old.project_id, old.date);
  const moved = old.project_id !== data.project_id || old.date !== data.date;
  if (moved) await assertDayEditable(data.project_id, data.date);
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
  await resetRejectedReview(old.project_id, old.date);
  if (moved) await resetRejectedReview(data.project_id, data.date);
  res.json({ item: await fetchAllocation(id) });
});

router.delete('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query(
    `SELECT id, project_id, to_char(date, 'YYYY-MM-DD') AS date FROM bautagebuch WHERE id = $1`,
    [id]
  );
  if (!existing.rows[0]) throw new HttpError(404, 'Zuordnung nicht gefunden.');
  const old = existing.rows[0];
  await assertDayEditable(old.project_id, old.date);
  await pool.query('DELETE FROM bautagebuch WHERE id = $1', [id]);
  await resetRejectedReview(old.project_id, old.date);
  res.json({ ok: true });
});

export default router;
