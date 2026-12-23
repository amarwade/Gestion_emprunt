// Pages de connexion : l'étiquette suspendue montre un vrai PC du parc,
// de préférence un PC disponible. Purement décoratif (aria-hidden).
document.addEventListener('DOMContentLoaded', async () => {
  const holder = document.getElementById('auth-tag');
  if (!holder || !window.EduLoan) return;
  const { api, tag } = window.EduLoan;
  try {
    const { data } = await api('/api/pcs');
    const free = data.filter((pc) => pc.status === 'disponible');
    const pool = free.length ? free : data;
    const pc = pool[Math.floor(Math.random() * pool.length)];
    if (!pc) return;
    holder.replaceChildren(tag(pc, { withAccessories: false }));
    holder.classList.add('is-ready');
  } catch {
    holder.remove();
  }
});
