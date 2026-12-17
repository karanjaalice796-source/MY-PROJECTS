const router = require('express').Router();
const db = require('../db');
const auth = require('../middleware/auth');
const { publicUpload, privateUpload } = require('../upload');
const { SKILLS, normalizePhone, todayEAT } = require('../util');

const BASE_SELECT = `
SELECT u.id, u.name, u.estate, p.skill, p.price, p.years_experience, p.bio, p.photo,
       p.available, p.verified, p.whatsapp,
  COALESCE((SELECT ROUND(AVG(rating),1) FROM reviews r WHERE r.fundi_id = u.id), 0) AS rating,
  (SELECT COUNT(*)::int FROM reviews r WHERE r.fundi_id = u.id) AS review_count,
  (SELECT COUNT(*)::int FROM bookings b WHERE b.fundi_id = u.id AND b.status = 'Done') AS jobs_done
FROM users u JOIN fundi_profiles p ON p.user_id = u.id
WHERE u.role = 'fundi'`;

// Words that map to a skill stem, or are ignored in free-text search
const STEMS = {
  electrician: 'electric', electricians: 'electric', plumber: 'plumb', plumbers: 'plumb',
  carpenter: 'carpent', painter: 'paint', welder: 'weld', fundi: '', fundis: '', technician: '',
  in: '', near: '', at: '', a: '', the: '', for: '', and: ''
};
const SORTS = {
  price_asc: 'price ASC',
  price_desc: 'price DESC',
  rating: 'rating DESC, review_count DESC',
  default: 'verified DESC, rating DESC, jobs_done DESC'
};

// GET /api/fundis?q=Electrician in Ruaka&skill=&estate=&sort=price_asc&minRating=4.5
router.get('/', async (req, res) => {
  const { q = '', skill = '', estate = '', sort = 'default', minRating = '' } = req.query;
  let sql = `SELECT * FROM (${BASE_SELECT}) f WHERE 1=1`;
  const params = [];

  String(q).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
    .map((t) => (Object.prototype.hasOwnProperty.call(STEMS, t) ? STEMS[t] : t))
    .filter(Boolean)
    .forEach((t) => {
      sql += ' AND (LOWER(skill) LIKE ? OR LOWER(estate) LIKE ? OR LOWER(name) LIKE ?)';
      params.push(`%${t}%`, `%${t}%`, `%${t}%`);
    });
  if (skill) { sql += ' AND skill = ?'; params.push(skill); }
  if (estate) { sql += ' AND LOWER(estate) LIKE ?'; params.push(`%${String(estate).toLowerCase()}%`); }
  if (Number(minRating) > 0) { sql += ' AND rating >= ?'; params.push(Number(minRating)); }
  sql += ' ORDER BY ' + (SORTS[sort] || SORTS.default) + ' LIMIT 100';

  res.json({ fundis: await db.prepare(sql).all(...params) });
});

// ---- Fundi's own account (declared before /:id) ----
router.get('/me/dashboard', auth('fundi'), async (req, res) => {
  const id = req.user.id;
  const today = todayEAT();
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const [bookingsToday, earningsWeek, pending, jobsDone, profile, verification] = await Promise.all([
    one("SELECT COUNT(*)::int n FROM bookings WHERE fundi_id=? AND date=? AND status NOT IN ('Rejected','Cancelled')", id, today),
    one("SELECT COALESCE(SUM(price),0)::int n FROM bookings WHERE fundi_id=? AND status='Done' AND completed_at + INTERVAL '3 hours' >= (?::date - INTERVAL '6 days')", id, today),
    one("SELECT COUNT(*)::int n FROM bookings WHERE fundi_id=? AND status='Pending'", id),
    one("SELECT COUNT(*)::int n FROM bookings WHERE fundi_id=? AND status='Done'", id),
    db.prepare(BASE_SELECT + ' AND u.id = ?').get(id),
    one('SELECT verification_requested v,verification_status,verification_note FROM fundi_profiles WHERE user_id=?', id)
  ]);
  res.json({
    bookingsToday: bookingsToday.n,
    earningsWeek: earningsWeek.n,
    pending: pending.n,
    jobsDone: jobsDone.n,
    profile,
    verificationRequested: !!verification.v,
    verificationStatus: verification.verification_status,
    verificationNote: verification.verification_note
  });
});

