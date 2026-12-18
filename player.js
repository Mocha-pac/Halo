// Halo player window: now playing, lyrics as a message thread, glow settings.
// Also works out the cover's two strongest colours for the edge glow (it runs hidden in the background).
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const H = window.halo;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const PLAY = '<path d="M8 5v14l11-7z"/>', PAUSE = '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>';

let media = { active: false }, settings = {}, view = 'now', trackKey = '';
const active = () => !!(media.active && (media.title || media.artist));
function posNow() {
  if (!media.active) return 0;
  let p = media.position || 0;
  if (media.playing && media.updated) p += (Date.now() - media.updated) / 1000;
  return media.duration > 0 ? Math.min(p, media.duration) : p;
}

/* ---------------- views ---------------- */
function go(v) {
  view = v;
  $$('.view').forEach((x) => x.classList.toggle('on', x.dataset.view === v));
  if (v === 'lyrics') renderThread(true);
}
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go === view && view !== 'now' ? 'now' : g.dataset.go); return; }
  const c = e.target.closest('[data-cmd]');
  if (c) {
    H.send('cmd', c.dataset.cmd);
    if (c.dataset.cmd === 'toggle') { media.playing = !media.playing; media.position = posNow(); media.updated = Date.now(); renderNow(); }
    return;
  }
  const sk = e.target.closest('[data-skip]'); if (sk) { seek(posNow() + +sk.dataset.skip); return; }
  const nd = e.target.closest('[data-nudge]');
  if (nd) { const o = Math.round(((settings.lyricOffset || 0) + +nd.dataset.nudge) * 100) / 100; H.send('set', { lyricOffset: o }); settings.lyricOffset = o; renderOffset(); renderThread(true); }
});
$('#closeBtn').addEventListener('click', () => H.send('hide-player'));
function seek(sec) {
  if (!media.duration) return;
  sec = Math.max(0, Math.min(media.duration - 1, sec));
  H.send('cmd', 'seek ' + sec.toFixed(2));
  media.position = sec; media.updated = Date.now();
  tick(); renderThread(true);
}
$('#scrub').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * (media.duration || 0)); });

