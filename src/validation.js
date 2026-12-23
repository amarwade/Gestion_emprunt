// Règles de validation partagées par toutes les routes. Le frontend applique
// les mêmes règles pour le confort de l'utilisateur, mais seule celle-ci fait foi.

const STUDENT_ID_PATTERN = /^\d{7}$/;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72; // limite de bcrypt
const NAME_MAX = 60;
const MOTIF_MIN = 5;
const MOTIF_MAX = 300;
const DURATION_MIN = 1;
const DURATION_MAX = 60;

class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.status = 400;
  }
}

const isString = value => typeof value === 'string';

function requireString(value, label) {
  if (!isString(value) || !value.trim()) throw new ValidationError(`${label} est obligatoire.`);
  return value.trim();
}

function studentId(value) {
  const id = requireString(value, 'L’identifiant');
  if (!STUDENT_ID_PATTERN.test(id)) throw new ValidationError('L’identifiant doit contenir exactement 7 chiffres.');
  return id;
}

function personName(value, label) {
  const name = requireString(value, label);
  if (name.length > NAME_MAX) throw new ValidationError(`${label} ne doit pas dépasser ${NAME_MAX} caractères.`);
  if (/[\u0000-\u001f<>]/.test(name)) throw new ValidationError(`${label} contient des caractères non autorisés.`);
  return name;
}

function newPassword(value) {
  if (!isString(value) || !value) throw new ValidationError('Le mot de passe est obligatoire.');
  if (value.length < PASSWORD_MIN) throw new ValidationError(`Le mot de passe doit contenir au moins ${PASSWORD_MIN} caractères.`);
  if (Buffer.byteLength(value, 'utf8') > PASSWORD_MAX) throw new ValidationError(`Le mot de passe ne doit pas dépasser ${PASSWORD_MAX} octets.`);
  return value;
}

function motif(value) {
  const text = requireString(value, 'Le motif');
  if (text.length < MOTIF_MIN) throw new ValidationError(`Le motif doit contenir au moins ${MOTIF_MIN} caractères.`);
  if (text.length > MOTIF_MAX) throw new ValidationError(`Le motif ne doit pas dépasser ${MOTIF_MAX} caractères.`);
  return text;
}

function duration(value) {
  const days = Number(value);
  if (!Number.isInteger(days) || days < DURATION_MIN || days > DURATION_MAX) {
    throw new ValidationError(`La durée doit être un nombre entier compris entre ${DURATION_MIN} et ${DURATION_MAX} jours.`);
  }
  return days;
}

module.exports = {
  ValidationError,
  isString,
  studentId,
  personName,
  newPassword,
  motif,
  duration,
  STUDENT_ID_PATTERN
};
