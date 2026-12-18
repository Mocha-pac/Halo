// Draws Halo around this display's edges: a glowing band whose inner edge moves in waves that travel
// around the screen. In Music Sync every kick sends a ripple racing around the edge, and the waves grow
// with the bass. Nothing is drawn while hidden; one frame per display refresh while showing.
const cv = document.getElementById('c');
const ctx = cv.getContext('2d');
let W = 0, H = 0, P = 0, N = 0;
let px, py, nx, ny, hgt, corner, taper;             // points along the edge (clockwise), inward normals, wave height, screen corner before point
const STEP = 6;                              // px between edge samples

function resize() {
  const dpr = window.devicePixelRatio || 1;
  W = window.innerWidth; H = window.innerHeight;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  P = 2 * (W + H); N = Math.ceil(P / STEP);
  px = new Float32Array(N); py = new Float32Array(N); nx = new Float32Array(N); ny = new Float32Array(N); hgt = new Float32Array(N); corner = new Int8Array(N); taper = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let s = i * STEP;
    if (s < W) { px[i] = s; py[i] = 0; nx[i] = 0; ny[i] = 1; }
    else if ((s -= W) < H) { px[i] = W; py[i] = s; nx[i] = -1; ny[i] = 0; }
    else if ((s -= H) < W) { px[i] = W - s; py[i] = H; nx[i] = 0; ny[i] = -1; }
    else { s -= W; px[i] = 0; py[i] = H - s; nx[i] = 1; ny[i] = 0; }
  }
  for (let i = 0; i < N; i++) {
    const j = (i + N - 1) % N; corner[i] = nx[i] !== nx[j] || ny[i] !== ny[j] ? 1 : 0;
    // waves flatten out near the corners so the line turns each corner cleanly
    const dc = nx[i] ? Math.min(py[i], H - py[i]) : Math.min(px[i], W - px[i]), k = Math.min(1, dc / 110);
    taper[i] = k * k * (3 - 2 * k);
  }
  kick();
}
window.addEventListener('resize', resize);

let s = { show: false, colors: ['#ff2ea0', '#7c3aed'], mode: 'flow', thickness: 4, glow: 26, brightness: 1 };
let shown = ['#ff2ea0', '#7c3aed'];
let alpha = 0, phase = Math.random(), travel = Math.random(), energy = 0, flash = 0, last = 0, running = false, t = 0;
const ripples = [];                         // { at: position along the edge (px), age: s, amp }
let rippleOrigin = 0;

const hex = (c) => { const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(c) || [0, 'ff', '2e', 'a0']; return [1, 2, 3].map((i) => parseInt(m[i], 16)); };
const toHex = (a) => '#' + a.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, k) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * k)); };

window.halo.on('state', (n) => { s = n; kick(); });
window.halo.on('beat', (b) => {
  energy += (b.l - energy) * (b.l > energy ? 0.6 : 0.18);
  if (b.k && s.mode === 'strip') { flash = 1; swells.push({ u: 1.02, amp: 0.55 + 0.45 * Math.min(1, energy * 1.3) }); if (swells.length > 8) swells.shift(); }
  if (b.k && s.mode === 'sync') {
    flash = 1;
    // ripples start from the middle of a different edge each time and race both ways around the screen
    const starts = [W / 2, W + H / 2, W + H + W / 2, 2 * W + H + H / 2];
    ripples.push({ at: starts[rippleOrigin++ % 4], age: 0, amp: 0.55 + 0.45 * Math.min(1, energy * 1.3) });
    if (ripples.length > 8) ripples.shift();
  }
});

let stripPos = 0, stripVel = 0;            // Strip mode: where the light is along the edge (px) and its extra speed

