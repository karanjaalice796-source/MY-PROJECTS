const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { notify } = require('../notify');

router.post('/', auth('customer'), async (req, res) => {
  const { booking_id, rating, comment = '' } = req.body || {};
  const r = Math.round(Number(rating));
  if (!(r >= 1 && r <= 5)) return res.status(400).json({ error: 'Rating must be 1 to 5 stars' });

  const booking = await db.prepare('SELECT * FROM bookings WHERE id=? AND customer_id=?').get(booking_id, req.user.id);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (booking.status !== 'Done') return res.status(400).json({ error: 'You can review a job once it is done' });
  if (await db.prepare('SELECT 1 FROM reviews WHERE booking_id=?').get(booking.id)) {
    return res.status(409).json({ error: 'You already reviewed this job' });
  }

  await db.prepare('INSERT INTO reviews(booking_id, customer_id, fundi_id, rating, comment) VALUES (?,?,?,?,?)').run(
    booking.id, req.user.id, booking.fundi_id, r, String(comment).trim().slice(0, 500)
  );
  await notify(booking.fundi_id, `${req.user.name} left you a ${r}-star review.`);
  res.status(201).json({ ok: true });
});

module.exports = router;
