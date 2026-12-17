const router = require('express').Router();
const crypto = require('crypto');
const db = require('../db');
const auth = require('../middleware/auth');
const demoPaymentsOnly = require('../middleware/demo-payments');
const { notify } = require('../notify');

// SIMULATION of an M-Pesa deposit. No money moves.
// To go live, replace /initiate with a Daraja STK Push and /confirm with the Daraja callback.
const amount = () => Number(process.env.DEPOSIT_AMOUNT) || 500;
const till = () => process.env.TILL_NUMBER || '123456';

router.post('/initiate', auth('customer'), demoPaymentsOnly, async (req, res) => {
  const booking = await db.prepare('SELECT * FROM bookings WHERE id=? AND customer_id=?').get(req.body && req.body.booking_id, req.user.id);
  if (!booking) return res.status(404).json({ error: 'Booking not found' });
  if (['Rejected', 'Cancelled', 'Pending'].includes(booking.status)) {
    return res.status(400).json({ error: 'You can pay the deposit once the fundi has accepted' });
  }
  if (await db.prepare("SELECT 1 FROM payments WHERE booking_id=? AND status='Paid'").get(booking.id)) {
    return res.status(409).json({ error: 'Deposit already paid' });
  }
  let payment = await db.prepare("SELECT * FROM payments WHERE booking_id=? AND status='Pending'").get(booking.id);
  if (!payment) {
    const r = await db.prepare('INSERT INTO payments(booking_id, amount, till) VALUES (?,?,?)').run(booking.id, amount(), till());
    payment = await db.prepare('SELECT * FROM payments WHERE id=?').get(r.lastInsertRowid);
  }
  res.json({
    payment,
    instructions: 'Demo only. Do not send money: this app does not initiate or verify M-Pesa transactions.'
  });
});

router.post('/:id/confirm', auth('customer'), demoPaymentsOnly, async (req, res) => {
  const payment = await db.prepare(
    `SELECT p.*, b.fundi_id FROM payments p JOIN bookings b ON b.id = p.booking_id
     WHERE p.id=? AND b.customer_id=?`
  ).get(req.params.id, req.user.id);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  if (payment.status === 'Paid') return res.status(409).json({ error: 'Already confirmed' });

  const reference = 'SIM' + crypto.randomBytes(4).toString('hex').toUpperCase();
  await db.prepare("UPDATE payments SET status='Paid', reference=? WHERE id=?").run(reference, payment.id);
  await notify(payment.fundi_id, `Deposit of Ksh ${payment.amount} received for booking #${payment.booking_id} (ref ${reference}).`);
  res.json({ ok: true, reference });
});

module.exports = router;
