import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import {
  signToken,
  setAuthCookie,
  clearAuthCookie,
  publicUser,
  requireAuth,
} from '../auth.js';
import { HttpError, clean } from '../utils.js';

const router = Router();

router.post('/login', async (req, res) => {
  const email = clean(req.body?.email)?.toLowerCase();
  const password = req.body?.password || '';
  if (!email || !password) throw new HttpError(400, 'Bitte E-Mail und Passwort eingeben.');

  const { rows } = await pool.query('SELECT * FROM users WHERE lower(email) = $1', [email]);
  const user = rows[0];
  if (!user) throw new HttpError(401, 'E-Mail oder Passwort ist falsch.');

  const ok = await bcrypt.compare(password, user.password_hash);
  if (!ok) throw new HttpError(401, 'E-Mail oder Passwort ist falsch.');
  if (!user.active) throw new HttpError(403, 'Dieses Konto wurde deaktiviert.');

  const token = signToken(user);
  setAuthCookie(res, token);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  clearAuthCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

router.put('/password', requireAuth, async (req, res) => {
  const current = req.body?.current_password || '';
  const next = req.body?.new_password || '';
  if (next.length < 8) throw new HttpError(400, 'Das neue Passwort muss mindestens 8 Zeichen lang sein.');

  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
  const ok = await bcrypt.compare(current, rows[0].password_hash);
  if (!ok) throw new HttpError(400, 'Das aktuelle Passwort ist nicht korrekt.');

  const hash = await bcrypt.hash(next, 10);
  await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
  res.json({ ok: true });
});

export default router;
