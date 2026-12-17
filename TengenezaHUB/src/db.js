const { AsyncLocalStorage } = require('async_hooks');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { normalizePhone } = require('./util');

const database = process.env.PGDATABASE || 'TengenezaHUB';
const connectionOptions = {
  host: process.env.PGHOST || '127.0.0.1',
  port: Number(process.env.PGPORT) || 5432,
  user: process.env.PGUSER || 'postgres',
  password: process.env.PGPASSWORD || undefined,
  ssl: process.env.PGSSL === 'true'
    ? { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' }
    : undefined
};
const transactions = new AsyncLocalStorage();
let pool;

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer','fundi','admin','support')),
  estate TEXT DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS fundi_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  skill TEXT NOT NULL,
  price INTEGER NOT NULL DEFAULT 1000,
  years_experience INTEGER NOT NULL DEFAULT 0,
  bio TEXT DEFAULT '',
  photo TEXT,
  available INTEGER NOT NULL DEFAULT 1,
  verified INTEGER NOT NULL DEFAULT 0,
  verification_requested INTEGER NOT NULL DEFAULT 0,
  verification_status TEXT NOT NULL DEFAULT 'Not submitted'
    CHECK (verification_status IN ('Not submitted','Pending','Approved','Rejected')),
  verification_note TEXT DEFAULT '',
  whatsapp TEXT
);
CREATE TABLE IF NOT EXISTS bookings (
  id SERIAL PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES users(id),
  fundi_id INTEGER NOT NULL REFERENCES users(id),
  date DATE NOT NULL,
  time TIME NOT NULL,
  problem TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending','Accepted','In Progress','Done','Rejected','Cancelled')),
  price INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS reviews (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL UNIQUE REFERENCES bookings(id),
  customer_id INTEGER NOT NULL REFERENCES users(id),
  fundi_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  amount INTEGER NOT NULL,
  till TEXT NOT NULL,
  reference TEXT,
  status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Paid')),
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS messages (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  sender_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS work_photos (
  id SERIAL PRIMARY KEY,
  fundi_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('before','after')),
  path TEXT NOT NULL,
  caption TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS verification_docs (
  id SERIAL PRIMARY KEY,
  fundi_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('id','certificate')),
  file TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS support_tickets (
  id SERIAL PRIMARY KEY,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'General',
  escalated INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Open'
    CHECK (status IN ('Open','In Progress','Resolved')),
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS support_messages (
  id SERIAL PRIMARY KEY,
  ticket_id INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS contact_messages (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'New' CHECK (status IN ('New','In Progress','Resolved')),
  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS website_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_bookings_fundi ON bookings(fundi_id);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);
CREATE INDEX IF NOT EXISTS idx_messages_booking ON messages(booking_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_messages_ticket ON support_messages(ticket_id, id);
CREATE INDEX IF NOT EXISTS idx_password_reset_user_created ON password_reset_tokens(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_contact_messages_status ON contact_messages(status, created_at DESC);
`;

function quoteIdentifier(identifier) {
  return '"' + identifier.replace(/"/g, '""') + '"';
}

async function ensureDatabase() {
  const adminPool = new Pool({
    ...connectionOptions,
    database: process.env.PGADMIN_DATABASE || 'postgres'
  });
  try {
    const result = await adminPool.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (!result.rowCount) {
      try {
        await adminPool.query(`CREATE DATABASE ${quoteIdentifier(database)}`);
        console.log(`Created PostgreSQL database "${database}".`);
      } catch (error) {
        if (error.code !== '42P04') throw error;
      }
    }
  } finally {
    await adminPool.end();
  }
}

function prepare(sql) {
  const statement = sql.replace(/\?/g, (_, offset) => {
    const preceding = sql.slice(0, offset);
    return '$' + ((preceding.match(/\?/g) || []).length + 1);
  });

  return {
    async get(...params) {
      const result = await (transactions.getStore() || pool).query(statement, params);
      return result.rows[0];
    },
    async all(...params) {
      const result = await (transactions.getStore() || pool).query(statement, params);
      return result.rows;
    },
    async run(...params) {
      const insert = /^\s*INSERT\b/i.test(statement);
      const query = insert && !/\bRETURNING\b/i.test(statement)
        ? statement.trim().replace(/;?$/, ' RETURNING *')
        : statement;
      const result = await (transactions.getStore() || pool).query(query, params);
      const insertedRow = result.rows[0];
      return {
        lastInsertRowid: insertedRow && (insertedRow.id ?? insertedRow.user_id),
        changes: result.rowCount
      };
    }
  };
}

const db = {
  prepare,
  transaction(callback) {
    return async function runTransaction(...args) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await transactions.run(client, () => callback(...args));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    };
  },
  async init() {
    if (!connectionOptions.password) {
      throw new Error('Set PGPASSWORD in your local .env file before starting TengenezaHUB.');
    }
    await ensureDatabase();
    pool = new Pool({ ...connectionOptions, database });
    await pool.query(schema);
    await pool.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email TEXT;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active INTEGER NOT NULL DEFAULT 1;
      ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique_idx
        ON users (LOWER(email)) WHERE email IS NOT NULL AND email <> '';
      ALTER TABLE fundi_profiles ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'Not submitted';
      ALTER TABLE fundi_profiles ADD COLUMN IF NOT EXISTS verification_note TEXT DEFAULT '';
      UPDATE fundi_profiles SET verification_status =
        CASE WHEN verified=1 THEN 'Approved'
             WHEN verification_requested=1 THEN 'Pending'
             ELSE verification_status END;
      ALTER TABLE fundi_profiles DROP CONSTRAINT IF EXISTS fundi_profiles_verification_status_check;
      ALTER TABLE fundi_profiles ADD CONSTRAINT fundi_profiles_verification_status_check
        CHECK (verification_status IN ('Not submitted','Pending','Approved','Rejected'));
      ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'General';
      ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS escalated INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
      ALTER TABLE users ADD CONSTRAINT users_role_check
        CHECK (role IN ('customer','fundi','admin','support'));
    `);
    await pool.query(
        `INSERT INTO website_settings(key,value) VALUES
          ('site_name','TengenezaHUB'),
          ('home_headline','Good help is closer than you think.'),
          ('contact_email',''),
          ('contact_whatsapp','')
         ON CONFLICT(key) DO NOTHING`
    );

    const adminExists = await prepare("SELECT 1 FROM users WHERE role='admin'").get();
    if (!adminExists) {
      const phone = normalizePhone(process.env.ADMIN_PHONE || '0700000000');
      const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
      const password = process.env.ADMIN_PASSWORD || '';
      if (!phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
        throw new Error('First admin setup requires valid ADMIN_EMAIL, ADMIN_PHONE and an ADMIN_PASSWORD of at least 12 characters in .env.');
      }
      await prepare("INSERT INTO users(name,email,phone,password_hash,role) VALUES ('Admin',?::text,?::text,?::text,'admin')").run(
        email,
        phone,
        bcrypt.hashSync(password, 10)
      );
      console.log(`Admin account created (phone ${phone}). Change the password in production.`);
    }
  },
  async close() {
    if (pool) await pool.end();
  }
};

module.exports = db;
