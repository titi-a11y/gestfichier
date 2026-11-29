module.exports = function registerAuthRoutes(app, db, bcrypt, getSetting, getSafeUserPath, getPeopleDir, getDirSize, requireAuth, PORT) {
  app.get('/api/status', async (req, res) => {
    const defaultQuota = parseInt(await getSetting('default_quota_mb', '5120'), 10);
    db.get("SELECT COUNT(*) AS count FROM users", [], (err, row) => {
      const needsSetup = !row || row.count === 0;
      if (needsSetup) {
        return res.json({ needsSetup: true, loggedIn: false, defaultQuotaMb: defaultQuota, port: PORT });
      }
      if (!req.session.user) {
        return res.json({ needsSetup: false, loggedIn: false, defaultQuotaMb: defaultQuota, port: PORT });
      }
      db.get("SELECT id, username, role, quota_mb FROM users WHERE id = ?", [req.session.user.id], (uErr, freshUser) => {
        if (!freshUser) {
          req.session.destroy(() => {});
          return res.json({ needsSetup: false, loggedIn: false, defaultQuotaMb: defaultQuota, port: PORT });
        }
        req.session.user = freshUser;
        const userRoot = getSafeUserPath(freshUser.username);
        const usedBytes = getDirSize(userRoot);
        res.json({
          needsSetup: false,
          loggedIn: true,
          user: freshUser,
          usedBytes,
          quotaBytes: freshUser.quota_mb * 1024 * 1024,
          defaultQuotaMb: defaultQuota,
          port: PORT
        });
      });
    });
  });

  app.post('/api/setup', (req, res) => {
    db.get("SELECT COUNT(*) AS count FROM users", [], (err, row) => {
      if (row && row.count > 0) {
        return res.status(400).json({ error: 'Configuration deja effectuee' });
      }
      const { username, password, quota_mb } = req.body;
      const cleanUser = (username || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (!cleanUser || !password || password.length < 4) {
        return res.status(400).json({ error: 'Identifiant valide et mot de passe (4 caracteres min.) requis' });
      }
      const quota = Math.max(100, parseInt(quota_mb || '5120', 10));
      const hash = bcrypt.hashSync(password, 10);
      db.run("INSERT OR REPLACE INTO settings (key, value) VALUES ('default_quota_mb', ?)", [String(quota)]);
      db.run(
        "INSERT INTO users (username, password, role, quota_mb) VALUES (?, ?, 'admin', ?)",
        [cleanUser, hash, quota * 10],
        function (insertErr) {
          if (insertErr) return res.status(500).json({ error: 'Erreur creation admin' });
          getSafeUserPath(cleanUser);
          getPeopleDir(cleanUser);
          req.session.user = { id: this.lastID, username: cleanUser, role: 'admin', quota_mb: quota * 10 };
          res.json({ success: true });
        }
      );
    });
  });

  app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    db.get("SELECT * FROM users WHERE username = ?", [(username || '').trim().toLowerCase()], (err, user) => {
      if (!user || !bcrypt.compareSync(password || '', user.password)) {
        return res.status(401).json({ error: 'Nom d utilisateur ou mot de passe incorrect' });
      }
      req.session.user = { id: user.id, username: user.username, role: user.role, quota_mb: user.quota_mb };
      res.json({ success: true });
    });
  });

  app.post('/api/logout', (req, res) => {
    req.session.destroy(() => {
      res.json({ success: true });
    });
  });

  app.post('/api/account/password', requireAuth, (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || newPassword.length < 4) {
      return res.status(400).json({ error: 'Nouveau mot de passe trop court (4 min.)' });
    }
    db.get("SELECT * FROM users WHERE id = ?", [req.session.user.id], (err, user) => {
      if (!user || !bcrypt.compareSync(currentPassword || '', user.password)) {
        return res.status(400).json({ error: 'Mot de passe actuel incorrect' });
      }
      const hash = bcrypt.hashSync(newPassword, 10);
      db.run("UPDATE users SET password = ? WHERE id = ?", [hash, user.id], () => {
        res.json({ success: true });
      });
    });
  });
};
