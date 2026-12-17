function demoPaymentsOnly(req, res, next) {
  if (process.env.NODE_ENV === 'production') {
    return res.status(503).json({ error: 'Demo payments are disabled in production. M-Pesa verification is not configured.' });
  }
  next();
}

module.exports = demoPaymentsOnly;
