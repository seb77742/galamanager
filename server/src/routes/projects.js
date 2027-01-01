import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, isValidDate, round2 } from '../utils.js';
import { getProjectWeather, getProjectWeatherForDate, cityFromAddress } from '../weather.js';
import { sendRapportPdf } from '../rapportPdf.js';
import { sendBautagebuchPdf } from '../bautagebuchPdf.js';
import { buildProjectCockpit, buildZeitvorgabeData, buildBedarfslisteData } from '../baustelle.js';
import { sendZeitvorgabePdf, sendBedarfslistePdf } from '../baustellePdf.js';
import {
  listBestellungenForProject,
  fetchBestellungDetail,
  listBestellQuellenForProject,
  nextBestellnummer,
} from '../bestellungen.js';
import { sendBestellungPdf } from '../bestellungPdf.js';
import { calcKalkulation, normalizeKalkulation } from '../kalkulationCalc.js';

const router = Router();
const STATUSES = ['geplant', 'laufend', 'pausiert', 'abgeschlossen'];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

router.use(requireAuth);

function normalizeProjectBody(body) {
  const project_number = clean(body.project_number);
  const name = clean(body.name);
  const status = STATUSES.includes(body.status) ? body.status : 'geplant';
  const client = clean(body.client);
  const address = clean(body.address);
  const description = clean(body.description);
  const start_date = clean(body.start_date);
  const end_date = clean(body.end_date);
  const planned = Number(body.planned_hours ?? 0);
  const color = COLOR_RE.test(body.color || '') ? body.color : '#2f855a';

  if (!project_number) throw new HttpError(400, 'Bitte eine Projektnummer angeben.');
  if (!name) throw new HttpError(400, 'Bitte einen Projektnamen angeben.');
  if (start_date && !isValidDate(start_date)) throw new HttpError(400, 'Startdatum ist ungültig.');
  if (end_date && !isValidDate(end_date)) throw new HttpError(400, 'Enddatum ist ungültig.');
  if (start_date && end_date && end_date < start_date) throw new HttpError(400, 'Das Enddatum darf nicht vor dem Startdatum liegen.');
  if (!Number.isFinite(planned) || planned < 0 || planned > 100000) throw new HttpError(400, 'Geplante Stunden sind ungültig.');

  return {
    project_number,
    name,
    client,
    address,
    description,
    status,
    start_date,
    end_date,
    planned_hours: round2(planned),
    color,
  };
}

const PROJECT_SELECT = `
  SELECT p.id, p.project_number, p.name, p.client, p.address, p.description, p.status,
         to_char(p.start_date, 'YYYY-MM-DD') AS start_date,
         to_char(p.end_date, 'YYYY-MM-DD') AS end_date,
         p.planned_hours, p.color, p.created_at,
         COALESCE((SELECT SUM(t.hours) FROM time_entries t
                   WHERE t.project_id = p.id AND t.status <> 'abgelehnt'), 0) AS logged_hours,
         (SELECT COUNT(*) FROM time_entries t WHERE t.project_id = p.id) AS entry_count
    FROM projects p
`;

router.get('/', async (req, res) => {
  const { rows } = await pool.query(
    `${PROJECT_SELECT}
     ORDER BY CASE p.status WHEN 'laufend' THEN 0 WHEN 'geplant' THEN 1 WHEN 'pausiert' THEN 2 ELSE 3 END,
              p.start_date NULLS LAST, p.id DESC`
  );
  res.json({ projects: rows });
});

