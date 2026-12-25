/* The main window, working. ?theme=dark|light|black, ?bare hides the bar above it, ?states shows every state of a button. */
const q = new URLSearchParams(location.search), B = document.body;
const S = { theme: q.get('theme') || 'dark', size: 'Medium', sort: 'Date Taken', rev: false, slow: false, place: 'Dahab', layout: 'Rows' }, shut = new Set(['People', 'Archive']);
if (q.get('bare')) B.classList.add('bare');
if (q.get('states')) states(); else app();

function states() {
  B.className = 'board'; const L = ['At rest', 'Pointer over', 'Pressed', 'Keyboard focus', 'Cannot be pressed'], C = ['', 'hov', 'act', 'foc', ''];
  const line = (name, f, dis = 1) => `<small>${name}</small>${C.map((c, i) => (i === 4 ? (dis ? f(c, 'disabled') : '<span></span>') : f(c, ''))).join('')}`;
  B.innerHTML = THEMES.map(([k, t]) => `<section data-theme="${k}"><h3>${t}</h3><span></span>${L.map((l) => `<small>${l}</small>`).join('')}${line('Button', (c, x) => btn('e296', 'Medium', c, x))}${line('Add', (c, x) => btn('e3d4', 'Add Source…', `k-add ${c}`, x))}${line('Favourite', (c, x) => btn('e46a', 'Favourite', `k-fav ${c}`, x))}${line('Tag', (c, x) => btn('e478', 'Tag…', `k-tag ${c}`, x))}${line('Move', (c, x) => btn('e25e', 'Move to…', `k-move ${c}`, x))}${line('Delete', (c, x) => btn('e4a6', 'Delete', `k-del ${c}`, x))}${line('Own tag', (c) => tag('desert', c), 0)}${line('Folder’s tag', (c) => tag('sinai', `inh ${c}`), 0)}${line('Place', (c) => `<div style="width:180px">${row({ t: 'Lisbon' }, '', shut, c)}</div>`, 0)}</section>`).join('');
  document.fonts.ready.then(() => { B.dataset.ready = 1; });
}

