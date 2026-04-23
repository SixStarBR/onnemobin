// src/db/seed.js — Dados iniciais de demonstração

require('dotenv').config();
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function seed() {
  const c = await pool.connect();
  try {
    console.log('🌱 Inserindo dados iniciais...');

    // Admin principal
    const adminHash = await bcrypt.hash('admin123', 10);
    await c.query(`
      INSERT INTO admins (name, login_code, password) VALUES
        ('Admin Principal', 'admin01', $1),
        ('Admin Lucas',     'admin02', $1),
        ('Admin Ana',       'admin03', $1)
      ON CONFLICT (login_code) DO NOTHING
    `, [adminHash]);

    // Clientes
    await c.query(`
      INSERT INTO clients (name, cnpj, email, phone, contact_name, contact_phone, address) VALUES
        ('Ambev S/A',     '07.526.557/0001-00', 'compras@ambev.com',       '(11) 3301-0100', 'Rodrigo Costa',   '(11) 99100-2000', 'Rua Dr. Renato Paes de Barros, 1017 - SP'),
        ('Embraer S/A',   '00.162.552/0001-00', 'travel@embraer.com',      '(12) 3927-1000', 'Ana Beltrão',     '(12) 99200-3000', 'Av. Brig. Faria Lima, 2170 - SJC'),
        ('Nestlé Brasil', '60.409.075/0001-29', 'mobility@nestle.com',     '(11) 3555-2200', 'Paulo Henrique',  '(11) 99300-4000', 'Av. das Nações Unidas, 12.995 - SP'),
        ('Petrobras',     '33.000.167/0001-01', 'logistica@petrobras.com', '(21) 3229-1000', 'Marcela Souza',   '(21) 99400-5000', 'Av. República do Chile, 65 - RJ')
      ON CONFLICT DO NOTHING
    `);

    // Motoristas
    const motHash = await bcrypt.hash('mot123', 10);
    const drivers = await c.query(`
      INSERT INTO drivers (name, birth_date, whatsapp, login_code, password) VALUES
        ('João Silva',      '1988-04-01', '(11) 99876-5432', 'mot001', $1),
        ('Carlos Mendes',   '1992-08-14', '(11) 98765-4321', 'mot002', $1),
        ('Fernanda Lima',   '1990-11-22', '(11) 97654-3219', 'mot003', $1),
        ('Ricardo Pereira', '1986-03-15', '(21) 96543-2108', 'mot004', $1),
        ('Ana Rodrigues',   '1994-07-08', '(21) 95432-1097', 'mot005', $1),
        ('Marcos Pinto',    '1989-12-30', '(11) 94321-0986', 'mot006', $1)
      ON CONFLICT (login_code) DO NOTHING
      RETURNING id, login_code
    `, [motHash]);

    // Veículos (mapeados por login do motorista)
    const driverMap = {};
    drivers.rows.forEach(d => driverMap[d.login_code] = d.id);

    if (Object.keys(driverMap).length > 0) {
      const vRows = [
        [driverMap['mot001'], 'ABC-1234', 'Honda',  'Civic EXL',    'Prata',  2023, 'sedan'],
        [driverMap['mot001'], 'DEF-9876', 'Honda',  'HR-V EX',      'Branco', 2022, 'suv'],
        [driverMap['mot002'], 'XYZ-5678', 'Toyota', 'Camry XSE',    'Preto',  2022, 'sedan'],
        [driverMap['mot003'], 'DEF-3456', 'Toyota', 'Corolla GLi',  'Prata',  2021, 'sedan'],
        [driverMap['mot004'], 'JKL-2341', 'Honda',  'HR-V Touring', 'Branco', 2023, 'suv'],
        [driverMap['mot005'], 'MNO-7890', 'Toyota', 'SW4',          'Preto',  2022, 'suv'],
        [driverMap['mot006'], 'PQR-1122', 'Chevrolet', 'S10 LTZ',   'Prata',  2021, 'pickup'],
      ].filter(r => r[0]);

      for (const v of vRows) {
        await c.query(`
          INSERT INTO vehicles (driver_id, plate, brand, model, color, year, type)
          VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (plate) DO NOTHING
        `, v);
      }
    }

    console.log('✅ Seed concluído!');
    console.log('\n📋 Logins criados:');
    console.log('  Admin:     admin01 / admin123');
    console.log('  Motorista: mot001  / mot123');
  } catch (err) {
    console.error('❌ Erro no seed:', err.message);
    process.exit(1);
  } finally {
    c.release();
    await pool.end();
  }
}

seed();
