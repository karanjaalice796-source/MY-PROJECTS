const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');

router.get('/', auth(), async (req, res) => {
  const notifications = await db.prepare('SELECT id, message, is_read, created_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 30').all(req.user.id);
  const unread = (await db.prepare('SELECT COUNT(*)::int n FROM notifications WHERE user_id=? AND is_read=0').get(req.user.id)).n;
  res.json({ notifications, unread });
});

router.post('/read', auth(), async (req, res) => {
  await db.prepare('UPDATE notifications SET is_read=1 WHERE user_id=?').run(req.user.id);
  res.json({ ok: true });
});

module.exports = router;
