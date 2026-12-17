(function () {
  const form = $('#contactForm');
  const result = $('#contactResult');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    result.textContent = '';
    try {
      const data = await api('/contact', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      result.textContent = data.message;
    } catch (error) {
      result.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
})();
