/* InkWave custom poster studio.
   Shows the upload as a real A-series sheet (210:297), lets the customer pick
   portrait/landscape, fill or fit, drag to reposition, and warns when the
   image is too small for the chosen size. On "Add to bag" the exact preview
   is rendered to a print file at the A-series ratio, so we print what they saw. */
(function () {
  const MM = { A6: [105, 148], A5: [148, 210], A4: [210, 297], A3: [297, 420] };
  const LONG_PX = { A6: 1400, A5: 1400, A4: 1754, A3: 2000 };
  const MAX_CHARS = 700000;
  const st = { img: null, url: '', name: '', orient: 'portrait', fit: 'fill', px: 50, py: 50, size: 'A4', userOrient: false };
  let root, paper, art, drop, tag, hint, tools, fileName;

  const $ = (s, el = document) => el.querySelector(s);
  const modal = () => document.getElementById('productModal');
  const input = () => document.getElementById('customUpload');

  function build() {
    if (root) return root;
    const media = $('#productModal .modal-media'); if (!media) return null;
    root = document.createElement('div');
    root.className = 'cp-studio'; root.id = 'cpStudio'; root.hidden = true;
    root.innerHTML = `
      <div class="cp-stage">
        <div class="cp-paper" data-orient="portrait">
          <img class="cp-art" alt="Your custom poster preview" hidden draggable="false">
          <label class="cp-drop" for="customUpload">
            <span class="cp-drop-icon" aria-hidden="true"><svg viewBox="0 0 48 48"><path d="M24 31V13m0 0-7 7m7-7 7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 30v5a4 4 0 0 0 4 4h20a4 4 0 0 0 4-4v-5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg></span>
            <strong>Upload your design</strong>
            <span class="cp-drop-sub">Tap to choose, or drag a photo here</span>
            <small>JPG, PNG or WebP · up to 15 MB</small>
          </label>
          <span class="cp-tag">A4 · 21 × 29.7 cm</span>
          <span class="cp-drag-tip" hidden>Drag to adjust</span>
        </div>
      </div>
      <div class="cp-tools" hidden>
        <div class="cp-seg" role="group" aria-label="Orientation">
          <button type="button" data-cp-orient="portrait" class="active"><i class="cp-ico cp-ico-p"></i>Portrait</button>
          <button type="button" data-cp-orient="landscape"><i class="cp-ico cp-ico-l"></i>Landscape</button>
        </div>
        <div class="cp-seg" role="group" aria-label="Fit">
          <button type="button" data-cp-fit="fill" class="active">Fill sheet</button>
          <button type="button" data-cp-fit="fit">Show whole image</button>
        </div>
      </div>
      <div class="cp-foot" hidden>
        <p class="cp-hint"></p>
        <div class="cp-file"><span class="cp-file-name"></span><label class="cp-change" for="customUpload">Change image</label></div>
      </div>`;
    media.appendChild(root);
    paper = $('.cp-paper', root); art = $('.cp-art', root); drop = $('.cp-drop', root);
    tag = $('.cp-tag', root); hint = $('.cp-hint', root); tools = $('.cp-tools', root); fileName = $('.cp-file-name', root);

    root.addEventListener('click', e => {
      const o = e.target.closest('[data-cp-orient]');
      if (o) { st.orient = o.dataset.cpOrient; st.userOrient = true; st.px = st.py = 50; refresh(); }
      const f = e.target.closest('[data-cp-fit]');
      if (f) { st.fit = f.dataset.cpFit; refresh(); }
    });
    ['dragenter', 'dragover'].forEach(t => paper.addEventListener(t, e => { e.preventDefault(); paper.classList.add('cp-over'); }));
    ['dragleave', 'drop'].forEach(t => paper.addEventListener(t, e => { e.preventDefault(); paper.classList.remove('cp-over'); }));
    paper.addEventListener('drop', e => { const f = e.dataTransfer?.files?.[0]; if (f) load(f); });

    // drag to reposition the crop (fill mode only)
    let dragging = null;
    paper.addEventListener('pointerdown', e => {
      if (!st.img || st.fit !== 'fill') return;
      dragging = { x: e.clientX, y: e.clientY, px: st.px, py: st.py, id: e.pointerId };
      try { paper.setPointerCapture(e.pointerId); } catch {}
    });
    paper.addEventListener('pointermove', e => {
      if (!dragging) return;
      const r = paper.getBoundingClientRect();
      const { ox, oy } = overflow(r.width, r.height);
      if (ox > 0) st.px = clamp(dragging.px - (e.clientX - dragging.x) / ox * 100);
      if (oy > 0) st.py = clamp(dragging.py - (e.clientY - dragging.y) / oy * 100);
      art.style.objectPosition = `${st.px}% ${st.py}%`;
    });
    const end = () => { dragging = null; };
    paper.addEventListener('pointerup', end); paper.addEventListener('pointercancel', end);
    return root;
  }
  const clamp = v => Math.max(0, Math.min(100, v));
  function overflow(w, h) {
    if (!st.img) return { ox: 0, oy: 0 };
    const s = Math.max(w / st.img.naturalWidth, h / st.img.naturalHeight);
    return { ox: st.img.naturalWidth * s - w, oy: st.img.naturalHeight * s - h };
  }
  function sheetMM() { const [a, b] = MM[st.size] || MM.A4; return st.orient === 'landscape' ? [b, a] : [a, b]; }

  function quality() {
    if (!st.img) return null;
    const [wmm, hmm] = sheetMM(); const win = wmm / 25.4, hin = hmm / 25.4;
    const iw = st.img.naturalWidth, ih = st.img.naturalHeight;
    const src = st.fit === 'fill' ? Math.min(iw / win, ih / hin) : Math.max(iw / win, ih / hin);
    const fileDpi = (LONG_PX[st.size] || 1754) / Math.max(win, hin);
    return Math.round(Math.min(src, fileDpi));
  }

  function refresh() {
    if (!build()) return;
    const sizeBtn = document.querySelector('#sizeOptions .option-btn.active');
    st.size = sizeBtn?.dataset.option || st.size || 'A4';
    const [wmm, hmm] = sheetMM();
    paper.dataset.orient = st.orient;
    paper.style.setProperty('--cp-ratio', `${wmm} / ${hmm}`);
    tag.textContent = `${st.size} · ${wmm / 10} × ${hmm / 10} cm`;
    root.querySelectorAll('[data-cp-orient]').forEach(b => b.classList.toggle('active', b.dataset.cpOrient === st.orient));
    root.querySelectorAll('[data-cp-fit]').forEach(b => b.classList.toggle('active', b.dataset.cpFit === st.fit));
    const has = !!st.img;
    art.hidden = !has; drop.hidden = has; tools.hidden = !has; $('.cp-foot', root).hidden = !has;
    paper.classList.toggle('cp-has', has);
    $('.cp-drag-tip', root).hidden = !(has && st.fit === 'fill');
    if (has) {
      art.style.objectFit = st.fit === 'fill' ? 'cover' : 'contain';
      art.style.objectPosition = `${st.px}% ${st.py}%`;
      const dpi = quality();
      const lvl = dpi >= 120 ? 'good' : dpi >= 80 ? 'ok' : 'low';
      hint.dataset.level = lvl;
      hint.textContent = lvl === 'good' ? `✓ Sharp print at ${st.size}`
        : lvl === 'ok' ? `Good print at ${st.size}. A bigger image would look even sharper.`
        : `This image is small for ${st.size} and may print soft. Try a smaller size or a larger image.`;
    }
  }

  async function load(file) {
    build();
    if (!file?.type?.startsWith('image/')) return toast('Please choose a JPG, PNG or WebP image.');
    if (file.size > 15 * 1024 * 1024) return toast('Use an image under 15 MB.');
    const url = URL.createObjectURL(file);
    const img = new Image();
    try {
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Could not open this image.')); img.src = url; });
    } catch (e) { URL.revokeObjectURL(url); return toast(e.message); }
    if (st.url) URL.revokeObjectURL(st.url);
    Object.assign(st, { img, url, name: file.name || 'your image', fit: 'fill', px: 50, py: 50 });
    if (!st.userOrient) st.orient = img.naturalWidth > img.naturalHeight * 1.05 ? 'landscape' : 'portrait';
    art.src = url; fileName.textContent = st.name;
    refresh();
  }

  function bake() {
    if (!st.img) return '';
    const [wmm, hmm] = sheetMM();
    const long = LONG_PX[st.size] || 1754;
    const W = Math.round(wmm >= hmm ? long : long * wmm / hmm), H = Math.round(hmm > wmm ? long : long * hmm / wmm);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    const iw = st.img.naturalWidth, ih = st.img.naturalHeight;
    const s = st.fit === 'fill' ? Math.max(W / iw, H / ih) : Math.min(W / iw, H / ih);
    const dw = iw * s, dh = ih * s;
    const dx = (W - dw) * st.px / 100, dy = (H - dh) * st.py / 100;
    g.drawImage(st.img, dx, dy, dw, dh);
    let q = 0.9, out = c.toDataURL('image/jpeg', q);
    while (out.length > MAX_CHARS && q > 0.45) { q -= 0.07; out = c.toDataURL('image/jpeg', q); }
    let cw = W, ch = H;
    while (out.length > MAX_CHARS && cw > 600) { // last resort: shrink
      cw = Math.round(cw * 0.85); ch = Math.round(ch * 0.85);
      const d = document.createElement('canvas'); d.width = cw; d.height = ch;
      d.getContext('2d').drawImage(c, 0, 0, cw, ch); out = d.toDataURL('image/jpeg', 0.8);
    }
    return out;
  }

  function open(isCustom) {
    if (!build()) return;
    const m = modal();
    m.classList.toggle('cp-on', !!isCustom);
    root.hidden = !isCustom;
    if (isCustom) refresh();
  }
  function reset() {
    if (st.url) URL.revokeObjectURL(st.url);
    Object.assign(st, { img: null, url: '', name: '', orient: 'portrait', fit: 'fill', px: 50, py: 50, userOrient: false });
    if (art) art.removeAttribute('src');
    refresh();
  }
  function toast(msg) {
    const t = document.getElementById('toast');
    if (t) { t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 4000); }
  }

  window.inkwaveCustomStudio = { open, refresh, load, bake, reset, ready: () => !!st.img };
})();
