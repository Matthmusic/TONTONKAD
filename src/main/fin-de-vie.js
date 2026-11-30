// TONTONKAD 3.0.0 : dernière version. Au démarrage, une modale en motion
// annonce que TONTONKAD devient nodial. Son seul bouton télécharge
// l'installeur nodial le plus récent, le lance, puis ferme TONTONKAD.
// Fermer la modale d'une autre façon ferme aussi TONTONKAD.

const path = require('path');
const fs = require('fs');

const DEPOT = 'Matthmusic/nodial_release';
// Page de secours si le téléchargement direct échoue. Pas /releases/latest :
// les versions de nodial sont des préversions, GitHub n'en désigne aucune.
const LIEN_NODIAL = `https://github.com/${DEPOT}/releases`;
const API_RELEASES = `https://api.github.com/repos/${DEPOT}/releases?per_page=10`;
const PAGE = path.join(__dirname, '../renderer/fin-de-vie/index.html');
const PRELOAD = path.join(__dirname, '../preload/fin-de-vie-preload.js');

// Seuls les liens vers les releases nodial partent dans le navigateur.
function estLienNodial(url) {
  return typeof url === 'string' && url.startsWith(`https://github.com/${DEPOT}/`);
}

// Dans la réponse de l'API (releases les plus récentes d'abord), la première
// release publiée (préversion comprise) qui porte un installeur Windows.
function choisirInstalleur(releases) {
  if (!Array.isArray(releases)) return null;
  for (const r of releases) {
    if (!r || r.draft) continue;
    const exe = (r.assets || []).find(a => /^nodial-Setup-.+\.exe$/i.test(a.name || ''));
    if (exe && exe.browser_download_url) {
      return { version: r.tag_name, nom: exe.name, url: exe.browser_download_url, taille: exe.size || 0 };
    }
  }
  return null;
}

async function trouverInstalleur(net) {
  const rep = await net.fetch(API_RELEASES, { headers: { Accept: 'application/vnd.github+json' } });
  if (!rep.ok) throw new Error(`GitHub a répondu ${rep.status}`);
  const choix = choisirInstalleur(await rep.json());
  if (!choix) throw new Error('aucun installeur nodial trouvé');
  return choix;
}

// Télécharge dans `dossier` (fichier .part renommé à la fin). Un installeur
// déjà complet n'est pas retéléchargé.
async function telecharger(net, { nom, url, taille }, dossier, progression) {
  const cible = path.join(dossier, nom);
  try {
    if (taille && fs.statSync(cible).size === taille) { progression(taille, taille); return cible; }
  } catch { /* pas encore là */ }
  const rep = await net.fetch(url);
  if (!rep.ok || !rep.body) throw new Error(`téléchargement refusé (${rep.status})`);
  const total = Number(rep.headers.get('content-length')) || taille || 0;
  const part = cible + '.part';
  const flux = fs.createWriteStream(part);
  let recu = 0;
  try {
    const lecteur = rep.body.getReader();
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      recu += value.length;
      if (!flux.write(Buffer.from(value))) await new Promise(r => flux.once('drain', r));
      progression(recu, total);
    }
    await new Promise((ok, ko) => flux.end(err => (err ? ko(err) : ok())));
  } catch (err) {
    flux.destroy();
    fs.rmSync(part, { force: true });
    throw err;
  }
  if (total && recu !== total) { fs.rmSync(part, { force: true }); throw new Error('téléchargement incomplet'); }
  fs.renameSync(part, cible);
  return cible;
}

// La modale couvre la fenêtre principale (voile + carte centrée), sans cadre.
function afficherAdieu({ BrowserWindow, ipcMain, shell, net, app, parent, theme = 'light', quitter }) {
  const zone = parent.getContentBounds();
  const modale = new BrowserWindow({
    ...zone,
    parent,
    modal: true,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    title: 'TONTONKAD devient nodial',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: PRELOAD },
  });
  modale.setMenu(null);
  const web = modale.webContents;

  const ouvrir = url => { if (estLienNodial(url)) shell.openExternal(url); };
  web.setWindowOpenHandler(({ url }) => { ouvrir(url); return { action: 'deny' }; });
  web.on('will-navigate', (e, url) => { e.preventDefault(); ouvrir(url); });

  // Télécharger puis lancer l'installeur ; la page affiche la progression.
  let enCours = null;
  const installer = async event => {
    if (event.sender !== web) return { ok: false, erreur: 'origine inconnue' };
    if (enCours) return enCours;
    enCours = (async () => {
      try {
        const choix = await trouverInstalleur(net);
        const envoyer = (recu, total) => { if (!web.isDestroyed()) web.send('nodial:progression', { recu, total, nom: choix.nom }); };
        envoyer(0, choix.taille);
        const fichier = await telecharger(net, choix, app.getPath('downloads'), envoyer);
        const echec = await shell.openPath(fichier);
        if (echec) throw new Error(echec);
        return { ok: true, fichier };
      } catch (err) {
        console.error('[ERROR] Installeur nodial:', err);
        enCours = null;
        return { ok: false, erreur: err.message };
      }
    })();
    return enCours;
  };
  const page = event => { if (event.sender === web) shell.openExternal(LIEN_NODIAL); };
  ipcMain.handle('nodial:installer', installer);
  ipcMain.on('nodial:page', page);

  // Suit la fenêtre principale si elle est redimensionnée pendant l'affichage.
  const suivre = () => { if (!modale.isDestroyed()) modale.setBounds(parent.getContentBounds()); };
  parent.on('resize', suivre);
  modale.on('closed', () => {
    ipcMain.removeHandler('nodial:installer');
    ipcMain.removeListener('nodial:page', page);
    if (!parent.isDestroyed()) parent.removeListener('resize', suivre);
    if (quitter) quitter();
  });

  modale.once('ready-to-show', () => modale.show());
  modale.loadFile(PAGE, { query: { theme: theme === 'dark' ? 'dark' : 'light' } });
  return modale;
}

module.exports = { DEPOT, LIEN_NODIAL, API_RELEASES, PAGE, PRELOAD, estLienNodial, choisirInstalleur, telecharger, afficherAdieu };
