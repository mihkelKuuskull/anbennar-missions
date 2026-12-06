// UI: folder picking, lists, tree rendering, tooltips, details panel, export.
'use strict';

(() => {
  const $ = s => document.querySelector(s);
  const esc = s => Loc.esc(s);
  const CELL_W = 128, CELL_H = 150, HEAD_H = 52, PAD = 14;

  const state = {
    modFS: null, vanillaFS: null, loaded: false,
    tab: 'files', view: null, // { type: 'file'|'country', key }
    tagFilter: '', selected: null, cells: new Map(), seriesShown: [],
    opts: JSON.parse(localStorage.getItem('emv-opts') || '{}'),
  };

  // ---------- status ----------
  const status = t => { $('#status').textContent = t; };

  // ---------- folder picking ----------
  // ---- desktop app (Tauri): folder paths are remembered in localStorage ----
  const isApp = !!(window.__TAURI__ && window.__TAURI__.core);
  const appPaths = () => JSON.parse(localStorage.getItem('emv-paths') || '{}');
  function setAppFolder(kind, path) {
    setFolder(kind, path ? new TauriFS(path) : null);
    (kind === 'mod' ? $('#modName') : $('#vanillaName')).title = path || '';
    const p = appPaths(); p[kind] = path || ''; localStorage.setItem('emv-paths', JSON.stringify(p));
  }
  async function pick(kind) {
    if (isApp) {
      const cur = appPaths()[kind];
      const title = kind === 'mod' ? 'Pick the mod folder (contains missions and localisation)' : 'Pick your Europa Universalis IV install folder';
      const path = await TauriFS.invoke('pick_folder', { title, start: cur || null });
      if (path) { setAppFolder(kind, path); load(); }
      return;
    }
    if (window.showDirectoryPicker) {
      try {
        const h = await window.showDirectoryPicker({ id: 'emv-' + kind, mode: 'read' });
        setFolder(kind, new HandleFS(h));
        HandleStore.set(kind, h).catch(() => {});
      } catch (e) { if (e.name !== 'AbortError') alert(e.message); }
    } else {
      const inp = $('#dirInput');
      inp.onchange = () => { if (inp.files.length) setFolder(kind, new FileListFS([...inp.files])); inp.value = ''; };
      inp.click();
    }
  }
  function setFolder(kind, fs) {
    if (kind === 'mod') state.modFS = fs; else state.vanillaFS = fs;
    const el = kind === 'mod' ? $('#modName') : $('#vanillaName');
    el.textContent = fs ? fs.name : 'none';
    el.classList.toggle('set', !!fs);
    $('#btnLoad').disabled = !(state.modFS || state.vanillaFS);
  }
  async function reopen() {
    for (const kind of ['mod', 'vanilla']) {
      const h = await HandleStore.get(kind).catch(() => null);
      if (!h) continue;
      try {
        let p = await h.queryPermission({ mode: 'read' });
        if (p !== 'granted') p = await h.requestPermission({ mode: 'read' });
        if (p === 'granted') setFolder(kind, new HandleFS(h));
      } catch (e) { console.warn(e); }
    }
    $('#btnReopen').hidden = true;
    if (state.modFS || state.vanillaFS) load();
  }

  async function load() {
    $('#btnLoad').disabled = true;
    spriteURLs.clear();
    try {
      await Data.load(state.modFS, state.vanillaFS, status);
      state.loaded = true;
      $('#btnExport').disabled = false;
      const n = Data.missionFiles.reduce((a, f) => a + f.series.reduce((b, s) => b + s.missions.length, 0), 0);
      status(`${Data.missionFiles.length} mission files, ${n} missions, ${Loc.size.toLocaleString()} text keys · ${(Data.loadTime / 1000).toFixed(1)}s`);
      buildCountryIndex();
      renderList();
      const last = JSON.parse(localStorage.getItem('emv-view') || 'null');
      if (last) {
        if (last.type === 'file') { const f = Data.missionFiles.find(x => x.path === last.key); if (f) showFile(f); }
        else if (last.type === 'country' && countryIndex.has(last.key)) showCountry(last.key);
      }
    } catch (e) {
      console.error(e);
      status('Error: ' + e.message);
    }
    $('#btnLoad').disabled = false;
  }

  // ---------- sidebar lists ----------
  const countryIndex = new Map(); // tag -> series[]
  function buildCountryIndex() {
    countryIndex.clear();
    for (const f of Data.missionFiles) for (const s of f.series) for (const t of s.potentialTags) {
      if (!countryIndex.has(t)) countryIndex.set(t, []);
      countryIndex.get(t).push(s);
    }
  }
  const countryName = t => Loc.plain(Loc.raw(t) || t);
  const missionTitle = m => Loc.plain(Loc.raw(m.name + '_title') || Describe.humanize(m.name));
  const fileMissionCount = f => f.series.reduce((a, s) => a + s.missions.length, 0);

  function renderList() {
    const q = $('#search').value.trim().toLowerCase();
    const list = $('#list');
    let html = '';
    if (!state.loaded) { list.innerHTML = '<div class="listhead">Load a folder first</div>'; return; }
    if (state.tab === 'files') {
      const files = Data.missionFiles.filter(f => !q || f.name.toLowerCase().includes(q) || f.series.some(s => s.name.toLowerCase().includes(q) || s.potentialTags.some(t => t.toLowerCase() === q || countryName(t).toLowerCase().includes(q))));
      html += `<div class="listhead">Mission files (${files.length})</div>`;
      for (const f of files) {
        const tags = [...new Set(f.series.flatMap(s => s.potentialTags))].slice(0, 4).map(countryName).join(', ');
        html += `<div class="item${state.view && state.view.type === 'file' && state.view.key === f.path ? ' active' : ''}" data-file="${esc(f.path)}">
          <span class="n" title="${esc(f.path)}">${esc(f.name)}${f.error ? ' <span class="err">⚠</span>' : ''}<span class="sub">${esc(tags || (f.series.some(s => s.generic) ? 'generic' : ''))}</span></span>
          <span class="c">${fileMissionCount(f)}</span></div>`;
      }
    } else {
      const tags = [...countryIndex.keys()].map(t => ({ t, n: countryName(t) }))
        .filter(x => !q || x.t.toLowerCase().includes(q) || x.n.toLowerCase().includes(q))
        .sort((a, b) => a.n.localeCompare(b.n));
      html += `<div class="listhead">Countries with missions (${tags.length})</div>`;
      for (const { t, n } of tags) {
        const c = countryIndex.get(t).reduce((a, s) => a + s.missions.length, 0);
        html += `<div class="item${state.view && state.view.type === 'country' && state.view.key === t ? ' active' : ''}" data-tag="${esc(t)}">
          <span class="n">${esc(n)} <span class="dim">${esc(t)}</span></span><span class="c">${c}</span></div>`;
      }
    }
    // mission search results across everything
    if (q.length >= 3) {
      const hits = [];
      for (const m of Data.missionIndex.values()) {
        if (m.name.toLowerCase().includes(q) || missionTitle(m).toLowerCase().includes(q)) hits.push(m);
        if (hits.length >= 60) break;
      }
      if (hits.length) {
        html += `<div class="listhead">Missions (${hits.length}${hits.length >= 60 ? '+' : ''})</div>`;
        for (const m of hits) html += `<div class="item" data-mission="${esc(m.name)}"><span class="n">${esc(missionTitle(m))}<span class="sub">${esc(m.series.file.name)} › ${esc(m.series.name)}</span></span></div>`;
      }
    }
    list.innerHTML = html;
  }

  $('#list').addEventListener('click', e => {
    const it = e.target.closest('.item');
    if (!it) return;
    if (it.dataset.file) showFile(Data.missionFiles.find(f => f.path === it.dataset.file));
    else if (it.dataset.tag) showCountry(it.dataset.tag);
    else if (it.dataset.mission) jumpToMission(it.dataset.mission);
  });

  // ---------- views ----------
  function showFile(f) {
    state.view = { type: 'file', key: f.path };
    state.tagFilter = '';
    localStorage.setItem('emv-view', JSON.stringify(state.view));
    renderList();
    renderView();
  }
  function showCountry(tag) {
    state.view = { type: 'country', key: tag };
    localStorage.setItem('emv-view', JSON.stringify(state.view));
    renderList();
    renderView();
  }
  function jumpToMission(name) {
    const m = Data.missionIndex.get(name);
    if (!m) return;
    const f = m.series.file;
    if (!(state.view && state.view.type === 'file' && state.view.key === f.path) && !state.cells.has(name)) {
      state.view = { type: 'file', key: f.path };
      state.tagFilter = '';
      renderList();
      renderView();
    }
    if (state.tagFilter && !state.cells.has(name)) { state.tagFilter = ''; renderView(); }
    select(name, true);
  }

  function currentSeries() {
    if (!state.view) return [];
    if (state.view.type === 'country') return countryIndex.get(state.view.key) || [];
    const f = Data.missionFiles.find(x => x.path === state.view.key);
    if (!f) return [];
    let s = f.series;
    if (state.tagFilter) s = s.filter(x => !x.potentialTags.length || x.potentialTags.includes(state.tagFilter));
    return s;
  }

  function renderView() {
    const series = currentSeries();
    const head = $('#treeHeader');
    let h = '';
    if (state.view.type === 'file') {
      const f = Data.missionFiles.find(x => x.path === state.view.key);
      h += `<h2>${esc(f.name)}</h2><span class="dim">${esc(f.path)} · ${f.src}</span>`;
      const tags = [...new Set(f.series.flatMap(s => s.potentialTags))];
      if (tags.length > 1) {
        h += `<label class="dim">Country: <select id="tagFilter"><option value="">All series</option>${tags.map(t => `<option value="${esc(t)}"${t === state.tagFilter ? ' selected' : ''}>${esc(countryName(t))} (${esc(t)})</option>`).join('')}</select></label>`;
      }
      if (f.error) h += `<span class="err">Parse error: ${esc(f.error)}</span>`;
    } else {
      const t = state.view.key;
      h += `<span id="flag"></span><h2>${esc(countryName(t))}</h2><span class="dim">${esc(t)} · series from ${[...new Set(series.map(s => s.file.name))].map(esc).join(', ')}</span>`;
    }
    head.innerHTML = h;
    const tf = $('#tagFilter');
    if (tf) tf.onchange = () => { state.tagFilter = tf.value; renderView(); };
    if (state.view.type === 'country') {
      Data.texture(`gfx/flags/${state.view.key}.tga`).then(c => {
        const el = $('#flag');
        if (c && el) { const img = document.createElement('img'); img.src = c.toDataURL(); img.style.height = '28px'; el.appendChild(img); }
      });
    }
    renderTree(series);
  }

  // ---------- tree ----------
  const spriteURLs = new Map();
  function spriteURL(name, frame = 0) {
    const k = name + '#' + frame;
    if (!spriteURLs.has(k)) spriteURLs.set(k, Data.sprite(name, frame).then(c => c ? c.toDataURL() : null));
    return spriteURLs.get(k);
  }
  function iconSpriteName(icon) {
    if (!icon) return null;
    if (Data.sprites.has(icon)) return icon;
    if (Data.sprites.has('GFX_' + icon)) return 'GFX_' + icon;
    return null;
  }

  function layout(series) {
    const sorted = [...series].sort((a, b) => a.slot - b.slot);
    const cols = sorted.map((s, i) => ({ s, x: PAD + i * CELL_W }));
    const items = [];
    for (const c of cols) for (const m of c.s.missions) {
      items.push({ m, x: c.x + (CELL_W - 103) / 2, y: HEAD_H + (m.position - 1) * CELL_H + 10 });
    }
    const maxRow = Math.max(1, ...items.map(i => i.m.position));
    return { cols, items, w: PAD * 2 + cols.length * CELL_W, h: HEAD_H + maxRow * CELL_H + 20 };
  }

  function arrowPath(a, b) {
    // from bottom-centre of a to top-centre of b
    const x1 = a.x + 51.5, y1 = a.y + 123, x2 = b.x + 51.5, y2 = b.y;
    if (Math.abs(x1 - x2) < 1) return `M${x1},${y1} L${x2},${y2 - 6}`;
    const midY = y2 - 14;
    return `M${x1},${y1} L${x1},${midY} L${x2},${midY} L${x2},${y2 - 6}`;
  }

  function renderTree(series) {
    $('#welcome').hidden = true;
    const tree = $('#tree');
    tree.hidden = false;
    const L = layout(series);
    state.layout = L;
    state.seriesShown = series;
    state.cells.clear();
    const cells = $('#cells');
    let html = '';
    for (const c of L.cols) {
      const s = c.s;
      html += `<div class="colhead${s.generic ? ' generic' : ''}" data-series="${esc(s.name)}" style="left:${c.x}px;width:${CELL_W}px">${esc(Describe.humanize(s.name))}<span class="slot">slot ${s.slot}${s.generic ? ' · generic' : ''}${s.ai ? '' : ' · no AI'}</span></div>`;
    }
    for (const it of L.items) {
      const m = it.m;
      const ext = m.required.filter(r => !L.items.some(o => o.m.name === r)).length;
      html += `<div class="mission" data-m="${esc(m.name)}" style="left:${it.x}px;top:${it.y}px">
        <img class="icon" alt=""><img class="frame" alt=""><img class="trig" alt="" data-part="trigger"><img class="eff" alt="" data-part="effect">
        <div class="title">${esc(missionTitle(m))}</div>${ext ? `<span class="ext" title="Requires ${ext} mission(s) shown elsewhere">+${ext}</span>` : ''}</div>`;
    }
    cells.innerHTML = html;
    for (const it of L.items) state.cells.set(it.m.name, { ...it, el: cells.querySelector(`.mission[data-m="${CSS.escape(it.m.name)}"]`) });

    // arrows
    let paths = '';
    for (const it of L.items) for (const r of it.m.required) {
      const a = state.cells.get(r);
      if (a) paths += `<path data-from="${esc(r)}" data-to="${esc(it.m.name)}" d="${arrowPath(a, it)}"/>`;
    }
    const svg = $('#arrows');
    svg.setAttribute('width', L.w); svg.setAttribute('height', L.h);
    svg.innerHTML = `<defs><marker id="ah" markerWidth="8" markerHeight="8" refX="4" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#a08550" stroke="none"/></marker></defs>` + paths.replace(/<path /g, '<path marker-end="url(#ah)" ');
    tree.style.width = L.w + 'px'; tree.style.height = L.h + 'px';
    applyZoom();
    loadImages();
    if (state.selected && state.cells.has(state.selected)) select(state.selected); else { state.selected = null; $('#details').hidden = true; }
    highlightSearch();
  }

  async function loadImages() {
    const frame = await spriteURL('GFX_mission_icons_frame');
    const trig = await spriteURL('gfx_mission_trigger');
    const eff = await spriteURL('gfx_mission_effect', 0);
    const placeholder = iconSpriteName('mission_placeholder');
    for (const c of state.cells.values()) {
      const el = c.el;
      if (frame) el.querySelector('.frame').src = frame; else { el.classList.add('noframe'); el.querySelector('.frame').remove(); }
      if (trig) el.querySelector('.trig').src = trig; else el.querySelector('.trig').style.visibility = 'hidden';
      if (eff) el.querySelector('.eff').src = eff; else el.querySelector('.eff').style.visibility = 'hidden';
      const sn = iconSpriteName(c.m.icon) || placeholder;
      if (sn) spriteURL(sn).then(u => { if (u) el.querySelector('.icon').src = u; });
    }
  }

  function applyZoom() {
    const z = (+$('#zoom').value || 100) / 100;
    const tree = $('#tree');
    tree.style.transform = `scale(${z})`;
    if (state.layout) { tree.style.marginRight = (state.layout.w * (z - 1)) + 'px'; tree.style.marginBottom = (state.layout.h * (z - 1)) + 'px'; }
  }

  // ---------- selection & highlighting ----------
  function ancestors(name, acc = new Set()) {
    const m = Data.missionIndex.get(name);
    if (!m) return acc;
    for (const r of m.required) if (!acc.has(r)) { acc.add(r); ancestors(r, acc); }
    return acc;
  }
  function dependents(name) {
    const out = [];
    for (const m of Data.missionIndex.values()) if (m.required.includes(name)) out.push(m);
    return out;
  }
  function descendants(name, acc = new Set()) {
    for (const m of dependents(name)) if (!acc.has(m.name)) { acc.add(m.name); descendants(m.name, acc); }
    return acc;
  }
  function select(name, scroll) {
    state.selected = name;
    const anc = ancestors(name), des = descendants(name);
    for (const [n, c] of state.cells) {
      c.el.classList.toggle('selected', n === name);
      c.el.classList.toggle('anc', anc.has(n));
      c.el.classList.toggle('desc', des.has(n));
      c.el.classList.toggle('faded', n !== name && !anc.has(n) && !des.has(n));
    }
    for (const p of $('#arrows').querySelectorAll('path[data-from]')) {
      const f = p.dataset.from, t = p.dataset.to;
      const up = (t === name || anc.has(t)) && (anc.has(f));
      const down = (f === name || des.has(f)) && des.has(t);
      p.setAttribute('class', up ? 'hl-up' : down ? 'hl-down' : 'dim');
    }
    showDetails(name);
    if (scroll && state.cells.has(name)) state.cells.get(name).el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  }
  function clearSelection() {
    state.selected = null;
    for (const c of state.cells.values()) c.el.classList.remove('selected', 'anc', 'desc', 'faded');
    for (const p of $('#arrows').querySelectorAll('path')) p.removeAttribute('class');
    $('#details').hidden = true;
  }
  function highlightSearch() {
    const q = $('#search').value.trim().toLowerCase();
    for (const [n, c] of state.cells) c.el.classList.toggle('match', q.length >= 2 && (n.toLowerCase().includes(q) || missionTitle(c.m).toLowerCase().includes(q)));
  }

  // ---------- describing missions ----------
  const descOpts = () => ({ showHidden: !!state.opts.hidden, markScripted: !!state.opts.scripted });
  function describeSection(block, mode, scope) {
    if (!Array.isArray(block) || !block.length) return '<div class="dim">None</div>';
    return Describe.describe(block, mode, { ...descOpts(), scope }) || '<div class="dim">Nothing visible (only hidden script)</div>';
  }
  function missionDesc(m) {
    const d = Loc.raw(m.name + '_desc');
    return d ? Loc.format(d, { icon: Describe.icon }) : '';
  }
  function tooltipHTML(m, part) {
    let h = '';
    if (!part) {
      h += `<div class="tt-title">${Loc.format(Loc.raw(m.name + '_title') || Describe.humanize(m.name))}</div>`;
      const d = missionDesc(m);
      if (d) h += `<div class="tt-desc">${d}</div>`;
      const ext = m.required.filter(r => !state.cells.has(r));
      if (ext.length) h += `<div class="tt-sec">Also requires</div><div>${ext.map(r => `<span class="y">${Describe.missionTitle(r)}</span>`).join(', ')}</div>`;
    }
    if (!part || part === 'trigger') h += `<div class="tt-sec">Requirements</div>${describeSection(m.trigger, 'trigger', 'country')}`;
    if (!part || part === 'effect') h += `<div class="tt-sec">Rewards</div>${describeSection(m.effect, 'effect', 'country')}`;
    return h;
  }

  function hydrateIcons(root) {
    for (const el of root.querySelectorAll('.ticon[data-icon]')) {
      const name = el.dataset.icon;
      el.removeAttribute('data-icon');
      const cand = ['GFX_text_' + name, 'GFX_' + name, name].find(n => Data.sprites.has(n));
      if (!cand) { el.textContent = ''; continue; }
      spriteURL(cand).then(u => { if (u) el.innerHTML = `<img src="${u}" alt="${esc(name)}">`; });
    }
  }

  // ---------- tooltip ----------
  const tip = $('#tooltip');
  let tipFor = null;
  function showTip(html, ev) {
    tip.innerHTML = html;
    hydrateIcons(tip);
    tip.hidden = false;
    tip.classList.remove('clipped');
    placeTip(ev);
    requestAnimationFrame(() => tip.classList.toggle('clipped', tip.scrollHeight > tip.clientHeight + 2));
  }
  function placeTip(ev) {
    const pad = 16, w = tip.offsetWidth, h = tip.offsetHeight;
    let x = ev.clientX + pad, y = ev.clientY + pad;
    if (x + w > innerWidth - 8) x = ev.clientX - w - pad;
    if (x < 8) x = 8;
    if (y + h > innerHeight - 8) y = Math.max(8, innerHeight - h - 8);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  $('#cells').addEventListener('mouseover', e => {
    const el = e.target.closest('.mission');
    const head = e.target.closest('.colhead');
    if (head) {
      const s = state.seriesShown.find(x => x.name === head.dataset.series);
      if (s && tipFor !== head) {
        tipFor = head;
        showTip(`<div class="tt-title">${esc(Describe.humanize(s.name))}</div><div class="dim">${esc(s.file.name)} · slot ${s.slot}${s.generic ? ' · generic' : ''}${s.hasShield ? ' · country shield' : ''}</div><div class="tt-sec">Available if</div>${describeSection(s.potential, 'trigger', 'country')}`, e);
      }
      return;
    }
    if (!el) return;
    const part = e.target.dataset.part || null;
    const key = el.dataset.m + '|' + part;
    if (tipFor === key) return;
    tipFor = key;
    showTip(tooltipHTML(state.cells.get(el.dataset.m).m, part), e);
  });
  $('#cells').addEventListener('mousemove', e => { if (!tip.hidden) placeTip(e); });
  $('#cells').addEventListener('mouseout', e => {
    const to = e.relatedTarget;
    if (to && (to.closest && (to.closest('.mission') || to.closest('.colhead')))) return;
    tip.hidden = true; tipFor = null;
  });
  $('#cells').addEventListener('click', e => {
    const el = e.target.closest('.mission');
    if (el) { tip.hidden = true; tipFor = null; select(el.dataset.m); }
  });
  $('#treeScroll').addEventListener('click', e => { if (!e.target.closest('.mission') && !e.target.closest('.colhead')) clearSelection(); });

  // ---------- details panel ----------
  function showDetails(name) {
    const m = Data.missionIndex.get(name) || (state.cells.get(name) || {}).m;
    if (!m) return;
    const p = $('#details');
    p.hidden = false;
    const link = n => `<a data-goto="${esc(n)}">${Describe.missionTitle(n)}</a>`;
    const deps = dependents(m.name);
    let h = `<div class="head"><img id="detIcon" alt=""><div><div class="t">${Loc.format(Loc.raw(m.name + '_title') || Describe.humanize(m.name))}</div>
      <div class="meta">${esc(m.name)} · ${esc(m.series.name)} · slot ${m.series.slot}, row ${m.position}<br>${esc(m.series.file.path)}</div></div></div>`;
    const d = missionDesc(m);
    if (d) h += `<div class="tt-desc">${d}</div>`;
    h += `<h3>Requirements</h3>${describeSection(m.trigger, 'trigger', 'country')}`;
    if (state.opts.raw && m.trigger) h += `<pre>${esc(rawOf(m, 'trigger'))}</pre>`;
    h += `<h3>Rewards</h3>${describeSection(m.effect, 'effect', 'country')}`;
    if (state.opts.raw && m.effect) h += `<pre>${esc(rawOf(m, 'effect'))}</pre>`;
    h += `<h3>Required missions</h3><div class="links">${m.required.length ? m.required.map(link).join('') : '<span class="dim">None</span>'}</div>`;
    h += `<h3>Unlocks</h3><div class="links">${deps.length ? deps.map(x => link(x.name)).join('') : '<span class="dim">Nothing</span>'}</div>`;
    if (Array.isArray(m.highlight) && m.highlight.length) h += `<h3>Highlighted provinces</h3>${describeSection(m.highlight, 'trigger', 'province')}`;
    if (state.opts.raw) h += `<h3>Full script</h3><pre>${esc(m.name + ' = {' + m.raw + '}')}</pre>`;
    $('#detailsBody').innerHTML = h;
    hydrateIcons($('#detailsBody'));
    const sn = iconSpriteName(m.icon) || iconSpriteName('mission_placeholder');
    if (sn) spriteURL(sn).then(u => { const i = $('#detIcon'); if (u && i) i.src = u; });
  }
  function rawOf(m, key) {
    const re = new RegExp('\\b' + key + '\\s*=\\s*\\{');
    const i = m.raw.search(re);
    if (i < 0) return '';
    let depth = 0, j = m.raw.indexOf('{', i);
    const start = i;
    for (; j < m.raw.length; j++) { if (m.raw[j] === '{') depth++; else if (m.raw[j] === '}') { depth--; if (!depth) break; } }
    return m.raw.slice(start, j + 1).replace(/^\t+/gm, s => s.slice(2));
  }
  $('#detailsBody').addEventListener('click', e => { const a = e.target.closest('a[data-goto]'); if (a) jumpToMission(a.dataset.goto); });
  $('#closeDetails').onclick = clearSelection;

  // ---------- export ----------
  async function exportPNG() {
    if (!state.layout) return;
    const L = state.layout;
    const c = document.createElement('canvas');
    c.width = L.w; c.height = L.h;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, L.h);
    grd.addColorStop(0, '#2b2418'); grd.addColorStop(1, '#17140f');
    g.fillStyle = grd; g.fillRect(0, 0, L.w, L.h);
    g.strokeStyle = '#a08550'; g.lineWidth = 3;
    for (const p of $('#arrows').querySelectorAll('path[data-from]')) g.stroke(new Path2D(p.getAttribute('d')));
    g.textAlign = 'center';
    for (const col of L.cols) {
      g.fillStyle = '#d9b45a'; g.font = '12px Segoe UI, sans-serif';
      g.fillText(Describe.humanize(col.s.name).slice(0, 22), col.x + CELL_W / 2, 22);
    }
    const frame = await Data.sprite('GFX_mission_icons_frame');
    const trig = await Data.sprite('gfx_mission_trigger');
    const eff = await Data.sprite('gfx_mission_effect', 0);
    const ph = iconSpriteName('mission_placeholder');
    for (const it of L.items) {
      const sn = iconSpriteName(it.m.icon) || ph;
      const ic = sn ? await Data.sprite(sn) : null;
      if (ic) g.drawImage(ic, it.x + 22, it.y + 20, 59, 63);
      if (frame) g.drawImage(frame, it.x, it.y);
      if (trig) g.drawImage(trig, it.x, it.y + 7);
      if (eff) g.drawImage(eff, it.x + 70, it.y + 7);
      g.font = 'bold 11px Segoe UI, sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3;
      const lines = wrap(g, missionTitle(it.m), 92).slice(0, 3);
      const y0 = it.y + 103 - (lines.length - 1) * 6.5;
      lines.forEach((ln, i) => g.fillText(ln, it.x + 51.5, y0 + i * 13));
      g.shadowBlur = 0;
    }
    c.toBlob(b => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b);
      a.download = (state.view.type === 'file' ? state.view.key.split('/').pop().replace(/\.txt$/i, '') : state.view.key) + '_missions.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }
  function wrap(g, text, w) {
    const words = text.split(/\s+/), lines = [];
    let cur = '';
    for (const wd of words) {
      const t = cur ? cur + ' ' + wd : wd;
      if (g.measureText(t).width > w && cur) { lines.push(cur); cur = wd; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  // ---------- wiring ----------
  $('#btnMod').onclick = () => pick('mod');
  $('#btnVanilla').onclick = () => pick('vanilla');
  $('#btnLoad').onclick = load;
  $('#btnReopen').onclick = reopen;
  $('#btnExport').onclick = exportPNG;
  $('#zoom').oninput = applyZoom;
  let searchTimer;
  $('#search').oninput = () => { clearTimeout(searchTimer); searchTimer = setTimeout(() => { renderList(); highlightSearch(); }, 150); };
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('active', x === b));
    state.tab = b.dataset.tab;
    renderList();
  });
  for (const [id, key] of [['#optHidden', 'hidden'], ['#optRaw', 'raw'], ['#optScripted', 'scripted']]) {
    const el = $(id);
    el.checked = !!state.opts[key];
    el.onchange = () => {
      state.opts[key] = el.checked;
      localStorage.setItem('emv-opts', JSON.stringify(state.opts));
      if (state.selected) showDetails(state.selected);
    };
  }
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') clearSelection();
    if (e.key === '/' && document.activeElement !== $('#search')) { e.preventDefault(); $('#search').focus(); }
  });

  // remembered folders
  (async () => {
    const params = new URLSearchParams(location.search);
    if (params.get('mod') || params.get('vanilla')) { // dev/testing: load over http
      if (params.get('mod')) setFolder('mod', new HttpFS(params.get('mod'), 'mod (http)'));
      if (params.get('vanilla')) setFolder('vanilla', new HttpFS(params.get('vanilla'), 'vanilla (http)'));
      load();
      return;
    }
    // desktop app: restore remembered folders, find EU4 through Steam, then load
    if (isApp) {
      $('#welcomeFile').hidden = true;
      $('#btnLoad').title = 'Reload the data (e.g. after editing the mod)';
      const p = appPaths();
      for (const kind of ['mod', 'vanilla']) {
        if (p[kind] && await TauriFS.invoke('folder_exists', { path: p[kind] })) setAppFolder(kind, p[kind]);
      }
      if (!state.vanillaFS) {
        const eu4 = await TauriFS.invoke('detect_eu4').catch(() => null);
        if (eu4) setAppFolder('vanilla', eu4);
      }
      if (state.modFS || state.vanillaFS) load();
      return;
    }
    if (!window.showDirectoryPicker) return;
    const a = await HandleStore.get('mod').catch(() => null), b = await HandleStore.get('vanilla').catch(() => null);
    if (a || b) {
      $('#btnReopen').hidden = false;
      $('#btnReopen').textContent = `Reopen ${[a && a.name, b && b.name].filter(Boolean).join(' + ')}`;
    }
  })();
  renderList();

  window.EMV = { state, Data, Describe, select, showFile, showCountry };
})();
