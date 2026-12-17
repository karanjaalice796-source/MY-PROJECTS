const router = require('express').Router();
const db = require('../db');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.get('/site-settings', async (req, res) => {
  const rows = await db.prepare('SELECT key,value FROM website_settings').all();
  res.json({ settings: Object.fromEntries(rows.map((row) => [row.key, row.value])) });
});

router.post('/contact', async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = String(body.phone || '').trim();
  const subject = String(body.subject || '').trim();
  const message = String(body.message || '').trim();
  if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'Enter your name' });
  if (!EMAIL_PATTERN.test(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address' });
  if (phone.length > 30) return res.status(400).json({ error: 'Phone number is too long' });
  if (subject.length < 4 || subject.length > 120) return res.status(400).json({ error: 'Subject must be between 4 and 120 characters' });
  if (message.length < 5 || message.length > 3000) return res.status(400).json({ error: 'Message must be between 5 and 3000 characters' });

  await db.prepare(
    'INSERT INTO contact_messages(name,email,phone,subject,message) VALUES (?,?,?,?,?)'
  ).run(name, email, phone, subject, message);
  res.status(201).json({ message: 'Thanks for contacting us. The team will follow up soon.' });
});

module.exports = router;
