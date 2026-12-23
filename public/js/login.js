// Connexion : vérification côté navigateur, puis POST /api/login.

// Pages vers lesquelles on peut revenir après connexion (évite les redirections ouvertes).
const ALLOWED_REDIRECTS = ['espace-etudiant.html', 'demande-pret.html', 'admin.html'];

function redirectTarget(role) {
  const requested = new URLSearchParams(window.location.search).get('redirect');
  if (ALLOWED_REDIRECTS.includes(requested) && (requested !== 'admin.html' || role === 'admin')) return requested;
  return role === 'admin' ? 'admin.html' : 'espace-etudiant.html';
}

document.addEventListener('DOMContentLoaded', () => {
  const { api, fieldError, clearFieldError, showAlert, hideAlert, setBusy, passwordToggle } = window.EduLoan;
  const form = document.getElementById('login-form');
  const studentId = document.getElementById('student_id');
  const password = document.getElementById('password');
  const submit = document.getElementById('submit-btn');
  const formError = document.getElementById('form-error');
  const formSuccess = document.getElementById('form-success');

  passwordToggle(document.getElementById('toggle-password'), password);
  [studentId, password].forEach((input) => input.addEventListener('input', () => {
    clearFieldError(input);
    hideAlert(formError);
  }));

  function validate() {
    let valid = true;
    const id = studentId.value.trim();
    if (!id) {
      fieldError(studentId, 'Saisissez votre identifiant étudiant.');
      valid = false;
    } else if (!/^\d{7}$/.test(id)) {
      fieldError(studentId, 'L’identifiant contient exactement 7 chiffres.');
      valid = false;
    }
    if (!password.value) {
      fieldError(password, 'Saisissez votre mot de passe.');
      valid = false;
    }
    if (!valid) form.querySelector('[aria-invalid="true"]')?.focus();
    return valid;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(formError, formSuccess);
    if (!validate()) return;

    setBusy(submit, true, 'Connexion…');
    try {
      const { data: user } = await api('/api/login', {
        method: 'POST',
        body: { student_id: studentId.value.trim(), password: password.value }
      });
      showAlert(formSuccess, `Bonjour ${user.prenom}, ouverture de votre espace…`);
      setTimeout(() => { window.location.href = redirectTarget(user.role); }, 500);
    } catch (error) {
      showAlert(formError, error.status ? error.message : 'Le serveur ne répond pas. Vérifiez votre connexion et réessayez.');
      setBusy(submit, false);
    }
  });
});
