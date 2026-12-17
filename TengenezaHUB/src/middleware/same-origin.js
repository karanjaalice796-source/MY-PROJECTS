const unsafeMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function sameOrigin(req, res, next) {
  if (!unsafeMethods.has(req.method)) return next();

  const origin = req.get('origin');
  if (!origin && req.get('sec-fetch-site') !== 'cross-site') return next();
  if (!origin) return res.status(403).json({ error: 'Cross-site requests are not allowed' });

  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return res.status(403).json({ error: 'Invalid request origin' });
  }

  const expectedOrigin = `${req.protocol}://${req.get('host')}`;
  if (originUrl.origin !== expectedOrigin) {
    return res.status(403).json({ error: 'Cross-origin requests are not allowed' });
  }
  next();
}

module.exports = sameOrigin;
