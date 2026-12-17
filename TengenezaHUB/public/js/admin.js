(async function () {
  if (!requireLogin(['admin'])) return;
  const $id = (id) => document.getElementById(id);
  const statsEl = $id('stats');
  const fundiRows = $id('fundiRows');
  const supportAgentRows = $id('supportAgentRows');
  const supportAgentForm = $id('supportAgentForm');
  const settingsForm = $id('settingsForm');
  const contactRows = $id('contactRows');

  async function load() {
    const [stats, fundiData, agentData, customerData, bookingData, paymentData, settingsData, contactData, escalationData, adminData] = await Promise.all([
      api('/admin/stats'),
      api('/admin/fundis'),
      api('/admin/support-agents'),
      api('/admin/users?role=customer'),
      api('/admin/bookings'),
      api('/admin/payments'),
      api('/admin/settings'),
      api('/admin/contact-messages'),
      api('/admin/support-escalations'),
      api('/admin/admin-users')
    ]);

    statsEl.innerHTML = [
      [stats.totalFundis, 'fundis'], [stats.totalCustomers, 'customers'], [stats.bookingsToday, 'bookings today'],
      [stats.totalBookings, 'total bookings'], [money(stats.moneyReceived), 'simulated deposits'], [stats.pendingVerification, 'awaiting verification']
    ].map(([value, label]) => `<div class="stat"><b>${esc(value)}</b>${esc(label)}</div>`).join('');

    fundiRows.innerHTML = fundiData.fundis.map((fundi) => `<tr>
      <td>${esc(fundi.name)} ${fundi.verified ? verifiedBadge() : ''}<br><small class="muted">${esc(fundi.phone)} · ${esc(fundi.email || '')}</small></td>
      <td>${esc(fundi.skill)}</td><td>${esc(fundi.estate)}</td><td>${fundi.bookings}</td>
      <td>${fundi.docs.length ? fundi.docs.map((doc) => `<a href="#" data-doc="${doc.id}" style="color:var(--green)">${esc(doc.kind)}</a>`).join(' · ') : '<span class="muted">none</span>'}</td>
      <td><span class="pill">${esc(fundi.verification_status)}</span>
        <select data-verification-select="${fundi.id}" aria-label="Verification decision for ${esc(fundi.name)}">
          <option value="Approved" ${fundi.verification_status === 'Approved' ? 'selected' : ''}>Approve</option>
          <option value="Rejected" ${fundi.verification_status === 'Rejected' ? 'selected' : ''}>Reject</option>
        </select>
        <input data-verification-note="${fundi.id}" placeholder="Reason if rejecting" aria-label="Rejection reason" maxlength="500">
        <button class="btn sm" data-save-verification="${fundi.id}">Save decision</button>
        ${fundi.verification_note ? `<small class="muted">${esc(fundi.verification_note)}</small>` : ''}
      </td><td>${fundi.is_active ? 'Active' : 'Disabled'}<br><button class="btn sm ${fundi.is_active ? 'red' : ''}" data-active-id="${fundi.id}" data-active-value="${fundi.is_active ? 'false' : 'true'}">${fundi.is_active ? 'Disable' : 'Enable'}</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">No fundis yet.</td></tr>';

    supportAgentRows.innerHTML = agentData.agents.map((agent) => `<tr>
      <td>${esc(agent.name)}<br><small class="muted">${esc(agent.email || '')} · ${esc(agent.phone)}</small></td>
      <td>${agent.assigned_tickets}</td><td>${agent.is_active ? 'Active' : 'Disabled'}<br><button class="btn sm ${agent.is_active ? 'red' : ''}" data-active-id="${agent.id}" data-active-value="${agent.is_active ? 'false' : 'true'}">${agent.is_active ? 'Disable' : 'Enable'}</button></td></tr>`).join('') || '<tr><td colspan="3" class="empty">No support agents yet.</td></tr>';

    $id('customerRows').innerHTML = customerData.users.map((account) => `<tr>
      <td>${esc(account.name)}</td><td>${esc(account.email || '')}</td><td>${esc(account.phone)}</td>
      <td>${account.is_active ? 'Active' : 'Disabled'}</td>
      <td><button class="btn sm ${account.is_active ? 'red' : ''}" data-active-id="${account.id}" data-active-value="${account.is_active ? 'false' : 'true'}">${account.is_active ? 'Disable' : 'Enable'}</button></td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty">No customer accounts yet.</td></tr>';

    $id('bookingRows').innerHTML = bookingData.bookings.map((booking) => `<tr>
      <td>#${booking.id} · ${esc(booking.skill)}</td><td>${esc(booking.customer_name)}</td><td>${esc(booking.fundi_name)}</td>
      <td>${esc(booking.date)} · ${esc(booking.time)}</td><td><span class="pill ${esc(booking.status)}">${esc(booking.status)}</span></td>
    </tr>`).join('') || '<tr><td colspan="5" class="empty">No bookings yet.</td></tr>';

    $id('paymentRows').innerHTML = paymentData.payments.map((payment) => `<tr>
      <td>#${payment.id}</td><td>#${payment.booking_id}</td><td>${esc(payment.customer_name)}</td>
      <td>${money(payment.amount)}</td><td>${esc(payment.reference || '—')}</td><td>${esc(payment.status)}</td>
    </tr>`).join('') || '<tr><td colspan="6" class="empty">No payments yet.</td></tr>';

    Object.entries(settingsData.settings).forEach(([key, value]) => {
      if (settingsForm.elements[key]) settingsForm.elements[key].value = value;
    });

    contactRows.innerHTML = contactData.messages.map((message) => `<article class="card">
      <div class="row between wrap"><strong>${esc(message.subject)}</strong><span class="pill">${esc(message.status)}</span></div>
      <p class="muted">${esc(message.name)} · <a href="mailto:${esc(message.email)}">${esc(message.email)}</a>${message.phone ? ' · ' + esc(message.phone) : ''} · ${esc(new Date(message.created_at).toLocaleString('en-KE'))}</p>
      <p>${esc(message.message)}</p>
      <label for="contactStatus${message.id}">Update status</label>
      <div class="row wrap"><select id="contactStatus${message.id}" data-contact-status="${message.id}">
        ${['New', 'In Progress', 'Resolved'].map((status) => `<option ${status === message.status ? 'selected' : ''}>${status}</option>`).join('')}
      </select><button class="btn sm" data-save-contact="${message.id}">Save</button></div>
    </article>`).join('') || '<p class="empty">No contact messages.</p>';

    const escalations = escalationData.tickets;
    $id('escalationRows').innerHTML = escalations.map((ticket) => `<article class="card">
      <strong>#${ticket.id} · ${esc(ticket.subject)}</strong>
      <p class="muted">${esc(ticket.category)} · ${esc(ticket.requester_name)} (${esc(ticket.requester_role)}) · ${esc(ticket.status)}${ticket.booking_id ? ` · Booking #${ticket.booking_id}` : ''}</p>
      <p>${esc(ticket.latest_message || '')}</p>
      <button class="btn sm" data-review-escalation="${ticket.id}">Review conversation</button>
    </article>`).join('') || '<p class="empty">No escalated requests.</p>';

    $id('adminRows').innerHTML = adminData.admins.map((admin) => `<tr>
      <td>${esc(admin.name)}</td><td>${esc(admin.email)}</td><td>${esc(admin.phone)}</td><td>${admin.is_active ? 'Active' : 'Disabled'}</td>
    </tr>`).join('');
  }

  supportAgentForm.onsubmit = async (event) => {
    event.preventDefault();
    const button = supportAgentForm.querySelector('button');
    const error = $id('supportAgentError');
    error.textContent = '';
    button.disabled = true;
    try {
      await api('/admin/support-agents', { method: 'POST', body: Object.fromEntries(new FormData(supportAgentForm)) });
      supportAgentForm.reset();
      toast('Support account created');
      await load();
    } catch (ex) {
      error.textContent = ex.message;
    } finally {
      button.disabled = false;
    }
  };

  settingsForm.onsubmit = async (event) => {
    event.preventDefault();
    const button = settingsForm.querySelector('button');
    const error = $id('settingsError');
    error.textContent = '';
    button.disabled = true;
    try {
      await api('/admin/settings', { method: 'PATCH', body: Object.fromEntries(new FormData(settingsForm)) });
      toast('Website settings saved');
    } catch (ex) {
      error.textContent = ex.message;
    } finally {
      button.disabled = false;
    }
  };

  $id('adminAccountForm').onsubmit = async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const error = $id('adminAccountError');
    const button = form.querySelector('button');
    error.textContent = '';
    button.disabled = true;
    try {
      await api('/admin/admin-users', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      toast('Admin account created');
      await load();
    } catch (ex) {
      error.textContent = ex.message;
    } finally {
      button.disabled = false;
    }
  };

  document.body.addEventListener('click', async (event) => {
    const target = event.target;
    const doc = target.closest('[data-doc]');
    const verification = target.closest('[data-save-verification]');
    const active = target.closest('[data-active-id]');
    const contact = target.closest('[data-save-contact]');
    const reviewEscalation = target.closest('[data-review-escalation]');
    try {
      if (verification) {
        const id = verification.dataset.saveVerification;
        const status = document.querySelector(`[data-verification-select="${id}"]`).value;
        const note = document.querySelector(`[data-verification-note="${id}"]`).value;
        await api(`/admin/fundis/${id}/verify`, { method: 'PATCH', body: { status, note } });
        toast('Verification decision saved');
        await load();
      } else if (active) {
        await api(`/admin/users/${active.dataset.activeId}/active`, {
          method: 'PATCH', body: { active: active.dataset.activeValue === 'true' }
        });
        toast('Account status updated');
        await load();
      } else if (contact) {
        const id = contact.dataset.saveContact;
        const status = document.querySelector(`[data-contact-status="${id}"]`).value;
        await api(`/admin/contact-messages/${id}`, { method: 'PATCH', body: { status } });
        toast('Contact message updated');
        await load();
      } else if (reviewEscalation) {
        const { ticket, messages } = await api(`/admin/support-escalations/${reviewEscalation.dataset.reviewEscalation}`);
        const dialog = modal(`<h3>Escalated request #${ticket.id}</h3>
          <p class="muted">${esc(ticket.subject)} · ${esc(ticket.category)} · ${esc(ticket.requester_name)} (${esc(ticket.requester_role)})</p>
          <div class="chatbox">${messages.map((message) => `<div class="msg"><small>${esc(message.sender_name)} · ${esc(message.sender_role)}</small><br>${esc(message.body)}</div>`).join('')}</div>
          <button class="btn" type="button" id="resolveEscalation">Mark resolved</button>
          <button class="btn ghost sm" type="button" id="closeEscalation" style="margin-left:.5rem">Close</button>`);
        $('#closeEscalation', dialog).onclick = () => dialog.close();
        $('#resolveEscalation', dialog).onclick = async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            await api(`/admin/support-escalations/${ticket.id}`, { method: 'PATCH', body: { resolved: true } });
            toast('Escalated request resolved');
            dialog.close();
            await load();
          } catch (ex) {
            toast(ex.message, true);
            button.disabled = false;
          }
        };
      } else if (doc) {
        event.preventDefault();
        const response = await fetch('/api/admin/docs/' + doc.dataset.doc, {
          credentials: 'same-origin'
        });
        if (!response.ok) throw new Error('Could not open document');
        window.open(URL.createObjectURL(await response.blob()), '_blank');
      }
    } catch (ex) {
      toast(ex.message, true);
    }
  });

  try {
    await load();
  } catch (ex) {
    statsEl.innerHTML = `<p class="form-error">${esc(ex.message)}</p>`;
  }
})();
