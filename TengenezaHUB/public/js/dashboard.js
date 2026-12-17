(async function () {
  const user = requireLogin(['customer', 'fundi']);
  if (!user) return;
  const isFundi = user.role === 'fundi';
  const dashboardTitle = isFundi ? 'Fundi dashboard' : 'Customer dashboard';
  $('#dashboardTitle').textContent = dashboardTitle;
  document.title = `${dashboardTitle} | TengenezaHUB`;
  const top = $('#top');
  const list = $('#bookings');
  const STEPS = ['Pending', 'Accepted', 'In Progress', 'Done'];
  let meta = { skills: [], estates: [] };

  // ---------- Fundi header: stats, availability, profile, photos ----------
  async function renderFundiTop() {
    const [d, m] = await Promise.all([api('/fundis/me/dashboard'), api('/meta')]);
    meta = m;
    const p = d.profile;
    const { photos } = await api('/fundis/' + p.id);
    top.innerHTML = `
      <div class="stats">
        <div class="stat"><b>${d.bookingsToday}</b>bookings today</div>
        <div class="stat"><b>${money(d.earningsWeek)}</b>earned this week</div>
        <div class="stat"><b>${d.pending}</b>awaiting your reply</div>
        <div class="stat"><b>${d.jobsDone}</b>jobs completed</div>
      </div>
      <div class="card row between wrap" style="margin-top:1rem">
        <div class="row">${avatar(p)}<div><strong>${esc(p.name)}</strong> ${p.verified ? verifiedBadge() : ''}<br><span class="muted">${esc(p.skill)} · ${esc(p.estate)}</span></div></div>
        <button class="btn ${p.available ? '' : 'ghost'}" id="availBtn">${p.available ? '● Available today' : '○ Busy'}<small style="display:block;font-weight:400">tap to switch</small></button>
      </div>
      <details class="card" style="margin-top:1rem"><summary><strong>Edit profile, photo and verification</strong></summary>
        <form id="profForm" class="stack" style="margin-top:1rem">
          <div class="row wrap"><div style="flex:1;min-width:140px"><label>Skill</label><select name="skill">${meta.skills.map((s) => `<option ${s === p.skill ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
            <div style="flex:1;min-width:140px"><label>Estate</label><input name="estate" list="estates" value="${esc(p.estate)}"></div></div>
          <div class="row wrap"><div style="flex:1;min-width:140px"><label>Starting price (Ksh)</label><input type="number" min="0" name="price" value="${p.price}"></div>
            <div style="flex:1;min-width:140px"><label>Years of experience</label><input type="number" min="0" name="years_experience" value="${p.years_experience}"></div>
            <div style="flex:1;min-width:140px"><label>WhatsApp number</label><input name="whatsapp" value="${esc(p.whatsapp || '')}"></div></div>
          <div><label>About you</label><textarea name="bio" maxlength="500">${esc(p.bio)}</textarea></div>
          <button class="btn">Save profile</button>
        </form>
        <hr style="border:0;border-top:1px solid var(--line);margin:1rem 0">
        <form id="avatarForm" class="row wrap"><div style="flex:1"><label>Profile photo</label><input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required></div><button class="btn sm">Upload</button></form>
        <hr style="border:0;border-top:1px solid var(--line);margin:1rem 0">
        <h3>Before &amp; after photos</h3>
        <form id="workForm" class="row wrap" style="align-items:flex-end">
          <div><label>Type</label><select name="kind"><option value="before">Before</option><option value="after">After</option></select></div>
          <div style="flex:1;min-width:160px"><label>Photo</label><input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required></div>
          <div style="flex:1;min-width:140px"><label>Caption</label><input name="caption" maxlength="120"></div><button class="btn sm">Add</button>
        </form>
        ${photos.length ? `<div class="gallery" style="margin-top:.8rem">${photos.map((x) => `<figure><img src="${esc(x.path)}" alt=""><span class="tag">${esc(x.kind)}</span></figure>`).join('')}</div>` : ''}
        <hr style="border:0;border-top:1px solid var(--line);margin:1rem 0">
        <h3>Get the blue tick ${p.verified ? verifiedBadge() : ''}</h3>
        ${d.verificationStatus === 'Approved' ? '<p class="muted">Your identity and skills have been verified.</p>' : d.verificationStatus === 'Pending' ? '<p class="muted">Your documents are with the admin for review.</p>' : d.verificationStatus === 'Rejected' ? `<p class="form-error">Your last application was not approved: ${esc(d.verificationNote || 'Please upload clear, valid documents and try again.')}</p>` : '<p class="muted">Your account is not verified yet. Upload your documents for review.</p>'}
        ${d.verificationStatus !== 'Approved' && d.verificationStatus !== 'Pending' ? `
        <form id="verForm" class="stack"><p class="muted">Upload a clear photo of your national ID and a skill certificate. Only admins can see them.</p>
          <div><label>National ID</label><input type="file" name="id_doc" accept="image/jpeg,image/png,image/webp" required></div>
          <div><label>Certificate</label><input type="file" name="certificate" accept="image/jpeg,image/png,image/webp" required></div>
          <button class="btn sm">Request verification</button></form>` : ''}
      </details><datalist id="estates">${meta.estates.map((e) => `<option value="${esc(e)}">`).join('')}</datalist>`;

    $('#availBtn').onclick = async () => { await api('/fundis/me', { method: 'PATCH', body: { available: !p.available } }); renderFundiTop(); };
    const submit = (sel, fn) => { const f = $(sel); if (f) f.onsubmit = async (e) => { e.preventDefault(); try { await fn(new FormData(f)); } catch (ex) { toast(ex.message, true); } }; };
    submit('#profForm', async (fd) => { await api('/fundis/me', { method: 'PATCH', body: Object.fromEntries(fd) }); toast('Profile saved'); renderFundiTop(); });
    submit('#avatarForm', async (fd) => { await api('/fundis/me/photo', { method: 'POST', form: fd }); toast('Photo updated'); renderFundiTop(); });
    submit('#workForm', async (fd) => { await api('/fundis/me/work', { method: 'POST', form: fd }); toast('Photo added'); renderFundiTop(); });
    submit('#verForm', async (fd) => { await api('/fundis/me/verification', { method: 'POST', form: fd }); toast('Sent for review'); renderFundiTop(); });
  }

  // ---------- Bookings ----------
  function bookingCard(b) {
    const other = isFundi ? b.customer_name : b.fundi_name;
    const idx = STEPS.indexOf(b.status);
    const btn = (act, label, cls = '', extra = '') => `<button class="btn sm ${cls}" data-act="${act}" data-id="${b.id}" ${extra}>${label}</button>`;
    const acts = [];
    if (isFundi) {
      if (b.status === 'Pending') acts.push(btn('status', 'Accept', '', 'data-to="Accepted"'), btn('status', 'Reject', 'red', 'data-to="Rejected"'));
      if (b.status === 'Accepted') acts.push(btn('status', 'Start job', '', 'data-to="In Progress"'));
      if (b.status === 'In Progress') acts.push(btn('status', 'Mark done', '', 'data-to="Done"'));
    } else {
      if (['Pending', 'Accepted'].includes(b.status)) acts.push(btn('status', 'Cancel', 'red', 'data-to="Cancelled"'));
      if (['Accepted', 'In Progress', 'Done'].includes(b.status) && b.payment_status !== 'Paid') acts.push(btn('pay', 'Pay deposit', 'amber'));
      if (b.status === 'Done' && !b.reviewed) acts.push(btn('review', 'Leave a review', ''));
    }
    if (!['Rejected', 'Cancelled'].includes(b.status)) acts.push(btn('chat', '💬 Chat', 'ghost', `data-name="${esc(other)}"`));
    return `<div class="card">
      <div class="row between wrap"><strong>#${b.id} · ${esc(other)}${isFundi ? '' : ' <span class="muted">(' + esc(b.skill) + ')</span>'}</strong><span class="pill ${esc(b.status)}">${esc(b.status)}</span></div>
      <p class="muted" style="margin:.2rem 0">${fmtDate(b.date)} at ${esc(b.time)} · ${money(b.price)}${b.payment_status === 'Paid' ? ' · <strong style="color:var(--green)">deposit paid</strong>' : ''}</p>
      <p>${esc(b.problem)}</p>
      ${idx >= 0 ? `<div class="steps">${STEPS.map((_, i) => `<i class="${i <= idx ? 'on' : ''}"></i>`).join('')}</div>` : ''}
      <div class="row wrap">${acts.join('')}</div></div>`;
  }

  async function loadBookings() {
    const { bookings } = await api('/bookings/mine');
    const open = bookings.filter((b) => ['Pending', 'Accepted', 'In Progress'].includes(b.status));
    const past = bookings.filter((b) => !open.includes(b));
    const section = (title, arr, empty) => `<h2 style="margin-top:1.5rem">${title}</h2><div class="stack">${arr.length ? arr.map(bookingCard).join('') : `<p class="empty">${empty}</p>`}</div>`;
    list.innerHTML = section(isFundi ? 'Active bookings' : 'Upcoming bookings', open, isFundi ? 'No active bookings yet.' : 'No upcoming bookings. <a href="/" style="color:var(--green)">Find a fundi</a>')
      + section('Past bookings', past, 'Nothing here yet.');
  }

  const supportDesk = $('#supportDesk');

  async function loadSupportTickets() {
    const ticketList = $('#supportTicketList', supportDesk);
    try {
      const { tickets } = await api('/support/tickets/mine');
      ticketList.innerHTML = tickets.length ? tickets.map((ticket) => `
        <article class="card">
          <div class="row between wrap">
            <strong>#${ticket.id} · ${esc(ticket.subject)}</strong>
            <span class="pill ${esc(ticket.status)}">${esc(ticket.status)}</span>
          </div>
          <p class="muted">${esc(ticket.category || 'Other')} · ${ticket.booking_id ? `Booking #${ticket.booking_id} · ` : ''}${ticket.message_count} messages${ticket.escalated ? ' · Escalated to Admin' : ''}</p>
          <p>${esc(ticket.latest_message || '')}</p>
          <button class="btn ghost sm" type="button" data-ticket="${ticket.id}">View conversation</button>
        </article>`).join('') : '<p class="empty">No support requests yet. Send us a message if you need a hand.</p>';
    } catch (ex) {
      ticketList.innerHTML = `<p class="empty">${esc(ex.message)}</p>`;
    }
  }

  async function openSupportConversation(ticketId) {
    const d = modal(`<h3>Support request #${ticketId}</h3>
      <div id="supportConversation" class="chatbox"></div>
      <form id="supportReplyForm" class="row"><input name="message" maxlength="2000" placeholder="Write a reply" required><button class="btn">Send</button></form>
      <button id="supportConversationClose" class="btn ghost sm" type="button" style="margin-top:.7rem">Close</button>`);
    const box = $('#supportConversation', d);
    const form = $('#supportReplyForm', d);
    const reload = async () => {
      const { ticket, messages } = await api(`/support/tickets/${ticketId}`);
      box.innerHTML = messages.map((message) => `
        <div class="msg ${message.sender_id === user.id ? 'me' : ''}">
          <small>${esc(message.sender_name)} · ${message.sender_role === 'support' ? 'Support' : 'You'}</small><br>${esc(message.body)}
        </div>`).join('');
      box.scrollTop = box.scrollHeight;
      form.classList.toggle('hidden', ticket.status === 'Resolved');
      if (ticket.status === 'Resolved') box.insertAdjacentHTML('beforeend', '<p class="muted">This request is resolved. Start a new request if you still need help.</p>');
    };
    $('#supportConversationClose', d).onclick = () => d.close();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const button = form.querySelector('button');
      button.disabled = true;
      try {
        await api(`/support/tickets/${ticketId}/messages`, {
          method: 'POST',
          body: { message: form.elements.message.value }
        });
        form.reset();
        await reload();
        await loadSupportTickets();
      } catch (ex) {
        toast(ex.message, true);
      } finally {
        button.disabled = false;
      }
    };
    try { await reload(); }
    catch (ex) { box.textContent = ex.message; }
  }

  async function renderAccountProfile() {
    const { user: account } = await api('/auth/me');
    const panel = document.createElement('details');
    panel.className = 'card';
    panel.style.marginTop = '1rem';
    panel.innerHTML = `<summary><strong>Account details</strong></summary>
      <form id="accountProfileForm" class="row wrap" style="align-items:flex-end;margin-top:1rem">
        <div style="flex:1;min-width:170px"><label for="accountName">Full name</label><input id="accountName" name="name" value="${esc(account.name)}" required minlength="2"></div>
        <div style="flex:1;min-width:170px"><label for="accountEmail">Email</label><input id="accountEmail" name="email" type="email" value="${esc(account.email || '')}" required></div>
        <div style="flex:1;min-width:150px"><label for="accountPhone">Phone</label><input id="accountPhone" name="phone" type="tel" value="${esc(account.phone)}" required></div>
        <button class="btn sm">Save details</button><p id="accountProfileError" class="form-error" role="alert"></p>
      </form>`;
    top.appendChild(panel);
    $('#accountProfileForm').onsubmit = async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const button = form.querySelector('button');
      const error = $('#accountProfileError', form);
      error.textContent = '';
      button.disabled = true;
      try {
        const result = await api('/auth/me', { method: 'PATCH', body: Object.fromEntries(new FormData(form)) });
        const current = getUser();
        setSession({ user: { ...current, ...result.user } });
        toast('Account details saved');
        renderNav();
      } catch (ex) {
        error.textContent = ex.message;
      } finally {
        button.disabled = false;
      }
    };
  }

  async function renderSupportDesk() {
    supportDesk.innerHTML = `
      <div class="section-heading" style="margin-top:1.5rem">
        <div><p class="eyebrow dark-eyebrow">We’re here to help</p><h2 id="supportDeskTitle">Support requests</h2></div>
        <p class="muted">Send a question to our support team and follow the conversation here.</p>
      </div>
      <form id="supportTicketForm" class="card stack">
        <h3>Need a hand?</h3>
        <div><label for="supportCategory">What do you need help with?</label><select id="supportCategory" name="category"><option>Account</option><option>Booking dispute</option><option>Payment issue</option><option>Cancellation/refund</option><option>Other</option></select></div>
        <div><label for="supportSubject">Subject</label><input id="supportSubject" name="subject" maxlength="120" required minlength="4" placeholder="e.g. I need help with a booking"></div>
        <div><label for="supportBooking">Booking number <span class="muted">(optional)</span></label><input id="supportBooking" name="booking_id" type="number" min="1" placeholder="Add a booking number if relevant"></div>
        <div><label for="supportMessage">How can we help?</label><textarea id="supportMessage" name="message" required minlength="5" maxlength="2000" placeholder="Tell us what happened and what you need help with"></textarea></div>
        <div><button class="btn" type="submit">Send to support</button><p id="supportTicketError" class="form-error" role="alert" aria-live="polite"></p></div>
      </form>
      <h3 style="margin-top:1.5rem">Your conversations</h3>
      <div id="supportTicketList" class="stack"></div>`;

    const form = $('#supportTicketForm', supportDesk);
    const ticketList = $('#supportTicketList', supportDesk);
    ticketList.addEventListener('click', (e) => {
      const button = e.target.closest('[data-ticket]');
      if (button) openSupportConversation(button.dataset.ticket);
    });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const button = form.querySelector('button');
      const error = $('#supportTicketError', form);
      error.textContent = '';
      button.disabled = true;
      try {
        const values = Object.fromEntries(new FormData(form));
        if (!values.booking_id) delete values.booking_id;
        await api('/support/tickets', { method: 'POST', body: values });
        form.reset();
        toast('Support request sent');
        await loadSupportTickets();
      } catch (ex) {
        error.textContent = ex.message;
      } finally {
        button.disabled = false;
      }
    };
    await loadSupportTickets();
  }

  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    try {
      if (b.dataset.act === 'status') {
        if (b.dataset.to === 'Cancelled' && !confirm('Cancel this booking?')) return;
        await api(`/bookings/${id}/status`, { method: 'PATCH', body: { status: b.dataset.to } });
        toast('Booking updated');
        await loadBookings();
        if (isFundi) renderFundiTop();
      } else if (b.dataset.act === 'pay') payDialog(id);
      else if (b.dataset.act === 'review') reviewDialog(id);
      else if (b.dataset.act === 'chat') chatDialog(id, b.dataset.name);
    } catch (ex) { toast(ex.message, true); }
  });

  async function payDialog(bookingId) {
    const { payment, instructions } = await api('/payments/initiate', { method: 'POST', body: { booking_id: Number(bookingId) } });
    const d = modal(`<h3>Pay deposit</h3>
      <div class="card" style="background:var(--bg)"><p>${esc(instructions)}</p><strong style="font-size:1.4rem">${money(payment.amount)}</strong> to Till <strong>${esc(payment.till)}</strong></div>
      <p class="muted"><small>Demo only: this does not start or verify a real M-Pesa transaction.</small></p>
      <button class="btn" id="paid" style="width:100%">Confirm demo payment</button>`);
    $('#paid', d).onclick = async () => {
      try { const r = await api(`/payments/${payment.id}/confirm`, { method: 'POST' }); d.close(); toast('Demo payment recorded; no money was transferred. Ref ' + r.reference); loadBookings(); }
      catch (ex) { toast(ex.message, true); }
    };
  }

  function reviewDialog(bookingId) {
    const d = modal(`<h3>Rate this job</h3><form id="revForm" class="stack">
      <div><label>Stars</label><select name="rating">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}">${'★'.repeat(n)}${'☆'.repeat(5 - n)} (${n})</option>`).join('')}</select></div>
      <div><label>Your review</label><textarea name="comment" maxlength="500" placeholder="How was the work?"></textarea></div>
      <button class="btn" style="width:100%">Submit review</button></form>`);
    $('#revForm', d).onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/reviews', { method: 'POST', body: { booking_id: Number(bookingId), ...Object.fromEntries(new FormData(e.target)) } }); d.close(); toast('Thanks for your review'); loadBookings(); }
      catch (ex) { toast(ex.message, true); }
    };
  }

  function chatDialog(bookingId, name) {
    const d = modal(`<h3>Chat with ${esc(name)}</h3><div class="chatbox" id="chatbox"></div>
      <form id="chatForm" class="row"><input name="body" placeholder="Type a message" autocomplete="off" required><button class="btn">Send</button></form>`);
    const box = $('#chatbox', d);
    async function load() {
      try {
        const { messages } = await api('/messages/' + bookingId);
        const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
        box.innerHTML = messages.length ? messages.map((m) => `<div class="msg ${m.sender_id === user.id ? 'me' : ''}">${esc(m.body)}</div>`).join('') : '<p class="muted">Say hello 👋</p>';
        if (atBottom) box.scrollTop = box.scrollHeight;
      } catch {}
    }
    load();
    const timer = setInterval(load, 4000);
    d.addEventListener('close', () => clearInterval(timer));
    $('#chatForm', d).onsubmit = async (e) => {
      e.preventDefault();
      const input = e.target.elements.body;
      try { await api('/messages/' + bookingId, { method: 'POST', body: { body: input.value } }); input.value = ''; await load(); box.scrollTop = box.scrollHeight; }
      catch (ex) { toast(ex.message, true); }
    };
  }

  if (isFundi) await renderFundiTop();
  await renderAccountProfile();
  await Promise.all([loadBookings(), renderSupportDesk()]);
})();
