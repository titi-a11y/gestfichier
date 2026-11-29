let currentPath = '';
let currentUser = null;

async function init() {
  const res = await fetch('/api/status');
  const data = await res.json();

  if (data.needsSetup) {
    document.getElementById('setupQuota').value = data.defaultQuotaMb || 5120;
    document.getElementById('setupView').classList.remove('hidden');
    return;
  }
  if (!data.loggedIn) {
    document.getElementById('loginView').classList.remove('hidden');
    return;
  }

  currentUser = data.user;
  document.getElementById('setupView').classList.add('hidden');
  document.getElementById('loginView').classList.add('hidden');
  document.getElementById('appView').classList.remove('hidden');

  document.getElementById('sideUser').textContent = 'Connecte : ' + currentUser.username + ' (' + currentUser.role + ')';
  document.getElementById('currentOrigin').textContent = window.location.origin;
  document.getElementById('defaultQuotaInput').value = data.defaultQuotaMb || 5120;

  if (currentUser.role === 'admin') {
    document.getElementById('nav-users').classList.remove('hidden');
    document.getElementById('adminSettingsBox').classList.remove('hidden');
  }

  const usedMb = (data.usedBytes / (1024*1024)).toFixed(1);
  const quotaMb = currentUser.quota_mb;
  document.getElementById('quotaText').textContent = usedMb + ' Mo / ' + quotaMb + ' Mo';
  document.getElementById('quotaFill').style.width = Math.min(100, (usedMb / quotaMb) * 100) + '%';

  loadFiles(currentPath);
}

function switchTab(tab) {
  const titles = {
    files: 'Mes fichiers',
    people: 'Dossiers personnes',
    shares: 'Liens de partage',
    users: 'Gestion des utilisateurs',
    account: 'Mon compte',
    settings: 'Parametres'
  };
  document.getElementById('pageTitle').textContent = titles[tab] || tab;
  for (const k of Object.keys(titles)) {
    const sec = document.getElementById('tab-' + k);
    const btn = document.getElementById('nav-' + k);
    if (sec) sec.classList.toggle('hidden', k !== tab);
    if (btn) btn.classList.toggle('active', k === tab);
  }
  if (tab === 'files') loadFiles(currentPath);
  if (tab === 'people') loadPeople();
  if (tab === 'shares') loadShares();
  if (tab === 'users') loadUsers();
}

async function runSetup() {
  const username = document.getElementById('setupUser').value;
  const password = document.getElementById('setupPass').value;
  const quota_mb = document.getElementById('setupQuota').value;
  const res = await fetch('/api/setup', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ username, password, quota_mb })
  });
  const data = await res.json();
  if (data.success) location.reload();
  else document.getElementById('setupErr').textContent = data.error;
}

async function login() {
  const username = document.getElementById('loginUser').value;
  const password = document.getElementById('loginPass').value;
  const res = await fetch('/api/login', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ username, password })
  });
  const data = await res.json();
  if (data.success) location.reload();
  else document.getElementById('loginErr').textContent = data.error;
}

async function logout() {
  await fetch('/api/logout', { method: 'POST' });
  location.reload();
}

