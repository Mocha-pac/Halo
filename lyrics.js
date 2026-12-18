// Halo lyrics screen: the album cover blurred across the whole screen, the sharp cover, and the lyrics.
// Layouts: stacked, side by side, cover only, lyrics only.
// Lyrics styles: lens (fish-eye), scroll, karaoke, word pop, typewriter. Ten fonts.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const H = window.halo;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const FONTS = [
  ['modern', 'Modern', '"Segoe UI Variable Display", "Segoe UI", sans-serif'],
  ['condensed', 'Condensed', 'Bahnschrift, "Segoe UI", sans-serif'],
  ['serif', 'Serif', 'Georgia, serif'],
  ['classic', 'Classic', '"Palatino Linotype", Palatino, serif'],
  ['poster', 'Poster', 'Impact, "Arial Black", sans-serif'],
  ['heavy', 'Heavy', '"Arial Black", sans-serif'],
  ['mono', 'Mono', '"Cascadia Code", Consolas, monospace'],
  ['script', 'Handwritten', '"Segoe Script", cursive'],
  ['casual', 'Casual', '"Ink Free", "Segoe Print", cursive'],
  ['elegant', 'Elegant', 'Gabriola, Georgia, serif'],
];
$('#fontOpts').innerHTML = FONTS.map(([k, label, css]) => `<button data-v="${k}" style='font-family:${css}'>${label}</button>`).join('');

let media = { active: false }, settings = { lyricOffset: 0, lyricLayout: 'stack', lyricStyle: 'lens', lyricFont: 'modern' };
let trackKey = '', colours = ['#ff2ea0', '#7c3aed'], artNow = '', bgFlip = false, pulse = 0;
let lines = [], words = [], lineWords = [];   // parsed lines, timed words, word indexes per line
let lyrState = 'idle', styleName = '', style = null, lastLayout = '', lastVisual = '';
let resizeT = null;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(rebuild, 300); });
const box = $('#lens');

function posNow() {
  if (!media.active) return 0;
  let p = media.position || 0;
  if (media.playing && media.updated) p += (Date.now() - media.updated) / 1000;
  return media.duration > 0 ? Math.min(p, media.duration) : p;
}

/* ---------- song, cover, background ---------- */
H.on('media', (m) => {
  media = m || { active: false };
  const on = media.active && (media.title || media.artist);
  $('#title').textContent = on ? media.title : 'Nothing playing';
  $('#artist').textContent = on ? media.artist || '' : 'Play a song to see its lyrics here';
  $('#playIcon').innerHTML = on && media.playing ? '<path d="M6 5h4v14H6zm8 0h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
  const art = on ? media.art || '' : '';
  if (art !== artNow) {
    artNow = art;
    setArt(art, true);
    if (art) sharpen(art, media.title, media.artist);
  }
  const key = on ? `${media.title}|${media.artist}` : '';
  if (key !== trackKey) { trackKey = key; loadLyrics(); loadVideo(false); }
  if (!!media.btOut !== lastBt) { lastBt = !!media.btOut; renderOffset(); }
  syncVideo();
});
let lastBt = false;
function setArt(src, animate) {
  const url = src ? `url("${src}")` : '';
  $('#cover').style.backgroundImage = url;
  if (animate) { $('#cover').classList.remove('swap'); void $('#cover').offsetWidth; $('#cover').classList.add('swap'); }
  bgFlip = !bgFlip;
  const show = bgFlip ? $('#bgImg2') : $('#bgImg'), hide = bgFlip ? $('#bgImg') : $('#bgImg2');
  show.style.backgroundImage = url; show.style.opacity = 1; hide.style.opacity = 0;
}
// Windows gives a small 300px cover; swap in a 1200px copy if one is found that looks the same
const thumb = (src) => new Promise((res) => {
  const im = new Image();
  im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 12; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0, 12, 12); res(g.getImageData(0, 0, 12, 12).data); };
  im.onerror = () => res(null); im.src = src;
});
let sharpInfo = '';
async function sharpen(art, title, artist) {
  const cands = await H.invoke('hires-art', { title, artist }).catch(() => []);
  sharpInfo = `candidates ${cands ? cands.length : 0}`;
  if (!cands || !cands.length || art !== artNow) return;
  const mine = await thumb(art);
  if (!mine) return;
  for (const c of cands) {
    const d = await thumb(c);
    if (!d || art !== artNow) continue;
    let diff = 0; for (let i = 0; i < d.length; i += 4) diff += Math.abs(d[i] - mine[i]) + Math.abs(d[i + 1] - mine[i + 1]) + Math.abs(d[i + 2] - mine[i + 2]);
    diff = diff / (d.length / 4) / 3;
    sharpInfo += `, diff ${diff.toFixed(1)}`;
    if (diff < 28) { setArt(c, false); sharpInfo += ' -> sharp cover used'; return; }   // same picture, just sharper
  }
}
H.on('state', (s) => {
  if (s && s.colors) { colours = s.colors; document.documentElement.style.setProperty('--c1', colours[0]); document.documentElement.style.setProperty('--c2', colours[1]); }
});
H.on('beat', (b) => { pulse += ((b.k ? 1 : b.l) - pulse) * (b.k ? 0.8 : 0.25); });

