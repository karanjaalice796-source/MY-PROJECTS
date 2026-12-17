const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const db = require('../db');
const auth = require('../middleware/auth');
const { sendPasswordReset } = require('../../dist/mailer');
const { SKILLS, normalizePhone } = require('../util');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_COOKIE = 'th_session';
const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
  maxAge: 7 * 24 * 60 * 60 * 1000
};
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, estate: u.estate });
const sign = (u) =>
  jwt.sign(
    { id: u.id, role: u.role, name: u.name, tokenVersion: u.token_version || 0 },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
const startSession = (res, user) => {
  res.cookie(SESSION_COOKIE, sign(user), sessionCookieOptions);
  return { user: publicUser(user) };
};
const loginError = 'Email/phone or password is incorrect';

router.post('/register', async (req, res) => {
  const { name, password, confirm_password, role = 'customer', estate = '', skill, price, years_experience } = req.body || {};
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  const phone = normalizePhone(req.body && req.body.phone);

  if (!name || String(name).trim().length < 2) return res.status(400).json({ error: 'Enter your full name' });
  if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
  if (!phone) return res.status(400).json({ error: 'Enter a valid Kenyan phone number, e.g. 0712345678' });
  if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (password !== confirm_password) return res.status(400).json({ error: 'Passwords do not match' });
  if (!['customer', 'fundi'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  if (role === 'fundi') {
    if (!SKILLS.includes(skill)) return res.status(400).json({ error: 'Choose your skill' });
    if (typeof estate !== 'string' || !estate.trim()) return res.status(400).json({ error: 'Enter the estate you work in' });
  }

  try {
    const id = await db.transaction(async () => {
      const user = await db.prepare(
        'INSERT INTO users(name,email,phone,password_hash,role,estate) VALUES (?,?,?,?,?,?)'
      ).run(
        String(name).trim(),
        email,
        phone,
        bcrypt.hashSync(password, 12),
        role,
        typeof estate === 'string' ? estate.trim() : ''
      );
      if (role === 'fundi') {
        await db.prepare(
          'INSERT INTO fundi_profiles(user_id,skill,price,years_experience,whatsapp,bio) VALUES (?,?,?,?,?,?)'
        ).run(
          user.lastInsertRowid,
          skill,
          Math.max(0, Math.round(Number(price) || 1000)),
          Math.max(0, Math.round(Number(years_experience) || 0)),
          phone,
          String((req.body && req.body.bio) || '').trim().slice(0, 500)
        );
      }
      return user.lastInsertRowid;
    })();
    const user = await db.prepare('SELECT * FROM users WHERE id=?').get(id);
    res.status(201).json(startSession(res, user));
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'An account already uses that email address or phone number' });
    }
    throw error;
  }
});

router.post('/login', async (req, res) => {
  const identifier = String((req.body && (req.body.identifier || req.body.email || req.body.phone)) || '').trim();
  const password = String((req.body && req.body.password) || '');
  const requiredRole = req.body && req.body.required_role;
  let user;

  if (identifier.includes('@') && EMAIL_PATTERN.test(identifier)) {
    user = await db.prepare('SELECT * FROM users WHERE LOWER(email)=LOWER(?)').get(identifier);
  } else {
    const phone = normalizePhone(identifier);
    if (phone) user = await db.prepare('SELECT * FROM users WHERE phone=?').get(phone);
  }

  if (!user || !user.is_active || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: loginError });
  }
  if (requiredRole && (!['admin', 'support'].includes(requiredRole) || user.role !== requiredRole)) {
    return res.status(401).json({ error: loginError });
  }
  res.json(startSession(res, user));
});

router.post('/logout', (req, res) => {
  const clearOptions = { ...sessionCookieOptions };
  delete clearOptions.maxAge;
  res.clearCookie(SESSION_COOKIE, clearOptions);
  res.json({ ok: true });
});