function kick() { if (!running && N) { running = true; last = performance.now(); requestAnimationFrame(frame); } }

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now; t += dt;
  const target = s.show ? 1 : 0;
  alpha += (target - alpha) * Math.min(1, dt * 3.2);
  for (let i = 0; i < 2; i++) if (shown[i] !== s.colors[i]) { const n = mix(shown[i], s.colors[i], Math.min(1, dt * 2.5)); shown[i] = n === shown[i] ? s.colors[i] : n; }
  if (target === 0 && alpha < 0.004) { alpha = 0; ctx.clearRect(0, 0, W, H); running = false; ripples.length = 0; return; }

  const G = s.glow, T = s.thickness;
  if (s.mode === 'strip') {
    flash = Math.max(0, flash - dt * 3.5);
    energy = Math.max(0, energy - dt * 0.35);
    stripPos += dt * P / 25;                                          // a gentle glide: about once round the screen every 25 s
    phase += dt * 0.03;
    drawStrip(alpha * s.brightness, G, T, dt);
    requestAnimationFrame(frame);
    return;
  }
  let I = 1, waveAmp = 0, speed = 0.05;
  if (s.mode === 'flow') { waveAmp = 0.45; speed = 0.06; }
  else if (s.mode === 'idle') { const b = 0.5 + 0.5 * Math.sin(t * Math.PI * 2 / 5.5); I = 0.55 + 0.45 * b; waveAmp = 0.2 + 0.25 * b; speed = 0.02; }
  else if (s.mode === 'sync') {
    flash = Math.max(0, flash - dt * 4);
    energy = Math.max(0, energy - dt * 0.35);
    I = 0.45 + 0.55 * Math.min(1, energy * 1.15) + flash * 0.3;
    waveAmp = 0.15 + 0.9 * Math.min(1, energy * 1.2);
    speed = 0.05 + energy * 0.22;
  }
  phase += dt * speed;        // colours drifting around the edge
  travel += dt * speed * 1.6; // the bright highlights circling the screen

  // wave height along the edge: two travelling sine waves + beat ripples
  const A = (G * 0.9 + 6) * waveAmp, ripA = G * 1.3 + 10, sig = 70 + G;
  const k1 = (2 * Math.PI) / 340, k2 = (2 * Math.PI) / 910, w1 = t * 2.2, w2 = -t * 1.1;
  for (let i = 0; i < N; i++) {
    const x = i * STEP;
    hgt[i] = s.mode === 'still' ? 0 : A * (0.5 + 0.5 * Math.sin(x * k1 - w1)) * (0.6 + 0.4 * Math.sin(x * k2 - w2));
  }
  for (let r = ripples.length - 1; r >= 0; r--) {  // (taper is applied after ripples below)
    const rp = ripples[r];
    rp.age += dt;
    const life = Math.exp(-rp.age * 1.15) * rp.amp;
    if (life < 0.03) { ripples.splice(r, 1); continue; }
    const dist = rp.age * P * 0.33;                       // reaches the far side in ~1.5 s
    for (const dir of [1, -1]) {
      const c = ((rp.at + dir * dist) % P + P) % P, from = Math.floor((c - 3 * sig) / STEP), to = Math.ceil((c + 3 * sig) / STEP);
      for (let j = from; j <= to; j++) {
        const i = ((j % N) + N) % N, d = j * STEP - c;
        hgt[i] += ripA * life * Math.exp(-(d * d) / (2 * sig * sig));
      }
    }
  }
  for (let i = 0; i < N; i++) hgt[i] *= taper[i];
  draw(Math.min(1.25, I) * alpha * s.brightness, G, T);

  if (s.mode === 'still' && Math.abs(target - alpha) < 0.004 && shown[0] === s.colors[0] && shown[1] === s.colors[1]) { running = false; return; }
  requestAnimationFrame(frame);
}