router.get('/:id', async (req, res) => {
  const { rows } = await pool.query(`${PROJECT_SELECT} WHERE p.id = $1`, [Number(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  res.json({ project: rows[0] });
});

// Tageswetter für den Projektstandort (Open-Meteo, automatisch für heute geladen und zwischengespeichert)
router.get('/:id/weather', async (req, res) => {
  const { rows } = await pool.query('SELECT id, address FROM projects WHERE id = $1', [Number(req.params.id)]);
  if (!rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  const weather = await getProjectWeather(rows[0]);
  res.json({ weather });
});

// Baustellen-Cockpit: Stunden-Soll/Ist je LV-Position, kalkulierte vs. erfasste Kosten, Deckungsbeitrag/Ergebnis
// Nur für Admin/Bauleiter (enthält Preise/Kalkulationsdaten)
router.get('/:id/cockpit', requireRole('admin', 'bauleiter'), async (req, res) => {
  const cockpit = await buildProjectCockpit(Number(req.params.id));
  res.json(cockpit);
});

// Beauftragte Nachträge des Projekts: kalkulierte Nachträge (kind = 'nachtrag') mit Status auftrag_erhalten
router.get('/:id/nachtraege', requireRole('admin', 'bauleiter'), async (req, res) => {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const proj = await pool.query('SELECT id FROM projects WHERE id = $1', [projectId]);
  if (!proj.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  const rows = (
    await pool.query(
      `SELECT * FROM kalkulationen
        WHERE project_id = $1 AND kind = 'nachtrag' AND status = 'auftrag_erhalten'
        ORDER BY auftrag_datum DESC NULLS LAST, id DESC`,
      [projectId]
    )
  ).rows;
  const nachtraege = [];
  for (const row of rows) {
    const positions = (
      await pool.query(
        `SELECT id, kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type,
                sort_order, ansatz_override, price_override, created_at
           FROM kalkulation_positions WHERE kalkulation_id = $1 ORDER BY sort_order, id`,
        [row.id]
      )
    ).rows.map((p) => ({ ...p, quantity: Number(p.quantity) || 0, components: [] }));
    const posIds = positions.map((p) => p.id);
    if (posIds.length > 0) {
      const comps = (
        await pool.query(
          `SELECT position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order
             FROM kalkulation_components WHERE position_id = ANY($1::int[]) ORDER BY position_id, sort_order, id`,
          [posIds]
        )
      ).rows;
      const byPos = new Map();
      for (const c of comps) {
        if (!byPos.has(c.position_id)) byPos.set(c.position_id, []);
        byPos.get(c.position_id).push(c);
      }
      for (const p of positions) p.components = byPos.get(p.id) || [];
    }
    const calc = calcKalkulation(normalizeKalkulation(row), positions);
    // Wenn das LV im Projekt bearbeitet wurde, Summen/Stunden aus der Projekt-Kopie verwenden
    const hasCopy = (
      await pool.query('SELECT 1 FROM lv_titles WHERE nachtrag_kalkulation_id = $1 LIMIT 1', [row.id])
    ).rowCount > 0;
    const copyInfo = hasCopy
      ? (
          await pool.query(
            `SELECT COUNT(*)::int AS items, COALESCE(SUM(total_price), 0) AS net, COALESCE(SUM(hours), 0) AS hours
               FROM lv_items WHERE nachtrag_kalkulation_id = $1`,
            [row.id]
          )
        ).rows[0]
      : null;
    const netTotal = hasCopy ? round2(Number(copyInfo.net) || 0) : calc.net_total;
    const vatRate = calc.vat_rate;
    const grossTotal = hasCopy ? round2(netTotal * (1 + (Number(vatRate) || 0) / 100)) : calc.gross_total;
    nachtraege.push({
      id: row.id,
      kalkulation_number: row.kalkulation_number,
      title: row.title,
      description: row.description,
      note: row.note,
      status: row.status,
      auftrag_datum: row.auftrag_datum,
      created_at: row.created_at,
      updated_at: row.updated_at,
      position_count: hasCopy ? copyInfo.items : calc.position_count,
      open_count: hasCopy ? 0 : calc.open_position_count,
      lohn_hours: hasCopy ? round2(Number(copyInfo.hours) || 0) : calc.lohn_hours,
      net_total: netTotal,
      vat_rate: vatRate,
      gross_total: grossTotal,
      positions: calc.positions.map((p) => ({
        id: p.id,
        position_no: p.position_no,
        short_text: p.short_text,
        description: p.description,
        quantity: p.quantity,
        unit: p.unit,
        position_type: p.position_type,
        unit_price: p.unit_price,
        total_price: p.total_price,
        calculated: p.calculated,
      })),
    });
  }
  res.json({ nachtraege });
});

// Zeitvorgabeliste als PDF: LV-Positionen mit Zeitansatz je Einheit und Soll-Stunden
router.get('/:id/zeitvorgabe-pdf', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = await buildZeitvorgabeData(Number(req.params.id));
  const userRow = (await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id])).rows[0];
  sendZeitvorgabePdf(res, {
    ...data,
    generatedBy: userRow?.name || '',
  });
});

// Bedarfsliste als PDF: aggregierte Material-/Pflanzen-/Geräte-/Sonstig-Bedarfe aus der Vorkalkulation
router.get('/:id/bedarfsliste-pdf', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = await buildBedarfslisteData(Number(req.params.id));
  const userRow = (await pool.query('SELECT name FROM users WHERE id = $1', [req.user.id])).rows[0];
  sendBedarfslistePdf(res, {
    ...data,
    generatedBy: userRow?.name || '',
  });
});

// --- Bestellungen / Preisvereinbarungen (Projektdetails) ---
// Werden direkt im Projekt aus den Angebotspreisen der Preisanfragen der verknüpften Vorkalkulationen angelegt.
// Nur für Admin/Bauleiter (enthalten Preise).

async function requireProjectBestellung(projectId, bestellungId) {
  const id = Number(bestellungId);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Bestellung-ID ist ungültig.');
  const row = (
    await pool.query(
      `SELECT b.id, b.status
         FROM kalkulation_bestellungen b
         JOIN kalkulationen k ON k.id = b.kalkulation_id
        WHERE b.id = $1 AND k.project_id = $2`,
      [id, projectId]
    )
  ).rows[0];
  if (!row) throw new HttpError(404, 'Bestellung nicht gefunden.');
  return row;
}

// Bestellungen (inkl. Positionen) + bestellbare Lieferantenangebote (Quellen) des Projekts
router.get('/:id/bestellungen', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [id]);
  if (!p.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  const list = await listBestellungenForProject(id);
  const bestellungen = [];
  for (const b of list) {
    const detail = await fetchBestellungDetail(b.id);
    if (detail) bestellungen.push(detail);
  }
  const quellen = await listBestellQuellenForProject(id);
  res.json({ bestellungen, quellen });
});