function formatSize(bytes) {
  if (!bytes) return '0 o';
  const k = 1024, sizes = ['o', 'Ko', 'Mo', 'Go'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

async function loadFiles(path = currentPath) {
  currentPath = path;
  const res = await fetch('/api/files?path=' + encodeURIComponent(currentPath));
  const data = await res.json();

  const parts = currentPath ? currentPath.split('/') : [];
  let bcHtml = '<span onclick="loadFiles(\\'\\')">Racine</span>';
  let acc = '';
  for (const p of parts) {
    acc += (acc ? '/' : '') + p;
    const snap = acc;
    bcHtml += ' / <span onclick="loadFiles(\\'' + snap + '\\')">' + p + '</span>';
  }
  document.getElementById('breadcrumb').innerHTML = bcHtml;

  const tbody = document.getElementById('fileList');
  tbody.innerHTML = data.items.length ? '' : '<tr><td colspan="3" style="text-align:center;color:var(--muted)">Dossier vide</td></tr>';
  for (const item of data.items) {
    const itemPath = (currentPath ? currentPath + '/' : '') + item.name;
    const esc = itemPath.replace(/'/g, "\\\\'");
    const escName = item.name.replace(/'/g, "\\\\'");
    const clickAction = item.isDir ? `loadFiles('${esc}')` : `previewFile('${esc}')`;
    tbody.innerHTML += `<tr>
      <td><div class="item-name" onclick="${clickAction}">${item.isDir ? '[DIR]' : '[FILE]'} ${item.name}</div></td>
      <td style="color:var(--muted)">${item.isDir ? 'Dossier' : formatSize(item.size)}</td>
      <td style="display:flex;gap:0.35rem;flex-wrap:wrap">
        ${!item.isDir ? `<a href="/api/download?path=${encodeURIComponent(itemPath)}"><button class="secondary sm">Telecharger</button></a>` : ''}
        ${!item.isDir ? `<button class="secondary sm" onclick="shareFile('${esc}')">Partager</button>` : ''}
        <button class="secondary sm" onclick="renameItem('${esc}', '${escName}')">Renommer</button>
        <button class="danger sm" onclick="deleteItem('${esc}')">Supprimer</button>
      </td>
    </tr>`;
  }
}

async function shareFile(itemPath) {
  const res = await fetch('/api/share', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ path: itemPath })
  });
  const data = await res.json();
  if (data.success) {
    const fullUrl = window.location.origin + data.shareUrl;
    prompt('Lien de partage public copie / a copier :', fullUrl);
  } else {
    alert(data.error);
  }
}

async function loadShares() {
  const res = await fetch('/api/shares');
  const data = await res.json();
  const tbody = document.getElementById('shareList');
  const rows = data.shares || [];
  tbody.innerHTML = rows.length ? '' : '<tr><td colspan="3" style="text-align:center;color:var(--muted)">Aucun lien de partage actif</td></tr>';
  for (const s of rows) {
    const fullUrl = window.location.origin + '/s/' + s.token;
    tbody.innerHTML += `<tr>
      <td>${s.file_rel_path}</td>
      <td><a href="${fullUrl}" target="_blank" style="color:var(--accent)">${fullUrl}</a></td>
      <td><button class="danger sm" onclick="deleteShare('${s.token}')">Revoquer</button></td>
    </tr>`;
  }
}

async function deleteShare(token) {
  await fetch('/api/shares/' + token, { method: 'DELETE' });
  loadShares();
}

async function createFolder() {
  const name = prompt('Nom du nouveau dossier :');
  if (!name) return;
  await fetch('/api/mkdir', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ currentPath, name })
  });
  loadFiles();
}

async function renameItem(itemPath, oldName) {
  const newName = prompt('Nouveau nom :', oldName);
  if (!newName || newName === oldName) return;
  const res = await fetch('/api/rename', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ itemPath, newName })
  });
  if (!res.ok) alert((await res.json()).error);
  loadFiles();
}

async function uploadFiles(files) {
  if (!files.length) return;
  const fd = new FormData();
  fd.append('currentPath', currentPath);
  for (const f of files) fd.append('files', f);
  const res = await fetch('/api/upload', { method: 'POST', body: fd });
  if (!res.ok) alert((await res.json()).error);
  init();
}

async function deleteItem(itemPath) {
  if (!confirm('Supprimer definitivement ?')) return;
  await fetch('/api/delete', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ path: itemPath })
  });
  init();
}

function previewFile(itemPath) {
  const url = '/api/download?preview=1&path=' + encodeURIComponent(itemPath);
  const ext = itemPath.split('.').pop().toLowerCase();
  const body = document.getElementById('previewBody');
  if (['png','jpg','jpeg','gif','webp'].includes(ext)) {
    body.innerHTML = '<img src="' + url + '" style="max-width:100%;max-height:70vh;border-radius:8px">';
  } else if (['mp4','webm'].includes(ext)) {
    body.innerHTML = '<video src="' + url + '" controls style="max-width:100%;max-height:70vh"></video>';
  } else if (ext === 'pdf') {
    body.innerHTML = '<iframe src="' + url + '" style="width:100%;height:70vh;border:none"></iframe>';
  } else {
    window.location.href = '/api/download?path=' + encodeURIComponent(itemPath);
    return;
  }
  document.getElementById('previewModal').classList.remove('hidden');
}

