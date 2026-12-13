/* InkWave admin · Ready-made wall setups (v1)
 * Needs js/wall-layouts-v3.js. Uses the admin page's global `data` and `status()`.
 * Setups are saved with "Save all changes" inside data.settings.wallSetups:
 *   [{ id, name, tagline, layout, active, spots: [productId, …] }]
 * Each spot holds a catalog product id, or "img:<id>" for an image the admin uploaded
 * from a computer or Pinterest (saved in Firebase as settings/wall-media-<id>).
 * The homepage only shows a setup once
 * every spot has a poster. Customers can still swap any poster for their own photo.
 * gallery: ["img:<id>", …] product photos shown first on the wall page (customers swipe through them).
 * data.settings.wallPrices = { layoutId: rupees } overrides the default layout prices on the website
 * AND at checkout (the Cloudflare Worker reads the same value).
 */
(function () {
  const layouts = () => window.INKWAVE_WALL_LAYOUTS || [];
  const $ = s => document.querySelector(s);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const say = m => { try { if (typeof status === 'function') status(m); } catch {} };
  const store = () => {
    if (typeof data === 'undefined' || !data) return null;
    data.settings = data.settings || {};
    if (!Array.isArray(data.settings.wallSetups)) data.settings.wallSetups = [];
    return data.settings.wallSetups;
  };
  const productsList = () => (typeof data !== 'undefined' && data && Array.isArray(data.products)) ? data.products : [];
  const product = id => productsList().find(p => String(p.id) === String(id));
  const thumb = (src, w = 360) => String(src || '').includes('drive.google.com/thumbnail') ? String(src).replace(/([?&]sz=)w\d+/, `$1w${w}`) : String(src || '');
  const catName = id => ((typeof data !== 'undefined' && data && data.categories) || []).find(c => c.id === id)?.name || id;
  const layoutOf = x => layouts().find(l => l.id === x.layout) || layouts()[0];
  const prices = () => { if (!data.settings.wallPrices || typeof data.settings.wallPrices !== 'object') data.settings.wallPrices = {}; return data.settings.wallPrices; };
  const applyPrices = () => { if (typeof data !== 'undefined' && data && window.inkwaveApplyWallPrices) { data.settings = data.settings || {}; window.inkwaveApplyWallPrices(prices()); } };
  function pricesHTML() {
    return `<section class="ws-prices"><div class="ws-prices-head"><strong>Wall prices</strong><span>Set the price of each layout. It changes on the website and at checkout after you press <b>Save all changes</b>. Leave a box empty to use the default.</span></div>
      <div class="ws-prices-grid">${layouts().map(l => `<label class="ws-price"><span><b>${esc(l.name)}</b><small>${l.posters} posters · ${esc(l.short)}${l.readyOnly ? ' · ready-made only' : ''}</small></span>
        <span class="ws-price-in">₹<input type="number" min="49" max="20000" step="1" inputmode="numeric" data-ws-price="${esc(l.id)}" value="${prices()[l.id] ?? ''}" placeholder="${l.defaultPrice}"></span>
        <small class="ws-price-note">Single prints: ₹${l.separate}</small></label>`).join('')}</div></section>`;
  }

  // ---- Admin-uploaded wall images ----
  const own = new Map();            // id -> data URL ('' while loading)
  const isOwn = v => String(v || '').startsWith('img:');
  const ownId = v => String(v).slice(4);
  const fb = () => window.INKWAVES_FIREBASE;
  function spotImage(v, w) {
    if (!v) return '';
    if (isOwn(v)) return own.get(ownId(v)) || '';
    return thumb(product(v)?.image, w);
  }
  function spotLabel(v) { return isOwn(v) ? 'Your uploaded image' : (product(v)?.name || ''); }
  const asked = new Set();
  function ensureOwn() {
    if (!fb()?.loadWallMedia) return;
    const need = [...new Set((store() || []).flatMap(x => (x.spots || []).filter(isOwn).map(ownId)))].filter(id => !own.has(id) && !asked.has(id));
    if (!need.length) return;
    need.forEach(id => asked.add(id));
    fb().loadWallMedia(need).then(m => { Object.entries(m).forEach(([k, v]) => { if (v) own.set(k, v); }); render(); renderPicker(); }).catch(() => need.forEach(id => asked.delete(id)));
  }
  async function blobToDataUrl(blob) {
    return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  }
  async function saveOwnImage(blob, photo = false) {
    if (!fb()?.saveWallMedia || !fb()?.compressImageDataUrl) throw new Error('Firebase is not ready yet. Wait a moment and try again.');
    if (!String(blob.type || '').startsWith('image/')) throw new Error('Choose a JPG, PNG or WebP image.');
    if (blob.size > 25 * 1024 * 1024) throw new Error('Image must be under 25 MB.');
    // Web size only (print files come from the owner's computer). Product photos get a little more room.
    const t = (window.INKWAVE_IMAGE_TARGET || {})[photo ? 'wallPhoto' : 'wall'] || (photo ? { maxChars: 240000, maxWidth: 1400, maxHeight: 1400 } : { maxChars: 110000, maxWidth: 700, maxHeight: 1000 });
    const data = await fb().compressImageDataUrl(await blobToDataUrl(blob), t);
    const id = `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    await fb().saveWallMedia(id, data);
    own.set(id, data);
    return `img:${id}`;
  }
  async function pinterestBlob(link) {
    const value = String(link || '').trim();
    if (!/pin\.it|pinterest\.|pinimg\.com/i.test(value)) throw new Error('Paste a Pinterest link (pin.it/… or pinterest.com/pin/…).');
    const base = window.INKWAVES_PAYMENT_API_BASE || '';
    const res = await fetch(`${base}/api/pinterest-image?url=${encodeURIComponent(value)}`, { cache: 'no-store' });
    if (!res.ok || !String(res.headers.get('Content-Type') || '').startsWith('image/')) {
      let msg = 'Pinterest would not share that image. Save it and upload it instead.';
      try { const j = await res.json(); if (j?.error) msg = j.error; } catch {}
      throw new Error(msg);
    }
    return res.blob();
  }
  async function useImage(getBlob, btn, busyText) {
    if (!pick) return;
    const target = { ...pick };
    const old = btn ? btn.firstChild.textContent : '';
    try {
      if (btn) { btn.setAttribute('disabled', ''); btn.disabled = true; btn.firstChild.textContent = busyText; }
      say('Saving image to Firebase…');
      const ref = await saveOwnImage(await getBlob());
      const x = store().find(k => k.id === target.id);
      if (x) x.spots[target.spot] = ref;
      say('Image saved. Press Save all changes to publish the setup.');
      pick = null; render(); renderPicker();
    } catch (err) {
      const e = $('#wsPickError'); if (e) e.textContent = err.message || 'That image could not be used.';
      if (btn) { btn.removeAttribute('disabled'); btn.disabled = false; btn.firstChild.textContent = old; }
    }
  }

  async function busyLabel(label, text, job) {
    const old = label ? label.firstChild.textContent : '';
    if (label) { label.classList.add('busy'); label.firstChild.textContent = text; }
    try { return await job(m => { if (label) label.firstChild.textContent = m; }); }
    finally { if (label && label.isConnected) { label.classList.remove('busy'); label.firstChild.textContent = old; } }
  }
  async function addGallery(x, files, label) {
    if (!files.length) return;
    try {
      await busyLabel(label, 'UPLOADING…', async tick => {
        x.gallery = Array.isArray(x.gallery) ? x.gallery : [];
        for (let i = 0; i < files.length; i++) { tick(`UPLOADING ${i + 1}/${files.length}…`); x.gallery.push(await saveOwnImage(files[i], true)); }
      });
      say('Photos saved. Press Save all changes to publish them.');
    } catch (err) { alert(err.message || 'That photo could not be saved.'); }
    render();
  }
  async function bulkFill(x, files, label) {
    const empty = x.spots.map((v, i) => v ? -1 : i).filter(i => i >= 0);
    if (!files.length) return;
    if (!empty.length) { alert('Every frame already has a poster. Clear some frames first.'); return; }
    files = files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).slice(0, empty.length);
    try {
      await busyLabel(label, 'UPLOADING…', async tick => {
        for (let i = 0; i < files.length; i++) { tick(`UPLOADING ${i + 1}/${files.length}…`); x.spots[empty[i]] = await saveOwnImage(files[i]); }
      });
      say(`${files.length} poster${files.length === 1 ? '' : 's'} saved. Press Save all changes to publish.`);
    } catch (err) { alert(err.message || 'That image could not be saved.'); }
    render();
  }
  // One-click starters: ready-made walls whose posters and photos ship with the site (assets/walls/<dir>/NN.webp).
  const STARTERS = [
    { layout: 'diamond', dir: 'diamond', name: 'The InkWave Diamond', tagline: '25 A5 prints in a bold diamond',
      photos: ['diamond.webp', 'diamond-sizes.webp'],
      description: 'Our signature diamond wall: 25 InkWave A5 prints in black, cream, lime and orange, arranged in a 1-2-3-4-5-4-3-2-1 diamond. Every neighbour is a different design, and dark and light prints alternate so the wall reads clean from across the room. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'collage', dir: 'collage', name: 'The InkWave Collage', tagline: 'A giant INKWAVE centrepiece with 39 prints around it',
      photos: ['collage.webp', 'collage-sizes.webp'],
      description: 'Our biggest statement wall: a giant INKWAVE banner printed across three A3 sheets, framed by 8 A4, 16 A5 and 15 A6 InkWave prints in black, cream, lime and orange. Built to cover the wall above a bed or desk, about 6.7 × 3.6 ft. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'splits', dir: 'splits', name: 'The InkWave Panorama', tagline: 'Three big split prints with four A5s',
      photos: ['splits.webp', 'splits-sizes.webp'],
      description: 'Three big InkWave split prints stacked into one bold panorama: a 5-piece A4 strip on top (105 × 29.7 cm), a giant 5-piece A3 INKWAVE banner in the middle (148.5 × 42 cm), and a 3-piece A4 print at the bottom (63 × 29.7 cm) flanked by four A5 posters. The split pieces arrive numbered and join edge to edge. Hang it as it is, or swap any print for your own photo before you order. The price stays the same.' },
    { layout: 'corner', dir: 'corner', name: 'The InkWave Corner', tagline: '26 prints that wrap around a corner',
      photos: ['corner.webp', 'corner-sizes.webp'],
      description: 'A gallery wall that wraps around a corner: 3 A3, 7 A4, 12 A5 and 4 A6 InkWave prints in black, cream, lime and orange, staggered across both walls so the corner becomes the centre of the room. Add a few sketched stars in the gaps for the full look. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'staircase', dir: 'staircase', name: 'The InkWave Staircase', tagline: '21 A5 prints stepping across the wall',
      photos: ['staircase.webp', 'staircase-sizes.webp'],
      description: 'Twenty-one InkWave A5 prints in six columns that step down across the wall: 6, 5, 4, 3, 2 and 1 posters, each column starting half a poster lower than the last. Dark and light prints alternate so the steps read clearly, about 3.0 × 4.2 ft once it is up. Perfect beside a desk or shelf. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'cornergallery', dir: 'cornergallery', name: 'The InkWave Corner Gallery', tagline: '5 A3 and 13 A4 prints across a corner',
      photos: ['cornergallery.webp', 'cornergallery-sizes.webp'],
      description: 'Our boldest corner wall: 5 big A3 prints and 13 A4 prints in black, cream, lime and orange. Three A3s form a strong centre row framed by A4s above and below, with two more A3s and a column of A4s around the corner. About 5.5 × 3.5 ft across two walls. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'granddiamond', dir: 'granddiamond', name: 'The InkWave Grand Diamond', tagline: '52 A5 prints in a giant diamond across a corner',
      photos: ['granddiamond.webp', 'granddiamond-sizes.webp'],
      description: 'Our biggest wall: 52 InkWave A5 prints in eleven columns that rise to a peak at the corner and fall away on both walls, forming one giant diamond. Black, cream, lime and orange prints alternate so no two neighbours match. About 5.6 × 4.9 ft across two walls. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'grid', dir: 'grid', name: 'The InkWave Grid', tagline: '78 A5 prints in a 13 × 6 grid',
      photos: ['grid.webp', 'grid-sizes.webp'],
      description: 'A full wall of InkWave: 78 A5 prints in a clean 13 × 6 grid, about 6.6 × 4.3 ft. Black, cream, lime and orange prints alternate in a loose checkerboard so no two neighbours match. Made for the wall behind a sofa or bed. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'mix', dir: 'mix', name: 'The InkWave Mix', tagline: 'One A3 centrepiece with 12 A4s, portrait and landscape',
      photos: ['mix.webp', 'mix-sizes.webp'],
      description: 'A relaxed gallery wall built around one big A3 centrepiece, with 12 A4 prints around it: eight portrait and four landscape, so the edges stay loose and interesting. Black, cream, lime and orange InkWave designs, about 3.4 × 2.6 ft. Great above a desk or sofa. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'cornerdiamond', dir: 'cornerdiamond', name: 'The InkWave Corner Diamond', tagline: '28 A5 prints in a diamond that wraps a corner',
      photos: ['cornerdiamond.webp', 'cornerdiamond-sizes.webp'],
      description: 'Twenty-eight InkWave A5 prints in rows of 4, 6, 8, 6 and 4, forming a diamond that folds neatly around a corner. Black, cream, lime and orange designs alternate so the shape stays crisp, about 4.5 × 3.9 ft across two walls. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' },
    { layout: 'hangout', dir: 'hangout', name: 'The InkWave Hangout', tagline: '25 prints in mixed sizes, A3 to A6',
      photos: ['hangout.webp', 'hangout-sizes.webp'],
      description: 'A relaxed, lived-in gallery wall: 25 InkWave prints in two loose clusters, with 3 big A3s, 9 A4s, 6 A5s and 7 small A6s (one of them landscape). Black, cream, lime and orange designs mix so no two neighbours match. About 5.9 × 3.9 ft, made for the wall beside a bed or desk. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.' }
  ];
  const startersLeft = () => STARTERS.filter(st => layouts().some(l => l.id === st.layout) && !(store() || []).some(x => x.layout === st.layout));
  async function addStarter(btn) {
    const st = STARTERS.find(k => k.layout === btn.dataset.wsStarter), list = store(), l = st && layouts().find(k => k.id === st.layout);
    if (!list || !l || btn.disabled) return;
    btn.disabled = true;
    const get = async path => { const r = await fetch(path, { cache: 'no-store' }); if (!r.ok) throw new Error(`Could not load ${path}`); return r.blob(); };
    try {
      const x = { id: `ws-${Date.now().toString(36)}`, name: st.name, tagline: st.tagline, description: st.description, layout: st.layout, active: true, spots: [], gallery: [] };
      fit(x);
      for (let i = 0; i < l.spots.length; i++) { btn.textContent = `Uploading poster ${i + 1}/${l.spots.length}…`; x.spots[i] = await saveOwnImage(await get(`assets/walls/${st.dir}/${String(i + 1).padStart(2, '0')}.webp`)); }
      for (let k = 0; k < st.photos.length; k++) { btn.textContent = `Uploading photo ${k + 1}/${st.photos.length}…`; x.gallery.push(await saveOwnImage(await get(`assets/walls/${st.photos[k]}`), true)); }
      list.unshift(x); openId = x.id;
      say(`${st.name} added. Press Save all changes to put it on the website.`);
    } catch (err) { alert(err.message || 'The wall could not be added.'); }
    render();
  }

  let openId = null;                       // setup being edited
  let pick = null;                         // { id, spot } while the poster picker is open
  let pickQuery = '', pickCat = '';

  // ---- Card pictures: one small finished image of each wall for the homepage ----
  // (the website then downloads ~60 KB per card instead of every poster of every wall)
  const coverSig = x => `${x.layout}|${(x.spots || []).join(',')}`;
  const needsCover = x => { const l = layoutOf(x); return x.spots && x.spots.length === l.spots.length && x.spots.every(v => isOwn(v) || product(v)) && x.coverSig !== coverSig(x); };
  const loadImg = (src, cors) => new Promise((res, rej) => { const im = new Image(); if (cors) im.crossOrigin = 'anonymous'; im.onload = () => res(im); im.onerror = () => rej(new Error('image')); im.src = src; });
  function homography(q) {                       // unit square -> quad (Heckbert)
    const [x0, y0, x1, y1, x2, y2, x3, y3] = q;
    const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g = 0, h = 0;
    if (Math.abs(sx) < 1e-9 && Math.abs(sy) < 1e-9) { a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0; }
    else { const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, den = dx1 * dy2 - dx2 * dy1;
      g = (sx * dy2 - dx2 * sy) / den; h = (dx1 * sy - sx * dy1) / den;
      a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0; d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0; }
    return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]; };
  }
  function tri(ctx, img, s0, s1, s2, d0, d1, d2) {   // draw source triangle s -> dest triangle d
    const [x0, y0] = s0, [x1, y1] = s1, [x2, y2] = s2, den = x0 * (y2 - y1) - x1 * y2 + x2 * y1 + (x1 - x2) * y0;
    if (!den) return;
    const m11 = -(y0 * (d2[0] - d1[0]) - y1 * d2[0] + y2 * d1[0] + (y1 - y2) * d0[0]) / den;
    const m12 = (y1 * d2[1] + y0 * (d1[1] - d2[1]) - y2 * d1[1] + (y2 - y1) * d0[1]) / den;
    const m21 = (x0 * (d2[0] - d1[0]) - x1 * d2[0] + x2 * d1[0] + (x1 - x2) * d0[0]) / den;
    const m22 = -(x1 * d2[1] + x0 * (d1[1] - d2[1]) - x2 * d1[1] + (x2 - x1) * d0[1]) / den;
    const dx = (x0 * (y2 * d1[0] - y1 * d2[0]) + y0 * (x1 * d2[0] - x2 * d1[0]) + (x2 * y1 - x1 * y2) * d0[0]) / den;
    const dy = (x0 * (y2 * d1[1] - y1 * d2[1]) + y0 * (x1 * d2[1] - x2 * d1[1]) + (x2 * y1 - x1 * y2) * d0[1]) / den;
    // grow the clip a hair so neighbouring triangles leave no seams
    const cx = (d0[0] + d1[0] + d2[0]) / 3, cy = (d0[1] + d1[1] + d2[1]) / 3, g = p => [p[0] + Math.sign(p[0] - cx) * 0.6, p[1] + Math.sign(p[1] - cy) * 0.6];
    const [a, b, c] = [g(d0), g(d1), g(d2)];
    ctx.save(); ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.lineTo(c[0], c[1]); ctx.closePath(); ctx.clip();
    ctx.transform(m11, m12, m21, m22, dx, dy); ctx.drawImage(img, 0, 0); ctx.restore();
  }
  async function makeCover(x) {
    const l = layoutOf(x), LONG = 720;
    const W = l.aspect >= 1 ? LONG : Math.round(LONG * l.aspect), H = l.aspect >= 1 ? Math.round(LONG / l.aspect) : LONG;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    ctx.drawImage(await loadImg(l.image), 0, 0, W, H);
    for (let i = 0; i < l.spots.length; i++) {
      const s = l.spots[i], v = x.spots[i];
      let img; try { img = await loadImg(isOwn(v) ? own.get(ownId(v)) : thumb(product(v)?.image, 700), !isOwn(v)); } catch { continue; }
      const q = s.q ? s.q.map((n, k) => n / 100 * (k % 2 ? H : W)) : null;
      const bx = s.x / 100 * W, by = s.y / 100 * H, bw = s.bw / 100 * W, bh = s.bh / 100 * H;
      const ar = q ? s.h / s.w : bh / bw;                              // frame shape (height / width)
      const fw = Math.max(24, Math.round(q ? Math.hypot(q[2] - q[0], q[3] - q[1]) * 1.5 : bw * 1.5)), fh = Math.round(fw * ar);
      const fr = document.createElement('canvas'); fr.width = fw; fr.height = fh;
      const fc = fr.getContext('2d');
      const r = Math.max(fw / img.naturalWidth, fh / img.naturalHeight);      // cover crop
      fc.drawImage(img, (fw - img.naturalWidth * r) / 2, (fh - img.naturalHeight * r) / 2, img.naturalWidth * r, img.naturalHeight * r);
      if (s.light) {                                                    // the room's light, like the website
        const gr = fc.createLinearGradient(0, 0, 0, fh), c = a => `rgb(${a.map(n => Math.round(n * 255)).join(',')})`;
        gr.addColorStop(0, c(s.light.slice(0, 3))); gr.addColorStop(1, c(s.light.slice(3)));
        fc.globalCompositeOperation = 'multiply'; fc.fillStyle = gr; fc.fillRect(0, 0, fw, fh);
      }
      const pts = q ? [[q[0], q[1]], [q[2], q[3]], [q[4], q[5]], [q[6], q[7]]] : [[bx, by], [bx + bw, by], [bx + bw, by + bh], [bx, by + bh]];
      ctx.save(); ctx.shadowColor = 'rgba(20,12,8,.32)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2; ctx.fillStyle = '#222';
      ctx.beginPath(); pts.forEach((p, k) => ctx[k ? 'lineTo' : 'moveTo'](p[0], p[1])); ctx.closePath(); ctx.fill(); ctx.restore();
      if (!q) { ctx.drawImage(fr, bx, by, bw, bh); continue; }
      const map = homography(q), N = 8;
      for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
        const u0 = a / N, u1 = (a + 1) / N, v0 = b / N, v1 = (b + 1) / N;
        const S = (u, v) => [u * fw, v * fh];
        tri(ctx, fr, S(u0, v0), S(u1, v0), S(u1, v1), map(u0, v0), map(u1, v0), map(u1, v1));
        tri(ctx, fr, S(u0, v0), S(u1, v1), S(u0, v1), map(u0, v0), map(u1, v1), map(u0, v1));
      }
    }
    let out = '', qual = 0.82;
    for (let k = 0; k < 6; k++) { out = cv.toDataURL('image/webp', qual); if (!out.startsWith('data:image/webp')) out = cv.toDataURL('image/jpeg', qual); if (out.length <= 120000) break; qual -= 0.08; }
    return out;
  }
  window.inkwaveMakeWallCover = makeCover;

  // ---- Wall posters -> individual shop products ----
  const wallPosterIds = () => [...new Set((store() || []).flatMap(x => (x.spots || []).filter(isOwn).map(ownId)))];
  const listedIds = () => new Set(productsList().map(p => p.fromWall).filter(Boolean));
  async function loadOwn(ids, tick) {
    const need = ids.filter(id => !own.get(id));
    for (let k = 0; k < need.length; k += 24) {
      const m = await fb().loadWallMedia(need.slice(k, k + 24)); Object.entries(m).forEach(([a, v]) => v && own.set(a, v));
      tick && tick(Math.min(need.length, k + 24), need.length);
    }
  }
  async function smallCopy(src, px = 200) {
    const im = await loadImg(src); const r = Math.min(1, px / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(im.naturalWidth * r)); c.height = Math.max(1, Math.round(im.naturalHeight * r));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); return c.toDataURL('image/webp', 0.72);
  }
  async function exportPosters(btn) {
    if (!fb()?.loadWallMedia) { say('Firebase is not ready yet. Wait a moment and try again.'); return; }
    const old = btn.textContent;
    try {
      const ids = wallPosterIds();
      await loadOwn(ids, (n, t) => { btn.textContent = `LOADING ${n} / ${t}…`; });
      const posters = {};
      for (let k = 0; k < ids.length; k++) { if (own.get(ids[k])) posters[ids[k]] = await smallCopy(own.get(ids[k])); if (k % 20 === 0) btn.textContent = `PREPARING ${k} / ${ids.length}…`; }
      const prods = [];
      const plist = productsList().filter(p => !p.fromWall);
      if (fb().loadProductMedia) { try { const m = await fb().loadProductMedia(plist.filter(p => !String(p.image || '').startsWith('data:')).map(p => p.id)); plist.forEach(p => { const v = m[p.id]; const img = typeof v === 'string' ? v : v?.image; if (img && !p.image) p.image = img; }); } catch {} }
      for (const p of plist) { let t = ''; try { if (String(p.image || '').startsWith('data:')) t = await smallCopy(p.image, 120); } catch {} prods.push({ id: p.id, name: p.name, category: p.category, thumb: t }); }
      const out = { kind: 'inkwave-wall-posters', version: 1, made: new Date().toISOString(),
        categories: (data.categories || []).map(c => ({ id: c.id, name: c.name })),
        walls: (store() || []).map(x => ({ id: x.id, name: x.name, tagline: x.tagline, description: x.description, layout: x.layout, genre: x.genre || '', spots: x.spots })),
        listed: [...listedIds()], posters, products: prods };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
      a.download = `inkwave-wall-posters-${new Date().toISOString().slice(0, 10)}.json`; document.body.appendChild(a); a.click(); a.remove();
      say(`Downloaded ${Object.keys(posters).length} wall posters. Send this file to Claude to get titles and descriptions.`);
    } catch (e) { console.error(e); say(e.message || 'Could not prepare the poster file.'); }
    finally { btn.textContent = old; }
  }
  async function importTitles(file, label) {
    let j; try { j = JSON.parse(await file.text()); } catch { say('That is not a titles file.'); return; }
    if (j.kind !== 'inkwave-wall-titles' || !Array.isArray(j.posters)) { say('That is not an InkWave titles file.'); return; }
    if (j.posters.some(p => p && p.media) && !fb()?.loadWallMedia) { say('Firebase is not ready yet. Wait a moment and try again.'); return; }
    const old = label.firstChild.textContent;
    const walls = store() || [], cats = new Set((data.categories || []).map(c => c.id));
    // genres: the file only fills walls that have none yet
    Object.entries(j.walls || {}).forEach(([id, g]) => { const x = walls.find(k => k.id === id); if (x && !x.genre && cats.has(g)) x.genre = g; });
    const wallOf = media => walls.find(x => (x.spots || []).includes(`img:${media}`));
    const done = listedIds(), taken = new Set(productsList().map(p => p.id));
    const doneFiles = new Set(productsList().map(p => p.fromFile).filter(Boolean));
    const sizes = () => Object.fromEntries(['A6', 'A5', 'A4', 'A3'].filter(k => data.commerce?.sizes?.[k]).map(k => [k, { enabled: true, price: Number(data.commerce.sizes[k].price) || 0 }]));
    // entries point at a wall image (media) or carry their own compressed image (image + key)
    const todo = j.posters.filter(p => p && p.name && (p.media ? !done.has(p.media) : (String(p.image || '').startsWith('data:image/') && p.key && !doneFiles.has(p.key))));
    let added = 0, skipped = 0;
    try {
      await loadOwn(todo.filter(p => p.media).map(p => p.media), (n, t) => { label.firstChild.textContent = `LOADING ${n} / ${t}… `; });
      for (const p of todo) {
        const x = p.media ? wallOf(p.media) : null, img = p.media ? own.get(p.media) : p.image, category = (x && x.genre) || p.category;
        if (!img || !category || !cats.has(category)) { skipped++; continue; }
        const slug = String(p.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 55) || 'poster';
        let id = slug, n = 2; while (taken.has(id)) id = `${slug}-${n++}`; taken.add(id);
        data.products.push({ id, name: p.name, category, image: img, badge: '', description: p.description || '', sizes: sizes(), ...(p.media ? { fromWall: p.media } : { fromFile: p.key }) });
        added++;
      }
    } finally { label.firstChild.textContent = old; }
    if (typeof renderAll === 'function') renderAll(); else render();
    say(`${added} posters added to the shop${skipped ? ` (${skipped} skipped: give their wall a genre first, then import again)` : ''}. Press Save all changes to publish.`);
  }
  let coverBusy = false;
  async function makeCovers(btn) {
    if (coverBusy) return;
    if (!fb()?.saveWallMedia) { say('Firebase is not ready yet. Wait a moment and try again.'); return; }
    coverBusy = true;
    const list = (store() || []).filter(needsCover);
    let done = 0, failed = 0;
    try {
      for (const x of list) {
        if (btn) btn.textContent = `MAKING ${done + failed + 1} OF ${list.length}…`;
        try {
          const need = x.spots.filter(isOwn).map(ownId).filter(id => !own.get(id));
          if (need.length) { const m = await fb().loadWallMedia(need); Object.entries(m).forEach(([k, v]) => v && own.set(k, v)); }
          const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
          await fb().saveWallMedia(id, await makeCover(x));
          x.cover = `img:${id}`; x.coverSig = coverSig(x); done++;
        } catch (e) { console.error(e); failed++; }
      }
    } finally { coverBusy = false; }
    render();
    say(`${done} card picture${done === 1 ? '' : 's'} made${failed ? `, ${failed} could not be made` : ''}. Press Save all changes to publish them.`);
  }

  function fit(x) {
    const l = layoutOf(x);
    x.layout = l.id;
    x.spots = Array.from({ length: l.spots.length }, (_, i) => (x.spots || [])[i] || '');
    return l;
  }

  // Warn when an image's shape is far from its frame (its edges get cropped on the site and in print).
  const shapeCache = new Map();
  function checkShapes(root) {
    root.querySelectorAll('[data-ws-src]').forEach(btn => {
      const src = btn.dataset.wsSrc, want = Number(btn.dataset.wsAr);
      const show = r => {
        const off = Math.abs(Math.log(r / want));             // 0 = same shape
        const mark = btn.querySelector('.ws-shape'); if (!mark || !(off > 0.12)) return;
        const lost = Math.round((1 - Math.exp(-off)) * 100);
        mark.hidden = false; mark.textContent = `⚠ ${lost}% cut off`;
        mark.title = `This image is ${r < 1 ? 'landscape' : 'portrait'} ${r.toFixed(2)} but the frame is ${want.toFixed(2)}: about ${lost}% of it will be cropped.`;
        const note = btn.closest('.ws-tools')?.querySelector('.ws-shape-note'); if (note) note.hidden = false;
      };
      if (shapeCache.has(src)) return show(shapeCache.get(src));
      const im = new Image(); im.onload = () => { const r = im.naturalHeight / im.naturalWidth; shapeCache.set(src, r); if (btn.isConnected) show(r); }; im.src = src;
    });
  }
  function render() {
    const root = $('#wallSetupEditor');
    const list = store();
    if (!root || !list) return;
    if (!layouts().length) { root.innerHTML = '<p>Wall layouts did not load. Refresh the page.</p>'; return; }
    ensureOwn(); applyPrices();
    const starter = startersLeft().map(st => { const l = layouts().find(k => k.id === st.layout);
      return `<div class="ws-starter"><div><strong>${esc(st.name)} starter</strong><span>Adds the ${l.posters}-print ${esc(l.name)} wall (${esc(l.short)}) with its posters and ${st.photos.length} product photos, uploaded to Firebase for you. Check it, then press Save all changes.</span></div><button type="button" data-ws-starter="${esc(st.layout)}">+ Add ${esc(st.name.replace(/^The InkWave /, ''))} wall</button></div>`; }).join('');
    const stale = list.filter(needsCover).length;
    const covers = stale ? `<div class="ws-starter ws-covers"><div><strong>⚡ ${stale} wall${stale === 1 ? '' : 's'} need a card picture</strong><span>Makes one small finished picture of each wall for the homepage, so it loads fast. Press it after adding or changing posters, then press Save all changes.</span></div><button type="button" data-ws-covers>Make card pictures</button></div>` : '';
    const ids = wallPosterIds(), left = ids.filter(id => !listedIds().has(id)).length, noGenre = list.filter(x => !x.genre).length;
    const shop = ids.length ? `<div class="ws-starter ws-shop"><div><strong>🛍 Wall posters in the shop: ${ids.length - left} of ${ids.length} listed</strong><span>${noGenre ? `${noGenre} wall${noGenre === 1 ? ' has' : 's have'} no genre yet: pick one in each wall (Edit → Genre). ` : ''}1) Download the poster file and send it to Claude for titles and descriptions. 2) Import the titles file it gives back: every poster becomes a product in its wall's genre. Then Save all changes.</span></div>
      <div class="ws-shop-btns"><button type="button" data-ws-export>1 · Download poster file</button><label class="ws-import">2 · Import titles file<input type="file" data-ws-import accept="application/json,.json" hidden></label></div></div>` : '';
    root.innerHTML = pricesHTML() + covers + shop + starter + (list.length ? list.map((x, i) => card(x, i)).join('') :
      '<div class="ws-empty"><strong>No wall setups yet.</strong><p>Create one, choose a layout, then tap each frame to pick a poster from your catalog.</p></div>');
    checkShapes(root);
  }

  function card(x, i) {
    const l = fit(x);
    const filled = x.spots.filter(v => isOwn(v) || product(v)).length, total = l.spots.length;
    const complete = filled === total;
    const open = openId === x.id;
    const imgs = x.spots.map(v => spotImage(v, 420));
    const cats = (typeof data !== 'undefined' && Array.isArray(data.categories)) ? data.categories : [];
    return `<section class="ws-card ${open ? 'open' : ''}" data-ws="${esc(x.id)}">
      <div class="ws-summary">
        <button type="button" class="ws-thumb" data-ws-toggle="${esc(x.id)}">${(x.gallery || []).length && own.get(ownId(x.gallery[0])) ? `<img class="ws-thumb-photo" src="${esc(own.get(ownId(x.gallery[0])))}" alt="">` : window.inkwaveWallMock(l, imgs)}</button>
        <div class="ws-meta">
          <strong>${esc(x.name || 'Untitled wall')}</strong>
          <span>${esc(l.name)} · ${l.posters} posters · ₹${l.price}${x.genre ? ` · ${esc(catName(x.genre))}` : ' · <b style="color:#b3261e">no genre</b>'}</span>
          <span class="ws-state ${complete ? (x.active !== false ? 'live' : 'off') : 'draft'}">${complete ? (x.active !== false ? 'LIVE ON WEBSITE' : 'HIDDEN') : `DRAFT · ${filled}/${total} spots filled`}</span>
        </div>
        <div class="ws-actions">
          <button type="button" data-ws-toggle="${esc(x.id)}">${open ? 'Close' : 'Edit'}</button>
          <button type="button" data-ws-move="up" data-index="${i}" title="Move up">↑</button>
          <button type="button" data-ws-move="down" data-index="${i}" title="Move down">↓</button>
          <button type="button" class="remove-btn" data-ws-remove="${i}" title="Delete">×</button>
        </div>
      </div>
      ${open ? `<div class="ws-body">
        <div class="ws-fields">
          <div><label>Name shown on the website</label><input data-ws-field="name" value="${esc(x.name)}" placeholder="e.g. Midnight Garage"></div>
          <div><label>Short line (optional)</label><input data-ws-field="tagline" value="${esc(x.tagline)}" placeholder="e.g. Classic cars in black, white and gold"></div>
          <div><label>Genre (shop category)</label><select data-ws-field="genre"><option value="">— choose a genre —</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === x.genre ? 'selected' : ''}>${esc(c.name || c.id)}</option>`).join('')}</select></div>
          <div><label>Layout</label><select data-ws-field="layout">${layouts().map(k => `<option value="${k.id}" ${k.id === l.id ? 'selected' : ''}>${esc(k.name)} · ${k.posters} posters · ₹${k.price}</option>`).join('')}</select></div>
          <div class="ws-check"><label><input type="checkbox" data-ws-field="active" ${x.active !== false ? 'checked' : ''}> Show on website</label></div>
          <div class="ws-wide ws-gallery"><label>Product photos (optional): shown first on the wall page and on the homepage card. Customers swipe through them in this order.</label>
            <div class="ws-gallery-row">${(x.gallery || []).map((v, k) => `<figure><img src="${esc(own.get(ownId(v)) || '')}" alt=""><figcaption>${k + 1}</figcaption>
              <span>${k ? `<button type="button" data-ws-gmove="${k}" title="Move earlier">←</button>` : ''}<button type="button" data-ws-gdel="${k}" title="Remove">×</button></span></figure>`).join('')}
              <label class="ws-gallery-add">+ ADD PHOTOS<input type="file" data-ws-gallery accept="image/png,image/jpeg,image/webp" multiple hidden></label></div></div>
          <div class="ws-wide"><label>Description on the wall page (optional — leave empty for an automatic one)</label><textarea data-ws-field="description" rows="3" placeholder="e.g. Built around a gold-on-black Mustang panorama, with vintage racing prints either side.">${esc(x.description)}</textarea></div>
        </div>
        <div class="ws-editor">
          <div class="ws-wall">${window.inkwaveWallMock(l, imgs, { spotAttr: 'ws-spot', numbers: true })}</div>
          <div class="ws-tools">
            <p><b>Tap a frame</b> to choose a poster from your catalog, upload an image from your computer, or paste a Pinterest link. The big split frames print one image across several sheets, so use landscape artwork there.</p>
            <div class="ws-fill"><select data-ws-fillcat>${cats.map(c => `<option value="${esc(c.id)}">${esc(c.name || c.id)}</option>`).join('')}</select><button type="button" data-ws-fill>Fill empty frames</button></div>
            <label class="ws-bulk">⬆ Upload posters for empty frames<input type="file" data-ws-bulk accept="image/png,image/jpeg,image/webp" multiple hidden></label>
            <p class="ws-bulk-note">Pick several files at once: they fill the empty frames in number order.</p>
            <button type="button" data-ws-clear>Clear all posters</button>
            <p class="ws-shape-note" hidden>⚠ Some images are a different shape from their frame, so their edges will be cut off (on the website and in print). Use images in the frame's shape: about 1 : 1.41 for A-size posters.</p>
            <ol class="ws-spot-list">${l.spots.map((s, k) => { const lab = spotLabel(x.spots[k]); return `<li><button type="button" data-ws-spot="${k}" ${imgs[k] ? `data-ws-src="${esc(imgs[k])}" data-ws-ar="${(s.h / s.w).toFixed(4)}"` : ''}><em>${k + 1}</em><span>${s.split ? `${s.cols * s.rows}-pc ${s.size} split` : s.size}${s.land ? ' landscape' : ''}</span><b>${lab ? esc(lab) : '— choose image —'}</b><i class="ws-shape" hidden></i></button></li>`; }).join('')}</ol>
          </div>
        </div>
      </div>` : ''}
    </section>`;
  }

  function renderPicker() {
    let modal = $('#wsPicker');
    if (!pick) { if (modal) modal.hidden = true; return; }
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'wsPicker'; modal.className = 'ws-picker';
      document.body.appendChild(modal);
    }
    const x = store().find(k => k.id === pick.id); if (!x) { pick = null; return renderPicker(); }
    const l = layoutOf(x), s = l.spots[pick.spot];
    const cats = (typeof data !== 'undefined' && Array.isArray(data.categories)) ? data.categories : [];
    const ql = pickQuery.trim().toLowerCase();
    const list = productsList().filter(p => p && p.image && (!pickCat || p.category === pickCat) &&
      (!ql || `${p.name} ${p.id} ${p.category}`.toLowerCase().includes(ql))).slice(0, 120);
    modal.hidden = false;
    modal.innerHTML = `<div class="ws-picker-backdrop" data-ws-close></div>
      <div class="ws-picker-card">${isOwn(x.spots[pick.spot]) ? '' : ''}
        <div class="ws-picker-head"><strong>Frame ${pick.spot + 1} · ${s.split ? `${s.cols * s.rows}-piece ${s.size} split` : s.size}</strong><button type="button" data-ws-close>×</button></div>
        <div class="ws-picker-own">
          <label class="ws-own-upload">⬆ UPLOAD FROM COMPUTER<input type="file" id="wsOwnFile" accept="image/png,image/jpeg,image/webp" hidden></label>
          <form class="ws-own-pin" id="wsOwnPin"><input type="url" id="wsOwnPinInput" placeholder="…or paste a Pinterest link" inputmode="url"><button type="submit" id="wsOwnPinBtn">ADD FROM PINTEREST</button></form>
          <p class="ws-pick-error" id="wsPickError"></p>
          ${s.split ? `<p class="ws-pick-tip">This frame prints one image across ${s.cols * s.rows} ${s.size} sheets (${Math.round(s.w)} × ${Math.round(s.h)} cm), so upload a large, sharp, ${s.w > s.h ? 'landscape' : 'portrait'} image.</p>` : ''}
        </div>
        <div class="ws-picker-or"><span>OR PICK FROM YOUR CATALOG</span></div>
        <div class="ws-picker-filters"><input id="wsPickQuery" type="search" placeholder="Search posters by name or ID" value="${esc(pickQuery)}">
          <select id="wsPickCat"><option value="">All categories</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === pickCat ? 'selected' : ''}>${esc(c.name || c.id)}</option>`).join('')}</select></div>
        <div class="ws-picker-grid">${list.length ? list.map(p => `<button type="button" class="${String(x.spots[pick.spot]) === String(p.id) ? 'on' : ''}" data-ws-pick="${esc(p.id)}"><img src="${esc(thumb(p.image, 300))}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${esc(p.name)}</span></button>`).join('') : '<p>No posters match.</p>'}</div>
        <div class="ws-picker-foot"><span>${list.length === 120 ? 'Showing the first 120 — search to narrow down' : `${list.length} posters`}</span>${x.spots[pick.spot] ? '<button type="button" data-ws-unpick>Empty this frame</button>' : ''}</div>
      </div>`;
  }

  function setupById(el) { const c = el.closest('[data-ws]'); return c ? store().find(k => k.id === c.dataset.ws) : null; }

  document.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('#addWallSetup')) {
      const list = store(); if (!list) return;
      const x = { id: `ws-${Date.now().toString(36)}`, name: '', tagline: '', description: '', layout: 'large', active: true, spots: [] };
      fit(x); list.push(x); openId = x.id; render();
      say('New wall setup added. Choose its posters, then Save all changes.');
      return;
    }
    if (t.closest('[data-ws-starter]')) { addStarter(t.closest('[data-ws-starter]')); return; }
    if (t.closest('[data-ws-covers]')) { makeCovers(t.closest('[data-ws-covers]')); return; }
    if (t.closest('[data-ws-export]')) { exportPosters(t.closest('[data-ws-export]')); return; }
    const gm = t.closest('[data-ws-gmove]');
    if (gm) { const x = setupById(gm), k = +gm.dataset.wsGmove; if (x && k > 0) { [x.gallery[k - 1], x.gallery[k]] = [x.gallery[k], x.gallery[k - 1]]; render(); } return; }
    const gd = t.closest('[data-ws-gdel]');
    if (gd) { const x = setupById(gd); if (x) { x.gallery.splice(+gd.dataset.wsGdel, 1); render(); say('Photo removed. Press Save all changes to publish.'); } return; }
    const tog = t.closest('[data-ws-toggle]');
    if (tog) { openId = openId === tog.dataset.wsToggle ? null : tog.dataset.wsToggle; render(); return; }
    const mv = t.closest('[data-ws-move]');
    if (mv) { const list = store(), i = +mv.dataset.index, j = mv.dataset.wsMove === 'up' ? i - 1 : i + 1; if (j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; render(); } return; }
    const rm = t.closest('[data-ws-remove]');
    if (rm) { const list = store(), i = +rm.dataset.wsRemove; if (confirm(`Delete the wall setup "${list[i]?.name || 'Untitled'}"? It disappears from the website after you save.`)) { list.splice(i, 1); render(); } return; }
    const spot = t.closest('[data-ws-spot]');
    if (spot) { const x = setupById(spot); if (x) { pick = { id: x.id, spot: +spot.dataset.wsSpot }; pickQuery = ''; renderPicker(); setTimeout(() => $('#wsPickQuery')?.focus(), 30); } return; }
    if (t.closest('[data-ws-close]')) { pick = null; renderPicker(); return; }
    const pk = t.closest('[data-ws-pick]');
    if (pk && pick) {
      const x = store().find(k => k.id === pick.id);
      if (x) { x.spots[pick.spot] = pk.dataset.wsPick; const l = layoutOf(x); const next = x.spots.findIndex((id, k) => k > pick.spot && !id); pick = next >= 0 && next < l.spots.length ? { id: x.id, spot: next } : null; render(); renderPicker(); }
      return;
    }
    if (t.closest('[data-ws-unpick]') && pick) { const x = store().find(k => k.id === pick.id); if (x) x.spots[pick.spot] = ''; pick = null; render(); renderPicker(); return; }
    const fill = t.closest('[data-ws-fill]');
    if (fill) {
      const x = setupById(fill); if (!x) return;
      const cat = fill.parentElement.querySelector('[data-ws-fillcat]')?.value;
      const used = new Set(x.spots.filter(Boolean));
      const pool = productsList().filter(p => p.category === cat && p.image && !used.has(p.id));
      let n = 0;
      x.spots = x.spots.map(id => id || (pool[n] ? pool[n++].id : ''));
      render(); say(n ? `Filled ${n} frame${n === 1 ? '' : 's'}.` : 'No more posters in that category.');
      return;
    }
    const clr = t.closest('[data-ws-clear]');
    if (clr) { const x = setupById(clr); if (x && confirm('Remove every poster from this setup?')) { x.spots = x.spots.map(() => ''); render(); } return; }
  });

  document.addEventListener('input', e => {
    const pr = e.target.closest('[data-ws-price]');
    if (pr) {
      const id = pr.dataset.wsPrice, v = String(pr.value).trim(), n = Math.round(Number(v));
      if (!v) delete prices()[id]; else if (Number.isFinite(n) && n >= 49 && n <= 20000) prices()[id] = n; else return;
      applyPrices(); say('Price updated. Press Save all changes to publish it.');
      document.querySelectorAll('.ws-card .ws-meta span:first-of-type').forEach(sp => { const c = store().find(k => k.id === sp.closest('[data-ws]')?.dataset.ws); if (c) { const l = layoutOf(c); sp.textContent = `${l.name} · ${l.posters} posters · ₹${l.price}`; } });
      return;
    }
    const f = e.target.closest('[data-ws-field]');
    if (f) {
      const x = setupById(f); if (!x) return;
      const k = f.dataset.wsField;
      if (k === 'active') x.active = f.checked;
      else if (k === 'genre') { x.genre = f.value; render(); }
      else if (k === 'layout') { x.layout = f.value; fit(x); render(); }
      else { x[k] = f.value; const c = f.closest('.ws-card')?.querySelector('.ws-meta strong'); if (c && k === 'name') c.textContent = f.value || 'Untitled wall'; }
      if (k === 'active') render();
      return;
    }
    if (e.target.id === 'wsPickQuery') { pickQuery = e.target.value; const pos = e.target.selectionStart; renderPicker(); const i = $('#wsPickQuery'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }
  });
  document.addEventListener('change', e => {
    if (e.target.id === 'wsPickCat') { pickCat = e.target.value; renderPicker(); }
    if (e.target.matches('[data-ws-gallery]')) { const x = setupById(e.target); if (x) addGallery(x, [...e.target.files], e.target.closest('label')); return; }
    if (e.target.matches('[data-ws-import]')) { const f = e.target.files[0]; if (f) importTitles(f, e.target.closest('label')); e.target.value = ''; return; }
    if (e.target.matches('[data-ws-bulk]')) { const x = setupById(e.target); if (x) bulkFill(x, [...e.target.files], e.target.closest('label')); return; }
    if (e.target.id === 'wsOwnFile') { const f = e.target.files[0]; if (f) useImage(async () => f, e.target.closest('label'), 'SAVING IMAGE…'); }
  });
  document.addEventListener('submit', e => {
    if (e.target.id !== 'wsOwnPin') return;
    e.preventDefault();
    const link = $('#wsOwnPinInput')?.value;
    useImage(() => pinterestBlob(link), $('#wsOwnPinBtn'), 'GETTING IMAGE…');
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pick) { pick = null; renderPicker(); } });

  window.renderWallSetupsAdmin = render;
})();
