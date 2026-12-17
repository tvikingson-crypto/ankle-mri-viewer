// Modal panels: radiology report (+ plain-language glossary), help, and phone access.
const $ = s => document.querySelector(s);
const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function show(html) {
  $('#modal .content').innerHTML = html;
  $('#modal').hidden = false;
  $('#modal .sheet').scrollTop = 0;
}

// Plain-language glossary for terms in this report. Educational only.
const GLOSSARY = [
  ['Tendinopathy', 'Wear-and-tear irritation or thickening of a tendon. Not a tear.'],
  ['Tenosynovitis', 'Inflammation of the thin sleeve (sheath) that a tendon glides inside.'],
  ['Tibialis posterior', 'Tendon that runs behind the inner ankle bone and helps hold up the arch.'],
  ['Peroneus brevis / longus', 'Two tendons that run behind the outer ankle bone. They steady the ankle against rolling outward.'],
  ['Low-lying peroneus brevis muscle', 'The muscle part reaches lower than usual into the groove behind the outer ankle bone. A common variant that can crowd the tendons there.'],
  ['Anterior talofibular ligament (ATFL)', 'The outer-ankle ligament most often torn in a sprain. "Atretic" / "attritional scarring" means it is thinned and scarred from an old tear.'],
  ['Calcaneofibular ligament (CFL)', 'Outer-ankle ligament from the fibula to the heel bone, the second most often injured in sprains. Here: thickened and scarred from an old injury.'],
  ['Deltoid ligament', 'The strong, fan-shaped ligament complex on the inner ankle.'],
  ['Spring ligament', 'Ligament under the inner midfoot that supports the head of the talus and the arch.'],
  ['Edema', 'Extra fluid in tissue (swelling). Looks bright on the fluid-sensitive (T2 fat-sat) images.'],
  ['Syndesmosis', 'Ligaments that bind the two shin bones (tibia and fibula) together just above the ankle ("high ankle").'],
  ['Achilles tendinopathy', 'Mild wear-and-tear change in the Achilles tendon at the back of the heel.'],
  ['Sinus tarsi', 'A small fat-filled tunnel on the outer side of the foot between the talus and heel bone.'],
  ['Osteochondral lesion', 'Damage to joint cartilage and the bone under it. None was seen.'],
  ['Surface marker', 'A small capsule taped on the skin where it hurts. It shows up as a bright dot beside the outer ankle on the images.'],
  ['Talus / calcaneus', 'The ankle bone that the shin sits on / the heel bone.'],
  ['Tibiotalar / subtalar joint', 'The main ankle joint / the joint just below it, which lets the foot tilt side to side.'],
];

export async function openReport(m) {
  let text = '';
  try { text = m.report ? await (await fetch(`data/${m.report}`)).text() : ''; } catch {}
  const lines = text.split('\n').map(l => l.trim()).filter(l => l && !/^NARRATIVE HEADER$/i.test(l));
  let html = '<h2>Radiologist\'s report</h2><p class="muted">Copied from your MRI disc. Tap a blue image reference to jump to that picture. The glossary below is plain-language background, not medical advice. Ask your doctor about what these findings mean for you.</p>';
  let inImp = false, imp = [];
  const linkify = s => esc(s).replace(/\(?series (\d+), image (\d+)\)?/gi,
    (_, se, im) => `<a href="#" data-series="${se}" data-image="${im}" style="color:var(--accent)">(series ${se}, image ${im})</a>`);
  for (const l of lines) {
    if (/^IMPRESSION HEADER/i.test(l)) { inImp = true; continue; }
    if (/^Signed by:/i.test(l)) { if (imp.length) html += `<h3>Impression (summary)</h3><ol class="impression">${imp.join('')}</ol>`; imp = []; html += `<p class="muted">${esc(l)}</p>`; continue; }
    if (inImp) { imp.push(`<li>${linkify(l.replace(/^\d+\.\s*/, ''))}</li>`); continue; }
    const mm = l.match(/^([A-Z][A-Z /]+):\s*(.*)$/);
    if (mm && mm[1] === 'FINDINGS') { html += '<h3>Findings</h3>'; continue; }
    html += mm ? `<p><strong>${esc(mm[1][0] + mm[1].slice(1).toLowerCase())}:</strong> ${linkify(mm[2])}</p>` : `<p>${linkify(l)}</p>`;
  }
  if (imp.length) html += `<h3>Impression (summary)</h3><ol class="impression">${imp.join('')}</ol>`;
  html += '<h3>Plain-language glossary</h3><table>' + GLOSSARY.map(([t, d]) => `<tr><td>${t}</td><td>${d}</td></tr>`).join('') + '</table>';
  if (m.documents?.length) {
    html += '<h3>Scanned documents on the disc</h3>' + m.documents.map(d => `<p class="muted">${esc(d.title)}</p><img class="doc" loading="lazy" src="data/${d.file}" alt="${esc(d.title)}">`).join('');
  }
  show(html);
  $('#modal .content').querySelectorAll('a[data-series]').forEach(a => a.onclick = e => {
    e.preventDefault();
    const app = window.mriApp;
    const s = m.series.find(x => x.number === +a.dataset.series && !x.localizer);
    if (!s) return;
    const i = s.slices.findIndex(x => x.inst === +a.dataset.image);
    app.activePane.setSeries(s, i >= 0 ? i : undefined); app.markSeries();
    $('#modal').hidden = true;
  });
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
    <dt>Image #</dt><dd>The scanner's image number, matching references in the radiologist's report</dd>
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