/* ---------------- now playing ---------------- */
let artSrc = null, lastColors = '';
function renderNow() {
  const on = active();
  document.body.classList.toggle('playing', on && !!media.playing);
  $('#title').textContent = on ? media.title || 'Unknown' : 'Nothing playing';
  $('#artist').textContent = on ? [media.artist, appName(media.app)].filter(Boolean).join(' · ') : 'Play music in Spotify, Apple Music or Media Player';
  const art = on ? media.art || '' : '';
  if (art !== artSrc) {
    artSrc = art;
    $('#cover').style.backgroundImage = art ? `url("${art}")` : '';
    $('#cover').classList.toggle('art', !!art);
    if (art) extractPalette(art);
  }
  $('#playIcon').innerHTML = on && media.playing ? PAUSE : PLAY;
  $('#shufBtn').classList.toggle('on', !!media.shuffle);
  $('#shufBtn').classList.toggle('off', on && media.canShuffle === false);
  $('#repBtn').classList.toggle('on', media.repeat === 'List' || media.repeat === 'Track');
  $('#repBtn').classList.toggle('one', media.repeat === 'Track');
  $('#repBtn').classList.toggle('off', on && media.canRepeat === false);
  $('#lyChip').textContent = on ? `${media.title}${media.artist ? ' · ' + media.artist : ''}` : 'Lyrics';
  tick();
}
function tick() {
  const show = active() && media.duration > 0, p = posNow();
  $('#fill').style.width = show ? (100 * p / media.duration) + '%' : '0';
  $('#pos').textContent = show ? fmt(p) : '0:00';
  $('#dur').textContent = show ? '-' + fmt(media.duration - p) : '0:00';
}
setInterval(() => { tick(); if (view === 'lyrics') renderThread(); }, 200);
function appName(id) {
  id = (id || '').toLowerCase();
  const map = { spotify: 'Spotify', applemusic: 'Apple Music', zune: 'Media Player', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', vlc: 'VLC', brave: 'Brave', opera: 'Opera' };
  for (const k in map) if (id.includes(k)) return map[k];
  return '';
}

H.on('media', (m) => {
  media = m || { active: false };
  const key = active() ? `${media.title}|${media.artist}` : '';
  if (key !== trackKey) { trackKey = key; loadLyrics(); }
  renderNow();
});

/* ---------------- album colours ---------------- */
// the two strongest colours of the cover: hue buckets weighted by saturation and brightness
function extractPalette(src) {
  const img = new Image();
  img.onload = () => {
    const N = 40, c = document.createElement('canvas'); c.width = c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, N, N);
    const d = g.getImageData(0, 0, N, N).data;
    const B = 36, buckets = Array.from({ length: B }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i] / 255, gg = d[i + 1] / 255, b = d[i + 2] / 255;
      const mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), s = mx ? (mx - mn) / mx : 0;
      if (s < 0.18 || mx < 0.15) continue;
      let h = 0;
      if (mx === r) h = ((gg - b) / (mx - mn) + 6) % 6; else if (mx === gg) h = (b - r) / (mx - mn) + 2; else h = (r - gg) / (mx - mn) + 4;
      const k = Math.floor(h / 6 * B) % B, w = (0.35 + s) * (0.3 + mx);   // how much of the cover it covers, favouring colourful pixels
      const bk = buckets[k]; bk.w += w; bk.r += d[i] * w; bk.g += d[i + 1] * w; bk.b += d[i + 2] * w;
    }
    // merge neighbouring buckets so one colour isn't split in two
    const score = buckets.map((b, i) => b.w + 0.5 * (buckets[(i + 1) % B].w + buckets[(i + B - 1) % B].w));
    const order = score.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
    if (!order.length || order[0][0] < 2) { const n = neutral(d); H.send('palette', n); setVars(n); return; } // black & white cover
    const first = order[0][1];
    const far = order.find(([s, i]) => s > order[0][0] * 0.12 && Math.min(Math.abs(i - first), B - Math.abs(i - first)) >= 3);
    const col = (i) => { const b = buckets[i]; return vivid(b.r / b.w, b.g / b.w, b.b / b.w); };
    const c1 = col(first);
    const c2 = far ? col(far[1]) : shade(c1);
    H.send('palette', [c1, c2]);
    setVars([c1, c2]);
  };
  img.src = src;
}
function toHsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) { if (mx === r) h = ((g - b) / d + 6) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; } return [h * 60, mx ? d / mx : 0, mx]; }
function fromHsv(h, s, v) { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join(''); }
// keep the cover's own hue and saturation; only lift dark colours enough to glow
function vivid(r, g, b) { const [h, s, v] = toHsv(r, g, b); return fromHsv(h, Math.min(1, s * 1.05), Math.max(0.72, v)); }
// one-colour cover: a lighter, softer partner of the same hue
function shade(hex) { const n = parseInt(hex.slice(1), 16); const [h, s, v] = toHsv(n >> 16, (n >> 8) & 255, n & 255); return fromHsv((h + 12) % 360, s * 0.7, Math.min(1, v * 1.05)); }
// black & white or grey covers glow white / silver
function neutral(d) { let sum = 0, n = 0; for (let i = 0; i < d.length; i += 4) { sum += (d[i] + d[i + 1] + d[i + 2]) / 3; n++; } const v = Math.max(0.75, Math.min(1, sum / n / 255 + 0.4)); return [fromHsv(220, 0.06, v), fromHsv(220, 0.12, v * 0.8)]; }
function setVars([c1, c2]) { document.documentElement.style.setProperty('--c1', c1); document.documentElement.style.setProperty('--c2', c2); }
function shiftHue(hex, deg) { const n = parseInt(hex.slice(1), 16); const [h, s, v] = toHsv(n >> 16, (n >> 8) & 255, n & 255); return fromHsv((h + deg) % 360, s, v); }

