(async function () {
  const user = requireLogin(['support']);
  if (!user) return;

  const list = $('#supportTickets');
  const summary = $('#ticketSummary');
  const statusFilter = $('#ticketStatus');

  async function loadTickets() {
    list.innerHTML = '<p class="empty">Loading support requests…</p>';
    try {
      const { tickets } = await api('/support/tickets?status=' + encodeURIComponent(statusFilter.value));
      summary.textContent = `${tickets.length} ${tickets.length === 1 ? 'request' : 'requests'}`;
      list.innerHTML = tickets.length ? tickets.map((ticket) => `
        <article class="card">
          <div class="row between wrap">
            <div><h3>#${ticket.id} · ${esc(ticket.subject)}</h3>
              <p class="muted">${esc(ticket.requester_name)} · ${esc(ticket.requester_role)}${ticket.booking_id ? ` · Booking #${ticket.booking_id}` : ''}</p>
              <p class="muted">${esc(ticket.category || 'Other')}${ticket.escalated ? ' · Escalated to Admin' : ''}</p>
            </div>
            <span class="pill ${esc(ticket.status)}">${esc(ticket.status)}</span>
          </div>
          <p>${esc(ticket.latest_message || '')}</p>
          <div class="row between wrap">
            <small class="muted">${ticket.message_count} messages · Updated ${esc(new Date(ticket.updated_at).toLocaleString('en-KE'))}</small>
            <button class="btn sm" type="button" data-ticket="${ticket.id}">Open request</button>
          </div>
        </article>`).join('') : '<p class="empty">No requests in this view.</p>';
    } catch (ex) {
      summary.textContent = 'Could not load requests.';
      list.innerHTML = `<p class="empty">${esc(ex.message)}</p>`;
    }
  }

  async function openTicket(ticketId) {
    const d = modal(`<h3 id="ticketTitle">Support request #${ticketId}</h3>
      <p id="ticketRequester" class="muted"></p>
      <p id="ticketCategory" class="muted"></p>
      <div id="ticketConversation" class="chatbox"></div>
      <form id="ticketEscalationForm" class="row wrap">
        <strong id="ticketEscalationState" class="muted"></strong>
        <button class="btn ghost sm" type="submit">Escalate to Admin</button>
      </form>
      <form id="ticketStatusForm" class="row wrap">
        <label for="ticketStatusValue" style="margin:0">Status</label>
        <select id="ticketStatusValue" name="status" style="flex:1;min-width:150px">
          <option>Open</option><option>In Progress</option><option>Resolved</option>
        </select>
        <button class="btn ghost sm">Update status</button>
      </form>
      <form id="ticketReplyForm" class="row" style="margin-top:.7rem">
        <input name="message" maxlength="2000" placeholder="Reply to this request" required>
        <button class="btn">Send reply</button>
      </form>
      <button id="ticketClose" class="btn ghost sm" type="button" style="margin-top:.7rem">Close</button>`);
    const box = $('#ticketConversation', d);
    const replyForm = $('#ticketReplyForm', d);
    const statusForm = $('#ticketStatusForm', d);
    const statusInput = $('#ticketStatusValue', d);
    const escalationForm = $('#ticketEscalationForm', d);

    async function refresh() {
      const { ticket, messages } = await api(`/support/tickets/${ticketId}`);
      $('#ticketTitle', d).textContent = `#${ticket.id} · ${ticket.subject}`;
      $('#ticketRequester', d).textContent = `${ticket.requester_name} · ${ticket.requester_role}${ticket.booking_id ? ` · Booking #${ticket.booking_id}` : ''}`;
      $('#ticketCategory', d).textContent = `Category: ${ticket.category || 'Other'}`;
      $('#ticketEscalationState', d).textContent = ticket.escalated ? 'Escalated to Admin' : 'Not escalated';
      const escalationButton = escalationForm.querySelector('button');
      escalationButton.textContent = ticket.escalated ? 'Remove escalation' : 'Escalate to Admin';
      escalationButton.classList.toggle('red', !!ticket.escalated);
      statusInput.value = ticket.status;
      box.innerHTML = messages.map((message) => `
        <div class="msg ${message.sender_id === user.id ? 'me' : ''}">
          <small>${esc(message.sender_name)} · ${message.sender_role === 'support' ? 'Support' : esc(message.sender_role)}</small><br>${esc(message.body)}
        </div>`).join('');
      box.scrollTop = box.scrollHeight;
      replyForm.classList.toggle('hidden', ticket.status === 'Resolved');
    }

    $('#ticketClose', d).onclick = () => d.close();
    escalationForm.onsubmit = async (e) => {
      e.preventDefault();
      const button = escalationForm.querySelector('button');
      button.disabled = true;
      try {
        const { ticket } = await api(`/support/tickets/${ticketId}`);
        await api(`/support/tickets/${ticketId}/escalation`, { method: 'PATCH', body: { escalated: !ticket.escalated } });
        toast(ticket.escalated ? 'Escalation removed' : 'Request escalated to Admin');
        await refresh();
        await loadTickets();
      } catch (ex) {
        toast(ex.message, true);
      } finally {
        button.disabled = false;
      }
    };
    statusForm.onsubmit = async (e) => {
      e.preventDefault();
      const button = statusForm.querySelector('button');
      button.disabled = true;
      try {
        await api(`/support/tickets/${ticketId}/status`, { method: 'PATCH', body: { status: statusInput.value } });
        toast('Request status updated');
        await refresh();
        await loadTickets();
      } catch (ex) {
        toast(ex.message, true);
      } finally {
        button.disabled = false;
      }
    };
    replyForm.onsubmit = async (e) => {
      e.preventDefault();
      const button = replyForm.querySelector('button');
      button.disabled = true;
      try {
        await api(`/support/tickets/${ticketId}/messages`, {
          method: 'POST',
          body: { message: replyForm.elements.message.value }
        });
        replyForm.reset();
        await refresh();
        await loadTickets();
      } catch (ex) {
        toast(ex.message, true);
      } finally {
        button.disabled = false;
      }
    };

    try { await refresh(); }
    catch (ex) { box.textContent = ex.message; }
  }

  list.addEventListener('click', (e) => {
    const button = e.target.closest('[data-ticket]');
    if (button) openTicket(button.dataset.ticket);
  });
  statusFilter.addEventListener('change', loadTickets);
  await loadTickets();
})();
