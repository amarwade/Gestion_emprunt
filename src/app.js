const crypto = require('crypto');
const path = require('path');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');

const { PCS, PC_IDS } = require('./catalog');
const { SQLiteSessionStore } = require('./session-store');
const { isUniqueViolation } = require('./db');
const validate = require('./validation');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const BCRYPT_ROUNDS = 12;
const ACTIVE_STATUSES = ['en_attente', 'en_cours'];
// Transitions autorisées pour l'administrateur : on ne revient jamais en arrière.
const LOAN_TRANSITIONS = {
  en_attente: ['en_cours', 'refusee'],
  en_cours: ['terminee'],
  refusee: [],
  terminee: []
};
const GENERIC_LOGIN_ERROR = 'Identifiant ou mot de passe incorrect.';
const RESET_REQUEST_MESSAGE = 'Si ces informations correspondent à un compte, votre demande a été transmise à l’administrateur, qui réinitialisera votre mot de passe.';

// Un hash factice permet de répondre en un temps comparable que le compte existe ou non.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), BCRYPT_ROUNDS);

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function securityHeaders(isProduction) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'"
  ].join('; ');

  return (req, res, next) => {
    res.set({
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
      'Cross-Origin-Opener-Policy': 'same-origin'
    });
    if (isProduction) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  };
}

