// Demande de prêt : choix d'un PC libre (boutons radio), motif et durée.
document.addEventListener('DOMContentLoaded', async () => {
  const { api, el, fieldError, clearFieldError, showAlert, hideAlert, setBusy, logout } = window.EduLoan;
  const form = document.getElementById('loan-form');
  const options = document.getElementById('pc-options');
  const motif = document.getElementById('motif');
  const duree = document.getElementById('duree');
  const submit = document.getElementById('submit-btn');
  const formError = document.getElementById('form-error');
  const formInfo = document.getElementById('form-info');
  const REDIRECT = 'demande-pret.html';
  const requested = new URLSearchParams(window.location.search).get('pc');

  document.getElementById('logout-btn').addEventListener('click', logout);

  function choice(pc) {
    const input = el('input', { type: 'radio', name: 'pc', value: pc.id, id: `pc-${pc.id}` });
    input.addEventListener('change', () => clearFieldError(options));
    return el('label', { class: 'choice', for: input.id },
      input,
      el('span', { class: 'choice__card' },
        el('img', { src: pc.image, alt: '', loading: 'lazy' }),
        el('span', { class: 'choice__text' },
          el('span', { class: 'choice__id', text: pc.id }),
          el('span', { class: 'choice__model', text: ` ${pc.name}` }),
          el('span', { class: 'choice__specs', text: ` ${pc.specs.join(', ')}` })
        ),
        el('span', { class: 'choice__check', 'aria-hidden': 'true' })
      )
    );
  }

  function lockForm(message) {
    showAlert(formInfo, message);
    form.querySelectorAll('input, textarea, button').forEach((control) => { control.disabled = true; });
  }

  try {
    const [pcs, loans] = await Promise.all([
      api('/api/pcs', { redirectOn401: REDIRECT }),
      api('/api/mes-emprunts', { redirectOn401: REDIRECT })
    ]);
    const free = pcs.data.filter((pc) => pc.status === 'disponible');
    options.replaceChildren(...free.map(choice));

    const active = loans.data.find((loan) => loan.statut === 'en_attente' || loan.statut === 'en_cours');
    if (active) {
      lockForm(`Vous avez déjà une demande active (${active.pc_id}, ${active.statut === 'en_cours' ? 'emprunt en cours' : 'en attente'}). Une nouvelle demande sera possible une fois celle-ci terminée ou refusée.`);
    } else if (!free.length) {
      options.replaceChildren(el('p', { class: 'muted', text: 'Aucun PC n’est libre pour le moment. Revenez un peu plus tard.' }));
      lockForm('Tous les PC sont réservés ou empruntés pour le moment.');
    } else if (requested) {
      const match = options.querySelector(`input[value="${CSS.escape(requested)}"]`);
      if (match) match.checked = true;
      else showAlert(formInfo, `Le PC ${requested} n’est plus libre. Choisissez-en un autre.`);
    }
  } catch (error) {
    options.replaceChildren();
    showAlert(formError, error.message);
  }

  motif.addEventListener('input', () => clearFieldError(motif));
  duree.addEventListener('input', () => clearFieldError(duree));

  function validate() {
    let valid = true;
    if (!form.querySelector('input[name="pc"]:checked')) {
      fieldError(options, 'Choisissez le PC que vous souhaitez emprunter.');
      valid = false;
    }
    const text = motif.value.trim();
    if (text.length < 5) {
      fieldError(motif, 'Décrivez votre besoin en 5 caractères au moins.');
      valid = false;
    } else if (text.length > 300) {
      fieldError(motif, 'Le motif ne doit pas dépasser 300 caractères.');
      valid = false;
    }
    const days = Number(duree.value);
    if (!duree.value || !Number.isInteger(days) || days < 1 || days > 60) {
      fieldError(duree, 'Indiquez un nombre entier de jours, entre 1 et 60.');
      valid = false;
    }
    if (!valid) {
      const first = form.querySelector('[aria-invalid="true"]');
      (first === options ? options.querySelector('input') : first)?.focus();
    }
    return valid;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideAlert(formError, formInfo);
    if (!validate()) return;

    setBusy(submit, true, 'Envoi…');
    try {
      const result = await api('/api/emprunts', {
        method: 'POST',
        redirectOn401: REDIRECT,
        body: {
          pc_id: form.querySelector('input[name="pc"]:checked').value,
          motif: motif.value.trim(),
          duree_jours: Number(duree.value)
        }
      });
      lockForm(`Demande envoyée pour ${result.data.pc_id}. Vous suivrez la réponse dans votre espace.`);
      formInfo.className = 'alert alert--success';
      submit.textContent = 'Demande envoyée';
      formInfo.append(' ', el('a', { href: 'espace-etudiant.html', text: 'Retour à mon espace' }));
    } catch (error) {
      showAlert(formError, error.message);
      setBusy(submit, false);
    }
  });
});
