const router = require('express').Router();
const path = require('path');
const bcrypt = require('bcryptjs');
const db = require('../db');
const auth = require('../middleware/auth');
const { notify } = require('../notify');
const { PRIVATE_DIR } = require('../upload');
const { normalizePhone, todayEAT } = require('../util');

router.use(auth('admin'));

router.get('/stats', async (req, res) => {
  const n = async (sql, ...p) => (await db.prepare(sql).get(...p)).n;
  const [totalFundis, totalCustomers, totalBookings, bookingsToday, moneyReceived, pendingVerification] = await Promise.all([
    n("SELECT COUNT(*)::int n FROM users WHERE role='fundi'"),
    n("SELECT COUNT(*)::int n FROM users WHERE role='customer'"),
    n('SELECT COUNT(*)::int n FROM bookings'),
    n('SELECT COUNT(*)::int n FROM bookings WHERE date=?', todayEAT()),
    n("SELECT COALESCE(SUM(amount),0)::int n FROM payments WHERE status='Paid'"),
    n('SELECT COUNT(*)::int n FROM fundi_profiles WHERE verification_requested=1 AND verified=0')
  ]);
  res.json({
    totalFundis,
    totalCustomers,
    totalBookings,
    bookingsToday,
    moneyReceived,
    pendingVerification
  });
});

router.get('/users', async (req, res) => {
  const role = String(req.query.role || 'customer');
  if (!['customer', 'fundi', 'support'].includes(role)) {
    return res.status(400).json({ error: 'Choose customer, fundi or support' });
  }
  const users = await db.prepare(
    `SELECT u.id,u.name,u.email,u.phone,u.estate,u.is_active,u.created_at,
       p.skill,p.verification_status
     FROM users u LEFT JOIN fundi_profiles p ON p.user_id=u.id
     WHERE u.role=? ORDER BY u.id DESC LIMIT 200`
  ).all(role);
  res.json({ users });
});

router.patch('/users/:id/active', async (req, res) => {
  if (typeof (req.body && req.body.active) !== 'boolean') {
    return res.status(400).json({ error: 'Choose whether the account is active' });
  }
  const result = await db.prepare(
    "UPDATE users SET is_active=?,token_version=token_version+1 WHERE id=? AND role!='admin'"
  ).run(req.body.active ? 1 : 0, req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Customer, fundi or support account not found' });
  res.json({ ok: true, active: req.body.active });
});

router.get('/bookings', async (req, res) => {
  const bookings = await db.prepare(
    `SELECT b.id,b.date,b.time,b.status,b.price,b.problem,
       c.name AS customer_name,f.name AS fundi_name,p.skill
     FROM bookings b
     JOIN users c ON c.id=b.customer_id
     JOIN users f ON f.id=b.fundi_id
     JOIN fundi_profiles p ON p.user_id=b.fundi_id
     ORDER BY b.created_at DESC LIMIT 200`
  ).all();
  res.json({ bookings });
});

router.get('/payments', async (req, res) => {
  const payments = await db.prepare(
    `SELECT p.id,p.booking_id,p.amount,p.till,p.reference,p.status,p.created_at,
       c.name AS customer_name,f.name AS fundi_name
     FROM payments p JOIN bookings b ON b.id=p.booking_id
     JOIN users c ON c.id=b.customer_id JOIN users f ON f.id=b.fundi_id
     ORDER BY p.created_at DESC LIMIT 200`
  ).all();
  res.json({ payments });
});

router.get('/settings', async (req, res) => {
  const rows = await db.prepare('SELECT key,value FROM website_settings ORDER BY key').all();
  res.json({ settings: Object.fromEntries(rows.map((row) => [row.key, row.value])) });
});

router.patch('/settings', async (req, res) => {
  const allowed = {
    site_name: 80,
    home_headline: 140,
    contact_email: 254,
    contact_whatsapp: 30
  };
  const entries = Object.entries(req.body || {});
  if (!entries.length || entries.some(([key, value]) => !allowed[key] || typeof value !== 'string' || value.length > allowed[key])) {
    return res.status(400).json({ error: 'Update valid website settings only' });
  }
  if (req.body.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(req.body.contact_email)) {
    return res.status(400).json({ error: 'Enter a valid contact email' });
  }
  await db.transaction(async () => {
    for (const [key, value] of entries) {
      await db.prepare(
        `INSERT INTO website_settings(key,value) VALUES (?,?)
         ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=CURRENT_TIMESTAMP`
      ).run(key, value.trim());
    }
  })();
  res.json({ ok: true });
});

router.get('/contact-messages', async (req, res) => {
  const messages = await db.prepare(
    `SELECT id,name,email,phone,subject,message,status,created_at
     FROM contact_messages ORDER BY CASE status WHEN 'New' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END,
     created_at DESC LIMIT 200`
  ).all();
  res.json({ messages });
});

router.patch('/contact-messages/:id', async (req, res) => {
  const status = req.body && req.body.status;
  if (!['New', 'In Progress', 'Resolved'].includes(status)) {
    return res.status(400).json({ error: 'Choose New, In Progress or Resolved' });
  }
  const result = await db.prepare('UPDATE contact_messages SET status=? WHERE id=?').run(status, req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'Contact message not found' });
  res.json({ ok: true });
});

