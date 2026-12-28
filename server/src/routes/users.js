import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool, currentWeekRange } from '../db.js';
import { requireAuth, requireRole } from '../auth.js';
import { HttpError, clean, round2, isValidDate } from '../utils.js';

const router = Router();
const ROLES = ['admin', 'bauleiter', 'mitarbeiter'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PAY_TYPES = ['lohn', 'gehalt'];
const USER_COLUMNS = 'id, name, email, role, weekly_hours, vacation_days, entry_date, exit_date, phone, color, active, address_id';
// Vergütung (Lohn/Gehalt) wird ausschließlich an Administratoren ausgeliefert
const ADMIN_USER_COLUMNS = `${USER_COLUMNS}, pay_type, pay_amount`;

router.use(requireAuth);

// Lohn (Stundenlohn) oder Gehalt (Monatsgehalt) – nur Admin; fehlende Felder behalten den bisherigen Wert
function normalizePay(body, existing = {}) {
  const hasType = Object.prototype.hasOwnProperty.call(body, 'pay_type');
  const hasAmount = Object.prototype.hasOwnProperty.call(body, 'pay_amount');
  const rawType = hasType ? body.pay_type : existing.pay_type;
  const rawAmount = hasAmount ? body.pay_amount : existing.pay_amount;
  const pay_type = clean(rawType) || null;
  if (pay_type && !PAY_TYPES.includes(pay_type)) {
    throw new HttpError(400, 'Bitte Lohn oder Gehalt auswählen.');
  }

  let pay_amount = null;
  if (rawAmount !== undefined && rawAmount !== null && String(rawAmount).trim() !== '') {
    pay_amount = Number(rawAmount);
    if (!Number.isFinite(pay_amount) || pay_amount <= 0 || pay_amount > 10000000) {
      throw new HttpError(400, 'Der Betrag für Lohn oder Gehalt muss größer als 0 und höchstens 10.000.000 € sein.');
    }
    pay_amount = round2(pay_amount);
  }
  if (pay_type && pay_amount === null) {
    throw new HttpError(400, 'Bitte einen Betrag für Lohn oder Gehalt angeben.');
  }
  if (!pay_type && pay_amount !== null) {
    throw new HttpError(400, 'Bitte Lohn oder Gehalt auswählen.');
  }
  return { pay_type, pay_amount };
}

function normalizeUserBody(body, existing = {}) {
  const name = clean(body.name);
  const email = clean(body.email)?.toLowerCase();
  const role = ROLES.includes(body.role) ? body.role : 'mitarbeiter';
  const weekly = Number(body.weekly_hours ?? 40);
  const phone = clean(body.phone);
  const color = clean(body.color) || '#2f855a';
  const active = body.active !== false;
  const entry_date = clean(body.entry_date);
  const exit_date = clean(body.exit_date);
  const { pay_type, pay_amount } = normalizePay(body, existing);
  // Verknüpfung zu einer Adresse der Art „Mitarbeiter“ (optional; fehlendes Feld behält den bisherigen Wert)
  let address_id = existing.address_id ?? null;
  if (Object.prototype.hasOwnProperty.call(body, 'address_id')) {
    const raw = body.address_id;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      address_id = null;
    } else {
      const n = Number(raw);
      if (!Number.isInteger(n) || n <= 0) {
        throw new HttpError(400, 'Bitte eine gültige Adresse der Art „Mitarbeiter“ auswählen.');
      }
      address_id = n;
    }
  }

  if (!name) throw new HttpError(400, 'Bitte einen Namen angeben.');
  if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');
  if (!Number.isFinite(weekly) || weekly < 0 || weekly > 80) throw new HttpError(400, 'Wochenstunden müssen zwischen 0 und 80 liegen.');
  if (entry_date && !isValidDate(entry_date)) throw new HttpError(400, 'Bitte ein gültiges Eintrittsdatum angeben.');
  if (exit_date && !isValidDate(exit_date)) throw new HttpError(400, 'Bitte ein gültiges Austrittsdatum angeben.');
  if (entry_date && exit_date && exit_date < entry_date) {
    throw new HttpError(400, 'Das Austrittsdatum darf nicht vor dem Eintrittsdatum liegen.');
  }

  return {
    name,
    email,
    role,
    weekly_hours: round2(weekly),
    phone,
    color,
    active,
    entry_date,
    exit_date,
    pay_type,
    pay_amount,
    address_id,
  };
}

// Die verknüpfte Adresse muss existieren und die Art „Mitarbeiter“ haben
async function assertEmployeeAddress(addressId) {
  if (!addressId) return;
  const { rows } = await pool.query('SELECT id, type FROM addresses WHERE id = $1', [addressId]);
  if (!rows[0] || rows[0].type !== 'mitarbeiter') {
    throw new HttpError(400, 'Die verknüpfte Adresse muss die Art „Mitarbeiter“ haben.');
  }
}

