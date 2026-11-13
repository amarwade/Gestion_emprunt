const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-me-in-production';
const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'eduloan.sid';
const DATA_DIR = path.join(__dirname, 'data');
const CSV_FILE = path.join(DATA_DIR, 'etudiants.csv');
const LOANS_FILE = path.join(DATA_DIR, 'emprunts.csv');
const DB_FILE = process.env.DB_FILE ? path.resolve(process.env.DB_FILE) : path.join(DATA_DIR, 'eduloan.sqlite');
const MIGRATIONS_DIR = path.join(DATA_DIR, 'migrations');
const LOANS_CSV_HEADER = 'id;student_id;pc_id;motif;duree_jours;statut;date_demande\n';
const AVAILABLE_PC_IDS = new Set(['EL-1042', 'EL-1215', 'EL-1108', 'EL-1302', 'EL-1411', 'EL-1504']);
const ACTIVE_LOAN_STATUSES = new Set(['en_attente', 'en_cours']);
const VALID_LOAN_STATUSES = new Set(['en_attente', 'en_cours', 'refusee', 'terminee']);
const db = new sqlite3.Database(DB_FILE);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de tentatives de connexion. Réessayez plus tard.'
  }
});

const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Trop de demandes de réinitialisation. Réessayez plus tard.'
  }
});

// Middleware
app.use(express.json());

// Configuration des sessions
app.use(session({
  secret: SESSION_SECRET,
  name: SESSION_COOKIE_NAME,
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    secure: isProduction,
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000 // 24 heures
  }
}));

function isAdministrator(req) {
  return req.session.student && req.session.student.role === 'admin';
}

function requireAdministrator(req, res, next) {
  if (!isAdministrator(req)) {
    if (req.path.startsWith('/api/')) {
      return res.status(403).json({ success: false, error: 'Accès réservé aux administrateurs.' });
    }
    if (req.session.student) return res.status(403).send('Accès réservé aux administrateurs.');
    return res.redirect('/login.html');
  }
  next();
}

// Bloquer l'accès direct aux pages admin et au fichier contenant les mots de passe.
app.use((req, res, next) => {
  let normalizedPath;
  try {
    normalizedPath = decodeURIComponent(req.path).replace(/\/+$/, '').toLowerCase();
  } catch {
    return res.sendStatus(400);
  }
  if (normalizedPath === '/admin' || normalizedPath === '/admin.html') {
    res.setHeader('Cache-Control', 'no-store');
    return requireAdministrator(req, res, next);
  }
  if (normalizedPath === '/data/etudiants.csv' || normalizedPath === '/data/emprunts.csv') {
    return res.sendStatus(404);
  }
  next();
});

app.use(express.static(__dirname, { extensions: ['html', 'htm'] }));

// Redirections conviviales (avec ou sans .html)
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'login.html')));
app.get('/inscription', (req, res) => res.sendFile(path.join(__dirname, 'inscription.html')));
app.get('/demande-pret', (req, res) => res.sendFile(path.join(__dirname, 'demande-pret.html')));
app.get('/espace-etudiant', (req, res) => res.sendFile(path.join(__dirname, 'espace-etudiant.html')));

// Formater la date en YYYY-MM-DD HH:mm:ss
function formatDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
}

function hashPassword(password) {
  return bcrypt.hashSync(String(password), 12);
}

function verifyPassword(storedPassword, candidatePassword) {
  if (!storedPassword || !candidatePassword) return false;
  if (storedPassword === candidatePassword) return true;

  try {
    return bcrypt.compareSync(candidatePassword, storedPassword);
  } catch (error) {
    return false;
  }
}

function runDb(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      return resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

function allDb(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) return reject(err);
      return resolve(rows || []);
    });
  });
}

async function runMigrations() {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    fs.mkdirSync(MIGRATIONS_DIR, { recursive: true });
  }

  await runDb(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const migrationFiles = fs.readdirSync(MIGRATIONS_DIR)
    .filter(file => file.endsWith('.sql'))
    .sort();

  for (const migrationFile of migrationFiles) {
    const migrationName = path.basename(migrationFile);
    const applied = await allDb('SELECT 1 FROM schema_migrations WHERE name = ? LIMIT 1', [migrationName]);
    if (applied.length > 0) continue;

    const migrationSql = fs.readFileSync(path.join(MIGRATIONS_DIR, migrationFile), 'utf8');
    await new Promise((resolve, reject) => {
      db.exec(migrationSql, (err) => {
        if (err) return reject(err);
        return resolve();
      });
    });

    await runDb('INSERT INTO schema_migrations (name) VALUES (?)', [migrationName]);
  }
}

