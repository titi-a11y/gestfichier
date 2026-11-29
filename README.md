# PriveCloud v2

Cloud prive multi-utilisateurs avec :
- Configuration initiale au premier lancement
- Connexion systematique (nom d'utilisateur + mot de passe)
- Dossiers isoles par utilisateur + section **Dossiers personnes**
- **Partage de fichiers** par lien public (`/s/<token>`) + gestion des liens partages
- Gestion des comptes et quotas (Admin)

## 1. Envoyer sur GitHub
1. Crée un dépôt public sur GitHub (ex. `privecloud`).
2. Dépose à la racine du dépôt :
   - `package.json`
   - `server.js`
   - `routes/auth.js`, `routes/files.js`, `routes/admin.js`
   - `public/index.html`, `public/style.css`, `public/app.js`

## 2. Importer dans Pterodactyl
1. Va dans **Admin -> Nests -> Import Egg** et importe `egg-privecloud-v2.json`.
2. Crée un serveur avec cet Egg et renseigne `GITHUB_REPO` (`TON_PSEUDO/privecloud`).
3. Démarre le serveur : regarde le port dans la console / allocation, puis ouvre `http://IP_OU_DOMAINE:PORT`.
