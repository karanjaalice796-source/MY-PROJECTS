(function () {
  const requestForm = $('#resetRequestForm');
  const confirmForm = $('#resetConfirmForm');
  const token = new URLSearchParams(location.search).get('token');
  if (token) {
    requestForm.classList.add('hidden');
    confirmForm.classList.remove('hidden');
    confirmForm.elements.token.value = token;
  }

  requestForm.onsubmit = async (e) => {
    e.preventDefault();
    const button = requestForm.querySelector('button');
    const message = $('#requestMessage');
    message.textContent = '';
    button.disabled = true;
    try {
      const result = await api('/auth/password-reset/request', {
        method: 'POST',
        body: Object.fromEntries(new FormData(requestForm))
      });
      message.textContent = result.message;
      message.classList.add('is-success');
    } catch (error) {
      message.textContent = error.message;
      message.classList.remove('is-success');
    } finally {
      button.disabled = false;
    }
  };

  confirmForm.onsubmit = async (e) => {
    e.preventDefault();
    const button = confirmForm.querySelector('button');
    const message = $('#confirmMessage');
    message.textContent = '';
    button.disabled = true;
    try {
      const result = await api('/auth/password-reset/confirm', {
        method: 'POST',
        body: Object.fromEntries(new FormData(confirmForm))
      });
      message.textContent = result.message;
      message.classList.add('is-success');
      confirmForm.reset();
    } catch (error) {
      message.textContent = error.message;
      message.classList.remove('is-success');
    } finally {
      button.disabled = false;
    }
  };
})();
