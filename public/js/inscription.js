/**
 * EduLoan — Inscription étudiant.
 * Le compte est créé par l'API (POST /api/inscription) ; aucune donnée n'est
 * conservée dans le navigateur. Les règles reprennent celles du serveur.
 */

const STUDENT_ID_PATTERN = /^\d{7}$/;
const PASSWORD_MIN = 8;
const NAME_MAX = 60;

document.addEventListener("DOMContentLoaded", () => {
  const registerForm = document.getElementById("register-form");
  const nomInput = document.getElementById("nom");
  const prenomInput = document.getElementById("prenom");
  const studentIdInput = document.getElementById("student_id");
  const passwordInput = document.getElementById("password");
  const togglePasswordBtn = document.getElementById("toggle-password");
  const eyeIcon = document.getElementById("eye-icon");
  const globalErrorAlert = document.getElementById("global-error");
  const globalSuccessAlert = document.getElementById("global-success");
  const submitBtn = document.getElementById("submit-btn");
  const fields = [nomInput, prenomInput, studentIdInput, passwordInput];

  // ===== Afficher / masquer le mot de passe =====
  if (togglePasswordBtn && passwordInput && eyeIcon) {
    togglePasswordBtn.addEventListener("click", () => {
      const isPassword = passwordInput.type === "password";
      passwordInput.type = isPassword ? "text" : "password";
      eyeIcon.innerHTML = isPassword
        ? '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'
        : '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
    });
  }

  // ===== Messages d'erreur =====
  function showFieldError(input, message) {
    if (!input) return;
    input.classList.add("has-error");
    input.setAttribute("aria-invalid", "true");
    const errorEl = document.getElementById(`error-${input.id}`);
    if (errorEl) {
      errorEl.textContent = message;
      errorEl.classList.add("active");
    }
  }

  function clearFieldError(input) {
    if (!input) return;
    input.classList.remove("has-error");
    input.removeAttribute("aria-invalid");
    const errorEl = document.getElementById(`error-${input.id}`);
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.classList.remove("active");
    }
  }

  function showGlobal(alert, message) {
    if (!alert) return;
    alert.textContent = message;
    alert.style.display = "block";
  }

  function clearAll() {
    fields.forEach(clearFieldError);
    [globalErrorAlert, globalSuccessAlert].forEach((alert) => {
      if (alert) {
        alert.style.display = "none";
        alert.textContent = "";
      }
    });
  }

  function setSubmitting(isSubmitting) {
    if (!submitBtn) return;
    submitBtn.disabled = isSubmitting;
    const label = submitBtn.querySelector("span");
    if (label) label.textContent = isSubmitting ? "Inscription en cours..." : "Créer mon compte";
  }

  fields.forEach((input) => {
    input?.addEventListener("input", () => {
      clearFieldError(input);
      if (globalErrorAlert) globalErrorAlert.style.display = "none";
    });
  });

  function validate({ nom, prenom, studentId, password }) {
    let valid = true;
    if (!nom) {
      showFieldError(nomInput, "Le nom est obligatoire.");
      valid = false;
    } else if (nom.length > NAME_MAX) {
      showFieldError(nomInput, `Le nom ne doit pas dépasser ${NAME_MAX} caractères.`);
      valid = false;
    }
    if (!prenom) {
      showFieldError(prenomInput, "Le prénom est obligatoire.");
      valid = false;
    } else if (prenom.length > NAME_MAX) {
      showFieldError(prenomInput, `Le prénom ne doit pas dépasser ${NAME_MAX} caractères.`);
      valid = false;
    }
    if (!studentId) {
      showFieldError(studentIdInput, "L'identifiant étudiant est obligatoire.");
      valid = false;
    } else if (!STUDENT_ID_PATTERN.test(studentId)) {
      showFieldError(studentIdInput, "L'identifiant doit contenir exactement 7 chiffres.");
      valid = false;
    }
    if (!password) {
      showFieldError(passwordInput, "Le mot de passe est obligatoire.");
      valid = false;
    } else if (password.length < PASSWORD_MIN) {
      showFieldError(passwordInput, `Le mot de passe doit contenir au moins ${PASSWORD_MIN} caractères.`);
      valid = false;
    }
    return valid;
  }

  // Associe l'erreur renvoyée par l'API au bon champ.
  function fieldForMessage(message) {
    const text = message.toLowerCase();
    if (text.includes("mot de passe")) return passwordInput;
    if (text.includes("identifiant") || text.includes("compte existe")) return studentIdInput;
    if (text.includes("prénom")) return prenomInput;
    if (text.includes("nom")) return nomInput;
    return null;
  }

  registerForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    clearAll();

    const values = {
      nom: nomInput?.value.trim() || "",
      prenom: prenomInput?.value.trim() || "",
      studentId: studentIdInput?.value.trim() || "",
      password: passwordInput?.value || ""
    };
    if (!validate(values)) return;

    setSubmitting(true);
    try {
      const response = await fetch("/api/inscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          nom: values.nom,
          prenom: values.prenom,
          student_id: values.studentId,
          password: values.password
        })
      });
      const result = await response.json().catch(() => ({}));

      if (!response.ok || !result.success) {
        const message = result.error || "L'inscription a échoué. Réessayez.";
        const field = fieldForMessage(message);
        if (field) showFieldError(field, message);
        showGlobal(globalErrorAlert, message);
        setSubmitting(false);
        return;
      }

      showGlobal(globalSuccessAlert, "Compte créé avec succès ! Redirection vers la page de connexion...");
      registerForm.reset();
      setTimeout(() => {
        window.location.href = "login.html";
      }, 1500);
    } catch (error) {
      showGlobal(globalErrorAlert, "Le serveur est momentanément inaccessible. Votre compte n'a pas été créé : réessayez plus tard.");
      setSubmitting(false);
    }
  });
});
