import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2 } from '../utils.js';

const router = Router();
router.use(requireAuth);

const STOCK_COLUMNS = 'id, name, unit, stock, note, created_at';

function parseStockBody(body) {
  const name = clean(body.name);
  const unit = clean(body.unit);
  const stock = Number(body.stock ?? 0);
  const note = clean(body.note);

  if (!name) throw new HttpError(400, 'Bitte eine Materialbezeichnung angeben.');
  if (!unit) throw new HttpError(400, 'Bitte eine Einheit angeben.');
  if (unit.length > 20) throw new HttpError(400, 'Die Einheit ist zu lang.');
  if (!Number.isFinite(stock) || stock < 0 || stock > 1000000) {
    throw new HttpError(400, 'Der Bestand muss 0 oder größer sein.');
  }
  return { name, unit, stock: round2(stock), note };
}

// Lagermaterial (Firmenlager) – alle angemeldeten Rollen dürfen lesen
router.get('/', async (req, res) => {
  const { rows } = await pool.query(`SELECT ${STOCK_COLUMNS} FROM stock_items ORDER BY name, id`);
  res.json({ items: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parseStockBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO stock_items (name, unit, stock, note) VALUES ($1,$2,$3,$4) RETURNING ${STOCK_COLUMNS}`,
    [data.name, data.unit, data.stock, data.note]
  );
  res.status(201).json({ item: rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM stock_items WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Lagermaterial nicht gefunden.');

  const data = parseStockBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE stock_items SET name=$1, unit=$2, stock=$3, note=$4 WHERE id=$5 RETURNING ${STOCK_COLUMNS}`,
    [data.name, data.unit, data.stock, data.note, id]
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
