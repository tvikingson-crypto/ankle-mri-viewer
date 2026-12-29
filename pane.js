// One image viewport: draws a slice with contrast (window/level), zoom/pan,
// reference lines, a linked crosshair and distance measurements.

const cache = new Map(); // "sid/idx" -> Promise<Uint8Array>

export function loadSlice(s, i) {
  const key = `${s.id}/${i}`;
  if (!cache.has(key)) {
    cache.set(key, new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = s.cols; c.height = s.rows;
        const x = c.getContext('2d', { willReadFrequently: true });
        x.drawImage(img, 0, 0);
        const rgba = x.getImageData(0, 0, s.cols, s.rows).data;
        const out = new Uint8Array(s.cols * s.rows);
        for (let p = 0, q = 0; p < out.length; p++, q += 4) out[p] = rgba[q];
        resolve(out);
      };
      img.onerror = reject;
      img.src = `data/${s.id}/${String(i).padStart(3, '0')}.png`;
    }));
  }
  return cache.get(key);
}

export async function preload(s, center = 0) {
  const order = [...Array(s.count).keys()].sort((a, b) => Math.abs(a - center) - Math.abs(b - center));
  const q = order.slice();
  const worker = async () => { while (q.length) { try { await loadSlice(s, q.shift()); } catch {} } };
  await Promise.all([worker(), worker(), worker(), worker()]);
}

// --- tiny vector helpers (patient coordinates, mm, DICOM LPS) ---
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Plain-language edge labels. LPS: +x = patient Left, +y = Posterior, +z = Superior.
// For a RIGHT ankle, patient-left is the inner (medial) side.
function dirLabel(v, side) {
  const ax = [Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])];
  const i = ax.indexOf(Math.max(...ax));
  const s = v[i] > 0;
  const right = side === 'Right';
  if (i === 0) return s ? (right ? 'Inner' : 'Outer') : (right ? 'Outer' : 'Inner');
  if (i === 1) return s ? 'Back' : 'Front';
  return s ? 'Up' : 'Down';
}

