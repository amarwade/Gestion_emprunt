// Espace étudiant : la demande en cours en premier, puis le parc, puis l'historique.
document.addEventListener('DOMContentLoaded', async () => {
  const { api, el, tag, statusChip, formatDate, logout, LOAN_STATUS } = window.EduLoan;
  const REDIRECT = 'espace-etudiant.html';
  const $ = (id) => document.getElementById(id);
  const plural = (n, word) => `${n} ${word}${n > 1 ? 's' : ''}`;

  $('logout-btn').addEventListener('click', logout);

  try {
    const session = await api('/api/check-session');
    if (!session.authenticated) {
      window.location.href = `login.html?redirect=${REDIRECT}`;
      return;
    }
    if (session.student.prenom) $('welcome').textContent = `Bonjour ${session.student.prenom}`;
  } catch {
    $('intro').textContent = 'Impossible de vérifier votre session. Rechargez la page.';
    return;
  }

  // ===== Fiche de la demande en cours =====
  function progress(statut, loan) {
    const steps = [
      { label: 'Demande envoyée', detail: formatDate(loan.date_demande, false) },
      { label: 'PC remis', detail: statut === 'en_attente' ? 'En attente de validation' : 'Prêt accepté' },
      { label: 'PC rendu', detail: statut === 'en_cours' ? `Prêt de ${plural(loan.duree_jours, 'jour')}` : '' }
    ];
    const current = statut === 'en_attente' ? 1 : 2;
    return el('ol', { class: 'progress', 'aria-label': 'Avancement de la demande' },
      steps.map((step, index) => el('li', {
        class: index < current ? 'is-done' : index === current ? 'is-current' : '',
        'aria-current': index === current ? 'step' : null
      }, step.label, step.detail ? el('span', { text: step.detail }) : null)));
  }

  function currentCard(loan, pc) {
    return el('article', { class: 'current__card' },
      el('p', { class: 'current__label', text: loan.statut === 'en_cours' ? 'Mon emprunt en cours' : 'Ma demande en cours' }),
      el('div', { class: 'current__pc' },
        el('img', { src: pc ? pc.image : null, alt: '' }),
        el('div', {},
          el('p', { class: 'current__id', text: loan.pc_id }),
          el('p', { class: 'current__model', text: loan.pc_name })),
        statusChip(loan.statut, LOAN_STATUS)),
      progress(loan.statut, loan),
      el('p', { class: 'current__meta', text: `Motif : ${loan.motif}` }));
  }

  // ===== Catalogue =====
  function card(pc, canRequest) {
    const action = pc.status === 'disponible' && canRequest
      ? el('a', { class: 'btn btn--primary btn--small', href: `demande-pret.html?pc=${encodeURIComponent(pc.id)}`, text: 'Demander', 'aria-label': `Demander le ${pc.name}` })
      : null;
    return el('div', { class: 'pc', 'data-status': pc.status },
      el('div', { class: 'pc__photo' }, el('img', { src: pc.image, alt: '', loading: 'lazy' })),
      tag(pc, { footer: action }));
  }

  function historyRow(loan, pc) {
    return el('li', { class: 'history__row' },
      el('img', { src: pc ? pc.image : null, alt: '' }),
      el('span', { class: 'history__pc' }, el('strong', { class: 'num', text: loan.pc_id }), ` ${loan.pc_name}`),
      el('span', { class: 'muted', text: plural(loan.duree_jours, 'jour') }),
      el('span', { class: 'muted', text: `Demandé le ${formatDate(loan.date_demande, false)}` }),
      statusChip(loan.statut, LOAN_STATUS));
  }

  try {
    const [pcs, loans] = await Promise.all([
      api('/api/pcs', { redirectOn401: REDIRECT }),
      api('/api/mes-emprunts', { redirectOn401: REDIRECT })
    ]);
    const catalog = new Map(pcs.data.map((pc) => [pc.id, pc]));
    const active = loans.data.find((loan) => loan.statut === 'en_attente' || loan.statut === 'en_cours');
    const free = pcs.data.filter((pc) => pc.status === 'disponible');
    const busy = pcs.data.filter((pc) => pc.status !== 'disponible');
    const past = loans.data.filter((loan) => loan !== active);

    $('new-request').hidden = Boolean(active) || !free.length;
    $('intro').textContent = active
      ? (active.statut === 'en_cours' ? 'Votre PC est prêté. Pensez à le rendre à la fin de la durée prévue.' : 'Votre demande est entre les mains d’un administrateur.')
      : free.length
        ? `${free.length} PC sur ${pcs.data.length} sont libres. Choisissez-en un ci-dessous : il vous sera réservé dès l’envoi de la demande.`
        : 'Tous les PC sont pris pour le moment. Un PC se libère à chaque retour : revenez un peu plus tard.';
    $('current').replaceChildren(...(active ? [currentCard(active, catalog.get(active.pc_id))] : []));
    $('current').hidden = !active;
    document.querySelector('.welcome').classList.toggle('welcome--compact', !active);

    $('free-count').textContent = `${free.length} sur ${pcs.data.length}`;
    $('free-grid').replaceChildren(...(free.length
      ? free.map((pc) => card(pc, !active))
      : [el('p', { class: 'pc-grid__message', text: 'Aucun PC n’est libre pour le moment.' })]));

    $('busy-section').hidden = !busy.length;
    $('busy-count').textContent = String(busy.length);
    $('busy-grid').replaceChildren(...busy.map((pc) => card(pc, false)));

    $('history-section').hidden = !past.length;
    $('history').replaceChildren(...past.map((loan) => historyRow(loan, catalog.get(loan.pc_id))));
  } catch (error) {
    $('intro').textContent = error.message;
    $('free-grid').replaceChildren(el('p', { class: 'pc-grid__message', text: error.message }));
  }
});
