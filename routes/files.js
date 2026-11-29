module.exports = function registerFileRoutes(app, db, upload, crypto, path, fs, getSafeUserPath, getPeopleDir, getDirSize, requireAuth) {
  app.get('/api/people', requireAuth, (req, res) => {
    try {
      const pDir = getPeopleDir(req.session.user.username);
      const people = fs.readdirSync(pDir)
        .filter((name) => fs.statSync(path.join(pDir, name)).isDirectory())
        .map((name) => {
          const folderPath = path.join(pDir, name);
          const count = fs.readdirSync(folderPath).length;
          const size = getDirSize(folderPath);
          return { name, count, size };
        });
      res.json({ people });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.post('/api/people', requireAuth, (req, res) => {
    try {
      const cleanName = path.basename((req.body.name || '').trim()).replace(/[\\/:*?"<>|]/g, '');
      if (!cleanName) return res.status(400).json({ error: 'Nom de personne invalide' });
      const target = getSafeUserPath(req.session.user.username, path.join('Personnes', cleanName));
      if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
      res.json({ success: true, folder: 'Personnes/' + cleanName });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.get('/api/files', requireAuth, (req, res) => {
    try {
      const subPath = req.query.path || '';
      const target = getSafeUserPath(req.session.user.username, subPath);
      const items = fs.readdirSync(target).map((name) => {
        const full = path.join(target, name);
        const stat = fs.statSync(full);
        return { name, isDir: stat.isDirectory(), size: stat.size, mtime: stat.mtime };
      });
      items.sort((a, b) => (b.isDir - a.isDir) || a.name.localeCompare(b.name));
      res.json({ path: subPath, items });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.post('/api/mkdir', requireAuth, (req, res) => {
    try {
      const { currentPath, name } = req.body;
      const cleanName = path.basename((name || '').trim());
      if (!cleanName) return res.status(400).json({ error: 'Nom invalide' });
      const target = getSafeUserPath(req.session.user.username, path.join(currentPath || '', cleanName));
      if (!fs.existsSync(target)) fs.mkdirSync(target, { recursive: true });
      res.json({ success: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.post('/api/rename', requireAuth, (req, res) => {
    try {
      const { itemPath, newName } = req.body;
      const cleanNew = path.basename((newName || '').trim());
      if (!cleanNew) return res.status(400).json({ error: 'Nouveau nom invalide' });
      const oldTarget = getSafeUserPath(req.session.user.username, itemPath);
      const newTarget = path.join(path.dirname(oldTarget), cleanNew);
      const userRoot = getSafeUserPath(req.session.user.username);
      if (!newTarget.startsWith(userRoot)) return res.status(400).json({ error: 'Chemin interdit' });
      fs.renameSync(oldTarget, newTarget);
      res.json({ success: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.post('/api/upload', requireAuth, (req, res) => {
    const userRoot = getSafeUserPath(req.session.user.username);
    const usedBytes = getDirSize(userRoot);
    const quotaBytes = req.session.user.quota_mb * 1024 * 1024;
    if (usedBytes >= quotaBytes) {
      return res.status(413).json({ error: 'Quota de stockage depasse !' });
    }
    upload.array('files')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.message });
      res.json({ success: true });
    });
  });

  app.get('/api/download', requireAuth, (req, res) => {
    try {
      const target = getSafeUserPath(req.session.user.username, req.query.path || '');
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return res.status(404).send('Fichier introuvable');
      }
      if (req.query.preview === '1') {
        res.sendFile(target);
      } else {
        res.download(target);
      }
    } catch (e) {
      res.status(400).send(e.message);
    }
  });

  app.post('/api/delete', requireAuth, (req, res) => {
    try {
      const target = getSafeUserPath(req.session.user.username, req.body.path || '');
      const userRoot = getSafeUserPath(req.session.user.username);
      if (target === userRoot) return res.status(400).json({ error: 'Suppression impossible' });
      fs.rmSync(target, { recursive: true, force: true });
      res.json({ success: true });
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  // Partage public par lien
  app.post('/api/share', requireAuth, (req, res) => {
    try {
      const relPath = String(req.body.path || '').replace(/^\/+/, '');
      const target = getSafeUserPath(req.session.user.username, relPath);
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        return res.status(400).json({ error: 'Seul un fichier peut etre partage' });
      }
      const token = crypto.randomBytes(12).toString('hex');
      db.run(
        "INSERT INTO shares (token, owner_username, file_rel_path, created_at) VALUES (?, ?, ?, ?)",
        [token, req.session.user.username, relPath, Date.now()],
        () => {
          res.json({ success: true, token, shareUrl: `/s/${token}` });
        }
      );
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  });

  app.get('/api/shares', requireAuth, (req, res) => {
    db.all("SELECT token, file_rel_path, created_at FROM shares WHERE owner_username = ? ORDER BY created_at DESC", [req.session.user.username], (err, rows) => {
      res.json({ shares: rows || [] });
    });
  });

  app.delete('/api/shares/:token', requireAuth, (req, res) => {
    db.run("DELETE FROM shares WHERE token = ? AND owner_username = ?", [req.params.token, req.session.user.username], () => {
      res.json({ success: true });
    });
  });

  app.get('/s/:token', (req, res) => {
    db.get("SELECT * FROM shares WHERE token = ?", [req.params.token], (err, share) => {
      if (!share) return res.status(404).send('Lien de partage invalide ou expire.');
      try {
        const target = getSafeUserPath(share.owner_username, share.file_rel_path);
        if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
          return res.status(404).send('Fichier introuvable.');
        }
        res.download(target);
      } catch (e) {
        res.status(400).send('Acces refuse.');
      }
    });
  });
};
