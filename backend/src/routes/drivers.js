// src/routes/drivers.js
const router = require('express').Router();
const pool   = require('../db/pool');
const bcrypt = require('bcryptjs');
const { auth, adminOnly } = require('../middleware/auth');

// ── GET /api/drivers ─────────────────────────────────────
router.get('/', auth, adminOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.*,
        json_agg(json_build_object('id',v.id,'plate',v.plate,'brand',v.brand,'model',v.model,'color',v.color,'year',v.year,'type',v.type)
          ORDER BY v.created_at) FILTER (WHERE v.id IS NOT NULL) AS vehicles
      FROM drivers d
      LEFT JOIN vehicles v ON v.driver_id = d.id AND v.active = TRUE
      GROUP BY d.id
      ORDER BY d.name
    `);
    // Remove senha do retorno
    const rows = result.rows.map(({ password, ...r }) => r);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar motoristas' });
  }
});

// ── GET /api/drivers/:id ─────────────────────────────────
router.get('/:id', auth, adminOnly, async (req, res) => {
  try {
    const d = await pool.query('SELECT * FROM drivers WHERE id = $1', [req.params.id]);
    if (!d.rows[0]) return res.status(404).json({ error: 'Motorista não encontrado' });
    const v = await pool.query('SELECT * FROM vehicles WHERE driver_id = $1 ORDER BY created_at', [req.params.id]);
    const { password, ...driver } = d.rows[0];
    res.json({ ...driver, vehicles: v.rows });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar motorista' });
  }
});

// ── POST /api/drivers — cadastrar ───────────────────────
router.post('/', auth, adminOnly, async (req, res) => {
  const { name, birth_date, whatsapp, login_code, password } = req.body;
  if (!name || !login_code || !password) {
    return res.status(400).json({ error: 'Nome, código e senha são obrigatórios' });
  }
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(`
      INSERT INTO drivers (name, birth_date, whatsapp, login_code, password, created_by)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, login_code, whatsapp, birth_date, active, blocked, created_at
    `, [name, birth_date||null, whatsapp||null, login_code, hash, req.user.id]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Código de login já existe' });
    res.status(500).json({ error: 'Erro ao cadastrar motorista' });
  }
});

// ── PATCH /api/drivers/:id — editar ─────────────────────
router.patch('/:id', auth, adminOnly, async (req, res) => {
  const { name, birth_date, whatsapp, password } = req.body;
  try {
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      await pool.query('UPDATE drivers SET password = $1, updated_at = NOW() WHERE id = $2', [hash, req.params.id]);
    }
    const result = await pool.query(`
      UPDATE drivers SET
        name = COALESCE($1, name),
        birth_date = COALESCE($2, birth_date),
        whatsapp = COALESCE($3, whatsapp),
        updated_at = NOW()
      WHERE id = $4 RETURNING id, name, login_code, whatsapp, birth_date, active, blocked
    `, [name||null, birth_date||null, whatsapp||null, req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Motorista não encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao editar motorista' });
  }
});

// ── PATCH /api/drivers/:id/block ─────────────────────────
router.patch('/:id/block', auth, adminOnly, async (req, res) => {
  const { blocked, block_reason } = req.body;
  try {
    const result = await pool.query(`
      UPDATE drivers SET blocked = $1, block_reason = $2, updated_at = NOW()
      WHERE id = $3 RETURNING id, name, blocked, block_reason
    `, [blocked, block_reason||null, req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Motorista não encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao bloquear/desbloquear motorista' });
  }
});

// ── POST /api/drivers/:id/vehicles — adicionar veículo ──
router.post('/:id/vehicles', auth, adminOnly, async (req, res) => {
  const { plate, brand, model, color, year, type } = req.body;
  if (!plate) return res.status(400).json({ error: 'Placa é obrigatória' });
  try {
    const result = await pool.query(`
      INSERT INTO vehicles (driver_id, plate, brand, model, color, year, type)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *
    `, [req.params.id, plate.toUpperCase(), brand||null, model||null, color||null, year||null, type||'sedan']);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Placa já cadastrada' });
    res.status(500).json({ error: 'Erro ao cadastrar veículo' });
  }
});

module.exports = router;
