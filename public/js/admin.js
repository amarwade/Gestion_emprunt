// Administration : demandes de prêt, comptes, réinitialisation et création de comptes.
// L'accès est aussi vérifié côté serveur.

// Doit rester aligné sur LOAN_TRANSITIONS (src/app.js).
const LOAN_ACTIONS = {
  en_attente: [
    { label: 'Accepter', statut: 'en_cours', primary: true },
    { label: 'Refuser', statut: 'refusee' }
  ],
  en_cours: [{ label: 'Clôturer', statut: 'terminee', primary: true }]
};

document.addEventListener('DOMContentLoaded', async () => {
  const { api, el, statusChip, formatDate, logout, fieldError, clearFieldError, showAlert, hideAlert, setBusy, LOAN_STATUS } = window.EduLoan;
  const REDIRECT = 'admin.html';
  const loansList = document.getElementById('loans-list');
  const loansMessage = document.getElementById('loans-message');
  const accountsList = document.getElementById('accounts-list');
  const accountsMessage = document.getElementById('accounts-message');
  const summary = document.getElementById('admin-summary');
  const counts = { pending: 0, resets: 0 };

  document.getElementById('logout-btn').addEventListener('click', logout);

  try {
    const session = await api('/api/check-session');
    if (!session.authenticated || session.student.role !== 'admin') {
      window.location.replace(`login.html?redirect=${REDIRECT}`);
      return;
    }
    const { prenom, nom, student_id: id } = session.student;
    document.getElementById('admin-name').textContent = [prenom, nom].filter(Boolean).join(' ') || id;
  } catch {
    window.location.replace(`login.html?redirect=${REDIRECT}`);
    return;
  }

  function updateSummary() {
    const parts = [];
    parts.push(counts.pending ? `${counts.pending} demande${counts.pending > 1 ? 's' : ''} de prêt à traiter` : 'Aucune demande de prêt à traiter');
    if (counts.resets) parts.push(`${counts.resets} mot${counts.resets > 1 ? 's' : ''} de passe à réinitialiser`);
    summary.textContent = `${parts.join(', ')}.`;
  }

  function cell(content, className) {
    return el('td', { class: className }, content);
  }

  // ===== Demandes de prêt =====
  async function changeStatus(loan, statut, button) {
    button.disabled = true;
    try {
      const result = await api(`/api/admin/emprunts/${encodeURIComponent(loan.id)}`, { method: 'PATCH', body: { statut }, redirectOn401: REDIRECT });
      await loadLoans();
      loansMessage.textContent = `${loan.pc_id} : ${result.message}`;
    } catch (error) {
      await loadLoans();
      loansMessage.textContent = error.message;
    }
  }

  function loanRow(loan) {
    const actions = el('div', { class: 'row-actions' });
    (LOAN_ACTIONS[loan.statut] || []).forEach((action) => {
      const button = el('button', {
        type: 'button',
        class: `btn btn--small ${action.primary ? 'btn--primary' : 'btn--outline'}`,
        text: action.label,
        'aria-label': `${action.label} la demande de ${loan.etudiant} pour ${loan.pc_id}`
      });
      button.addEventListener('click', () => changeStatus(loan, action.statut, button));
      actions.append(button);
    });

    return el('tr', {},
      cell(el('span', {}, el('span', { class: 'pc-ref', text: loan.pc_id }), el('br'), el('span', { class: 'muted small', text: loan.pc_name }))),
      cell(el('span', {}, loan.etudiant, el('br'), el('span', { class: 'muted small num', text: loan.student_id }))),
      cell(loan.motif, 'wrap'),
      cell(`${loan.duree_jours} j`, 'num'),
      cell(formatDate(loan.date_demande), 'num'),
      cell(statusChip(loan.statut, LOAN_STATUS)),
      cell(actions)
    );
  }

  async function loadLoans() {
    try {
      const { data } = await api('/api/admin/emprunts', { redirectOn401: REDIRECT });
      // Les demandes à traiter d'abord, puis les prêts en cours, puis l'historique.
      const order = { en_attente: 0, en_cours: 1, refusee: 2, terminee: 2 };
      data.sort((a, b) => (order[a.statut] - order[b.statut]) || b.date_demande.localeCompare(a.date_demande));
      loansList.replaceChildren(...data.map(loanRow));
      counts.pending = data.filter((loan) => loan.statut === 'en_attente').length;
      loansMessage.textContent = data.length ? '' : 'Aucune demande pour le moment.';
    } catch (error) {
      loansMessage.textContent = error.message;
    }
    updateSummary();
  }

  // ===== Comptes et réinitialisation =====
  const resetDialog = document.getElementById('reset-dialog');
  const resetForm = document.getElementById('reset-form');
  const resetPassword = document.getElementById('reset-password');
  const resetSubmit = document.getElementById('reset-submit');
  let resetAccount = null;

  function openReset(account) {
    resetAccount = account;
    document.getElementById('reset-target').textContent = `${account.prenom} ${account.nom} (${account.student_id})`;
    resetForm.reset();
    clearFieldError(resetPassword);
    setBusy(resetSubmit, false);
    resetDialog.showModal();
    resetPassword.focus();
  }

  resetPassword.addEventListener('input', () => clearFieldError(resetPassword));
  resetDialog.addEventListener('close', () => {
    resetPassword.value = '';
    resetAccount = null;
  });

  resetForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (event.submitter?.value === 'cancel') {
      resetDialog.close();
      return;
    }
    if (resetPassword.value.length < 8) {
      fieldError(resetPassword, 'Choisissez au moins 8 caractères.');
      resetPassword.focus();
      return;
    }
    setBusy(resetSubmit, true, 'Enregistrement…');
    try {
      const account = resetAccount;
      await api(`/api/admin/accounts/${encodeURIComponent(account.student_id)}/password`, {
        method: 'POST', body: { password: resetPassword.value }, redirectOn401: REDIRECT
      });
      resetDialog.close();
      await loadAccounts();
      accountsMessage.textContent = `Mot de passe de ${account.prenom} ${account.nom} réinitialisé. Remettez-le-lui en main propre.`;
    } catch (error) {
      fieldError(resetPassword, error.message);
      setBusy(resetSubmit, false);
    }
  });

  function accountRow(account) {
    const reset = el('button', {
      type: 'button',
      class: `btn btn--small ${account.reset_requested ? 'btn--primary' : 'btn--outline'}`,
      text: 'Nouveau mot de passe',
      'aria-label': `Définir un nouveau mot de passe pour ${account.prenom} ${account.nom}`
    });
    reset.addEventListener('click', () => openReset(account));

    return el('tr', {},
      cell(account.student_id, 'num'),
      cell(`${account.prenom} ${account.nom}`),
      cell(el('span', { class: `role${account.role === 'admin' ? ' role--admin' : ''}`, text: account.role === 'admin' ? 'Administrateur' : 'Étudiant' })),
      cell(formatDate(account.dateInscription, false), 'num'),
      cell(el('div', { class: 'row-actions' },
        account.reset_requested ? el('span', { class: 'flag', text: 'Mot de passe oublié' }) : null,
        reset))
    );
  }

  async function loadAccounts() {
    try {
      const { data } = await api('/api/admin/accounts', { redirectOn401: REDIRECT });
      data.sort((a, b) => Number(b.reset_requested) - Number(a.reset_requested));
      accountsList.replaceChildren(...data.map(accountRow));
      counts.resets = data.filter((account) => account.reset_requested).length;
      accountsMessage.textContent = data.length ? '' : 'Aucun compte.';
    } catch (error) {
      accountsMessage.textContent = error.message;
    }
    updateSummary();
  }

  // ===== Création de compte =====
  const createForm = document.getElementById('account-form');
  const createButton = document.getElementById('create-btn');
  const createSuccess = document.getElementById('create-success');
  const createError = document.getElementById('create-error');
  const createFields = {
    prenom: document.getElementById('new-prenom'),
    nom: document.getElementById('new-nom'),
    student_id: document.getElementById('new-id'),
    password: document.getElementById('new-password')
  };
  Object.values(createFields).forEach((input) => input.addEventListener('input', () => clearFieldError(input)));

  createForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(createSuccess, createError);
    const { prenom, nom, student_id: id, password } = createFields;
    let valid = true;
    if (!prenom.value.trim()) { fieldError(prenom, 'Saisissez le prénom.'); valid = false; }
    if (!nom.value.trim()) { fieldError(nom, 'Saisissez le nom.'); valid = false; }
    if (!/^\d{7}$/.test(id.value.trim())) { fieldError(id, 'L’identifiant contient 7 chiffres.'); valid = false; }
    if (password.value.length < 8) { fieldError(password, '8 caractères minimum.'); valid = false; }
    if (!valid) {
      createForm.querySelector('[aria-invalid="true"]')?.focus();
      return;
    }

    setBusy(createButton, true, 'Création…');
    try {
      const values = Object.fromEntries(new FormData(createForm).entries());
      values.student_id = values.student_id.trim();
      await api('/api/admin/accounts', { method: 'POST', body: values, redirectOn401: REDIRECT });
      showAlert(createSuccess, `Compte ${values.student_id} créé.`);
      createForm.reset();
      await loadAccounts();
    } catch (error) {
      if (error.status === 409) fieldError(id, error.message);
      else showAlert(createError, error.message);
    } finally {
      setBusy(createButton, false);
    }
  });

  await Promise.all([loadLoans(), loadAccounts()]);
});