/* ---------------- lyrics as a message thread ---------------- */
let lyr = { state: 'idle', lines: [], plain: '' };
function parseLrc(text) {
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const words = line.replace(/\[[^\]]*\]/g, '').trim();
    for (const t of tags) out.push({ t: +t[1] * 60 + +t[2], text: words });
  }
  return out.sort((a, b) => a.t - b.t);
}
async function loadLyrics() {
  const key = trackKey;
  lyr = { state: key ? 'loading' : 'idle', lines: [], plain: '' };
  renderThread(true);
  if (!key) return;
  const res = await H.invoke('lyrics', { title: media.title, artist: media.artist, duration: media.duration || 0 }).catch(() => ({ none: true }));
  if (key !== trackKey) return;
  if (res.synced) lyr = { state: 'synced', lines: parseLrc(res.synced), plain: '' };
  else if (res.plain) lyr = { state: 'plain', lines: [], plain: res.plain };
  else lyr = { state: res.instrumental ? 'instrumental' : 'none', lines: [], plain: '' };
  renderThread(true);
}
let shownIdx = -2, shownTyping = '';
function lyricIndex(p) { let i = -1; for (let k = 0; k < lyr.lines.length; k++) { if (lyr.lines[k].t <= p + 0.15) i = k; else break; } return i; }
function renderThread(force) {
  const box = $('#thread');
  if (lyr.state !== 'synced') {
    if (!force) return;
    shownIdx = -2;
    if (lyr.state === 'plain') {
      box.innerHTML = lyr.plain.split(/\r?\n/).filter((l) => l.trim()).map((l, i) => `<div class="bub ${i % 2 ? 'r' : 'l'}" style="animation:none">${esc(l)}</div>`).join('');
      box.scrollTop = 0;
    } else {
      box.innerHTML = `<div class="ly-msg">${{ idle: 'Play a song to follow its lyrics here.', loading: 'Finding lyrics…', none: 'No lyrics found for this song.', instrumental: '♪ Instrumental' }[lyr.state]}</div>`;
    }
    return;
  }
  const p = posNow() - (settings.lyricOffset || 0) - (media.btOut ? 0.2 : 0);
  const idx = lyricIndex(p);
  const next = lyr.lines[idx + 1];
  const typing = next && next.t - p < 3.5 ? ((idx + 1) % 2 ? 'r' : 'l') : '';
  if (!force && idx === shownIdx && typing === shownTyping) return;
  const rebuild = force || idx < shownIdx || idx - shownIdx > 3;
  const bubble = (i, animate) => {
    const l = lyr.lines[i];
    return `<div class="bub ${i % 2 ? 'r' : 'l'} ${l.text ? '' : 'gap'} ${i === idx ? 'cur' : 'past'}" data-i="${i}" ${animate ? '' : 'style="animation:none"'}>${l.text ? esc(l.text) : '♪ ♪ ♪'}</div>`;
  };
  $('.typing', box)?.remove();
  if (rebuild) {
    const from = Math.max(0, idx - 30);
    box.innerHTML = idx < 0 ? '' : Array.from({ length: idx - from + 1 }, (_, k) => bubble(from + k, from + k === idx)).join('');
  } else {
    $$('.bub.cur', box).forEach((b) => { b.classList.remove('cur'); b.classList.add('past'); });
    for (let i = shownIdx + 1; i <= idx; i++) box.insertAdjacentHTML('beforeend', bubble(i, true));
  }
  if (typing) box.insertAdjacentHTML('beforeend', `<div class="typing ${typing}"><i></i><i></i><i></i></div>`);
  shownIdx = idx; shownTyping = typing;
  box.scrollTop = box.scrollHeight;
}
function renderOffset() { const o = settings.lyricOffset || 0; $('#offset').textContent = (o > 0 ? '+' : '') + o.toFixed(2) + 's'; }

/* ---------------- settings ---------------- */
function setRange(el, v) { el.value = v; const p = (v - el.min) / (el.max - el.min) * 100; el.style.setProperty('--p', p + '%'); }
function renderSettings() {
  const s = settings;
  $('#sEnabled').checked = !!s.enabled; $('#sStart').checked = !!s.startup;
  $$('.seg').forEach((g) => $$('button', g).forEach((b) => b.classList.toggle('on', String(s[g.dataset.key]) === b.dataset.v)));
  $('#customs').classList.toggle('show', s.colors === 'custom');
  $('#c1').value = s.custom1; $('#c2').value = s.custom2;
  setRange($('#sThick'), s.thickness); $('#thV').textContent = s.thickness + ' px';
  setRange($('#sGlow'), s.glow); $('#glV').textContent = s.glow + ' px';
  setRange($('#sBright'), s.brightness); $('#brV').textContent = Math.round(s.brightness * 100) + '%';
  if (s.colors === 'custom') { document.documentElement.style.setProperty('--c1', s.custom1); document.documentElement.style.setProperty('--c2', s.custom2); }
  else if (artSrc && lastColors !== s.colors) extractPalette(artSrc);
  lastColors = s.colors;
  renderOffset();
}
const save = (patch) => { Object.assign(settings, patch); H.send('set', patch); renderSettings(); };
$$('.seg').forEach((g) => g.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) save({ [g.dataset.key]: b.dataset.v }); }));
$('#sEnabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
$('#sStart').addEventListener('change', (e) => save({ startup: e.target.checked }));
$('#c1').addEventListener('input', (e) => save({ custom1: e.target.value }));
$('#c2').addEventListener('input', (e) => save({ custom2: e.target.value }));
$('#sThick').addEventListener('input', (e) => save({ thickness: +e.target.value }));
$('#sGlow').addEventListener('input', (e) => save({ glow: +e.target.value }));
$('#sBright').addEventListener('input', (e) => save({ brightness: +e.target.value }));
H.on('settings', (s) => { settings = s; renderSettings(); });
H.invoke('get-settings').then((s) => { settings = s; renderSettings(); });
renderNow();

/* ---------------- full-screen lyrics on / off ---------------- */
let lyricsScreen = false;
$('#lsBtn').addEventListener('click', () => H.send('lyrics-screen', !lyricsScreen));
H.on('lyrics-screen', (on) => { lyricsScreen = !!on; $('#lsBtn').classList.toggle('on', lyricsScreen); });
