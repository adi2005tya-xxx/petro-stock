import pg from 'pg';
export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://pump:pump@localhost:5432/petrolpump',
});
export const q = (text, params) => pool.query(text, params);
