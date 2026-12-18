// Music Sync: listens to what the PC is playing (system audio loopback) and reports the bass level and kick hits.
// Runs only while Music Sync is on and music is playing. The audio never leaves this PC.
let stream = null, ac = null, analyser = null, timer = null, bins = null;
let avg = 0, peak = 0.02, lastKick = 0, prev = 0;

async function start() {
  if (stream) return;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: { width: 1, height: 1, frameRate: 1 } });
  } catch (e) { stream = null; console.warn('Music Sync could not listen to system audio:', e.message); return; }
  stream.getVideoTracks().forEach((t) => t.stop()); // only the sound is used
  ac = new AudioContext();
  analyser = ac.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.35;
  ac.createMediaStreamSource(stream).connect(analyser);
  bins = new Uint8Array(analyser.frequencyBinCount);
  timer = setInterval(tick, 25);
}
function stop() {
  clearInterval(timer); timer = null;
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  if (ac) ac.close().catch(() => {});
  ac = null; analyser = null;
  window.halo.send('beat', { l: 0, k: false });
}

function tick() {
  analyser.getByteFrequencyData(bins);
  const hz = ac.sampleRate / analyser.fftSize;
  // low end: kick drum and bass (40-160 Hz), with a little low-mid for songs without much bass
  let low = 0, n = 0, mid = 0, m = 0;
  for (let i = Math.floor(40 / hz); i <= Math.ceil(160 / hz); i++) { low += bins[i] * bins[i]; n++; }
  for (let i = Math.floor(160 / hz); i <= Math.ceil(900 / hz); i++) { mid += bins[i]; m++; }
  const e = Math.sqrt(low / Math.max(1, n)) / 255 * 0.8 + (mid / Math.max(1, m)) / 255 * 0.2;
  avg += (e - avg) * 0.04;                      // ~1 s running average
  peak = Math.max(e, peak * 0.9985, 0.02);      // slowly falling ceiling = auto gain
  const level = Math.max(0, Math.min(1, (e - avg * 0.75) / Math.max(0.03, peak - avg * 0.75)));
  const now = performance.now();
  const kick = e > avg * 1.28 && e - prev > 0.015 && e > 0.08 && now - lastKick > 140;
  if (kick) lastKick = now;
  prev = e;
  window.halo.send('beat', { l: +level.toFixed(3), k: kick });
}

window.halo.on('audio-run', (on) => (on ? start() : stop()));
