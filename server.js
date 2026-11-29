const express = require('express');
const session = require('express-session');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcryptjs');
const multer = require('multer');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.SERVER_PORT || process.env.PORT || 3000;

const DATA_DIR = path.join(__dirname, 'data');
const STORAGE_DIR = path.join(__dirname, 'storage');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });

const db = new sqlite3.Database(path.join(DATA_DIR, 'cloud.db'));
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT DEFAULT 'user',
    quota_mb INTEGER DEFAULT 5120
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS shares (
    token TEXT PRIMARY KEY,
    owner_username TEXT NOT NULL,
    file_rel_path TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`);
  db.run(`INSERT OR IGNORE INTO settings (key, value) VALUES ('default_quota_mb', '5120')`);
});

function getSetting(key, fallback = '') {
  return new Promise((resolve) => {
    db.get("SELECT value FROM settings WHERE key = ?", [key], (err, row) => {
      resolve(row ? row.value : fallback);
    });
  });
}

function getSafeUserPath(username, subPath = '') {
  const userRoot = path.resolve(STORAGE_DIR, username);
  if (!fs.existsSync(userRoot)) fs.mkdirSync(userRoot, { recursive: true });
  const cleanSub = String(subPath || '').replace(/^(\.\.(\/|\\|$))+/, '').replace(/^\/+/, '');
  const targetPath = path.resolve(userRoot, cleanSub);
  if (!targetPath.startsWith(userRoot)) {
    throw new Error('Acces interdit hors du dossier prive.');
  }
  return targetPath;
}

function getPeopleDir(username) {
  const pDir = getSafeUserPath(username, 'Personnes');
  if (!fs.existsSync(pDir)) fs.mkdirSync(pDir, { recursive: true });
  return pDir;
}

function getDirSize(dirPath) {
  let total = 0;
  if (!fs.existsSync(dirPath)) return 0;
  for (const file of fs.readdirSync(dirPath)) {
    const full = path.join(dirPath, file);
    const stat = fs.statSync(full);
    total += stat.isDirectory() ? getDirSize(full) : stat.size;
  }
  return total;
}

function requireAuth(req, res, next) {
  if (!req.session.user) return res.status(401).json({ error: 'Non connecte' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== 'admin') {
    return res.status(403).json({ error: 'Acces admin requis' });
  }
  next();
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    try {
      const target = getSafeUserPath(req.session.user.username, req.body.currentPath || '');
      if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
      cb(null, target);
    } catch (e) {
      cb(e);
    }
  },
  filename: (req, file, cb) => {
    const safeName = path.basename(Buffer.from(file.originalname, 'latin1').toString('utf8'));
    cb(null, safeName);
  }
});
const upload = multer({ storage });

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'privecloud-secret-key-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Routes modularisees
require('./routes/auth')(app, db, bcrypt, getSetting, getSafeUserPath, getPeopleDir, getDirSize, requireAuth, PORT);
require('./routes/files')(app, db, upload, crypto, path, fs, getSafeUserPath, getPeopleDir, getDirSize, requireAuth);
require('./routes/admin')(app, db, bcrypt, fs, path, STORAGE_DIR, getSafeUserPath, getPeopleDir, getDirSize, requireAuth, requireAdmin);

// Fichiers statiques frontend
app.use(express.static(path.join(__dirname, 'public')));

app.listen(PORT, '0.0.0.0', () => {
  console.log('====================================================');
  console.log('PriveCloud v2 demarre avec succes !');
  console.log('Lien local : http://0.0.0.0:' + PORT);
  console.log('Utilise l IP ou le domaine de ton allocation Pterodactyl avec le port ' + PORT);
  console.log('====================================================');
});
