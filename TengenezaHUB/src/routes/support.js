const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { notify } = require('../notify');

const TICKET_STATUSES = ['Open', 'In Progress', 'Resolved'];
const TICKET_CATEGORIES = ['Account', 'Booking dispute', 'Payment issue', 'Cancellation/refund', 'Other'];

async function getTicket(ticketId) {
  return db.prepare(
    `SELECT t.*, u.name AS requester_name, u.role AS requester_role
     FROM support_tickets t JOIN users u ON u.id = t.requester_id
     WHERE t.id = ?`
  ).get(ticketId);
}

router.post('/tickets', auth('customer', 'fundi'), async (req, res) => {
  const { subject, message, booking_id } = req.body || {};
  const category = String((req.body && req.body.category) || 'Other');
  const title = String(subject || '').trim();
  const body = String(message || '').trim();
  if (title.length < 4 || title.length > 120) {
    return res.status(400).json({ error: 'Subject must be between 4 and 120 characters' });
  }
  if (body.length < 5 || body.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 5 and 2000 characters' });
  }
  if (!TICKET_CATEGORIES.includes(category)) return res.status(400).json({ error: 'Choose a valid support category' });

  let bookingId = null;
  if (booking_id !== undefined && booking_id !== '') {
    bookingId = Number(booking_id);
    if (!Number.isInteger(bookingId) || bookingId < 1) {
      return res.status(400).json({ error: 'Invalid booking reference' });
    }
    const booking = await db.prepare(
      'SELECT id FROM bookings WHERE id=? AND (customer_id=? OR fundi_id=?)'
    ).get(bookingId, req.user.id, req.user.id);
    if (!booking) return res.status(400).json({ error: 'That booking is not linked to your account' });
  }

  const ticketId = await db.transaction(async () => {
    const ticket = await db.prepare(
      'INSERT INTO support_tickets(requester_id, booking_id, subject, category) VALUES (?,?,?,?)'
    ).run(req.user.id, bookingId, title, category);
    await db.prepare(
      'INSERT INTO support_messages(ticket_id, sender_id, body) VALUES (?,?,?)'
    ).run(ticket.lastInsertRowid, req.user.id, body);
    return ticket.lastInsertRowid;
  })();

  const agents = await db.prepare("SELECT id FROM users WHERE role='support'").all();
  await Promise.all(agents.map((agent) => notify(agent.id, `New support request #${ticketId}: ${title}`)));
  res.status(201).json({ id: ticketId });
});

router.get('/tickets/mine', auth('customer', 'fundi'), async (req, res) => {
  const tickets = await db.prepare(
    `SELECT t.id,t.booking_id,t.subject,t.category,t.status,t.escalated,t.created_at,t.updated_at,
       (SELECT body FROM support_messages m WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1) AS latest_message,
       (SELECT COUNT(*)::int FROM support_messages m WHERE m.ticket_id=t.id) AS message_count
     FROM support_tickets t
     WHERE t.requester_id=?
     ORDER BY t.updated_at DESC, t.id DESC`
  ).all(req.user.id);
  res.json({ tickets });
});

router.get('/tickets', auth('support'), async (req, res) => {
  const requestedStatus = String(req.query.status || '');
  if (requestedStatus && requestedStatus !== 'all' && !TICKET_STATUSES.includes(requestedStatus)) {
    return res.status(400).json({ error: 'Invalid ticket status' });
  }
  const where = requestedStatus && requestedStatus !== 'all' ? 'WHERE t.status=?' : '';
  const params = where ? [requestedStatus] : [];
  const tickets = await db.prepare(
    `SELECT t.id,t.booking_id,t.subject,t.category,t.status,t.escalated,t.assigned_to,t.created_at,t.updated_at,
       u.name AS requester_name, u.role AS requester_role,
       (SELECT body FROM support_messages m WHERE m.ticket_id=t.id ORDER BY m.id DESC LIMIT 1) AS latest_message,
       (SELECT COUNT(*)::int FROM support_messages m WHERE m.ticket_id=t.id) AS message_count
     FROM support_tickets t JOIN users u ON u.id=t.requester_id
     ${where}
     ORDER BY CASE t.status WHEN 'Open' THEN 0 WHEN 'In Progress' THEN 1 ELSE 2 END,
       t.updated_at DESC, t.id DESC`
  ).all(...params);
  res.json({ tickets });
});

