/**
 * EduLoan — utilitaires partagés par toutes les pages.
 * Exposés sous window.EduLoan : appels API, messages de formulaire,
 * dates, et rendu de l'étiquette d'inventaire (avec code-barres Code 39).
 */
(function () {
  'use strict';

  const STATUS = {
    disponible: 'Disponible',
    en_attente: 'Demande en attente',
    en_cours: 'Emprunté',
    refusee: 'Refusée',
    terminee: 'Rendu'
  };

  // Libellés des demandes (vue « Mes emprunts » et administration).
  const LOAN_STATUS = {
    en_attente: 'En attente',
    en_cours: 'En cours',
    refusee: 'Refusée',
    terminee: 'Terminée'
  };

  const dateTime = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
  const dateOnly = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });

  function formatDate(value, withTime = true) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return (withTime ? dateTime : dateOnly).format(date);
  }

  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (value === undefined || value === null || value === false) return;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key in node && typeof value !== 'string') node[key] = value;
      else node.setAttribute(key, value === true ? '' : value);
    });
    children.flat().forEach((child) => {
      if (child === null || child === undefined || child === false) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });
    return node;
  }

  // ===== API =====
  async function api(url, { method = 'GET', body, redirectOn401 } = {}) {
    const response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    if (response.status === 401 && redirectOn401) {
      window.location.href = `login.html?redirect=${encodeURIComponent(redirectOn401)}`;
      throw new Error('Votre session a expiré. Reconnectez-vous.');
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.success === false) {
      const error = new Error(data.error || 'Le serveur n’a pas pu traiter la demande. Réessayez.');
      error.status = response.status;
      throw error;
    }
    return data;
  }

  async function logout() {
    try {
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // La redirection suffit si le serveur est injoignable.
    }
    window.location.href = 'login.html';
  }

  // ===== Formulaires =====
  function errorFor(input) {
    return document.getElementById(`${input.id}-error`);
  }

  function fieldError(input, message) {
    if (!input) return;
    input.setAttribute('aria-invalid', 'true');
    const target = errorFor(input);
    if (target) target.textContent = message;
  }

  function clearFieldError(input) {
    if (!input) return;
    input.removeAttribute('aria-invalid');
    const target = errorFor(input);
    if (target) target.textContent = '';
  }

  function showAlert(alert, message) {
    if (!alert) return;
    alert.textContent = message;
    alert.hidden = false;
  }

  function hideAlert(...alerts) {
    alerts.forEach((alert) => {
      if (!alert) return;
      alert.hidden = true;
      alert.textContent = '';
    });
  }

  function setBusy(button, busy, busyLabel) {
    if (!button) return;
    if (!button.dataset.label) button.dataset.label = button.textContent.trim();
    button.disabled = busy;
    button.textContent = busy ? busyLabel : button.dataset.label;
  }

  const EYE_OPEN = '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>';
  const EYE_CLOSED = '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/>';

  function passwordToggle(button, input) {
    if (!button || !input) return;
    const icon = button.querySelector('svg');
    button.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.setAttribute('aria-pressed', String(show));
      button.setAttribute('aria-label', show ? 'Masquer le mot de passe' : 'Afficher le mot de passe');
      if (icon) icon.innerHTML = show ? EYE_CLOSED : EYE_OPEN;
    });
  }

  // ===== Code-barres Code 39 (lisible par une douchette) =====
  // 9 éléments par caractère, barre/espace alternés ; 1 = élément large.
  const CODE39 = {
    0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001',
    5: '100110000', 6: '001110000', 7: '000100101', 8: '100100100', 9: '001100100',
    A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000',
    F: '001011000', G: '000001101', H: '100001100', I: '001001100', J: '000011100',
    K: '100000011', L: '001000011', M: '101000010', N: '000010011', O: '100010010',
    P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110',
    U: '110000001', V: '011000001', W: '111000000', X: '010010001', Y: '110010000',
    Z: '011010000', '-': '010000101', '.': '110000100', ' ': '011000100', '*': '010010100'
  };
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function barcode(value) {
    const text = `*${String(value).toUpperCase().replace(/[^0-9A-Z. -]/g, '')}*`;
    const NARROW = 1;
    const WIDE = 3;
    const QUIET = 4;
    let x = QUIET;
    const bars = [];
    [...text].forEach((char, index) => {
      const pattern = CODE39[char];
      [...pattern].forEach((bit, i) => {
        const width = bit === '1' ? WIDE : NARROW;
        if (i % 2 === 0) bars.push([x, width]);
        x += width;
      });
      if (index < text.length - 1) x += NARROW;
    });
    x += QUIET;

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${x} 40`);
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.setAttribute('class', 'tag__barcode');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    bars.forEach(([left, width]) => {
      const rect = document.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', left);
      rect.setAttribute('width', width);
      rect.setAttribute('height', 40);
      rect.setAttribute('fill', 'currentColor');
      svg.append(rect);
    });
    return svg;
  }

  function statusChip(status, labels = STATUS) {
    return el('span', { class: `status status--${status}`, text: labels[status] || status });
  }

  // ===== Étiquette d'inventaire d'un PC =====
  function tag(pc, { headingLevel = 'h3', withAccessories = true, footer } = {}) {
    const node = el('article', { class: 'tag', 'aria-label': `${pc.name}, référence ${pc.id}` },
      el('div', { class: 'tag__head' }, el('span', { class: 'tag__hole', 'aria-hidden': 'true' }), 'Propriété EduLoan'),
      el('p', { class: 'tag__id' }, pc.id),
      barcode(pc.id),
      el(headingLevel, { class: 'tag__model', text: pc.name }),
      el('ul', { class: 'tag__specs' }, (pc.specs || []).map((spec) => el('li', { text: spec }))),
      withAccessories && pc.accessories ? el('p', { class: 'tag__extra', text: `Fourni avec : ${pc.accessories.toLowerCase()}` }) : null,
      el('div', { class: 'tag__foot' }, statusChip(pc.status || 'disponible'), footer || null)
    );
    return node;
  }

  window.EduLoan = {
    STATUS,
    LOAN_STATUS,
    formatDate,
    el,
    api,
    logout,
    fieldError,
    clearFieldError,
    showAlert,
    hideAlert,
    setBusy,
    passwordToggle,
    barcode,
    statusChip,
    tag
  };
})();
