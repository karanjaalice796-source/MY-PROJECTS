const assert = require('node:assert/strict');
const { test } = require('node:test');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('../src/db');
const sameOrigin = require('../src/middleware/same-origin');
const demoPaymentsOnly = require('../src/middleware/demo-payments');
const authRouter = require('../src/routes/auth');
const bookingsRouter = require('../src/routes/bookings');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
    cookie(name, value, options) { this.sessionCookie = { name, value, options }; return this; }
  };
}

function routeHandler(path) {
  const layer = authRouter.stack.find((item) => item.route && item.route.path === path);
  return layer.route.stack[0].handle;
}

function bookingStatusHandler() {
  const layer = bookingsRouter.stack.find((item) => item.route && item.route.path === '/:id/status');
  return layer.route.stack[1].handle;
}

function request(method, headers = {}) {
  return {
    method,
    protocol: 'http',
    get(name) { return headers[name.toLowerCase()]; }
  };
}

test('same-origin middleware allows same-origin writes and rejects cross-origin writes', () => {
  let continued = false;
  const res = response();
  sameOrigin(request('POST', {
    origin: 'http://localhost:5000',
    host: 'localhost:5000'
  }), res, () => { continued = true; });
  assert.equal(continued, true);

  continued = false;
  const blocked = response();
  sameOrigin(request('POST', {
    origin: 'https://attacker.example',
    host: 'localhost:5000'
  }), blocked, () => { continued = true; });
  assert.equal(continued, false);
  assert.equal(blocked.statusCode, 403);
});

test('auth middleware accepts an HttpOnly session cookie for the correct role', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originalPrepare = db.prepare;
  process.env.JWT_SECRET = 'test-session-secret';
  db.prepare = () => ({
    get: async () => ({
      id: 42, name: 'Test Customer', role: 'customer', is_active: 1, token_version: 0
    })
  });

  try {
    const auth = require('../src/middleware/auth');
    const token = jwt.sign({ id: 42, tokenVersion: 0 }, process.env.JWT_SECRET);
    const req = request('GET', { host: 'localhost:5000' });
    req.headers = { cookie: `other=value; th_session=${encodeURIComponent(token)}` };
    const res = response();
    let continued = false;

    await auth('customer')(req, res, () => { continued = true; });
    assert.equal(continued, true);
    assert.equal(req.user.id, 42);
    assert.equal(req.user.role, 'customer');
  } finally {
    db.prepare = originalPrepare;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test('login returns a session cookie instead of a browser-readable token', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originalPrepare = db.prepare;
  const user = {
    id: 43, name: 'Test Customer', email: 'person@example.test', phone: '254712345678',
    role: 'customer', estate: 'Ruaka', is_active: 1, token_version: 0,
    password_hash: bcrypt.hashSync('valid-password', 4)
  };
  process.env.JWT_SECRET = 'test-session-secret';
  db.prepare = () => ({ get: async () => user });

  try {
    const res = response();
    await routeHandler('/login')({
      body: { identifier: user.email, password: 'valid-password' }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.user.id, user.id);
    assert.equal(Object.hasOwn(res.body, 'token'), false);
    assert.equal(res.sessionCookie.name, 'th_session');
    assert.equal(res.sessionCookie.options.httpOnly, true);
    assert.equal(res.sessionCookie.options.sameSite, 'lax');
    assert.equal(jwt.verify(res.sessionCookie.value, process.env.JWT_SECRET).id, user.id);
  } finally {
    db.prepare = originalPrepare;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test('public registration hashes the password and refuses privileged roles', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const originalPrepare = db.prepare;
  const originalTransaction = db.transaction;
  process.env.JWT_SECRET = 'test-session-secret';
  let insertedUser;
  db.transaction = (callback) => () => callback();
  db.prepare = (sql) => {
    if (sql.startsWith('INSERT INTO users')) {
      return {
        run: async (...values) => {
          insertedUser = {
            id: 64, name: values[0], email: values[1], phone: values[2],
            password_hash: values[3], role: values[4], estate: values[5],
            is_active: 1, token_version: 0
          };
          return { lastInsertRowid: insertedUser.id };
        }
      };
    }
    if (sql.startsWith('SELECT * FROM users')) return { get: async () => insertedUser };
    throw new Error(`Unexpected query in registration test: ${sql}`);
  };

  try {
    const res = response();
    await routeHandler('/register')({
      body: {
        name: 'Test Customer', email: 'person@example.test', phone: '0712345678',
        password: 'valid-password', confirm_password: 'valid-password', role: 'customer'
      }
    }, res);

    assert.equal(res.statusCode, 201);
    assert.equal(bcrypt.compareSync('valid-password', insertedUser.password_hash), true);
    assert.equal(res.sessionCookie.options.httpOnly, true);

    const forbidden = response();
    await routeHandler('/register')({
      body: {
        name: 'Privileged User', email: 'admin@example.test', phone: '0712345679',
        password: 'valid-password', confirm_password: 'valid-password', role: 'admin'
      }
    }, forbidden);
    assert.equal(forbidden.statusCode, 400);
    assert.equal(forbidden.sessionCookie, undefined);
  } finally {
    db.prepare = originalPrepare;
    db.transaction = originalTransaction;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test('booking status transitions enforce participant role and allowed flow', async () => {
  const originalPrepare = db.prepare;
  const booking = { id: 8, customer_id: 21, fundi_id: 34, status: 'Pending' };
  let updates = 0;
  db.prepare = (sql) => {
    if (sql.startsWith('SELECT * FROM bookings')) return { get: async () => booking };
    if (sql.startsWith('UPDATE bookings')) return { run: async () => { updates += 1; } };
    if (sql.startsWith('INSERT INTO notifications')) return { run: async () => ({}) };
    throw new Error(`Unexpected query in booking test: ${sql}`);
  };

  try {
    const handler = bookingStatusHandler();
    const accepted = response();
    await handler({
      params: { id: '8' }, body: { status: 'Accepted' },
      user: { id: 34, role: 'fundi', name: 'Test Fundi' }
    }, accepted);
    assert.equal(accepted.statusCode, 200);
    assert.equal(accepted.body.status, 'Accepted');
    assert.equal(updates, 1);

    const illegal = response();
    await handler({
      params: { id: '8' }, body: { status: 'Done' },
      user: { id: 34, role: 'fundi', name: 'Test Fundi' }
    }, illegal);
    assert.equal(illegal.statusCode, 400);
    assert.equal(updates, 1);

    const wrongParticipant = response();
    await handler({
      params: { id: '8' }, body: { status: 'Cancelled' },
      user: { id: 99, role: 'customer', name: 'Other Customer' }
    }, wrongParticipant);
    assert.equal(wrongParticipant.statusCode, 403);
    assert.equal(updates, 1);
  } finally {
    db.prepare = originalPrepare;
  }
});

test('demo payment guard refuses to mark simulated payments in production', () => {
  const previousEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    const res = response();
    let continued = false;
    demoPaymentsOnly({}, res, () => { continued = true; });
    assert.equal(continued, false);
    assert.equal(res.statusCode, 503);
  } finally {
    if (previousEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousEnvironment;
  }
});
