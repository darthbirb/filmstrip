/* What window.html and surfaces.html both draw with. */
const G = (c, k = '') => `<i class="g ${k}">&#x${c};</i>`, $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const BAR = '<i class="vl"></i>', num = (n) => n.toLocaleString('en-US'), files = (n) => `${num(n)} ${n === 1 ? 'file' : 'files'}`;
const ib = (g, l, c = '', x = '') => `<button class="ib ${c}" aria-label="${l}" title="${l}" ${x}>${G(g)}</button>`;
const btn = (g, l, c = '', x = '') => `<button class="btn ${c}" ${x}>${g ? G(g) : ''}${l}</button>`;
const dd = (g, l, id = '', x = '') => `<button class="btn" id="${id}" aria-haspopup="menu" aria-expanded="false" ${x}>${g ? G(g) : ''}<span>${l}</span>${G('e136', 'c')}</button>`;
const tag = (t, c = '', x = '') => `<button class="pill ${c}" title="Search for ${t}" ${x}>${c === 'inh' ? G('e25a') : ''}${t}</button>`;
const lab = (k, v) => `<button class="pill lab" title="Search for ${k}: ${v}"><i>${k}</i><b>${v}</b></button>`;
const addPill = (t) => `<button class="pill new">${G('e3d4')}${t}</button>`;
const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['black', 'Black']];
const MARK = `<svg viewBox="0 0 100 100"><rect y="10" width="100" height="80" rx="6" fill="#0D0D0D"/>${['#E3D84A', '#3FB8C5', '#0C7C59', '#A8478F', '#D72638'].map((c, i) => `<rect x="${4 + i * 19}" y="26" width="16" height="48" fill="${c}"/><rect x="${8 + i * 19}" y="14" width="8" height="8" rx="2" fill="#8D8A85"/><rect x="${8 + i * 19}" y="78" width="8" height="8" rx="2" fill="#8D8A85"/>`).join('')}</svg>`;

/* `here` counts the files straight in a folder, `files` everything under it, `dirs` the folders straight in it. */
const PLACES = [
  { t: 'Sorting Box', g: 'e4aa', wait: 128, files: 128, gb: '1.1 GB' }, { t: 'Trash', g: 'e4a6', files: 12, gb: '48 MB' },
  { t: 'Pictures', src: 1, here: 41, files: 36410, gb: '277 GB', dirs: 3 },
  { t: 'People', up: ['Pictures'], here: 0, files: 9204, gb: '71 GB', dirs: 2 }, { t: 'Family', up: ['Pictures', 'People'], files: 5120, gb: '40 GB' }, { t: 'Friends', up: ['Pictures', 'People'], files: 4084, gb: '31 GB' },
  { t: 'Trips', up: ['Pictures'], here: 0, files: 2276, gb: '18.7 GB', dirs: 4 }, { t: 'Alexandria', up: ['Pictures', 'Trips'], files: 612, gb: '5.1 GB' }, { t: 'Dahab', up: ['Pictures', 'Trips'], files: 384, gb: '2.9 GB' }, { t: 'Lisbon', up: ['Pictures', 'Trips'], files: 1047, gb: '8.8 GB' }, { t: 'Siwa', up: ['Pictures', 'Trips'], files: 233, gb: '1.9 GB' },
  { t: 'Wallpapers', up: ['Pictures'], files: 24889, gb: '187 GB' },
  { t: 'Phone Backup', src: 1, here: 210, files: 4826, gb: '35 GB', dirs: 3 }, { t: '2025', up: ['Phone Backup'], files: 2980, gb: '22 GB' }, { t: '2026', up: ['Phone Backup'], files: 1240, gb: '9.6 GB' }, { t: 'WhatsApp', up: ['Phone Backup'], files: 396, gb: '2.1 GB' },
  { t: 'Archive', src: 1, here: 0, files: 12480, gb: '96 GB', dirs: 1, off: 1 }, { t: 'Travel', up: ['Archive'], files: 12480, gb: '96 GB', off: 1 },
];
const placeOf = (t) => PLACES.find((p) => p.t === t);
const kidsOf = (t) => PLACES.filter((p) => p.up?.at(-1) === t);

/** One row of navigation. Its indent counts from its source, which is a heading and takes none. */
function row(p, cur, shut = new Set(), c = '') {
  const kids = kidsOf(p.t).length, open = kids && !shut.has(p.t);
  return `<button class="row ${p.src ? 'srcrow' : ''} ${p.off ? 'off' : ''} ${p.t === cur ? 'cur' : ''} ${c}" style="--d:${Math.max(0, (p.up?.length || 0) - 1)}" data-place="${p.t}">${kids ? `<span class="tog">${G('e13a', `tw ${open ? 'o' : ''}`)}</span>` : G('20', 'tw')}<span class="ic">${G(p.g || (p.src ? 'e2a0' : open ? 'e256' : 'e24a'), 'f')}</span><span class="t">${p.t}</span>${p.off && p.src ? '<span class="n">offline</span>' : p.wait ? `<span class="n num" title="${num(p.wait)} files to sort">${num(p.wait)}</span>` : ''}</button>`;
}

/** Navigation's list: the app's own places, then each source as a heading that stays while its folders scroll. */
function tree(cur, shut, own = PLACES.slice(0, 2), sources = PLACES.filter((p) => p.src)) {
  const under = (t) => (shut.has(t) ? '' : kidsOf(t).map((k) => row(k, cur, shut) + under(k.t)).join(''));
  return `<div class="own">${own.map((p) => row(p, cur, shut)).join('')}</div>${sources.map((s) => { const inside = under(s.t); return `<div class="src">${row(s, cur, shut)}${inside ? `<div class="kids">${inside}</div>` : ''}</div>`; }).join('')}`;
}
