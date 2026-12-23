// Mot de passe oublié : la demande est transmise à l'administrateur.
// La réponse est la même que le compte existe ou non.
document.addEventListener('DOMContentLoaded', () => {
  const { api, fieldError, clearFieldError, showAlert, hideAlert, setBusy } = window.EduLoan;
  const form = document.getElementById('forgot-password-form');
  const studentId = document.getElementById('student_id');
  const prenom = document.getElementById('prenom');
  const nom = document.getElementById('nom');
  const submit = document.getElementById('submit-btn');
  const formError = document.getElementById('form-error');
  const formSuccess = document.getElementById('form-success');
  const fields = [studentId, prenom, nom];

  fields.forEach((input) => input.addEventListener('input', () => {
    clearFieldError(input);
    hideAlert(formError);
  }));

  function validate() {
    let valid = true;
    if (!/^\d{7}$/.test(studentId.value.trim())) {
      fieldError(studentId, 'Saisissez votre identifiant de 7 chiffres.');
      valid = false;
    }
    if (!prenom.value.trim()) {
      fieldError(prenom, 'Saisissez votre prénom.');
      valid = false;
    }
    if (!nom.value.trim()) {
      fieldError(nom, 'Saisissez votre nom.');
      valid = false;
    }
    if (!valid) form.querySelector('[aria-invalid="true"]')?.focus();
    return valid;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(formError, formSuccess);
    if (!validate()) return;

    setBusy(submit, true, 'Envoi…');
    try {
      const result = await api('/api/forgot-password', {
        method: 'POST',
        body: { student_id: studentId.value.trim(), nom: nom.value.trim(), prenom: prenom.value.trim() }
      });
      showAlert(formSuccess, result.message);
      form.reset();
    } catch (error) {
      showAlert(formError, error.status ? error.message : 'Le serveur ne répond pas. Réessayez dans quelques instants.');
    } finally {
      setBusy(submit, false);
    }
  });
});
