// Interface d'administration : comptes, réinitialisation des mots de passe
// et traitement des demandes de prêt. L'accès est vérifié côté serveur.

const STATUS_LABELS = {
  en_attente: 'En attente',
  en_cours: 'En cours',
  refusee: 'Refusée',
  terminee: 'Terminée'
};

// Doit rester aligné sur LOAN_TRANSITIONS (src/app.js).
const LOAN_ACTIONS = {
  en_attente: [
    { label: 'Accepter', statut: 'en_cours' },
    { label: 'Refuser', statut: 'refusee' }
  ],
  en_cours: [{ label: 'Clôturer', statut: 'terminee' }]
};

const dateFormatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' });

function formatDate(value) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
}

function cell(row, value) {
  const td = document.createElement('td');
  td.textContent = value;
  row.appendChild(td);
  return td;
}

document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('account-form');
  const list = document.getElementById('accounts-list');
  const listMessage = document.getElementById('list-message');
  const formMessage = document.getElementById('form-message');
  const createButton = document.getElementById('create-btn');
  const loansList = document.getElementById('loans-list');
  const loansMessage = document.getElementById('loans-message');
  const resetDialog = document.getElementById('reset-dialog');
  const resetForm = document.getElementById('reset-form');
  const resetTarget = document.getElementById('reset-target');
  const resetPassword = document.getElementById('reset-password');
  const resetMessage = document.getElementById('reset-message');
  const resetSubmit = document.getElementById('reset-submit');
  let resetStudentId = null;

  function showNotice(element, message, isError = false) {
    element.textContent = message;
    element.className = `notice ${isError ? 'error' : 'success'}`;
    element.hidden = false;
  }

  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      credentials: 'same-origin'
    });
    if (response.status === 401) {
      window.location.replace('login.html?redirect=admin.html');
      throw new Error('Session expirée.');
    }
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Une erreur est survenue.');
    return data;
  }

  try {
    const session = await api('/api/check-session');
    if (!session.authenticated || session.student?.role !== 'admin') {
      window.location.replace('login.html?redirect=admin.html');
      return;
    }
    const { prenom, nom, student_id: id } = session.student;
    document.getElementById('admin-welcome').textContent = `Connecté : ${[prenom, nom].filter(Boolean).join(' ') || id}`;
  } catch {
    window.location.replace('login.html?redirect=admin.html');
    return;
  }

  // ===== Comptes =====
  function openResetDialog(account) {
    resetStudentId = account.student_id;
    resetTarget.textContent = `${account.prenom} ${account.nom} (${account.student_id})`;
    resetForm.reset();
    resetMessage.hidden = true;
    resetSubmit.disabled = false;
    resetDialog.showModal();
    resetPassword.focus();
  }

  async function loadAccounts() {
    listMessage.textContent = 'Chargement des comptes…';
    try {
      const result = await api('/api/admin/accounts');
      list.replaceChildren();
      result.data.forEach(account => {
        const row = document.createElement('tr');
        cell(row, account.student_id);
        cell(row, account.nom);
        cell(row, account.prenom);

        const roleCell = cell(row, '');
        const badge = document.createElement('span');
        badge.className = 'role-badge';
        badge.textContent = account.role === 'admin' ? 'Administrateur' : 'Étudiant';
        roleCell.appendChild(badge);

        cell(row, formatDate(account.dateInscription));

        const actionCell = cell(row, '');
        const actions = document.createElement('div');
        actions.className = 'loan-actions';
        if (account.reset_requested) {
          const flag = document.createElement('span');
          flag.className = 'reset-badge';
          flag.textContent = 'Réinitialisation demandée';
          actions.appendChild(flag);
        }
        const resetButton = document.createElement('button');
        resetButton.type = 'button';
        resetButton.className = 'button button-secondary small';
        resetButton.textContent = 'Nouveau mot de passe';
        resetButton.setAttribute('aria-label', `Définir un nouveau mot de passe pour ${account.student_id}`);
        resetButton.addEventListener('click', () => openResetDialog(account));
        actions.appendChild(resetButton);
        actionCell.appendChild(actions);

        list.appendChild(row);
      });
      const pending = result.data.filter(account => account.reset_requested).length;
      listMessage.textContent = !result.data.length
        ? 'Aucun compte trouvé.'
        : pending ? `${pending} demande(s) de réinitialisation en attente.` : '';
    } catch (error) {
      listMessage.textContent = error.message;
    }
  }

  resetForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (event.submitter?.value === 'cancel') {
      resetDialog.close();
      return;
    }
    if (!resetForm.reportValidity()) return;
    resetSubmit.disabled = true;
    try {
      const result = await api(`/api/admin/accounts/${encodeURIComponent(resetStudentId)}/password`, {
        method: 'POST',
        body: JSON.stringify({ password: resetPassword.value })
      });
      resetDialog.close();
      await loadAccounts();
      listMessage.textContent = result.message;
    } catch (error) {
      showNotice(resetMessage, error.message, true);
      resetSubmit.disabled = false;
    }
  });
  resetDialog.addEventListener('close', () => {
    resetPassword.value = '';
    resetStudentId = null;
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    formMessage.hidden = true;
    if (!form.reportValidity()) return;
    createButton.disabled = true;
    const values = Object.fromEntries(new FormData(form).entries());
    try {
      const result = await api('/api/admin/accounts', {
        method: 'POST',
        body: JSON.stringify(values)
      });
      showNotice(formMessage, result.message || 'Compte créé.');
      form.reset();
      await loadAccounts();
    } catch (error) {
      showNotice(formMessage, error.message, true);
    } finally {
      createButton.disabled = false;
    }
  });

  // ===== Demandes de prêt =====
  async function updateLoanStatus(loanId, statut, button) {
    button.disabled = true;
    try {
      const result = await api(`/api/admin/emprunts/${encodeURIComponent(loanId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ statut })
      });
      await loadLoans();
      loansMessage.textContent = result.message || 'Statut mis à jour.';
    } catch (error) {
      loansMessage.textContent = error.message;
      await loadLoans(false);
    }
  }

  async function loadLoans(resetMessage = true) {
    if (resetMessage) loansMessage.textContent = 'Chargement des demandes…';
    try {
      const result = await api('/api/admin/emprunts');
      loansList.replaceChildren();
      if (!result.data.length) {
        loansMessage.textContent = 'Aucune demande de prêt pour le moment.';
        return;
      }

      result.data.forEach(loan => {
        const row = document.createElement('tr');
        row.dataset.loanId = loan.id;
        // Référence complète au survol ; on affiche la fin, celle que l'étudiant cite.
        const idCell = cell(row, `…${String(loan.id).slice(-8)}`);
        idCell.title = loan.id;
        idCell.className = 'cell-ref';
        cell(row, formatDate(loan.date_demande));
        cell(row, `${loan.etudiant} (${loan.student_id})`);
        cell(row, `${loan.pc_id} · ${loan.pc_name}`);
        cell(row, loan.motif).className = 'cell-wrap';
        cell(row, `${loan.duree_jours} j`);
        cell(row, STATUS_LABELS[loan.statut] || loan.statut);

        const actionCell = cell(row, '');
        const actions = document.createElement('div');
        actions.className = 'loan-actions';
        (LOAN_ACTIONS[loan.statut] || []).forEach(action => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'button button-secondary small';
          button.textContent = action.label;
          button.addEventListener('click', () => updateLoanStatus(loan.id, action.statut, button));
          actions.appendChild(button);
        });
        if (!actions.children.length) {
          const pill = document.createElement('span');
          pill.className = 'loan-status-pill';
          pill.textContent = 'Traité';
          actions.appendChild(pill);
        }
        actionCell.appendChild(actions);
        loansList.appendChild(row);
      });
      if (resetMessage) loansMessage.textContent = '';
    } catch (error) {
      loansMessage.textContent = error.message;
    }
  }

  document.getElementById('refresh-btn').addEventListener('click', loadAccounts);
  document.getElementById('refresh-loans-btn').addEventListener('click', () => loadLoans());
  document.getElementById('logout-btn').addEventListener('click', async () => {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // La redirection suffit si le serveur est injoignable.
    }
    window.location.replace('login.html');
  });

  await Promise.all([loadAccounts(), loadLoans()]);
});
