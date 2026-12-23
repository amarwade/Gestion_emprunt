// Espace étudiant : le parc (disponibilité réelle) et les emprunts du compte connecté.
document.addEventListener('DOMContentLoaded', async () => {
  const { api, el, tag, statusChip, formatDate, logout, LOAN_STATUS } = window.EduLoan;
  const grid = document.getElementById('pc-grid');
  const activeList = document.getElementById('active-loans');
  const requestList = document.getElementById('requests');
  const newRequest = document.getElementById('new-request');
  const intro = document.getElementById('intro');
  const REDIRECT = 'espace-etudiant.html';
  // Les PC libres d'abord, puis les réservés, puis les empruntés.
  const ORDER = { disponible: 0, en_attente: 1, en_cours: 2 };

  document.getElementById('logout-btn').addEventListener('click', logout);

  try {
    const session = await api('/api/check-session');
    if (!session.authenticated) {
      window.location.href = `login.html?redirect=${REDIRECT}`;
      return;
    }
    if (session.student.prenom) document.getElementById('welcome').textContent = `Bonjour ${session.student.prenom}`;
  } catch {
    grid.replaceChildren(el('p', { class: 'pc-grid__message', text: 'Impossible de vérifier votre session. Rechargez la page.' }));
    return;
  }

  function card(pc, canRequest) {
    const action = pc.status === 'disponible' && canRequest
      ? el('a', { class: 'btn btn--primary btn--small', href: `demande-pret.html?pc=${encodeURIComponent(pc.id)}`, text: 'Demander', 'aria-label': `Demander le ${pc.name}` })
      : null;
    return el('div', { class: 'pc', 'data-status': pc.status },
      el('div', { class: 'pc__photo' }, el('img', { src: pc.image, alt: '', loading: 'lazy' })),
      tag(pc, { footer: action }));
  }

  function slip(loan, catalog) {
    const pc = catalog.get(loan.pc_id);
    return el('article', { class: 'slip' },
      el('img', { class: 'slip__img', src: pc ? pc.image : null, alt: '' }),
      el('p', { class: 'slip__title' }, el('span', { class: 'num', text: loan.pc_id }), ` ${loan.pc_name}`),
      el('p', { class: 'slip__meta', text: `${loan.duree_jours} jour${loan.duree_jours > 1 ? 's' : ''}, demandé le ${formatDate(loan.date_demande, false)}` }),
      statusChip(loan.statut, LOAN_STATUS)
    );
  }

  try {
    const [pcs, loans] = await Promise.all([
      api('/api/pcs', { redirectOn401: REDIRECT }),
      api('/api/mes-emprunts', { redirectOn401: REDIRECT })
    ]);
    const catalog = new Map(pcs.data.map((pc) => [pc.id, pc]));
    const canRequest = !loans.data.some((loan) => loan.statut === 'en_attente' || loan.statut === 'en_cours');

    // Une seule demande active à la fois : on ne propose pas d'action impossible.
    newRequest.hidden = !canRequest;
    if (!canRequest) intro.textContent = 'Vous avez une demande ou un emprunt en cours : une nouvelle demande sera possible ensuite.';

    const sorted = [...pcs.data].sort((a, b) => ORDER[a.status] - ORDER[b.status]);
    grid.replaceChildren(...sorted.map((pc) => card(pc, canRequest)));

    const active = loans.data.filter((loan) => loan.statut === 'en_cours');
    const others = loans.data.filter((loan) => loan.statut !== 'en_cours');
    activeList.replaceChildren(...(active.length ? active.map((loan) => slip(loan, catalog)) : [el('p', { class: 'empty', text: 'Aucun PC emprunté en ce moment.' })]));
    requestList.replaceChildren(...(others.length ? others.map((loan) => slip(loan, catalog)) : [el('p', { class: 'empty', text: 'Pas encore de demande.' })]));
  } catch (error) {
    grid.replaceChildren(el('p', { class: 'pc-grid__message', text: error.message }));
    [activeList, requestList].forEach((list) => list.replaceChildren(el('p', { class: 'empty', text: error.message })));
  }
});
