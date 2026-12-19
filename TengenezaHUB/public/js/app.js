// Shared helpers used by every page
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'Ksh ' + Number(n || 0).toLocaleString('en-KE');
const getUser = () => { try { return JSON.parse(localStorage.getItem('th_user')); } catch { return null; } };
const setSession = ({ user }) => { localStorage.removeItem('th_token'); localStorage.setItem('th_user', JSON.stringify(user)); };
localStorage.removeItem('th_token');

async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  let payload;
  if (form) payload = form;
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch('/api' + path, { method, headers, body: payload, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && getUser() && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) logout(true);
    const error = new Error(data.error || 'Something went wrong');
    error.status = res.status;
    throw error;
  }
  return data;
}

function logout(expired) {
  localStorage.removeItem('th_user');
  const destination = '/login.html' + (expired ? '?expired=1' : '');
  fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
    .catch((error) => console.error('Could not clear the server session:', error.message))
    .finally(() => { location.href = destination; });
}

function requireLogin(roles) {
  const u = getUser();
  if (!u) { location.href = '/login.html'; return null; }
  if (roles && !roles.includes(u.role)) { location.href = '/'; return null; }
  return u;
}

function toast(msg, isErr) {
  const t = document.createElement('div');
  t.className = 'toast' + (isErr ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3500);
}

function modal(html) {
  const d = document.createElement('dialog');
  d.innerHTML = `<div class="modal">${html}</div>`;
  document.body.appendChild(d);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  d.showModal();
  return d;
}

const stars = (r) => { const n = Math.round(r); return `<span class="stars">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`; };
const verifiedBadge = () => '<span class="tick" title="Verified fundi">✔</span>';
function avatar(f, big) {
  const cls = 'avatar' + (big ? ' lg' : '');
  if (f.photo) return `<img class="${cls}" src="${esc(f.photo)}" alt="${esc(f.name)}">`;
  const initials = f.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return `<div class="${cls}">${esc(initials)}</div>`;
}
const fmtDate = (d) => {
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
    ? new Date(`${d}T00:00:00Z`)
    : new Date(d);
  return new Intl.DateTimeFormat('en-KE', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Nairobi'
  }).format(date);
};

function renderNav() {
  const u = getUser();
  const nav = $('#nav');
  if (!nav) return;
  const links = [
    '<a href="/">Home</a>',
    '<a href="/about.html">About Us</a>',
    '<a href="/#services">Services</a>',
    '<a href="/#how-it-works">How It Works</a>',
    '<a href="/#find-a-fundi">Find a Fundi</a>',
    '<a href="/contact.html">Contact Us</a>'
  ];
  if (u && u.role === 'admin') links.push('<a href="/admin.html">Admin</a>');
  else if (u && u.role === 'support') links.push('<a href="/support.html">Support inbox</a>');
  else if (u && ['customer', 'fundi'].includes(u.role)) {
    links.push(`<a href="/dashboard.html">${u.role === 'fundi' ? 'Fundi dashboard' : 'Customer dashboard'}</a>`);
  }
  links.push(u ? `<span class="muted">Hi, ${esc(u.name.split(' ')[0])}</span><a href="#" id="logout">Log out</a>` : '<a href="/login.html">Log in</a><a class="btn amber sm" href="/register.html">Sign up</a>');
  nav.innerHTML = `<div class="container"><a class="brand" href="/">Tengeneza<span>HUB</span></a><div class="nav-links">${links.join('')}${u ? '<button class="bell" id="bell" aria-label="Notifications">🔔</button>' : ''}</div></div>`;
  api('/site-settings').then(({ settings }) => {
    if (settings.site_name) nav.querySelector('.brand').textContent = settings.site_name;
    if (settings.home_headline) {
      const headline = document.querySelector('.hero h1');
      if (headline) headline.textContent = settings.home_headline;
    }
    if (settings.site_name && document.title.includes('TengenezaHUB')) {
      document.title = document.title.replace('TengenezaHUB', settings.site_name);
    }
  }).catch((error) => console.error('Could not load website settings:', error.message));
  if (!u) return;
  $('#logout').onclick = (e) => { e.preventDefault(); logout(); };
  const bell = $('#bell');
  let panel;
  const refresh = async () => {
    try {
      const { unread } = await api('/notifications');
      bell.innerHTML = '🔔' + (unread ? `<b>${unread}</b>` : '');
    } catch {}
  };
  bell.onclick = async () => {
    if (panel) { panel.remove(); panel = null; return; }
    const { notifications } = await api('/notifications');
    panel = document.createElement('div');
    panel.className = 'panel';
    panel.innerHTML = notifications.length
      ? notifications.map((n) => `<p class="${n.is_read ? '' : 'new'}">${esc(n.message)}<br><small class="muted">${esc(n.created_at)} UTC</small></p>`).join('')
      : '<p class="muted">No notifications yet.</p>';
    nav.appendChild(panel);
    await api('/notifications/read', { method: 'POST' });
    bell.innerHTML = '🔔';
  };
  refresh();
  setInterval(refresh, 30000);
}
function renderLegalLinks() {
  const footer = document.querySelector('footer');
  if (!footer) return;
  const links = document.createElement('span');
  links.className = 'footer-legal-links';
  links.innerHTML = '<a href="/privacy.html">Privacy</a><a href="/terms.html">Terms</a>';
  footer.appendChild(links);
}
document.addEventListener('DOMContentLoaded', () => { renderNav(); renderLegalLinks(); });
