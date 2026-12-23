/**
 * Formulaire de demande de prêt.
 * Le catalogue et la disponibilité viennent de l'API (/api/pcs) :
 * seuls les PC libres peuvent être choisis.
 */

document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("loan-form");
  const pcOptions = document.getElementById("pc-options");
  const pcPicker = document.getElementById("pc-picker");
  const pcPickerTrigger = document.getElementById("pc-picker-trigger");
  const pcPickerValue = document.getElementById("pc-picker-value");
  const pcIdInput = document.getElementById("pc-id");
  const motifInput = document.getElementById("motif");
  const dureeInput = document.getElementById("duree");
  const globalError = document.getElementById("global-error");
  const globalInfo = document.getElementById("global-info");

  function clearFieldError(id) {
    const error = document.getElementById(id);
    if (error) {
      error.textContent = "";
      error.classList.remove("active");
    }
    if (id === "error-motif" && motifInput) motifInput.classList.remove("has-error");
    if (id === "error-duree" && dureeInput) dureeInput.classList.remove("has-error");
    if (id === "error-pc" && pcPickerTrigger) pcPickerTrigger.removeAttribute("aria-invalid");
  }

  function showFieldError(id, message, input) {
    const error = document.getElementById(id);
    if (error) {
      error.textContent = message;
      error.classList.add("active");
    }
    if (input) input.classList.add("has-error");
  }

  function clearMessages() {
    [globalError, globalInfo].forEach((alert) => {
      if (alert) {
        alert.hidden = true;
        alert.textContent = "";
      }
    });
  }

  function closePcOptions(returnFocus = false) {
    if (!pcOptions || !pcPickerTrigger) return;
    pcOptions.hidden = true;
    pcPickerTrigger.setAttribute("aria-expanded", "false");
    if (returnFocus) pcPickerTrigger.focus();
  }

  function selectPc(pc) {
    if (!pcOptions || !pcPickerValue || !pcIdInput) return;
    pcIdInput.value = pc.id;
    pcPickerValue.replaceChildren();

    const selectedDetails = document.createElement("span");
    selectedDetails.className = "pc-selected-details";
    const name = document.createElement("strong");
    name.textContent = pc.name;
    const meta = document.createElement("span");
    meta.textContent = `${pc.id} · ${pc.specs.join(" · ")}`;
    selectedDetails.append(name, meta);
    pcPickerValue.append(selectedDetails);
    pcPickerTrigger.classList.add("has-selection");

    pcOptions.querySelectorAll(".pc-option").forEach((option) => {
      const selected = option.dataset.pcId === pc.id;
      option.setAttribute("aria-selected", String(selected));
      option.classList.toggle("is-selected", selected);
    });
    closePcOptions();
    clearFieldError("error-pc");
  }

  function renderPcOptions(availablePcs) {
    if (!pcOptions || !pcPickerTrigger) return;
    const requestedPc = new URLSearchParams(window.location.search).get("pc");

    availablePcs.forEach((pc) => {
      const option = document.createElement("button");
      option.type = "button";
      option.className = "pc-option";
      option.setAttribute("role", "option");
      option.setAttribute("aria-selected", "false");
      option.dataset.pcId = pc.id;

      const image = document.createElement("img");
      image.className = "pc-option-image";
      image.src = pc.image;
      image.alt = "";
      image.loading = "lazy";

      const details = document.createElement("span");
      details.className = "pc-option-details";
      const name = document.createElement("strong");
      name.className = "pc-option-name";
      name.textContent = pc.name;
      const id = document.createElement("span");
      id.className = "pc-option-id";
      id.textContent = pc.id;
      const specs = document.createElement("span");
      specs.className = "pc-option-specs";
      specs.textContent = pc.specs.join(" · ");
      const indicator = document.createElement("span");
      indicator.className = "pc-option-indicator";
      indicator.setAttribute("aria-hidden", "true");
      indicator.textContent = "✓";

      details.append(name, id, specs);
      option.append(image, details, indicator);
      option.addEventListener("click", () => selectPc(pc));
      pcOptions.append(option);
    });

    const preselectedPc = availablePcs.find((pc) => pc.id === requestedPc);
    if (preselectedPc) selectPc(preselectedPc);
  }

  async function loadAvailablePcs() {
    pcPickerTrigger.disabled = true;
    try {
      const response = await fetch("/api/pcs", { credentials: "same-origin" });
      if (response.status === 401) {
        window.location.href = "login.html?redirect=demande-pret.html";
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Impossible de charger les disponibilités.");
      }
      const availablePcs = result.data.filter((pc) => pc.status === "disponible");
      const availableIds = new Set(availablePcs.map((pc) => pc.id));
      renderPcOptions(availablePcs);
      pcPickerTrigger.disabled = availablePcs.length === 0;
      if (!availablePcs.length && globalInfo) {
        globalInfo.textContent = "Aucun PC n’est disponible pour le moment.";
        globalInfo.hidden = false;
      }
      if (requestedPc && !availableIds.has(requestedPc) && globalInfo) {
        globalInfo.textContent = "Le PC choisi n’est plus disponible. Sélectionnez un autre appareil.";
        globalInfo.hidden = false;
      }
    } catch (error) {
      if (globalError) {
        globalError.textContent = error.message;
        globalError.hidden = false;
      }
    }
  }

  const requestedPc = new URLSearchParams(window.location.search).get("pc");
  loadAvailablePcs();

  pcPickerTrigger?.addEventListener("click", () => {
    const opening = pcOptions.hidden;
    pcOptions.hidden = !opening;
    pcPickerTrigger.setAttribute("aria-expanded", String(opening));
    if (opening) pcOptions.querySelector(".pc-option")?.focus();
  });

  pcOptions?.addEventListener("keydown", (event) => {
    const options = Array.from(pcOptions.querySelectorAll(".pc-option"));
    const currentIndex = options.indexOf(document.activeElement);
    let nextIndex = currentIndex;
    if (event.key === "ArrowDown") nextIndex = Math.min(currentIndex + 1, options.length - 1);
    else if (event.key === "ArrowUp") nextIndex = Math.max(currentIndex - 1, 0);
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = options.length - 1;
    else if (event.key === "Escape") {
      event.preventDefault();
      closePcOptions(true);
      return;
    } else return;
    event.preventDefault();
    options[nextIndex]?.focus();
  });

  document.addEventListener("pointerdown", (event) => {
    if (pcPicker && !pcPicker.contains(event.target) && pcOptions && !pcOptions.hidden) closePcOptions();
  });

  motifInput?.addEventListener("input", () => {
    clearFieldError("error-motif");
    clearMessages();
  });
  dureeInput?.addEventListener("input", () => {
    clearFieldError("error-duree");
    clearMessages();
  });

  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearMessages();
    clearFieldError("error-pc");
    clearFieldError("error-motif");
    clearFieldError("error-duree");

    const selectedPc = pcIdInput?.value;
    const motif = motifInput?.value.trim() || "";
    const duration = Number(dureeInput?.value);
    let isValid = true;

    if (!selectedPc) {
      showFieldError("error-pc", "Sélectionnez le PC que vous souhaitez emprunter.", pcPickerTrigger);
      isValid = false;
    }
    if (!motif) {
      showFieldError("error-motif", "Le motif de la demande est obligatoire.", motifInput);
      isValid = false;
    } else if (motif.length < 5) {
      showFieldError("error-motif", "Veuillez préciser votre motif (5 caractères minimum).", motifInput);
      isValid = false;
    } else if (motif.length > 300) {
      showFieldError("error-motif", "Le motif ne doit pas dépasser 300 caractères.", motifInput);
      isValid = false;
    }
    if (!dureeInput?.value) {
      showFieldError("error-duree", "La durée souhaitée est obligatoire.", dureeInput);
      isValid = false;
    } else if (!Number.isInteger(duration) || duration < 1 || duration > 60) {
      showFieldError("error-duree", "Saisissez une durée entière comprise entre 1 et 60 jours.", dureeInput);
      isValid = false;
    }

    if (!isValid) {
      form.querySelector(".field-error.active")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    submitButton.textContent = "Enregistrement...";

    try {
      const response = await fetch("/api/emprunts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          pc_id: selectedPc,
          motif,
          duree_jours: duration
        })
      });
      if (response.status === 401) {
        window.location.href = "login.html?redirect=demande-pret.html";
        return;
      }
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Impossible d’enregistrer votre demande.");
      }

      if (globalInfo) {
        globalInfo.textContent = `${result.message} Référence : ${result.data.id}. Suivez son statut dans « Mes emprunts ».`;
        globalInfo.hidden = false;
        globalInfo.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      submitButton.textContent = "Demande enregistrée";
    } catch (error) {
      if (globalError) {
        globalError.textContent = error.message || "Impossible de joindre le serveur.";
        globalError.hidden = false;
        globalError.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      submitButton.disabled = false;
      submitButton.textContent = "Envoyer la demande";
    }
  });
});