/* ---------- settings: layout, style, font ---------- */
function applySettings(s) {
  settings = { ...settings, ...s };
  const lay = ['stack', 'side', 'cover', 'lyrics'].includes(settings.lyricLayout) ? settings.lyricLayout : 'stack';
  document.body.className = document.body.className.replace(/\blay-\w+/g, '').trim() + ' lay-' + lay;
  const f = FONTS.find((x) => x[0] === settings.lyricFont) || FONTS[0];
  document.documentElement.style.setProperty('--lf', f[2]);
  const st = STYLES[settings.lyricStyle] ? settings.lyricStyle : 'lens';
  if (st !== styleName) { styleName = st; rebuild(); }
  else if (lay !== lastLayout) setTimeout(rebuild, 650);   // the lyrics area changed size: lay the style out again
  lastLayout = lay;
  const vis = settings.lyricVisual === 'video' ? 'video' : 'cover';
  document.body.classList.toggle('vid', vis === 'video');
  if (vis !== lastVisual) { lastVisual = vis; loadVideo(true); }
  $$('.opts').forEach((g) => $$('button', g).forEach((b) => b.classList.toggle('on', b.dataset.v === settings[g.dataset.key])));
  renderOffset();
}
H.on('settings', applySettings);
H.invoke('get-settings').then(applySettings);
$('#panel').addEventListener('click', (e) => {
  const b = e.target.closest('.opts button'); if (!b) return;
  const key = b.closest('.opts').dataset.key, patch = { [key]: b.dataset.v };
  applySettings(patch); H.send('set', patch);
});

/* ---------- lyrics -> lines and timed words ---------- */
// LRC lines: [mm:ss.xx] text. Some files also time each word (<mm:ss.xx>word) or shift everything ([offset:+ms]).
function parseLrc(text) {
  const out = [];
  let shift = 0;
  const om = /\[offset:\s*([+-]?\d+)\s*\]/i.exec(text); if (om) shift = -(+om[1]) / 1000;
  for (const line of text.split(/\r?\n/)) {
    const tags = [...line.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
    if (!tags.length) continue;
    const body = line.replace(/\[[^\]]*\]/g, '');
    const wordTimes = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>\s*([^<]*)/g)].map((m) => ({ t: +m[1] * 60 + +m[2] + shift, w: m[3].trim() })).filter((x) => x.w);
    const t = body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    for (const g of tags) out.push({ t: +g[1] * 60 + +g[2] + shift, text: t, wt: wordTimes.length ? wordTimes : null });
  }
  return out.sort((a, b) => a.t - b.t);
}
// rough syllable count, so "beautiful" takes longer to sing than "the"
function syl(w) {
  const s = w.toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return Math.max(1, Math.ceil(w.replace(/[^\p{L}\p{N}]/gu, '').length / 3));
  const groups = s.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}
