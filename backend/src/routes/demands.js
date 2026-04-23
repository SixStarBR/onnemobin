// src/routes/demands.js
const router = require('express').Router();
const pool   = require('../db/pool');
const { auth, adminOnly, driverOnly } = require('../middleware/auth');
const https  = require('https');

// ── Calcula distância via Google Maps ────────────────────
async function getDistance(origin, destination) {
  return new Promise((resolve) => {
    const key = process.env.GOOGLE_MAPS_API_KEY;
    if (!key || key === 'sua_chave_aqui') {
      return resolve({ distance_km: null, duration_min: null });
    }
    const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(origin)}&destinations=${encodeURIComponent(destination)}&key=${key}&language=pt-BR`;
    https.get(url, (res) => {
      let data = '';
      res.on('data', d => data += d);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          const el = json.rows?.[0]?.elements?.[0];
          if (el?.status === 'OK') {
            resolve({
              distance_km: (el.distance.value / 1000).toFixed(2),
              duration_min: Math.round(el.duration.value / 60)
            });
          } else resolve({ distance_km: null, duration_min: null });
        } catch { resolve({ distance_km: null, duration_min: null }); }
      });
    }).on('error', () => resolve({ distance_km: null, duration_min: null }));
  });
}

// ── GET /api/demands — listar (admin) ────────────────────
router.get('/', auth, adminOnly, async (req, res) => {
  const { status, client_id, driver_id, from, to, created_by } = req.query;
  let q = `
    SELECT d.*, 
      c.name AS client_name,
      dr.name AS driver_name, dr.login_code AS driver_code,
      v.plate, v.model AS vehicle_model, v.color AS vehicle_color,
      a.name AS assigned_by_name,
      cb.name AS created_by_name
    FROM demands d
    LEFT JOIN clients  c  ON d.client_id  = c.id
    LEFT JOIN drivers  dr ON d.driver_id  = dr.id
    LEFT JOIN vehicles v  ON d.vehicle_id = v.id
    LEFT JOIN admins   a  ON d.assigned_by = a.id
    LEFT JOIN admins   cb ON d.created_by  = cb.id
    WHERE 1=1
  `;
  const params = [];
  if (status)    { params.push(status);    q += ` AND d.status = $${params.length}`; }
  if (client_id) { params.push(client_id); q += ` AND d.client_id = $${params.length}`; }
  if (driver_id) { params.push(driver_id); q += ` AND d.driver_id = $${params.length}`; }
  if (from)      { params.push(from);      q += ` AND d.scheduled_at >= $${params.length}`; }
  if (to)        { params.push(to);        q += ` AND d.scheduled_at <= $${params.length}`; }
  if (created_by){ params.push(created_by);q += ` AND d.created_by = $${params.length}`; }
  q += ' ORDER BY d.scheduled_at DESC LIMIT 200';
  try {
    const result = await pool.query(q, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao buscar demandas' });
  }
});

// ── GET /api/demands/mine — demandas do motorista ────────
router.get('/mine', auth, driverOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.*, c.name AS client_name, v.plate, v.model AS vehicle_model, v.color AS vehicle_color
      FROM demands d
      LEFT JOIN clients  c ON d.client_id  = c.id
      LEFT JOIN vehicles v ON d.vehicle_id = v.id
      WHERE d.driver_id = $1
        AND d.status NOT IN ('cancelled')
        AND d.scheduled_at >= NOW() - INTERVAL '2 days'
      ORDER BY d.scheduled_at ASC
    `, [req.user.id]);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar suas demandas' });
  }
});