async function initializeDatabase() {
  await runMigrations();

  const studentCountRow = await allDb('SELECT COUNT(*) AS total FROM students');
  const studentCount = Number(studentCountRow[0]?.total || 0);
  if (studentCount === 0 && fs.existsSync(CSV_FILE)) {
    const csvText = fs.readFileSync(CSV_FILE, 'utf8');
    const lines = csvText.split(/\r?\n/);
    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(';');
      if (parts.length >= 5) {
        const nom = (parts[0] || '').trim();
        const prenom = (parts[1] || '').trim();
        const studentId = (parts[2] || '').trim();
        const password = (parts[3] || '').trim();
        const dateInscription = (parts[4] || '').trim();
        const role = (parts[5] || 'etudiant').trim().toLowerCase();
        if (!nom || !prenom || !studentId || !password) continue;
        await runDb(
          'INSERT OR IGNORE INTO students (nom, prenom, student_id, password, dateInscription, role) VALUES (?, ?, ?, ?, ?, ?)',
          [nom, prenom, studentId, password, dateInscription, role]
        );
      }
    }
  }

  const loanCountRow = await allDb('SELECT COUNT(*) AS total FROM loans');
  const loanCount = Number(loanCountRow[0]?.total || 0);
  if (loanCount === 0 && fs.existsSync(LOANS_FILE)) {
    const csvText = fs.readFileSync(LOANS_FILE, 'utf8');
    const lines = csvText.split(/\r?\n/);
    for (let i = 1; i < lines.length; i += 1) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(';');
      if (parts.length >= 7) {
        const id = (parts[0] || '').trim();
        const studentId = (parts[1] || '').trim();
        const pcId = (parts[2] || '').trim();
        const motif = (parts[3] || '').trim();
        const dureeJours = Number(parts[4]);
        const statut = (parts[5] || '').trim();
        const dateDemande = (parts[6] || '').trim();
        if (!id || !studentId || !pcId || !motif || !statut || !dateDemande) continue;
        await runDb(
          'INSERT OR IGNORE INTO loans (id, student_id, pc_id, motif, duree_jours, statut, date_demande) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [id, studentId, pcId, motif, Number.isNaN(dureeJours) ? 0 : dureeJours, statut, dateDemande]
        );
      }
    }
  }
}

function readStudentsFromDB() {
  return allDb('SELECT nom, prenom, student_id, password, dateInscription, role FROM students ORDER BY dateInscription ASC');
}

function readLoansFromDB() {
  return allDb('SELECT id, student_id, pc_id, motif, duree_jours, statut, date_demande FROM loans ORDER BY date_demande DESC');
}

async function insertStudentIntoDB({ nom, prenom, student_id, password, role = 'etudiant' }) {
  const dateInscription = formatDate(new Date());
  await runDb(
    'INSERT INTO students (nom, prenom, student_id, password, dateInscription, role) VALUES (?, ?, ?, ?, ?, ?)',
    [nom, prenom, student_id, password, dateInscription, role]
  );
  return {
    nom,
    prenom,
    student_id,
    role,
    dateInscription
  };
}

async function insertLoanIntoDB(loan) {
  await runDb(
    'INSERT INTO loans (id, student_id, pc_id, motif, duree_jours, statut, date_demande) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [loan.id, loan.student_id, loan.pc_id, loan.motif, loan.duree_jours, loan.statut, loan.date_demande]
  );
}

// Lire les données étudiants depuis la base SQLite
async function readStudentsFromCSV() {
  const students = await readStudentsFromDB();
  return students.map(student => ({
    nom: student.nom,
    prenom: student.prenom,
    student_id: student.student_id,
    password: student.password,
    dateInscription: student.dateInscription,
    role: (student.role || 'etudiant').toLowerCase()
  }));
}

// Lire les identifiants existants depuis la base SQLite
async function getExistingStudentIds() {
  const students = await readStudentsFromCSV();
  return students.map(student => student.student_id);
}

