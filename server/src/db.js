import pg from 'pg';
const url = process.env.DATABASE_URL || 'postgres://pump:pump@localhost:5432/petrolpump';
const local = /localhost|127\.0\.0\.1/.test(url);
export const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });
export const q = (text, params) => pool.query(text, params);
