require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const db = require('./db');

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me-in-production';
const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));

// ---------- Auth REST endpoints ----------

app.post('/api/signup', async (req, res) => {
  try {
    const { username, password, securityQuestion, securityAnswer } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password are both required' });
    }
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return res.status(400).json({ error: 'Username can only contain letters, numbers, underscore (3-20 chars)' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (!securityQuestion || !securityAnswer || !securityAnswer.trim()) {
      return res.status(400).json({ error: 'Please set a security question and answer (used for password reset)' });
    }
    if (db.findUserByUsername(username)) {
      return res.status(409).json({ error: 'This username is already taken' });
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const securityAnswerHash = await bcrypt.hash(securityAnswer.trim().toLowerCase(), 10);
    const user = db.createUser({
      username, passwordHash, securityQuestion, securityAnswerHash, createdAt: Date.now()
    });
    const token = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, username: user.username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const user = db.findUserByUsername(username || '');
    if (!user) return res.status(401).json({ error: 'Incorrect username or password' });
    const ok = await bcrypt.compare(password || '', user.passwordHash);
    if (!ok) return res.status(401).json({ error: 'Incorrect username or password' });
    const token = jwt.sign({ username: user.username }, JWT_SECRET, { expiresIn: '30d' });
    res.json({ token, username: user.username });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

// Step 1 of forgot-password: look up the security question for a username.
// (Does not reveal whether the account exists beyond the question itself.)
app.get('/api/security-question/:username', (req, res) => {
  const user = db.findUserByUsername(req.params.username || '');
  if (!user || !user.securityQuestion) {
    return res.status(404).json({ error: 'No account found with that username' });
  }
  res.json({ securityQuestion: user.securityQuestion });
});

// Step 2 of forgot-password: verify the security answer and set a new password.
app.post('/api/forgot-password', async (req, res) => {
  try {
    const { username, securityAnswer, newPassword } = req.body || {};
    const user = db.findUserByUsername(username || '');
    if (!user || !user.securityAnswerHash) {
      return res.status(404).json({ error: 'No account found with that username' });
    }
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }
    const ok = await bcrypt.compare((securityAnswer || '').trim().toLowerCase(), user.securityAnswerHash);
    if (!ok) return res.status(401).json({ error: 'Security answer is incorrect' });

    user.passwordHash = await bcrypt.hash(newPassword, 10);
    db.updateUser(user);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error' });
  }
});

function authMiddleware(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No token' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: 'Invalid/expired token' });
  }
}

// list all users (to start a chat with someone) - excludes self
app.get('/api/users', authMiddleware, (req, res) => {
  const users = db.getUsers()
    .map(u => u.username)
    .filter(u => u.toLowerCase() !== req.user.username.toLowerCase());
  res.json({ users });
});

// message history for a room (ciphertext only - server never decrypts)
app.get('/api/messages/:otherUser', authMiddleware, (req, res) => {
  const roomId = db.roomIdFor(req.user.username, req.params.otherUser);
  res.json({ roomId, messages: db.getMessages(roomId) });
});

// ---------- Socket.IO real-time relay ----------

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    const payload = jwt.verify(token, JWT_SECRET);
    socket.username = payload.username;
    next();
  } catch (e) {
    next(new Error('unauthorized'));
  }
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.username}`);
  io.emit('presence', { username: socket.username, online: true });

  // client sends already-encrypted payload; server just relays + stores ciphertext
  socket.on('message', (payload) => {
    const { to, type, ciphertext, meta } = payload || {};
    if (!to || !ciphertext) return;
    const roomId = db.roomIdFor(socket.username, to);
    const msg = {
      roomId,
      from: socket.username,
      to,
      type: type || 'text',       // 'text' | 'image' | 'voice'
      ciphertext,                 // base64 chaos-cipher output - server cannot read this
      meta: meta || null,         // e.g. { mime, durationSec } - non-sensitive metadata only
      ts: Date.now()
    };
    db.addMessage(msg);
    io.to(`user:${to}`).to(`user:${socket.username}`).emit('message', msg);
  });

  socket.on('typing', ({ to }) => {
    if (to) io.to(`user:${to}`).emit('typing', { from: socket.username });
  });

  socket.on('disconnect', () => {
    io.emit('presence', { username: socket.username, online: false });
  });
});

server.listen(PORT, () => {
  console.log(`Chaos-chat server running on http://localhost:${PORT}`);
});
