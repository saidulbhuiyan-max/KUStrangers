const crypto = require('crypto');
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = process.env.PORT || 3000;
const TRUST_PROXY = process.env.TRUST_PROXY === '1'; // hosting (Render etc.) e 1 din
const HALLS = ['KHAJA', 'KHABA', 'BIRU', 'OPORAJITA', 'BIJOY 24'];
const GENDERS = ['male', 'female'];
const BAN_AFTER = 3;                  // 3 jon alada manush red flag dile
const BAN_MS = 30 * 60 * 1000;        // 30 minute block
const MAX_PER_IP = 100;               // campus wifi te onek jon ek IP share kore

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const io = new Server(server, {
  maxHttpBufferSize: 4096,
  allowRequest: (req, cb) => {        // onno website theke connect bondho
    const origin = req.headers.origin;
    if (!origin) return cb(null, true);
    try { cb(null, new URL(origin).host === req.headers.host); }
    catch { cb(null, false); }
  }
});

// Shob kichu shudhu memory te. Kono chat save ba log hoy na.
const salt = crypto.randomBytes(32);
const queue = [];
const perIp = new Map();
const reports = new Map();            // ipHash -> Set(reporter ipHash)
const bans = new Map();               // ipHash -> expiry time

function ipHash(socket) {
  const fwd = TRUST_PROXY && socket.handshake.headers['x-forwarded-for'];
  const ip = fwd ? fwd.split(',').pop().trim() : socket.handshake.address;
  return crypto.createHmac('sha256', salt).update(ip).digest('hex');
}

const sendOnline = () => io.emit('online', io.of('/').sockets.size);

function dequeue(s) {
  const i = queue.indexOf(s);
  if (i !== -1) queue.splice(i, 1);
}

function leave(s) {
  dequeue(s);
  const p = s.data.partner;
  if (!p) return;
  s.data.partner = null;
  p.data.partner = null;
  p.emit('partner_left');
}

function compatible(a, b) {
  return !a.data.avoid.has(b.id) && !b.data.avoid.has(a.id);
}

function findPartner(s) {
  leave(s);
  let pool = queue.filter(o => compatible(s, o));
  const fresh = pool.filter(o => o.id !== s.data.last);
  if (fresh.length) pool = fresh;
  if (!pool.length) {
    queue.push(s);
    return s.emit('waiting');
  }
  const p = pool[crypto.randomInt(pool.length)];   // random match
  dequeue(p);
  s.data.partner = p; p.data.partner = s;
  s.data.last = p.id; p.data.last = s.id;
  s.data.flagged = false; p.data.flagged = false;
  s.emit('matched'); p.emit('matched');
}

io.use((socket, next) => {
  const h = ipHash(socket);
  if ((bans.get(h) || 0) > Date.now()) return next(new Error('banned'));
  if ((perIp.get(h) || 0) >= MAX_PER_IP) return next(new Error('busy'));
  socket.data = { ip: h, partner: null, profile: null, avoid: new Set(), last: null, flagged: false, times: [], lastFind: 0 };
  next();
});

io.on('connection', socket => {
  const d = socket.data;
  perIp.set(d.ip, (perIp.get(d.ip) || 0) + 1);
  sendOnline();

  socket.on('join', (p) => {
    if (!p || !GENDERS.includes(p.gender) || !HALLS.includes(p.hall) || p.adult !== true) return;
    d.profile = { gender: p.gender, hall: p.hall };  // partner ke dekhano hoy na
    findPartner(socket);
  });

  socket.on('find', () => {
    if (!d.profile || Date.now() - d.lastFind < 1000) return;
    d.lastFind = Date.now();
    findPartner(socket);
  });

  socket.on('end', () => leave(socket));

  socket.on('message', (text) => {
    if (!d.partner || typeof text !== 'string') return;
    const msg = text.trim().slice(0, 500);
    if (!msg) return;
    const now = Date.now();
    d.times = d.times.filter(t => now - t < 5000);
    if (d.times.length >= 8) return socket.emit('notice', 'Ektu aste, onek druto message pathacchen.');
    d.times.push(now);
    socket.emit('message', { mine: true, text: msg });
    d.partner.emit('message', { mine: false, text: msg });
  });

  socket.on('typing', () => d.partner && d.partner.emit('typing'));

  socket.on('flag', (color) => {
    const p = d.partner;
    if (!p || d.flagged || !['green', 'red'].includes(color)) return;
    d.flagged = true;
    if (color === 'green') {
      p.emit('notice', 'Apnar partner apnake green flag diyeche.');
      return socket.emit('notice', 'Green flag deya hoyeche.');
    }
    d.avoid.add(p.id);
    const set = reports.get(p.data.ip) || new Set();
    set.add(d.ip);
    reports.set(p.data.ip, set);
    leave(socket);
    socket.emit('reported');
    if (set.size >= BAN_AFTER) {
      bans.set(p.data.ip, Date.now() + BAN_MS);
      reports.delete(p.data.ip);
      p.emit('notice', 'Onek report er karone apni 30 minute block.');
      p.disconnect(true);
    }
  });

  socket.on('disconnect', () => {
    leave(socket);
    const n = perIp.get(d.ip) - 1;
    n > 0 ? perIp.set(d.ip, n) : perIp.delete(d.ip);
    sendOnline();
  });
});

server.listen(PORT, () => console.log(`KU Strangers: http://localhost:${PORT}`));