async function readLoansFromCSV() {
  const loans = await readLoansFromDB();
  return loans.map(loan => ({
    id: loan.id,
    student_id: loan.student_id,
    pc_id: loan.pc_id,
    motif: loan.motif,
    duree_jours: Number(loan.duree_jours),
    statut: loan.statut,
    date_demande: loan.date_demande
  }));
}

async function readLoansForAdmin() {
  const [loans, students] = await Promise.all([
    readLoansFromCSV(),
    readStudentsFromCSV()
  ]);

  const studentMap = new Map(students.map(student => [student.student_id, student]));
  return loans.map(loan => {
    const student = studentMap.get(loan.student_id);
    return {
      id: loan.id,
      student_id: loan.student_id,
      etudiant: student ? `${student.prenom} ${student.nom}` : 'Étudiant inconnu',
      nom: student ? student.nom : '',
      prenom: student ? student.prenom : '',
      pc_id: loan.pc_id,
      motif: loan.motif,
      duree_jours: Number(loan.duree_jours),
      statut: loan.statut,
      date_demande: loan.date_demande
    };
  }).sort((a, b) => b.date_demande.localeCompare(a.date_demande));
}

async function getPcStatuses() {
  const loans = await readLoansFromCSV();
  const latestLoanByPc = new Map();
  loans.forEach(loan => latestLoanByPc.set(loan.pc_id, loan));

  return Array.from(AVAILABLE_PC_IDS, id => {
    const latestLoan = latestLoanByPc.get(id);
    const status = latestLoan && ACTIVE_LOAN_STATUSES.has(latestLoan.statut)
      ? latestLoan.statut
      : 'disponible';
    return { id, status };
  });
}

// ===== ROUTES API =====

// Route POST /api/login - Connexion étudiant
app.post('/api/login', loginLimiter, async (req, res) => {
  const { student_id, password } = req.body;

  if (!student_id || !password) {
    return res.status(400).json({
      success: false,
      error: 'L\'identifiant et le mot de passe sont obligatoires.'
    });
  }

  const students = await readStudentsFromCSV();
  const student = students.find(s => s.student_id === student_id);

  if (!student) {
    return res.status(401).json({
      success: false,
      error: 'Utilisateur inexistant. Vérifiez votre identifiant ou créez un compte.'
    });
  }

  if (!verifyPassword(student.password, password)) {
    return res.status(401).json({
      success: false,
      error: 'Mot de passe incorrect. Veuillez réessayer.'
    });
  }

  // Création de la session
  req.session.student = {
    student_id: student.student_id,
    nom: student.nom,
    prenom: student.prenom,
    role: student.role,
    dateConnexion: new Date()
  };

  console.log(`[LOGIN OK] Étudiant connecté : ${student_id} (${student.prenom} ${student.nom})`);

  return res.status(200).json({
    success: true,
    message: 'Connexion réussie !',
    data: {
      student_id: student.student_id,
      nom: student.nom,
      prenom: student.prenom,
      role: student.role
    }
  });
});

// Route POST /api/logout - Déconnexion
app.post('/api/logout', (req, res) => {
  if (req.session.student) {
    const student_id = req.session.student.student_id;
    req.session.destroy((err) => {
      if (err) {
        return res.status(500).json({
          success: false,
          error: 'Erreur lors de la déconnexion.'
        });
      }
      console.log(`[LOGOUT OK] Étudiant déconnecté : ${student_id}`);
      return res.status(200).json({
        success: true,
        message: 'Déconnexion réussie !'
      });
    });
  } else {
    return res.status(400).json({
      success: false,
      error: 'Aucune session active.'
    });
  }
});

// Route GET /api/check-session - Vérifier la session active
app.get('/api/check-session', (req, res) => {
  if (req.session.student) {
    return res.status(200).json({
      success: true,
      authenticated: true,
      student: req.session.student
    });
  } else {
    return res.status(200).json({
      success: true,
      authenticated: false
    });
  }
});

