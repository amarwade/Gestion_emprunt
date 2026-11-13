const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 3106;
const BASE_URL = `http://localhost:${PORT}`;
const ROOT = path.join(__dirname, '..');
const TEST_DB_FILE = path.join(ROOT, 'data', 'eduloan.test.sqlite');
let serverProcess;

async function waitForServer(timeoutMs = 20000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/check-session`);
      if (res.ok) return;
    } catch {
      // Server not ready yet
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Le serveur de test n\'a pas démarré à temps.');
}

async function requestJson(route, options = {}) {
  const { headers: extraHeaders = {}, ...restOptions } = options;
  const response = await fetch(`${BASE_URL}${route}`, {
    ...restOptions,
    headers: {
      'Content-Type': 'application/json',
      ...(extraHeaders || {})
    },
    body: options.body ? JSON.stringify(options.body) : undefined
  });

  const text = await response.text();
  const body = text ? JSON.parse(text) : {};
  return {
    status: response.status,
    headers: response.headers,
    body
  };
}

before(async () => {
  if (fs.existsSync(TEST_DB_FILE)) {
    fs.rmSync(TEST_DB_FILE, { force: true });
  }

  serverProcess = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      SESSION_SECRET: 'test-secret',
      NODE_ENV: 'test',
      DB_FILE: TEST_DB_FILE
    },
    stdio: 'pipe'
  });

  serverProcess.stdout.on('data', (chunk) => process.stdout.write(chunk));
  serverProcess.stderr.on('data', (chunk) => process.stderr.write(chunk));

  await waitForServer();
});

after(async () => {
  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 250));
  }

  if (fs.existsSync(TEST_DB_FILE)) {
    fs.rmSync(TEST_DB_FILE, { force: true });
  }
});

test('login works and admin can create a new student account', async () => {
  const loginResponse = await requestJson('/api/login', {
    method: 'POST',
    body: { student_id: '2026128', password: '123456789' }
  });

  assert.equal(loginResponse.status, 200);
  assert.equal(loginResponse.body.success, true);
  assert.equal(loginResponse.body.data.role, 'admin');

  const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'Le cookie de session est absent.');

  const studentId = String(Math.floor(1000000 + Math.random() * 9000000));
  const createResponse = await requestJson('/api/admin/accounts', {
    method: 'POST',
    headers: {
      Cookie: cookie
    },
    body: {
      nom: 'Test',
      prenom: 'User',
      student_id: studentId,
      password: 'abcdefgh',
      role: 'etudiant'
    }
  });

  assert.equal(createResponse.status, 201);
  assert.equal(createResponse.body.success, true);
  assert.equal(createResponse.body.data.student_id, studentId);

  const listResponse = await requestJson('/api/admin/accounts', {
    method: 'GET',
    headers: {
      Cookie: cookie
    }
  });

  assert.equal(listResponse.status, 200);
  assert.ok(listResponse.body.data.some(account => account.student_id === studentId));
});

test('admin can list and update a loan request', async () => {
  const loginResponse = await requestJson('/api/login', {
    method: 'POST',
    body: { student_id: '2026128', password: '123456789' }
  });

  assert.equal(loginResponse.status, 200);
  const cookie = loginResponse.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie, 'Le cookie de session est absent.');

  const createLoanResponse = await requestJson('/api/emprunts', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: {
      pc_id: 'EL-1504',
      motif: 'Travail de groupe',
      duree_jours: 5
    }
  });

  assert.equal(createLoanResponse.status, 201);
  const loanId = createLoanResponse.body.data.id;

  const listResponse = await requestJson('/api/admin/emprunts', {
    method: 'GET',
    headers: { Cookie: cookie }
  });

  assert.equal(listResponse.status, 200);
  assert.ok(listResponse.body.data.some(loan => loan.id === loanId));

  const updateResponse = await requestJson(`/api/admin/emprunts/${loanId}`, {
    method: 'PATCH',
    headers: { Cookie: cookie },
    body: { statut: 'en_cours' }
  });

  assert.equal(updateResponse.status, 200);
  assert.equal(updateResponse.body.success, true);
  assert.equal(updateResponse.body.data.statut, 'en_cours');
});

test('forgot-password does not disclose the password', async () => {
  const response = await requestJson('/api/forgot-password', {
    method: 'POST',
    body: {
      student_id: '2026120',
      nom: 'BENDAOU',
      prenom: 'Assia'
    }
  });

  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.equal(typeof response.body.message, 'string');
  assert.ok(!Object.prototype.hasOwnProperty.call(response.body, 'password'));
});