function createApp({ db, sessionSecret, isProduction = false, trustProxy = false, cookieSecure = isProduction, rateLimits = {} }) {
  const app = express();
  const store = new SQLiteSessionStore(db);
  const limits = { login: 10, register: 20, reset: 10, ...rateLimits };

  app.disable('x-powered-by');
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders(isProduction));
  app.use(express.json({ limit: '20kb' }));
  app.use(session({
    name: 'eduloan.sid',
    secret: sessionSecret,
    store,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    proxy: Boolean(trustProxy),
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: cookieSecure,
      maxAge: 24 * 60 * 60 * 1000
    }
  }));

  const limiter = (max, windowMs, message) => rateLimit({
    windowMs,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, error: message }
  });
  const loginLimiter = limiter(limits.login, 15 * 60 * 1000, 'Trop de tentatives de connexion. Réessayez plus tard.');
  const registerLimiter = limiter(limits.register, 60 * 60 * 1000, 'Trop d’inscriptions depuis cette adresse. Réessayez plus tard.');
  const resetLimiter = limiter(limits.reset, 60 * 60 * 1000, 'Trop de demandes de réinitialisation. Réessayez plus tard.');

  // ===== Helpers =====
  const currentUser = req => req.session && req.session.student;
  const isAdmin = req => currentUser(req)?.role === 'admin';

  function requireLogin(req, res, next) {
    if (currentUser(req)) return next();
    return next(new HttpError(401, 'Connectez-vous pour continuer.'));
  }

  function requireAdmin(req, res, next) {
    if (!currentUser(req)) return next(new HttpError(401, 'Connectez-vous pour continuer.'));
    if (!isAdmin(req)) return next(new HttpError(403, 'Accès réservé aux administrateurs.'));
    return next();
  }

  const regenerateSession = req => new Promise((resolve, reject) => {
    req.session.regenerate(err => (err ? reject(err) : resolve()));
  });
  const saveSession = req => new Promise((resolve, reject) => {
    req.session.save(err => (err ? reject(err) : resolve()));
  });

  const findStudent = studentId => db.get(
    'SELECT nom, prenom, student_id, password, dateInscription, role FROM students WHERE student_id = ?',
    [studentId]
  );

  async function pcStatuses() {
    const rows = await db.all(
      `SELECT pc_id, statut FROM loans WHERE statut IN (${ACTIVE_STATUSES.map(() => '?').join(',')})`,
      ACTIVE_STATUSES
    );
    const byPc = new Map(rows.map(row => [row.pc_id, row.statut]));
    return PCS.map(pc => ({ ...pc, status: byPc.get(pc.id) || 'disponible' }));
  }

  const pcName = id => PCS.find(pc => pc.id === id)?.name || id;

  // ===== Pages protégées (redirection côté serveur, avant les fichiers statiques) =====
  const pageName = req => req.path.replace(/\/+$/, '').toLowerCase().replace(/\.html$/, '');

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let page;
    try {
      page = decodeURIComponent(pageName(req));
    } catch {
      return res.sendStatus(400);
    }

    if (page === '/admin') {
      res.set('Cache-Control', 'no-store');
      if (!currentUser(req)) return res.redirect('/login.html?redirect=admin.html');
      if (!isAdmin(req)) return res.status(403).send('Accès réservé aux administrateurs.');
    }
    if (page === '/espace-etudiant' || page === '/demande-pret') {
      res.set('Cache-Control', 'no-store');
      if (!currentUser(req)) return res.redirect(`/login.html?redirect=${page.slice(1)}.html`);
    }
    return next();
  });

  app.use(express.static(PUBLIC_DIR, { extensions: ['html'], dotfiles: 'ignore' }));

  // ===== API =====
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/health', asyncRoute(async (req, res) => {
    await db.get('SELECT 1 AS ok');
    res.json({ status: 'ok' });
  }));

  app.post('/api/login', loginLimiter, asyncRoute(async (req, res) => {
    const { student_id: rawId, password } = req.body || {};
    if (!validate.isString(rawId) || !validate.isString(password) || !rawId.trim() || !password) {
      throw new HttpError(400, 'L’identifiant et le mot de passe sont obligatoires.');
    }

    const student = await findStudent(rawId.trim());
    const passwordOk = await bcrypt.compare(password, student ? student.password : DUMMY_HASH).catch(() => false);
    if (!student || !passwordOk) throw new HttpError(401, GENERIC_LOGIN_ERROR);

    // Nouvel identifiant de session à chaque connexion (protection contre la fixation de session).
    await regenerateSession(req);
    req.session.student = {
      student_id: student.student_id,
      nom: student.nom,
      prenom: student.prenom,
      role: student.role
    };
    await saveSession(req);

    console.log(`[auth] connexion de ${student.student_id}`);
    res.json({ success: true, message: 'Connexion réussie !', data: req.session.student });
  }));

  app.post('/api/logout', (req, res, next) => {
    req.session.destroy(err => {
      if (err) return next(err);
      res.clearCookie('eduloan.sid');
      return res.json({ success: true, message: 'Déconnexion réussie !' });
    });
  });

  app.get('/api/check-session', (req, res) => {
    const student = currentUser(req);
    res.json(student ? { success: true, authenticated: true, student } : { success: true, authenticated: false });
  });

  app.post('/api/inscription', registerLimiter, asyncRoute(async (req, res) => {
    const body = req.body || {};
    const account = {
      nom: validate.personName(body.nom, 'Le nom'),
      prenom: validate.personName(body.prenom, 'Le prénom'),
      student_id: validate.studentId(body.student_id),
      password: validate.newPassword(body.password)
    };

    try {
      await db.run(
        'INSERT INTO students (nom, prenom, student_id, password, dateInscription, role) VALUES (?, ?, ?, ?, ?, ?)',
        [account.nom, account.prenom, account.student_id, await bcrypt.hash(account.password, BCRYPT_ROUNDS), new Date().toISOString(), 'etudiant']
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'Un compte existe déjà avec cet identifiant.');
      throw error;
    }

    console.log(`[auth] inscription de ${account.student_id}`);
    res.status(201).json({
      success: true,
      message: 'Inscription réussie !',
      data: { nom: account.nom, prenom: account.prenom, student_id: account.student_id }
    });
  }));

  app.post('/api/forgot-password', resetLimiter, asyncRoute(async (req, res) => {
    const body = req.body || {};
    const studentId = validate.studentId(body.student_id);
    const nom = validate.personName(body.nom, 'Le nom');
    const prenom = validate.personName(body.prenom, 'Le prénom');

    const student = await findStudent(studentId);
    const matches = student
      && student.nom.toLocaleUpperCase('fr') === nom.toLocaleUpperCase('fr')
      && student.prenom.toLocaleUpperCase('fr') === prenom.toLocaleUpperCase('fr');

    if (matches) {
      const pending = await db.get(
        'SELECT 1 AS ok FROM password_reset_requests WHERE student_id = ? AND handled_at IS NULL',
        [studentId]
      );
      if (!pending) {
        await db.run(
          'INSERT INTO password_reset_requests (student_id, requested_at) VALUES (?, ?)',
          [studentId, new Date().toISOString()]
        );
        console.log(`[auth] demande de réinitialisation pour ${studentId}`);
      }
    }

    // Même réponse dans tous les cas : on ne révèle pas si le compte existe.
    res.json({ success: true, message: RESET_REQUEST_MESSAGE });
  }));

  app.get('/api/pcs', asyncRoute(async (req, res) => {
    res.json({ success: true, data: await pcStatuses() });
  }));

  app.get('/api/mes-emprunts', requireLogin, asyncRoute(async (req, res) => {
    const loans = await db.all(
      'SELECT id, pc_id, motif, duree_jours, statut, date_demande FROM loans WHERE student_id = ? ORDER BY date_demande DESC',
      [currentUser(req).student_id]
    );
    res.json({ success: true, data: loans.map(loan => ({ ...loan, pc_name: pcName(loan.pc_id) })) });
  }));

  app.post('/api/emprunts', requireLogin, asyncRoute(async (req, res) => {
    const body = req.body || {};
    const pcId = validate.isString(body.pc_id) ? body.pc_id.trim() : '';
    if (!PC_IDS.has(pcId)) throw new HttpError(400, 'Sélectionnez un PC valide du catalogue.');
    const motif = validate.motif(body.motif);
    const days = validate.duration(body.duree_jours);
    const studentId = currentUser(req).student_id;

    const activeForStudent = await db.get(
      "SELECT 1 AS ok FROM loans WHERE student_id = ? AND statut IN ('en_attente', 'en_cours')",
      [studentId]
    );
    if (activeForStudent) throw new HttpError(409, 'Vous avez déjà une demande en attente ou un emprunt en cours.');

    const activeForPc = await db.get(
      "SELECT 1 AS ok FROM loans WHERE pc_id = ? AND statut IN ('en_attente', 'en_cours')",
      [pcId]
    );
    if (activeForPc) throw new HttpError(409, 'Ce PC fait déjà l’objet d’une demande en attente ou d’un emprunt en cours.');

    const loan = {
      id: `EM-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      student_id: studentId,
      pc_id: pcId,
      motif,
      duree_jours: days,
      statut: 'en_attente',
      date_demande: new Date().toISOString()
    };

    try {
      await db.run(
        'INSERT INTO loans (id, student_id, pc_id, motif, duree_jours, statut, date_demande) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [loan.id, loan.student_id, loan.pc_id, loan.motif, loan.duree_jours, loan.statut, loan.date_demande]
      );
    } catch (error) {
      // Deux demandes simultanées : l'index unique tranche.
      if (isUniqueViolation(error)) throw new HttpError(409, 'Ce PC ou votre compte a déjà une demande active.');
      throw error;
    }

    res.status(201).json({ success: true, message: 'Votre demande a été enregistrée avec succès.', data: loan });
  }));

  // ===== Administration =====
  app.get('/api/admin/accounts', requireAdmin, asyncRoute(async (req, res) => {
    const accounts = await db.all(`
      SELECT s.nom, s.prenom, s.student_id, s.role, s.dateInscription,
        EXISTS (
          SELECT 1 FROM password_reset_requests r WHERE r.student_id = s.student_id AND r.handled_at IS NULL
        ) AS reset_requested
      FROM students s
      ORDER BY s.dateInscription ASC
    `);
    res.json({
      success: true,
      data: accounts.map(account => ({ ...account, reset_requested: Boolean(account.reset_requested) }))
    });
  }));

  app.post('/api/admin/accounts', requireAdmin, asyncRoute(async (req, res) => {
    const body = req.body || {};
    const account = {
      nom: validate.personName(body.nom, 'Le nom'),
      prenom: validate.personName(body.prenom, 'Le prénom'),
      student_id: validate.studentId(body.student_id),
      password: validate.newPassword(body.password),
      role: validate.isString(body.role) ? body.role.trim().toLowerCase() : 'etudiant'
    };
    if (!['etudiant', 'admin'].includes(account.role)) throw new HttpError(400, 'Le rôle doit être étudiant ou administrateur.');

    try {
      await db.run(
        'INSERT INTO students (nom, prenom, student_id, password, dateInscription, role) VALUES (?, ?, ?, ?, ?, ?)',
        [account.nom, account.prenom, account.student_id, await bcrypt.hash(account.password, BCRYPT_ROUNDS), new Date().toISOString(), account.role]
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new HttpError(409, 'Un compte existe déjà avec cet identifiant.');
      throw error;
    }

    res.status(201).json({
      success: true,
      message: 'Compte créé avec succès.',
      data: { nom: account.nom, prenom: account.prenom, student_id: account.student_id, role: account.role }
    });
  }));

  app.post('/api/admin/accounts/:studentId/password', requireAdmin, asyncRoute(async (req, res) => {
    const studentId = validate.studentId(req.params.studentId);
    const password = validate.newPassword((req.body || {}).password);

    const result = await db.run(
      'UPDATE students SET password = ? WHERE student_id = ?',
      [await bcrypt.hash(password, BCRYPT_ROUNDS), studentId]
    );
    if (!result.changes) throw new HttpError(404, 'Aucun compte trouvé pour cet identifiant.');

    await db.run(
      'UPDATE password_reset_requests SET handled_at = ? WHERE student_id = ? AND handled_at IS NULL',
      [new Date().toISOString(), studentId]
    );
    // Les sessions ouvertes avec l'ancien mot de passe sont fermées (sauf celle de l'admin qui agit).
    await db.run(
      "DELETE FROM sessions WHERE json_extract(sess, '$.student.student_id') = ? AND sid <> ?",
      [studentId, req.sessionID]
    );

    console.log(`[admin] mot de passe réinitialisé pour ${studentId} par ${currentUser(req).student_id}`);
    res.json({ success: true, message: 'Mot de passe réinitialisé. Communiquez-le à l’étudiant de façon sûre.' });
  }));

  app.get('/api/admin/emprunts', requireAdmin, asyncRoute(async (req, res) => {
    const loans = await db.all(`
      SELECT l.id, l.student_id, l.pc_id, l.motif, l.duree_jours, l.statut, l.date_demande, s.nom, s.prenom
      FROM loans l
      LEFT JOIN students s ON s.student_id = l.student_id
      ORDER BY l.date_demande DESC
    `);
    res.json({
      success: true,
      data: loans.map(loan => ({
        ...loan,
        nom: loan.nom || '',
        prenom: loan.prenom || '',
        etudiant: loan.nom ? `${loan.prenom} ${loan.nom}` : 'Étudiant inconnu',
        pc_name: pcName(loan.pc_id)
      }))
    });
  }));

  app.patch('/api/admin/emprunts/:id', requireAdmin, asyncRoute(async (req, res) => {
    const loanId = String(req.params.id || '').trim();
    const body = req.body || {};
    const requested = validate.isString(body.statut) ? body.statut.trim().toLowerCase() : '';
    if (!Object.prototype.hasOwnProperty.call(LOAN_TRANSITIONS, requested)) {
      throw new HttpError(400, 'Le statut doit être l’un des suivants : en_attente, en_cours, refusee, terminee.');
    }

    const loan = await db.get(
      'SELECT id, student_id, pc_id, motif, duree_jours, statut, date_demande FROM loans WHERE id = ?',
      [loanId]
    );
    if (!loan) throw new HttpError(404, 'Aucune demande de prêt trouvée pour cet identifiant.');
    if (!LOAN_TRANSITIONS[loan.statut]?.includes(requested)) {
      throw new HttpError(409, `Impossible de passer une demande « ${loan.statut} » au statut « ${requested} ».`);
    }

    // La condition sur l'ancien statut évite d'écraser une modification concurrente.
    const result = await db.run('UPDATE loans SET statut = ? WHERE id = ? AND statut = ?', [requested, loanId, loan.statut]);
    if (!result.changes) throw new HttpError(409, 'La demande a été modifiée entre-temps. Actualisez la liste.');

    console.log(`[admin] prêt ${loanId} : ${loan.statut} -> ${requested} par ${currentUser(req).student_id}`);
    res.json({ success: true, message: 'Le statut du prêt a été mis à jour.', data: { ...loan, statut: requested } });
  }));

  // ===== Erreurs =====
  app.use('/api', (req, res, next) => next(new HttpError(404, 'Route API introuvable.')));

  app.use((req, res) => {
    res.status(404).type('text').send('Page introuvable.');
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message;
    if (err.type === 'entity.parse.failed') message = 'Corps de requête JSON invalide.';
    if (err.type === 'entity.too.large') message = 'Requête trop volumineuse.';
    if (status >= 500) {
      console.error('[erreur]', err);
      status = 500;
      message = 'Erreur interne du serveur.';
    }
    if (req.path.startsWith('/api/')) return res.status(status).json({ success: false, error: message });
    return res.status(status).type('text').send(message);
  });

  return { app, store };
}

async function ensureAdmin(db, { studentId, password, nom = 'Administrateur', prenom = 'EduLoan' }) {
  const existing = await db.get("SELECT 1 AS ok FROM students WHERE role = 'admin' LIMIT 1");
  if (existing) return false;
  if (!studentId || !password) {
    console.warn('[admin] Aucun administrateur. Définissez ADMIN_STUDENT_ID et ADMIN_PASSWORD pour en créer un au démarrage.');
    return false;
  }

  const id = validate.studentId(studentId);
  const pass = validate.newPassword(password);
  const taken = await db.get('SELECT 1 AS ok FROM students WHERE student_id = ?', [id]);
  if (taken) throw new Error(`ADMIN_STUDENT_ID ${id} est déjà utilisé par un compte étudiant.`);

  await db.run(
    'INSERT INTO students (nom, prenom, student_id, password, dateInscription, role) VALUES (?, ?, ?, ?, ?, ?)',
    [validate.personName(nom, 'Le nom'), validate.personName(prenom, 'Le prénom'), id, await bcrypt.hash(pass, BCRYPT_ROUNDS), new Date().toISOString(), 'admin']
  );
  console.log(`[admin] Compte administrateur ${id} créé.`);
  return true;
}

module.exports = { createApp, ensureAdmin, LOAN_TRANSITIONS };
