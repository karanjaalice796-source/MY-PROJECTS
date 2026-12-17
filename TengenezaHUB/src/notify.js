const db = require('./db');

async function notify(userId, message) {
  await db.prepare('INSERT INTO notifications(user_id, message) VALUES (?, ?)').run(userId, message);
}

// Sends via Africa's Talking when configured, otherwise logs (simulation).
async function sendSms(to, message) {
  const { AT_USERNAME, AT_API_KEY } = process.env;
  if (!AT_USERNAME || !AT_API_KEY) {
    console.log(`[SMS simulation] to +${to}: ${message}`);
    return { simulated: true };
  }
  try {
    const res = await fetch('https://api.africastalking.com/version1/messaging', {
      method: 'POST',
      headers: {
        apiKey: AT_API_KEY,
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: new URLSearchParams({ username: AT_USERNAME, to: '+' + to, message })
    });
    return { simulated: false, ok: res.ok };
  } catch (err) {
    console.error('SMS failed:', err.message);
    return { simulated: false, ok: false };
  }
}

module.exports = { notify, sendSms };