// Route POST /api/inscription : Inscription et ajout dans CSV
app.post('/api/inscription', async (req, res) => {
  const { nom, prenom, student_id, password } = req.body;

  if (!nom || !prenom || !student_id || !password) {
    return res.status(400).json({
      success: false,
      error: 'Tous les champs sont obligatoires.'
    });
  }

  if (password.length < 8) {
    return res.status(400).json({
      success: false,
      error: 'Le mot de passe doit contenir au moins 8 caractères.'
    });
  }

  const existingIds = await getExistingStudentIds();

  if (existingIds.includes(student_id)) {
    return res.status(409).json({
      success: false,
      error: 'Un compte existe déjà avec cet identifiant.'
    });
  }

  try {
    await insertStudentIntoDB({
      nom: String(nom).trim(),
      prenom: String(prenom).trim(),
      student_id: String(student_id).trim(),
      password: hashPassword(password),
      role: 'etudiant'
    });

    console.log(`[DB OK] Nouvel étudiant inscrit : ${student_id} (${prenom} ${nom})`);

    return res.status(200).json({
      success: true,
      message: 'Inscription réussie !',
      data: { nom, prenom, student_id }
    });
  } catch (error) {
    console.error('Erreur inscription:', error);
    return res.status(500).json({
      success: false,
      error: 'Erreur lors de l\'inscription.'
    });
  }
});

// Gestion des comptes réservée aux administrateurs.
app.get('/api/admin/accounts', requireAdministrator, async (req, res) => {
  const accounts = await readStudentsFromCSV();
  const sanitized = accounts.map(({ nom, prenom, student_id, role, dateInscription }) => ({
    nom,
    prenom,
    student_id,
    role,
    dateInscription
  }));
  return res.json({ success: true, data: sanitized });
});

app.get('/api/admin/emprunts', requireAdministrator, async (req, res) => {
  const loans = await readLoansForAdmin();
  return res.json({ success: true, data: loans });
});

app.patch('/api/admin/emprunts/:id', requireAdministrator, async (req, res) => {
  const loanId = String(req.params.id || '').trim();
  const requestedStatus = String(req.body?.statut || '').trim().toLowerCase();

  if (!loanId) {
    return res.status(400).json({ success: false, error: 'Identifiant de prêt invalide.' });
  }
  if (!VALID_LOAN_STATUSES.has(requestedStatus)) {
    return res.status(400).json({
      success: false,
      error: 'Le statut doit être l’un des suivants : en_attente, en_cours, refusee, terminee.'
    });
  }

  const loans = await readLoansFromCSV();
  const existingLoan = loans.find(loan => loan.id === loanId);
  if (!existingLoan) {
    return res.status(404).json({ success: false, error: 'Aucune demande de prêt trouvée pour cet identifiant.' });
  }

  await runDb('UPDATE loans SET statut = ? WHERE id = ?', [requestedStatus, loanId]);

  const updatedLoan = { ...existingLoan, statut: requestedStatus };
  return res.json({
    success: true,
    message: 'Le statut du prêt a été mis à jour.',
    data: updatedLoan
  });
});

app.post('/api/admin/accounts', requireAdministrator, async (req, res) => {
  const nom = String(req.body.nom || '').trim();
  const prenom = String(req.body.prenom || '').trim();
  const studentId = String(req.body.student_id || '').trim();
  const password = String(req.body.password || '');
  const role = String(req.body.role || 'etudiant').trim().toLowerCase();

  if (!nom || !prenom || !studentId || !password) {
    return res.status(400).json({ success: false, error: 'Tous les champs sont obligatoires.' });
  }
  if (!/^\d{7}$/.test(studentId)) {
    return res.status(400).json({ success: false, error: 'L’identifiant doit contenir 7 chiffres.' });
  }
  if (password.length < 8) {
    return res.status(400).json({ success: false, error: 'Le mot de passe doit contenir au moins 8 caractères.' });
  }
  if (!['etudiant', 'admin'].includes(role)) {
    return res.status(400).json({ success: false, error: 'Le rôle doit être étudiant ou administrateur.' });
  }
  if ([nom, prenom, studentId, password].some(value => /[;\r\n]/.test(value))) {
    return res.status(400).json({ success: false, error: 'Les champs ne peuvent pas contenir de point-virgule ou de retour à la ligne.' });
  }
  const existingIds = await getExistingStudentIds();
  if (existingIds.includes(studentId)) {
    return res.status(409).json({ success: false, error: 'Un compte existe déjà avec cet identifiant.' });
  }

  try {
    await insertStudentIntoDB({
      nom,
      prenom,
      student_id: studentId,
      password: hashPassword(password),
      role
    });
    return res.status(201).json({
      success: true,
      message: 'Compte créé avec succès.',
      data: { nom, prenom, student_id: studentId, role }
    });
  } catch (error) {
    console.error('Erreur création compte admin:', error);
    return res.status(500).json({ success: false, error: 'Erreur lors de la création du compte.' });
  }
});