function app() {
  B.innerHTML = '<div class="try"></div><div class="win"></div><div class="menu" role="menu"></div>';
  PHOTOS.forEach((p, i) => { p.src = `url(${paint(p)})`; p.fav = !!p.s; p.id = i; p.mb = (2.1 + ((p.seed * 37) % 70) / 10).toFixed(1); p.tags = [['desert', 'to print'], ['reef'], ['dawn', 'keepers', 'to print'], []][i % 4]; });
  let order = PHOTOS.map((p) => p.id), cur = 4; const on = new Set([6, 9]);
  $('.win').innerHTML = `<header class="bar"><span class="brand">${MARK}Filmstrip</span><label class="search">${G('e30c')}<input placeholder="Search" aria-label="Search"></label><div class="wb"><button id="gear" aria-label="Settings">${G('e270')}</button><button aria-label="Minimise">${G('e32a')}</button><button aria-label="Maximise">${G('e45e')}</button><button aria-label="Close">${G('e4f6')}</button></div></header>
  <div class="body"><nav class="nav"><div class="whole"><div class="head"><span class="lib">Library</span>${ib('e3d4', 'Add Source…', 'k-add')}${ib('ec24', 'Hide Navigation', '', 'data-fold="nonav"')}</div><div class="tree">${tree(S.place, shut)}</div><div class="foot">${G('e2a0')}<span class="num">41,236 files${BAR}312 GB</span></div></div><div class="rail">${ib('ec24', 'Show Navigation', '', 'data-fold="nonav"')}</div></nav>
  <main class="mid"><div class="head"><div class="crumbs"></div>${dd('e446', S.sort, 'sort')}${ib('e098', 'Reverse', '', 'id="rev"')}${dd('e296', S.size, 'size')}</div><div class="grid" role="grid"></div>
  <div class="selwrap"><div class="selbar"><div><b class="num"></b>${btn('e46a', 'Favourite', 'k-fav', 'id="favall"')}${btn('e478', 'Tag…', 'k-tag')}${btn('e25e', 'Move to…', 'k-move')}${btn('e4a6', 'Delete', 'k-del')}<span class="sp"></span>${ib('e4f6', 'Clear', '', 'id="clear"')}</div></div></div></main>
  <aside class="pane"><div class="whole"><div class="head">${ib('e062', 'Full Screen')}<button class="btn disc" id="disc" aria-expanded="true">${G('e136', 'c')}<span class="t num"></span></button>${ib('ec24', 'Hide Pane', 'flip', 'data-fold="nopane"')}</div><div class="more open"><div><dl class="det"></dl></div></div><div class="stage"></div><div class="acts">${ib('e46a', 'Favourite', 'favb', 'id="favb"')}${btn('e25e', 'Move to…', 'k-move')}<span class="sp"></span>${ib('e256', 'Show in Explorer')}${ib('e4a6', 'Delete', 'k-del')}${ib('e1fe', 'More', '', 'id="more"')}</div><div class="run">${ib('e138', 'Previous', 'step', 'data-step="-1"')}<div class="strip" role="listbox" aria-label="Filmstrip"></div>${ib('e13a', 'Next', 'step', 'data-step="1"')}</div></div><div class="rail">${ib('ec24', 'Show Pane', 'flip', 'data-fold="nopane"')}</div></aside></div>
  <div class="scrim"><section class="dlg" role="dialog" aria-label="Settings"><div class="side"><h2>Settings</h2>${[['Appearance', 'e32e'], ['Sources', 'e2a0'], ['Destination Keys', 'e2d8'], ['Tags', 'e478'], ['Backups', 'e1a0'], ['Trash', 'e4a6']].map((r) => row({ t: r[0], g: r[1] }, 'Appearance', shut, 'flat').replace('data-place', 'data-set')).join('')}</div><div class="set"><h2>Appearance</h2>${ib('e4f6', 'Close Settings', 'x')}<div class="sr"><span>Theme</span><div class="seg" role="radiogroup" style="--n:4"><i></i>${['System', 'Dark', 'Light', 'Black'].map((t) => `<button role="radio" data-theme-to="${t.toLowerCase()}">${t}</button>`).join('')}</div></div><div class="sr"><span>Interface Size</span>${dd('', '100%', 'zoom')}</div><div class="sr"><span>Grid Layout</span>${dd('', 'Rows', 'layout')}</div></div></section></div>`;
  $$('.flip .g').forEach((g) => { g.style.transform = 'scaleX(-1)'; });

  const els = new Map(PHOTOS.map((p) => { const d = document.createElement('div'); d.className = 'tile'; d.dataset.i = p.id; d.tabIndex = -1; d.setAttribute('role', 'gridcell'); d.setAttribute('aria-label', p.name); d.innerHTML = `<div class="im"></div><span class="ring"></span><button class="box" tabindex="-1" aria-label="Select ${p.name}">${G('e182')}</button><span class="star">${G('e46a', 'f')}</span>${p.v ? `<span class="len num">${G('e3d0', 'f')}${p.v}</span>` : ''}<span class="eye">${G('e220', 'f')}</span>`; $('.im', d).style.backgroundImage = p.src; return [p.id, d]; }));
  const strip = $('.strip'); let rowsNow = [];
  function layout() {
    const bd = $('.body'), W = $('.win').clientWidth - (bd.classList.contains('nonav') ? 58 : 250) - (bd.classList.contains('nopane') ? 58 : 338) - 24 - 14, H = { Small: 112, Medium: 158, Large: 230, 'Extra Large': 320 }[S.size], gap = 10, sq = S.layout === 'Squares';
    const rows = []; let r = [], a = 0; const ar = (i) => (sq ? 1 : PHOTOS[i].ar);
    order.forEach((i) => { r.push(i); a += ar(i); if ((W - gap * (r.length - 1)) / a <= H * 1.08) { rows.push([r, a]); r = []; a = 0; } }); if (r.length) rows.push([r, Math.max(a, (W - gap * (r.length - 1)) / H)]);
    rowsNow = rows.map((x) => x[0]); const f = document.activeElement?.dataset?.i;
    $('.grid').replaceChildren(...rows.map(([ids, s]) => { const h = (W - gap * (ids.length - 1)) / s, g = document.createElement('div'); g.className = 'gr'; g.style.height = `${h}px`; ids.forEach((i) => { els.get(i).style.width = `${ar(i) * h}px`; g.append(els.get(i)); }); return g; }));
    if (f != null) els.get(+f)?.focus({ preventScroll: true });
  }
  function marks() {
    els.forEach((d, i) => { d.classList.toggle('on', on.has(i)); d.classList.toggle('cur', i === cur); d.classList.toggle('fav', PHOTOS[i].fav); d.tabIndex = i === cur ? 0 : -1; $('.box', d).setAttribute('aria-pressed', on.has(i)); });
    $('.grid').classList.toggle('sel', on.size > 0); B.classList.toggle('has-sel', on.size > 0); if (on.size) $('.selbar b').textContent = `${on.size} selected`;
    const all = on.size && [...on].every((i) => PHOTOS[i].fav); $('#favall .g').className = `g ${all ? 'f' : ''}`;
    const fb = $('#favb'), p = PHOTOS[cur]; fb.setAttribute('aria-pressed', p.fav); $('.g', fb).className = `g ${p.fav ? 'f' : ''}`;
    $$('button', strip).forEach((b) => b.classList.toggle('cur', +b.dataset.i === cur)); const at = order.indexOf(cur); $('[data-step="-1"]').disabled = at <= 0; $('[data-step="1"]').disabled = at >= order.length - 1;
  }
  function fit() { const st = $('.stage'), s = st.lastElementChild; if (!s) return; const w = st.clientWidth - 24, h = st.clientHeight - 24, a = PHOTOS[cur].ar, k = Math.min(w, h * a); s.style.width = `${k}px`; s.style.height = `${k / a}px`; }
  function pane(glide) {
    const p = PHOTOS[cur], st = $('.stage'); $$('.shot', st).slice(0, -1).forEach((x) => x.remove()); const old = st.lastElementChild; if (old) { old.classList.add('old'); old.addEventListener('animationend', () => old.remove(), { once: true }); }
    const s = document.createElement('div'); s.className = 'shot'; s.style.backgroundImage = p.src; st.append(s); fit();
    $('#disc .t').innerHTML = `${p.ar >= 1 ? `4000 × ${Math.round(4000 / p.ar)}` : `${Math.round(4000 * p.ar)} × 4000`}${BAR}${p.mb} MB`;
    $('.det').innerHTML = `<dt>Where</dt><dd>Pictures › Trips › Dahab</dd><dt>Taken</dt><dd class="num">12 Jun 2026, 10:33</dd><dt>Labels</dt><dd>${lab('Location', 'Dahab')}</dd><dt>Tags</dt><dd>${p.tags.map((t) => tag(t)).join('')}${tag('dahab', 'inh')}${tag('sinai', 'inh').replace(/<i.*?<\/i>/, '')}${addPill('Add Tag…')}</dd><dt>Name</dt><dd><span class="t">${p.name}</span></dd>`;
    const b = $(`button[data-i="${cur}"]`, strip); if (b) strip.scrollTo({ left: b.offsetLeft - (strip.clientWidth - 74) / 2, behavior: glide && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'instant' });
  }
  const drawStrip = () => { strip.innerHTML = order.map((i) => `<button data-i="${i}" tabindex="-1" aria-label="${PHOTOS[i].name}"><div class="im" style="background-image:${PHOTOS[i].src}"></div><span class="ring"></span></button>`).join(''); };
  function show(i, keys) { if (i === cur) return; B.classList.toggle('keys', !!keys); cur = i; marks(); pane(!keys); if (keys) { els.get(i).focus({ preventScroll: true }); els.get(i).scrollIntoView({ block: 'nearest' }); } }
  function reorder() { const by = { 'Date Taken': (a, b) => a - b, 'Date Added': (a, b) => PHOTOS[a].seed - PHOTOS[b].seed, Size: (a, b) => PHOTOS[b].mb - PHOTOS[a].mb }[S.sort]; order = PHOTOS.map((p) => p.id).sort(by); if (S.rev) order.reverse(); drawStrip(); layout(); marks(); pane(); }

  /* Places */
  function place(t) {
    const p = placeOf(t); S.place = t; $$('[data-place]').forEach((x) => x.classList.toggle('cur', x.dataset.place === t));
    $('.crumbs').innerHTML = `${(p.up || []).map((u) => `<button data-place-to="${u}">${u}</button>${G('e13a')}`).join('')}<h1>${t}</h1><span class="sum num">${p.off ? 'offline' : p.wait ? `${num(p.wait)} waiting` : p.dirs ? `${num(p.here)} here${BAR}${num(p.files)} in all` : files(p.files)}</span>`;
  }
  function about(p) {
    const here = [p.dirs && `${num(p.dirs)} ${p.dirs === 1 ? 'folder' : 'folders'}`, p.here && files(p.here)].filter(Boolean).join(BAR);
    return `<div class="about"><b>${G(p.g || (p.src ? 'e2a0' : 'e24a'), 'f')}<span class="t">${p.t}</span>${p.src ? '<small>Source</small>' : ''}</b><p class="num">${p.off ? 'Offline, last seen with:<br>' : ''}${p.dirs ? `${here}<br>${files(p.files)} in all${BAR}${p.gb}` : `${p.wait ? `${num(p.wait)} waiting` : files(p.files)}${BAR}${p.gb}`}</p></div>`;
  }
  const placeMenu = (p) => (p.t === 'Trash' ? [{ g: 'e4a6', t: 'Empty Trash…', k: 'del' }] : p.wait ? [{ g: 'e3d4', t: 'Add Sorting Source…', k: 'add' }, { g: 'e036', t: 'Refresh' }] : [{ g: 'ec24', t: 'Show in Pane' }, { g: 'e30c', t: p.src ? 'Search in Source' : 'Search in Folder' }, { g: 'e256', t: 'Show in Explorer', off: p.off }, 0, { g: 'e258', t: 'New Subfolder', k: 'add', off: p.off }, { g: 'e46a', t: 'Favourite', k: 'fav' }, { g: 'e958', t: 'Export…', off: p.off }, 0, { g: 'eb0a', t: 'Rename', key: 'F2', off: p.off }, ...(p.src ? [0, { g: 'e32c', t: 'Remove Source' }] : [{ g: 'e25e', t: 'Move to…', k: 'move' }, { g: 'e4a6', t: 'Delete', k: 'del' }])]);

  /* Menus */
  const menu = $('.menu'); let from = null;
  function open(items, at, opener, head = '') {
    close(); from = opener || null; from?.setAttribute('aria-expanded', 'true');
    menu.innerHTML = head + items.map((m, i) => (m ? `<button class="mi" role="menuitem" data-m="${i}" style="${m.k ? `--k:var(--${m.k}i)` : ''}" ${m.off ? 'disabled' : ''}>${m.g ? G(m.g) : ''}${m.t}${m.key ? `<kbd>${m.key}</kbd>` : ''}${m.on ? `<kbd>${G('e182')}</kbd>` : ''}</button>` : '<div class="rule"></div>')).join(''); menu.items = items;
    const w = menu.offsetWidth, h = menu.offsetHeight, x = Math.max(8, Math.min(at.x, innerWidth - w - 12)), y = at.y + h > innerHeight - 10 ? Math.max(8, (at.top ?? at.y) - h - 6) : at.y;
    menu.style.cssText = `left:${x}px;top:${y}px;transform-origin:${at.x - x}px ${y < at.y ? h : 0}px`; menu.classList.add('open');
  }
  function close(back) { if (!menu.classList.contains('open')) return; menu.classList.remove('open'); from?.setAttribute('aria-expanded', 'false'); if (back) (from || els.get(cur)).focus(); from = null; }
  const under = (b) => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.bottom + 6, top: r.top }; };
  const pick = (b, list, now, fn) => open(list.map((t) => ({ t, on: t === now, fn: () => { $('span', b).textContent = t; fn(t); } })), under(b), b);
  const fileMenu = () => [{ g: 'e062', t: 'Full Screen' }, { g: 'e46a', t: PHOTOS[cur].fav ? 'Remove Favourite' : 'Favourite', k: 'fav', fn: () => fav([cur]) }, { g: 'e25e', t: 'Move to…', k: 'move' }, 0, { g: 'e256', t: 'Show in Explorer' }, { g: 'e1ca', t: 'Copy', key: 'Ctrl+C' }, { g: 'e1ca', t: 'Copy as Path', key: 'Ctrl+Shift+C' }, { g: 'e5de', t: 'Open with Default App' }, 0, { g: 'eb0a', t: 'Rename', key: 'F2' }, { g: 'e4a6', t: 'Delete', key: 'Del', k: 'del' }];
  function fav(ids) { const to = !ids.every((i) => PHOTOS[i].fav); ids.forEach((i) => { PHOTOS[i].fav = to; }); marks(); if (ids.includes(cur) && to) { const b = $('#favb'); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } }

  /* Themes */
  function theme(t, soft) {
    const set = () => { S.theme = t; B.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme:light)').matches ? 'light' : 'dark') : t; $('.seg').style.setProperty('--at', ['system', 'dark', 'light', 'black'].indexOf(t)); $$('[data-theme-to]').forEach((b) => { b.setAttribute('aria-checked', b.dataset.themeTo === t); if (b.closest('.try')) b.setAttribute('aria-pressed', b.dataset.themeTo === t); }); };
    if (soft && document.startViewTransition && !matchMedia('(prefers-reduced-motion:reduce)').matches) document.startViewTransition(set).finished.catch(() => {}); else set();
  }
  $('.try').innerHTML = `<div>${THEMES.map(([k, t]) => `<button data-theme-to="${k}">${t}</button>`).join('')}</div><div><button id="slow" aria-pressed="false">Slow Motion</button></div>`;

  document.addEventListener('click', (e) => {
    const c = (s) => e.target.closest(s); let b;
    if ((b = c('.mi'))) { const m = menu.items[+b.dataset.m]; close(true); return m.fn?.(); }
    if (menu.classList.contains('open')) { const same = from && from.contains(e.target); close(); if (same) return; }
    if ((b = c('[data-theme-to]'))) return theme(b.dataset.themeTo, true);
    if ((b = c('#slow'))) { S.slow = !S.slow; b.setAttribute('aria-pressed', S.slow); return document.documentElement.style.setProperty('--slow', S.slow ? 5 : 1); }
    if (c('#gear')) { $('.scrim').classList.add('open'); return $('.x').focus(); }
    if (c('.x') || e.target.classList.contains('scrim')) return $('.scrim').classList.remove('open');
    if ((b = c('[data-fold]'))) { const k = b.dataset.fold; $('.body').classList.toggle(k); layout(); return $$(`[data-fold=${k}]`).find((x) => x !== b).focus({ focusVisible: false }); }
    if ((b = c('[data-place-to]'))) return place(b.dataset.placeTo);
    if (c('.tog')) { const t = c('[data-place]').dataset.place; shut.has(t) ? shut.delete(t) : shut.add(t); $('.tree').innerHTML = tree(S.place, shut); return; }
    if ((b = c('[data-place]'))) return place(b.dataset.place);
    if ((b = c('[data-step]'))) return show(order[order.indexOf(cur) + +b.dataset.step]);
    if ((b = c('#disc'))) { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); return $('.more').classList.toggle('open', o); }
    if ((b = c('#sort'))) return pick(b, ['Date Taken', 'Date Added', 'Size'], S.sort, (t) => { S.sort = t; reorder(); });
    if ((b = c('#size'))) return pick(b, ['Small', 'Medium', 'Large', 'Extra Large'], S.size, (t) => { S.size = t; layout(); });
    if ((b = c('#layout'))) return pick(b, ['Rows', 'Squares'], S.layout, (t) => { S.layout = t; layout(); });
    if ((b = c('#zoom'))) return pick(b, ['100%'], '100%', () => {});
    if (c('#rev')) { S.rev = !S.rev; return reorder(); }
    if (c('#clear')) { on.clear(); return marks(); }
    if (c('#favall')) return fav([...on]);
    if (c('#favb')) return fav([cur]);
    if ((b = c('#more'))) return open(fileMenu(), under(b), b);
    if ((b = c('[data-i]'))) { const i = +b.dataset.i; if (c('.box') || e.ctrlKey) { on.has(i) ? on.delete(i) : on.add(i); return marks(); } show(i); els.get(i).focus({ preventScroll: true }); }
  });
  document.addEventListener('contextmenu', (e) => { e.preventDefault(); const pl = e.target.closest('[data-place]'); if (pl) { const p = placeOf(pl.dataset.place), r = pl.getBoundingClientRect(); return open(placeMenu(p), e.button === 2 ? { x: e.clientX, y: e.clientY } : { x: r.left + 24, y: r.bottom + 4, top: r.top }, pl, about(p)); }
    const t = e.target.closest('[data-i]'); if (!t) return close(); show(+t.dataset.i); open(fileMenu(), { x: e.clientX, y: e.clientY }); });
  document.addEventListener('keydown', (e) => {
    if (menu.classList.contains('open')) { const m = $$('.mi:not(:disabled)', menu), k = m.indexOf(document.activeElement); if (e.key === 'Escape') { e.preventDefault(); return close(true); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); return m[(k + (e.key === 'ArrowDown' ? 1 : k < 0 ? 0 : -1) + m.length) % m.length].focus(); } return; }
    if (e.key === 'Escape') { if ($('.scrim').classList.contains('open')) { $('.scrim').classList.remove('open'); return $('#gear').focus(); } if (on.size) { on.clear(); marks(); } return; }
    const el = document.activeElement; if ($('.scrim').classList.contains('open') || el?.closest('input,.seg') || (e.key === ' ' && !el?.classList.contains('tile'))) return;
    const at = order.indexOf(cur), r = rowsNow.findIndex((x) => x.includes(cur)); let to;
    if (e.key === 'ArrowRight') to = order[at + 1]; else if (e.key === 'ArrowLeft') to = order[at - 1];
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { const n = rowsNow[r + (e.key === 'ArrowDown' ? 1 : -1)]; if (n) { const me = els.get(cur), mid = me.offsetLeft + me.offsetWidth / 2; to = n.reduce((a, i) => (Math.abs(els.get(i).offsetLeft + els.get(i).offsetWidth / 2 - mid) < Math.abs(els.get(a).offsetLeft + els.get(a).offsetWidth / 2 - mid) ? i : a)); } }
    else if (e.key === ' ') { e.preventDefault(); on.has(cur) ? on.delete(cur) : on.add(cur); return marks(); } else return;
    e.preventDefault(); if (to != null) show(to, true);
  });
  addEventListener('resize', () => { layout(); close(); }); new ResizeObserver(fit).observe($('.stage'));
  strip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollLeft += e.deltaY; } }, { passive: false });
  B.classList.add('still'); theme(S.theme); place(S.place); drawStrip(); layout(); marks();
  document.fonts.ready.then(() => { layout(); pane(); requestAnimationFrame(() => requestAnimationFrame(() => { B.classList.remove('still'); B.dataset.ready = 1; })); });
}
