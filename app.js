import { Pane, preload } from './pane.js';
import { openReport, openHelp, openPhone } from './panels.js';

const $ = s => document.querySelector(s);
const ICONS = {
  scroll: '<path d="M12 3v18M7 8l5-5 5 5M7 16l5 5 5-5"/>',
  contrast: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5v17A8.5 8.5 0 0 0 12 3.5z" fill="currentColor"/>',
  pan: '<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8M10.5 7.5v6M7.5 10.5h6"/>',
  locate: '<circle cx="12" cy="12" r="3"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  measure: '<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>',
  invert: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 20L20 4v16z" fill="currentColor"/>',
  lines: '<path d="M3 8h18M3 16h18" stroke-dasharray="3 3"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4"/>',
  play: '<path d="M7 5l12 7-12 7z" fill="currentColor"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
};
const TOOLS = [
  ['scroll', 'Scroll', 'Drag up/down to move through slices (S)'],
  ['contrast', 'Contrast', 'Drag: left/right = contrast, up/down = brightness (C)'],
  ['pan', 'Move', 'Drag to move the image (P)'],
  ['zoom', 'Zoom', 'Drag up/down to zoom (Z)'],
  ['locate', 'Locate', 'Tap a spot: the other views jump to that same spot (L)'],
  ['measure', 'Measure', 'Drag to measure a distance in millimetres (M)'],
];

