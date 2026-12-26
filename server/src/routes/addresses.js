import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean } from '../utils.js';

const router = Router();
router.use(requireAuth);

const TYPES = ['kunde', 'lieferant'];
const ADDRESS_COLUMNS = 'id, type, name, contact_name, street, zip, city, phone, email, note, created_at';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseAddressBody(body) {
  const type = clean(body.type) || 'kunde';
  const name = clean(body.name);
  const contact_name = clean(body.contact_name);
  const street = clean(body.street);
  const zip = clean(body.zip);
  const city = clean(body.city);
  const phone = clean(body.phone);
  const email = clean(body.email);
  const note = clean(body.note);

  if (!TYPES.includes(type)) throw new HttpError(400, 'Bitte die Art wählen (Kunde oder Lieferant).');
  if (!name) throw new HttpError(400, 'Bitte einen Namen bzw. eine Firma angeben.');
  if (name.length > 200) throw new HttpError(400, 'Der Name ist zu lang.');
  if (contact_name && contact_name.length > 200) throw new HttpError(400, 'Der Ansprechpartner ist zu lang.');
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');

  return { type, name, contact_name, street, zip, city, phone, email, note };
}

// Adressen (Kunden und Lieferanten) – alle angemeldeten Rollen dürfen lesen
router.get('/', async (req, res) => {
  const params = [];
  const where = [];
  if (req.query.type) {
    const type = String(req.query.type);
    if (!TYPES.includes(type)) throw new HttpError(400, 'Ungültige Adressart.');
    params.push(type);
    where.push(`type = $${params.length}`);
  }
  const { rows } = await pool.query(
    `SELECT ${ADDRESS_COLUMNS} FROM addresses ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY name, id`,
    params
  );
  res.json({ addresses: rows });
});

router.post('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const data = parseAddressBody(req.body || {});
  const { rows } = await pool.query(
    `INSERT INTO addresses (type, name, contact_name, street, zip, city, phone, email, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${ADDRESS_COLUMNS}`,
    [data.type, data.name, data.contact_name, data.street, data.zip, data.city, data.phone, data.email, data.note, req.user.id]
  );
  res.status(201).json({ address: rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM addresses WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Adresse nicht gefunden.');

  const data = parseAddressBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE addresses SET type=$1, name=$2, contact_name=$3, street=$4, zip=$5, city=$6, phone=$7, email=$8, note=$9
      WHERE id=$10 RETURNING ${ADDRESS_COLUMNS}`,
    [data.type, data.name, data.contact_name, data.street, data.zip, data.city, data.phone, data.email, data.note, id]
  );
  res.json({ address: rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM addresses WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Adresse nicht gefunden.');
  res.json({ ok: true });
});

export default router;