// Word timing. If the lyrics time each word, use that. Otherwise LRCLIB only says when each line starts:
// a line sung straight into the next one fills the time up to it; a line followed by a pause is sung at a
// natural pace (by syllables) and then waits. Words take time in proportion to their syllables.
function buildWords(ls) {
  const out = [], per = [];
  ls.forEach((ln, li) => {
    per[li] = [];
    const next = ls[li + 1] ? ls[li + 1].t : ln.t + 6;
    const gap = Math.max(0.2, next - ln.t);
    if (ln.wt) {
      ln.wt.forEach((x, i) => { const end = ln.wt[i + 1] ? ln.wt[i + 1].t : Math.min(next, x.t + 0.8); per[li].push(out.length); out.push({ text: x.w, t0: x.t, t1: Math.max(x.t + 0.08, end), line: li }); });
      return;
    }
    const parts = ln.text.split(/\s+/).filter(Boolean);
    if (!parts.length) { per[li].push(out.length); out.push({ text: '• • •', t0: ln.t, t1: next, line: li, gap: true }); return; }
    const weights = parts.map((w) => syl(w) + 0.35);
    const total = weights.reduce((a, b) => a + b, 0), syllables = parts.reduce((a, w) => a + syl(w), 0);
    const natural = 0.25 + syllables * 0.27;                        // a comfortable singing pace
    const dur = gap <= natural * 1.35 ? gap * 0.94 : natural;        // continuous singing vs. a pause after the line
    let t = ln.t;
    parts.forEach((w, i) => { const d = dur * weights[i] / total; per[li].push(out.length); out.push({ text: w, t0: t, t1: t + d, line: li }); t += d; });
  });
  return [out, per];
}
async function loadLyrics() {
  const key = trackKey;
  lines = []; words = []; lineWords = []; lyrState = key ? 'loading' : 'idle'; rebuild();
  if (!key) return;
  const res = await H.invoke('lyrics', { title: media.title, artist: media.artist, duration: media.duration || 0 }).catch(() => ({ none: true }));
  if (key !== trackKey) return;
  if (res.synced) { lines = parseLrc(res.synced); [words, lineWords] = buildWords(lines); lyrState = 'synced'; }
  else lyrState = res.instrumental ? 'instrumental' : res.plain ? 'plain' : 'none';
  rebuild();
}
function rebuild() {
  if (!styleName) return;
  box.innerHTML = '';
  box.className = 'lyr st-' + styleName;
  style = STYLES[styleName];
  if (lyrState === 'synced' && words.length) style.setup();
  else {
    const text = { loading: 'Finding lyrics…', none: 'No synced lyrics for this song', instrumental: '♪ Instrumental', plain: 'Only unsynced lyrics are available for this song', idle: '' }[lyrState];
    if (text) box.innerHTML = `<div class="msg">${text}</div>`;
  }
  lastWi = -2; lastLi = -2;
}

// highlight that fills a word from left to right as it is sung
const fillText = (f) => `linear-gradient(90deg, #fff ${f}%, rgba(255,255,255,.38) ${f}%)`;
const fillBox = (f) => `linear-gradient(90deg, color-mix(in srgb, ${colours[0]} 78%, transparent) ${f}%, rgba(255,255,255,.06) ${f}%)`;
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const wordSpans = (li) => (lineWords[li] || []).map((k) => `<span class="wd" data-k="${k}">${esc(words[k].text)}</span>`).join(' ');

