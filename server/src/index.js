import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, q } from './db.js';
import { sign, requireAuth } from './auth.js';

const app = express();
app.use(cors());
app.use(express.json());

const wrap = (fn) => (req, res) => fn(req, res).catch((e) => {
  console.error(e);
  res.status(e.status || 500).json({ error: e.message });
});
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });

app.get('/api/health', wrap(async (_, res) => { await q('SELECT 1'); res.json({ ok: true }); }));

// ---------- Auth ----------
app.post('/api/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await q('SELECT * FROM users WHERE email=$1', [email]);
  const u = rows[0];
  if (!u || !(await bcrypt.compare(password || '', u.password_hash)))
    return res.status(401).json({ error: 'Invalid credentials' });
  res.json({ token: sign(u), user: { id: u.id, name: u.name, role: u.role } });
}));

const auth = requireAuth();
const managers = requireAuth(['owner', 'manager']);

// ---------- Reference data ----------
app.get('/api/fuel-types', auth, wrap(async (_, res) =>
  res.json((await q('SELECT * FROM fuel_types ORDER BY id')).rows)));

app.put('/api/fuel-types/:id/price', managers, wrap(async (req, res) => {
  const price = Number(req.body.price_per_litre);
  if (!(price > 0)) throw bad('Invalid price');
  const r = await q('UPDATE fuel_types SET price_per_litre=$1 WHERE id=$2 RETURNING *', [price, req.params.id]);
  res.json(r.rows[0]);
}));

app.get('/api/nozzles', auth, wrap(async (_, res) =>
  res.json((await q(`SELECT n.id, n.label, n.tank_id, f.id AS fuel_type_id, f.name AS fuel, f.price_per_litre
    FROM nozzles n JOIN tanks t ON t.id=n.tank_id JOIN fuel_types f ON f.id=t.fuel_type_id ORDER BY n.id`)).rows)));

// ---------- Tanks / stock ----------
app.get('/api/tanks', auth, wrap(async (_, res) =>
  res.json((await q(`SELECT t.*, f.name AS fuel FROM tanks t JOIN fuel_types f ON f.id=t.fuel_type_id ORDER BY t.id`)).rows)));