router.get('/support-escalations', async (req, res) => {
  const tickets = await db.prepare(
    `SELECT t.id,t.subject,t.category,t.status,t.booking_id,t.updated_at,
       u.name AS requester_name,u.role AS requester_role,
       (SELECT body FROM support_messages m WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1) AS latest_message
     FROM support_tickets t JOIN users u ON u.id=t.requester_id
     WHERE t.escalated=1 ORDER BY t.updated_at DESC LIMIT 100`
  ).all();
  res.json({ tickets });
});

router.get('/support-escalations/:id', async (req, res) => {
  const ticket = await db.prepare(
    `SELECT t.*,u.name AS requester_name,u.role AS requester_role
     FROM support_tickets t JOIN users u ON u.id=t.requester_id
     WHERE t.id=? AND t.escalated=1`
  ).get(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Escalated request not found' });
  const messages = await db.prepare(
    `SELECT m.id,m.body,m.created_at,u.name AS sender_name,u.role AS sender_role
     FROM support_messages m JOIN users u ON u.id=m.sender_id
     WHERE m.ticket_id=? ORDER BY m.id`
  ).all(ticket.id);
  res.json({ ticket, messages });
});

router.patch('/support-escalations/:id', async (req, res) => {
  if (!req.body || req.body.resolved !== true) {
    return res.status(400).json({ error: 'Confirm that the escalated request is resolved' });
  }
  const ticket = await db.prepare(
    'SELECT id,requester_id,status FROM support_tickets WHERE id=? AND escalated=1'
  ).get(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Escalated request not found' });
  await db.prepare(
    "UPDATE support_tickets SET status='Resolved',escalated=0,updated_at=CURRENT_TIMESTAMP WHERE id=?"
  ).run(ticket.id);
  if (ticket.status !== 'Resolved') {
    await notify(ticket.requester_id, `Support request #${ticket.id} was resolved by an administrator.`);
  }
  res.json({ ok: true });
});

router.get('/admin-users', async (req, res) => {
  const admins = await db.prepare(
    "SELECT id,name,email,phone,is_active,created_at FROM users WHERE role='admin' ORDER BY id"
  ).all();
  res.json({ admins });
});

router.post('/admin-users', async (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const phone = normalizePhone(body.phone);
  const password = String(body.password || '');
  if (name.length < 2) return res.status(400).json({ error: 'Enter the admin’s full name' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid admin email' });
  if (!phone) return res.status(400).json({ error: 'Enter a valid Kenyan phone number' });
  if (password.length < 12) return res.status(400).json({ error: 'Password must be at least 12 characters' });
  try {
    const admin = await db.prepare(
      "INSERT INTO users(name,email,phone,password_hash,role,estate) VALUES (?,?,?,?,'admin','')"
    ).run(name, email, phone, bcrypt.hashSync(password, 12));
    res.status(201).json({ id: admin.lastInsertRowid, name, email, phone, role: 'admin' });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That email or phone number is already registered' });
    throw error;
  }
});

router.get('/fundis', async (req, res) => {
  const fundis = await db.prepare(
    `SELECT u.id, u.name, u.email, u.phone, u.estate, u.is_active, p.skill, p.verified,
       p.verification_requested, p.verification_status, p.verification_note,
       (SELECT COUNT(*)::int FROM bookings b WHERE b.fundi_id = u.id) AS bookings
     FROM users u JOIN fundi_profiles p ON p.user_id = u.id WHERE u.role='fundi'
     ORDER BY p.verification_requested DESC, u.id DESC`
  ).all();
  const docs = await db.prepare('SELECT id, fundi_id, kind FROM verification_docs ORDER BY id DESC').all();
  fundis.forEach((f) => (f.docs = docs.filter((d) => d.fundi_id === f.id)));
  res.json({ fundis });
});

router.get('/support-agents', async (req, res) => {
  const agents = await db.prepare(
    `SELECT u.id, u.name, u.email, u.phone, u.is_active, u.created_at,
       COUNT(t.id)::int AS assigned_tickets
     FROM users u LEFT JOIN support_tickets t ON t.assigned_to=u.id
     WHERE u.role='support'
     GROUP BY u.id
     ORDER BY u.id DESC`
  ).all();
  res.json({ agents });
});

router.post('/support-agents', async (req, res) => {
  const { name, password } = req.body || {};
  const cleanName = String(name || '').trim();
  const email = String((req.body && req.body.email) || '').trim().toLowerCase();
  const phone = normalizePhone(req.body && req.body.phone);
  if (cleanName.length < 2) return res.status(400).json({ error: 'Enter the support agent’s full name' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid support agent email' });
  if (!phone) return res.status(400).json({ error: 'Enter a valid Kenyan phone number' });
  if (!password || password.length < 12) return res.status(400).json({ error: 'Password must be at least 12 characters' });

  try {
    const agent = await db.prepare(
      "INSERT INTO users(name,email,phone,password_hash,role,estate) VALUES (?,?,?,?,'support','')"
    ).run(cleanName, email, phone, bcrypt.hashSync(password, 12));
    res.status(201).json({ id: agent.lastInsertRowid, name: cleanName, email, phone, role: 'support' });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'That email or phone number is already registered' });
    throw error;
  }
});

router.patch('/fundis/:id/verify', async (req, res) => {
  const status = req.body && req.body.status;
  const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
  if (!['Approved', 'Rejected'].includes(status)) {
    return res.status(400).json({ error: 'Choose Approved or Rejected' });
  }
  if (status === 'Rejected' && note.length < 5) {
    return res.status(400).json({ error: 'Add a short reason when rejecting a verification request' });
  }
  const verified = status === 'Approved' ? 1 : 0;
  const r = await db.prepare(
    'UPDATE fundi_profiles SET verified=?, verification_requested=0, verification_status=?, verification_note=? WHERE user_id=?'
  ).run(verified, status, note, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Fundi not found' });
  await notify(Number(req.params.id), verified
    ? 'Congratulations, your fundi account verification was approved.'
    : `Your fundi account verification was rejected: ${note}`);
  res.json({ ok: true });
});

router.get('/docs/:id', async (req, res) => {
  const doc = await db.prepare('SELECT file FROM verification_docs WHERE id=?').get(req.params.id);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  res.sendFile(path.join(PRIVATE_DIR, doc.file));
});

module.exports = router;
