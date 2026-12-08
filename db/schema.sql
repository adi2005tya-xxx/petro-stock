CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','attendant')),
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE fuel_types (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL,            -- Petrol, Diesel, Premium
  price_per_litre NUMERIC(10,2) NOT NULL
);

CREATE TABLE tanks (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  fuel_type_id INT NOT NULL REFERENCES fuel_types(id),
  capacity_litres NUMERIC(12,2) NOT NULL,
  current_litres NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (current_litres >= 0)
);

CREATE TABLE nozzles (
  id SERIAL PRIMARY KEY,
  label TEXT NOT NULL,                  -- e.g. "Pump 1 - Nozzle A"
  tank_id INT NOT NULL REFERENCES tanks(id)
);

CREATE TABLE deliveries (                -- fuel received from supplier
  id SERIAL PRIMARY KEY,
  tank_id INT NOT NULL REFERENCES tanks(id),
  litres NUMERIC(12,2) NOT NULL CHECK (litres > 0),
  cost_per_litre NUMERIC(10,2) NOT NULL,
  supplier TEXT,
  invoice_no TEXT,
  received_at TIMESTAMPTZ DEFAULT now(),
  received_by INT REFERENCES users(id)
);

CREATE TABLE dip_readings (              -- physical tank measurement for variance
  id SERIAL PRIMARY KEY,
  tank_id INT NOT NULL REFERENCES tanks(id),
  measured_litres NUMERIC(12,2) NOT NULL,
  system_litres NUMERIC(12,2) NOT NULL,
  variance_litres NUMERIC(12,2) GENERATED ALWAYS AS (measured_litres - system_litres) STORED,
  read_at TIMESTAMPTZ DEFAULT now(),
  read_by INT REFERENCES users(id)
);

CREATE TABLE sales (
  id SERIAL PRIMARY KEY,
  nozzle_id INT NOT NULL REFERENCES nozzles(id),
  fuel_type_id INT NOT NULL REFERENCES fuel_types(id),
  litres NUMERIC(10,2) NOT NULL CHECK (litres > 0),
  price_per_litre NUMERIC(10,2) NOT NULL,
  amount NUMERIC(12,2) NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('cash','card','upi','credit','unassigned')),
  vehicle_no TEXT,
  sold_by INT REFERENCES users(id),
  sold_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX sales_sold_at_idx ON sales(sold_at);

-- Totalizer (meter) readings captured by camera/OCR or typed. Sales = difference between consecutive readings.
CREATE TABLE nozzle_readings (
  id SERIAL PRIMARY KEY,
  nozzle_id INT NOT NULL REFERENCES nozzles(id),
  reading NUMERIC(14,2) NOT NULL,
  litres_since_last NUMERIC(12,2),
  source TEXT NOT NULL DEFAULT 'camera' CHECK (source IN ('camera','manual')),
  ocr_text TEXT,
  sale_id INT REFERENCES sales(id),
  read_by INT REFERENCES users(id),
  read_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX nozzle_readings_idx ON nozzle_readings(nozzle_id, read_at DESC);
