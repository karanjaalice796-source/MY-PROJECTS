document.querySelectorAll('[data-toggle-password]').forEach((button) => {
  const input = button.parentElement.querySelector('input');
  const label = button.dataset.togglePassword || 'password';
  button.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    button.textContent = show ? 'Hide' : 'Show';
    button.setAttribute('aria-label', `${show ? 'Hide' : 'Show'} ${label}`);
  });
});

document.querySelectorAll('#registerForm, #loginForm').forEach((form) => {
  const isRegister = form.id === 'registerForm';
  const errorMessage = form.querySelector('[data-auth-error],#err');
  const button = form.querySelector('button[type="submit"],button:not([type])');

  if (!errorMessage || !button) return;
  if (new URLSearchParams(location.search).get('expired') && !isRegister) {
    errorMessage.textContent = 'Your session expired. Please log in again.';
  }

  if (isRegister && form.dataset.role === 'fundi') {
    api('/meta').then((meta) => {
      form.elements.skill.innerHTML = '<option value="">Choose your skill</option>' +
        meta.skills.map((skill) => `<option>${esc(skill)}</option>`).join('');
      $('#estates').innerHTML = meta.estates.map((estate) => `<option value="${esc(estate)}">`).join('');
    }).catch((error) => {
      errorMessage.textContent = `We could not load the registration form. ${error.message}`;
      button.disabled = true;
    });
  }

  form.onsubmit = async (event) => {
    event.preventDefault();
    errorMessage.textContent = '';
    button.disabled = true;
    try {
      if (isRegister) {
        const values = {};
        const uploads = {};
        for (const [key, value] of new FormData(form)) {
          if (typeof File !== 'undefined' && value instanceof File) {
            if (value.name) uploads[key] = value;
          } else {
            values[key] = value;
          }
        }
        const data = await api('/auth/register', { method: 'POST', body: values });
        setSession(data);
        if (data.user.role === 'fundi') {
          try {
            await api('/fundis/me', { method: 'PATCH', body: { bio: values.bio } });
            const photo = new FormData();
            photo.append('photo', uploads.photo);
            await api('/fundis/me/photo', { method: 'POST', form: photo });
            const documents = new FormData();
            documents.append('id_doc', uploads.id_doc);
            documents.append('certificate', uploads.certificate);
            await api('/fundis/me/verification', { method: 'POST', form: documents });
          } catch (uploadError) {
            errorMessage.textContent = `Your account was created, but the application files could not be uploaded: ${uploadError.message}. Continue to your dashboard and try again.`;
            button.textContent = 'Continue to dashboard';
            button.type = 'button';
            button.disabled = false;
            button.onclick = () => { location.href = '/dashboard.html'; };
            return;
          }
        }
        location.href = '/dashboard.html';
        return;
      }

      const body = Object.fromEntries(new FormData(form));
      const requiredRole = form.dataset.loginRole;
      if (requiredRole) body.required_role = requiredRole;
      const data = await api('/auth/login', { method: 'POST', body });
      setSession(data);
      location.href = data.user.role === 'admin'
        ? '/admin.html'
        : data.user.role === 'support'
          ? '/support.html'
          : '/dashboard.html';
    } catch (error) {
      if (error.status === 404 && !isRegister) {
        errorMessage.textContent = 'The login service is not available at this address. Start TengenezaHUB with npm start and open the URL it prints.';
      } else if (!error.status && !isRegister) {
        errorMessage.textContent = 'Cannot reach the login service. Start TengenezaHUB with npm start and check its PostgreSQL connection.';
      } else {
        errorMessage.textContent = error.message;
      }
      button.disabled = false;
    }
  };
});