app.post('/api/deliveries', managers, wrap(async (req, res) => {
  const { tank_id, litres, cost_per_litre, supplier, invoice_no } = req.body;
  if (!(litres > 0) || !(cost_per_litre >= 0)) throw bad('Invalid litres/cost');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = (await c.query('SELECT * FROM tanks WHERE id=$1 FOR UPDATE', [tank_id])).rows[0];
    if (!t) throw bad('Tank not found');
    if (Number(t.current_litres) + Number(litres) > Number(t.capacity_litres)) throw bad('Exceeds tank capacity');
    await c.query('UPDATE tanks SET current_litres=current_litres+$1 WHERE id=$2', [litres, tank_id]);
    const d = (await c.query(
      `INSERT INTO deliveries (tank_id,litres,cost_per_litre,supplier,invoice_no,received_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [tank_id, litres, cost_per_litre, supplier, invoice_no, req.user.id])).rows[0];
    await c.query('COMMIT');
    res.status(201).json(d);
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

app.get('/api/deliveries', managers, wrap(async (_, res) =>
  res.json((await q(`SELECT d.*, t.name AS tank FROM deliveries d JOIN tanks t ON t.id=d.tank_id
    ORDER BY received_at DESC LIMIT 50`)).rows)));

// Dip reading: records physical measurement vs system, and can correct system stock
app.post('/api/dip-readings', managers, wrap(async (req, res) => {
  const { tank_id, measured_litres, adjust } = req.body;
  if (!(measured_litres >= 0)) throw bad('Invalid reading');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const t = (await c.query('SELECT * FROM tanks WHERE id=$1 FOR UPDATE', [tank_id])).rows[0];
    if (!t) throw bad('Tank not found');
    const r = (await c.query(
      `INSERT INTO dip_readings (tank_id,measured_litres,system_litres,read_by) VALUES ($1,$2,$3,$4) RETURNING *`,
      [tank_id, measured_litres, t.current_litres, req.user.id])).rows[0];
    if (adjust) await c.query('UPDATE tanks SET current_litres=$1 WHERE id=$2', [measured_litres, tank_id]);
    await c.query('COMMIT');
    res.status(201).json(r);
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

app.get('/api/dip-readings', managers, wrap(async (_, res) =>
  res.json((await q(`SELECT r.*, t.name AS tank FROM dip_readings r JOIN tanks t ON t.id=r.tank_id
    ORDER BY read_at DESC LIMIT 50`)).rows)));

// ---------- Sales / POS ----------
app.post('/api/sales', auth, wrap(async (req, res) => {
  const { nozzle_id, payment_method, vehicle_no } = req.body;
  let { litres, amount } = req.body;
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const n = (await c.query(
      `SELECT n.id, t.id AS tank_id, t.current_litres, f.id AS fuel_type_id, f.price_per_litre
       FROM nozzles n JOIN tanks t ON t.id=n.tank_id JOIN fuel_types f ON f.id=t.fuel_type_id
       WHERE n.id=$1 FOR UPDATE OF t`, [nozzle_id])).rows[0];
    if (!n) throw bad('Nozzle not found');
    const price = Number(n.price_per_litre);
    if (amount && !litres) litres = Math.round((amount / price) * 100) / 100;   // sell by amount
    litres = Number(litres);
    if (!(litres > 0)) throw bad('Enter litres or amount');
    amount = Math.round(litres * price * 100) / 100;
    if (litres > Number(n.current_litres)) throw bad('Insufficient stock in tank');
    await c.query('UPDATE tanks SET current_litres=current_litres-$1 WHERE id=$2', [litres, n.tank_id]);
    const s = (await c.query(
      `INSERT INTO sales (nozzle_id,fuel_type_id,litres,price_per_litre,amount,payment_method,vehicle_no,sold_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [nozzle_id, n.fuel_type_id, litres, price, amount, payment_method || 'cash', vehicle_no || null, req.user.id])).rows[0];
    await c.query('COMMIT');
    res.status(201).json(s);
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

app.get('/api/sales', auth, wrap(async (_, res) =>
  res.json((await q(`SELECT s.*, f.name AS fuel, n.label AS nozzle, u.name AS seller
    FROM sales s JOIN fuel_types f ON f.id=s.fuel_type_id JOIN nozzles n ON n.id=s.nozzle_id
    LEFT JOIN users u ON u.id=s.sold_by ORDER BY sold_at DESC LIMIT 50`)).rows)));

// ---------- Meter readings (camera/OCR) -> automatic sales ----------
app.get('/api/meter-readings', auth, wrap(async (_, res) =>
  res.json((await q(`SELECT r.*, n.label AS nozzle FROM nozzle_readings r JOIN nozzles n ON n.id=r.nozzle_id
    ORDER BY read_at DESC LIMIT 50`)).rows)));

app.get('/api/nozzles/:id/last-reading', auth, wrap(async (req, res) =>
  res.json((await q('SELECT reading, read_at FROM nozzle_readings WHERE nozzle_id=$1 ORDER BY read_at DESC, id DESC LIMIT 1',
    [req.params.id])).rows[0] || null)));

app.post('/api/meter-readings', auth, wrap(async (req, res) => {
  const { nozzle_id, source, ocr_text } = req.body;
  const reading = Number(req.body.reading);
  if (!(reading >= 0)) throw bad('Invalid reading');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const n = (await c.query(
      `SELECT n.id, t.id AS tank_id, t.current_litres, f.id AS fuel_type_id, f.price_per_litre
       FROM nozzles n JOIN tanks t ON t.id=n.tank_id JOIN fuel_types f ON f.id=t.fuel_type_id
       WHERE n.id=$1 FOR UPDATE OF t`, [nozzle_id])).rows[0];
    if (!n) throw bad('Nozzle not found');
    const last = (await c.query(
      'SELECT reading FROM nozzle_readings WHERE nozzle_id=$1 ORDER BY read_at DESC, id DESC LIMIT 1', [nozzle_id])).rows[0];
    let litres = null, sale = null;
    if (last) {
      litres = Math.round((reading - Number(last.reading)) * 100) / 100;
      if (litres < 0) throw bad(`Reading is lower than previous (${last.reading}). Re-capture the meter.`);
      if (litres > Number(n.current_litres)) throw bad('Dispensed litres exceed tank stock - check the reading.');
      if (litres > 0) {
        const price = Number(n.price_per_litre);
        await c.query('UPDATE tanks SET current_litres=current_litres-$1 WHERE id=$2', [litres, n.tank_id]);
        sale = (await c.query(
          `INSERT INTO sales (nozzle_id,fuel_type_id,litres,price_per_litre,amount,payment_method,sold_by)
           VALUES ($1,$2,$3,$4,$5,'unassigned',$6) RETURNING *`,
          [nozzle_id, n.fuel_type_id, litres, price, Math.round(litres * price * 100) / 100, req.user.id])).rows[0];
      }
    }
    const r = (await c.query(
      `INSERT INTO nozzle_readings (nozzle_id,reading,litres_since_last,source,ocr_text,sale_id,read_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [nozzle_id, reading, litres, source === 'manual' ? 'manual' : 'camera', ocr_text || null, sale?.id || null, req.user.id])).rows[0];
    await c.query('COMMIT');
    res.status(201).json({ reading: r, sale, baseline: !last });
  } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
}));

// ---------- Dashboard ----------
app.get('/api/dashboard', managers, wrap(async (_, res) => {
  const today = (await q(`SELECT COALESCE(SUM(amount),0) AS revenue, COALESCE(SUM(litres),0) AS litres, COUNT(*) AS txns
    FROM sales WHERE sold_at >= date_trunc('day', now())`)).rows[0];
  const byFuel = (await q(`SELECT f.name AS fuel, COALESCE(SUM(s.litres),0) AS litres, COALESCE(SUM(s.amount),0) AS revenue
    FROM fuel_types f LEFT JOIN sales s ON s.fuel_type_id=f.id AND s.sold_at >= date_trunc('day', now())
    GROUP BY f.name ORDER BY f.name`)).rows;
  const byPayment = (await q(`SELECT payment_method, SUM(amount) AS amount FROM sales
    WHERE sold_at >= date_trunc('day', now()) GROUP BY payment_method`)).rows;
  const daily = (await q(`SELECT to_char(date_trunc('day', sold_at),'YYYY-MM-DD') AS day, SUM(amount) AS revenue
    FROM sales WHERE sold_at >= now() - interval '7 days' GROUP BY 1 ORDER BY 1`)).rows;
  const lowStock = (await q(`SELECT t.name, f.name AS fuel, t.current_litres, t.capacity_litres
    FROM tanks t JOIN fuel_types f ON f.id=t.fuel_type_id WHERE t.current_litres < t.capacity_litres*0.2`)).rows;
  res.json({ today, byFuel, byPayment, daily, lowStock });
}));

// ---------- Boot ----------
// Create tables + sample data automatically on first start (empty database).
async function ensureSchema() {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../db');
  const has = (await q("SELECT to_regclass('public.users') AS t")).rows[0].t;
  if (has) return;
  await pool.query(fs.readFileSync(path.join(dir, 'schema.sql'), 'utf8'));
  await pool.query(fs.readFileSync(path.join(dir, 'seed.sql'), 'utf8'));
  console.log('Database initialised');
}

async function ensureOwner() {
  const { rows } = await q('SELECT 1 FROM users LIMIT 1');
  if (rows.length) return;
  await q('INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4)',
    ['Owner', 'owner@pump.local', await bcrypt.hash('admin123', 10), 'owner']);
  console.log('Created default user owner@pump.local / admin123 (change it!)');
}

const port = process.env.PORT || 4000;
ensureSchema().then(ensureOwner).then(() => app.listen(port, () => console.log(`API on :${port}`)))
  .catch((e) => { console.error('Startup failed (is Postgres running?)', e.message); process.exit(1); });
