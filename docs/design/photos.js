// Made-up landscapes, so nobody's photographs are needed.
const rng = (s) => () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0), ((s ^ (s >>> 13)) >>> 0) / 4294967296);
const noise = (seed) => { const r = rng(seed), g = Array.from({ length: 512 }, r); return (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return g[i & 511] * (1 - u) + g[(i + 1) & 511] * u; }; };
const fbm = (n, x, o = 6) => { let a = 0.5, v = 0; for (let i = 0; i < o; i++) { v += a * n(x); x = x * 2.03 + 17.1; a *= 0.5; } return v; };
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const p = hex(a), q = hex(b); return `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join()})`; };
const grad = (c, y0, y1, stops) => { const g = c.createLinearGradient(0, y0, 0, y1); stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s)); return g; };
const glow = (c, x, y, r, col, a) => { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, col); g.addColorStop(1, col + '00'); c.globalAlpha = a; c.fillStyle = g; c.fillRect(x - r, y - r, 2 * r, 2 * r); c.globalAlpha = 1; };

const SCENES = {
  ridges(c, w, h, s, p) {
    c.fillStyle = grad(c, 0, h * 0.75, p.sky); c.fillRect(0, 0, w, h);
    const r = rng(s), sx = w * (0.25 + r() * 0.5);
    glow(c, sx, h * 0.42, h * 0.9, p.sun, 0.75); glow(c, sx, h * 0.42, h * 0.16, '#ffffff', 0.8);
    for (let k = 0; k < 6; k++) {
      const n = noise(s + k * 31), base = h * (0.44 + k * 0.095), amp = h * (0.34 - k * 0.03), t = k / 5;
      c.beginPath(); c.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) c.lineTo(x, base - (fbm(n, (x / h) * (1.1 + k * 0.5)) - 0.5) * amp);
      c.lineTo(w, h); c.closePath();
      c.fillStyle = grad(c, base - amp * 0.4, base + h * 0.28, [mix(p.far, p.near, t), mix(p.far, p.near, Math.max(0, t - 0.28))]); c.fill();
    }
  },
  sea(c, w, h, s, p) {
    const r = rng(s), y = h * (0.42 + r() * 0.14), sx = w * (0.3 + r() * 0.4);
    c.fillStyle = grad(c, 0, y, p.sky); c.fillRect(0, 0, w, y);
    glow(c, sx, y - h * 0.06, h * 0.7, p.sun, 0.9); glow(c, sx, y - h * 0.06, h * 0.09, '#fffbe8', 1);
    const n = noise(s + 5);
    for (let i = 0; i < 26; i++) { const cy = r() * y * 0.8, cw = w * (0.1 + r() * 0.35); c.globalAlpha = 0.05 + r() * 0.09; c.fillStyle = p.cloud; c.beginPath(); c.ellipse(r() * w, cy, cw, h * 0.008 + r() * h * 0.016, 0, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.fillStyle = grad(c, y, h, p.sea); c.fillRect(0, y, w, h - y);
    for (let i = 0; i < 1500; i++) {
      const t = Math.pow(r(), 1.7), yy = y + t * (h - y), spread = w * (0.03 + t * 0.16), near = r() < 0.55;
      const xx = near ? sx + (r() + r() - 1) * spread : r() * w; c.globalAlpha = near ? 0.34 : 0.1;
      c.fillStyle = near ? p.sun : r() < 0.5 ? '#ffffff' : p.sea[1]; c.fillRect(xx, yy, w * (0.008 + t * 0.05) * (0.4 + r()), 0.8 + t * 2.4);
    }
    c.globalAlpha = 1;
  },
  dunes(c, w, h, s, p) {
    c.fillStyle = grad(c, 0, h * 0.6, p.sky); c.fillRect(0, 0, w, h);
    for (let k = 0; k < 4; k++) {
      const n = noise(s + k * 19), base = h * (0.42 + k * 0.17), amp = h * 0.42, f = 0.75 - k * 0.09;
      const at = (x) => base - (fbm(n, (x / h) * f, 2) - 0.4) * amp;
      c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 2) c.lineTo(x, at(x)); c.lineTo(w, h); c.closePath();
      c.fillStyle = grad(c, base - amp * 0.4, h, [mix(p.lit, p.sky[1], 0.4 - k * 0.12), p.lit, p.shade]); c.fill();
      c.save(); c.clip(); c.beginPath(); c.moveTo(0, h);
      for (let x = 0; x <= w; x += 2) { const slope = at(x + 4) - at(x - 4); c.lineTo(x, at(x) + (slope < 0 ? h * 0.5 : h * 0.02) * Math.min(1, Math.abs(slope) / 3.2) + (slope < 0 ? 0 : 0)); }
      c.lineTo(w, h); c.closePath(); c.globalAlpha = 0.3; c.fillStyle = p.shade; c.filter = `blur(${h * 0.012}px)`; c.fill(); c.restore();
    }
  },
  bokeh(c, w, h, s, p) {
    const r = rng(s); c.fillStyle = grad(c, 0, h, p.sky); c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'screen';
    for (let i = 0; i < 95; i++) {
      const y = h * (0.25 + 0.6 * Math.pow(r(), 0.8)), R = h * (0.018 + r() * 0.075), x = r() * w, col = p.lights[Math.floor(r() * p.lights.length)];
      const g = c.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, col); g.addColorStop(0.86, col); g.addColorStop(0.95, '#ffffff'); g.addColorStop(1, '#ffffff00');
      c.globalAlpha = 0.1 + r() * 0.42; c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, 7); c.fill();
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  },
  stars(c, w, h, s, p) {
    const r = rng(s); c.fillStyle = grad(c, 0, h, p.sky); c.fillRect(0, 0, w, h);
    c.save(); c.translate(w * 0.55, h * 0.4); c.rotate(-0.75);
    for (let i = 0; i < 60; i++) glow(c, (r() - 0.5) * w * 1.3, (r() + r() - 1) * h * 0.2, h * (0.1 + r() * 0.16), p.sun, 0.1);
    c.restore();
    for (let i = 0; i < 1300; i++) { c.globalAlpha = Math.pow(r(), 3) * 0.95 + 0.05; c.fillStyle = r() < 0.8 ? '#ffffff' : '#ffd9b0'; const z = Math.pow(r(), 9) * 2.4 + 0.5; c.beginPath(); c.arc(r() * w, r() * h * 0.86, z, 0, 7); c.fill(); }
    c.globalAlpha = 1; const n = noise(s);
    c.beginPath(); c.moveTo(0, h); for (let x = 0; x <= w; x += 2) c.lineTo(x, h * 0.86 - (fbm(n, (x / h) * 1.4) - 0.5) * h * 0.36); c.lineTo(w, h); c.fillStyle = p.near; c.fill();
  },
  forest(c, w, h, s, p) {
    const r = rng(s); c.fillStyle = grad(c, 0, h, p.sky); c.fillRect(0, 0, w, h); glow(c, w * 0.6, h * 0.25, h * 0.9, p.sun, 0.8);
    for (let k = 0; k < 5; k++) {
      const t = k / 4, count = Math.round((w / h) * (30 - k * 5));
      for (let i = 0; i < count; i++) {
        const x = r() * w, tw = h * (0.006 + t * 0.03) * (0.6 + r() * 0.8), lean = (r() - 0.5) * h * 0.03;
        c.fillStyle = mix(p.far, p.near, t * 0.95); c.beginPath(); c.moveTo(x - tw / 2 + lean, 0); c.lineTo(x + tw / 2 + lean, 0); c.lineTo(x + tw * 0.75, h); c.lineTo(x - tw * 0.75, h); c.fill();
      }
      const g = c.createLinearGradient(0, h * 0.35, 0, h); g.addColorStop(0, 'transparent'); g.addColorStop(1, p.fog); c.globalAlpha = 0.55 - t * 0.35; c.fillStyle = g; c.fillRect(0, 0, w, h); c.globalAlpha = 1;
    }
  },
  coast(c, w, h, s, p) {
    const n1 = noise(s), n2 = noise(s + 9), im = c.createImageData(w, h), cols = p.bands.map(hex), a = 0.62;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x / h) * Math.cos(a) + (y / h) * Math.sin(a), v = -(x / h) * Math.sin(a) + (y / h) * Math.cos(a);
      let t = u / ((w / h) * Math.cos(a) + Math.sin(a)) + (fbm(n1, v * 2.2 + 9, 5) - 0.5) * 0.26;
      const d = t - 0.56; t += (fbm(n2, u * 9 + v * 5, 4) - 0.5) * 0.09;
      const q = Math.max(0, Math.min(0.999, t)) * (cols.length - 1), i = Math.floor(q), f = q - i, sm = f * f * (3 - 2 * f);
      const foam = Math.exp(-Math.pow((d + (fbm(n2, v * 26, 4) - 0.5) * 0.05) * 42, 2)) * 0.95 + Math.exp(-Math.pow((d + 0.09 + (fbm(n1, v * 18, 4) - 0.5) * 0.06) * 70, 2)) * 0.55;
      const o = (y * w + x) * 4; for (let k = 0; k < 3; k++) im.data[o + k] = (cols[i][k] * (1 - sm) + cols[i + 1][k] * sm) * (1 - Math.min(1, foam)) + 250 * Math.min(1, foam); im.data[o + 3] = 255;
    }
    c.putImageData(im, 0, 0);
  },
  facade(c, w, h, s, p) {
    const r = rng(s); c.fillStyle = grad(c, 0, h, p.sky); c.fillRect(0, 0, w, h);
    const cw = h * 0.17, ch = h * 0.23; c.save(); c.transform(1, -0.22, 0, 1, 0, h * 0.16);
    for (let x = -1; x < w / cw + 1; x++) for (let y = -2; y < 8; y++) {
      const X = x * cw, Y = y * ch; c.fillStyle = mix(p.far, p.near, 0.12 + r() * 0.08); c.fillRect(X, Y, cw + 1, ch + 1);
      c.fillStyle = grad(c, Y, Y + ch, [p.near, mix(p.near, p.sun, 0.25 + r() * 0.4)]); c.fillRect(X + cw * 0.2, Y + ch * 0.18, cw * 0.6, ch * 0.62);
      c.fillStyle = p.shade; c.globalAlpha = 0.5; c.fillRect(X + cw * 0.2, Y + ch * 0.18, cw * 0.6, ch * 0.09); c.fillRect(X + cw * 0.2, Y + ch * 0.18, cw * 0.07, ch * 0.62); c.globalAlpha = 0.9; c.fillStyle = p.far; c.fillRect(X + cw * 0.14, Y + ch * 0.8, cw * 0.72, ch * 0.05); c.globalAlpha = 1;
    }
    c.restore(); const g = c.createLinearGradient(0, 0, w, h); g.addColorStop(0, 'rgba(255,220,170,.28)'); g.addColorStop(1, 'rgba(20,20,50,.42)'); c.fillStyle = g; c.fillRect(0, 0, w, h);
  },
};
const P = {
  dawn: { sky: ['#3f5f93', '#d99a8d', '#ffd9a6'], sun: '#ffc07a', far: '#c99a9b', near: '#1b2436' },
  alp: { sky: ['#4a86bd', '#a9cde2', '#eef4f2'], sun: '#fff1d0', far: '#a8c2d1', near: '#16303a' },
  rust: { sky: ['#6d3b52', '#d96f4c', '#ffc37a'], sun: '#ffdf9e', far: '#c06d56', near: '#2a1622' },
  green: { sky: ['#86aeb0', '#cfdccb', '#f3efdc'], sun: '#fff6d6', far: '#a5bfa9', near: '#17301f' },
  sunset: { sky: ['#2c3a6b', '#b65c78', '#ffab6b'], sun: '#ffc476', cloud: '#ffd3b5', sea: ['#a0607a', '#1d2a52'] },
  noon: { sky: ['#2f7dbd', '#8cc3e2', '#e2f1f4'], sun: '#ffffff', cloud: '#ffffff', sea: ['#2b9bb0', '#0b4768'] },
  sand: { sky: ['#5f93bd', '#d9d6c6'], lit: '#e6a866', shade: '#7b3f2a' },
  city: { sky: ['#0a0d1c', '#1d1730', '#0b0a12'], lights: ['#ffb35c', '#ff7a4d', '#ffd98a', '#4fb6d9', '#e85d75'] },
  fair: { sky: ['#1a0f24', '#3b1838', '#130a16'], lights: ['#ff5d8f', '#ffc94d', '#58d6c9', '#a685ff', '#ff8b4d'] },
  night: { sky: ['#0a1130', '#1c2c5c', '#4a5080'], sun: '#b8a9d9', near: '#05070d' },
  wood: { sky: ['#dfe6cf', '#a9bea0', '#5b7459'], sun: '#fffbe0', far: '#a8bba0', near: '#14201a', fog: '#dfe7d6' },
  autumn: { sky: ['#f6e0b5', '#d99b56', '#7c4524'], sun: '#fff2c9', far: '#d3a368', near: '#2b1510', fog: '#f1cf97' },
  reef: { bands: ['#0a3f63', '#0e6f8e', '#22a7ae', '#7fdac9', '#ecdcb4', '#d9b985', '#a98055'] },
  lagoon: { bands: ['#0b5a6f', '#1794a0', '#5cc8bd', '#b9ead6', '#f2e6cb', '#cfae86', '#5e6b45'] },
  wall: { sky: ['#e9c39a', '#c98a63'], sun: '#f6c98e', far: '#e3b48a', near: '#4b5a6b', shade: '#2b2533' },
};
const PHOTOS = [
  ['blue-hole-at-dawn.jpg', 'ridges', 'dawn', 1.5, 11], ['reef-from-above.jpg', 'coast', 'reef', 1.33, 4], ['wadi-camp.jpg', 'stars', 'night', 0.72, 23], ['last-swim.mp4', 'sea', 'sunset', 1.78, 8, { v: '0:31' }],
  ['white-canyon-02.jpg', 'dunes', 'sand', 1.5, 7, { s: 1 }], ['lagoon-kites.jpg', 'coast', 'lagoon', 1.5, 31], ['st-catherine.jpg', 'ridges', 'rust', 0.8, 42], ['ras-abu-galum.jpg', 'sea', 'noon', 1.6, 15],
  ['harbour-lights.jpg', 'bokeh', 'city', 1.5, 3], ['mountain-road.jpg', 'ridges', 'alp', 1.9, 77, { s: 1 }], ['old-town-wall.jpg', 'facade', 'wall', 0.75, 5],
  ['palm-grove.jpg', 'forest', 'wood', 1.4, 9], ['night-market.mp4', 'bokeh', 'fair', 1.78, 14, { v: '1:07' }], ['white-canyon-05.jpg', 'dunes', 'sand', 0.8, 52], ['ferry-window.jpg', 'sea', 'noon', 1.5, 91],
  ['tamarisk.jpg', 'forest', 'autumn', 1.5, 20], ['ridge-walk.jpg', 'ridges', 'green', 1.5, 63], ['sandbar.jpg', 'coast', 'reef', 1.8, 71], ['milky-way.jpg', 'stars', 'night', 1.5, 36],
  ['evening-tide.jpg', 'sea', 'sunset', 0.8, 28], ['far-range.jpg', 'ridges', 'dawn', 1.7, 88], ['shutters.jpg', 'facade', 'wall', 1.4, 17], ['pines.jpg', 'forest', 'wood', 1.5, 44], ['low-dunes.jpg', 'dunes', 'sand', 1.7, 33],
].map(([name, scene, pal, ar, seed, o = {}]) => ({ name, scene, pal, ar, seed, ...o }));
function paint(p) {
  const L = 960, w = Math.round(p.ar >= 1 ? L : L * p.ar), h = Math.round(p.ar >= 1 ? L / p.ar : L), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const c = cv.getContext('2d', { willReadFrequently: true }); SCENES[p.scene](c, w, h, p.seed, P[p.pal]);
  const v = c.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, Math.hypot(w, h) * 0.58); v.addColorStop(0, 'transparent'); v.addColorStop(1, 'rgba(0,0,0,.26)'); c.fillStyle = v; c.fillRect(0, 0, w, h);
  const im = c.getImageData(0, 0, w, h), r = rng(p.seed + 99); for (let i = 0; i < im.data.length; i += 4) { const g = (r() - 0.5) * 15; im.data[i] += g; im.data[i + 1] += g; im.data[i + 2] += g; } c.putImageData(im, 0, 0);
  return cv.toDataURL('image/jpeg', 0.86);
}