router.get('/me', auth(), async (req, res) => {
  const user = await db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  if (!user) return res.status(401).json({ error: 'Account not found' });
  res.json({ user: publicUser(user) });
});

router.patch('/me', auth(), async (req, res) => {
  const body = req.body || {};
  if (Object.prototype.hasOwnProperty.call(body, 'role')) {
    return res.status(400).json({ error: 'Account role cannot be changed' });
  }
  const fields = [];
  const values = [];
  if (body.name !== undefined) {
    const name = String(body.name).trim();
    if (name.length < 2) return res.status(400).json({ error: 'Enter your full name' });
    fields.push('name=?');
    values.push(name);
  }
  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) return res.status(400).json({ error: 'Enter a valid email address' });
    fields.push('email=?');
    values.push(email);
  }
  if (body.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (!phone) return res.status(400).json({ error: 'Enter a valid Kenyan phone number' });
    fields.push('phone=?');
    values.push(phone);
  }
  if (!fields.length) return res.status(400).json({ error: 'Update at least one profile field' });

  try {
    await db.prepare(`UPDATE users SET ${fields.join(',')} WHERE id=?`).run(...values, req.user.id);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'That email address or phone number is already in use' });
    }
    throw error;
  }
  const user = await db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  res.json({ user: publicUser(user) });
});

router.post('/password-reset/request', async (req, res) => {
  const generic = { message: 'If an account matches that email, password reset instructions will be sent.' };
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  if (!EMAIL_PATTERN.test(email)) return res.json(generic);

  const user = await db.prepare('SELECT id,email FROM users WHERE LOWER(email)=LOWER(?) AND is_active=1').get(email);
  if (!user) return res.json(generic);
  const recent = await db.prepare(
    `SELECT COUNT(*)::int AS count FROM password_reset_tokens
     WHERE user_id=? AND created_at > CURRENT_TIMESTAMP - INTERVAL '1 hour'`
  ).get(user.id);
  if (recent.count >= 5) return res.json(generic);

  const token = crypto.randomBytes(32).toString('base64url');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await db.prepare(
    `INSERT INTO password_reset_tokens(user_id,token_hash,expires_at)
     VALUES (?,?,CURRENT_TIMESTAMP + INTERVAL '30 minutes')`
  ).run(user.id, tokenHash);
  const baseUrl = String(process.env.PUBLIC_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, '');
  try {
    await sendPasswordReset(user.email, `${baseUrl}/reset-password.html?token=${encodeURIComponent(token)}`);
  } catch (error) {
    console.error('Password reset email delivery failed:', error.message);
  }
  res.json(generic);
});

router.post('/password-reset/confirm', async (req, res) => {
  const { token, password, confirm_password } = req.body || {};
  if (!token || !password || password.length < 8) {
    return res.status(400).json({ error: 'Use a valid reset link and a password of at least 8 characters' });
  }
  if (password !== confirm_password) return res.status(400).json({ error: 'Passwords do not match' });
  const tokenHash = crypto.createHash('sha256').update(String(token)).digest('hex');

  const reset = await db.transaction(async () => {
    const row = await db.prepare(
      `SELECT id,user_id FROM password_reset_tokens
       WHERE token_hash=? AND used_at IS NULL AND expires_at > CURRENT_TIMESTAMP
       FOR UPDATE`
    ).get(tokenHash);
    if (!row) return false;
    await db.prepare('UPDATE users SET password_hash=?,token_version=token_version+1 WHERE id=?')
      .run(bcrypt.hashSync(password, 12), row.user_id);
    await db.prepare('UPDATE password_reset_tokens SET used_at=CURRENT_TIMESTAMP WHERE id=?').run(row.id);
    return true;
  })();

  if (!reset) return res.status(400).json({ error: 'This password reset link is invalid or has expired' });
  res.json({ message: 'Password updated. Please log in with your new password.' });
});

module.exports = router;
