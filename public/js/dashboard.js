// Espace étudiant : catalogue construit depuis l'API (disponibilité réelle)
// et suivi des demandes du compte connecté. La page est protégée côté serveur.

const STATUS_LABELS = {
  en_attente: "En attente",
  en_cours: "En cours",
  refusee: "Refusée",
  terminee: "Terminée"
};

// Statut renvoyé par l'API -> filtre et libellé affichés sur la carte.
const AVAILABILITY = {
  disponible: { filter: "disponible", label: "Disponible", available: true },
  en_attente: { filter: "en_attente", label: "Demande en attente", available: false },
  en_cours: { filter: "emprunte", label: "Emprunté", available: false }
};

const dateFormatter = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short" });

function formatDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function getJson(url) {
  const response = await fetch(url, { credentials: "same-origin" });
  if (response.status === 401) {
    window.location.href = "login.html?redirect=espace-etudiant.html";
    throw new Error("Session expirée.");
  }
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.error || "Erreur de chargement.");
  return result;
}

document.addEventListener("DOMContentLoaded", async () => {
  const requestsContainer = document.getElementById("recent-requests-container");
  const activeLoansContainer = document.getElementById("active-loans-container");
  const pcGrid = document.getElementById("pc-grid");
  const searchInput = document.querySelector(".search input");
  const filterBtns = document.querySelectorAll(".filter");
  const sectionNavItems = document.querySelectorAll('.nav-item[href^="#"]');
  let currentFilter = "disponible";
  let searchQuery = "";
  let catalog = new Map();

  // ===== Session et en-tête =====
  let session;
  try {
    session = await getJson("/api/check-session");
  } catch (error) {
    [requestsContainer, activeLoansContainer].forEach((c) => { if (c) c.textContent = "Impossible de vérifier la session."; });
    return;
  }
  if (!session.authenticated) {
    window.location.href = "login.html?redirect=espace-etudiant.html";
    return;
  }

  const student = session.student;
  const displayName = [student.prenom, student.nom].filter(Boolean).join(" ") || student.student_id;
  const welcomeUser = document.getElementById("welcome-user");
  const userAvatar = document.getElementById("user-avatar");
  if (welcomeUser) welcomeUser.textContent = `Bonjour, ${displayName}`;
  if (userAvatar) {
    userAvatar.textContent = displayName.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    userAvatar.setAttribute("aria-label", `Profil de ${displayName}`);
  }

  document.getElementById("logout-btn")?.addEventListener("click", async () => {
    try {
      await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    } catch (e) {
      // La redirection suffit si le serveur est injoignable.
    }
    window.location.href = "login.html";
  });

  // ===== Filtres, recherche et navigation =====
  function updateCardsVisibility() {
    let visible = 0;
    pcGrid.querySelectorAll(".pc-card").forEach((card) => {
      const matchesFilter = currentFilter === "all" || card.dataset.status === currentFilter;
      const matchesSearch = !searchQuery || card.textContent.toLowerCase().includes(searchQuery);
      const show = matchesFilter && matchesSearch;
      card.classList.toggle("is-hidden", !show);
      if (show) visible += 1;
    });
    const empty = pcGrid.querySelector(".catalog-empty");
    if (empty) empty.hidden = visible > 0 || !catalog.size;
  }

  function selectFilter(filter) {
    currentFilter = filter;
    filterBtns.forEach((button) => {
      const active = button.dataset.filter === filter;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    updateCardsVisibility();
  }

  function syncSectionNavigation() {
    const activeHash = window.location.hash || "#pcs";
    sectionNavItems.forEach((item) => {
      item.classList.toggle("active-parent", item.getAttribute("href") === activeHash);
    });
  }

  filterBtns.forEach((button) => {
    button.addEventListener("click", () => {
      selectFilter(button.dataset.filter);
      if (window.location.hash !== "#pcs") window.location.hash = "#pcs";
    });
  });
  sectionNavItems.forEach((item) => {
    item.addEventListener("click", () => {
      if (item.dataset.nav === "pcs") selectFilter("disponible");
    });
  });
  window.addEventListener("hashchange", syncSectionNavigation);
  syncSectionNavigation();

  searchInput?.addEventListener("input", (event) => {
    searchQuery = event.target.value.trim().toLowerCase();
    updateCardsVisibility();
  });

  // ===== Fenêtre de détail d'un PC =====
  const modal = el("div", "modal-overlay");
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "modal-title");
  const modalCard = el("div", "modal-card");
  const modalClose = el("button", "modal-close", "×");
  modalClose.type = "button";
  modalClose.setAttribute("aria-label", "Fermer");
  const modalHeader = el("div", "modal-header");
  const modalIcon = el("div", "modal-icon");
  const modalImage = el("img");
  modalImage.alt = "";
  modalImage.style.cssText = "width:100%;height:100%;object-fit:contain;border-radius:8px;";
  modalIcon.append(modalImage);
  const modalHeading = el("div");
  const modalId = el("span", "modal-id");
  const modalTitle = el("h3", "modal-title");
  modalTitle.id = "modal-title";
  modalHeading.append(modalId, modalTitle);
  modalHeader.append(modalIcon, modalHeading);
  const modalBody = el("div", "modal-body");
  const modalSpecs = el("p", "modal-specs");
  const modalStatus = el("div", "modal-status-badge");
  modalBody.append(modalSpecs, modalStatus);
  const modalActions = el("div", "modal-actions");
  const modalCancel = el("button", "modal-btn secondary modal-cancel", "Fermer");
  modalCancel.type = "button";
  const modalConfirm = el("a", "modal-btn primary modal-confirm", "Faire une demande");
  modalActions.append(modalCancel, modalConfirm);
  modalCard.append(modalClose, modalHeader, modalBody, modalActions);
  modal.append(modalCard);
  document.body.append(modal);

  let lastTrigger = null;
  function closeModal() {
    modal.classList.remove("is-open");
    lastTrigger?.focus();
  }
  function openModal(pc, trigger) {
    lastTrigger = trigger;
    const availability = AVAILABILITY[pc.status] || AVAILABILITY.disponible;
    modalImage.src = pc.image;
    modalId.textContent = pc.id;
    modalTitle.textContent = pc.name;
    modalSpecs.textContent = `Spécifications : ${[...pc.specs, pc.accessories].filter(Boolean).join(" · ")}`;
    modalStatus.textContent = `Statut : ${availability.label}`;
    modalConfirm.href = `demande-pret.html?pc=${encodeURIComponent(pc.id)}`;
    modalConfirm.hidden = !availability.available;
    modal.classList.add("is-open");
    modalClose.focus();
  }
  modalClose.addEventListener("click", closeModal);
  modalCancel.addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => { if (event.target === modal) closeModal(); });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal.classList.contains("is-open")) closeModal();
  });

  // ===== Cartes du catalogue =====
  function renderCard(pc) {
    const availability = AVAILABILITY[pc.status] || AVAILABILITY.disponible;
    const card = el("article", "pc-card");
    card.dataset.pc = pc.id;
    card.dataset.status = availability.filter;

    const top = el("div", "pc-card-top");
    const icon = el("div", `pc-icon${pc.tone && pc.tone !== "default" ? ` ${pc.tone}` : ""}`);
    const image = el("img", "pc-img");
    image.src = pc.image;
    image.alt = pc.name;
    image.loading = "lazy";
    icon.append(image);
    const heading = el("div");
    heading.append(el("div", "pc-id", pc.id), el("h3", null, pc.name));
    top.append(icon, heading);

    const specs = el("div", "pc-specs");
    pc.specs.forEach((spec) => specs.append(el("span", null, spec)));
    if (pc.accessories) specs.append(el("span", "acc-badge", pc.accessories));

    const foot = el("div", "pc-card-foot");
    const badge = el("span", `availability ${availability.available ? "ok" : "busy"}`);
    badge.append(el("span", `dot ${availability.available ? "green" : "indigo"}`), document.createTextNode(` ${availability.label}`));
    const button = el("button", "voir-btn", "Voir");
    button.type = "button";
    button.setAttribute("aria-label", `Voir le détail de ${pc.name}`);
    button.addEventListener("click", () => openModal(pc, button));
    foot.append(badge, button);

    card.append(top, specs, foot);
    return card;
  }

  // ===== Demandes de l'étudiant =====
  function renderLoans(container, loans, emptyText, includeStatus) {
    if (!container) return;
    container.replaceChildren();
    if (!loans.length) {
      container.append(el("p", "catalog-message", emptyText));
      return;
    }
    loans.forEach((loan) => {
      const pc = catalog.get(loan.pc_id);
      const group = el("div", "group");
      const icon = el("div", "group-icon");
      if (pc) {
        const thumbnail = el("img", "group-img");
        thumbnail.src = pc.image;
        thumbnail.alt = "";
        icon.append(thumbnail);
      }
      const details = el("div");
      const status = STATUS_LABELS[loan.statut] || loan.statut;
      details.append(
        el("b", null, `${loan.pc_id} · ${loan.pc_name || pc?.name || "PC portable"}`),
        el("span", null, `${includeStatus ? `${status} · ` : ""}${loan.duree_jours} jour(s) · ${formatDate(loan.date_demande)}`)
      );
      if (loan.motif) details.append(el("span", null, `Motif : ${loan.motif}`));
      group.append(icon, details);
      container.append(group);
    });
  }

  try {
    const [pcsResult, loansResult] = await Promise.all([getJson("/api/pcs"), getJson("/api/mes-emprunts")]);
    catalog = new Map(pcsResult.data.map((pc) => [pc.id, pc]));

    pcGrid.replaceChildren(...pcsResult.data.map(renderCard));
    const empty = el("p", "catalog-message catalog-empty", "Aucun PC ne correspond à ce filtre.");
    empty.hidden = true;
    pcGrid.append(empty);
    selectFilter(currentFilter);

    const loans = loansResult.data;
    renderLoans(requestsContainer, loans.filter((loan) => loan.statut !== "en_cours"), "Aucune demande ni aucun historique.", true);
    renderLoans(activeLoansContainer, loans.filter((loan) => loan.statut === "en_cours"), "Aucun emprunt en cours.", false);
  } catch (error) {
    pcGrid.replaceChildren(el("p", "catalog-message", error.message));
    [requestsContainer, activeLoansContainer].forEach((container) => {
      if (container) container.textContent = error.message;
    });
  }
});
