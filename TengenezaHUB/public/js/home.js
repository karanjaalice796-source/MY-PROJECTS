(async function () {
  const form = $('#searchForm');
  const list = $('#results');
  const summary = $('#resultsSummary');
  const serviceChips = $('#serviceChips');
  const user = getUser();

  let meta;
  try {
    meta = await api('/meta');
  } catch (e) {
    summary.textContent = 'We could not load services just now.';
    list.innerHTML = `<p class="empty">${esc(e.message)} Please refresh the page to try again.</p>`;
    list.setAttribute('aria-busy', 'false');
    return;
  }

  form.elements.skill.innerHTML = '<option value="">All skills</option>' + meta.skills.map((s) => `<option>${esc(s)}</option>`).join('');
  $('#estates').innerHTML = meta.estates.map((e) => `<option value="${esc(e)}">`).join('');
  serviceChips.innerHTML = ['All services', ...meta.skills].map((skill, i) =>
    `<button class="service-chip" type="button" data-skill="${i ? esc(skill) : ''}" aria-pressed="${i === 0}">${i ? esc(skill) : 'All services'}</button>`
  ).join('');

  let searchId = 0;
  async function search() {
    const requestId = ++searchId;
    const p = new URLSearchParams();
    if (form.elements.q.value.trim()) p.set('q', form.elements.q.value.trim());
    if (form.elements.skill.value) p.set('skill', form.elements.skill.value);
    if (form.elements.estate.value.trim()) p.set('estate', form.elements.estate.value.trim());
    if (form.elements.sort.value) p.set('sort', form.elements.sort.value);
    if (form.elements.top.checked) p.set('minRating', '4.5');
    list.innerHTML = '<p class="empty">Loading fundis...</p>';
    list.setAttribute('aria-busy', 'true');
    summary.textContent = 'Looking for the right people nearby…';
    try {
      const { fundis } = await api('/fundis?' + p);
      if (requestId !== searchId) return;
      list.innerHTML = fundis.length
        ? fundis.map(card).join('')
        : '<div class="empty"><p>No fundis for this search just yet. Try another service or estate.</p><button class="btn ghost sm" id="clearSearch" type="button">Clear filters</button></div>';
      summary.textContent = fundis.length
        ? `${fundis.length} ${fundis.length === 1 ? 'fundi' : 'fundis'} found. Compare reviews, starting prices and availability.`
        : 'No matches this time — a wider search may help.';
      const clearButton = $('#clearSearch', list);
      if (clearButton) clearButton.onclick = clearFilters;
    } catch (e) {
      if (requestId !== searchId) return;
      list.innerHTML = `<p class="empty">${esc(e.message)}</p>`;
      summary.textContent = 'We could not load fundis just now.';
    } finally {
      if (requestId === searchId) list.setAttribute('aria-busy', 'false');
    }
  }

  const card = (f) => `
    <a class="card fundi-card" href="/fundi.html?id=${f.id}">
      <div class="row">${avatar(f)}<div><h3>${esc(f.name)} ${f.verified ? verifiedBadge() : ''}</h3>
        <span class="muted">${esc(f.skill)} · ${esc(f.estate || 'Nairobi')}</span></div></div>
      <div class="row between"><span>${stars(f.rating)} <small>${f.review_count ? f.rating + ' (' + f.review_count + ')' : 'New'}</small></span><strong>from ${money(f.price)}</strong></div>
      <div class="row between"><small class="muted">${f.jobs_done} jobs done · ${f.years_experience} yrs</small>
        <span class="pill ${f.available ? 'ok' : 'busy'}">${f.available ? 'Available today' : 'Busy'}</span></div>
    </a>`;

  form.onsubmit = (e) => { e.preventDefault(); search(); };
  form.addEventListener('change', () => {
    syncServiceChips();
    search();
  });
  let searchTimer;
  form.elements.q.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, 250);
  });
  form.elements.estate.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, 250);
  });

  function syncServiceChips() {
    serviceChips.querySelectorAll('.service-chip').forEach((chip) => {
      chip.setAttribute('aria-pressed', String(chip.dataset.skill === form.elements.skill.value));
    });
  }

  function clearFilters() {
    form.reset();
    syncServiceChips();
    search();
  }

  serviceChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.service-chip');
    if (!chip) return;
    form.elements.skill.value = chip.dataset.skill;
    syncServiceChips();
    search();
    $('#resultsTitle').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Price estimator
  $('#estForm').onsubmit = async (e) => {
    e.preventDefault();
    const out = $('#estOut');
    try {
      const r = await api('/estimate', { method: 'POST', body: { description: e.target.elements.description.value } });
      out.innerHTML = r.matched
        ? `<strong>${esc(r.job)}: ${money(r.min)} - ${money(r.max)}</strong><br><small class="muted">${esc(r.note)}</small>`
        : esc(r.message);
    } catch (ex) { out.textContent = ex.message; }
  };

  // SOS
  $('#sosBtn').onclick = () => {
    if (!user || user.role !== 'customer') { toast('Log in as a customer to use SOS', true); setTimeout(() => (location.href = '/login.html'), 900); return; }
    const d = modal(`<h3>🚨 Emergency help</h3>
      <p class="muted">We find the nearest available fundi (same estate first), book them and send an SMS.</p>
      <form id="sosForm" class="stack">
        <div><label>What kind of emergency?</label><select name="skill" required>${meta.skills.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div>
        <div><label>Estate (optional)</label><input name="estate" list="estates" value="${esc(user.estate || '')}"></div>
        <div><label>What happened?</label><textarea name="problem" required minlength="5" placeholder="e.g. Burst pipe, water everywhere"></textarea></div>
        <button class="btn red" style="width:100%">Send SOS</button><p id="sosOut" class="muted"></p>
      </form>`);
    $('#sosForm', d).onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button'); btn.disabled = true;
      try {
        const r = await api('/sos', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
        $('#sosOut', d).innerHTML = `✅ <strong>${esc(r.fundi.name)}</strong> (${esc(r.fundi.estate)}) has been alerted${r.fundi.sameEstate ? '' : ', the closest one available'}. Track it in your dashboard.`;
        btn.classList.add('hidden');
      } catch (ex) { $('#sosOut', d).textContent = ex.message; btn.disabled = false; }
    };
  };

  search();
})();
