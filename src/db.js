import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
pool.on('error', (e) => console.error('database connection error:', e.message));

export const q = async (sql, params) => (await pool.query(sql, params)).rows;

export const migrate = () => pool.query(`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    business TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    mcp_key TEXT UNIQUE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  CREATE TABLE IF NOT EXISTS quotes (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id),
    slug TEXT UNIQUE NOT NULL,
    data JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    version INT NOT NULL DEFAULT 1,
    views INT NOT NULL DEFAULT 0,
    first_viewed_at TIMESTAMPTZ,
    last_viewed_at TIMESTAMPTZ,
    sent_at TIMESTAMPTZ,
    responded_at TIMESTAMPTZ,
    client_name TEXT,
    client_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
`);
