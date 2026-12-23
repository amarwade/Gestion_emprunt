const fs = require('fs');
const path = require('path');

// Charge un éventuel fichier .env (développement local). Les variables déjà
// définies dans l'environnement restent prioritaires.
const envFile = path.join(__dirname, '.env');
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

const { openDatabase } = require('./src/db');
const { createApp, ensureAdmin } = require('./src/app');

const env = process.env;
const isProduction = env.NODE_ENV === 'production';

function parseTrustProxy(value) {
  if (value === undefined || value === '') return isProduction ? 1 : false;
  if (value === 'false' || value === '0') return false;
  if (/^\d+$/.test(value)) return Number(value);
  return value; // liste d'adresses ou de sous-réseaux, ex. "loopback"
}

function parseLimit(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

const config = {
  port: Number(env.PORT || 3000),
  dbFile: path.resolve(env.DB_FILE || path.join(__dirname, 'data', 'eduloan.sqlite')),
  sessionSecret: env.SESSION_SECRET,
  trustProxy: parseTrustProxy(env.TRUST_PROXY),
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : isProduction,
  rateLimits: {
    login: parseLimit(env.RATE_LIMIT_LOGIN, 10),
    register: parseLimit(env.RATE_LIMIT_REGISTER, 20),
    reset: parseLimit(env.RATE_LIMIT_RESET, 10)
  }
};

if (!config.sessionSecret || config.sessionSecret.length < 32) {
  if (isProduction) {
    console.error('SESSION_SECRET est obligatoire en production (32 caractères minimum).');
    process.exit(1);
  }
  config.sessionSecret = 'dev-only-secret-ne-pas-utiliser-en-production';
  console.warn('[config] SESSION_SECRET absent : secret de développement utilisé.');
}

async function main() {
  const db = openDatabase(config.dbFile);
  await db.migrate();
  await ensureAdmin(db, {
    studentId: env.ADMIN_STUDENT_ID,
    password: env.ADMIN_PASSWORD,
    nom: env.ADMIN_NOM || undefined,
    prenom: env.ADMIN_PRENOM || undefined
  });

  const { app, store } = createApp({
    db,
    sessionSecret: config.sessionSecret,
    isProduction,
    trustProxy: config.trustProxy,
    cookieSecure: config.cookieSecure,
    rateLimits: config.rateLimits
  });

  const server = app.listen(config.port, () => {
    console.log(`Serveur EduLoan démarré sur http://localhost:${config.port}`);
    console.log(`Base de données SQLite : ${config.dbFile}`);
  });

  const shutdown = signal => {
    console.log(`${signal} reçu, arrêt du serveur…`);
    server.close(async () => {
      store.close();
      await db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch(error => {
  console.error('Démarrage impossible :', error.message);
  process.exit(1);
});