app.get('/api/pcs', async (req, res) => {
  return res.json({ success: true, data: await getPcStatuses() });
});

app.get('/api/mes-emprunts', async (req, res) => {
  if (!req.session.student) {
    return res.status(401).json({
      success: false,
      error: 'Connectez-vous pour consulter vos demandes.'
    });
  }

  const loans = (await readLoansFromCSV())
    .filter(loan => loan.student_id === req.session.student.student_id)
    .sort((a, b) => b.date_demande.localeCompare(a.date_demande));
  return res.json({ success: true, data: loans });
});

app.post('/api/emprunts', async (req, res) => {
  if (!req.session.student) {
    return res.status(401).json({
      success: false,
      error: 'Connectez-vous pour envoyer une demande de prêt.'
    });
  }

  const body = req.body || {};
  const pcId = typeof body.pc_id === 'string' ? body.pc_id.trim() : '';
  const motif = typeof body.motif === 'string' ? body.motif.trim() : '';
  const duration = Number(body.duree_jours);

  if (!AVAILABLE_PC_IDS.has(pcId)) {
    return res.status(400).json({ success: false, error: 'Sélectionnez un PC valide du catalogue.' });
  }
  if (motif.length < 5 || /[;\r\n]/.test(motif)) {
    return res.status(400).json({
      success: false,
      error: 'Le motif doit contenir au moins 5 caractères et ne pas contenir de point-virgule ni de retour à la ligne.'
    });
  }
  if (!Number.isInteger(duration) || duration < 1 || duration > 60) {
    return res.status(400).json({
      success: false,
      error: 'La durée doit être un nombre entier compris entre 1 et 60 jours.'
    });
  }

  const loans = await readLoansFromCSV();
  const studentId = req.session.student.student_id;
  if (loans.some(loan =>
    loan.student_id === studentId && ACTIVE_LOAN_STATUSES.has(loan.statut)
  )) {
    return res.status(409).json({
      success: false,
      error: 'Vous avez déjà une demande en attente ou un emprunt en cours.'
    });
  }
  if (loans.some(loan =>
    loan.pc_id === pcId && ACTIVE_LOAN_STATUSES.has(loan.statut)
  )) {
    return res.status(409).json({
      success: false,
      error: 'Ce PC fait déjà l’objet d’une demande en attente ou d’un emprunt en cours.'
    });
  }

  const loan = {
    id: `EM-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    student_id: studentId,
    pc_id: pcId,
    motif,
    duree_jours: duration,
    statut: 'en_attente',
    date_demande: new Date().toISOString()
  };
  await insertLoanIntoDB(loan);

  return res.status(201).json({
    success: true,
    message: 'Votre demande a été enregistrée avec succès.',
    data: loan
  });
});

// Route POST /api/forgot-password - Demande de réinitialisation sécurisée
app.post('/api/forgot-password', passwordResetLimiter, async (req, res) => {
  const { student_id, nom, prenom } = req.body;

  if (!student_id || !nom || !prenom) {
    return res.status(400).json({
      success: false,
      error: 'Les informations sont obligatoires.'
    });
  }

  const students = await readStudentsFromCSV();
  const student = students.find(s => 
    s.student_id === student_id && 
    s.nom.toUpperCase() === nom.toUpperCase() && 
    s.prenom.toUpperCase() === prenom.toUpperCase()
  );

  if (!student) {
    return res.status(404).json({
      success: false,
      error: 'Étudiant non trouvé. Vérifiez vos informations.'
    });
  }

  console.log(`[FORGOT PASSWORD] Demande de réinitialisation pour : ${student_id} (${student.prenom} ${student.nom})`);

  return res.status(200).json({
    success: true,
    message: 'Si vos informations correspondent à un compte existant, un lien de réinitialisation a été envoyé.'
  });
});

// ===== SERVEUR =====

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Serveur EduLoan démarré sur http://localhost:${PORT}`);
      console.log(`Base de données SQLite : ${DB_FILE}`);
    });
  })
  .catch((error) => {
    console.error('Erreur d\'initialisation SQLite :', error);
    process.exit(1);
  });
