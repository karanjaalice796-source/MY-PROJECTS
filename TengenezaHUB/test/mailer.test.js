const assert = require('node:assert/strict');
const { test } = require('node:test');
const nodemailer = require('nodemailer');
const { sendPasswordReset } = require('../dist/mailer.js');
const nodemailerApi = nodemailer.default || nodemailer;

const environmentKeys = [
  'NODE_ENV',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'SMTP_SECURE'
];

async function withEnvironment(values, callback) {
  const previous = Object.fromEntries(environmentKeys.map((key) => [key, process.env[key]]));
  for (const key of environmentKeys) {
    if (Object.hasOwn(values, key)) process.env[key] = values[key];
    else delete process.env[key];
  }
  try {
    await callback();
  } finally {
    for (const key of environmentKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
}

test('logs a development reset link when SMTP is not configured', async () => {
  await withEnvironment({ NODE_ENV: 'development' }, async () => {
    const messages = [];
    const originalLog = console.log;
    console.log = (message) => messages.push(message);
    try {
      await sendPasswordReset('person@example.test', 'http://localhost/reset?token=test-token');
    } finally {
      console.log = originalLog;
    }
    assert.deepEqual(messages, ['[Development password reset] http://localhost/reset?token=test-token']);
  });
});

test('refuses to send production reset mail without SMTP settings', async () => {
  await withEnvironment({ NODE_ENV: 'production' }, async () => {
    await assert.rejects(
      sendPasswordReset('person@example.test', 'https://example.test/reset?token=test-token'),
      /SMTP must be configured/
    );
  });
});

test('reports incomplete SMTP settings instead of silently falling back', async () => {
  await withEnvironment({ NODE_ENV: 'development', SMTP_HOST: 'smtp.example.test' }, async () => {
    await assert.rejects(
      sendPasswordReset('person@example.test', 'https://example.test/reset?token=test-token'),
      /SMTP_HOST, SMTP_USER and SMTP_PASSWORD must all be configured/
    );
  });
});

test('sends the reset email through the configured SMTP transport', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    SMTP_HOST: 'smtp.example.test',
    SMTP_PORT: '587',
    SMTP_USER: 'sender@example.test',
    SMTP_PASSWORD: 'test-password',
    SMTP_SECURE: 'false'
  }, async () => {
    const originalCreateTransport = nodemailerApi.createTransport;
    let transportOptions;
    let message;
    nodemailerApi.createTransport = (options) => {
      transportOptions = options;
      return { sendMail: async (mail) => { message = mail; } };
    };
    try {
      await sendPasswordReset('person@example.test', 'https://example.test/reset?token=a&next=<unsafe>');
    } finally {
      nodemailerApi.createTransport = originalCreateTransport;
    }

    assert.deepEqual(transportOptions, {
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      auth: { user: 'sender@example.test', pass: 'test-password' }
    });
    assert.equal(message.from, 'sender@example.test');
    assert.equal(message.to, 'person@example.test');
    assert.match(message.html, /token=a&amp;next=&lt;unsafe&gt;/);
    assert.match(message.text, /token=a&next=<unsafe>/);
  });
});