/* ---------- the five styles ---------- */
let cursor = 0, scY = 0, lastWi = -2, lastLi = -2;
const STYLES = {
  // fish-eye lens: the word being sung is huge in the middle, the rest curve away above and below
  lens: {
    setup() { words.forEach((w) => { const el = document.createElement('div'); el.className = 'w' + (w.gap ? ' gap' : ''); el.textContent = w.text; box.appendChild(el); w.el = el; }); cursor = 0; },
    update(p, wi, li, f, dt) {
      const target = wi;
      cursor += (target - cursor) * Math.min(1, dt * 10);
      if (Math.abs(target - cursor) > 6) cursor = target;
      const R = box.clientHeight * 0.5, curLine = words[Math.max(0, Math.min(words.length - 1, Math.round(cursor)))].line;
      for (let k = 0; k < words.length; k++) {
        const el = words[k].el;
        let o = k - cursor;
        if (Math.abs(o) > 7) { el.classList.remove('on'); continue; }
        o += (words[k].line - curLine) * 0.55;
        const y = R * 0.92 * Math.tanh(o * 0.42), s = 0.2 + 0.8 * Math.exp(-(o * o) / 1.15);
        const rot = Math.max(-62, Math.min(62, -o * 16)), blur = Math.max(0, Math.abs(o) - 0.55) * 1.6;
        el.classList.add('on'); el.classList.toggle('past', k < wi); el.classList.toggle('next', k > wi);
        el.style.opacity = Math.max(0, 1 - Math.abs(o) / 4.2).toFixed(3);
        el.style.filter = blur > 0.05 ? `blur(${blur.toFixed(2)}px)` : 'none';
        el.style.transform = `translate(-50%, -50%) translateY(${y.toFixed(1)}px) rotateX(${rot.toFixed(1)}deg) scale(${s.toFixed(3)})`;
        el.style.background = k === wi && !words[k].gap ? fillBox((f * 100).toFixed(1)) : 'none';
      }
    },
  },
  // scroll: every line in a list gliding up; the current line bright, its words lighting up as they're sung
  scroll: {
    setup() {
      box.innerHTML = '<div class="sc">' + lines.map((l, li) => `<div class="ln" data-li="${li}">${l.text ? wordSpans(li) : '♪'}</div>`).join('') + '</div>';
      scY = box.clientHeight * 0.42;
    },
    update(p, wi, li, f, dt) {
      const sc = $('.sc', box), els = sc.children;
      if (li !== lastLi) {
        if (lastLi >= 0 && els[lastLi]) $$('.wd', els[lastLi]).forEach((w) => { w.className = 'wd'; w.style.backgroundImage = ''; });
        for (let i = 0; i < els.length; i++) { els[i].classList.toggle('cur', i === li); els[i].classList.toggle('past', i < li); }
      }
      const el = els[Math.max(0, li)];
      const target = box.clientHeight * 0.42 - (el ? el.offsetTop + el.offsetHeight / 2 : 0);
      scY += (target - scY) * Math.min(1, dt * 6);
      sc.style.transform = `translateY(${scY.toFixed(1)}px)`;
      if (li >= 0 && els[li]) for (const w of $$('.wd', els[li])) {
        const k = +w.dataset.k;
        w.className = 'wd' + (k < wi ? ' sung' : k === wi ? ' now' : '');
        w.style.backgroundImage = k === wi ? fillText((f * 100).toFixed(1)) : '';
      }
    },
  },
  // karaoke: one big line, each word filling with colour; the next line waiting below
  karaoke: {
    setup() { box.innerHTML = '<div class="kara"><div class="kl cur"></div><div class="kl nxt"></div></div>'; },
    update(p, wi, li, f) {
      const cur = $('.kl.cur', box), nxt = $('.kl.nxt', box);
      if (li !== lastLi) {
        const show = Math.max(0, li);
        cur.innerHTML = li < 0 ? '' : lines[show].text ? wordSpans(show) : '♪';
        cur.classList.remove('cur'); void cur.offsetWidth; cur.classList.add('cur');
        const n = lines[li + 1];
        nxt.textContent = n ? n.text || '♪' : '';
      }
      for (const w of $$('.wd', cur)) {
        const k = +w.dataset.k;
        w.className = 'wd' + (k < wi ? ' sung' : k === wi ? ' now' : '');
        w.style.backgroundImage = k === wi ? fillText((f * 100).toFixed(1)) : '';
      }
    },
  },
  // word pop: one big word at a time
  pop: {
    setup() { box.innerHTML = '<div class="popline"></div>'; },
    update(p, wi, li, f) {
      if (wi !== lastWi) {
        $$('.popw', box).forEach((el) => { if (el.classList.contains('out')) { el.remove(); return; } el.classList.add('out'); setTimeout(() => el.remove(), 170); });
        if (wi >= 0) box.insertAdjacentHTML('beforeend', `<div class="popw">${esc(words[wi].text)}</div>`);
        $('.popline', box).textContent = li >= 0 ? lines[li].text : '';
      }
      const el = $$('.popw:not(.out)', box).pop();
      if (el && wi >= 0 && !words[wi].gap) el.style.backgroundImage = fillBox((f * 100).toFixed(1));
    },
  },
  // messages: each line arrives as a chat bubble, alternating sides, with "typing…" before the next one
  chat: {
    setup() { box.innerHTML = '<div class="chat"><div class="thread"></div></div>'; this.typing = ''; },
    bubble(li, isNew) {
      const l = lines[li], side = li % 2 ? 'r' : 'l';
      return `<div class="bub ${side}${l.text ? '' : ' gap'}${isNew ? '' : ' still'}" data-li="${li}">${l.text ? wordSpans(li) : '♪ ♪ ♪'}</div>`;
    },
    update(p, wi, li, f) {
      const th = $('.thread', box);
      if (li !== lastLi) {
        $('.typing', th)?.remove(); this.typing = '';
        if (li < 0) th.innerHTML = '';
        else if (li < lastLi || lastLi < 0 || li - lastLi > 4) {
          th.innerHTML = Array.from({ length: Math.min(li + 1, 9) }, (_, k) => this.bubble(li - Math.min(li, 8) + k, false)).join('');
        } else for (let k = lastLi + 1; k <= li; k++) th.insertAdjacentHTML('beforeend', this.bubble(k, true));
        while (th.children.length > 12) th.firstElementChild.remove();
        $$('.bub', th).forEach((b) => { b.classList.toggle('cur', +b.dataset.li === li); b.classList.toggle('past', +b.dataset.li < li); });
        // finished messages: every word fully lit
        $$('.bub.past .wd', th).forEach((w) => { w.className = 'wd'; w.style.backgroundImage = ''; });
      }
      // words in the newest bubble light up as they're sung
      const cur = $(`.bub[data-li="${li}"]`, th);
      if (cur) for (const w of $$('.wd', cur)) {
        const k = +w.dataset.k;
        w.className = 'wd' + (k < wi ? ' sung' : k === wi ? ' now' : '');
        w.style.backgroundImage = k === wi ? fillText((f * 100).toFixed(1)) : '';
      }
      // "typing…" from whoever sings the next line, shortly before it arrives
      const n = lines[li + 1], want = n && n.t - p < 2.8 && n.t - p > 0 ? ((li + 1) % 2 ? 'r' : 'l') : '';
      if (want !== this.typing) {
        $('.typing', th)?.remove();
        if (want) th.insertAdjacentHTML('beforeend', `<div class="typing ${want}"><i></i><i></i><i></i></div>`);
        this.typing = want;
      }
    },
  },
  // constellation: each line is a constellation; every word lights up beside its own star as it's sung,
  // joined to the star before it. A new line draws a line across to the next constellation.
  stars: {
    setup() {
      box.innerHTML = '<svg class="cst"><g class="sky"></g><g class="cons"></g></svg>';
      const W = box.clientWidth, Hh = box.clientHeight, sky = $('.sky', box);
      this.W = W; this.H = Hh; this.groups = new Map(); this.place = new Map(); this.slot = -1;
      $('.cst', box).setAttribute('viewBox', `0 0 ${W} ${Hh}`);
      let h = ''; const rnd = mulberry(7);
      for (let i = 0; i < 90; i++) h += `<circle cx="${(rnd() * W).toFixed(0)}" cy="${(rnd() * Hh).toFixed(0)}" r="${(0.5 + rnd() * 1.3).toFixed(2)}" style="animation-delay:${(rnd() * 4).toFixed(2)}s"/>`;
      sky.innerHTML = h;
    },
    // where the stars of line li go: spread across one side of the screen, meandering up and down like a
    // constellation; each new line lands on a different side so the connecting line crosses the sky
    layout(li) {
      if (this.place.has(li)) return this.place.get(li);
      const ks = lineWords[li] || [], n = ks.length, W = this.W, Hh = this.H, rnd = mulberry(li * 7919 + trackKey.length * 31);
      // alternate halves so constellations never pile up: top/bottom in a tall area, left/right in a wide, short one
      this.half = this.half === 0 ? 1 : 0;
      const wide = W / Hh > 2.2, side = rnd() < 0.5 ? 0 : 1;
      const cx = wide ? (this.half ? 0.73 : 0.27) : n <= 3 ? 0.5 : side ? 0.64 : 0.36;
      const cy = wide ? 0.5 : this.half ? 0.68 : 0.32;
      const span = Math.min(W * (wide ? 0.4 : 0.44), Math.max(W * 0.16, n * W * 0.07));
      const band = Hh * (wide ? 0.3 : 0.15);
      let y = (rnd() - 0.5) * 1.2;
      const pts = ks.map((k, j) => {
        const t = n > 1 ? j / (n - 1) : 0.5;
        y = Math.max(-1, Math.min(1, y * 0.35 + (rnd() * 2 - 1) * 0.9));       // zig-zag up and down
        const x = cx * W - span / 2 + t * span + (rnd() - 0.5) * (span / Math.max(2, n)) * 0.6;
        return [Math.max(W * 0.06, Math.min(W * 0.94, x)), Math.max(Hh * 0.1, Math.min(Hh * 0.9, cy * Hh + y * band))];
      });
      this.place.set(li, pts);
      return pts;
    },
    group(li) {
      if (this.groups.has(li)) return this.groups.get(li);
      const pts = this.layout(li), ks = lineWords[li] || [], g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.setAttribute('class', 'con');
      let h = '';
      for (let j = 1; j < pts.length; j++) h += `<line class="ln" x1="${pts[j - 1][0]}" y1="${pts[j - 1][1]}" x2="${pts[j][0]}" y2="${pts[j][1]}"/>`;
      pts.forEach(([x, y], j) => {
        const right = x > this.W * 0.7;
        h += `<g class="st" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><path class="spark" d="M0 -9 C1 -2 2 -1 9 0 C2 1 1 2 0 9 C-1 2 -2 1 -9 0 C-2 -1 -1 -2 0 -9Z"/><text class="lb" x="${right ? -16 : 16}" y="-12" text-anchor="${right ? 'end' : 'start'}">${esc(words[ks[j]].text)}</text></g>`;
      });
      g.innerHTML = h;
      $('.cons', box).appendChild(g);
      for (const l of g.querySelectorAll('.ln')) { const len = Math.hypot(l.x2.baseVal.value - l.x1.baseVal.value, l.y2.baseVal.value - l.y1.baseVal.value); l.style.strokeDasharray = len; l.style.strokeDashoffset = len; l.len = len; }
      const rec = { g, pts, ks, bridge: null };
      this.groups.set(li, rec);
      return rec;
    },
    update(p, wi, li, f) {
      if (li < 0 || (words[wi] && words[wi].gap)) return;
      if (li !== lastLi) {
        const jumped = lastLi < 0 || li < lastLi || li - lastLi > 2;
        for (const [k, r] of this.groups) if (jumped ? k !== li : k < li - 1) { r.g.remove(); this.groups.delete(k); }
        for (const r of this.groups.values()) r.g.querySelectorAll('.st.now').forEach((x) => x.classList.remove('now'));
        const cur = this.group(li);
        cur.g.setAttribute('class', 'con cur');
        const prev = this.groups.get(li - 1);
        if (prev) {
          prev.g.setAttribute('class', 'con prev');
          if (prev.bridge) prev.bridge.classList.add('gone');
          // a line shooting from the last star of the old constellation to the first star of the new one
          const a = prev.pts[prev.pts.length - 1], b = cur.pts[0];
          if (a && b && !cur.bridge) {
            const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            ln.setAttribute('class', 'bridge'); ln.setAttribute('x1', a[0]); ln.setAttribute('y1', a[1]); ln.setAttribute('x2', b[0]); ln.setAttribute('y2', b[1]);
            const len = Math.hypot(b[0] - a[0], b[1] - a[1]); ln.style.strokeDasharray = len; ln.style.strokeDashoffset = len; ln.len = len;
            cur.g.insertBefore(ln, cur.g.firstChild); cur.bridge = ln;
          }
        }
      }
      const cur = this.groups.get(li);
      if (!cur) return;
      const stars = cur.g.querySelectorAll('.st'), lns = cur.g.querySelectorAll('.ln');
      cur.ks.forEach((k, j) => {
        stars[j].classList.toggle('lit', k <= wi);
        stars[j].classList.toggle('now', k === wi);
        if (j > 0) { const l = lns[j - 1], prog = k < wi ? 1 : k === wi ? Math.min(1, f * 3.5) : 0; l.style.strokeDashoffset = (l.len * (1 - prog)).toFixed(1); }
      });
      if (cur.bridge) { const prog = cur.ks[0] < wi ? 1 : cur.ks[0] === wi ? Math.min(1, f * 3) : 0; cur.bridge.style.strokeDashoffset = (cur.bridge.len * (1 - prog)).toFixed(1); }
    },
  },
  // typewriter: the line types itself out as it's sung
  type: {
    setup() { box.innerHTML = '<div class="tw"><div class="tl old2"></div><div class="tl old"></div><div class="tl now"></div></div>'; this.shown = -1; },
    update(p, wi, li, f) {
      const [o2, o1, now] = $$('.tl', box);
      if (li !== lastLi) { o2.textContent = lines[li - 2] ? lines[li - 2].text : ''; o1.textContent = lines[li - 1] ? lines[li - 1].text : ''; this.shown = -1; }
      if (li < 0) { now.innerHTML = '<span class="caret"></span>'; return; }
      const ks = lineWords[li] || [];
      let n = 0;
      for (const k of ks) { if (k < wi) n += words[k].text.length + 1; else if (k === wi) n += Math.round(words[k].text.length * Math.min(1, f * 1.15)); }
      if (n !== this.shown) {
        this.shown = n;
        const full = words[ks[0]] && words[ks[0]].gap ? '♪' : ks.map((k) => words[k].text).join(' ');
        now.innerHTML = esc(full.slice(0, n)) + '<span class="caret"></span>';
      }
    },
  },
};

