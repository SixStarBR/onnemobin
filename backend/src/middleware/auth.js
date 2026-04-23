// src/middleware/auth.js
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');

// Verifica token JWT e injeta req.user
async function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token não fornecido' });
  }
  const token = header.slice(7);
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    // Verifica se token foi revogado
    if (decoded.jti) {
      const revoked = await pool.query(
        'SELECT id FROM revoked_tokens WHERE jti = $1', [decoded.jti]
      );
      if (revoked.rows.length > 0) {
        return res.status(401).json({ error: 'Token revogado' });
      }
    }
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Token inválido ou expirado' });
  }
}

// Apenas admins
function adminOnly(req, res, next) {
  if (req.user?.role !== 'admin') {
    return res.status(403).json({ error: 'Acesso restrito a administradores' });
  }
  next();
}

// Apenas motoristas
function driverOnly(req, res, next) {
  if (req.user?.role !== 'driver') {
    return res.status(403).json({ error: 'Acesso restrito a motoristas' });
  }
  next();
}

module.exports = { auth, adminOnly, driverOnly };
