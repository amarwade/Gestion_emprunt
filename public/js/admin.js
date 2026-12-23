document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('account-form');
  const list = document.getElementById('accounts-list');
  const listMessage = document.getElementById('list-message');
  const formMessage = document.getElementById('form-message');
  const createButton = document.getElementById('create-btn');
  const loansList = document.getElementById('loans-list');
  const loansMessage = document.getElementById('loans-message');

  function showFormMessage(message, isError = false) {
    formMessage.textContent = message;
    formMessage.className = `notice ${isError ? 'error' : 'success'}`;
    formMessage.hidden = false;
  }

  function formatStatus(status) {
    const labels = {
      en_attente: 'En attente',
      en_cours: 'En cours',
      refusee: 'Refusée',
      terminee: 'Terminée'
    };
    return labels[status] || status;
  }

  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      credentials: 'same-origin'
    });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.error || 'Une erreur est survenue.');
    return data;
  }

  try {
    const session = await api('/api/check-session');
    if (!session.authenticated || session.student?.role !== 'admin') {
      window.location.replace('login.html');
      return;
    }
    document.getElementById('admin-welcome').textContent = `Connecté : ${session.student.prenom} ${session.student.nom}`;
  } catch {
    window.location.replace('login.html');
    return;
  }

  async function loadAccounts() {
    listMessage.textContent = 'Chargement des comptes…';
    try {
      const result = await api('/api/admin/accounts');
      list.replaceChildren();
      result.data.forEach(account => {
        const row = document.createElement('tr');
        [account.student_id, account.nom, account.prenom].forEach(value => {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.appendChild(cell);
        });
        const roleCell = document.createElement('td');
        const badge = document.createElement('span');
        badge.className = 'role-badge';
        badge.textContent = account.role === 'admin' ? 'Administrateur' : 'Étudiant';
        roleCell.appendChild(badge);
        row.appendChild(roleCell);
        const dateCell = document.createElement('td');
        dateCell.textContent = account.dateInscription || '—';
        row.appendChild(dateCell);
        list.appendChild(row);
      });
      listMessage.textContent = result.data.length ? '' : 'Aucun compte trouvé.';
    } catch (error) {
      listMessage.textContent = error.message;
    }
  }

  async function updateLoanStatus(loanId, statut) {
    try {
      const result = await api(`/api/admin/emprunts/${encodeURIComponent(loanId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ statut })
      });
      loansMessage.textContent = result.message || 'Statut mis à jour.';
      await loadLoans();
    } catch (error) {
      loansMessage.textContent = error.message;
    }
  }

  async function loadLoans() {
    loansMessage.textContent = 'Chargement des demandes…';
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

        const cells = [
          loan.id,
          `${loan.prenom || ''} ${loan.nom || ''}`.trim() || loan.student_id,
          loan.pc_id,
          loan.motif,
          `${loan.duree_jours} j`,
          formatStatus(loan.statut)
        ];

        cells.forEach(value => {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.appendChild(cell);
        });

        const actionCell = document.createElement('td');
        const actions = document.createElement('div');
        actions.className = 'loan-actions';

        const actionMap = {
          en_attente: [
            { label: 'Accepter', statut: 'en_cours' },
            { label: 'Refuser', statut: 'refusee' }
          ],
          en_cours: [
            { label: 'Clôturer', statut: 'terminee' }
          ],
          refusee: [],
          terminee: []
        };

        (actionMap[loan.statut] || []).forEach(action => {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'button button-secondary small';
          button.textContent = action.label;
          button.addEventListener('click', () => updateLoanStatus(loan.id, action.statut));
          actions.appendChild(button);
        });

        if (!actions.children.length) {
          const badge = document.createElement('span');
          badge.className = 'loan-status-pill';
          badge.textContent = 'Traité';
          actions.appendChild(badge);
        }

        actionCell.appendChild(actions);
        row.appendChild(actionCell);
        loansList.appendChild(row);
      });

      loansMessage.textContent = '';
    } catch (error) {
      loansMessage.textContent = error.message;
    }
  }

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
      showFormMessage(result.message || 'Compte créé.');
      form.reset();
      await loadAccounts();
    } catch (error) {
      showFormMessage(error.message, true);
    } finally {
      createButton.disabled = false;
    }
  });

  document.getElementById('refresh-btn').addEventListener('click', loadAccounts);
  document.getElementById('refresh-loans-btn').addEventListener('click', loadLoans);
  document.getElementById('logout-btn').addEventListener('click', async () => {
    try { await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' }); } catch {}
    localStorage.removeItem('eduloan_auth');
    localStorage.removeItem('eduloan_user');
    window.location.replace('login.html');
  });

  await Promise.all([loadAccounts(), loadLoans()]);
});
