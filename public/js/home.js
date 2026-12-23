// Accueil : le parc de PC affiché en direct, avec sa disponibilité réelle.
document.addEventListener('DOMContentLoaded', async () => {
  const { api, tag, el } = window.EduLoan;
  const grid = document.getElementById('parc-grid');
  const summary = document.getElementById('parc-summary');

  try {
    const { data: pcs } = await api('/api/pcs');
    grid.replaceChildren(...pcs.map((pc) => tag(pc, { withAccessories: false })));
    const free = pcs.filter((pc) => pc.status === 'disponible').length;
    summary.textContent = free === 0
      ? 'Tous les PC sont pris pour le moment.'
      : `${free} sur ${pcs.length} disponibles.`;
  } catch {
    grid.replaceChildren(el('p', { class: 'parc__message', text: 'Le parc ne peut pas être affiché pour le moment. Rechargez la page dans quelques instants.' }));
  }
});