router.get('/tickets/:id', auth('customer', 'fundi', 'support'), async (req, res) => {
  const ticket = await getTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Support request not found' });
  const isSupport = req.user.role === 'support';
  if (!isSupport && ticket.requester_id !== req.user.id) {
    return res.status(403).json({ error: 'This support request belongs to another account' });
  }
  const messages = await db.prepare(
    `SELECT m.id, m.sender_id, m.body, m.created_at, u.name AS sender_name, u.role AS sender_role
     FROM support_messages m JOIN users u ON u.id=m.sender_id
     WHERE m.ticket_id=? ORDER BY m.id`
  ).all(ticket.id);
  res.json({ ticket, messages });
});

router.post('/tickets/:id/messages', auth('customer', 'fundi', 'support'), async (req, res) => {
  const ticket = await getTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Support request not found' });
  const isSupport = req.user.role === 'support';
  if (!isSupport && ticket.requester_id !== req.user.id) {
    return res.status(403).json({ error: 'This support request belongs to another account' });
  }
  if (ticket.status === 'Resolved') {
    return res.status(400).json({ error: 'This support request is resolved. Open a new request if you still need help.' });
  }
  const body = String((req.body && req.body.message) || '').trim();
  if (!body || body.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 1 and 2000 characters' });
  }

  await db.transaction(async () => {
    await db.prepare('INSERT INTO support_messages(ticket_id, sender_id, body) VALUES (?,?,?)')
      .run(ticket.id, req.user.id, body);
    if (isSupport) {
      await db.prepare(
        `UPDATE support_tickets SET assigned_to=COALESCE(assigned_to,?),
         status=CASE WHEN status='Open' THEN 'In Progress' ELSE status END,
         updated_at=CURRENT_TIMESTAMP WHERE id=?`
      ).run(req.user.id, ticket.id);
    } else {
      await db.prepare('UPDATE support_tickets SET updated_at=CURRENT_TIMESTAMP WHERE id=?').run(ticket.id);
    }
  })();

  if (isSupport) {
    await notify(ticket.requester_id, `Support replied to request #${ticket.id}.`);
  } else if (ticket.assigned_to) {
    await notify(ticket.assigned_to, `New reply on support request #${ticket.id}.`);
  } else {
    const agents = await db.prepare("SELECT id FROM users WHERE role='support'").all();
    await Promise.all(agents.map((agent) => notify(agent.id, `New reply on support request #${ticket.id}.`)));
  }
  res.status(201).json({ ok: true });
});

router.patch('/tickets/:id/status', auth('support'), async (req, res) => {
  const status = req.body && req.body.status;
  if (!TICKET_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'Choose Open, In Progress or Resolved' });
  }
  const ticket = await getTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Support request not found' });
  await db.prepare(
    'UPDATE support_tickets SET status=?, assigned_to=COALESCE(assigned_to,?), updated_at=CURRENT_TIMESTAMP WHERE id=?'
  ).run(status, req.user.id, ticket.id);
  if (status === 'Resolved') await notify(ticket.requester_id, `Support request #${ticket.id} was marked resolved.`);
  res.json({ ok: true, status });
});

router.patch('/tickets/:id/escalation', auth('support'), async (req, res) => {
  const escalated = req.body && req.body.escalated;
  if (typeof escalated !== 'boolean') return res.status(400).json({ error: 'Choose whether to escalate this request' });
  const ticket = await getTicket(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Support request not found' });
  await db.prepare('UPDATE support_tickets SET escalated=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
    .run(escalated ? 1 : 0, ticket.id);
  if (escalated) {
    const admins = await db.prepare("SELECT id FROM users WHERE role='admin' AND is_active=1").all();
    await Promise.all(admins.map((admin) => notify(admin.id, `Support escalated request #${ticket.id}: ${ticket.subject}`)));
  }
  res.json({ ok: true, escalated });
});

module.exports = router;
