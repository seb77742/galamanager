import { Router } from 'express';
import { pool } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean } from '../utils.js';

const router = Router();
router.use(requireAuth);

const TYPES = ['kunde', 'lieferant', 'mitarbeiter'];
const ADDRESS_COLUMNS =
  'id, type, name, contact_name, street, zip, city, phone, phone2, mobile, fax, email, email2, website, note, created_at';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function parseAddressBody(body) {
  const type = clean(body.type) || 'kunde';
  const name = clean(body.name);
  const contact_name = clean(body.contact_name);
  const street = clean(body.street);
  const zip = clean(body.zip);
  const city = clean(body.city);
  const phone = clean(body.phone);
  const phone2 = clean(body.phone2);
  const mobile = clean(body.mobile);
  const fax = clean(body.fax);
  const email = clean(body.email);
  const email2 = clean(body.email2);
  const website = clean(body.website);
  const note = clean(body.note);

  if (!TYPES.includes(type)) throw new HttpError(400, 'Bitte die Art wählen (Kunde, Lieferant oder Mitarbeiter).');
  if (!name) throw new HttpError(400, 'Bitte einen Namen bzw. eine Firma angeben.');
  if (name.length > 200) throw new HttpError(400, 'Der Name ist zu lang.');
  if (contact_name && contact_name.length > 200) throw new HttpError(400, 'Der Ansprechpartner ist zu lang.');
  for (const [value, label] of [
    [phone, 'Telefon'],
    [phone2, 'Telefon 2'],
    [mobile, 'Mobiltelefon'],
    [fax, 'Fax'],
  ]) {
    if (value && value.length > 60) throw new HttpError(400, `${label} ist zu lang.`);
  }
  if (email && !EMAIL_RE.test(email)) throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');
  if (email2 && !EMAIL_RE.test(email2)) throw new HttpError(400, 'Bitte eine gültige zweite E-Mail-Adresse angeben.');
  if (website && website.length > 300) throw new HttpError(400, 'Die Webseite ist zu lang.');

  return { type, name, contact_name, street, zip, city, phone, phone2, mobile, fax, email, email2, website, note };
}

// Adressen (Kunden, Lieferanten und Mitarbeiter) – alle angemeldeten Rollen dürfen lesen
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
    `INSERT INTO addresses (type, name, contact_name, street, zip, city, phone, phone2, mobile, fax, email, email2, website, note, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING ${ADDRESS_COLUMNS}`,
    [
      data.type,
      data.name,
      data.contact_name,
      data.street,
      data.zip,
      data.city,
      data.phone,
      data.phone2,
      data.mobile,
      data.fax,
      data.email,
      data.email2,
      data.website,
      data.note,
      req.user.id,
    ]
  );
  res.status(201).json({ address: rows[0] });
});

router.put('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const existing = await pool.query('SELECT id FROM addresses WHERE id = $1', [id]);
  if (!existing.rows[0]) throw new HttpError(404, 'Adresse nicht gefunden.');

  const data = parseAddressBody(req.body || {});
  const { rows } = await pool.query(
    `UPDATE addresses SET type=$1, name=$2, contact_name=$3, street=$4, zip=$5, city=$6, phone=$7, phone2=$8,
            mobile=$9, fax=$10, email=$11, email2=$12, website=$13, note=$14
      WHERE id=$15 RETURNING ${ADDRESS_COLUMNS}`,
    [
      data.type,
      data.name,
      data.contact_name,
      data.street,
      data.zip,
      data.city,
      data.phone,
      data.phone2,
      data.mobile,
      data.fax,
      data.email,
      data.email2,
      data.website,
      data.note,
      id,
    ]
  );
  // Wird die Art von „Mitarbeiter“ auf Kunde/Lieferant geändert, Verknüpfungen zu Mitarbeitern lösen
  if (data.type !== 'mitarbeiter') {
    await pool.query('UPDATE users SET address_id = NULL WHERE address_id = $1', [id]);
  }
  res.json({ address: rows[0] });
});

router.delete('/:id', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const { rowCount } = await pool.query('DELETE FROM addresses WHERE id = $1', [id]);
  if (!rowCount) throw new HttpError(404, 'Adresse nicht gefunden.');
  res.json({ ok: true });
});

export default router;
