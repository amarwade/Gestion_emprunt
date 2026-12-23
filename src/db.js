const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3');

const MIGRATIONS_DIR = path.join(__dirname, '..', 'data', 'migrations');

function openDatabase(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new sqlite3.Database(file);

  const run = (sql, params = []) => new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) return reject(err);
      return resolve({ id: this.lastID, changes: this.changes });
    });
  });

  const all = (sql, params = []) => new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows || [])));
  });

  const get = (sql, params = []) => new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

  const exec = sql => new Promise((resolve, reject) => {
    db.exec(sql, err => (err ? reject(err) : resolve()));
  });

  async function migrate() {
    await exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    await run(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const files = fs.readdirSync(MIGRATIONS_DIR).filter(file => file.endsWith('.sql')).sort();
    for (const file of files) {
      const applied = await get('SELECT 1 AS ok FROM schema_migrations WHERE name = ?', [file]);
      if (applied) continue;
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
      // Chaque migration est appliquée dans une transaction : tout ou rien.
      await exec(`BEGIN; ${sql}\nINSERT INTO schema_migrations (name) VALUES ('${file.replace(/'/g, "''")}'); COMMIT;`)
        .catch(async err => {
          await exec('ROLLBACK;').catch(() => {});
          throw new Error(`Migration ${file} en échec : ${err.message}`);
        });
    }
  }

  const close = () => new Promise(resolve => db.close(() => resolve()));

  return { raw: db, run, all, get, exec, migrate, close };
}

const isUniqueViolation = error => Boolean(error && error.code === 'SQLITE_CONSTRAINT' && /UNIQUE/i.test(error.message));

module.exports = { openDatabase, isUniqueViolation };
