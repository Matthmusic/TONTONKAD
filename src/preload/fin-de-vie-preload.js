// Pont de la modale « TONTONKAD devient nodial » : télécharger et lancer
// l'installeur nodial, suivre la progression, ou ouvrir la page de secours.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nodial', {
  installer: () => ipcRenderer.invoke('nodial:installer'),
  surProgression: rappel => ipcRenderer.on('nodial:progression', (_e, p) => rappel(p)),
  ouvrirPage: () => ipcRenderer.send('nodial:page'),
});
