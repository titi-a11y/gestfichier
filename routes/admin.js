module.exports = function registerAdminRoutes(app, db, bcrypt, fs, path, STORAGE_DIR, getSafeUserPath, getPeopleDir, getDirSize, requireAuth, requireAdmin) {
  app.get('/api/admin/users', requireAdmin, (req, res) => {
    db.all("SELECT id, username, role, quota_mb FROM users", [], (err, rows) => {
      const enriched = rows.map((u) => ({
        ...u,
        used_mb: Math.round(getDirSize(getSafeUserPath(u.username)) / (1024 * 1024))
      }));
      res.json(enriched);
    });
  });

  app.post('/api/admin/users', requireAdmin, (req, res) => {
    const { username, password, quota_mb } = req.body;
    const cleanUser = (username || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!cleanUser || !password) return res.status(400).json({ error: 'Nom ou mot de passe invalide' });
    const hash = bcrypt.hashSync(password, 10);
    db.run(
      "INSERT INTO users (username, password, role, quota_mb) VALUES (?, ?, 'user', ?)",
      [cleanUser, hash, Math.max(50, parseInt(quota_mb || '5120', 10))],
      function (err) {
        if (err) return res.status(400).json({ error: 'Utilisateur deja existant' });
        getSafeUserPath(cleanUser);
        getPeopleDir(cleanUser);
        res.json({ success: true });
      }
    );
  });

  app.put('/api/admin/users/:id', requireAdmin, (req, res) => {
    const { password, quota_mb } = req.body;
    const updates = [];
    const params = [];
    if (quota_mb !== undefined && quota_mb !== '') {
      updates.push("quota_mb = ?");
      params.push(Math.max(50, parseInt(quota_mb, 10)));
    }
    if (password && password.length >= 4) {
      updates.push("password = ?");
      params.push(bcrypt.hashSync(password, 10));
    }
    if (!updates.length) return res.status(400).json({ error: 'Aucune modification fournie' });
    params.push(req.params.id);
    db.run("UPDATE users SET " + updates.join(', ') + " WHERE id = ?", params, () => {
      res.json({ success: true });
    });
  });

  app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
    db.get("SELECT username, role FROM users WHERE id = ?", [req.params.id], (err, user) => {
      if (!user || user.role === 'admin') return res.status(400).json({ error: 'Suppression impossible' });
      db.run("DELETE FROM users WHERE id = ?", [req.params.id], () => {
        fs.rmSync(path.join(STORAGE_DIR, user.username), { recursive: true, force: true });
        res.json({ success: true });
      });
    });
  });

  app.post('/api/admin/settings', requireAdmin, (req, res) => {
    const quota = Math.max(100, parseInt(req.body.default_quota_mb || '5120', 10));
    db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('default_quota_mb', ?)", [String(quota)], () => {
      res.json({ success: true });
    });
  });
};
