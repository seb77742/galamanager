import jwt from 'jsonwebtoken';
import { pool } from './db.js';

export const COOKIE_NAME = 'gm_token';
const JWT_SECRET = process.env.JWT_SECRET || 'galamanager-dev-secret';
// Im Produktionsbetrieb sind Cookies standardmäßig nur über HTTPS gültig.
// Mit COOKIE_SECURE=false lässt sich der Login auch über reines HTTP erlauben (z. B. im LAN).
const COOKIE_SECURE =
  process.env.COOKIE_SECURE === 'true' ||
  (process.env.COOKIE_SECURE !== 'false' && process.env.NODE_ENV === 'production');

export function signToken(user) {
  return jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: '7d' });
}

export function setAuthCookie(res, token) {
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: COOKIE_SECURE,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearAuthCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

export function publicUser(u) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    weekly_hours: u.weekly_hours,
    vacation_days: u.vacation_days,
    entry_date: u.entry_date,
    exit_date: u.exit_date,
    phone: u.phone,
    color: u.color,
    active: u.active,
  };
}

export async function requireAuth(req, res, next) {
  try {
    let token = req.cookies?.[COOKIE_NAME];
    if (!token && req.headers.authorization?.startsWith('Bearer ')) {
      token = req.headers.authorization.slice(7);
    }
    if (!token) return res.status(401).json({ error: 'Nicht angemeldet.' });

    let payload;
    try {
      payload = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Sitzung abgelaufen – bitte neu anmelden.' });
    }

    const { rows } = await pool.query(
      'SELECT id, name, email, role, weekly_hours, vacation_days, entry_date, exit_date, phone, color, active FROM users WHERE id = $1',
      [payload.sub]
    );
    const user = rows[0];
    if (!user || !user.active) {
      return res.status(401).json({ error: 'Konto ist nicht mehr aktiv.' });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Keine Berechtigung für diese Aktion.' });
    }
    next();
  };
}

export const canPlan = requireRole('admin', 'bauleiter');