const app = {
  manifest: null, panes: [], activePane: null, tool: 'scroll', crosshair: null, showRefLines: true, layout: 3, playTimer: 0,

  async init() {
    this.manifest = await (await fetch('data/manifest.json', { cache: 'no-cache' })).json();
    const st = this.manifest.study;
    const date = st.date ? new Date(st.date + 'T12:00:00').toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
    $('#studyTitle').textContent = `${st.laterality} ${st.bodyPart.toLowerCase()} MRI`;
    $('#studySub').textContent = [date, st.description].filter(Boolean).join(' · ');
    document.title = `${st.laterality} ${st.bodyPart} MRI`;

    this.buildSeriesList();
    this.buildToolbar();
    const tpl = $('#paneTpl');
    for (let i = 0; i < 3; i++) {
      const el = tpl.content.firstElementChild.cloneNode(true);
      $('#grid').appendChild(el);
      this.panes.push(new Pane(el, this));
    }
    // Default views: side view (T1), cross-section (PD), front view (PD)
    const byDesc = d => this.manifest.series.find(s => s.description.toUpperCase() === d);
    const main = this.manifest.series.filter(s => !s.localizer);
    const defaults = [byDesc('T1 SAG TSE'), byDesc('PD AX'), byDesc('PD COR TSE')].map((s, i) => s || main[i] || main[0]);
    this.panes.forEach((p, i) => p.setSeries(defaults[i]));
    this.setActive(this.panes[0]);

    const saved = +localStorage.getItem('mri.layout');
    this.setLayout(saved || (innerWidth <= 760 ? 1 : 3));
    document.querySelectorAll('#layoutSeg button').forEach(b => b.onclick = () => this.setLayout(+b.dataset.layout));
    $('#btnSeries').onclick = () => document.body.classList.toggle('side-open');
    $('#btnCloseSide').onclick = $('#scrim').onclick = () => document.body.classList.remove('side-open');
    $('#btnReport').onclick = () => openReport(this.manifest);
    $('#btnHelp').onclick = () => openHelp();
    $('#btnPhone').onclick = () => openPhone();
    $('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('.close')) $('#modal').hidden = true; });
    addEventListener('keydown', e => this.onKey(e));
    // Warm the cache for every series in the background
    setTimeout(() => main.forEach(s => preload(s, Math.floor(s.count / 2))), 1500);
    if (!localStorage.getItem('mri.seenHelp')) { localStorage.setItem('mri.seenHelp', '1'); openHelp(); }
  },

  buildSeriesList() {
    const list = $('#seriesList');
    const groups = [['Axial', 'Cross-sections'], ['Sagittal', 'Side views'], ['Coronal', 'Front views'], [null, 'Scout / positioning']];
    for (const [plane, label] of groups) {
      const items = this.manifest.series.filter(s => plane ? (!s.localizer && s.plane === plane) : (s.localizer || !s.plane));
      if (!items.length) continue;
      list.insertAdjacentHTML('beforeend', `<div class="group-h">${label}${plane ? ` <span style="opacity:.6">(${plane.toLowerCase()})</span>` : ''}</div>`);
      for (const s of items) {
        const b = document.createElement('button');
        b.className = 'card'; b.dataset.sid = s.id;
        b.innerHTML = `<img loading="lazy" alt="" src="data/${s.id}/${String(Math.floor(s.count / 2)).padStart(3, '0')}.png">
          <div><div class="t">${s.title}</div><div class="d">${s.description} · ${s.count} slices</div><div class="a">${s.about}</div></div>`;
        b.onclick = () => { this.activePane.setSeries(s); this.markSeries(); document.body.classList.remove('side-open'); };
        list.appendChild(b);
      }
    }
  },

  markSeries() {
    const sid = this.activePane?.s?.id;
    document.querySelectorAll('.card').forEach(c => c.classList.toggle('on', c.dataset.sid === sid));
  },

  buildToolbar() {
    const tb = $('#toolbar');
    const btn = (id, label, title, cls = 'tool') =>
      `<button class="${cls}" data-id="${id}" title="${title}"><svg viewBox="0 0 24 24">${ICONS[id]}</svg>${label}</button>`;
    tb.innerHTML = TOOLS.map(t => btn(...t)).join('') + '<div class="tsep"></div>' +
      btn('invert', 'Invert', 'Swap black and white (I)', 'tool toggle') +
      btn('lines', 'Lines', 'Show where the selected slice cuts through the other views', 'tool toggle on') +
      btn('play', 'Play', 'Play through slices like a movie (Space)', 'tool toggle') +
      btn('reset', 'Reset', 'Reset zoom, contrast and measurements (R)');
    tb.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      const id = b.dataset.id;
      if (TOOLS.some(t => t[0] === id)) return this.setTool(id);
      if (id === 'invert') { const p = this.activePane; p.invert = !p.invert; p.render(); this.syncToggles(); }
      if (id === 'lines') { this.showRefLines = !this.showRefLines; this.renderAll(); this.syncToggles(); }
      if (id === 'play') this.togglePlay();
      if (id === 'reset') { const p = this.activePane; p.resetView(); p.invert = false; p.clearRulers(); this.crosshair = null; this.renderAll(); this.syncToggles(); }
    });
    this.setTool('scroll');
  },

  setTool(t) {
    this.tool = t;
    document.querySelectorAll('#toolbar .tool').forEach(b => { if (TOOLS.some(x => x[0] === b.dataset.id)) b.classList.toggle('on', b.dataset.id === t); });
    if (t !== 'locate' && this.crosshair) { this.crosshair = null; this.renderAll(); }
  },

  syncToggles() {
    const q = id => document.querySelector(`#toolbar [data-id=${id}]`);
    q('invert').classList.toggle('on', !!this.activePane?.invert);
    q('lines').classList.toggle('on', this.showRefLines);
    q('play').classList.toggle('on', !!this.playTimer);
    q('play').innerHTML = `<svg viewBox="0 0 24 24">${ICONS[this.playTimer ? 'pause' : 'play']}</svg>${this.playTimer ? 'Pause' : 'Play'}`;
  },

  togglePlay() {
    if (this.playTimer) { clearInterval(this.playTimer); this.playTimer = 0; }
    else this.playTimer = setInterval(() => { const p = this.activePane; p.setIndex(p.idx >= p.s.count - 1 ? 0 : p.idx + 1); }, 110);
    this.syncToggles();
  },

  setLayout(n) {
    this.layout = n; localStorage.setItem('mri.layout', n);
    $('#grid').className = `l${n}`;
    this.panes.forEach((p, i) => p.el.classList.toggle('hidden', i >= n));
    document.querySelectorAll('#layoutSeg button').forEach(b => b.classList.toggle('on', +b.dataset.layout === n));
    if (this.panes.indexOf(this.activePane) >= n) this.setActive(this.panes[0]);
    requestAnimationFrame(() => this.panes.forEach(p => p.resize()));
  },

  setActive(p) {
    if (this.activePane === p) return;
    this.activePane = p;
    this.panes.forEach(x => x.el.classList.toggle('active', x === p));
    this.markSeries(); this.syncToggles(); this.renderAll();
  },

  onPaneChanged(p) { if (p === this.activePane) this.panes.forEach(x => x !== p && x.render()); },

  setCrosshair(P, src) {
    this.crosshair = P;
    this.panes.forEach((p, i) => { if (p !== src && p.s && i < this.layout) p.setIndex(p.nearestSlice(P)); });
    this.renderAll();
  },

  renderAll() { this.panes.forEach(p => p.render()); },

  onKey(e) {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (!$('#modal').hidden) { if (e.key === 'Escape') $('#modal').hidden = true; return; }
    const p = this.activePane, k = e.key;
    const map = { s: 'scroll', c: 'contrast', p: 'pan', z: 'zoom', l: 'locate', m: 'measure' };
    if (['ArrowDown', 'ArrowRight', 'PageDown'].includes(k)) { p.step(k === 'PageDown' ? 5 : 1); e.preventDefault(); }
    else if (['ArrowUp', 'ArrowLeft', 'PageUp'].includes(k)) { p.step(k === 'PageUp' ? -5 : -1); e.preventDefault(); }
    else if (k === 'Home') p.setIndex(0);
    else if (k === 'End') p.setIndex(p.s.count - 1);
    else if (k === ' ') { this.togglePlay(); e.preventDefault(); }
    else if (k === 'i') { p.invert = !p.invert; p.render(); this.syncToggles(); }
    else if (k === 'r') { p.resetView(); p.clearRulers(); }
    else if (k === 'Tab') { const vis = this.panes.slice(0, this.layout); this.setActive(vis[(vis.indexOf(p) + (e.shiftKey ? vis.length - 1 : 1)) % vis.length]); e.preventDefault(); }
    else if (map[k]) this.setTool(map[k]);
    else if (k === '?') openHelp();
    else if (/^[1-9]$/.test(k)) { const s = this.manifest.series.filter(x => !x.localizer)[+k - 1]; if (s) { p.setSeries(s); this.markSeries(); } }
  },
};

app.init().catch(err => {
  document.querySelector('#grid').innerHTML = `<p style="padding:20px;color:#f88">Could not load the scan data (${err.message}). Open the viewer through the "Open MRI Viewer" launcher, not by double-clicking index.html.</p>`;
  console.error(err);
});
window.mriApp = app;
