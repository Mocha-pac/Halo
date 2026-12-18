// Halo: a soft glow around the edges of your screens, coloured by the album art of what's playing
// and pulsing with the beat. Click-through, never takes focus, lives in the system tray.
const { app, BrowserWindow, Tray, Menu, screen, ipcMain, nativeImage, powerMonitor, session, desktopCapturer, globalShortcut, net } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }
app.setAppUserModelId('Halo');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

// ---------------- settings ----------------
const DEFAULTS = {
  enabled: true,
  mode: 'flow',          // flow | sync | strip | idle | still
  colors: 'album2',      // album2 | album1 | custom
  custom1: '#ff2ea0', custom2: '#7c3aed',
  thickness: 4,          // px, the bright core line
  glow: 26,              // px, how far the soft light reaches in
  brightness: 1,
  displays: 'all',       // main | all
  hideWhen: 'any',       // hide while: any app is open | an app is maximized | full screen | never
  lyricOffset: 0,        // seconds, + shows lyrics later (for Bluetooth delay)
  lyricLayout: 'stack',  // lyrics screen: stack | side | cover | lyrics
  lyricStyle: 'lens',    // lens | scroll | karaoke | pop | type | chat | stars
  lyricFont: 'modern',
  lyricVisual: 'cover',  // lyrics screen background: cover (blurred album art) | video (music video when the song has one)
  startup: false,
};
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };
function loadSettings() { try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch {} }
function saveSettings() { try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {} }

// ---------------- state ----------------
let media = { active: false }, palette = ['#ff2ea0', '#7c3aed'], fgLevel = 0, locked = false;
let tray = null, player = null, audioWin = null, helper = null, lyricsWin = null;
const edges = new Map(); // display id -> BrowserWindow

const preload = path.join(__dirname, 'preload.js');
const sendAll = (ch, d) => { for (const w of edges.values()) if (!w.isDestroyed()) w.webContents.send(ch, d); };
const toLyrics = (ch, d) => { if (lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.webContents.send(ch, d); };

function colors() {
  if (settings.colors === 'custom') return [settings.custom1, settings.custom2];
  if (settings.colors === 'album1') return [palette[0], palette[0]];
  return palette;
}
function glowState() {
  const hideAt = { any: 1, maximized: 2, fullscreen: 3, never: 99 }[settings.hideWhen] || 1;
  const show = settings.enabled && !!media.active && !!media.playing && !locked && fgLevel < hideAt;
  return { show, colors: colors(), mode: settings.mode, thickness: settings.thickness, glow: settings.glow, brightness: settings.brightness };
}
let lastState = '';
function pushState(force) {
  const s = glowState(), key = JSON.stringify(s);
  // the lyrics screen's beat pulse depends on play/pause even while the glow itself is hidden
  setAudio((s.show && (s.mode === 'sync' || s.mode === 'strip')) || (!!lyricsWin && !!media.playing));
  if (!force && key === lastState) return;
  lastState = key;
  sendAll('state', s);
  toLyrics('state', s);
  // listen to the beat for the beat-driven glows, and for the lyrics screen's pulse
  setAudio((s.show && (s.mode === 'sync' || s.mode === 'strip')) || (!!lyricsWin && !!media.playing));
}

// ---------------- edge windows (one per display) ----------------
function wantedDisplays() {
  const all = screen.getAllDisplays();
  return settings.displays === 'main' ? [screen.getPrimaryDisplay()] : all;
}
function makeEdge(d) {
  const w = new BrowserWindow({
    ...d.bounds, frame: false, transparent: true, resizable: false, movable: false, focusable: false, skipTaskbar: true,
    alwaysOnTop: true, hasShadow: false, show: false, enableLargerThanScreen: true, backgroundColor: '#00000000',
    webPreferences: { preload, backgroundThrottling: false },
  });
  w.setIgnoreMouseEvents(true);
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setBounds(d.bounds);
  w.loadFile('edge.html');
  w.webContents.once('did-finish-load', () => { w.webContents.send('state', glowState()); w.showInactive(); });
  return w;
}
function syncEdges() {
  const want = wantedDisplays(), ids = new Set(want.map((d) => d.id));
  for (const [id, w] of edges) if (!ids.has(id)) { if (!w.isDestroyed()) w.destroy(); edges.delete(id); }
  for (const d of want) {
    const w = edges.get(d.id);
    if (!w || w.isDestroyed()) edges.set(d.id, makeEdge(d));
    else { const b = w.getBounds(); if (b.x !== d.bounds.x || b.y !== d.bounds.y || b.width !== d.bounds.width || b.height !== d.bounds.height) w.setBounds(d.bounds); }
  }
}

// ---------------- beat detection (system audio, analysed on this PC) ----------------
let audioOn = false;
function setAudio(on) {
  if (on === audioOn) return;
  audioOn = on;
  if (audioWin && !audioWin.isDestroyed()) audioWin.webContents.send('audio-run', on);
}
function makeAudio() {
  audioWin = new BrowserWindow({ show: false, width: 200, height: 200, webPreferences: { preload, backgroundThrottling: false } });
  audioWin.loadFile('audio.html');
  audioWin.webContents.once('did-finish-load', () => { if (audioOn) audioWin.webContents.send('audio-run', true); });
}
ipcMain.on('beat', (_e, b) => { sendAll('beat', b); toLyrics('beat', b); });

// ---------------- media helper ----------------
function startHelper() {
  helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'media.ps1')], { windowsHide: true });
  let buf = '';
  helper.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.type === 'media') {
        if (!('art' in m)) m.art = media.art || '';   // the cover is only sent when it changes
        if (m.active && !m.art && m.artPh) fillPlaceholderArt(m);
        media = m;
        if (player && !player.isDestroyed()) player.webContents.send('media', m);
        toLyrics('media', m);
        pushState();
      } else if (m.type === 'foreground') { fgLevel = m.level; pushState(); }
    }
  });
  helper.on('exit', () => { if (!app.isQuitting) setTimeout(startHelper, 3000); });
}
ipcMain.on('cmd', (_e, c) => { if (/^(toggle|next|prev|shuffle|repeat|seek [\d.]+)$/.test(c)) try { helper.stdin.write(c + '\n'); } catch {} });

