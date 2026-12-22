export function createAuthRepository(db) {
  return {
    async insertUser({ name, email, passwordHash }) {
      await db.query(
        `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING`,
        [name, email, passwordHash],
      );
    },

    async findUserByEmail(email) {
      const { rows: [user] } = await db.query(
        'SELECT id, name, password_hash AS "passwordHash" FROM users WHERE email = $1',
        [email],
      );
      return user;
    },

    async replaceSession({ tokenHash, previousTokenHash, userId, expiresInSeconds }) {
      await db.query(
        `WITH cleared AS (
           DELETE FROM sessions WHERE expires_at <= now() OR token_hash = $4
         )
         INSERT INTO sessions (token_hash, user_id, expires_at)
         VALUES ($1, $2, now() + $3::integer * interval '1 second')`,
        [tokenHash, userId, expiresInSeconds, previousTokenHash],
      );
    },

    async deleteSession(tokenHash) {
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
    },

    async findSessionUser(tokenHash) {
      const { rows: [user] } = await db.query(
        `SELECT users.id, users.name
         FROM sessions JOIN users ON users.id = sessions.user_id
         WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
        [tokenHash],
      );
      return user;
    },

    async findPasswordHash(userId) {
      const { rows: [user] } = await db.query('SELECT password_hash FROM users WHERE id = $1', [userId]);
      return user?.password_hash;
    },

    async deleteUser(userId) {
      const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [userId]);
      return rowCount > 0;
    },
  };
}
