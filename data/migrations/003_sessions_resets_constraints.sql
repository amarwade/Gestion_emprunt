-- Sessions persistantes (remplace le stockage en mémoire d'express-session).
CREATE TABLE IF NOT EXISTS sessions (
  sid TEXT PRIMARY KEY,
  sess TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);

-- Demandes de réinitialisation de mot de passe, traitées par un administrateur.
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  handled_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_reset_requests_pending ON password_reset_requests(student_id) WHERE handled_at IS NULL;

-- Au plus une demande active (en attente ou en cours) par PC et par étudiant.
-- Ces index ferment la fenêtre de concurrence entre la vérification et l'insertion.
CREATE UNIQUE INDEX IF NOT EXISTS ux_loans_active_pc ON loans(pc_id) WHERE statut IN ('en_attente', 'en_cours');
CREATE UNIQUE INDEX IF NOT EXISTS ux_loans_active_student ON loans(student_id) WHERE statut IN ('en_attente', 'en_cours');
