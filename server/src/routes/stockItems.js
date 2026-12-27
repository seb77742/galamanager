import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const STOCK_COLUMNS = 'id, name, unit, stock, note, price, created_at';

// Mitarbeiter sehen keine Preise – das Backend liefert den Preis für sie nicht mit.
function stockColumnsFor(user) {
  return user && user.role === 'mitarbeiter'
    ? 'id, name, unit, stock, note, NULL::numeric AS price, created_at'
    : STOCK_COLUMNS;
}

function parseStockBody(body) {
  const name = clean(body.name);
  const unit = clean(body.unit);
  const stock = Number(body.stock ?? 0);
  const note = clean(body.note);
  let price = null;
  if (body.price !== undefined && body.price !== null && String(body.price).trim() !== '') {
    const n = Number(String(body.price).trim().replace(',', '.'));
    if (!Number.isFinite(n) || n < 0 || n > 100000000) {
      throw new HttpError(400, 'Der Preis muss 0 oder größer sein.');
    }
    price = Math.round(n * 10000) / 10000;
  }

  if (!name) throw new HttpError(400, 'Bitte eine Materialbezeichnung angeben.');
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  if (!Number.isFinite(stock) || stock < 0 || stock > 1000000) {
    throw new HttpError(400, 'Der Bestand muss 0 oder größer sein.');
  }
  return { name, unit, stock: round2(stock), note, price };
}

// Lagermaterial (Firmenlager) – alle angemeldeten Rollen dürfen lesen (ohne Preise für Mitarbeiter)
router.get('/', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${stockColumnsFor(req.user)} FROM stock_items ORDER BY name, id`);
  res.json({ items: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parseStockBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO stock_items (name, unit, stock, note, price) VALUES ($1,$2,$3,$4,$5) RETURNING ${stockColumnsFor(req.user)}`,
    [data.name, data.unit, data.stock, data.note, data.price]
  );
  res.status(201).json({ item: rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM stock_items WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Lagermaterial nicht gefunden.');

  const data = parseStockBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE stock_items SET name=$1, unit=$2, stock=$3, note=$4, price=$5 WHERE id=$6 RETURNING ${stockColumnsFor(req.user)}`,
    [data.name, data.unit, data.stock, data.note, data.price, id]
  );
  res.json({ item: rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM stock_items WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Lagermaterial nicht gefunden.');
  res.json({ ok: true });
});

export default router;
