const { contextBridge, ipcRenderer } = require('electron');
const IN = ['state', 'beat', 'audio-run', 'media', 'settings', 'lyrics-screen'];
const OUT = ['beat', 'cmd', 'palette', 'set', 'hide-player', 'lyrics-screen'];
const CALL = ['lyrics', 'get-settings', 'hires-art', 'music-video'];
contextBridge.exposeInMainWorld('halo', {
  on: (ch, fn) => { if (IN.includes(ch)) ipcRenderer.on(ch, (_e, d) => fn(d)); },
  send: (ch, ...a) => { if (OUT.includes(ch)) ipcRenderer.send(ch, ...a); },
  invoke: (ch, ...a) => (CALL.includes(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.reject(new Error('blocked'))),
});
