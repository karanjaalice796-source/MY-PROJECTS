require('dotenv').config();
require('express-async-errors');
const express = require('express');
const path = require('path');
const db = require('./src/db');
const helmet = require('helmet');
const { rateLimit } = require('express-rate-limit');

if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('JWT_SECRET must be set in production.');
    process.exit(1);
  }
  process.env.JWT_SECRET = 'dev-secret-change-me';
  console.warn('! JWT_SECRET not set, using an insecure development secret.');
}

const { UPLOAD_DIR } = require('./src/upload');

const app = express();
if (process.env.TRUST_PROXY) {
  const trustProxy = Number(process.env.TRUST_PROXY);
  if (!Number.isInteger(trustProxy) || trustProxy < 0) {
    throw new Error('TRUST_PROXY must be a non-negative number of trusted proxy hops.');
  }
  app.set('trust proxy', trustProxy);
}
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      frameAncestors: ["'self'"],
      formAction: ["'self'"]
    }
  }
}));
app.use(express.json({ limit: '100kb' }));
app.use('/api', require('./src/middleware/same-origin'));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(path.join(__dirname, 'public')));

const limiter = (windowMs, limit, error) => rateLimit({
  windowMs,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error }
});
app.post('/api/auth/login', limiter(15 * 60 * 1000, 10, 'Too many login attempts. Try again in 15 minutes.'));
app.post('/api/auth/register', limiter(60 * 60 * 1000, 10, 'Too many registration attempts. Try again later.'));
app.post('/api/auth/password-reset/request', limiter(60 * 60 * 1000, 5, 'Too many reset requests. Try again later.'));
app.post('/api/contact', limiter(60 * 60 * 1000, 5, 'Too many messages. Try again later.'));

app.use('/api/auth', require('./src/routes/auth'));
app.use('/api/fundis', require('./src/routes/fundis'));
app.use('/api/bookings', require('./src/routes/bookings'));
app.use('/api/reviews', require('./src/routes/reviews'));
app.use('/api/payments', require('./src/routes/payments'));
app.use('/api/messages', require('./src/routes/messages'));
app.use('/api/support', require('./src/routes/support'));
app.use('/api/notifications', require('./src/routes/notifications'));
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api', require('./src/routes/contact'));
app.use('/api', require('./src/routes/extras'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use((err, req, res, next) => {
  const status = err.status || (err.name === 'MulterError' ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? 'Server error' : err.message });
});

const PORT = process.env.PORT || 5000;
async function start() {
  await db.init();
  app.listen(PORT, () => console.log(`TengenezaHUB running on http://localhost:${PORT}`));
}

start().catch(async (error) => {
  console.error('Could not start TengenezaHUB:', error.message);
  await db.close();
  process.exitCode = 1;
});