// the player window works out the two strongest colours of the cover and reports them here
ipcMain.on('palette', (_e, p) => { if (Array.isArray(p) && p.length === 2) { palette = p; pushState(); } });

// ---------------- lyrics (LRCLIB, free) ----------------
// Saved on this PC after the first lookup so songs you've played before show instantly.
const lyricFile = () => path.join(app.getPath('userData'), 'lyrics-cache.json');
let lyricCache = null;
function cacheGet(k) {
  if (!lyricCache) { try { lyricCache = JSON.parse(fs.readFileSync(lyricFile(), 'utf8')); } catch { lyricCache = {}; } }
  return lyricCache[k];
}
let cacheSaveT = null;
function cacheSet(k, v) {
  cacheGet(k); lyricCache[k] = { ...v, at: Date.now() };
  const keys = Object.keys(lyricCache);
  if (keys.length > 1500) keys.sort((a, b) => lyricCache[a].at - lyricCache[b].at).slice(0, keys.length - 1500).forEach((x) => delete lyricCache[x]);
  clearTimeout(cacheSaveT); cacheSaveT = setTimeout(() => { try { fs.writeFileSync(lyricFile(), JSON.stringify(lyricCache)); } catch {} }, 1000);
}
function cleanTrack(title, artist) {
  let t = (title || '').replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '')
    .replace(/\b(official\s+(music\s+)?video|official\s+audio|official|lyric\s+video|lyrics?|visualizer|4k|hd|mv)\b/gi, '')
    .replace(/\s{2,}/g, ' ').trim();
  let a = (artist || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) { a = m[1].trim(); t = m[2].trim(); }
  t = t.replace(/\s*(ft\.|feat\.).*$/i, '').replace(/["“”]/g, '').trim();
  return { t, a: a.split(/,|&| x | feat\.? /i)[0].trim() };
}
async function lrc(url, ms) {
  const r = await net.fetch(url, { headers: { 'User-Agent': 'Halo/1.0 (desktop music glow)' }, signal: AbortSignal.timeout(ms) });
  return r.ok ? r.json() : null;
}
const inflight = new Map();
async function findLyrics(title, artist, duration) {
  const { t, a } = cleanTrack(title, artist);
  const pick = (list) => {
    const scored = (list || []).filter((x) => x && (x.syncedLyrics || x.plainLyrics))
      .map((x) => ({ x, s: (x.syncedLyrics ? 0 : 50) + (duration > 0 ? Math.abs((x.duration || 0) - duration) : 0) }))
      .sort((p, q) => p.s - q.s);
    return scored.length && (duration <= 0 || scored[0].s < 60) ? scored[0].x : null;
  };
  // exact match and search run at the same time; the first one with synced lyrics wins
  const q = new URLSearchParams({ track_name: t, artist_name: a }); if (duration > 0) q.set('duration', Math.round(duration));
  const exact = a ? lrc('https://lrclib.net/api/get?' + q, 20000).then((x) => (x && (x.syncedLyrics || x.plainLyrics) ? x : null)).catch(() => null) : Promise.resolve(null);
  const search = lrc('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: t, artist_name: a }), 25000).then(pick).catch(() => null);
  const firstSynced = await new Promise((resolve) => {
    let left = 2; const done = (x) => { if (x && x.syncedLyrics) resolve(x); else if (--left === 0) resolve(null); };
    exact.then(done); search.then(done);
  });
  const res = firstSynced || (await exact) || (await search);
  return res ? { synced: res.syncedLyrics || '', plain: res.plainLyrics || '', instrumental: !!res.instrumental } : { none: true };
}
ipcMain.handle('lyrics', async (_e, { title, artist, duration }) => {
  const key = `${title}|${artist}`.toLowerCase();
  const hit = cacheGet(key);
  if (hit && (!hit.none || Date.now() - hit.at < 3 * 86400e3)) return hit; // retry "not found" after 3 days
  if (!inflight.has(key)) inflight.set(key, findLyrics(title, artist, duration).finally(() => setTimeout(() => inflight.delete(key), 0)));
  const out = await inflight.get(key);
  cacheSet(key, out);
  return out;
});

// ---------------- sharp album cover ----------------
// Windows only hands apps a 300x300 cover. For the big lyrics screen, look the song up on Apple's free
// iTunes search and fetch a 1200x1200 copy. Only close title + artist matches are returned; the lyrics
// screen then compares each candidate with the Windows cover and uses it only if they look the same.
const artCache = new Map();
// which iTunes cover matched each song is remembered on this PC, so the slow search happens once per song
const artFile = () => path.join(app.getPath('userData'), 'cover-cache.json');
let artUrls = null;
const artUrlsGet = () => { if (!artUrls) { try { artUrls = JSON.parse(fs.readFileSync(artFile(), 'utf8')); } catch { artUrls = {}; } } return artUrls; };
function artUrlsSet(k, v) { artUrlsGet()[k] = v; const keys = Object.keys(artUrls); if (keys.length > 1500) delete artUrls[keys[0]]; try { fs.writeFileSync(artFile(), JSON.stringify(artUrls)); } catch {} }
const norm = (x) => String(x || '').toLowerCase().replace(/\s*[\(\[][^\)\]]*[\)\]]/g, '').replace(/\s*-\s.*$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
async function sharpCovers({ title, artist }) {
  const key = `${title}|${artist}`;
  if (artCache.has(key)) return artCache.get(key);
  const t = norm(cleanTrack(title, artist).t), a = norm(String(artist || '').split(/,|&| x | feat/i)[0]);
  const out = [];
  try {
    let urls = artUrlsGet()[key];
    if (!urls) {
      const r = await net.fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: `${a} ${t}`, entity: 'song', limit: '10' }), { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error('search failed');
      const list = (await r.json()).results || [];
      const good = list.filter((x) => {
        const xt = norm(x.trackName), xa = norm(x.artistName);
        return x.artworkUrl100 && (xt === t || xt.startsWith(t + ' ') || t.startsWith(xt + ' ')) && (!a || xa.includes(a) || a.includes(xa));
      });
      urls = [...new Set(good.map((x) => x.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/1200x1200bb.jpg')))].slice(0, 3);
      artUrlsSet(key, urls);
    }
    for (const u of urls) {
      try {
        const im = await net.fetch(u, { signal: AbortSignal.timeout(15000) });
        if (im.ok) out.push('data:image/jpeg;base64,' + Buffer.from(await im.arrayBuffer()).toString('base64'));
      } catch {}
    }
  } catch {}
  if (artCache.size > 60) artCache.delete(artCache.keys().next().value);
  artCache.set(key, out);
  return out;
}
ipcMain.handle('hires-art', (_e, a) => sharpCovers(a));

// ---------------- music video ----------------
// Apple's free iTunes search lists official music videos with a 30-second full-HD preview clip.
// Only a close title + artist match is used; the result is remembered on this PC.
const vidFile = () => path.join(app.getPath('userData'), 'video-cache.json');
let vidCache = null;
const vidGet = () => { if (!vidCache) { try { vidCache = JSON.parse(fs.readFileSync(vidFile(), 'utf8')); } catch { vidCache = {}; } } return vidCache; };
ipcMain.handle('music-video', async (_e, { title, artist }) => {
  const key = `${title}|${artist}`.toLowerCase(), hit = vidGet()[key];
  if (hit && (hit.url || Date.now() - hit.at < 3 * 86400e3)) return hit.url || '';
  const t = norm(cleanTrack(title, artist).t), a = norm(String(artist || '').split(/,|&| x | feat/i)[0]);
  let url = '';
  try {
    const r = await net.fetch('https://itunes.apple.com/search?' + new URLSearchParams({ term: `${a} ${t}`, entity: 'musicVideo', limit: '10' }), { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return '';
    const list = (await r.json()).results || [];
    const m = list.find((x) => {
      const xt = norm(x.trackName), xa = norm(x.artistName);
      return x.previewUrl && (xt === t || xt.startsWith(t + ' ') || t.startsWith(xt + ' ')) && (!a || xa.includes(a) || a.includes(xa));
    });
    url = m ? m.previewUrl : '';
  } catch { return ''; }
  vidGet()[key] = { url, at: Date.now() };
  try { fs.writeFileSync(vidFile(), JSON.stringify(vidCache)); } catch {}
  return url;
});

// Spotify sometimes gives Windows its logo instead of the cover (the media helper drops it):
// use the matching cover from Apple instead, for the player, the glow colours and the lyrics screen
const phArt = new Map(), phPending = new Set();
function fillPlaceholderArt(m) {
  const k = `${m.title}|${m.artist}`;
  if (phArt.has(k)) { m.art = phArt.get(k); return; }
  if (phPending.has(k)) return;
  phPending.add(k);
  sharpCovers({ title: m.title, artist: m.artist }).then((list) => {
    phPending.delete(k);
    if (!list || !list[0]) return;
    phArt.set(k, list[0]);
    if (media.title === m.title && media.artist === m.artist && !media.art) {
      media = { ...media, art: list[0] };
      if (player && !player.isDestroyed()) player.webContents.send('media', media);
      toLyrics('media', media);
    }
  }).catch(() => phPending.delete(k));
}

// ---------------- player window ----------------
function makePlayer() {
  player = new BrowserWindow({
    width: 380, height: 600, frame: false, transparent: true, resizable: false, maximizable: false, show: false,
    skipTaskbar: false, title: 'Halo', icon: path.join(__dirname, 'assets', 'icon.png'), backgroundColor: '#00000000',
    webPreferences: { preload, backgroundThrottling: false },
  });
  player.loadFile('player.html');
  player.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); player.hide(); } });
  player.webContents.once('did-finish-load', () => { player.webContents.send('media', media); player.webContents.send('settings', settings); });
}
function showPlayer() {
  if (!player || player.isDestroyed()) makePlayer();
  const wa = screen.getPrimaryDisplay().workArea, [w, h] = player.getSize();
  if (!player.isVisible()) player.setPosition(Math.round(wa.x + (wa.width - w) / 2), Math.round(wa.y + (wa.height - h) / 2));
  player.show(); player.focus();
}
ipcMain.on('hide-player', () => player && player.hide());

// ---------------- full-screen lyrics (on / off) ----------------
function setLyricsScreen(on) {
  if (on && !lyricsWin) {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    lyricsWin = new BrowserWindow({
      ...d.bounds, frame: false, resizable: false, skipTaskbar: false, alwaysOnTop: true, show: false, backgroundColor: '#050407',
      title: 'Halo Lyrics', icon: path.join(__dirname, 'assets', 'icon.png'), webPreferences: { preload, backgroundThrottling: false },
    });
    lyricsWin.setAlwaysOnTop(true, 'screen-saver');
    lyricsWin.loadFile('lyrics.html');
    lyricsWin.webContents.once('did-finish-load', () => {
      toLyrics('settings', settings); toLyrics('state', glowState()); toLyrics('media', media);
      lyricsWin.setBounds(d.bounds); lyricsWin.show(); lyricsWin.focus();
      for (const w of edges.values()) if (!w.isDestroyed()) w.moveTop(); // keep the edge glow around it
      pushState(true);
    });
    lyricsWin.on('closed', () => { lyricsWin = null; pushState(true); buildMenu(); if (player && !player.isDestroyed()) player.webContents.send('lyrics-screen', false); });
  } else if (!on && lyricsWin) { lyricsWin.close(); }
  buildMenu();
  if (player && !player.isDestroyed()) player.webContents.send('lyrics-screen', !!on);
}
ipcMain.on('lyrics-screen', (_e, on) => setLyricsScreen(on === 'toggle' ? !lyricsWin : !!on));

// ---------------- settings from the player / tray ----------------
function setSettings(patch) {
  settings = { ...settings, ...patch };
  saveSettings();
  if ('displays' in patch) syncEdges();
  if ('startup' in patch) applyStartup();
  pushState(true);
  if (player && !player.isDestroyed()) player.webContents.send('settings', settings);
  toLyrics('settings', settings);
  buildMenu();
}
ipcMain.handle('get-settings', () => settings);
ipcMain.on('set', (_e, patch) => {
  const ok = {};
  for (const [k, v] of Object.entries(patch || {})) if (k in DEFAULTS && typeof v === typeof DEFAULTS[k]) ok[k] = v;
  setSettings(ok);
});
function applyStartup() {
  const args = app.isPackaged ? [] : [app.getAppPath()];
  app.setLoginItemSettings({ openAtLogin: !!settings.startup, path: process.execPath, args });
}

// ---------------- tray ----------------
function buildMenu() {
  if (!tray) return;
  const radio = (label, key, value) => ({ label, type: 'radio', checked: settings[key] === value, click: () => setSettings({ [key]: value }) });
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Halo', click: showPlayer },
    { label: 'Lyrics screen', type: 'checkbox', checked: !!lyricsWin, accelerator: 'Ctrl+Alt+L', click: (i) => setLyricsScreen(i.checked) },
    { label: 'Lyrics screen visual', submenu: [radio('Album cover (blurred)', 'lyricVisual', 'cover'), radio('Music video (when the song has one)', 'lyricVisual', 'video')] },
    { label: 'Lyrics screen layout', submenu: [radio('Stacked (cover above lyrics)', 'lyricLayout', 'stack'), radio('Side by side (cover left, lyrics right)', 'lyricLayout', 'side'), radio('Cover only', 'lyricLayout', 'cover'), radio('Lyrics only', 'lyricLayout', 'lyrics')] },
    { label: 'Lyrics style', submenu: [radio('Lens (fish-eye)', 'lyricStyle', 'lens'), radio('Scroll', 'lyricStyle', 'scroll'), radio('Karaoke', 'lyricStyle', 'karaoke'), radio('Word pop', 'lyricStyle', 'pop'), radio('Typewriter', 'lyricStyle', 'type'), radio('Messages', 'lyricStyle', 'chat'), radio('Constellation', 'lyricStyle', 'stars')] },
    { label: 'Lyrics font', submenu: [['modern', 'Modern'], ['condensed', 'Condensed'], ['serif', 'Serif'], ['classic', 'Classic'], ['poster', 'Poster'], ['heavy', 'Heavy'], ['mono', 'Mono'], ['script', 'Handwritten'], ['casual', 'Casual'], ['elegant', 'Elegant']].map(([v, l]) => radio(l, 'lyricFont', v)) },
    { type: 'separator' },
    { label: 'Glow', type: 'checkbox', checked: settings.enabled, click: (i) => setSettings({ enabled: i.checked }) },
    { label: 'Animation', submenu: [radio('Flow', 'mode', 'flow'), radio('Music Sync', 'mode', 'sync'), radio('Sand strip (beat)', 'mode', 'strip'), radio('Idle (breathing)', 'mode', 'idle'), radio('No animation', 'mode', 'still')] },
    { label: 'Colours', submenu: [radio('Album: two colours', 'colors', 'album2'), radio('Album: one colour', 'colors', 'album1'), radio('My own colours', 'colors', 'custom')] },
    { label: 'Thickness', submenu: [radio('Thin', 'thickness', 2), radio('Medium', 'thickness', 4), radio('Thick', 'thickness', 8)] },
    { label: 'Glow size', submenu: [radio('Subtle', 'glow', 12), radio('Soft', 'glow', 26), radio('Big', 'glow', 48)] },
    { label: 'Show on', submenu: [radio('Main display', 'displays', 'main'), radio('All displays', 'displays', 'all')] },
    { label: 'Hide while', submenu: [radio('Any app is open', 'hideWhen', 'any'), radio('An app is maximized', 'hideWhen', 'maximized'), radio('A full-screen video or game', 'hideWhen', 'fullscreen'), radio('Never hide', 'hideWhen', 'never')] },
    { label: 'Start with Windows', type: 'checkbox', checked: settings.startup, click: (i) => setSettings({ startup: i.checked }) },
    { type: 'separator' },
    { label: 'Quit Halo', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.setToolTip(media.active && media.title ? `Halo · ${media.title}` : 'Halo');
}

// ---------------- start ----------------
app.whenReady().then(() => {
  loadSettings();
  // system-audio capture for Music Sync: audio only, nothing leaves the PC
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    if (!audioWin || req.frame !== audioWin.webContents.mainFrame) return cb({});
    desktopCapturer.getSources({ types: ['screen'] }).then((s) => cb({ video: s[0], audio: 'loopback' })).catch(() => cb({}));
  });

  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray.png')));
  tray.on('click', () => (player && player.isVisible() ? player.hide() : showPlayer()));
  buildMenu();
  setInterval(buildMenu, 15000);

  syncEdges();
  makeAudio();
  makePlayer();
  if (process.env.HALO_TEST) require(process.env.HALO_TEST)({ app, edges, get player() { return player; }, get audioWin() { return audioWin; }, setSettings, ipcMain, injectMedia: (m) => { media = m; player.webContents.send('media', m); toLyrics('media', m); pushState(); }, setLyricsScreen, get lyricsWin() { return lyricsWin; } });
  else startHelper();

  for (const ev of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(ev, () => setTimeout(syncEdges, 300));
  globalShortcut.register('CommandOrControl+Alt+L', () => setLyricsScreen(!lyricsWin));
  powerMonitor.on('lock-screen', () => { locked = true; pushState(); });
  powerMonitor.on('unlock-screen', () => { locked = false; pushState(); });
  powerMonitor.on('suspend', () => { locked = true; pushState(); });
  powerMonitor.on('resume', () => { locked = false; pushState(); });
});
app.on('second-instance', showPlayer);
app.on('window-all-closed', (e) => e.preventDefault());
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => { app.isQuitting = true; try { helper && helper.kill(); } catch {} });
