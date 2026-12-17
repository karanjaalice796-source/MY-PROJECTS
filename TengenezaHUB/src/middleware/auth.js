const jwt = require('jsonwebtoken');
const db = require('../db');

function getSessionCookie(req) {
  const cookies = String(req.headers.cookie || '').split(';');
  const session = cookies.map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith('th_session='));
  if (!session) return null;
  try {
    return decodeURIComponent(session.slice('th_session='.length));
  } catch {
    return null;
  }
}

// auth() = any logged-in user; auth('fundi','admin') = only those roles
function auth(...roles) {
  return async (req, res, next) => {
    const header = req.headers.authorization || '';
    const bearerToken = header.startsWith('Bearer ') ? header.slice(7) : null;
    const token = bearerToken || getSessionCookie(req);
    if (!token) return res.status(401).json({ error: 'Please log in' });
    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ error: 'Session expired, please log in again' });
    }
    const user = await db.prepare('SELECT id,name,role,is_active,token_version FROM users WHERE id=?').get(payload.id);
    if (!user || !user.is_active || (payload.tokenVersion || 0) !== user.token_version) {
      return res.status(401).json({ error: 'Session expired, please log in again' });
    }
    if (roles.length && !roles.includes(user.role)) {
      return res.status(403).json({ error: 'You are not allowed to do that' });
    }
    req.user = { ...payload, id: user.id, name: user.name, role: user.role };
    next();
  };
}

module.exports = auth;
