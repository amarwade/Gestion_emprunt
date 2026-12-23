// Inscription : mêmes règles que le serveur, puis POST /api/inscription.
const NAME_MAX = 60;
const PASSWORD_MIN = 8;

document.addEventListener('DOMContentLoaded', () => {
  const { api, fieldError, clearFieldError, showAlert, hideAlert, setBusy, passwordToggle } = window.EduLoan;
  const form = document.getElementById('register-form');
  const prenom = document.getElementById('prenom');
  const nom = document.getElementById('nom');
  const studentId = document.getElementById('student_id');
  const password = document.getElementById('password');
  const submit = document.getElementById('submit-btn');
  const formError = document.getElementById('form-error');
  const formSuccess = document.getElementById('form-success');
  const fields = [prenom, nom, studentId, password];

  passwordToggle(document.getElementById('toggle-password'), password);
  fields.forEach((input) => input.addEventListener('input', () => {
    clearFieldError(input);
    hideAlert(formError);
  }));

  function checkName(input, label) {
    const value = input.value.trim();
    if (!value) {
      fieldError(input, `Saisissez votre ${label}.`);
      return false;
    }
    if (value.length > NAME_MAX) {
      fieldError(input, `Votre ${label} ne doit pas dépasser ${NAME_MAX} caractères.`);
      return false;
    }
    return true;
  }

  function validate() {
    let valid = checkName(prenom, 'prénom');
    valid = checkName(nom, 'nom') && valid;
    const id = studentId.value.trim();
    if (!id) {
      fieldError(studentId, 'Saisissez votre identifiant étudiant.');
      valid = false;
    } else if (!/^\d{7}$/.test(id)) {
      fieldError(studentId, 'L’identifiant contient exactement 7 chiffres.');
      valid = false;
    }
    if (password.value.length < PASSWORD_MIN) {
      fieldError(password, `Choisissez un mot de passe d’au moins ${PASSWORD_MIN} caractères.`);
      valid = false;
    }
    if (!valid) form.querySelector('[aria-invalid="true"]')?.focus();
    return valid;
  }

  // Place l'erreur renvoyée par l'API sous le bon champ.
  function fieldForMessage(message) {
    const text = message.toLowerCase();
    if (text.includes('mot de passe')) return password;
    if (text.includes('identifiant') || text.includes('compte existe')) return studentId;
    if (text.includes('prénom')) return prenom;
    if (text.includes('nom')) return nom;
    return null;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    fields.forEach(clearFieldError);
    hideAlert(formError, formSuccess);
    if (!validate()) return;

    setBusy(submit, true, 'Création du compte…');
    try {
      await api('/api/inscription', {
        method: 'POST',
        body: { prenom: prenom.value.trim(), nom: nom.value.trim(), student_id: studentId.value.trim(), password: password.value }
      });
      showAlert(formSuccess, 'Compte créé. Vous pouvez maintenant vous connecter.');
      form.reset();
      setTimeout(() => { window.location.href = 'login.html'; }, 1400);
    } catch (error) {
      if (!error.status) {
        showAlert(formError, 'Le serveur ne répond pas : votre compte n’a pas été créé. Réessayez dans quelques instants.');
      } else {
        const field = fieldForMessage(error.message);
        if (field) {
          fieldError(field, error.message);
          field.focus();
        } else {
          showAlert(formError, error.message);
        }
      }
      setBusy(submit, false);
    }
  });
});
