const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { notify } = require('../notify');
const { todayEAT } = require('../util');

// Who may move a booking to which status
const FUNDI_FLOW = { Pending: ['Accepted', 'Rejected'], Accepted: ['In Progress'], 'In Progress': ['Done'] };
const CUSTOMER_FLOW = { Pending: ['Cancelled'], Accepted: ['Cancelled'] };

router.post('/', auth('customer'), async (req, res) => {
  const { fundi_id, date, time, problem } = req.body || {};
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return res.status(400).json({ error: 'Pick a valid date' });
  if (date < todayEAT()) return res.status(400).json({ error: 'The date cannot be in the past' });
  if (!/^\d{2}:\d{2}$/.test(time || '')) return res.status(400).json({ error: 'Pick a valid time' });
  if (!problem || problem.trim().length < 5) return res.status(400).json({ error: 'Describe the problem (at least 5 characters)' });

  const fundi = await db
    .prepare("SELECT u.id, u.name, p.price FROM users u JOIN fundi_profiles p ON p.user_id=u.id WHERE u.id=? AND u.role='fundi'")
    .get(fundi_id);
  if (!fundi) return res.status(404).json({ error: 'Fundi not found' });

  const r = await db
    .prepare('INSERT INTO bookings(customer_id, fundi_id, date, time, problem, price) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, fundi.id, date, time, problem.trim().slice(0, 500), fundi.price);
  await notify(fundi.id, `New booking from ${req.user.name} for ${date} at ${time}: "${problem.trim().slice(0, 60)}"`);
  res.status(201).json({ id: r.lastInsertRowid });
});

router.get('/mine', auth('customer', 'fundi'), async (req, res) => {
  const bookings = await db.prepare(
    `SELECT b.*, cu.name AS customer_name, fu.name AS fundi_name, fp.skill,
       (SELECT status FROM payments p WHERE p.booking_id = b.id ORDER BY p.id DESC LIMIT 1) AS payment_status,
       EXISTS(SELECT 1 FROM reviews r WHERE r.booking_id = b.id) AS reviewed
     FROM bookings b
     JOIN users cu ON cu.id = b.customer_id
     JOIN users fu ON fu.id = b.fundi_id
     JOIN fundi_profiles fp ON fp.user_id = b.fundi_id
     WHERE b.customer_id = ? OR b.fundi_id = ?
     ORDER BY b.date DESC, b.time DESC`
  ).all(req.user.id, req.user.id);
  res.json({ bookings });
});

router.patch('/:id/status', auth('customer', 'fundi'), async (req, res) => {
  const booking = await db.prepare('SELECT * FROM bookings WHERE id=?').get(req.params.id);
  const to = req.body && req.body.status;
  if (!booking) return res.status(404).json({ error: 'Booking not found' });

  const isFundi = req.user.role === 'fundi' && booking.fundi_id === req.user.id;
  const isCustomer = req.user.role === 'customer' && booking.customer_id === req.user.id;
  if (!isFundi && !isCustomer) return res.status(403).json({ error: 'Not your booking' });

  const allowed = (isFundi ? FUNDI_FLOW : CUSTOMER_FLOW)[booking.status] || [];
  if (!allowed.includes(to)) {
    return res.status(400).json({ error: `You cannot change a "${booking.status}" booking to "${to}"` });
  }

  await db.prepare(
    "UPDATE bookings SET status=?, completed_at = CASE WHEN ?='Done' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id=?"
  ).run(to, to, booking.id);

  const labels = { Accepted: 'accepted', Rejected: 'declined', 'In Progress': 'started work on', Done: 'completed', Cancelled: 'cancelled' };
  const other = isFundi ? booking.customer_id : booking.fundi_id;
  await notify(other, `${req.user.name} ${labels[to]} booking #${booking.id}${to === 'Done' ? '. You can now leave a review.' : ''}`);
  res.json({ ok: true, status: to });
});

module.exports = router;