router.patch('/me', auth('fundi'), async (req, res) => {
  const id = req.user.id;
  const [cur, u] = await Promise.all([
    db.prepare('SELECT * FROM fundi_profiles WHERE user_id=?').get(id),
    db.prepare('SELECT * FROM users WHERE id=?').get(id)
  ]);
  const b = req.body || {};

  if (b.skill !== undefined && !SKILLS.includes(b.skill)) return res.status(400).json({ error: 'Invalid skill' });
  if (b.price !== undefined && !(Number(b.price) >= 0)) return res.status(400).json({ error: 'Invalid price' });
  if (b.years_experience !== undefined && !(Number(b.years_experience) >= 0)) return res.status(400).json({ error: 'Invalid years of experience' });
  let whatsapp = cur.whatsapp;
  if (b.whatsapp !== undefined && b.whatsapp !== '') {
    whatsapp = normalizePhone(b.whatsapp);
    if (!whatsapp) return res.status(400).json({ error: 'Invalid WhatsApp number' });
  }

  await db.transaction(async () => {
    await db.prepare(
      'UPDATE fundi_profiles SET skill=?, price=?, years_experience=?, bio=?, available=?, whatsapp=? WHERE user_id=?'
    ).run(
      b.skill ?? cur.skill,
      b.price !== undefined ? Math.round(Number(b.price)) : cur.price,
      b.years_experience !== undefined ? Math.round(Number(b.years_experience)) : cur.years_experience,
      b.bio !== undefined ? String(b.bio).slice(0, 500) : cur.bio,
      b.available !== undefined ? (b.available ? 1 : 0) : cur.available,
      whatsapp,
      id
    );
    if (b.estate !== undefined && String(b.estate).trim()) {
      await db.prepare('UPDATE users SET estate=? WHERE id=?').run(String(b.estate).trim(), id);
    }
  })();
  res.json({ ok: true, estate: b.estate ?? u.estate });
});

router.post('/me/photo', auth('fundi'), publicUpload.single('photo'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an image' });
  const path = '/uploads/' + req.file.filename;
  await db.prepare('UPDATE fundi_profiles SET photo=? WHERE user_id=?').run(path, req.user.id);
  res.json({ photo: path });
});

router.post('/me/work', auth('fundi'), publicUpload.single('photo'), async (req, res) => {
  const kind = req.body.kind;
  if (!req.file) return res.status(400).json({ error: 'Choose an image' });
  if (!['before', 'after'].includes(kind)) return res.status(400).json({ error: 'Choose before or after' });
  const path = '/uploads/' + req.file.filename;
  await db.prepare('INSERT INTO work_photos(fundi_id, kind, path, caption) VALUES (?,?,?,?)').run(
    req.user.id, kind, path, String(req.body.caption || '').slice(0, 120)
  );
  res.status(201).json({ path });
});

// Verification request: ID + certificate go to a private folder only admins can open
router.post(
  '/me/verification',
  auth('fundi'),
  privateUpload.fields([{ name: 'id_doc', maxCount: 1 }, { name: 'certificate', maxCount: 1 }]),
  async (req, res) => {
    const idDoc = req.files && req.files.id_doc && req.files.id_doc[0];
    const cert = req.files && req.files.certificate && req.files.certificate[0];
    if (!idDoc || !cert) return res.status(400).json({ error: 'Upload both your ID and a certificate' });
    await db.transaction(async () => {
      await db.prepare('INSERT INTO verification_docs(fundi_id, kind, file) VALUES (?,?,?)').run(req.user.id, 'id', idDoc.filename);
      await db.prepare('INSERT INTO verification_docs(fundi_id, kind, file) VALUES (?,?,?)').run(req.user.id, 'certificate', cert.filename);
      await db.prepare(
        "UPDATE fundi_profiles SET verification_requested=1,verified=0,verification_status='Pending',verification_note='' WHERE user_id=?"
      ).run(req.user.id);
    })();
    res.json({ ok: true });
  }
);

// ---- Public profile ----
router.get('/:id', async (req, res) => {
  const fundi = await db.prepare(BASE_SELECT + ' AND u.id = ?').get(req.params.id);
  if (!fundi) return res.status(404).json({ error: 'Fundi not found' });
  const [reviews, photos] = await Promise.all([db.prepare(
    `SELECT r.rating, r.comment, r.created_at, u.name AS customer_name
     FROM reviews r JOIN users u ON u.id = r.customer_id
     WHERE r.fundi_id = ? ORDER BY r.id DESC LIMIT 50`
  ).all(fundi.id), db.prepare(
    'SELECT id, kind, path, caption FROM work_photos WHERE fundi_id=? ORDER BY id DESC LIMIT 40'
  ).all(fundi.id)]);
  res.json({ fundi, reviews, photos });
});

module.exports = router;
