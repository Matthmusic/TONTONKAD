const fs = require('fs');
const os = require('os');
const path = require('path');
const { LIEN_NODIAL, PAGE, PRELOAD, estLienNodial, choisirInstalleur, telecharger } = require('../src/main/fin-de-vie.js');

describe('modale de fin de TONTONKAD', () => {
  const html = fs.readFileSync(PAGE, 'utf8');

  test('annonce nodial, avec accents, et un seul bouton', () => {
    expect(html).toContain('Merci d\'avoir utilisé TONTONKAD.');
    expect(html).toContain('TONTONKAD devient');
    expect(html).toContain('aria-label="nodial"');
    expect(html).toContain('Télécharger nodial');
    expect(html).not.toContain('Continuer avec TONTONKAD');
  });

  test('page de secours : les releases nodial (pas /latest, que les préversions laissent vide)', () => {
    expect(LIEN_NODIAL).toBe('https://github.com/Matthmusic/nodial_release/releases');
    expect(estLienNodial(LIEN_NODIAL)).toBe(true);
    expect(estLienNodial('https://github.com/Matthmusic/TONTONKAD')).toBe(false);
    expect(estLienNodial('file:///C:/Windows')).toBe(false);
    expect(estLienNodial(undefined)).toBe(false);
  });

  test('les quatre logos sont intégrés en données, le pont de la modale existe', () => {
    const js = fs.readFileSync(path.join(path.dirname(PAGE), 'logos.js'), 'utf8');
    for (const cle of ['tkClair', 'tkSombre', 'ndClair', 'ndSombre']) {
      expect(js).toMatch(new RegExp(cle + ": 'data:image/png;base64,"));
    }
    expect(html).toContain('<script src="logos.js"></script>');
    expect(fs.existsSync(PRELOAD)).toBe(true);
  });
});

describe('choix de l\'installeur nodial', () => {
  const exe = (v) => ({ name: `nodial-Setup-${v}.exe`, browser_download_url: `https://x/${v}.exe`, size: 10 });

  test('prend la release la plus récente, préversion comprise', () => {
    const choix = choisirInstalleur([
      { tag_name: 'v0.0.1-beta.6', prerelease: true, assets: [{ name: 'latest.yml' }, exe('0.0.1-beta.6'), { name: 'nodial-0.0.1-beta.6-mac-arm64.zip' }] },
      { tag_name: 'v0.0.1-beta.5', prerelease: true, assets: [exe('0.0.1-beta.5')] },
    ]);
    expect(choix).toEqual({ version: 'v0.0.1-beta.6', nom: 'nodial-Setup-0.0.1-beta.6.exe', url: 'https://x/0.0.1-beta.6.exe', taille: 10 });
  });

  test('saute les brouillons et les releases sans installeur Windows', () => {
    const choix = choisirInstalleur([
      { tag_name: 'v2', draft: true, assets: [exe('2')] },
      { tag_name: 'v1.1', assets: [{ name: 'nodial-1.1-mac-x64.zip' }, { name: 'nodial-Setup-1.1.exe.blockmap' }] },
      { tag_name: 'v1', assets: [exe('1')] },
    ]);
    expect(choix.version).toBe('v1');
  });

  test('rien d\'exploitable : null', () => {
    expect(choisirInstalleur([])).toBeNull();
    expect(choisirInstalleur({ message: 'API rate limit exceeded' })).toBeNull();
  });
});

describe('téléchargement de l\'installeur', () => {
  const contenu = Buffer.from('installeur nodial'.repeat(1000));
  const fauxNet = (corps = contenu, longueur = corps.length) => ({
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => String(longueur) },
      body: (() => {
        const morceaux = [corps.subarray(0, 5000), corps.subarray(5000)];
        return { getReader: () => ({ read: async () => (morceaux.length ? { done: false, value: new Uint8Array(morceaux.shift()) } : { done: true }) }) };
      })(),
    }),
  });

  test('écrit le fichier complet et suit la progression', async () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'nodial-'));
    const etapes = [];
    const fichier = await telecharger(fauxNet(), { nom: 'nodial-Setup-x.exe', url: 'u', taille: contenu.length }, dossier, (r, t) => etapes.push([r, t]));
    expect(fs.readFileSync(fichier)).toEqual(contenu);
    expect(etapes[etapes.length - 1]).toEqual([contenu.length, contenu.length]);
    expect(fs.existsSync(fichier + '.part')).toBe(false);
  });

  test('un téléchargement tronqué ne laisse pas de fichier', async () => {
    const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'nodial-'));
    await expect(telecharger(fauxNet(contenu, contenu.length + 10), { nom: 'n.exe', url: 'u', taille: 0 }, dossier, () => {}))
      .rejects.toThrow('incomplet');
    expect(fs.readdirSync(dossier)).toEqual([]);
  });
});
