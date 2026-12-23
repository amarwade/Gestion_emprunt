// Administration : statistiques, demandes de prêt, comptes, réinitialisation et création de comptes.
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
  const store = { loans: null, accounts: null, pcs: null };
  let loanFilter = null; // fixé au premier chargement : « À traiter » s'il y a des demandes en attente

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
      await loadPcs();
      await loadLoans();
      loansMessage.textContent = `${loan.pc_id} : ${result.message}`;
    } catch (error) {
      await loadPcs();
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

  const filterButtons = [...document.querySelectorAll('#loan-filter button')];
  const EMPTY_FILTER = {
    en_attente: 'Aucune demande à traiter.',
    en_cours: 'Aucun PC prêté en ce moment.',
    all: 'Aucune demande pour le moment.'
  };

  function renderLoans() {
    const data = store.loans || [];
    const visible = loanFilter === 'all' ? data : data.filter((loan) => loan.statut === loanFilter);
    filterButtons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filter === loanFilter)));
    loansList.replaceChildren(...visible.map(loanRow));
    loansMessage.textContent = visible.length ? '' : EMPTY_FILTER[loanFilter];
  }

  filterButtons.forEach((button) => button.addEventListener('click', () => {
    loanFilter = button.dataset.filter;
    loansMessage.textContent = '';
    renderLoans();
  }));

  async function loadLoans() {
    try {
      const { data } = await api('/api/admin/emprunts', { redirectOn401: REDIRECT });
      // Les demandes à traiter d'abord, puis les prêts en cours, puis l'historique.
      const order = { en_attente: 0, en_cours: 1, refusee: 2, terminee: 2 };
      data.sort((a, b) => (order[a.statut] - order[b.statut]) || b.date_demande.localeCompare(a.date_demande));
      store.loans = data;
      counts.pending = data.filter((loan) => loan.statut === 'en_attente').length;
      document.getElementById('n-en_attente').textContent = counts.pending;
      document.getElementById('n-en_cours').textContent = data.filter((loan) => loan.statut === 'en_cours').length;
      document.getElementById('n-all').textContent = data.length;
      if (!loanFilter) loanFilter = counts.pending ? 'en_attente' : 'all';
      renderLoans();
    } catch (error) {
      loansMessage.textContent = error.message;
    }
    updateSummary();
    renderStats();
  }

  async function loadPcs() {
    try {
      store.pcs = (await api('/api/pcs')).data;
    } catch {
      store.pcs = null;
    }
  }

  // ===== Statistiques =====
  // Tout est calculé ici à partir des listes déjà chargées : aucune route dédiée.
  const PARK_STATES = [
    { key: 'disponible', one: 'disponible', many: 'disponibles' },
    { key: 'en_attente', one: 'réservé', many: 'réservés' },
    { key: 'en_cours', one: 'emprunté', many: 'empruntés' }
  ];
  const PARK_LABEL = { disponible: 'Disponible', en_attente: 'Réservé', en_cours: 'Emprunté' };
  const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

  function renderPark() {
    const pcs = store.pcs;
    const strip = document.getElementById('park-strip');
    if (!pcs) {
      document.getElementById('park-summary').textContent = 'État du parc indisponible.';
      return;
    }
    strip.replaceChildren(...pcs.map((pc) => el('li', {
      class: `park__pc park__pc--${pc.status}`,
      title: `${pc.id} · ${pc.name}`
    },
    el('span', { class: 'park__id', text: pc.id }),
    el('span', { class: 'park__state', text: PARK_LABEL[pc.status] || pc.status }))));

    document.getElementById('park-legend').replaceChildren(...PARK_STATES.map((state) => {
      const n = pcs.filter((pc) => pc.status === state.key).length;
      return el('li', { class: `park-legend__item park-legend__item--${state.key}` }, plural(n, state.one, state.many));
    }));
    const out = pcs.filter((pc) => pc.status !== 'disponible').length;
    document.getElementById('park-summary').textContent = out ? `${out} PC sur ${pcs.length} ${out > 1 ? 'sont sortis ou réservés' : 'est sorti ou réservé'}.` : `Les ${pcs.length} PC sont disponibles.`;
  }

  function figure(value, label, detail) {
    return el('div', { class: 'figures__item' },
      el('dt', { text: label }),
      el('dd', { class: 'figures__value', text: value }),
      el('dd', { class: 'figures__detail', text: detail }));
  }

  function renderFigures() {
    const loans = store.loans;
    if (!loans) return;
    const accepted = loans.filter((loan) => loan.statut === 'en_cours' || loan.statut === 'terminee').length;
    const decided = accepted + loans.filter((loan) => loan.statut === 'refusee').length;
    const avg = loans.length ? Math.round(loans.reduce((sum, loan) => sum + loan.duree_jours, 0) / loans.length) : 0;
    const items = [
      figure(String(counts.pending), 'À traiter', counts.pending ? (counts.pending > 1 ? 'demandes en attente de réponse' : 'demande en attente de réponse') : 'rien en attente'),
      figure(decided ? `${Math.round((accepted / decided) * 100)} %` : '–', 'Taux d’acceptation',
        decided ? `${accepted} acceptée${accepted > 1 ? 's' : ''} sur ${decided} traitée${decided > 1 ? 's' : ''}` : 'aucune demande traitée'),
      figure(loans.length ? plural(avg, 'jour', 'jours') : '–', 'Durée moyenne demandée',
        loans.length ? `sur ${plural(loans.length, 'demande', 'demandes')}` : 'aucune demande')
    ];
    if (store.accounts) {
      const students = store.accounts.filter((account) => account.role !== 'admin');
      const borrowers = new Set(loans.map((loan) => loan.student_id));
      const active = students.filter((account) => borrowers.has(account.student_id)).length;
      items.push(figure(`${active} sur ${students.length}`, 'Étudiants emprunteurs', 'ont déjà fait au moins une demande'));
    }
    document.getElementById('figures').replaceChildren(...items);
  }

  function renderMonths() {
    const loans = store.loans;
    const chart = document.getElementById('chart-months');
    if (!loans) return;
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
      return { key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`, date, n: 0 };
    });
    const byKey = new Map(months.map((month) => [month.key, month]));
    loans.forEach((loan) => {
      const month = byKey.get(String(loan.date_demande).slice(0, 7));
      if (month) month.n += 1;
    });
    const max = Math.max(1, ...months.map((month) => month.n));
    const short = new Intl.DateTimeFormat('fr-FR', { month: 'short' });
    const long = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

    chart.setAttribute('aria-label', `Demandes par mois : ${months.map((m) => `${long.format(m.date)}, ${m.n}`).join(' ; ')}.`);
    chart.replaceChildren(...months.map((month, index) => {
      const last = index === months.length - 1;
      return el('div', { class: `col${last ? ' col--current' : ''}` },
        el('div', { class: 'col__plot' },
          el('span', { class: `col__value${last ? ' is-shown' : ''}`, text: month.n }),
          el('span', { class: 'col__bar', style: `height: ${(month.n / max) * 100}%` })),
        el('span', { class: 'col__label', text: short.format(month.date).replace('.', '') }),
        el('span', { class: 'col__tip', text: `${long.format(month.date)} : ${plural(month.n, 'demande', 'demandes')}` }));
    }));
  }

  function renderPcs() {
    const loans = store.loans;
    const list = document.getElementById('chart-pcs');
    if (!loans) return;
    const tally = new Map((store.pcs || []).map((pc) => [pc.id, { id: pc.id, name: pc.name, n: 0 }]));
    loans.forEach((loan) => {
      if (!tally.has(loan.pc_id)) tally.set(loan.pc_id, { id: loan.pc_id, name: loan.pc_name, n: 0 });
      tally.get(loan.pc_id).n += 1;
    });
    const rows = [...tally.values()].sort((a, b) => b.n - a.n || a.id.localeCompare(b.id));
    const max = Math.max(1, ...rows.map((row) => row.n));
    list.replaceChildren(...rows.map((row) => el('li', { class: 'hbar' },
      el('span', { class: 'hbar__label' }, el('strong', { text: row.id }), ` ${row.name}`),
      el('span', { class: 'hbar__track' }, el('span', { class: 'hbar__bar', style: `width: ${(row.n / max) * 100}%` })),
      el('span', { class: 'hbar__value', text: row.n }))));
  }

  function renderStats() {
    renderPark();
    renderFigures();
    renderMonths();
    renderPcs();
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
      store.accounts = data;
      counts.resets = data.filter((account) => account.reset_requested).length;
      renderAccounts();
    } catch (error) {
      accountsMessage.textContent = error.message;
    }
    updateSummary();
    renderFigures();
  }

  const accountSearch = document.getElementById('account-search');
  const normalize = (text) => String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  function renderAccounts() {
    const data = store.accounts || [];
    const typed = accountSearch.value.trim();
    const query = normalize(typed);
    const visible = query
      ? data.filter((account) => normalize(`${account.prenom} ${account.nom} ${account.nom} ${account.prenom} ${account.student_id}`).includes(query))
      : data;
    accountsList.replaceChildren(...visible.map(accountRow));
    if (!data.length) accountsMessage.textContent = 'Aucun compte.';
    else if (!visible.length) accountsMessage.textContent = `Aucun compte ne correspond à « ${typed} ».`;
    else accountsMessage.textContent = query ? `${visible.length} compte${visible.length > 1 ? 's' : ''} sur ${data.length}.` : '';
  }

  accountSearch.addEventListener('input', renderAccounts);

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

  await loadPcs();
  await Promise.all([loadLoans(), loadAccounts()]);
});
