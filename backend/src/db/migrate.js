// src/db/migrate.js
// Cria todas as tabelas do Onne Mobin no PostgreSQL

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const SQL = `
-- ── EXTENSÕES ────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";  -- GPS coordinates

-- ── USUÁRIOS ADMIN ────────────────────────────────────────
CREATE TABLE IF NOT EXISTS admins (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name        VARCHAR(120) NOT NULL,
  login_code  VARCHAR(40)  NOT NULL UNIQUE,
  password    VARCHAR(120) NOT NULL,  -- bcrypt hash
  active      BOOLEAN DEFAULT TRUE,
  last_login  TIMESTAMPTZ,
  last_ip     VARCHAR(45),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── CLIENTES / EMPRESAS ───────────────────────────────────
CREATE TABLE IF NOT EXISTS clients (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name             VARCHAR(180) NOT NULL,
  cnpj             VARCHAR(20)  UNIQUE,
  email            VARCHAR(120),
  phone            VARCHAR(20),
  contact_name     VARCHAR(120),
  contact_phone    VARCHAR(20),
  address          TEXT,
  logo_url         VARCHAR(300),
  internal_notes   TEXT,  -- visível apenas para admins
  active           BOOLEAN DEFAULT TRUE,
  created_by       UUID REFERENCES admins(id),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ── MOTORISTAS ────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS drivers (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name         VARCHAR(120) NOT NULL,
  birth_date   DATE,
  whatsapp     VARCHAR(20),
  photo_url    VARCHAR(300),
  cnh_url      VARCHAR(300),  -- PDF
  login_code   VARCHAR(40)   NOT NULL UNIQUE,
  password     VARCHAR(120)  NOT NULL,  -- bcrypt hash
  active       BOOLEAN DEFAULT TRUE,
  blocked      BOOLEAN DEFAULT FALSE,
  block_reason TEXT,
  created_by   UUID REFERENCES admins(id),
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ── VEÍCULOS ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicles (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  driver_id      UUID NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  plate          VARCHAR(10)  NOT NULL UNIQUE,
  brand          VARCHAR(60),
  model          VARCHAR(80),
  color          VARCHAR(40),
  year           INTEGER,
  type           VARCHAR(30) DEFAULT 'sedan',  -- sedan, suv, van, pickup
  doc_url        VARCHAR(300),     -- CRLV em PDF
  insurance_url  VARCHAR(300),     -- apólice em PDF
  active         BOOLEAN DEFAULT TRUE,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ── DEMANDAS / TRANSFERS ──────────────────────────────────
CREATE TABLE IF NOT EXISTS demands (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code             SERIAL UNIQUE,  -- ex: 2041
  client_id        UUID REFERENCES clients(id),
  driver_id        UUID REFERENCES drivers(id),
  vehicle_id       UUID REFERENCES vehicles(id),
  pickup           TEXT NOT NULL,   -- local de embarque
  dropoff          TEXT NOT NULL,   -- local de desembarque
  pickup_lat       DECIMAL(10,7),
  pickup_lng       DECIMAL(10,7),
  dropoff_lat      DECIMAL(10,7),
  dropoff_lng      DECIMAL(10,7),
  scheduled_at     TIMESTAMPTZ NOT NULL,
  flight_number    VARCHAR(20),
  passengers       INTEGER DEFAULT 1,
  distance_km      DECIMAL(8,2),   -- calculado via Google Maps
  duration_min     INTEGER,
  plate_url        VARCHAR(300),   -- PDF da placa receptivo
  notes            TEXT,
  status           VARCHAR(20) DEFAULT 'pending',
  -- pending | assigned | en_route | arrived | boarded | stopped | finished | cancelled
  assigned_by      UUID REFERENCES admins(id),
  assigned_at      TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  finished_at      TIMESTAMPTZ,
  created_by       UUID REFERENCES admins(id),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ── EVENTOS DA VIAGEM ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS demand_events (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  demand_id   UUID NOT NULL REFERENCES demands(id) ON DELETE CASCADE,
  event_type  VARCHAR(30) NOT NULL,
  -- arrived | boarded | stopped | resumed | finished
  lat         DECIMAL(10,7),
  lng         DECIMAL(10,7),
  speed_kmh   DECIMAL(6,2),
  note        TEXT,
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── RASTREAMENTO GPS (histórico de posições) ──────────────
CREATE TABLE IF NOT EXISTS gps_track (
  id          BIGSERIAL PRIMARY KEY,
  driver_id   UUID NOT NULL REFERENCES drivers(id),
  demand_id   UUID REFERENCES demands(id),
  lat         DECIMAL(10,7) NOT NULL,
  lng         DECIMAL(10,7) NOT NULL,
  speed_kmh   DECIMAL(6,2) DEFAULT 0,
  heading     DECIMAL(6,2) DEFAULT 0,  -- direção em graus
  accuracy    DECIMAL(8,2),
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);
-- índice para queries rápidas de posição atual
CREATE INDEX IF NOT EXISTS idx_gps_driver_time ON gps_track(driver_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_gps_demand      ON gps_track(demand_id, recorded_at DESC);

-- ── SESSÕES / TOKENS REVOGADOS ────────────────────────────
CREATE TABLE IF NOT EXISTS revoked_tokens (
  id         BIGSERIAL PRIMARY KEY,
  jti        VARCHAR(80) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);

-- ── TRIGGERS: updated_at automático ──────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

DO $$ DECLARE t TEXT;
BEGIN FOR t IN SELECT unnest(ARRAY['admins','clients','drivers','vehicles','demands']) LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS trg_updated_%s ON %s', t, t);
  EXECUTE format('CREATE TRIGGER trg_updated_%s BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION set_updated_at()', t, t);
END LOOP; END $$;
`;

async function migrate() {
  const client = await pool.connect();
  try {
    console.log('🔄 Executando migrations...');
    await client.query(SQL);
    console.log('✅ Todas as tabelas criadas com sucesso!');
  } catch (err) {
    console.error('❌ Erro na migration:', err.message);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

migrate();
