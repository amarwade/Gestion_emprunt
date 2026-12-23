const session = require('express-session');

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;

// Stockage des sessions dans SQLite : elles survivent aux redémarrages,
// contrairement au MemoryStore par défaut d'express-session.
class SQLiteSessionStore extends session.Store {
  constructor(db, { cleanupIntervalMs = 15 * 60 * 1000 } = {}) {
    super();
    this.db = db;
    this.cleanupTimer = setInterval(() => {
      this.db.run('DELETE FROM sessions WHERE expires <= ?', [Date.now()]).catch(() => {});
    }, cleanupIntervalMs);
    this.cleanupTimer.unref();
  }

  static expiresAt(sess) {
    const expires = sess && sess.cookie && sess.cookie.expires;
    return expires ? new Date(expires).getTime() : Date.now() + DEFAULT_TTL_MS;
  }

  get(sid, callback) {
    this.db.get('SELECT sess, expires FROM sessions WHERE sid = ?', [sid])
      .then(row => {
        if (!row || row.expires <= Date.now()) return callback(null, null);
        return callback(null, JSON.parse(row.sess));
      })
      .catch(callback);
  }

  set(sid, sess, callback = () => {}) {
    this.db.run(
      'INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess = excluded.sess, expires = excluded.expires',
      [sid, JSON.stringify(sess), SQLiteSessionStore.expiresAt(sess)]
    ).then(() => callback(null), callback);
  }

  touch(sid, sess, callback = () => {}) {
    this.db.run('UPDATE sessions SET expires = ? WHERE sid = ?', [SQLiteSessionStore.expiresAt(sess), sid])
      .then(() => callback(null), callback);
  }

  destroy(sid, callback = () => {}) {
    this.db.run('DELETE FROM sessions WHERE sid = ?', [sid]).then(() => callback(null), callback);
  }

  // Déconnecte un utilisateur partout (après une réinitialisation de mot de passe).
  destroyForStudent(studentId) {
    return this.db.run("DELETE FROM sessions WHERE json_extract(sess, '$.student.student_id') = ?", [studentId]);
  }

  close() {
    clearInterval(this.cleanupTimer);
  }
}

module.exports = { SQLiteSessionStore };