// Bestellung / Preisvereinbarung aus den Angebotspreisen eines Lieferanten einer Preisanfrage anlegen
router.post('/:id/bestellungen', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const p = await pool.query('SELECT id FROM projects WHERE id = $1', [id]);
  if (!p.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  const b = req.body || {};
  const pfId = Number(b.preisanfrage_id);
  const supplierId = Number(b.supplier_id);
  if (!Number.isInteger(pfId) || pfId <= 0) throw new HttpError(400, 'Bitte eine Preisanfrage auswählen.');
  if (!Number.isInteger(supplierId) || supplierId <= 0) throw new HttpError(400, 'Bitte einen Lieferanten auswählen.');

  const quellen = await listBestellQuellenForProject(id);
  const q = quellen.find((x) => x.preisanfrage_id === pfId && x.supplier_id === supplierId);
  if (!q) {
    throw new HttpError(
      400,
      'Für diesen Lieferanten sind in der Preisanfrage keine Angebotspreise für dieses Projekt erfasst.'
    );
  }
  const note = clean(b.note);
  if (note && note.length > 2000) throw new HttpError(400, 'Die Notiz ist zu lang.');
  const rawDate = clean(b.order_date);
  let orderDate = null;
  if (rawDate) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate) || !isValidDate(rawDate)) {
      throw new HttpError(400, 'Das Bestelldatum ist ungültig.');
    }
    orderDate = rawDate;
  }

  const client = await pool.connect();
  let newId = null;
  try {
    await client.query('BEGIN');
    const yearRes = await client.query(
      "SELECT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Europe/Berlin'))::int AS year"
    );
    const bestellnummer = await nextBestellnummer(client, yearRes.rows[0].year);
    const ins = await client.query(
      `INSERT INTO kalkulation_bestellungen
         (bestellnummer, kalkulation_id, preisanfrage_id, supplier_id, address_id, supplier_name, supplier_contact,
          supplier_email, supplier_street, supplier_zip, supplier_city, note, order_date, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,
               COALESCE($13::date, (now() AT TIME ZONE 'Europe/Berlin')::date), $14)
       RETURNING id`,
      [
        bestellnummer,
        q.kalkulation_id,
        pfId,
        supplierId,
        q.address_id || null,
        q.supplier_name,
        q.contact_name || null,
        q.email || null,
        q.street || null,
        q.zip || null,
        q.city || null,
        note || null,
        orderDate,
        req.user.id,
      ]
    );
    newId = ins.rows[0].id;
    let order = 0;
    for (const it of q.items) {
      order += 1;
      await client.query(
        `INSERT INTO kalkulation_bestellung_items
           (bestellung_id, preisanfrage_position_id, position_no, short_text, description, quantity, unit, unit_price, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          newId,
          it.position_id,
          it.position_no || null,
          it.short_text || null,
          it.description || null,
          it.quantity,
          it.unit || '',
          it.unit_price,
          order,
        ]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  res.status(201).json({ bestellung: await fetchBestellungDetail(newId) });
});

// Status einer Bestellung setzen (bestellt / storniert)
router.put('/:id/bestellungen/:bestellungId/status', requireRole('admin', 'bauleiter'), async (req, res) => {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const status = clean(req.body?.status);
  if (!['bestellt', 'storniert'].includes(status)) {
    throw new HttpError(400, 'Bitte einen gültigen Status wählen (bestellt oder storniert).');
  }
  const row = await requireProjectBestellung(projectId, req.params.bestellungId);
  await pool.query('UPDATE kalkulation_bestellungen SET status = $1, updated_at = now() WHERE id = $2', [
    status,
    row.id,
  ]);
  res.json({ bestellung: await fetchBestellungDetail(row.id) });
});

router.delete('/:id/bestellungen/:bestellungId', requireRole('admin', 'bauleiter'), async (req, res) => {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const row = await requireProjectBestellung(projectId, req.params.bestellungId);
  await pool.query('DELETE FROM kalkulation_bestellungen WHERE id = $1', [row.id]);
  res.json({ ok: true });
});

// Bestellung / Preisvereinbarung als PDF
router.get('/:id/bestellungen/:bestellungId/pdf', requireRole('admin', 'bauleiter'), async (req, res) => {
  const projectId = Number(req.params.id);
  if (!Number.isInteger(projectId) || projectId <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const row = await requireProjectBestellung(projectId, req.params.bestellungId);
  const bestellung = await fetchBestellungDetail(row.id);
  if (!bestellung) throw new HttpError(404, 'Bestellung nicht gefunden.');
  sendBestellungPdf(res, bestellung);
});

// Rapportarbeiten als PDF - je Tag ein eigener Tagesrapport (eigene Seite):
// Rapportstunden des Tages (Bautagebuch) + am Tag verbuchtes Rapport-Material + am Tag verbuchte Rapport-Geräte.
// Optional `?date=YYYY-MM-DD` für genau einen Tag.
router.get('/:id/rapport-pdf', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const proj = (
    await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [id])
  ).rows[0];
  if (!proj) throw new HttpError(404, 'Projekt nicht gefunden.');

  const rawDate = clean(req.query.date);
  if (rawDate && !isValidDate(rawDate)) {
    throw new HttpError(400, 'Bitte ein gültiges Datum angeben (z. B. 2026-05-01).');
  }
  const onlyDate = rawDate || null;

  const [hoursRes, matRes, devRes, userRes] = await Promise.all([
    pool.query(
      `SELECT to_char(b.date, 'YYYY-MM-DD') AS date, b.kind, b.position_no, b.position_title, b.description,
              b.hours, u.name AS created_by_name
         FROM bautagebuch b
         LEFT JOIN users u ON u.id = b.created_by
        WHERE b.project_id = $1 AND b.is_rapport = TRUE
        ORDER BY b.date, b.id`,
      [id]
    ),
    pool.query(
      `SELECT to_char(m.created_at AT TIME ZONE 'Europe/Berlin', 'YYYY-MM-DD') AS date,
              m.name, m.quantity, m.unit, m.origin, m.note, m.created_at
         FROM materials m
        WHERE m.project_id = $1 AND m.rapport = TRUE
        ORDER BY (m.created_at AT TIME ZONE 'Europe/Berlin')::date, m.name, m.id`,
      [id]
    ),
    pool.query(
      `SELECT to_char(pd.booked_on, 'YYYY-MM-DD') AS date, to_char(pd.booked_on, 'YYYY-MM-DD') AS booked_on,
              d.name AS device_name, d.kind, pd.hours, pd.note
         FROM project_devices pd
         JOIN devices d ON d.id = pd.device_id
        WHERE pd.project_id = $1 AND pd.rapport = TRUE
        ORDER BY pd.booked_on, CASE d.kind WHEN 'geraet' THEN 0 ELSE 1 END, d.name, pd.id`,
      [id]
    ),
    pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]),
  ]);

  // Daten nach Tagen gruppieren (Tag der Bautagebuch-Zuordnung, Verbucht-am-Tag des Materials, booked_on der Geräte)
  const dayMap = new Map();
  const ensureDay = (date) => {
    if (!dayMap.has(date)) dayMap.set(date, { date, hours: [], materials: [], devices: [] });
    return dayMap.get(date);
  };
  for (const h of hoursRes.rows) {
    if (!onlyDate || h.date === onlyDate) ensureDay(h.date).hours.push(h);
  }
  for (const m of matRes.rows) {
    if (!onlyDate || m.date === onlyDate) ensureDay(m.date).materials.push(m);
  }
  for (const d of devRes.rows) {
    if (!onlyDate || d.date === onlyDate) ensureDay(d.date).devices.push(d);
  }
  if (onlyDate && !dayMap.has(onlyDate)) ensureDay(onlyDate);
  const days = [...dayMap.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  sendRapportPdf(res, {
    project: proj,
    days,
    generatedBy: userRes.rows[0]?.name || '',
  });
});

// Bautagebuch eines Tages als PDF: Wetter, Mitarbeiter mit Zeiten und zugeordneten Arbeiten, Material und Geräte
router.get('/:id/bautagebuch-pdf', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Projekt-ID ist ungültig.');
  const proj = (
    await pool.query('SELECT id, project_number, name, client, address FROM projects WHERE id = $1', [id])
  ).rows[0];
  if (!proj) throw new HttpError(404, 'Projekt nicht gefunden.');

  const date = clean(req.query.date);
  if (!date || !isValidDate(date)) {
    throw new HttpError(400, 'Bitte ein gültiges Datum angeben (YYYY-MM-DD).');
  }

  // Das Bautagebuch-PDF gibt es erst nach der Genehmigung des Tages (Bauleiter/Admin)
  const review = (
    await pool.query(
      'SELECT status FROM bautagebuch_reviews WHERE project_id = $1 AND date = $2::date',
      [id, date]
    )
  ).rows[0];
  if (review?.status !== 'genehmigt') {
    throw new HttpError(409, 'Das Bautagebuch-PDF kann erst ausgegeben werden, wenn der Tag genehmigt ist.');
  }

  const [entriesRes, allocRes, matRes, devRes, userRes, weather, notesRes] = await Promise.all([
    pool.query(
      `SELECT t.id, u.name AS user_name,
              to_char(t.start_time, 'HH24:MI') AS start_time,
              to_char(t.end_time, 'HH24:MI') AS end_time,
              t.break_minutes, t.hours, t.activity, t.note, t.status
         FROM time_entries t
         JOIN users u ON u.id = t.user_id
        WHERE t.project_id = $1 AND t.date = $2 AND t.status <> 'abgelehnt'
        ORDER BY t.start_time NULLS LAST, t.id`,
      [id, date]
    ),
    pool.query(
      `SELECT b.id, b.kind, b.position_no, b.position_title, b.description, b.hours, b.is_rapport,
              u.name AS created_by_name
         FROM bautagebuch b
         LEFT JOIN users u ON u.id = b.created_by
        WHERE b.project_id = $1 AND b.date = $2
        ORDER BY b.id`,
      [id, date]
    ),
    pool.query(
      `SELECT m.name, m.quantity, m.unit, m.origin, m.note, m.rapport, m.created_at
         FROM materials m
        WHERE m.project_id = $1 AND (m.created_at AT TIME ZONE 'Europe/Berlin')::date = $2::date
        ORDER BY m.name, m.id`,
      [id, date]
    ),
    pool.query(
      `SELECT d.name AS device_name, d.kind, pd.hours, pd.note, pd.rapport
         FROM project_devices pd
         JOIN devices d ON d.id = pd.device_id
        WHERE pd.project_id = $1 AND pd.booked_on = $2::date
        ORDER BY CASE d.kind WHEN 'geraet' THEN 0 ELSE 1 END, d.name, pd.id`,
      [id, date]
    ),
    pool.query('SELECT name FROM users WHERE id = $1', [req.user.id]),
    getProjectWeatherForDate(proj, date).catch(() => null),
    pool.query(
      `SELECT behinderungen, anordnungen, bemerkungen
         FROM bautagebuch_notes
        WHERE project_id = $1 AND date = $2::date`,
      [id, date]
    ),
  ]);

  sendBautagebuchPdf(res, {
    project: proj,
    date,
    city: cityFromAddress(proj.address),
    weather,
    entries: entriesRes.rows,
    allocations: allocRes.rows,
    materials: matRes.rows,
    devices: devRes.rows,
    notes: notesRes.rows[0] || null,
    generatedBy: userRes.rows[0]?.name || '',
  });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = normalizeProjectBody(req.body || {});
  const dup = await pool.query('SELECT 1 FROM projects WHERE lower(project_number) = lower($1)', [data.project_number]);
  if (dup.rowCount > 0) throw new HttpError(409, 'Diese Projektnummer ist bereits vergeben.');

  const { rows } = await pool.query(
    `INSERT INTO projects (project_number, name, client, address, description, status, start_date, end_date, planned_hours, color, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
    [
      data.project_number, data.name, data.client, data.address, data.description, data.status,
      data.start_date, data.end_date, data.planned_hours, data.color, req.user.id,
    ]
  );
  const created = await pool.query(`${PROJECT_SELECT} WHERE p.id = $1`, [rows[0].id]);
  res.status(201).json({ project: created.rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM projects WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');

  const data = normalizeProjectBody(req.body || {});
  const dup = await pool.query('SELECT 1 FROM projects WHERE lower(project_number) = lower($1) AND id <> $2', [data.project_number, id]);
  if (dup.rowCount > 0) throw new HttpError(409, 'Diese Projektnummer ist bereits vergeben.');

  await pool.query(
    `UPDATE projects SET project_number=$1, name=$2, client=$3, address=$4, description=$5, status=$6,
            start_date=$7, end_date=$8, planned_hours=$9, color=$10
      WHERE id=$11`,
    [
      data.project_number, data.name, data.client, data.address, data.description, data.status,
      data.start_date, data.end_date, data.planned_hours, data.color, id,
    ]
  );
  const updated = await pool.query(`${PROJECT_SELECT} WHERE p.id = $1`, [id]);
  res.json({ project: updated.rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows } = await pool.query('DELETE FROM projects WHERE id = $1 RETURNING id', [id]);
  if (!rows[0]) throw new HttpError(404, 'Projekt nicht gefunden.');
  res.json({ ok: true });
});

export default router;
