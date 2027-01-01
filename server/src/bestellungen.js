import { pool } from './db.js';

// Bestellungen / Preisvereinbarungen aus Preisanfragen (Preisspiegel) – Datenbank-Helfer.

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const BESTELLUNG_NUMBER_PREFIX = 'BE';

// Nächste freie Bestellnummer BE-<Jahr>-<NNN> innerhalb einer Transaktion vergeben (Zähler in kalkulation_document_counters)
export async function nextBestellnummer(db, year) {
  const maxRes = await db.query(
    `SELECT COALESCE(MAX((regexp_match(bestellnummer, '([0-9]+)$'))[1]::int), 0) AS m
       FROM kalkulation_bestellungen
      WHERE bestellnummer LIKE $1`,
    [`${BESTELLUNG_NUMBER_PREFIX}-${year}-%`]
  );
  const nextFromOrders = (Number(maxRes.rows[0].m) || 0) + 1;
  const counter = await db.query(
    `INSERT INTO kalkulation_document_counters (doc_type, year, last_no) VALUES ('bestellung', $1, $2)
     ON CONFLICT (doc_type, year) DO UPDATE SET last_no = GREATEST(kalkulation_document_counters.last_no, $2 - 1) + 1
     RETURNING last_no`,
    [year, nextFromOrders]
  );
  return `${BESTELLUNG_NUMBER_PREFIX}-${year}-${String(counter.rows[0].last_no).padStart(4, '0')}`;
}

export const BESTELLUNG_SELECT = `
  SELECT b.id, b.bestellnummer, b.kalkulation_id, b.preisanfrage_id, b.supplier_id, b.address_id,
         b.supplier_name, b.supplier_contact, b.supplier_email, b.supplier_street, b.supplier_zip, b.supplier_city,
         b.note, b.status, to_char(b.order_date, 'YYYY-MM-DD') AS order_date,
         b.created_by, u.name AS created_by_name, b.created_at, b.updated_at,
         k.kalkulation_number, k.title AS kalkulation_title, k.project_name, k.client_name, k.site_address,
         k.tender_number, k.project_id, k.vat_rate,
         (SELECT COUNT(*)::int FROM kalkulation_bestellung_items i WHERE i.bestellung_id = b.id) AS item_count,
         COALESCE((SELECT SUM(i.quantity * i.unit_price) FROM kalkulation_bestellung_items i WHERE i.bestellung_id = b.id), 0) AS net_total
    FROM kalkulation_bestellungen b
    JOIN kalkulationen k ON k.id = b.kalkulation_id
    LEFT JOIN users u ON u.id = b.created_by
`;

function normalizeBestellung(row) {
  if (!row) return row;
  return {
    ...row,
    item_count: Number(row.item_count) || 0,
    net_total: round2(row.net_total),
    vat_rate: Number(row.vat_rate) || 0,
  };
}

export async function listBestellungenForKalkulation(kalkulationId, db = pool) {
  const { rows } = await db.query(
    `${BESTELLUNG_SELECT} WHERE b.kalkulation_id = $1 ORDER BY b.created_at DESC, b.id DESC`,
    [kalkulationId]
  );
  return rows.map(normalizeBestellung);
}

export async function listBestellungenForProject(projectId, db = pool) {
  const { rows } = await db.query(
    `${BESTELLUNG_SELECT} WHERE k.project_id = $1 ORDER BY b.created_at DESC, b.id DESC`,
    [projectId]
  );
  return rows.map(normalizeBestellung);
}

// Bestellbare Lieferantenangebote aus den Preisanfragen der mit dem Projekt verknüpften Vorkalkulationen:
// je Preisanfrage + Lieferant mit mindestens einem erfassten Angebots-EP inkl. Positionen (Momentaufnahme).
export async function listBestellQuellenForProject(projectId, db = pool) {
  const rows = (
    await db.query(
      `SELECT k.id AS kalkulation_id, k.kalkulation_number, k.title AS kalkulation_title,
              pf.id AS preisanfrage_id, pf.title AS preisanfrage_title,
              s.id AS supplier_id, s.address_id, s.supplier_name, s.contact_name, s.email,
              a.street, a.zip, a.city,
              json_agg(json_build_object(
                'position_id', p.id, 'position_no', p.position_no, 'short_text', p.short_text,
                'description', p.description,
                'quantity', COALESCE(NULLIF(o.offered_quantity, 0), p.quantity),
                'unit', p.unit, 'unit_price', o.unit_price, 'sort_order', p.sort_order
              ) ORDER BY p.sort_order, p.id) AS items
         FROM kalkulationen k
         JOIN kalkulation_preisanfragen pf ON pf.kalkulation_id = k.id
         JOIN kalkulation_preisanfrage_suppliers s ON s.preisanfrage_id = pf.id
         JOIN kalkulation_preisanfrage_offers o ON o.supplier_id = s.id AND o.unit_price IS NOT NULL
         JOIN kalkulation_preisanfrage_positions p ON p.id = o.position_id
         LEFT JOIN addresses a ON a.id = s.address_id
        WHERE k.project_id = $1 AND k.kind = 'kalkulation'
        GROUP BY k.id, k.kalkulation_number, k.title, k.created_at, pf.id, pf.title, pf.created_at,
                 s.id, s.address_id, s.supplier_name, s.contact_name, s.email, a.street, a.zip, a.city
        ORDER BY k.created_at DESC, k.id DESC, pf.created_at DESC, pf.id DESC, s.sort_order, s.id`,
      [projectId]
    )
  ).rows;
  return rows.map((r) => {
    const items = (r.items || [])
      .map((it) => {
        const quantity = round2(it.quantity);
        const unit_price = Math.round((Number(it.unit_price) || 0) * 10000) / 10000;
        return { ...it, quantity, unit_price, total_price: round2(quantity * unit_price) };
      })
      .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0));
    return {
      ...r,
      items,
      item_count: items.length,
      net_total: round2(items.reduce((s, it) => s + it.total_price, 0)),
    };
  });
}

export async function fetchBestellungDetail(id, db = pool) {
  const row = (await db.query(`${BESTELLUNG_SELECT} WHERE b.id = $1`, [id])).rows[0];
  if (!row) return null;
  const items = (
    await db.query(
      `SELECT id, preisanfrage_position_id, position_no, short_text, description, quantity, unit, unit_price, sort_order
         FROM kalkulation_bestellung_items WHERE bestellung_id = $1 ORDER BY sort_order, id`,
      [id]
    )
  ).rows.map((it) => {
    const quantity = Number(it.quantity) || 0;
    const unit_price = Number(it.unit_price) || 0;
    return {
      ...it,
      quantity,
      unit_price,
      total_price: round2(quantity * unit_price),
    };
  });
  return { ...normalizeBestellung(row), items };
}