// colour at a point along the edge: the two album colours alternating and drifting around
function colourAt(i) {
  const k = 0.5 + 0.5 * Math.sin(((i * STEP) / P) * Math.PI * 4 - phase * Math.PI * 2);
  return mix(shown[0], shown[1], k);
}
// the screen corner a point sits after, offset inward along both edges (keeps corners clean)
function cornerPoint(i, d) {
  const j = (i + N - 1) % N, cx = nx[i] > 0 || nx[j] > 0 ? 0 : W, cy = ny[i] > 0 || ny[j] > 0 ? 0 : H;
  return [cx + (nx[i] + nx[j]) * d, cy + (ny[i] + ny[j]) * d];
}
function bandPath(f, extra) {
  // outer screen rectangle + the wavy inner edge (even-odd fill leaves just the band)
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(W, 0); ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath();
  for (let i = 0; i < N; i++) {
    const d = extra + f * hgt[i];
    if (corner[i] && i) { const [x, y] = cornerPoint(i, extra + f * 0.5 * (hgt[i] + hgt[i - 1])); ctx.lineTo(x, y); }
    const x = px[i] + nx[i] * d, y = py[i] + ny[i] * d;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function draw(a, G, T) {
  ctx.clearRect(0, 0, W, H);
  if (a <= 0) return;
  const g = ctx.createConicGradient(phase * Math.PI * 2, W / 2, H / 2);
  const [c1, c2] = shown;
  g.addColorStop(0, c1); g.addColorStop(0.25, c2); g.addColorStop(0.5, c1); g.addColorStop(0.75, c2); g.addColorStop(1, c1);
  ctx.fillStyle = g;

  // soft light: stacked bands, wide and faint to narrow and brighter; their inner edges follow the waves
  const L = 14;
  for (let l = 0; l < L; l++) {
    const f = 1 - l / L;
    ctx.globalAlpha = Math.min(1, a * (0.022 + 0.055 * (1 - f) * (1 - f)));
    bandPath(f, T + G * f);
    ctx.fill('evenodd');
  }

  // the bright wavy line, drawn in short pieces so highlights can travel around it
  const CH = 5, hl = (travel % 1) * P, sigH = Math.max(160, P * 0.05);
  ctx.lineWidth = T; ctx.lineCap = 'butt'; ctx.lineJoin = 'round';
  for (let i0 = 0; i0 < N; i0 += CH) {
    const mid = (i0 + CH / 2) * STEP;
    let boost = 0;
    for (const c of [hl, (hl + P / 2) % P]) { let d = Math.abs(mid - c); d = Math.min(d, P - d); boost += Math.exp(-(d * d) / (2 * sigH * sigH)); }
    ctx.globalAlpha = Math.min(1, a * (0.72 + 0.5 * boost + flash * 0.25));
    ctx.strokeStyle = colourAt(i0);
    ctx.beginPath();
    for (let j = i0; j <= Math.min(N, i0 + CH); j++) {
      const i = j % N, d = T * 0.5 + hgt[i] * 0.55;
      if (corner[i] && j > i0) { const [cx, cy] = cornerPoint(i, T * 0.5 + 0.55 * 0.5 * (hgt[i] + hgt[(i + N - 1) % N])); ctx.lineTo(cx, cy); }
      const x = px[i] + nx[i] * d, y = py[i] + ny[i] * d;
      if (j === i0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

resize();

// Strip mode: a long, thin band of liquid light gliding slowly around the screen.
// It follows a rounded track that curves through each corner (so the band can never fold over itself there),
// its surface ripples gently, swells with the bass, and every kick rolls a narrow wave along it.
// The soft body is drawn at half size, blurred and scaled up.
const swells = [];                               // { u: 0..1 along the band (rolls head -> tail), amp }
let surf = new Float32Array(0);
const soft = document.createElement('canvas');
const sctx = soft.getContext('2d');
const SCALE = 0.5;

// rounded track around the screen: straight edges joined by quarter circles of radius R.
// The band's inner edge follows this curve (so it can never fold over itself), while its outer edge is pushed
// all the way out to the real screen edge, so the light fills right into each corner.
function track(W, H) {
  const R = Math.max(24, Math.min(56, Math.min(W, H) * 0.045));
  const sw = W - 2 * R, sh = H - 2 * R, q = (Math.PI / 2) * R;
  const len = 2 * sw + 2 * sh + 4 * q;
  const arc = (cx, cy, a) => [cx + R * Math.cos(a), cy + R * Math.sin(a), -Math.cos(a), -Math.sin(a)];
  // [x, y, inward normal x, inward normal y] at distance p along the track (clockwise from the top edge)
  const base = (p) => {
    p = ((p % len) + len) % len;
    if (p < sw) return [R + p, 0, 0, 1];
    if ((p -= sw) < q) return arc(W - R, R, -Math.PI / 2 + p / R);
    if ((p -= q) < sh) return [W, R + p, -1, 0];
    if ((p -= sh) < q) return arc(W - R, H - R, p / R);
    if ((p -= q) < sw) return [W - R - p, H, 0, -1];
    if ((p -= sw) < q) return arc(R, H - R, Math.PI / 2 + p / R);
    if ((p -= q) < sh) return [0, H - R - p, 1, 0];
    p -= sh; return arc(R, R, Math.PI + p / R);
  };
  const at = (p, d) => { const [x, y, nx, ny] = base(p); return [x + nx * d, y + ny * d]; };
  // from the track, straight outwards until just past the screen edge (in a corner this reaches the corner itself)
  const out = (p, extra) => {
    const [x, y, nx, ny] = base(p), ux = -nx, uy = -ny;
    let k = Infinity;
    if (ux > 1e-6) k = Math.min(k, (W - x) / ux); else if (ux < -1e-6) k = Math.min(k, -x / ux);
    if (uy > 1e-6) k = Math.min(k, (H - y) / uy); else if (uy < -1e-6) k = Math.min(k, -y / uy);
    if (!isFinite(k)) k = 0;
    return [x + ux * (k + extra), y + uy * (k + extra)];
  };
  return { R, len, at, out };
}

function drawStrip(a, G, T, dt) {
  ctx.clearRect(0, 0, W, H);
  if (a <= 0) return;
  const sw = Math.ceil(W * SCALE), sh = Math.ceil(H * SCALE);
  if (soft.width !== sw || soft.height !== sh) { soft.width = sw; soft.height = sh; }
  const { R, len, at, out } = track(W, H);
  const e = Math.min(1, energy * 1.15);

  // ---- shape of the band ----
  const L = len * 0.5, M = Math.ceil(L / 5);                         // half-way round the screen; a sample every 5 px
  if (surf.length !== M + 1) surf = new Float32Array(M + 1);
  const base = T * 1.1 + G * 0.16 + 3;                               // thin resting depth
  const waveA = (G * 0.45 + 7) * (0.12 + 0.88 * e);                  // gentle ripples that grow with the bass
  const swellA = G * 0.5 + 9, maxD = R * 0.8;                        // never deeper than the corner curve allows
  for (const w of swells) { w.u -= dt * 0.38; w.amp *= Math.exp(-dt * 0.75); }
  while (swells.length && (swells[0].u < -0.15 || swells[0].amp < 0.03)) swells.shift();
  for (let m = 0; m <= M; m++) {
    const u = m / M;
    const env = Math.pow(Math.sin(Math.PI * u), 1.4);                // long, smooth taper into nothing at both ends
    const x = u * L;
    let h = base + waveA * (0.55 * (0.5 + 0.5 * Math.sin(x / 85 - t * 1.3)) + 0.45 * (0.5 + 0.5 * Math.sin(x / 37 + t * 1.9)));
    for (const w of swells) { const d = (u - w.u) / 0.035; h += swellA * w.amp * Math.exp(-d * d); }
    h = maxD * Math.tanh(h / maxD);                                  // soft limit, no sharp clipping
    surf[m] = h * env;
  }
  const head = stripPos % len, start = head - L;

  // ---- colour: the cover's second colour at the tail flowing into its main colour at the head ----
  const [c1, c2] = shown;
  const [hx, hy] = at(head, 0), [tx, ty] = at(start, 0);
  const ang = (x, y) => Math.atan2(y - H / 2, x - W / 2);
  const a0 = ang(tx, ty); let span = ang(hx, hy) - a0; if (span <= 0) span += Math.PI * 2;
  const f = Math.min(0.98, span / (Math.PI * 2));
  const grad = (g2) => { const g = g2.createConicGradient(a0, W / 2, H / 2); g.addColorStop(0, c2); g.addColorStop(f, c1); g.addColorStop(Math.min(1, f + (1 - f) / 2), c1); g.addColorStop(1, c2); return g; };

  const band = (c, frac, outer) => {                                 // path: just outside the screen edge -> wavy surface
    c.beginPath();
    for (let m = 0; m <= M; m++) { const [x, y] = out(start + (m / M) * L, -outer); m ? c.lineTo(x, y) : c.moveTo(x, y); }
    for (let m = M; m >= 0; m--) { const [x, y] = at(start + (m / M) * L, surf[m] * frac); c.lineTo(x, y); }
    c.closePath();
  };
  const crest = (c, frac) => {
    c.beginPath();
    for (let m = 0; m <= M; m++) { const [x, y] = at(start + (m / M) * L, surf[m] * frac); m ? c.lineTo(x, y) : c.moveTo(x, y); }
  };

  // ---- soft body + glow (half size, blurred) ----
  sctx.setTransform(1, 0, 0, 1, 0, 0);
  sctx.clearRect(0, 0, sw, sh);
  sctx.setTransform(SCALE, 0, 0, SCALE, 0, 0);
  const g = grad(sctx);
  sctx.fillStyle = g; sctx.strokeStyle = g; sctx.lineJoin = 'round'; sctx.lineCap = 'round';
  sctx.filter = `blur(${(4 + G / 6).toFixed(1)}px)`;                // wide halo that spills softly into the screen
  sctx.globalAlpha = 0.5; band(sctx, 1.35, -8); sctx.fill();
  sctx.filter = `blur(${(1.6 + G / 22).toFixed(1)}px)`;             // the body of light itself
  sctx.globalAlpha = 0.75; band(sctx, 1, -8); sctx.fill();
  sctx.globalAlpha = 0.6; band(sctx, 0.45, -8); sctx.fill();         // brighter towards the screen edge
  sctx.filter = 'none'; sctx.globalAlpha = 1;
  ctx.globalAlpha = Math.min(1, a * (0.9 + 0.1 * e + 0.12 * flash));
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(soft, 0, 0, sw, sh, 0, 0, sw / SCALE, sh / SCALE);

  ctx.globalAlpha = 1;
}