async function loadPeople() {
  const res = await fetch('/api/people');
  const data = await res.json();
  const grid = document.getElementById('peopleGrid');
  if (!data.people || !data.people.length) {
    grid.innerHTML = '<p style="color:var(--muted)">Aucun dossier personne cree pour le moment.</p>';
    return;
  }
  grid.innerHTML = data.people.map((p) => {
    const folder = 'Personnes/' + p.name;
    return `<div class="person-card" onclick="switchTab('files');loadFiles('${folder.replace(/'/g, "\\\\'")}')">
      <div style="font-weight:700;font-size:1rem;margin-bottom:0.35rem">[DOSSIER] ${p.name}</div>
      <div style="color:var(--muted);font-size:0.85rem">${p.count} element(s) - ${formatSize(p.size)}</div>
    </div>`;
  }).join('');
}

async function createPersonFolder() {
  const input = document.getElementById('personNameInput');
  const name = input.value.trim();
  if (!name) return;
  const res = await fetch('/api/people', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ name })
  });
  const data = await res.json();
  if (res.ok) {
    input.value = '';
    loadPeople();
  } else {
    alert(data.error);
  }
}

async function loadUsers() {
  const res = await fetch('/api/admin/users');
  const users = await res.json();
  document.getElementById('userList').innerHTML = users.map((u) => `<tr>
    <td><strong>${u.username}</strong></td>
    <td>${u.role}</td>
    <td>${u.used_mb} / ${u.quota_mb} Mo</td>
    <td style="display:flex;gap:0.35rem;flex-wrap:wrap">
      <button class="secondary sm" onclick="editUser(${u.id}, '${u.username}', ${u.quota_mb})">Modifier pass / quota</button>
      ${u.role !== 'admin' ? `<button class="danger sm" onclick="delUser(${u.id})">Supprimer</button>` : ''}
    </td>
  </tr>`).join('');
}

async function createUser() {
  const username = document.getElementById('newU').value;
  const password = document.getElementById('newP').value;
  const quota_mb = document.getElementById('newQ').value;
  const res = await fetch('/api/admin/users', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ username, password, quota_mb })
  });
  if (res.ok) {
    document.getElementById('newU').value = '';
    document.getElementById('newP').value = '';
    loadUsers();
  } else {
    alert((await res.json()).error);
  }
}

async function editUser(id, username, currentQuota) {
  const newQuota = prompt('Nouveau quota (Mo) pour ' + username + ' :', currentQuota);
  if (newQuota === null) return;
  const newPass = prompt('Nouveau mot de passe pour ' + username + ' (laisser vide pour ne pas changer) :', '');
  const payload = { quota_mb: newQuota };
  if (newPass && newPass.length >= 4) payload.password = newPass;
  const res = await fetch('/api/admin/users/' + id, {
    method: 'PUT', headers: {'Content-Type':'application/json'},
    body: JSON.stringify(payload)
  });
  if (res.ok) loadUsers();
  else alert((await res.json()).error);
}

async function delUser(id) {
  if (!confirm('Supprimer ce compte et tous ses fichiers ?')) return;
  await fetch('/api/admin/users/' + id, { method: 'DELETE' });
  loadUsers();
}

async function changeMyPassword() {
  const currentPassword = document.getElementById('curPass').value;
  const newPassword = document.getElementById('newPass').value;
  const res = await fetch('/api/account/password', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ currentPassword, newPassword })
  });
  const data = await res.json();
  const msg = document.getElementById('passMsg');
  if (res.ok) {
    msg.style.color = 'var(--ok)';
    msg.textContent = 'Mot de passe mis a jour.';
    document.getElementById('curPass').value = '';
    document.getElementById('newPass').value = '';
  } else {
    msg.style.color = 'var(--danger)';
    msg.textContent = data.error;
  }
}

async function saveDefaultQuota() {
  const default_quota_mb = document.getElementById('defaultQuotaInput').value;
  const res = await fetch('/api/admin/settings', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ default_quota_mb })
  });
  const msg = document.getElementById('settingsMsg');
  if (res.ok) {
    msg.style.color = 'var(--ok)';
    msg.textContent = 'Quota par defaut enregistre.';
  } else {
    msg.style.color = 'var(--danger)';
    msg.textContent = 'Erreur enregistrement.';
  }
}

const dz = document.getElementById('dropzone');
dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
dz.ondragleave = () => dz.classList.remove('drag');
dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('drag'); uploadFiles(e.dataTransfer.files); };

init();