/* ---------- animation loop ---------- */
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  pulse = Math.max(0, pulse - dt * 1.6);
  document.documentElement.style.setProperty('--pulse', pulse.toFixed(3));
  if (style && lyrState === 'synced' && words.length && !document.body.classList.contains('lay-cover')) {
    const p = posNow() - lyricDelay();
    let wi = 0; while (wi < words.length - 1 && words[wi + 1].t0 <= p) wi++;
    if (p < words[0].t0 - 0.3) wi = -1;
    const li = wi >= 0 ? words[wi].line : -1;
    const f = wi >= 0 ? Math.max(0, Math.min(1, (p - words[wi].t0) / Math.max(0.05, words[wi].t1 - words[wi].t0))) : 0;
    style.update(p, wi, li, f, dt);
    lastWi = wi; lastLi = li;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

/* ---------- controls ---------- */
let sleepT = null;
const panelOpen = () => $('#panel').classList.contains('show');
function wake() { document.body.classList.add('awake'); clearTimeout(sleepT); sleepT = setTimeout(() => { if (!panelOpen()) document.body.classList.remove('awake'); }, 2500); }
document.addEventListener('mousemove', wake);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (panelOpen()) togglePanel(false); else H.send('lyrics-screen', false); }
  if (e.key === ' ') { H.send('cmd', 'toggle'); e.preventDefault(); }
  if (e.key === 'ArrowRight') H.send('cmd', 'next');
  if (e.key === 'ArrowLeft') H.send('cmd', 'prev');
});
function togglePanel(on) { $('#panel').classList.toggle('show', on); $('#styleBtn').classList.toggle('on', on); wake(); }
$('#styleBtn').addEventListener('click', (e) => { e.stopPropagation(); togglePanel(!panelOpen()); });
document.addEventListener('dblclick', (e) => { if (!e.target.closest('.panel, .bar')) H.send('lyrics-screen', false); });
$('#closeBtn').addEventListener('click', () => H.send('lyrics-screen', false));
document.addEventListener('click', (e) => {
  if (panelOpen() && !e.target.closest('.panel, .bar')) togglePanel(false);
  const c = e.target.closest('[data-cmd]'); if (c) H.send('cmd', c.dataset.cmd);
  const n = e.target.closest('[data-nudge]');
  if (n) { const o = Math.round(((settings.lyricOffset || 0) + +n.dataset.nudge) * 100) / 100; settings.lyricOffset = o; H.send('set', { lyricOffset: o }); renderOffset(); }
});
// Bluetooth headphones play sound ~0.2 s after the PC sends it, so the lyrics wait for it too
const BT_DELAY = 0.2;
const lyricDelay = () => (settings.lyricOffset || 0) + (media.btOut ? BT_DELAY : 0);
function renderOffset() {
  const o = settings.lyricOffset || 0;
  $('#offset').textContent = (o > 0 ? '+' : '') + o.toFixed(2) + 's' + (media.btOut ? ' · BT +0.2' : '');
  $('#offset').title = media.btOut ? 'Bluetooth headphones detected: lyrics wait an extra 0.2 s to match what you hear' : '';
}


