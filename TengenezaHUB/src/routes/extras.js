const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { notify, sendSms } = require('../notify');
const { SKILLS, ESTATES, todayEAT, nowEAT } = require('../util');

router.get('/meta', (req, res) => res.json({ skills: SKILLS, estates: ESTATES }));

// ---- Price estimator (rule based, KSh) ----
const RULES = [
  { words: ['cctv', 'camera'], label: 'CCTV camera', min: 4500, max: 6250, perUnit: true },
  { words: ['socket'], label: 'socket', min: 800, max: 1500, perUnit: true },
  { words: ['switch'], label: 'switch', min: 500, max: 1000, perUnit: true },
  { words: ['bulb', 'light', 'lighting'], label: 'light point', min: 700, max: 1500, perUnit: true },
  { words: ['tap', 'faucet'], label: 'tap', min: 1000, max: 2000, perUnit: true },
  { words: ['toilet'], label: 'toilet', min: 2500, max: 6000, perUnit: true },
  { words: ['shower', 'heater'], label: 'shower / water heater', min: 3500, max: 8000, perUnit: true },
  { words: ['leak', 'pipe', 'burst'], label: 'pipe repair', min: 1500, max: 4000, perUnit: false },
  { words: ['wiring', 'rewire'], label: 'house wiring', min: 8000, max: 25000, perUnit: false },
  { words: ['door', 'lock'], label: 'door / lock', min: 1500, max: 5000, perUnit: true },
  { words: ['paint'], label: 'room painting', min: 6000, max: 15000, perUnit: true }
];

router.post('/estimate', (req, res) => {
  const text = String((req.body && req.body.description) || '').toLowerCase();
  if (text.trim().length < 3) return res.status(400).json({ error: 'Describe the job, e.g. "Install 4 CCTV cameras"' });
  const rule = RULES.find((r) => r.words.some((w) => text.includes(w)));
  if (!rule) {
    return res.json({ matched: false, message: 'We could not estimate that job. Book a fundi and agree on a quote.' });
  }
  const qty = Math.min(Math.max(parseInt((text.match(/\d+/) || [1])[0], 10) || 1, 1), 50);
  const n = rule.perUnit ? qty : 1;
  res.json({
    matched: true,
    job: rule.perUnit && n > 1 ? `${n} x ${rule.label}` : rule.label,
    min: rule.min * n,
    max: rule.max * n,
    note: 'Estimate only. Final price depends on materials and the fundi.'
  });
});

// ---- SOS: nearest available fundi (same estate first), books them and sends an SMS ----
router.post('/sos', auth('customer'), async (req, res) => {
  const { skill, problem } = req.body || {};
  if (!SKILLS.includes(skill)) return res.status(400).json({ error: 'Choose the type of emergency' });
  const me = await db.prepare('SELECT estate FROM users WHERE id=?').get(req.user.id);
  const estate = String((req.body && req.body.estate) || me.estate || '').trim();

  const fundi = await db.prepare(
    `SELECT u.id, u.name, u.estate, p.price, p.whatsapp
     FROM users u JOIN fundi_profiles p ON p.user_id = u.id
     WHERE u.role='fundi' AND p.skill=? AND p.available=1
     ORDER BY (LOWER(u.estate) = LOWER(?)) DESC, p.verified DESC,
       COALESCE((SELECT AVG(rating) FROM reviews r WHERE r.fundi_id = u.id), 0) DESC
     LIMIT 1`
  ).get(skill, estate);
  if (!fundi) return res.status(404).json({ error: `No ${skill} fundi is available right now. Try again shortly.` });

  const text = `EMERGENCY: ${String(problem || skill + ' emergency').trim().slice(0, 200)}`;
  const r = await db.prepare('INSERT INTO bookings(customer_id, fundi_id, date, time, problem, price) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, fundi.id, todayEAT(), nowEAT(), text, fundi.price);
  await notify(fundi.id, `SOS from ${req.user.name}${estate ? ' (' + estate + ')' : ''}: ${text}`);
  const sms = await sendSms(fundi.whatsapp, `TengenezaHUB SOS: ${req.user.name} needs a ${skill} fundi now${estate ? ' in ' + estate : ''}. ${text}. Open the app to accept.`);

  res.status(201).json({
    bookingId: r.lastInsertRowid,
    fundi: { name: fundi.name, estate: fundi.estate, sameEstate: (fundi.estate || '').toLowerCase() === estate.toLowerCase() },
    smsSimulated: !!sms.simulated
  });
});

module.exports = router;
