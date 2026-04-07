const express = require('express');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'spin-wheel-dev-secret';
const MAX_SPINS_PER_DAY = 3;

const dataDir = path.join(__dirname, '..', 'data');
const dbPath = path.join(dataDir, 'store.json');

const defaultWheelItems = [
  '10 Coins',
  'Try Again',
  '25 Coins',
  'Free Spin',
  '50 Coins',
  'Mystery Box',
  '5 Coins',
  'Jackpot'
];

function ensureStorage() {
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  if (!fs.existsSync(dbPath)) {
    const seed = { config: { wheelItems: defaultWheelItems }, spins: [] };
    fs.writeFileSync(dbPath, JSON.stringify(seed, null, 2), 'utf8');
  }
}

function readDb() {
  ensureStorage();
  return JSON.parse(fs.readFileSync(dbPath, 'utf8'));
}

function writeDb(db) {
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2), 'utf8');
}

function startOfDayIso(date = new Date()) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({ error: 'Missing token' });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    return next();
  } catch (_err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

app.use(cors());
app.use(express.json());

app.post('/api/auth/session', (req, res) => {
  const { userId } = req.body;
  if (!userId || typeof userId !== 'string') {
    return res.status(400).json({ error: 'userId is required' });
  }

  const token = jwt.sign({ userId }, JWT_SECRET, { expiresIn: '24h' });
  return res.json({ token, userId });
});

app.get('/api/config', (_req, res) => {
  const db = readDb();
  return res.json({
    wheelItems: db.config?.wheelItems?.length ? db.config.wheelItems : defaultWheelItems,
    maxSpinsPerDay: MAX_SPINS_PER_DAY
  });
});

app.get('/api/history', authMiddleware, (req, res) => {
  const db = readDb();
  const userSpins = db.spins
    .filter((spin) => spin.userId === req.user.userId)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  return res.json({ userId: req.user.userId, spins: userSpins });
});

app.post('/api/spin', authMiddleware, (req, res) => {
  const { result } = req.body;
  if (!result || typeof result !== 'string') {
    return res.status(400).json({ error: 'result is required' });
  }

  const db = readDb();
  const todayStart = startOfDayIso();
  const todaysSpins = db.spins.filter(
    (spin) => spin.userId === req.user.userId && spin.timestamp >= todayStart
  );

  if (todaysSpins.length >= MAX_SPINS_PER_DAY) {
    return res.status(429).json({
      error: `Daily spin limit reached (${MAX_SPINS_PER_DAY})`,
      remainingSpins: 0
    });
  }

  const entry = {
    userId: req.user.userId,
    result,
    timestamp: new Date().toISOString()
  };

  db.spins.push(entry);
  writeDb(db);

  return res.status(201).json({
    spin: entry,
    remainingSpins: MAX_SPINS_PER_DAY - (todaysSpins.length + 1)
  });
});

app.use((err, _req, res, _next) => {
  console.error('Unexpected error:', err);
  return res.status(500).json({ error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`API server running on http://localhost:${PORT}`);
});
