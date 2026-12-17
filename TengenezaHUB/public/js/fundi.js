(async function () {
  const id = new URLSearchParams(location.search).get('id');
  const root = $('#profile');
  const user = getUser();
  let data;
  try { data = await api('/fundis/' + encodeURIComponent(id)); }
  catch (e) { root.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
  const { fundi: f, reviews, photos } = data;
  document.title = f.name + ' | TengenezaHUB';
  const wa = f.whatsapp ? `https://wa.me/${f.whatsapp}?text=${encodeURIComponent('Hi ' + f.name + ', I found you on TengenezaHUB.')}` : null;

  const today = new Date().toLocaleDateString('en-CA');
  let bookBox;
  if (!user) bookBox = `<a class="btn" href="/login.html">Log in to book</a>`;
  else if (user.role !== 'customer') bookBox = '<p class="muted">Only customers can book fundis.</p>';
  else bookBox = `<form id="bookForm" class="stack card">
      <h3>Book ${esc(f.name.split(' ')[0])}</h3>
      <div class="row"><div style="flex:1"><label>Date</label><input type="date" name="date" min="${today}" required></div>
        <div style="flex:1"><label>Time</label><input type="time" name="time" required></div></div>
      <div><label>Describe the problem</label><textarea name="problem" required minlength="5" maxlength="500" placeholder="e.g. Socket burned"></textarea></div>
      <button class="btn" style="width:100%">Book This Fundi</button><p id="bookErr" style="color:var(--red)"></p></form>`;

  root.innerHTML = `
    <div class="card row wrap" style="align-items:flex-start;gap:1.2rem">
      ${avatar(f, true)}
      <div style="flex:1;min-width:220px">
        <h1>${esc(f.name)} ${f.verified ? verifiedBadge() : ''}</h1>
        <p class="muted">${esc(f.skill)} · ${esc(f.estate || 'Nairobi')}</p>
        <p>${stars(f.rating)} ${f.review_count ? f.rating + ' (' + f.review_count + ' reviews)' : 'No reviews yet'}</p>
        <div class="row wrap"><span class="pill ${f.available ? 'ok' : 'busy'}">${f.available ? 'Available today' : 'Busy'}</span>
          ${f.verified ? '<span class="pill ok">Verified</span>' : ''}</div>
      </div>
      <div class="stats" style="min-width:260px">
        <div class="stat"><b>${f.years_experience}</b>years experience</div>
        <div class="stat"><b>${f.jobs_done}</b>jobs completed</div>
        <div class="stat"><b>${money(f.price)}</b>starting price</div>
      </div>
    </div>
    ${f.bio ? `<div class="card" style="margin-top:1rem"><h3>About</h3><p>${esc(f.bio)}</p></div>` : ''}
    <div class="row wrap" style="margin:1rem 0;align-items:flex-start">
      <div style="flex:1;min-width:280px">${bookBox}${wa ? `<p><a class="btn wa" style="margin-top:.75rem" target="_blank" rel="noopener" href="${wa}">Chat on WhatsApp</a></p>` : ''}</div>
    </div>
    ${photos.length ? `<h2>Before &amp; after</h2><div class="gallery">${photos.map((p) => `<figure><img src="${esc(p.path)}" alt="${esc(p.kind)} photo" loading="lazy"><span class="tag">${esc(p.kind)}</span>${p.caption ? `<figcaption>${esc(p.caption)}</figcaption>` : ''}</figure>`).join('')}</div>` : ''}
    <h2 style="margin-top:1.5rem">Customer reviews</h2>
    <div class="stack">${reviews.length ? reviews.map((r) => `<div class="card">${stars(r.rating)} <strong>${esc(r.customer_name)}</strong><p>${esc(r.comment) || '<span class="muted">No comment</span>'}</p></div>`).join('') : '<p class="empty">No reviews yet.</p>'}</div>`;

  const form = $('#bookForm');
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button'); btn.disabled = true;
    try {
      await api('/bookings', { method: 'POST', body: { fundi_id: f.id, ...Object.fromEntries(new FormData(form)) } });
      toast('Booking sent! The fundi will respond soon.');
      setTimeout(() => (location.href = '/dashboard.html'), 900);
    } catch (ex) { $('#bookErr').textContent = ex.message; btn.disabled = false; }
  };
})();