export class Pane {
  constructor(el, app) {
    this.el = el; this.app = app;
    this.canvas = el.querySelector('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.off = document.createElement('canvas');
    this.offCtx = this.off.getContext('2d');
    this.slider = el.querySelector('input[type=range]');
    this.o = Object.fromEntries([...el.querySelectorAll('[data-o]')].map(n => [n.dataset.o, n]));
    this.s = null; this.idx = 0; this.zoom = 1; this.pan = { x: 0, y: 0 };
    this.wc = 127.5; this.ww = 255; this.invert = false;
    this.rulers = new Map(); this.draft = null; this.pointers = new Map();
    this.windows = new Map(); // per-series remembered contrast
    this.slider.addEventListener('input', () => this.setIndex(+this.slider.value));
    this.bindPointer();
    new ResizeObserver(() => this.resize()).observe(this.canvas.parentElement);
  }

  // ---------- state ----------
  setSeries(s, idx) {
    if (this.s) this.windows.set(this.s.id, [this.wc, this.ww]);
    this.s = s;
    [this.wc, this.ww] = this.windows.get(s.id) || [127.5, 255];
    this.zoom = 1; this.pan = { x: 0, y: 0 };
    this.slider.max = s.count - 1;
    this.o.title.textContent = s.title;
    this.o.tech.textContent = s.description;
    const X = s.iop.slice(0, 3), Y = s.iop.slice(3);
    const side = this.app.manifest.study.laterality;
    this.o.r.textContent = dirLabel(X, side); this.o.l.textContent = dirLabel(X.map(v => -v), side);
    this.o.b.textContent = dirLabel(Y, side); this.o.t.textContent = dirLabel(Y.map(v => -v), side);
    this.setIndex(idx ?? Math.floor(s.count / 2));
    preload(s, this.idx).then(() => this.render());
  }

  setIndex(i) {
    if (!this.s) return;
    this.idx = Math.max(0, Math.min(this.s.count - 1, i));
    this.slider.value = this.idx;
    const sl = this.s.slices[this.idx];
    this.o.slice.textContent = `Slice ${this.idx + 1} / ${this.s.count}`;
    this.o.pos.textContent = `Image #${sl.inst} · ${sl.loc.toFixed(1)} mm`;
    this.render();
    this.app.onPaneChanged(this);
  }

  step(d) { this.setIndex(this.idx + d); }

  resetView() { this.zoom = 1; this.pan = { x: 0, y: 0 }; this.wc = 127.5; this.ww = 255; this.render(); }

  // ---------- geometry ----------
  geom() {
    const s = this.s, ipp = s.slices[this.idx].ipp;
    const X = s.iop.slice(0, 3), Y = s.iop.slice(3);
    return { ipp, X, Y, n: cross(X, Y), psr: s.pixelSpacing[0], psc: s.pixelSpacing[1] };
  }
  toPatient(c, r) {
    const g = this.geom();
    return [0, 1, 2].map(k => g.ipp[k] + c * g.psc * g.X[k] + r * g.psr * g.Y[k]);
  }
  fromPatient(P, idx = this.idx) {
    const s = this.s, ipp = s.slices[idx].ipp, d = sub(P, ipp);
    const X = s.iop.slice(0, 3), Y = s.iop.slice(3);
    return { c: dot(d, X) / s.pixelSpacing[1], r: dot(d, Y) / s.pixelSpacing[0], dist: dot(d, cross(X, Y)) };
  }
  nearestSlice(P) {
    const n = cross(this.s.iop.slice(0, 3), this.s.iop.slice(3));
    let best = 0, bd = Infinity;
    this.s.slices.forEach((sl, i) => { const d = Math.abs(dot(n, sub(P, sl.ipp))); if (d < bd) { bd = d; best = i; } });
    return best;
  }
  layout() {
    const s = this.s, cw = this.cw, ch = this.ch;
    const wmm = s.cols * s.pixelSpacing[1], hmm = s.rows * s.pixelSpacing[0];
    const k = Math.min(cw / wmm, ch / hmm) * 0.96 * this.zoom; // css px per mm
    return { cx: cw / 2 + this.pan.x, cy: ch / 2 + this.pan.y, sx: k * s.pixelSpacing[1], sy: k * s.pixelSpacing[0] };
  }
  toScreen(c, r) { const L = this.layout(); return [L.cx + (c + 0.5 - this.s.cols / 2) * L.sx, L.cy + (r + 0.5 - this.s.rows / 2) * L.sy]; }
  toImage(x, y) { const L = this.layout(); return [(x - L.cx) / L.sx + this.s.cols / 2 - 0.5, (y - L.cy) / L.sy + this.s.rows / 2 - 0.5]; }

  // ---------- drawing ----------
  resize() {
    const r = this.canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.cw = Math.max(1, r.width); this.ch = Math.max(1, r.height);
    this.canvas.width = Math.round(this.cw * dpr); this.canvas.height = Math.round(this.ch * dpr);
    this.dpr = dpr; this.render();
  }

  render() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  async draw() {
    const ctx = this.ctx, s = this.s;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.cw, this.ch);
    if (!s) return;
    const want = `${s.id}/${this.idx}`;
    let px;
    try { px = await loadSlice(s, this.idx); } catch { return; }
    if (`${this.s.id}/${this.idx}` !== want) return; // moved on while loading
    if (this.off.width !== s.cols || this.off.height !== s.rows) {
      this.off.width = s.cols; this.off.height = s.rows; this.imgData = this.offCtx.createImageData(s.cols, s.rows);
    }
    const lut = new Uint8ClampedArray(256), lo = this.wc - this.ww / 2;
    for (let v = 0; v < 256; v++) { const g = ((v - lo) / this.ww) * 255; lut[v] = this.invert ? 255 - g : g; }
    const d = this.imgData.data;
    for (let p = 0, q = 0; p < px.length; p++, q += 4) { const g = lut[px[p]]; d[q] = d[q + 1] = d[q + 2] = g; d[q + 3] = 255; }
    this.offCtx.putImageData(this.imgData, 0, 0);

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, this.cw, this.ch);
    const L = this.layout();
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.off, L.cx - s.cols / 2 * L.sx, L.cy - s.rows / 2 * L.sy, s.cols * L.sx, s.rows * L.sy);
    this.drawRefLine(ctx);
    this.drawCrosshair(ctx);
    this.drawRulers(ctx);
    this.o.wl.textContent = `Zoom ${this.zoom.toFixed(1)}× · Contrast ${Math.round(this.ww)} / ${Math.round(this.wc)}${this.invert ? ' · Inverted' : ''}`;
  }

  drawRefLine(ctx) {
    const a = this.app.activePane;
    if (!a || a === this || !a.s || !this.app.showRefLines) return;
    const ga = a.geom(), g = this.geom();
    const f0 = dot(ga.n, sub(g.ipp, ga.ipp)), fc = dot(ga.n, g.X) * g.psc, fr = dot(ga.n, g.Y) * g.psr;
    if (Math.abs(fc) < 1e-3 && Math.abs(fr) < 1e-3) return; // parallel planes
    const C = this.s.cols - 0.5, R = this.s.rows - 0.5, pts = [];
    const edge = (c0, r0, c1, r1) => {
      const v0 = f0 + c0 * fc + r0 * fr, v1 = f0 + c1 * fc + r1 * fr;
      if ((v0 <= 0 && v1 >= 0) || (v0 >= 0 && v1 <= 0)) {
        if (v0 === v1) return; const t = v0 / (v0 - v1); pts.push([c0 + t * (c1 - c0), r0 + t * (r1 - r0)]);
      }
    };
    edge(-0.5, -0.5, C, -0.5); edge(C, -0.5, C, R); edge(C, R, -0.5, R); edge(-0.5, R, -0.5, -0.5);
    if (pts.length < 2) return;
    const [x0, y0] = this.toScreen(...pts[0]), [x1, y1] = this.toScreen(...pts[1]);
    ctx.save(); ctx.strokeStyle = 'rgba(255,200,40,.85)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore();
  }

  drawCrosshair(ctx) {
    const P = this.app.crosshair;
    if (!P) return;
    const { c, r, dist } = this.fromPatient(P);
    const [x, y] = this.toScreen(c, r);
    const near = Math.abs(dist) <= Math.max(this.s.sliceThickness, 2);
    ctx.save(); ctx.strokeStyle = near ? '#3df0a0' : 'rgba(61,240,160,.35)'; ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x - 18, y); ctx.lineTo(x - 5, y); ctx.moveTo(x + 5, y); ctx.lineTo(x + 18, y);
    ctx.moveTo(x, y - 18); ctx.lineTo(x, y - 5); ctx.moveTo(x, y + 5); ctx.lineTo(x, y + 18);
    ctx.stroke(); ctx.restore();
  }

  rulerKey() { return `${this.s.id}:${this.idx}`; }
  drawRulers(ctx) {
    const list = [...(this.rulers.get(this.rulerKey()) || [])];
    if (this.draft) list.push(this.draft);
    ctx.save(); ctx.font = '600 13px -apple-system, system-ui, sans-serif'; ctx.lineWidth = 2;
    for (const m of list) {
      const [x0, y0] = this.toScreen(...m.a), [x1, y1] = this.toScreen(...m.b);
      const mm = Math.hypot((m.b[0] - m.a[0]) * this.s.pixelSpacing[1], (m.b[1] - m.a[1]) * this.s.pixelSpacing[0]);
      ctx.strokeStyle = '#4cc3ff'; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      for (const [x, y] of [[x0, y0], [x1, y1]]) { ctx.beginPath(); ctx.arc(x, y, 3, 0, 7); ctx.fillStyle = '#4cc3ff'; ctx.fill(); }
      const label = `${mm.toFixed(1)} mm`, tx = (x0 + x1) / 2 + 8, ty = (y0 + y1) / 2 - 8;
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(tx - 4, ty - 14, ctx.measureText(label).width + 8, 19);
      ctx.fillStyle = '#fff'; ctx.fillText(label, tx, ty);
    }
    ctx.restore();
  }

  // ---------- input ----------
  bindPointer() {
    const cv = this.canvas;
    let last = null, acc = 0, lastTap = 0, moved = 0;
    const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const pinch = () => {
      const [a, b] = [...this.pointers.values()];
      return { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
    };
    const zoomAt = (x, y, f) => {
      const z = Math.max(0.5, Math.min(12, this.zoom * f)); f = z / this.zoom;
      this.pan.x = (x - this.cw / 2) - (x - this.cw / 2 - this.pan.x) * f;
      this.pan.y = (y - this.ch / 2) - (y - this.ch / 2 - this.pan.y) * f;
      this.zoom = z; this.render();
    };
    this.zoomAt = zoomAt;

    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId);
      this.app.setActive(this);
      const p = pos(e); this.pointers.set(e.pointerId, p); moved = 0; acc = 0;
      if (this.pointers.size === 2) { this.draft = null; last = { pinch: pinch() }; return; }
      const tool = e.button === 2 ? 'contrast' : (e.button === 1 || e.shiftKey) ? 'pan' : this.app.tool;
      last = { p, tool };
      if (!this.s) return;
      if (tool === 'measure') { const ip = this.toImage(...p); this.draft = { a: ip, b: ip }; }
      if (tool === 'locate') this.app.setCrosshair(this.toPatient(...this.toImage(...p)), this);
    });
    cv.addEventListener('pointermove', e => {
      if (!this.pointers.has(e.pointerId) || !this.s || !last) return;
      const p = pos(e), prev = this.pointers.get(e.pointerId);
      this.pointers.set(e.pointerId, p);
      const dx = p[0] - prev[0], dy = p[1] - prev[1]; moved += Math.abs(dx) + Math.abs(dy);
      if (this.pointers.size >= 2 && last.pinch) {
        const now = pinch();
        this.pan.x += now.m[0] - last.pinch.m[0]; this.pan.y += now.m[1] - last.pinch.m[1];
        zoomAt(now.m[0], now.m[1], now.d / last.pinch.d); last.pinch = now; return;
      }
      switch (last.tool) {
        case 'scroll': {
          acc += dy; const stepPx = e.pointerType === 'touch' ? 14 : 8;
          while (Math.abs(acc) >= stepPx) { this.step(Math.sign(acc)); acc -= Math.sign(acc) * stepPx; }
          break;
        }
        case 'contrast':
          this.ww = Math.max(2, Math.min(600, this.ww - dx * 0.8));
          this.wc = Math.max(-100, Math.min(355, this.wc + dy * 0.6)); this.render(); break;
        case 'pan': this.pan.x += dx; this.pan.y += dy; this.render(); break;
        case 'zoom': zoomAt(last.p[0], last.p[1], Math.exp(-dy * 0.01)); break;
        case 'measure': if (this.draft) { this.draft.b = this.toImage(...p); this.render(); } break;
        case 'locate': this.app.setCrosshair(this.toPatient(...this.toImage(...p)), this); break;
      }
    });
    const end = e => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.pointers.size === 1) { last = null; return; } // finishing a pinch
      if (this.draft) {
        const m = this.draft; this.draft = null;
        if (Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1]) > 2) {
          const k = this.rulerKey(); this.rulers.set(k, [...(this.rulers.get(k) || []), m]);
        }
        this.render();
      }
      if (moved < 8 && e.type === 'pointerup') {
        const t = performance.now();
        if (t - lastTap < 320) { this.zoom = 1; this.pan = { x: 0, y: 0 }; this.render(); lastTap = 0; }
        else lastTap = t;
      }
      last = null;
    };
    cv.addEventListener('pointerup', end);
    cv.addEventListener('pointercancel', end);
    cv.addEventListener('contextmenu', e => e.preventDefault());

    let wheelAcc = 0;
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      if (!this.s) return;
      this.app.setActive(this);
      const p = pos(e);
      if (e.ctrlKey || e.metaKey) { zoomAt(p[0], p[1], Math.exp(-e.deltaY * 0.01)); return; } // trackpad pinch
      if (e.deltaMode === 1 || Math.abs(e.deltaY) >= 60) { this.step(Math.sign(e.deltaY)); wheelAcc = 0; return; } // mouse wheel notch
      wheelAcc += e.deltaY; // trackpad: smooth deltas
      const stepPx = 24;
      while (Math.abs(wheelAcc) >= stepPx) { this.step(Math.sign(wheelAcc)); wheelAcc -= Math.sign(wheelAcc) * stepPx; }
    }, { passive: false });
  }

  clearRulers() { this.rulers.delete(this.rulerKey()); this.render(); }
}
