// Tests d'intégration de l'API EduLoan.
// Chaque exécution utilise une base SQLite temporaire et des comptes fictifs.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { openDatabase } = require('../src/db');
const { createApp, ensureAdmin } = require('../src/app');

const ADMIN = { studentId: '1000001', password: 'admin-test-password', nom: 'Admin', prenom: 'Test' };

let tmpDir;
let db;
let store;
let server;
let baseUrl;

// Petit client HTTP qui conserve le cookie de session, comme un navigateur.
class Client {
  constructor() {
    this.cookie = '';
  }

  async request(method, url, body, { raw = false } = {}) {
    const headers = {};
    if (this.cookie) headers.cookie = this.cookie;
    let payload;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = typeof body === 'string' ? body : JSON.stringify(body);
    }
    const response = await fetch(baseUrl + url, { method, headers, body: payload, redirect: 'manual' });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) this.cookie = setCookie.split(';')[0];
    if (raw) return response;
    const text = await response.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers };
  }

  get(url, options) { return this.request('GET', url, undefined, options); }
  post(url, body, options) { return this.request('POST', url, body, options); }
  patch(url, body) { return this.request('PATCH', url, body); }
}

async function register(client, account) {
  return client.post('/api/inscription', account);
}

async function loggedIn(studentId, password) {
  const client = new Client();
  const res = await client.post('/api/login', { student_id: studentId, password });
  assert.equal(res.status, 200, `connexion de ${studentId} : ${JSON.stringify(res.data)}`);
  return client;
}

before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eduloan-test-'));
  db = openDatabase(path.join(tmpDir, 'test.sqlite'));
  await db.migrate();
  await ensureAdmin(db, ADMIN);
  ({ app: server, store } = createApp({
    db,
    sessionSecret: 'secret-de-test-suffisamment-long-pour-la-config',
    rateLimits: { login: 1000, register: 1000, reset: 1000 }
  }));
  server = await new Promise(resolve => {
    const listener = server.listen(0, '127.0.0.1', () => resolve(listener));
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const anonymous = new Client();
  for (const account of [
    { nom: 'Diallo', prenom: 'Awa', student_id: '2000001', password: 'etudiant-1-password' },
    { nom: 'Sow', prenom: 'Moussa', student_id: '2000002', password: 'etudiant-2-password' },
    { nom: 'Ndiaye', prenom: 'Fatou', student_id: '2000003', password: 'etudiant-3-password' }
  ]) {
    const res = await register(anonymous, account);
    assert.equal(res.status, 201);
  }
});

