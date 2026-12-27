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
