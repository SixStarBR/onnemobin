// src/routes/auth.js
const router  = require('express').Router();
const bcrypt  = require('bcryptjs');
const jwt     = require('jsonwebtoken');
const crypto  = require('crypto');
const pool    = require('../db/pool');
const { auth } = require('../middleware/auth');

// ── POST /api/auth/login ─────────────────────────────────
// Login único para admins e motoristas
// Detecta automaticamente o tipo pelo código de acesso
router.post('/login', async (req, res) => {
  const { login_code, password } = req.body;
  if (!login_code || !password) {
    return res.status(400).json({ error: 'Código e senha são obrigatórios' });
  }

  try {
    // Tenta admin primeiro
    let user = null;
    let role = null;

    const adminRes = await pool.query(
      'SELECT * FROM admins WHERE login_code = $1 AND active = TRUE', [login_code]
    );
    if (adminRes.rows.length > 0) {
      user = adminRes.rows[0];
      role = 'admin';
    }

    // Tenta motorista
    if (!user) {
      const driverRes = await pool.query(
        'SELECT * FROM drivers WHERE login_code = $1 AND active = TRUE AND blocked = FALSE', [login_code]
      );
      if (driverRes.rows.length > 0) {
        user = driverRes.rows[0];
        role = 'driver';
      }
    }

    if (!user) {
      return res.status(401).json({ error: 'Código de acesso ou senha incorretos' });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) {
      return res.status(401).json({ error: 'Código de acesso ou senha incorretos' });
    }

    // Registra último login (admin)
    if (role === 'admin') {
      await pool.query(
        'UPDATE admins SET last_login = NOW(), last_ip = $1 WHERE id = $2',
        [req.ip, user.id]
      );
    }

    const jti = crypto.randomBytes(16).toString('hex');
    const token = jwt.sign(
      { id: user.id, name: user.name, login_code: user.login_code, role, jti },
      process.env.JWT_SECRET,
      { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
    );

    res.json({
      token,
      role,
      user: {
        id: user.id,
        name: user.name,
        login_code: user.login_code,
        role,
        ...(role === 'driver' && { whatsapp: user.whatsapp, photo_url: user.photo_url }),
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro interno no servidor' });
  }
});

// ── POST /api/auth/logout ────────────────────────────────
router.post('/logout', auth, async (req, res) => {
  try {
    if (req.user.jti) {
      const exp = new Date(req.user.exp * 1000);
      await pool.query(
        'INSERT INTO revoked_tokens (jti, expires_at) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [req.user.jti, exp]
      );
    }
    res.json({ message: 'Logout realizado com sucesso' });
  } catch (err) {
    res.status(500).json({ error: 'Erro ao fazer logout' });
  }
});

// ── GET /api/auth/me ─────────────────────────────────────
router.get('/me', auth, (req, res) => {
  res.json({ user: req.user });
});

module.exports = router;