// ── GET /api/demands/:id ─────────────────────────────────
router.get('/:id', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT d.*,
        c.name AS client_name,
        dr.name AS driver_name,
        v.plate, v.model AS vehicle_model
      FROM demands d
      LEFT JOIN clients  c  ON d.client_id  = c.id
      LEFT JOIN drivers  dr ON d.driver_id  = dr.id
      LEFT JOIN vehicles v  ON d.vehicle_id = v.id
      WHERE d.id = $1
    `, [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Demanda não encontrada' });
    // Motorista só vê suas próprias demandas
    if (req.user.role === 'driver' && result.rows[0].driver_id !== req.user.id) {
      return res.status(403).json({ error: 'Acesso negado' });
    }
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar demanda' });
  }
});

// ── POST /api/demands — criar (admin) ───────────────────
router.post('/', auth, adminOnly, async (req, res) => {
  const { client_id, pickup, dropoff, scheduled_at, flight_number, passengers, notes } = req.body;
  if (!pickup || !dropoff || !scheduled_at) {
    return res.status(400).json({ error: 'Embarque, desembarque e horário são obrigatórios' });
  }
  try {
    const { distance_km, duration_min } = await getDistance(pickup, dropoff);
    const result = await pool.query(`
      INSERT INTO demands (client_id, pickup, dropoff, scheduled_at, flight_number, passengers, distance_km, duration_min, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      RETURNING *
    `, [client_id||null, pickup, dropoff, scheduled_at, flight_number||null, passengers||1, distance_km, duration_min, notes||null, req.user.id]);
    res.status(201).json({ ...result.rows[0], distance_km, duration_min });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao criar demanda' });
  }
});

// ── PATCH /api/demands/:id/assign — atribuir motorista (admin) ──
router.patch('/:id/assign', auth, adminOnly, async (req, res) => {
  const { driver_id, vehicle_id } = req.body;
  if (!driver_id || !vehicle_id) {
    return res.status(400).json({ error: 'Motorista e veículo são obrigatórios' });
  }
  try {
    const result = await pool.query(`
      UPDATE demands
      SET driver_id = $1, vehicle_id = $2, status = 'assigned',
          assigned_by = $3, assigned_at = NOW(), updated_at = NOW()
      WHERE id = $4 RETURNING *
    `, [driver_id, vehicle_id, req.user.id, req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Demanda não encontrada' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao atribuir motorista' });
  }
});

// ── PATCH /api/demands/:id/accept — motorista aceita ────
router.patch('/:id/accept', auth, driverOnly, async (req, res) => {
  try {
    const result = await pool.query(`
      UPDATE demands SET status = 'en_route', updated_at = NOW()
      WHERE id = $1 AND driver_id = $2 AND status = 'assigned'
      RETURNING *
    `, [req.params.id, req.user.id]);
    if (!result.rows[0]) return res.status(400).json({ error: 'Demanda não encontrada ou já aceita' });
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao aceitar demanda' });
  }
});

// ── POST /api/demands/:id/events — registrar evento ─────
router.post('/:id/events', auth, driverOnly, async (req, res) => {
  const { event_type, lat, lng, speed_kmh, note } = req.body;
  const validEvents = ['arrived','boarded','stopped','resumed','finished'];
  if (!validEvents.includes(event_type)) {
    return res.status(400).json({ error: `Evento inválido. Use: ${validEvents.join(', ')}` });
  }
  try {
    // Atualiza status da demanda
    const statusMap = { arrived:'arrived', boarded:'boarded', stopped:'stopped', resumed:'en_route', finished:'finished' };
    const extra = event_type === 'finished'
      ? ', started_at = COALESCE(started_at, NOW()), finished_at = NOW()'
      : event_type === 'arrived'
      ? ', started_at = COALESCE(started_at, NOW())'
      : '';
    await pool.query(
      `UPDATE demands SET status = $1, updated_at = NOW() ${extra} WHERE id = $2 AND driver_id = $3`,
      [statusMap[event_type], req.params.id, req.user.id]
    );
    // Salva o evento
    const ev = await pool.query(`
      INSERT INTO demand_events (demand_id, event_type, lat, lng, speed_kmh, note)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING *
    `, [req.params.id, event_type, lat||null, lng||null, speed_kmh||0, note||null]);

    res.status(201).json(ev.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Erro ao registrar evento' });
  }
});

// ── GET /api/demands/:id/events ──────────────────────────
router.get('/:id/events', auth, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM demand_events WHERE demand_id = $1 ORDER BY recorded_at ASC',
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Erro ao buscar eventos' });
  }
});

module.exports = router;