/* ---------- music video as the visual ---------- */
const vid = $('#bgVid');
let vidKey = '';
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3200); }
function clearVideo() { vid.classList.remove('ready'); document.body.classList.remove('has-vid'); vid.pause(); vid.removeAttribute('src'); vid.load(); }
async function loadVideo(fromSwitch) {
  if (settings.lyricVisual !== 'video' || !trackKey) { vidKey = ''; clearVideo(); return; }
  const key = trackKey;
  if (key === vidKey && !fromSwitch) return;
  vidKey = key;
  clearVideo();
  const url = await H.invoke('music-video', { title: media.title, artist: media.artist }).catch(() => '');
  if (key !== trackKey || settings.lyricVisual !== 'video') return;
  if (!url) { toast('No music video for this song — showing the album cover'); return; }
  vid.src = url;
  vid.oncanplay = () => { if (key !== trackKey) return; vid.classList.add('ready'); document.body.classList.add('has-vid'); syncVideo(); };
  vid.onerror = () => { if (key === trackKey) { clearVideo(); toast('The music video could not load — showing the album cover'); } };
}
// the video plays while the music plays and pauses with it
function syncVideo() {
  if (!vid.src || !vid.classList.contains('ready')) return;
  if (media.playing && vid.paused) vid.play().catch(() => {});
  else if (!media.playing && !vid.paused) vid.pause();
}
