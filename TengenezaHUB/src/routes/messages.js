const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { notify } = require('../notify');

async function participantBooking(req, res) {
  const b = await db.prepare('SELECT * FROM bookings WHERE id=?').get(req.params.bookingId);
  if (!b || (b.customer_id !== req.user.id && b.fundi_id !== req.user.id)) {
    res.status(404).json({ error: 'Chat not found' });
    return null;
  }
  return b;
}

router.get('/:bookingId', auth('customer', 'fundi'), async (req, res) => {
  if (!await participantBooking(req, res)) return;
  const messages = await db.prepare(
    `SELECT m.id, m.sender_id, m.body, m.created_at, u.name AS sender_name
     FROM messages m JOIN users u ON u.id = m.sender_id
     WHERE m.booking_id=? ORDER BY m.id ASC LIMIT 300`
  ).all(req.params.bookingId);
  res.json({ messages });
});

router.post('/:bookingId', auth('customer', 'fundi'), async (req, res) => {
  const b = await participantBooking(req, res);
  if (!b) return;
  const body = String((req.body && req.body.body) || '').trim();
  if (!body) return res.status(400).json({ error: 'Type a message' });
  if (['Rejected', 'Cancelled'].includes(b.status)) return res.status(400).json({ error: 'This booking is closed' });

  await db.prepare('INSERT INTO messages(booking_id, sender_id, body) VALUES (?,?,?)').run(b.id, req.user.id, body.slice(0, 1000));
  await notify(req.user.id === b.customer_id ? b.fundi_id : b.customer_id, `New message from ${req.user.name} on booking #${b.id}`);
  res.status(201).json({ ok: true });
});

module.exports = router;