// Alle Mitarbeiter (Admin + Bauleiter) inkl. Stunden der aktuellen Woche; Lohn/Gehalt nur für Admin
router.get('/', requireRole('admin', 'bauleiter'), async (req, res) => {
  const { from, to } = currentWeekRange();
  const paySelect = req.user.role === 'admin' ? ', u.pay_type, u.pay_amount' : '';
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.role, u.weekly_hours, u.vacation_days, u.entry_date, u.exit_date,
            u.phone, u.color, u.active, u.created_at, u.address_id${paySelect},
            a.name AS address_name, a.contact_name AS address_contact_name, a.street AS address_street,
            a.zip AS address_zip, a.city AS address_city, a.phone AS address_phone,
            a.mobile AS address_mobile, a.email AS address_email,
            COALESCE((SELECT SUM(t.hours) FROM time_entries t
                      WHERE t.user_id = u.id AND t.status <> 'abgelehnt' AND t.date BETWEEN $1 AND $2), 0) AS week_hours
       FROM users u
       LEFT JOIN addresses a ON a.id = u.address_id
      ORDER BY CASE u.role WHEN 'admin' THEN 0 WHEN 'bauleiter' THEN 1 ELSE 2 END, u.name`,
    [from, to]
  );
  res.json({ users: rows });
});

router.post('/', requireRole('admin'), async (req, res) => {
  const data = normalizeUserBody(req.body || {});
  await assertEmployeeAddress(data.address_id);
  const password = req.body?.password || '';
  if (password.length < 8) throw new HttpError(400, 'Das Passwort muss mindestens 8 Zeichen lang sein.');

  const exists = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1', [data.email]);
  if (exists.rowCount > 0) throw new HttpError(409, 'Diese E-Mail-Adresse wird bereits verwendet.');

  const hash = await bcrypt.hash(password, 10);
  const { rows } = await pool.query(
    `INSERT INTO users (name, email, password_hash, role, weekly_hours, entry_date, exit_date, phone, color, active,
                        pay_type, pay_amount, address_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING ${ADMIN_USER_COLUMNS}`,
    [
      data.name,
      data.email,
      hash,
      data.role,
      data.weekly_hours,
      data.entry_date,
      data.exit_date,
      data.phone,
      data.color,
      data.active,
      data.pay_type,
      data.pay_amount,
      data.address_id,
    ]
  );
  res.status(201).json({ user: rows[0] });
});

// Sollarbeitszeit (Wochenstunden) setzen – Admin und Bauleiter
router.put('/:id/weekly-hours', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const weekly = Number(req.body?.weekly_hours);
  if (!Number.isFinite(weekly) || weekly < 0 || weekly > 80) {
    throw new HttpError(400, 'Wochenstunden müssen zwischen 0 und 80 liegen.');
  }
  const { rows } = await pool.query(
    `UPDATE users SET weekly_hours = $1 WHERE id = $2
     RETURNING ${USER_COLUMNS}`,
    [round2(weekly), id]
  );
  if (!rows[0]) throw new HttpError(404, 'Mitarbeiter nicht gefunden.');
  res.json({ user: rows[0] });
});

// Vertraglich vereinbarte Urlaubstage pro Jahr setzen – Admin und Bauleiter
router.put('/:id/vacation-days', requireRole('admin', 'bauleiter'), async (req, res) => {
  const id = Number(req.params.id);
  const days = Number(req.body?.vacation_days);
  if (!Number.isFinite(days) || days < 0 || days > 100) {
    throw new HttpError(400, 'Urlaubstage müssen zwischen 0 und 100 liegen.');
  }
  const { rows } = await pool.query(
    `UPDATE users SET vacation_days = $1 WHERE id = $2
     RETURNING ${USER_COLUMNS}`,
    [round2(days), id]
  );
  if (!rows[0]) throw new HttpError(404, 'Mitarbeiter nicht gefunden.');
  res.json({ user: rows[0] });
});

router.put('/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  const { rows: existingRows } = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
  const existing = existingRows[0];
  if (!existing) throw new HttpError(404, 'Mitarbeiter nicht gefunden.');

  const data = normalizeUserBody(req.body || {}, existing);
  await assertEmployeeAddress(data.address_id);

  if (id === req.user.id) {
    if (data.role !== 'admin') throw new HttpError(400, 'Du kannst deine eigene Admin-Rolle nicht entfernen.');
    if (!data.active) throw new HttpError(400, 'Du kannst dein eigenes Konto nicht deaktivieren.');
  }

  const dup = await pool.query('SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2', [data.email, id]);
  if (dup.rowCount > 0) throw new HttpError(409, 'Diese E-Mail-Adresse wird bereits verwendet.');

  const password = clean(req.body?.password);
  let hash = existing.password_hash;
  if (password) {
    if (password.length < 8) throw new HttpError(400, 'Das Passwort muss mindestens 8 Zeichen lang sein.');
    hash = await bcrypt.hash(password, 10);
  }

  const { rows } = await pool.query(
    `UPDATE users SET name=$1, email=$2, role=$3, weekly_hours=$4, phone=$5, color=$6, active=$7, password_hash=$8,
            entry_date=$9, exit_date=$10, pay_type=$11, pay_amount=$12, address_id=$13
      WHERE id=$14
      RETURNING ${ADMIN_USER_COLUMNS}`,
    [
      data.name,
      data.email,
      data.role,
      data.weekly_hours,
      data.phone,
      data.color,
      data.active,
      hash,
      data.entry_date,
      data.exit_date,
      data.pay_type,
      data.pay_amount,
      data.address_id,
      id,
    ]
  );
  res.json({ user: rows[0] });
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) throw new HttpError(400, 'Du kannst dich nicht selbst löschen.');
  const { rows } = await pool.query('SELECT id, name FROM users WHERE id = $1', [id]);
  if (!rows[0]) throw new HttpError(404, 'Mitarbeiter nicht gefunden.');

  const used = await pool.query(
    `SELECT (SELECT COUNT(*) FROM time_entries WHERE user_id = $1) AS t, (SELECT COUNT(*) FROM planning WHERE user_id = $1) AS p`,
    [id]
  );
  if (used.rows[0].t > 0 || used.rows[0].p > 0) {
    throw new HttpError(409, 'Dieser Mitarbeiter hat bereits Zeiten oder Einsätze. Bitte stattdessen das Konto deaktivieren.');
  }

  await pool.query('DELETE FROM users WHERE id = $1', [id]);
  res.json({ ok: true });
});

export default router;
