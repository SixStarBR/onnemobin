// src/routes/clients.js
const router = require('express').Router();
const pool   = require('../db/pool');
const { auth, adminOnly } = require('../middleware/auth');

router.get('/', auth, adminOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT c.*, COUNT(d.id)::int AS demand_count
      FROM clients c
      LEFT JOIN demands d ON d.client_id = c.id
      WHERE c.active = TRUE
      GROUP BY c.id ORDER BY c.name
    `);
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Erro ao buscar clientes' }); }
});

router.get('/:id', auth, adminOnly, async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM clients WHERE id = $1', [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Cliente não encontrado' });
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Erro ao buscar cliente' }); }
});

router.post('/', auth, adminOnly, async (req, res) => {
  const { name, cnpj, email, phone, contact_name, contact_phone, address, internal_notes } = req.body;
  if (!name) return res.status(400).json({ error: 'Nome é obrigatório' });
  try {
    const result = await pool.query(`
      INSERT INTO clients (name, cnpj, email, phone, contact_name, contact_phone, address, internal_notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
    `, [name, cnpj||null, email||null, phone||null, contact_name||null, contact_phone||null, address||null, internal_notes||null, req.user.id]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'CNPJ já cadastrado' });
    res.status(500).json({ error: 'Erro ao cadastrar cliente' });
  }
});

router.patch('/:id', auth, adminOnly, async (req, res) => {
  const { name, cnpj, email, phone, contact_name, contact_phone, address, internal_notes } = req.body;
  try {
    const result = await pool.query(`
      UPDATE clients SET
        name = COALESCE($1, name), cnpj = COALESCE($2, cnpj),
        email = COALESCE($3, email), phone = COALESCE($4, phone),
        contact_name = COALESCE($5, contact_name), contact_phone = COALESCE($6, contact_phone),
        address = COALESCE($7, address), internal_notes = COALESCE($8, internal_notes),
        updated_at = NOW()
      WHERE id = $9 RETURNING *
    `, [name||null, cnpj||null, email||null, phone||null, contact_name||null, contact_phone||null, address||null, internal_notes||null, req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Cliente não encontrado' });
    res.json(result.rows[0]);
  } catch (err) { res.status(500).json({ error: 'Erro ao editar cliente' }); }
});

module.exports = router;


// ─────────────────────────────────────────────────────────────
// src/routes/admins.js  (exportado no mesmo arquivo por brevidade)
// ─────────────────────────────────────────────────────────────
const adminRouter = require('express').Router();
const bcrypt2 = require('bcryptjs');

adminRouter.get('/', auth, adminOnly, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, login_code, active, last_login, last_ip, created_at FROM admins ORDER BY created_at'
    );
    res.json(result.rows);
  } catch (err) { res.status(500).json({ error: 'Erro ao buscar admins' }); }
});

adminRouter.post('/', auth, adminOnly, async (req, res) => {
  const { name, login_code, password } = req.body;
  if (!name || !login_code || !password) {
    return res.status(400).json({ error: 'Nome, código e senha são obrigatórios' });
  }
  try {
    const hash = await bcrypt2.hash(password, 10);
    const result = await pool.query(`
      INSERT INTO admins (name, login_code, password)
      VALUES ($1, $2, $3) RETURNING id, name, login_code, active, created_at
    `, [name, login_code, hash]);
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Código de login já existe' });
    res.status(500).json({ error: 'Erro ao criar admin' });
  }
});

adminRouter.patch('/:id/password', auth, adminOnly, async (req, res) => {
  const { password } = req.body;
  if (!password || password.length < 8) return res.status(400).json({ error: 'Senha deve ter mínimo 8 caracteres' });
  try {
    const hash = await bcrypt2.hash(password, 10);
    await pool.query('UPDATE admins SET password = $1, updated_at = NOW() WHERE id = $2', [hash, req.params.id]);
    res.json({ message: 'Senha atualizada' });
  } catch (err) { res.status(500).json({ error: 'Erro ao atualizar senha' }); }
});

adminRouter.patch('/:id/revoke', auth, adminOnly, async (req, res) => {
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Não é possível revogar seu próprio acesso' });
  try {
    await pool.query('UPDATE admins SET active = FALSE, updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ message: 'Acesso revogado' });
  } catch (err) { res.status(500).json({ error: 'Erro ao revogar acesso' }); }
});

module.exports = { clientsRouter: router, adminsRouter: adminRouter };