after(async () => {
  await new Promise(resolve => server.close(resolve));
  store.close();
  await db.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

// ===== Exposition des fichiers =====

test('seuls les fichiers de public/ sont servis', async () => {
  const client = new Client();
  for (const url of ['/server.js', '/package.json', '/data/eduloan.sqlite', '/src/app.js', '/tests/api.test.js', '/.env', '/data/migrations/001_init_schema.sql']) {
    const res = await client.get(url);
    assert.equal(res.status, 404, `${url} ne doit pas être servi`);
  }
  assert.equal((await client.get('/')).status, 200);
  assert.equal((await client.get('/login.html')).status, 200);
  assert.equal((await client.get('/api/health')).data.status, 'ok');
});

test('les en-têtes de sécurité sont présents', async () => {
  const res = await new Client().get('/');
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('les pages protégées redirigent vers la connexion', async () => {
  const anonymous = new Client();
  for (const [url, target] of [
    ['/espace-etudiant.html', '/login.html?redirect=espace-etudiant.html'],
    ['/demande-pret', '/login.html?redirect=demande-pret.html'],
    ['/admin.html', '/login.html?redirect=admin.html'],
    ['/ADMIN', '/login.html?redirect=admin.html']
  ]) {
    const res = await anonymous.get(url);
    assert.equal(res.status, 302, url);
    assert.equal(res.headers.get('location'), target, url);
  }

  const student = await loggedIn('2000003', 'etudiant-3-password');
  assert.equal((await student.get('/espace-etudiant.html')).status, 200);
  assert.equal((await student.get('/admin.html')).status, 403);

  const admin = await loggedIn(ADMIN.studentId, ADMIN.password);
  assert.equal((await admin.get('/admin.html')).status, 200);
});

// ===== Authentification =====

test('connexion : le hash stocké n’est pas accepté comme mot de passe', async () => {
  const { password: hash } = await db.get('SELECT password FROM students WHERE student_id = ?', ['2000001']);
  assert.match(hash, /^\$2[aby]\$/);
  const res = await new Client().post('/api/login', { student_id: '2000001', password: hash });
  assert.equal(res.status, 401);
});

test('connexion : même erreur pour un compte inconnu et un mauvais mot de passe', async () => {
  const unknown = await new Client().post('/api/login', { student_id: '9999999', password: 'peu-importe-123' });
  const wrong = await new Client().post('/api/login', { student_id: '2000001', password: 'mauvais-mot-de-passe' });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.deepEqual(unknown.data, wrong.data);
});

test('connexion, session puis déconnexion', async () => {
  const client = await loggedIn('2000001', 'etudiant-1-password');
  const session = await client.get('/api/check-session');
  assert.equal(session.data.authenticated, true);
  assert.equal(session.data.student.student_id, '2000001');
  assert.equal(session.data.student.password, undefined);

  assert.equal((await client.post('/api/logout')).status, 200);
  assert.equal((await client.get('/api/check-session')).data.authenticated, false);
  assert.equal((await client.get('/api/mes-emprunts')).status, 401);
});

test('les entrées non textuelles ou invalides donnent 400 sans faire tomber le serveur', async () => {
  const client = new Client();
  const cases = [
    ['/api/login', { student_id: 2000001, password: ['x'] }],
    ['/api/login', {}],
    ['/api/forgot-password', { student_id: '2000001', nom: 123, prenom: 'Awa' }],
    ['/api/forgot-password', { student_id: { $gt: '' }, nom: 'Diallo', prenom: 'Awa' }],
    ['/api/inscription', { nom: ['Diallo'], prenom: 'Awa', student_id: '2000009', password: 'etudiant-9-password' }],
    ['/api/login', '{"student_id": '],
    ['/api/login', 'null']
  ];
  for (const [url, body] of cases) {
    const res = await client.post(url, body);
    assert.equal(res.status, 400, `${url} ${JSON.stringify(body)} -> ${res.status}`);
    assert.equal(res.data.success, false);
  }
  const tooBig = await client.post('/api/login', { student_id: '2000001', password: 'x'.repeat(30 * 1024) });
  assert.equal(tooBig.status, 413);
  assert.equal((await client.get('/api/health')).status, 200);
});

// ===== Inscription =====

test('inscription : validation et unicité de l’identifiant', async () => {
  const client = new Client();
  const valid = { nom: 'Ba', prenom: 'Ousmane', student_id: '2000010', password: 'mot-de-passe-ok' };

  for (const [field, value] of [
    ['student_id', '123'],
    ['student_id', '20000100'],
    ['student_id', 'abcdefg'],
    ['password', 'court'],
    ['password', 'é'.repeat(40)],
    ['nom', ''],
    ['nom', '<script>'],
    ['prenom', 'x'.repeat(61)]
  ]) {
    const res = await register(client, { ...valid, [field]: value });
    assert.equal(res.status, 400, `${field}=${value}`);
  }

  assert.equal((await register(client, valid)).status, 201);
  const duplicate = await register(client, { ...valid, nom: 'Autre' });
  assert.equal(duplicate.status, 409);

  const stored = await db.get('SELECT password, role FROM students WHERE student_id = ?', ['2000010']);
  assert.notEqual(stored.password, valid.password);
  assert.equal(stored.role, 'etudiant');
});

test('inscription : impossible de se donner le rôle administrateur', async () => {
  const res = await register(new Client(), { nom: 'Pirate', prenom: 'Test', student_id: '2000011', password: 'mot-de-passe-ok', role: 'admin' });
  assert.equal(res.status, 201);
  const stored = await db.get('SELECT role FROM students WHERE student_id = ?', ['2000011']);
  assert.equal(stored.role, 'etudiant');
});

// ===== Mot de passe oublié et réinitialisation =====

test('mot de passe oublié : réponse identique, demande enregistrée seulement si le compte correspond', async () => {
  const client = new Client();
  const good = await client.post('/api/forgot-password', { student_id: '2000002', nom: 'sow', prenom: 'MOUSSA' });
  const wrongName = await client.post('/api/forgot-password', { student_id: '2000002', nom: 'Autre', prenom: 'Moussa' });
  const unknown = await client.post('/api/forgot-password', { student_id: '9999998', nom: 'Sow', prenom: 'Moussa' });
  assert.equal(good.status, 200);
  assert.deepEqual(good.data, wrongName.data);
  assert.deepEqual(good.data, unknown.data);

  // Une seconde demande ne crée pas de doublon.
  await client.post('/api/forgot-password', { student_id: '2000002', nom: 'Sow', prenom: 'Moussa' });
  const rows = await db.all('SELECT student_id FROM password_reset_requests WHERE handled_at IS NULL');
  assert.deepEqual(rows.map(row => row.student_id), ['2000002']);
});

test('réinitialisation par l’administrateur : nouveau mot de passe, ancien refusé, sessions fermées', async () => {
  const studentSession = await loggedIn('2000002', 'etudiant-2-password');
  const admin = await loggedIn(ADMIN.studentId, ADMIN.password);

  const before = await admin.get('/api/admin/accounts');
  assert.equal(before.data.data.find(a => a.student_id === '2000002').reset_requested, true);
  assert.ok(before.data.data.every(a => a.password === undefined), 'les hash ne doivent jamais être renvoyés');

  const forbidden = await studentSession.post('/api/admin/accounts/2000001/password', { password: 'pirate-password' });
  assert.equal(forbidden.status, 403);

  assert.equal((await admin.post('/api/admin/accounts/2000002/password', { password: 'court' })).status, 400);
  assert.equal((await admin.post('/api/admin/accounts/9999997/password', { password: 'nouveau-password' })).status, 404);

  const reset = await admin.post('/api/admin/accounts/2000002/password', { password: 'nouveau-password' });
  assert.equal(reset.status, 200);

  assert.equal((await studentSession.get('/api/check-session')).data.authenticated, false, 'l’ancienne session est fermée');
  assert.equal((await new Client().post('/api/login', { student_id: '2000002', password: 'etudiant-2-password' })).status, 401);
  await loggedIn('2000002', 'nouveau-password');
  assert.equal((await admin.get('/api/check-session')).data.authenticated, true, 'la session admin reste ouverte');

  const afterReset = await admin.get('/api/admin/accounts');
  assert.equal(afterReset.data.data.find(a => a.student_id === '2000002').reset_requested, false);
});

// ===== Prêts =====

test('demande de prêt : validation des champs', async () => {
  const client = await loggedIn('2000003', 'etudiant-3-password');
  for (const body of [
    { pc_id: 'EL-0000', motif: 'Projet tutoré', duree_jours: 7 },
    { pc_id: 'EL-1042', motif: 'abc', duree_jours: 7 },
    { pc_id: 'EL-1042', motif: 'x'.repeat(301), duree_jours: 7 },
    { pc_id: 'EL-1042', motif: 'Projet tutoré', duree_jours: 0 },
    { pc_id: 'EL-1042', motif: 'Projet tutoré', duree_jours: 61 },
    { pc_id: 'EL-1042', motif: 'Projet tutoré', duree_jours: 2.5 },
    { pc_id: ['EL-1042'], motif: 'Projet tutoré', duree_jours: 7 }
  ]) {
    const res = await client.post('/api/emprunts', body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  assert.equal((await new Client().post('/api/emprunts', { pc_id: 'EL-1042', motif: 'Projet tutoré', duree_jours: 7 })).status, 401);
});

test('prêts : statut des PC, doublons et transitions', async () => {
  const awa = await loggedIn('2000001', 'etudiant-1-password');
  const fatou = await loggedIn('2000003', 'etudiant-3-password');
  const admin = await loggedIn(ADMIN.studentId, ADMIN.password);
  const statusOf = async pcId => (await awa.get('/api/pcs')).data.data.find(pc => pc.id === pcId).status;

  const catalog = (await awa.get('/api/pcs')).data.data;
  assert.equal(catalog.length, 6);
  assert.ok(catalog.every(pc => pc.status === 'disponible' && pc.name && pc.image));

  const created = await awa.post('/api/emprunts', { pc_id: 'EL-1302', motif: 'Projet de fin d’études', duree_jours: 14 });
  assert.equal(created.status, 201);
  const loanId = created.data.data.id;
  assert.equal(await statusOf('EL-1302'), 'en_attente');

  // Un PC déjà demandé, ou un étudiant ayant déjà une demande active : refus.
  assert.equal((await fatou.post('/api/emprunts', { pc_id: 'EL-1302', motif: 'Travaux pratiques', duree_jours: 3 })).status, 409);
  assert.equal((await awa.post('/api/emprunts', { pc_id: 'EL-1042', motif: 'Deuxième demande', duree_jours: 3 })).status, 409);

  const mine = await awa.get('/api/mes-emprunts');
  assert.equal(mine.data.data.length, 1);
  assert.equal(mine.data.data[0].pc_name, 'Acer Aspire 5');

  // Un étudiant ne peut pas administrer.
  assert.equal((await awa.patch(`/api/admin/emprunts/${loanId}`, { statut: 'en_cours' })).status, 403);
  assert.equal((await awa.get('/api/admin/emprunts')).status, 403);

  // Transitions interdites puis autorisées.
  assert.equal((await admin.patch(`/api/admin/emprunts/${loanId}`, { statut: 'terminee' })).status, 409);
  assert.equal((await admin.patch(`/api/admin/emprunts/${loanId}`, { statut: 'inconnu' })).status, 400);
  assert.equal((await admin.patch('/api/admin/emprunts/EM-inexistant', { statut: 'en_cours' })).status, 404);
  assert.equal((await admin.patch(`/api/admin/emprunts/${loanId}`, { statut: 'en_cours' })).status, 200);
  assert.equal(await statusOf('EL-1302'), 'en_cours');
  assert.equal((await admin.patch(`/api/admin/emprunts/${loanId}`, { statut: 'refusee' })).status, 409);

  const adminList = await admin.get('/api/admin/emprunts');
  const listed = adminList.data.data.find(loan => loan.id === loanId);
  assert.equal(listed.etudiant, 'Awa Diallo');
  assert.equal(listed.pc_name, 'Acer Aspire 5');

  assert.equal((await admin.patch(`/api/admin/emprunts/${loanId}`, { statut: 'terminee' })).status, 200);
  assert.equal(await statusOf('EL-1302'), 'disponible');
  assert.equal((await admin.patch(`/api/admin/emprunts/${loanId}`, { statut: 'en_cours' })).status, 409);

  // Une fois le prêt terminé, l'étudiante peut refaire une demande.
  assert.equal((await awa.post('/api/emprunts', { pc_id: 'EL-1302', motif: 'Nouveau projet', duree_jours: 5 })).status, 201);
});

test('prêts : l’index unique empêche deux demandes actives simultanées sur un PC', async () => {
  const insert = id => db.run(
    "INSERT INTO loans (id, student_id, pc_id, motif, duree_jours, statut, date_demande) VALUES (?, ?, 'EL-1504', 'Test concurrence', 3, 'en_attente', ?)",
    [id, id === 'EM-race-1' ? '2000010' : '2000011', new Date().toISOString()]
  );
  await insert('EM-race-1');
  await assert.rejects(insert('EM-race-2'), /UNIQUE/);
});

// ===== Administration des comptes =====

test('création de compte par l’administrateur', async () => {
  const admin = await loggedIn(ADMIN.studentId, ADMIN.password);
  const created = await admin.post('/api/admin/accounts', { nom: 'Faye', prenom: 'Mariama', student_id: '2000020', password: 'compte-admin-ok', role: 'etudiant' });
  assert.equal(created.status, 201);
  assert.equal((await admin.post('/api/admin/accounts', { nom: 'Faye', prenom: 'Mariama', student_id: '2000020', password: 'compte-admin-ok', role: 'etudiant' })).status, 409);
  assert.equal((await admin.post('/api/admin/accounts', { nom: 'Faye', prenom: 'Mariama', student_id: '2000021', password: 'compte-admin-ok', role: 'superadmin' })).status, 400);

  const student = await loggedIn('2000020', 'compte-admin-ok');
  assert.equal((await student.post('/api/admin/accounts', { nom: 'X', prenom: 'Y', student_id: '2000022', password: 'compte-admin-ok', role: 'admin' })).status, 403);
});

test('ensureAdmin ne recrée pas d’administrateur s’il en existe déjà un', async () => {
  const created = await ensureAdmin(db, { studentId: '1000002', password: 'autre-admin-password' });
  assert.equal(created, false);
  const admins = await db.all("SELECT student_id FROM students WHERE role = 'admin'");
  assert.deepEqual(admins.map(a => a.student_id), [ADMIN.studentId]);
});

test('les routes API inconnues renvoient du JSON 404', async () => {
  const res = await new Client().get('/api/nexiste-pas');
  assert.equal(res.status, 404);
  assert.equal(res.data.success, false);
});
