// Modal panels: help and phone access.
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function show(html) {
  $('#modal .content').innerHTML = html;
  $('#modal').hidden = false;
  $('#modal .sheet').scrollTop = 0;
}

export function openHelp() {
  show(`<h2>How to use this viewer</h2>
  <p class="muted">Your scan is a stack of thin picture "slices" through the ankle, taken in three directions and with several different contrast settings. Pick a series on the left (or the ☰ menu on a phone), then move through its slices.</p>
  <h3>On a Mac</h3>
  <dl>
    <dt>Scroll wheel / two-finger swipe</dt><dd>Move through slices</dd>
    <dt>Trackpad pinch</dt><dd>Zoom in and out</dd>
    <dt>Drag</dt><dd>Uses the selected tool (Scroll, Contrast, Move, Zoom, Locate, Measure)</dd>
    <dt>Right-drag</dt><dd>Contrast and brightness. Shift-drag moves the image</dd>
    <dt>Double-click</dt><dd>Fit the image back to the window</dd>
    <dt>Keys</dt><dd>↑ ↓ slices · Space play · 1–6 series · Tab next view · S C P Z L M tools · I invert · R reset</dd>
  </dl>
  <h3>On a phone or tablet</h3>
  <dl>
    <dt>Swipe up/down</dt><dd>Move through slices (with the Scroll tool)</dd>
    <dt>Slider under the image</dt><dd>Jump quickly through the stack</dd>
    <dt>Pinch / two-finger drag</dt><dd>Zoom / move the image</dd>
    <dt>Double-tap</dt><dd>Fit the image back to the screen</dd>
    <dt>Turn sideways</dt><dd>Use the 1 / 2 buttons to show two views side by side</dd>
  </dl>
  <h3>Reading the screen</h3>
  <dl>
    <dt>Yellow edge labels</dt><dd>Which way is Front / Back, Inner / Outer, Up (toward knee) / Down (toward sole)</dd>
    <dt>Yellow dashed line</dt><dd>Where the slice in the highlighted view cuts through the other views</dd>
    <dt>Green crosshair</dt><dd>The Locate tool: tap a spot and the other views jump to that same spot</dd>
    <dt>Image #</dt><dd>The scanner's image number</dd>
  </dl>
  <h3>Which series shows what?</h3>
  <dl>
    <dt>T1</dt><dd>Anatomy. Fat and bone marrow are bright</dd>
    <dt>PD (proton density)</dt><dd>Fine detail of tendons, ligaments and cartilage</dd>
    <dt>T2 fat-sat</dt><dd>Fat is darkened so fluid and swelling stand out bright</dd>
    <dt>Axial / Sagittal / Coronal</dt><dd>Cross-section / side view / front view</dd>
  </dl>`);
}

export async function openPhone() {
  let info = null;
  try { const r = await fetch('/__lan', { cache: 'no-store' }); if (r.ok) info = await r.json(); } catch {}
  if (!info) {
    show('<h2>Open on your phone</h2><p>Start the viewer with the <b>Open MRI Viewer</b> launcher on your Mac, then come back here to get a QR code.</p>');
    return;
  }
  show(`<h2>Open on your phone</h2>
    <p>Phone on the <b>same Wi-Fi</b> as this Mac → point the camera at the code.</p>
    <div class="qr">${info.qr || ''}</div>
    <div class="url">${esc(info.url)}</div>
    <p class="muted">The link contains a private key, so only people you share it with can open it, and only while this Mac is awake with the viewer running. On iPhone, tap Share → <b>Add to Home Screen</b> to get an app icon. Avoid public Wi-Fi.</p>`);
}
