// src/routes/gps.js  +  src/socket/tracker.js (combinado)
// Recebe posição GPS do app do motorista e emite via WebSocket para os admins

const router = require('express').Router();
const pool   = require('../db/pool');
const { auth, driverOnly } = require('../middleware/auth');

// ── POST /api/gps — motorista envia posição ──────────────
// Chamado a cada 3–5 segundos pelo app mobile
router.post('/', auth, driverOnly, async (req, res) => {
  const { lat, lng, speed_kmh = 0, heading = 0, accuracy, demand_id } = req.body;
  if (lat === undefined || lng === undefined) {
    return res.status(400).json({ error: 'lat e lng são obrigatórios' });
  }
  try {
    // Salva no banco (histórico)
    await pool.query(`
      INSERT INTO gps_track (driver_id, demand_id, lat, lng, speed_kmh, heading, accuracy)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, [req.user.id, demand_id||null, lat, lng, speed_kmh, heading, accuracy||null]);

    // Emite via WebSocket para a sala 'admin'
    const io = req.app.get('io');
    if (io) {
      io.to('admin-room').emit('driver:location', {
        driver_id:   req.user.id,
        driver_name: req.user.name,
        demand_id:   demand_id || null,
        lat, lng,
        speed_kmh:   parseFloat(speed_kmh).toFixed(1),
        heading,
        timestamp:   new Date().toISOString(),
      });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao salvar posição GPS' });
  }
});

// ── GET /api/gps/live — última posição de cada motorista ativo ──
router.get('/live', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT DISTINCT ON (g.driver_id)
        g.driver_id, g.lat, g.lng, g.speed_kmh, g.heading, g.recorded_at,
        g.demand_id,
        d.name AS driver_name,
        dem.pickup, dem.dropoff, dem.status AS demand_status,
        dem.dropoff_lat, dem.dropoff_lng
      FROM gps_track g
      JOIN drivers d ON g.driver_id = d.id
      LEFT JOIN demands dem ON g.demand_id = dem.id
      WHERE g.recorded_at > NOW() - INTERVAL '10 minutes'
      ORDER BY g.driver_id, g.recorded_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar posições' });
  }
});

// ── GET /api/gps/track/:demandId — histórico de rota ────
router.get('/track/:demandId', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT lat, lng, speed_kmh, heading, recorded_at
      FROM gps_track
      WHERE demand_id = $1
      ORDER BY recorded_at ASC
    `, [req.params.demandId]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar rota' });
  }
});

module.exports = router;
