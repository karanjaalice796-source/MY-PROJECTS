const SKILLS = ['Electrical', 'Plumbing', 'CCTV', 'Carpentry', 'Painting', 'Masonry', 'Welding', 'Appliance Repair'];
const ESTATES = ['Ruaka', 'Utawala', 'Kayole', 'Rongai', 'Kasarani', 'Roysambu', 'Githurai', 'Embakasi', 'Syokimau', 'Kahawa', 'Kikuyu', 'Zimmerman'];

// Accepts 0712345678, +254712345678, 254712345678 -> 254712345678
function normalizePhone(input) {
  let s = String(input || '').replace(/[\s\-()]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (/^0[17]\d{8}$/.test(s)) s = '254' + s.slice(1);
  return /^254[17]\d{8}$/.test(s) ? s : null;
}

const todayEAT = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Nairobi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
};
const nowEAT = () =>
  new Date().toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' });

module.exports = { SKILLS, ESTATES, normalizePhone, todayEAT, nowEAT };
