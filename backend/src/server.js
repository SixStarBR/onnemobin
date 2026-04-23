// src/server.js — Servidor principal do Onne Mobin
require('dotenv').config();

const express    = require('express');
const http       = require('http');
const { Server } = require('socket.io');
const cors       = require('cors');
const rateLimit  = require('express-rate-limit');
const jwt        = require('jsonwebtoken');
const path       = require('path');

const authRoutes    = require('./routes/auth');
const demandRoutes  = require('./routes/demands');
const gpsRoutes     = require('./routes/gps');
const driverRoutes  = require('./routes/drivers');
const { clientsRouter, adminsRouter } = require('./routes/clients');

const app    = express();
const server = http.createServer(app);

// ── SOCKET.IO ──────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: [process.env.FRONTEND_URL || '*'],
    methods: ['GET', 'POST']
  },
  transports: ['websocket', 'polling']
});

app.set('io', io);

// Autenticação do WebSocket via JWT
io.use((socket, next) => {
  const token = socket.handshake.auth?.token || socket.handshake.query?.token;
  if (!token) return next(new Error('Token não fornecido'));
  try {
    const user = jwt.verify(token, process.env.JWT_SECRET);
    socket.user = user;
    next();
  } catch {
    next(new Error('Token inválido'));
  }
});

io.on('connection', (socket) => {
  const { id, name, role } = socket.user;
  console.log(`🔌 ${role === 'admin' ? '🛡' : '🚗'} ${name} conectou (${socket.id})`);

  // Admin entra na sala de monitoramento
  if (role === 'admin') {
    socket.join('admin-room');
    socket.emit('connected', { message: 'Conectado ao painel de rastreamento' });
  }

  // Motorista entra em sua própria sala
  if (role === 'driver') {
    socket.join(`driver-${id}`);
    socket.emit('connected', { message: 'Conectado ao servidor' });
  }

  // Motorista envia localização (alternativa ao HTTP POST)
  socket.on('driver:gps', async (data) => {
    if (socket.user.role !== 'driver') return;
    try {
      const pool = require('./db/pool');
      await pool.query(
        'INSERT INTO gps_track (driver_id, demand_id, lat, lng, speed_kmh, heading, accuracy) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [socket.user.id, data.demand_id||null, data.lat, data.lng, data.speed_kmh||0, data.heading||0, data.accuracy||null]
      );
      io.to('admin-room').emit('driver:location', {
        driver_id:   socket.user.id,
        driver_name: socket.user.name,
        ...data,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      console.error('GPS socket error:', err.message);
    }
  });

  // Admin envia notificação para motorista específico
  socket.on('admin:notify_driver', ({ driver_id, message, demand }) => {
    if (socket.user.role !== 'admin') return;
    io.to(`driver-${driver_id}`).emit('notification', { message, demand, from: 'admin' });
    console.log(`📨 Admin → Motorista ${driver_id}: ${message}`);
  });

  socket.on('disconnect', () => {
    console.log(`❌ ${name} desconectou`);
    if (role === 'driver') {
      io.to('admin-room').emit('driver:offline', { driver_id: id, driver_name: name });
    }
  });
});

// ── MIDDLEWARES ───────────────────────────────────────────
app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  credentials: true
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Rate limiting — protege contra brute force
app.use('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000, max: 20,
  message: { error: 'Muitas tentativas de login. Tente novamente em 15 minutos.' }
}));
app.use('/api', rateLimit({
  windowMs: 1 * 60 * 1000, max: 300,
  message: { error: 'Limite de requisições atingido. Aguarde.' }
}));

// Arquivos enviados (uploads)
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// ── ROTAS ─────────────────────────────────────────────────
app.use('/api/auth',    authRoutes);
app.use('/api/demands', demandRoutes);
app.use('/api/gps',     gpsRoutes);
app.use('/api/drivers', driverRoutes);
app.use('/api/clients', clientsRouter);
app.use('/api/admins',  adminsRouter);

// Health check (Railway/Render usam isso)
app.get('/health', (req, res) => res.json({
  status: 'ok',
  version: '1.0.0',
  app: 'Onne Mobin API',
  time: new Date().toISOString()
}));

// 404
app.use((req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

// Error handler
app.use((err, req, res, next) => {
  console.error('💥', err.stack);
  res.status(500).json({ error: 'Erro interno no servidor' });
});

// ── START ─────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`
  ╔═══════════════════════════════════════╗
  ║       Onne Mobin API — v1.0.0         ║
  ║  🚀 Rodando na porta ${PORT}             ║
  ║  📡 WebSocket ativo                   ║
  ║  🌍 ${process.env.NODE_ENV || 'development'}                        ║
  ╚═══════════════════════════════════════╝
  `);
});

module.exports = { app, server, io };
