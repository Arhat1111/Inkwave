/* InkWave · Build Your Wall (v3)
 * Needs: js/wall-layouts-v3.js and js/app-v113.js loaded first (uses state, saveCart,
 * showToast, openCart, formatINR, escapeHTML, paymentApi from the app).
 *
 * The customer fills SPOTS. A split spot takes one photo, which is cropped to the
 * whole panel and sliced into print-ready sheets here in the browser, so the admin
 * panel receives one file per printed sheet.
 */
(function () {
  const layouts = window.INKWAVE_WALL_LAYOUTS || [];
  if (!layouts.length) return;

  // Print-ready pixels per sheet (portrait; swapped for landscape sheets).
  const TARGET = {
    A3: { w: 1600, h: 2263, maxChars: 820000 },
    A4: { w: 1300, h: 1838, maxChars: 700000 },
    A5: { w: 1000, h: 1414, maxChars: 480000 },
    A6: { w: 760, h: 1072, maxChars: 300000 }
  };
  const PREVIEW_PX = 900;
  // Same threshold the bag uses (admin setting), read at render time.
  const freeAt = () => (typeof siteData !== 'undefined' && Number(siteData?.settings?.freeShippingAbove)) || 300;

  // wall.spots[i] = null, or { preview, pieces: [dataURL…], lowRes, src }
  // A ready-made (catalog) spot also has: catalog { id, name }, display (Drive URL shown
  // while it loads) and state 'loading' | 'ready' | 'failed'.
  const wall = { layoutId: (layouts.find(l => l.id === 'large') || layouts[0]).id, spots: [], busy: new Set(), theme: null, setup: null, run: 0 };
  let activeSpot = -1;
  const q = s => document.querySelector(s);

  const layout = () => layouts.find(l => l.id === wall.layoutId) || layouts[0];
  const filled = () => wall.spots.filter(Boolean).length;
  const ready = () => wall.spots.length > 0 && wall.spots.every(x => x && Array.isArray(x.pieces));
  const preparing = () => wall.spots.filter(x => x && x.catalog && x.state === 'loading').length;
  const pct = (v, total) => `${(v / total) * 100}%`;

  // When switching layout, keep photos by matching kind of spot first (splits to
  // splits, singles to singles), so a hero image stays a hero image.
  function resizeSpots(prevLayout) {
    const l = layout();
    const old = (prevLayout ? prevLayout.spots : []).map((s, i) => wall.spots[i] && !wall.spots[i].catalog && wall.spots[i].src ? { split: s.split, src: wall.spots[i].src, lowRes: wall.spots[i].lowRes } : null).filter(Boolean);
    const next = Array(l.spots.length).fill(null);
    const pending = [];
    const take = wantSplit => { const k = old.findIndex(o => o.split === wantSplit); return k < 0 ? null : old.splice(k, 1)[0]; };
    l.spots.forEach((s, i) => { const o = take(s.split) || take(!s.split); if (o) pending.push([i, o]); });
    wall.spots = next;
    if (old.length) showToast(`This layout has ${l.spots.length} spots, so ${old.length} photo${old.length === 1 ? ' was' : 's were'} left out.`, 4500);
    // Re-crop moved photos for their new spot shape (originals are kept as blobs),
    // one at a time so phones don't run out of memory.
    pending.forEach(([i]) => wall.busy.add(i));
    const id = wall.layoutId;
    if (wall.theme) applyTheme(wall.theme, { keepOwn: true, quiet: true, reserved: pending.map(([i]) => i) });
    (async () => {
      for (const [i, o] of pending) {
        if (wall.layoutId !== id) return;
        wall.busy.delete(i);
        try { await fillSpot(i, o.src); } catch {}
      }
    })();
  }

  async function loadImage(blob) {
    const url = URL.createObjectURL(blob);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('That file could not be opened as an image.'));
        img.src = url;
      });
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  function encode(img, sx, sy, sw, sh, tw, th, maxChars) {
    let scale = Math.min(1, tw / sw), quality = 0.88, out = '';
    for (let attempt = 0; attempt < 12; attempt++) {
      const w = Math.max(1, Math.round(sw * scale)), h = Math.max(1, Math.round(sh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d', { alpha: false });
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
      out = canvas.toDataURL('image/webp', quality);
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', quality);
      if (out.length <= maxChars) break;
      if (quality > 0.56) quality -= 0.08; else scale *= 0.85;
    }
    if (out.length > 900000) throw new Error('This image is too detailed to upload. Try a smaller version.');
    return out;
  }

  // Centre-crop to the spot's whole shape, then cut into its sheets.
  async function prepareSpot(blob, s) {
    if (!blob || !String(blob.type || '').startsWith('image/')) throw new Error('Please choose a JPG, PNG or WebP image.');
    if (blob.size > 15 * 1024 * 1024) throw new Error('Use an image under 15 MB.');
    const img = await loadImage(blob);
    const iw = img.naturalWidth, ih = img.naturalHeight, ratio = s.w / s.h;
    let cw = iw, ch = iw / ratio;
    if (ch > ih) { ch = ih; cw = ih * ratio; }
    const cx = (iw - cw) / 2, cy = (ih - ch) / 2;
    const t = TARGET[s.size] || TARGET.A4;
    const tw = s.land ? t.h : t.w, th = s.land ? t.w : t.h;
    const pw = cw / s.cols, ph = ch / s.rows;
    const pieces = [];
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) {
      pieces.push(encode(img, cx + c * pw, cy + r * ph, pw, ph, tw, th, t.maxChars));
    }
    const preview = s.split ? encode(img, cx, cy, cw, ch, PREVIEW_PX, PREVIEW_PX / ratio, 260000) : pieces[0];
    return { preview, pieces, lowRes: pw < tw * 0.45, src: blob };
  }

  async function fillSpot(index, blob) {
    const s = layout().spots[index];
    wall.busy.add(index); render();
    try {
      const r = await prepareSpot(blob, s);
      if (layout().spots[index] !== s) return; // layout changed while working
      wall.spots[index] = r;
      if (r.lowRes) showToast(`Spot ${index + 1} is a small image, so the ${s.split ? 'big split' : s.size} print may look soft.`, 4500);
    } finally {
      wall.busy.delete(index); render();
    }
  }

  async function fillEmpty(files) {
    const list = [...files].filter(f => String(f.type).startsWith('image/'));
    if (!list.length) return showToast('Choose JPG, PNG or WebP photos.');
    // Fill big split spots first so the first photo becomes the hero.
    const l = layout();
    // Empty spots first, then ready-made posters (the customer's own photos stay).
    const rank = i => (wall.spots[i] ? 1 : 0);
    const empty = l.spots.map((s, i) => (!wall.spots[i] || wall.spots[i].catalog ? { i, split: s.split } : null)).filter(Boolean)
      .sort((a, b) => (rank(a.i) - rank(b.i)) || (b.split - a.split) || (a.i - b.i)).map(x => x.i);
    if (!empty.length) return showToast('Every spot has your photo. Tap a spot to replace it.');
    const use = list.slice(0, empty.length);
    if (list.length > empty.length) showToast(`Only ${empty.length} empty spot${empty.length === 1 ? '' : 's'} left, so the extra photos were skipped.`, 4500);
    for (let k = 0; k < use.length; k++) {
      try { await fillSpot(empty[k], use[k]); } catch (e) { showToast(e.message || 'One photo could not be prepared.', 5000); }
    }
  }

  async function importPinterest(index, link) {
    const value = String(link || '').trim();
    if (!/pin\.it|pinterest\.|pinimg\.com/i.test(value)) throw new Error('Paste a Pinterest link (pin.it/… or pinterest.com/pin/…).');
    if (typeof paymentApi !== 'function') throw new Error('Pinterest import is not available right now. Save the image and upload it.');
    const res = await fetch(paymentApi(`/api/pinterest-image?url=${encodeURIComponent(value)}`), { cache: 'no-store' });
    const type = res.headers.get('Content-Type') || '';
    if (!res.ok || !type.startsWith('image/')) {
      let msg = 'Could not get that pin. Save the image from Pinterest and upload it instead.';
      try { const j = await res.json(); if (j?.error) msg = j.error; } catch {}
      throw new Error(msg);
    }
    await fillSpot(index, await res.blob());
  }

  // ---------- Ready-made walls from the InkWave catalog ----------
  const catalog = () => (typeof products !== 'undefined' && Array.isArray(products) ? products : []);
  const driveId = p => String(p?.driveFileId || (String(p?.image || '').match(/[?&]id=([A-Za-z0-9_-]{20,80})/) || [])[1] || '');
  const BADGE_RANK = { 'Trending': 0, 'Studio Pick': 1, 'New': 2 };
  const badIds = new Set();   // posters whose image would not load this visit
  function themeProducts(cat) {
    return catalog().filter(p => p && p.category === cat && p.active !== false && !p.hidden && !badIds.has(p.id))
      .sort((a, b) => ((BADGE_RANK[a.badge] ?? 3) - (BADGE_RANK[b.badge] ?? 3)) || String(a.id).localeCompare(String(b.id)));
  }
  function themes() {
    const counts = {};
    catalog().forEach(p => { if (p && p.category) counts[p.category] = (counts[p.category] || 0) + 1; });
    const cats = (typeof siteData !== 'undefined' && Array.isArray(siteData?.categories)) ? siteData.categories : [];
    const need = layout().spots.length;
    return Object.keys(counts).filter(c => counts[c] >= need)
      .sort((a, b) => counts[b] - counts[a])
      .map(id => { const c = cats.find(x => x.id === id) || {}; return { id, name: c.name || (typeof categoryName === 'function' ? categoryName(id) : id), image: c.image || '' }; });
  }
  function themesFor(need) {
    const counts = {};
    catalog().forEach(p => { if (p && p.category && p.image) counts[p.category] = (counts[p.category] || 0) + 1; });
    const cats = (typeof siteData !== 'undefined' && Array.isArray(siteData?.categories)) ? siteData.categories : [];
    return Object.keys(counts).filter(c => counts[c] >= need).sort((a, b) => counts[b] - counts[a])
      .map(id => { const c = cats.find(x => x.id === id) || {}; return { id, name: c.name || (typeof categoryName === 'function' ? categoryName(id) : id) }; });
  }
  function renderIdeas() {
    const box = q('#wallIdeas'); if (!box) return;
    const list = themes();
    box.hidden = !list.length;
    if (!list.length) return;
    const thumb = t => t.image ? `<img src="${escapeHTML(typeof optimizedImageUrl === 'function' ? optimizedImageUrl(t.image, 160) : t.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
    box.innerHTML = `<p><b>QUICK FILL</b> · fill the empty spots with posters from a collection, then swap any for your own photo</p>
      <div class="wall-ideas-row">${list.map(t => `<button type="button" class="wall-idea ${wall.theme === t.id ? 'active' : ''}" data-wall-theme="${escapeHTML(t.id)}">${thumb(t)}<span>${escapeHTML(t.name)}</span></button>`).join('')}</div>`;
  }
  async function productBlob(p) {
    // Images stored in Firebase load lazily; give them a few seconds to arrive.
    for (let k = 0; k < 24 && !p.image && !driveId(p); k++) await new Promise(r => setTimeout(r, 250));
    const img = String(p.image || '');
    if (img.startsWith('data:')) return (await fetch(img)).blob();
    const id = driveId(p);
    if (!id) {
      // Other hosts (same site, Firebase Storage…) work when they allow it.
      if (!img) throw new Error('No image');
      const r = await fetch(img, { mode: 'cors' });
      if (!r.ok || !String(r.headers.get('Content-Type') || '').startsWith('image/')) throw new Error('Poster unavailable');
      return r.blob();
    }
    if (typeof paymentApi !== 'function') throw new Error('Offline');
    const res = await fetch(paymentApi(`/api/catalog-image?id=${encodeURIComponent(id)}`));
    if (!res.ok || !String(res.headers.get('Content-Type') || '').startsWith('image/')) throw new Error('Poster unavailable');
    return res.blob();
  }
  async function prepareCatalogSpot(i, entry, run) {
    const s = layout().spots[i];
    const own = entry.product && entry.product.own && String(entry.product.image || '').startsWith('data:');
    if (own && !s.split) {                 // InkWave's own ready-made poster: use it as it is, no slow re-encoding
      wall.spots[i] = { preview: entry.product.image, pieces: [entry.product.image], lowRes: false, src: null, catalog: entry.catalog, display: entry.display, state: 'ready' };
      scheduleRender();
      return;
    }
    try {
      const r = await prepareSpot(await productBlob(entry.product), s);
      if (wall.spots[i] !== entry || wall.run !== run) return;
      wall.spots[i] = { ...r, catalog: entry.catalog, display: entry.display, state: 'ready' };
    } catch {
      if (wall.spots[i] !== entry || wall.run !== run) return;
      badIds.add(entry.catalog.id);
      // Quietly try other posters from the same collection before asking the customer.
      if (!wall.setup && (entry.retries || 0) < 3 && swapPoster(i, { quiet: true, retries: (entry.retries || 0) + 1 })) return;
      entry.state = 'failed';
    }
    scheduleRender();
  }
  function catalogEntry(p) {
    return { catalog: { id: p.id, name: p.name || 'InkWave poster' }, product: p, state: 'loading',
      display: typeof optimizedImageUrl === 'function' ? optimizedImageUrl(p.image || '', 700) : p.image };
  }
  async function applyTheme(cat, opts = {}) {
    const l = layout(), run = ++wall.run;
    let list = themeProducts(cat);
    if (typeof hydrateProductMedia === 'function') { try { await hydrateProductMedia(list.filter(p => !p.image).slice(0, l.spots.length + 6)); } catch {} }
    if (wall.run !== run || layout() !== l) return;
    list = list.filter(p => p.image || driveId(p));
    const reserved = new Set(opts.reserved || []);
    // Keep the customer's own photos; fill empty spots and earlier ready-made posters.
    const targets = l.spots.map((s, i) => i).filter(i => !reserved.has(i) && (!wall.spots[i] || wall.spots[i].catalog))
      .sort((a, b) => (l.spots[b].split - l.spots[a].split) || (a - b));
    if (list.length < targets.length) { if (!opts.quiet) showToast('Not enough posters in that collection for this layout yet.'); return; }
    wall.theme = cat; wall.setup = null;
    targets.forEach((i, k) => { wall.spots[i] = catalogEntry(list[k]); });
    renderIdeas(); render();
    if (!opts.quiet) showToast(`${(themes().find(t => t.id === cat) || {}).name || 'Ready-made'} wall added. Tap any poster to swap it.`, 4000);
    for (const i of targets) {               // one at a time: easy on phones
      if (wall.run !== run) return;
      const entry = wall.spots[i];
      if (entry && entry.catalog && entry.state === 'loading') await prepareCatalogSpot(i, entry, run);
    }
  }
  function swapPoster(i, opts = {}) {
    const cur = wall.spots[i];
    const cat = cur?.catalog ? (cur.product?.category || catalog().find(p => p.id === cur.catalog.id)?.category) : wall.theme;
    if (!cat) return false;
    const used = new Set(wall.spots.filter(x => x && x.catalog).map(x => x.catalog.id));
    const list = themeProducts(cat).filter(p => (p.image || driveId(p)) && !used.has(p.id));
    if (!list.length) { if (!opts.quiet) showToast('No more posters in this collection to swap in.'); return false; }
    const entry = catalogEntry(list[0]);
    entry.retries = opts.retries || 0;
    wall.spots[i] = entry; render();
    if (typeof hydrateProductMedia === 'function' && !list[0].image) hydrateProductMedia([list[0]]).catch(() => {});
    prepareCatalogSpot(i, entry, wall.run);
    return true;
  }


  // ---------- Card animation: frames start blank, posters pop in one by one ----------
  const motionOK = !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const anims = new Map();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(e => {
    const a = anims.get(e.target); if (!a) return;
    a.visible = e.isIntersecting; if (a.visible) a.kick();
  }), { threshold: 0.3 }) : null;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) anims.forEach(a => a.kick()); });
  function sweepAnims() { anims.forEach((a, el) => { if (!el.isConnected) { io && io.unobserve(el); anims.delete(el); } }); }
  // host: element containing a .wall-mock built for layout l. sets: [{ label, images[] }]
  function animateCard(host, l, sets, opts = {}) {
    sweepAnims();
    const mock = host.querySelector('.wall-mock');
    if (!motionOK || !mock || !sets.length) return;
    const spots = [...mock.querySelectorAll('.wm-spot')];
    if (spots.length !== l.spots.length) return;
    // Big split first, then outward from the centre of the wall.
    const order = l.spots.map((s, i) => ({ i, d: (s.split ? -1e3 : 0) + Math.hypot(s.x + s.bw / 2 - 50, s.y + s.bh / 2 - 50) })).sort((a, b) => a.d - b.d).map(o => o.i);
    const pill = document.createElement('span'); pill.className = 'wm-pill'; pill.textContent = opts.pill || 'CHOOSE ANY POSTER';
    const label = document.createElement('span'); label.className = 'wm-label';
    mock.append(pill, label);
    mock.classList.add('wm-anim', 'blank');
    const st = { visible: !io, running: false, k: 0, first: true };
    const alive = () => st.visible && !document.hidden && host.isConnected;
    async function cycle() {
      if (st.running) return;
      st.running = true;
      try {
        while (alive()) {
          const set = sets[st.k % sets.length];
          spots.forEach((sp, i) => {
            let im = sp.querySelector('img');
            if (!im) { im = new Image(); im.alt = ''; im.decoding = 'async'; im.referrerPolicy = 'no-referrer'; sp.prepend(im); }
            if (im.getAttribute('src') !== (set.images[i] || '')) im.src = set.images[i] || '';
          });
          if (st.first || sets.length === 1) {
            mock.classList.add('blank'); label.classList.remove('on');
            await sleep(opts.blank ?? 1200);
            if (!alive()) break;
          }
          st.first = false;
          await Promise.race([Promise.all(spots.map(sp => sp.querySelector('img').decode?.().catch(() => {}))), sleep(2500)]);
          if (!alive()) break;
          mock.classList.remove('blank');
          const gap = Math.max(40, Math.min(110, 1100 / spots.length));
          for (const i of order) { if (!alive()) break; spots[i].classList.add('show'); await sleep(gap); }
          if (!alive()) break;
          if (set.label) { label.textContent = set.label; label.classList.add('on'); }
          await sleep(opts.hold ?? 2800);
          if (!alive()) break;
          // Clear the wall before the next round.
          label.classList.remove('on');
          for (const i of order.slice().reverse()) { spots[i].classList.remove('show'); await sleep(12); }
          await sleep(320);
          st.k++;
        }
      } finally {
        st.running = false;
        if (!host.isConnected) anims.delete(host);
        else if (!alive()) { // paused off-screen: show the finished wall, not a half-filled one
          spots.forEach(sp => sp.classList.add('show')); mock.classList.remove('blank'); st.first = true;
        }
      }
    }
    st.kick = () => { if (alive()) cycle(); };
    anims.set(host, st);
    if (io) io.observe(host); else cycle();
  }
  // Layout cards in "Build your wall": cycle through the strongest poster collections.
  function animateLayoutCards() {
    if (!motionOK) return;
    const img = p => (typeof optimizedImageUrl === 'function' ? optimizedImageUrl(p.image || '', 260) : p.image) || '';
    document.querySelectorAll('.wall-layout-card[data-wall-layout]').forEach(card => {
      const l = layouts.find(k => k.id === card.dataset.wallLayout); if (!l) return;
      const art = card.querySelector('.wall-layout-art'); if (!art || art.dataset.anim === '1') return;
      const n = l.spots.length;
      const sets = themesFor(n).slice(0, 3).map(t => {
        const list = themeProducts(t.id).filter(p => p.image).slice(0, n);
        return list.length === n ? { label: `● ${String(t.name).toUpperCase()} WALL`, images: list.map(img) } : null;
      }).filter(Boolean);
      if (!sets.length) return;
      const fit = l.aspect >= 1.33 ? 'width:100%' : `width:${(l.aspect / 1.33 * 100).toFixed(1)}%`;
      art.dataset.anim = '1';
      art.classList.add('anim');
      art.innerHTML = `<span class="wall-setup-fit" style="${fit}">${window.inkwaveWallMock(l, sets[0].images)}</span>`;
      animateCard(art, l, sets, { pill: 'CHOOSE ANY POSTER', blank: 1300, hold: 2600 });
    });
  }

  // ---------- Landing section: category chips + animated wall ----------
  function renderHero() {
    const chips = q('#heroChips');
    const cats = (typeof siteData !== 'undefined' && Array.isArray(siteData?.categories)) ? siteData.categories : [];
    if (chips && cats.length && !chips.dataset.done) {
      chips.dataset.done = '1';
      const thumb = c => c.image ? `<img src="${escapeHTML(typeof optimizedImageUrl === 'function' ? optimizedImageUrl(c.image, 120) : c.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
      const links = cats.slice(0, 12).map(c => `<a class="hero2-chip" href="products.html?category=${encodeURIComponent(c.id)}">${thumb(c)}${escapeHTML(c.name || c.id)}</a>`).join('');
      chips.querySelector('.hero2-chip-custom')?.insertAdjacentHTML('afterend', links);
    }
    const host = q('#heroWall');
    if (!host || host.dataset.anim === '1' || !motionOK) return;
    const l = layouts.find(k => k.id === 'hero'); if (!l) return;
    const img = p => (typeof optimizedImageUrl === 'function' ? optimizedImageUrl(p.image || '', 300) : p.image) || '';
    const n = l.spots.length;
    const sets = themesFor(n).slice(0, 4).map(t => {
      const list = themeProducts(t.id).filter(p => p.image).slice(0, n);
      return list.length === n ? { label: `● ${String(t.name).toUpperCase()} WALL`, images: list.map(img) } : null;
    }).filter(Boolean);
    if (!sets.length) return;                 // keep the room photo until posters are available
    host.dataset.anim = '1';
    const box = window.matchMedia && matchMedia('(min-width:761px)').matches ? 1.1 : 1.18;
    const fit = l.aspect >= box ? 'width:100%' : `width:${(l.aspect / box * 100).toFixed(1)}%`;
    host.innerHTML = `<span class="wall-setup-fit" style="${fit}">${window.inkwaveWallMock(l, sets[0].images)}</span>`;
    animateCard(host, l, sets, { pill: 'CHOOSE ANY POSTER', blank: 900, hold: 2800 });
  }

  // ---------- Ready-made wall setups (curated in the admin panel) ----------
  // siteData.settings.wallSetups = [{ id, name, tagline, layout, active, spots: [productId…] }]
  const setupMediaAsked = new Set();
  // Images the admin uploaded for a setup ("img:<id>" spots), loaded from Firebase.
  // Only what is on screen is downloaded: the first photo of each card on the homepage,
  // and a wall's own posters + photos once its page is opened (or a card is about to be tapped).
  const wallImgs = new Map(), wallImgAsked = new Set();
  const imgIds = list => (Array.isArray(list) ? list : []).map(v => String(v || '')).filter(v => v.startsWith('img:')).map(v => v.slice(4));
  const rawSetups = () => (typeof siteData !== 'undefined' && Array.isArray(siteData?.settings?.wallSetups)) ? siteData.settings.wallSetups : [];
  let wallImgsTimer = 0;
  function fetchWallImgs(ids) {
    const fbs = window.INKWAVES_FIREBASE;
    if (!fbs?.loadWallMedia) return;
    const need = [...new Set(ids)].filter(id => id && !wallImgAsked.has(id));
    if (!need.length) return;
    need.forEach(id => wallImgAsked.add(id));
    fbs.loadWallMedia(need).then(m => {
      Object.entries(m).forEach(([k, v]) => v && wallImgs.set(k, v));
      // anything that did not come back is asked for again a little later
      const gone = need.filter(id => !wallImgs.has(id));
      if (gone.length) setTimeout(() => { gone.forEach(id => wallImgAsked.delete(id)); document.querySelectorAll('[data-cover]:not([data-painted])').forEach(el => gone.includes(el.dataset.cover) && coverIO && coverIO.observe(el)); }, 8000);
      paintCovers();
      clearTimeout(wallImgsTimer);
      wallImgsTimer = setTimeout(() => { if (pageState.open || pageState.waiting) refreshOpenWall(); }, 40);
    }).catch(() => need.forEach(id => wallImgAsked.delete(id)));
  }
  // A card's picture: the small card picture made in the admin panel, else its first product photo.
  const coverId = x => imgIds([x.cover])[0] || imgIds(x.gallery)[0] || '';
  const coverIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => {
    if (!e.isIntersecting) return; coverIO.unobserve(e.target); fetchWallImgs([e.target.dataset.cover]);
  }), { rootMargin: '300px 600px' }) : null;
  function paintCovers(root = document) {
    root.querySelectorAll('[data-cover]').forEach(el => {
      const src = wallImgs.get(el.dataset.cover); if (!src || el.dataset.painted) return;
      el.dataset.painted = '1'; el.style.setProperty('--wsp', `url('${src}')`);
      const im = el.querySelector('img'); if (im) im.src = src;
      el.classList.add('own');
    });
  }
  function watchCovers(root) {
    if (!root) return;
    root.querySelectorAll('[data-cover]').forEach(el => { if (wallImgs.has(el.dataset.cover)) return; if (coverIO) coverIO.observe(el); else fetchWallImgs([el.dataset.cover]); });
    paintCovers(root);
  }
  function loadSetupImgs(id) {
    const x = rawSetups().find(k => k && String(k.id) === String(id));
    if (!x) return;
    const ids = [...imgIds(x.spots), ...imgIds(x.gallery)];
    for (let k = 0; k < ids.length; k += 4) fetchWallImgs(ids.slice(k, k + 4));
  }
  function setupList() {
    const raw = rawSetups();
    const byId = new Map(catalog().map(p => [String(p.id), p]));
    return raw.filter(x => x && x.active !== false).map(x => {
      const l = layouts.find(k => k.id === x.layout);
      if (!l) return null;
      const items = l.spots.map((_, i) => {
        const v = String((x.spots || [])[i] || '');
        if (v.startsWith('img:')) { const src = wallImgs.get(v.slice(4)); return src ? { id: v, name: x.name || 'InkWave design', image: src, category: null, own: true } : null; }
        return byId.get(v) || null;
      });
      const complete = items.every(Boolean);
      // Product photos uploaded in the admin panel (shown first on the wall page); those still loading are skipped.
      const gallery = imgIds(x.gallery).map(id => wallImgs.get(id)).filter(Boolean).map((src, k) => ({ src, alt: `${x.name || l.name} · photo ${k + 1}` }));
      return { ...x, l, items, complete, gallery: gallery.length ? gallery : null, coverId: coverId(x) };
    }).filter(Boolean);
  }
  // A wall page opened before its posters arrived fills its editor as soon as they do.
  function refreshOpenWall() {
    if (pageState.waiting && openWallPage(pageState.waiting)) { pageState.waiting = null; return; }
    // A link to a wall that no longer exists: once the store has loaded, show the homepage instead.
    if (pageState.waiting && typeof siteData !== 'undefined' && siteData?.__live && !rawSetups().some(k => k && String(k.id) === String(pageState.waiting))) {
      pageState.waiting = null;
      document.documentElement.classList.remove('wp-boot');
    }
    if (!pageState.open || pageState.mode !== 'setup') return;
    const x = setupList().find(k => String(k.id) === String(pageState.id));
    if (!x) return;
    if (pageState.pending === x.id) fillPending(x);
  }
  function fillPending(x) {
    if (wall.setup?.id !== x.id || wall.layoutId !== x.l.id) return;
    let added = false;
    x.items.forEach((p, i) => { if (p && !wall.spots[i]) { wall.spots[i] = catalogEntry(p); added = true; } });
    if (x.complete) { pageState.pending = null; renderWallPage(x); q('#wallHint').textContent = ''; }
    if (!added) return;
    renderPicker(); scheduleRender();
    const run = wall.run;
    if (wall.prepping === run) return;                 // one worker per wall
    wall.prepping = run;
    (async () => {
      try {
        for (let again = true; again;) {
          again = false;
          for (let i = 0; i < wall.spots.length; i++) {
            if (wall.run !== run) return;
            const e = wall.spots[i];
            if (e && e.catalog && e.state === 'loading') { await prepareCatalogSpot(i, e, run); again = true; }
          }
        }
      } finally { if (wall.prepping === run) wall.prepping = 0; }
    })();
  }
  // Card art: a built-in wall shows its photo; the others draw the layout with their posters.
  // Card art: the layout's room picture at once, swapped for the wall's own card picture when it arrives.
  function setupArt(x) {
    const id = x.coverId, have = id && wallImgs.get(id), src = escapeHTML(have || x.l.card || x.l.image);
    return `<span class="wall-setup-photo${have ? ' own' : ''}"${id ? ` data-cover="${escapeHTML(id)}"` : ''} style="--wsp:url('${src}')"><img src="${src}" alt="${escapeHTML(x.name || x.l.name)}" loading="lazy" decoding="async"></span>`;
  }
  let setupGenre = '';
  function renderSetups() {
    const sec = q('#wall-setups'), grid = q('#wallSetupGrid');
    if (!sec || !grid) return;
    let list = setupList();
    const loaded = typeof siteData !== 'undefined' && siteData && siteData.__live;
    const pendingCards = rawSetups().filter(x => x && x.active !== false).length - list.length;
    // Until the store has loaded (or while card photos are still on their way) show placeholder cards.
    if (!list.length) {
      const expect = loaded ? pendingCards : 4;
      sec.hidden = !expect;
      grid.dataset.sig = '';
      if (expect && !grid.querySelector('.wall-setup-skel')) grid.innerHTML = Array.from({ length: Math.min(4, expect) }, () => '<span class="wall-setup-card wall-setup-skel" aria-hidden="true"><span class="wall-setup-art"></span><span class="wall-setup-info"><i></i><i></i><i></i></span></span>').join('');
      return;
    }
    sec.hidden = false;
    // Genre chips (the shop categories the admin gave the walls)
    const chips = q('#wallSetupGenres');
    const cats = (typeof siteData !== 'undefined' && Array.isArray(siteData?.categories)) ? siteData.categories : [];
    const genres = [...new Set(list.map(x => x.genre).filter(Boolean))].map(id => ({ id, name: (cats.find(c => c.id === id) || {}).name || id, n: list.filter(x => x.genre === id).length }));
    if (setupGenre && !genres.some(g => g.id === setupGenre)) setupGenre = '';
    if (chips) {
      chips.hidden = genres.length < 2;
      const html = `<button type="button" class="${setupGenre ? '' : 'on'}" data-setup-genre="">All walls <small>${list.length}</small></button>` + genres.map(g => `<button type="button" class="${g.id === setupGenre ? 'on' : ''}" data-setup-genre="${escapeHTML(g.id)}">${escapeHTML(g.name)} <small>${g.n}</small></button>`).join('');
      if (chips.innerHTML !== html) chips.innerHTML = html;
      if (!chips.dataset.bound) { chips.dataset.bound = '1'; chips.addEventListener('click', e => { const b = e.target.closest('[data-setup-genre]'); if (!b) return; setupGenre = b.dataset.setupGenre; renderSetups(); grid.scrollTo({ left: 0 }); }); }
    }
    if (setupGenre) list = list.filter(x => x.genre === setupGenre);
    const setupSig = JSON.stringify(list.map(x => [x.id, x.name, x.tagline, x.l.id, x.l.price, x.coverId]));
    if (setupSig === grid.dataset.sig) return;
    grid.dataset.sig = setupSig;
    const hb = q('#heroWallsButton');
    if (hb) { hb.href = list.length ? '#wall-setups' : '#build-wall'; hb.textContent = list.length ? 'SHOP WALLS' : 'BUILD A WALL'; }
    if (!list.length) return;
    grid.classList.toggle('few', list.length <= 3);
    const count = q('#wallSetupCount'); if (count) count.textContent = `${list.length} WALL${list.length === 1 ? '' : 'S'}`;
    grid.innerHTML = list.map(x => `<button type="button" class="wall-setup-card" data-wall-setup="${escapeHTML(x.id)}" aria-label="${escapeHTML(x.name || x.l.name)}, ${formatINR(x.l.price)}. Open in the wall builder">
      <span class="wall-setup-art">${setupArt(x)}</span>
      <span class="wall-setup-info">
        <strong>${escapeHTML(x.name || x.l.name)}</strong>
        ${x.tagline ? `<span class="wall-setup-tag">${escapeHTML(x.tagline)}</span>` : ''}
        <small>${escapeHTML(x.l.name.replace(/ Wall$/, ''))} · ${x.l.posters} posters</small>
        <span class="wall-setup-price"><b>${formatINR(x.l.price)}</b><s>${formatINR(x.l.separate)}</s>${x.l.price >= freeAt() ? '<i>FREE DELIVERY</i>' : ''}</span>
        <span class="wall-setup-cta">GET THIS WALL →</span>
      </span></button>`).join('');
    requestAnimationFrame(setupSliderState);
    if (!grid.dataset.prefetch) {
      grid.dataset.prefetch = '1';
      // with a mouse, start loading a wall's posters when the pointer rests on its card
      let hov = 0;
      grid.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const c = e.target.closest?.('[data-wall-setup]'); clearTimeout(hov); if (c) hov = setTimeout(() => loadSetupImgs(c.dataset.wallSetup), 350); });
    }
    watchCovers(grid);
  }
  // Slider arrows + progress for the ready-made row
  function setupSliderState() {
    const g = q('#wallSetupGrid'); if (!g) return;
    const max = g.scrollWidth - g.clientWidth;
    const bar = q('#wallSetupProgress');
    if (bar) { bar.style.width = max > 4 ? `${Math.max(12, (g.clientWidth / g.scrollWidth) * 100)}%` : '100%'; bar.style.marginLeft = max > 4 ? `${(g.scrollLeft / g.scrollWidth) * 100}%` : '0'; }
    document.querySelectorAll('[data-setup-scroll]').forEach(b => {
      b.disabled = max <= 4 || (b.dataset.setupScroll === '-1' ? g.scrollLeft <= 4 : g.scrollLeft >= max - 4);
    });
    const nav = q('.wall-setup-nav'); if (nav) nav.classList.toggle('static', max <= 4);
  }


  // ---------- Ready-made wall product page (full-screen view, URL #wall/<id>) ----------
  const pageState = { open: false, id: null, snapshot: null, home: null, pushed: false, mode: null };
  const sizeName = { A3: 'A3 (29.7 × 42 cm)', A4: 'A4 (21 × 29.7 cm)', A5: 'A5 (14.8 × 21 cm)', A6: 'A6 (10.5 × 14.8 cm)' };
  function wallFacts(x) {
    const l = x.l, splits = l.spots.filter(s => s.split);
    const singles = l.spots.filter(s => !s.split).reduce((m, s) => ((m[s.size] = (m[s.size] || 0) + 1), m), {});
    const parts = [
      ...splits.map(s => `1 big print across ${s.cols * s.rows} ${s.size} sheets (${Math.round(s.w)} × ${Math.round(s.h)} cm)`),
      ...['A3', 'A4', 'A5', 'A6'].filter(k => singles[k]).map(k => `${singles[k]} × ${sizeName[k]}`)
    ];
    return parts;
  }
  function describe(x) {
    if (x.description) return x.description;
    const split = x.l.spots.find(s => s.split);
    return `A ready-made wall on our ${x.l.name} layout, designed by InkWave: ${x.l.posters} posters picked to work together${split ? `, built around one big centre print that spans ${split.cols * split.rows} ${split.size} sheets` : ''}. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.`;
  }
  function similarSetups(x) {
    const cats = new Set(x.items.filter(Boolean).map(p => p.category));
    return setupList().filter(k => k.id !== x.id)
      .map(k => ({ k, score: (x.genre && k.genre === x.genre ? 20 : 0) + (k.l.id === x.l.id ? 2 : 0) + k.items.filter(p => p && cats.has(p.category)).length / Math.max(1, k.items.length) * 3 + (Math.abs(k.l.price - x.l.price) < 150 ? 1 : 0) }))
      .sort((a, b) => b.score - a.score).map(o => o.k).slice(0, 10);
  }
  function setupCardHTML(x, img) {
    return `<button type="button" class="wall-setup-card" data-wall-setup="${escapeHTML(x.id)}" aria-label="${escapeHTML(x.name || x.l.name)}, ${formatINR(x.l.price)}">
      <span class="wall-setup-art">${setupArt(x)}</span>
      <span class="wall-setup-info"><strong>${escapeHTML(x.name || x.l.name)}</strong>
        <small>${escapeHTML(x.l.name.replace(/ Wall$/, ''))} · ${x.l.posters} posters</small>
        <span class="wall-setup-price"><b>${formatINR(x.l.price)}</b><s>${formatINR(x.l.separate)}</s>${x.l.price >= freeAt() ? '<i>FREE DELIVERY</i>' : ''}</span>
        <span class="wall-setup-cta">VIEW WALL →</span></span></button>`;
  }
  function renderGallery(list, aspect = 1) {
    const box = q('#wallPageGallery'); if (!box) return;
    box.style.setProperty('--wpg-aspect', String(aspect || 1));
    box.hidden = !(list && list.length);
    if (box.hidden) { box.innerHTML = ''; return; }
    box.innerHTML = `<div class="wpg-track" tabindex="0" aria-label="Product photos">${list.map((g, i) => `<figure class="wpg-slide"><img src="${escapeHTML(g.src)}" alt="${escapeHTML(g.alt || '')}" ${i ? 'loading="lazy"' : ''} decoding="async"></figure>`).join('')}</div>
      ${list.length > 1 ? `<button type="button" class="wpg-arrow prev" data-wpg="-1" aria-label="Previous photo">‹</button><button type="button" class="wpg-arrow next" data-wpg="1" aria-label="Next photo">›</button>
      <div class="wpg-dots">${list.map((_, i) => `<button type="button" class="${i ? '' : 'on'}" data-wpg-dot="${i}" aria-label="Photo ${i + 1} of ${list.length}"></button>`).join('')}</div>
      <span class="wpg-count">1 / ${list.length}</span>` : ''}`;
    const track = box.querySelector('.wpg-track');
    const at = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    const go = i => track.scrollTo({ left: Math.max(0, Math.min(list.length - 1, i)) * track.clientWidth, behavior: 'smooth' });
    const sync = () => {
      const i = at();
      box.querySelectorAll('[data-wpg-dot]').forEach((d, k) => d.classList.toggle('on', k === i));
      const c = box.querySelector('.wpg-count'); if (c) c.textContent = `${i + 1} / ${list.length}`;
      box.querySelectorAll('[data-wpg]').forEach(b => { b.disabled = (b.dataset.wpg === '-1' ? i <= 0 : i >= list.length - 1); });
    };
    track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
    track.addEventListener('keydown', e => { if (e.key === 'ArrowRight') { e.preventDefault(); go(at() + 1); } if (e.key === 'ArrowLeft') { e.preventDefault(); go(at() - 1); } });
    box.querySelectorAll('[data-wpg]').forEach(b => b.addEventListener('click', () => go(at() + Number(b.dataset.wpg))));
    box.querySelectorAll('[data-wpg-dot]').forEach(b => b.addEventListener('click', () => go(Number(b.dataset.wpgDot))));
    sync();
  }
  function perPosterText(l) {
    const v = l.price / Math.max(1, l.posters), t = (Math.round(v * 100) / 100).toFixed(2).replace(/\.00$/, '');
    return `<b>${l.posters} premium posters</b> · just ₹${t} per poster`;
  }
  function stickyLabel(l) { return `${l.posters} POSTERS · ${l.price >= freeAt() ? 'FREE DELIVERY' : 'COD AVAILABLE'}`; }
  function renderWallPage(x) {
    window.inkwavePixel?.viewContent({ id: x.id, name: x.name || x.l.name, category: 'wall', value: x.l.price });
    const img = p => (typeof optimizedImageUrl === 'function' ? optimizedImageUrl(p.image || '', 420) : p.image) || '';
    const l = x.l, free = l.price >= freeAt();
    renderGallery(x.gallery, x.l.aspect);          // only photos the admin uploaded; the card picture stays on the card
    q('#wallPageCrumbMid').textContent = 'Ready-made walls';
    q('#wallPageStickyLabel').textContent = stickyLabel(x.l);
    q('#wallPagePer').innerHTML = perPosterText(x.l);
    q('#wallPageSimilarKicker').textContent = 'KEEP BROWSING';
    { const cats = (typeof siteData !== 'undefined' && Array.isArray(siteData?.categories)) ? siteData.categories : [];
      const g = x.genre && cats.find(c => c.id === x.genre);
      const same = x.genre ? setupList().filter(k => k.id !== x.id && k.genre === x.genre).length : 0;
      q('#wallPageSimilarTitle').textContent = g && same >= 2 ? `MORE ${String(g.name).toUpperCase()} WALLS` : 'SIMILAR WALLS'; }
    q('#wallPageCrumb').textContent = x.name || l.name;
    q('#wallPageLayout').textContent = `READY-MADE · ${l.name.toUpperCase()}`;
    q('#wallPageTitle').textContent = x.name || l.name;
    q('#wallPageTagline').textContent = x.tagline || '';
    q('#wallPageTagline').hidden = !x.tagline;
    q('#wallPagePrice').textContent = formatINR(l.price);
    q('#wallPageWas').textContent = formatINR(l.separate);
    q('#wallPageSave').textContent = `SAVE ${formatINR(l.separate - l.price)}`;
    q('#wallPageStickyPrice').textContent = formatINR(l.price);
    q('#wallPageShip').innerHTML = free ? '<b>FREE DELIVERY</b> · cash on delivery available' : `₹69 delivery, <b>free once your bag reaches ${formatINR(freeAt())}</b> · cash on delivery available`;
    q('#wallPageDesc').textContent = describe(x);
    q('#wallPageFacts').innerHTML = [
      `<li><b>${l.posters} posters</b><span>${wallFacts(x).map(escapeHTML).join(' · ')}</span></li>`,
      `<li><b>About ${escapeHTML(l.feet)}</b><span>on your wall, with small gaps like the photo</span></li>`,
      `<li><b>300 GSM matte laminated</b><span>thick, glare-free prints, printed in India</span></li>`,
      `<li><b>Make it yours</b><span>swap any poster for your own photo or a Pinterest find, same price</span></li>`
    ].join('');
    q('#wallPageBox').innerHTML = `<ul>${wallFacts(x).map(t => `<li>${escapeHTML(t)}</li>`).join('')}</ul><p>Big centre prints arrive as numbered pieces. Lay them out in order and they join edge to edge into one picture.</p>`;
    q('#wallPageHang').textContent = `The finished wall covers about ${l.feet}. Start with the centre print at eye level, then place the rest around it, leaving 2–3 cm gaps as shown. Double-sided tape or glue dots work well on painted walls.`;
    // Posters used in this wall
    const seen = new Set(), uniq = x.items.filter(p => p && !p.own && !seen.has(p.id) && seen.add(p.id));
    q('#wallPagePosters').closest('.wall-page-section').hidden = !uniq.length;
    q('#wallPagePosters').innerHTML = uniq.map(p => `<a class="wall-page-poster" href="product.html?id=${encodeURIComponent(p.id)}"><img src="${escapeHTML(img(p))}" alt="" loading="lazy" referrerpolicy="no-referrer"><span>${escapeHTML(p.name || 'InkWave poster')}</span></a>`).join('');
    q('#wallPagePostersCount').textContent = `${uniq.length} DESIGN${uniq.length === 1 ? '' : 'S'}`;
    const sim = similarSetups(x);
    q('#wallPageSimilarWrap').hidden = !sim.length;
    q('#wallPageSimilar').innerHTML = sim.map(k => setupCardHTML(k, img)).join('');
    watchCovers(q('#wallPageSimilar'));
    const bag = q('#wallPageBagCount'); if (bag) bag.textContent = (state.cart || []).reduce((n, i) => n + (Number(i.quantity) || 1), 0);
  }
  function showPage(mode) {
    const pg = q('#wallPage'), panel = q('.wall-builder-panel');
    if (!pg || !panel) return false;
    if (!pageState.open) {
      pageState.home = { parent: panel.parentNode, next: panel.nextSibling };
      q('#wallPageEditor').appendChild(panel);
      panel.classList.add('in-page');
      pg.hidden = false;
      document.documentElement.classList.add('wall-page-open');
      document.documentElement.classList.remove('wp-boot');   // the "Opening your wall…" screen
      pageState.open = true;
    }
    pageState.mode = mode;
    pg.dataset.mode = mode;
    return true;
  }
  function snapshotBuilder() {
    pageState.snapshot = { layoutId: wall.layoutId, spots: wall.spots.slice(), theme: wall.theme, setup: wall.setup };
  }
  function restoreSnapshot() {
    const snap = pageState.snapshot;
    pageState.snapshot = null;
    if (!snap) return;
    wall.run++; wall.busy.clear();
    wall.layoutId = snap.layoutId; wall.spots = snap.spots; wall.theme = snap.theme; wall.setup = snap.setup;
    renderPicker(); renderIdeas(); render(); resumeCatalog();
  }
  // Ready-made wall page (#wall/<id>): the customer's own build is kept aside and restored on leaving.
  function openWallPage(id) {
    loadSetupImgs(id);
    const x = setupList().find(k => String(k.id) === String(id));
    if (!x) return false;
    if (!pageState.open || pageState.mode === 'layout') snapshotBuilder();
    if (!showPage('setup')) return false;
    pageState.id = x.id;
    renderWallPage(x);
    if (x.complete) { pageState.pending = null; applySetup(x.id, { stay: true }); }
    else {                                        // posters still loading: show the empty wall meanwhile
      pageState.pending = x.id;
      wall.run++; wall.busy.clear(); wall.theme = null;
      wall.layoutId = x.l.id; wall.setup = { id: x.id, name: x.name || x.l.name };
      wall.spots = Array(x.l.spots.length).fill(null);
      renderPicker(); render();
      q('#wallHint').textContent = 'Loading this wall’s posters…';
      fillPending(x);
    }
    playEta();
    q('#wallPageScroll').scrollTop = 0;
    return true;
  }
  // Layout page (#layout/<id>): opens the customer's own build in that layout.
  function openLayoutPage(id) {
    const l = layouts.find(k => k.id === id && !k.readyOnly);
    if (!l) return false;
    if (pageState.open && pageState.mode === 'setup') restoreSnapshot();
    if (!showPage('layout')) return false;
    const same = pageState.id === l.id;
    pageState.id = l.id;
    switchLayout(l.id);
    renderLayoutPage(l);
    if (!same) { playEta(); q('#wallPageScroll').scrollTop = 0; }
    return true;
  }
  function closeWallPage({ keepBuilder = false } = {}) {
    if (!pageState.open) return;
    const pg = q('#wallPage'), panel = q('.wall-builder-panel');
    if (panel && pageState.home) { pageState.home.parent.insertBefore(panel, pageState.home.next); panel.classList.remove('in-page'); }
    pg.hidden = true;
    document.documentElement.classList.remove('wall-page-open');
    pageState.open = false; pageState.id = null; pageState.mode = null;
    if (!keepBuilder) restoreSnapshot();
    pageState.snapshot = null;
  }
  function resumeCatalog() {
    const run = wall.run;
    (async () => { for (let i = 0; i < wall.spots.length; i++) { if (wall.run !== run) return; const e = wall.spots[i]; if (e && e.catalog && e.state === 'loading') await prepareCatalogSpot(i, e, run); } })();
  }
  // Ad and share links can arrive as "#wall/<id>?fbclid=..." or "#build-wall&utm_..." when a tracker
  // appends to the end of the URL. Keep only the part before ? or & so the wall still opens.
  function cleanHash() {
    const h = location.hash, i = h.search(/[?&]/);
    if (i < 1) return false;
    history.replaceState(null, '', location.pathname + location.search + h.slice(0, i));
    return true;
  }
  function routeWall() {
    const cleaned = cleanHash();
    if (cleaned && !/^#(wall|layout)\//.test(location.hash)) {
      const t = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
      if (t) setTimeout(() => t.scrollIntoView({ block: 'start' }), 60);
    }
    const m = location.hash.match(/^#wall\/(.+)$/), k = location.hash.match(/^#layout\/(.+)$/);
    if (m) { if (!openWallPage(decodeURIComponent(m[1]))) pageState.waiting = decodeURIComponent(m[1]); }
    else if (k) { if (!openLayoutPage(decodeURIComponent(k[1])) && pageState.open) closeWallPage(); }
    else { if (pageState.open) closeWallPage(); document.documentElement.classList.remove('wp-boot'); }
  }
  function goToWall(id) {
    if (location.hash === `#wall/${encodeURIComponent(id)}`) return openWallPage(id);
    if (pageState.open) { history.replaceState(null, '', `#wall/${encodeURIComponent(id)}`); return openWallPage(id); }
    pageState.pushed = true;
    location.hash = `wall/${encodeURIComponent(id)}`;
  }
  function goToLayout(id) {
    const h = `#layout/${encodeURIComponent(id)}`;
    if (location.hash === h) return openLayoutPage(id);
    if (pageState.open) { history.replaceState(null, '', h); return openLayoutPage(id); }
    pageState.pushed = true;
    location.hash = h.slice(1);
  }
  function leaveWallPage() {
    if (pageState.pushed && history.length > 1) { pageState.pushed = false; history.back(); }
    else { history.replaceState(null, '', location.pathname + location.search); closeWallPage(); }
  }
  function switchLayout(id) {
    if (!layouts.some(l => l.id === id) || id === wall.layoutId) return;
    const prev = layout();
    wall.layoutId = id;
    wall.busy.clear();
    wall.run++; wall.setup = null;
    resizeSpots(prev); renderPicker(); renderIdeas(); render();
  }

  // ---------- express delivery for prepaid orders: today + 5 days (latest of the 4–5 day window) ----------
  function etaDate() {
    const days = 5;
    const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days);
    return d;
  }
  function playEta() {
    const box = q('#wallPageEta'); if (!box) return;
    const d = etaDate();
    const long = d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
    box.querySelectorAll('[data-eta-date]').forEach(e => { e.textContent = long; });
    box.querySelectorAll('[data-eta-date-short]').forEach(e => { e.textContent = long; });
    box.querySelectorAll('[data-eta-today]').forEach(e => { e.textContent = `Today, ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`; });
    box.classList.remove('play'); void box.offsetWidth; box.classList.add('play');
  }

  // ---------- layout page content ----------
  function describeLayout(l) {
    const split = l.spots.find(s => s.split);
    return `${l.name} is a ${l.posters}-poster wall${split ? `, built around one big centre print that spans ${split.cols * split.rows} ${split.size} sheets` : ''}, about ${l.feet} once it's up. Fill every spot with any InkWave poster, your own photos or Pinterest finds, see the finished wall before you order, and we print the whole set on 300 GSM matte laminated paper. One price for the whole wall: ${formatINR(l.separate - l.price)} less than buying the same posters one by one.`;
  }
  function renderLayoutPage(l) {
    window.inkwavePixel?.viewContent({ id: `layout-${l.id}`, name: l.name, category: 'wall layout', value: l.price });
    const x = { l }, free = l.price >= freeAt();
    renderGallery(null);
    const img = p => (typeof optimizedImageUrl === 'function' ? optimizedImageUrl(p.image || '', 420) : p.image) || '';
    q('#wallPageCrumbMid').textContent = 'Build your wall';
    q('#wallPageCrumb').textContent = l.name;
    q('#wallPageLayout').textContent = `BUILD YOUR WALL · ${l.posters} POSTERS`;
    q('#wallPageTitle').textContent = l.name;
    q('#wallPageTagline').textContent = `${l.short} · about ${l.feet}`;
    q('#wallPageTagline').hidden = false;
    q('#wallPagePrice').textContent = formatINR(l.price);
    q('#wallPageWas').textContent = formatINR(l.separate);
    q('#wallPageSave').textContent = `SAVE ${formatINR(l.separate - l.price)}`;
    q('#wallPageStickyPrice').textContent = formatINR(l.price);
    q('#wallPageStickyLabel').textContent = stickyLabel(l);
    q('#wallPagePer').innerHTML = perPosterText(l);
    q('#wallPageShip').innerHTML = free ? '<b>FREE DELIVERY</b> · cash on delivery available' : `₹69 delivery, <b>free once your bag reaches ${formatINR(freeAt())}</b> · cash on delivery available`;
    q('#wallPageDesc').textContent = describeLayout(l);
    q('#wallPageFacts').innerHTML = [
      `<li><b>${l.posters} posters</b><span>${wallFacts(x).map(escapeHTML).join(' · ')}</span></li>`,
      `<li><b>About ${escapeHTML(l.feet)}</b><span>on your wall, with small gaps like the photo</span></li>`,
      `<li><b>300 GSM matte laminated</b><span>thick, glare-free prints, printed in India</span></li>`,
      `<li><b>Your choice in every spot</b><span>InkWave posters, your own photos or Pinterest finds, same price</span></li>`
    ].join('');
    q('#wallPageBox').innerHTML = `<ul>${wallFacts(x).map(t => `<li>${escapeHTML(t)}</li>`).join('')}</ul>${l.spots.some(s => s.split) ? '<p>Big centre prints arrive as numbered pieces. Lay them out in order and they join edge to edge into one picture.</p>' : ''}`;
    q('#wallPageHang').textContent = `The finished wall covers about ${l.feet}. Start with the ${l.spots.some(s => s.split) ? 'centre print' : 'biggest print'} at eye level, then place the rest around it, leaving 2–3 cm gaps as shown. Double-sided tape or glue dots work well on painted walls.`;
    q('#wallPageSizeNow').textContent = `· ${l.name.toUpperCase()}`;
    q('#wallPageSizesRow').innerHTML = layouts.filter(k => !k.readyOnly).map(k => `<button type="button" class="wp-size${k.id === l.id ? ' on' : ''}" data-layout-go="${k.id}" aria-pressed="${k.id === l.id}"><img src="${k.card}" alt="" loading="lazy" decoding="async"><span><b>${escapeHTML(k.name)}</b><small>${k.posters} posters</small><em>${formatINR(k.price)}</em></span></button>`).join('');
    const row = q('#wallPageSizesRow'), on = row && row.querySelector('.wp-size.on'); if (on) requestAnimationFrame(() => { row.scrollLeft = Math.max(0, on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2); });
    q('#wallPagePosters').closest('.wall-page-section').hidden = true;
    // Ready-made walls built on this size first, then the rest.
    const sim = setupList().sort((a, b) => (b.l.id === l.id) - (a.l.id === l.id)).slice(0, 10);
    q('#wallPageSimilarKicker').textContent = 'SKIP THE PICKING';
    q('#wallPageSimilarTitle').textContent = 'READY-MADE WALLS';
    q('#wallPageSimilarWrap').hidden = !sim.length;
    q('#wallPageSimilar').innerHTML = sim.map(k => setupCardHTML(k, img)).join('');
    watchCovers(q('#wallPageSimilar'));
    const bag = q('#wallPageBagCount'); if (bag) bag.textContent = (state.cart || []).reduce((n, i) => n + (Number(i.quantity) || 1), 0);
  }

  function applySetup(id, opts = {}) {
    const x = setupList().find(k => String(k.id) === String(id));
    if (!x || !x.complete) return;
    wall.run++; wall.busy.clear(); wall.theme = null;
    wall.layoutId = x.l.id;
    wall.setup = { id: x.id, name: x.name || x.l.name };
    const run = wall.run;
    wall.spots = x.items.map(p => catalogEntry(p));
    renderPicker(); renderIdeas(); render();
    if (!opts.stay) {
      q('#build-wall')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      showToast(`${wall.setup.name} loaded. Tap any poster to swap it for your own photo.`, 4500);
    }
    (async () => {
      for (let i = 0; i < wall.spots.length; i++) {
        if (wall.run !== run) return;
        const entry = wall.spots[i];
        if (entry && entry.catalog && entry.state === 'loading') await prepareCatalogSpot(i, entry, run);
      }
    })();
  }

  function renderPicker() {
    q('#wallLayoutPicker').innerHTML = layouts.filter(l => !l.readyOnly).map(l => {
      const on = l.id === wall.layoutId;
      return `<button type="button" class="wall-layout-card ${on ? 'active' : ''}" data-wall-layout="${l.id}" aria-pressed="${on}">
        <span class="wall-layout-art"><img src="${l.card}" alt="${escapeHTML(l.name)} example" loading="lazy" decoding="async"></span>
        <span class="wall-layout-info"><strong>${escapeHTML(l.name)}</strong><small>${l.posters} POSTERS</small>
        <span class="wall-layout-price"><b>${formatINR(l.price)}</b><s>${formatINR(l.separate)}</s></span>
        <em>${escapeHTML(l.tag)}</em>${l.price >= freeAt() ? '<i class="wall-free-ship">FREE DELIVERY</i>' : ''}</span>
      </button>`;
    }).join('');
    animateLayoutCards();
  }

  let renderQueued = 0;
  function scheduleRender() { if (renderQueued) return; renderQueued = requestAnimationFrame(() => { renderQueued = 0; render(); }); }
  function render() {
    if (renderQueued) { cancelAnimationFrame(renderQueued); renderQueued = 0; }
    const l = layout();
    const n = l.spots.length, done = filled();
    const canvas = q('#wallCanvas');
    canvas.style.aspectRatio = String(l.aspect);
    canvas.style.setProperty('--wall-ratio', l.aspect);
    canvas.style.backgroundImage = `url("${l.image}")`;
    canvas.innerHTML = l.spots.map((s, i) => {
      const got = wall.spots[i], busy = wall.busy.has(i);
      const cuts = s.split ? [
        ...Array.from({ length: s.cols - 1 }, (_, c) => `<i class="wall-cut v" style="left:${pct(c + 1, s.cols)}"></i>`),
        ...Array.from({ length: s.rows - 1 }, (_, r) => `<i class="wall-cut h" style="top:${pct(r + 1, s.rows)}"></i>`)
      ].join('') : '';
      const label = s.split ? `${s.cols * s.rows}× A3` : s.size + (s.land ? ' ↔' : '');
      const qa = s.q ? ` data-q="${s.q.join(',')}" data-ar="${(s.h / s.w).toFixed(4)}"` : '';
      const lt = got && window.inkwaveWallLight ? window.inkwaveWallLight(s) : '';
      return `<button type="button" class="wall-spot ${got ? 'filled' : ''} ${got && got.catalog ? 'catalog' : ''} ${busy ? 'busy' : ''} size-${s.size} ${s.split ? 'split' : ''}${s.q ? ' wm-q' : ''}" data-wall-spot="${i}"${qa}
        style="left:${s.x}%;top:${s.y}%;width:${s.bw}%;height:${s.bh}%"
        aria-label="Spot ${i + 1}, ${s.split ? `${s.cols * s.rows}-piece ${s.size} split` : s.size}${got ? ', photo added' : ', empty'}">
        ${got ? `<img src="${escapeHTML(got.preview || got.display || (got.product && typeof optimizedImageUrl === 'function' ? optimizedImageUrl(got.product.image || '', 700) : '') || '')}" alt="" referrerpolicy="no-referrer">${lt}` : `<span class="wall-spot-empty"><b>+</b><small>${label}</small></span>`}
        ${cuts}<em>${i + 1}</em>${got && got.lowRes && !got.catalog ? '<span class="wall-lowres">LOW RES</span>' : ''}${busy ? '<span class="wall-spot-loading">…</span>' : ''}${got && got.state === 'loading' ? '<span class="wall-spot-prep"></span>' : ''}${got && got.state === 'failed' ? '<span class="wall-spot-failed">TAP TO SWAP</span>' : ''}
      </button>`;
    }).join('');
    q('#wallLayoutName').textContent = `${l.name.toUpperCase()} · ${l.posters} POSTERS`;
    q('#wallFillCount').textContent = `${done} / ${n}`;
    q('#wallSizeTag').textContent = `≈ ${l.feet} on your wall`;
    q('#wallSpec').textContent = l.short;
    q('#wallPrice').textContent = formatINR(l.price);
    q('#wallWas').textContent = formatINR(l.separate);
    const freeShip = l.price >= freeAt();
    const prep = preparing(), failed = wall.spots.filter(x => x && x.state === 'failed').length;
    q('#wallHint').textContent = failed ? `${failed} poster${failed === 1 ? '' : 's'} could not load · tap ${failed === 1 ? 'it' : 'them'} to swap` : prep ? `Getting ${prep} poster${prep === 1 ? '' : 's'} print-ready…` : done === n ? `Every spot is filled · you save ${formatINR(l.separate - l.price)} · ${freeShip ? 'free delivery' : `free delivery once your bag reaches ${formatINR(freeAt())}`}` : `Fill ${n - done} more spot${n - done === 1 ? '' : 's'} to add this wall`;
    q('#addWallToBag').disabled = !ready() || wall.busy.size > 0;
    q('#wallProgressBar').style.width = `${(done / n) * 100}%`;
    q('#wallClear').hidden = done === 0;
    document.querySelectorAll('[data-wall-page-customise]').forEach(b => {
      b.textContent = ready() && !wall.busy.size ? 'ADD WALL TO BAG →' : (preparing() ? 'PREPARING PRINTS…' : `FILL EVERY SPOT ${b.dataset.arrow || '↑'}`);
    });
    const banner = q('#wallSetupBanner');
    if (banner) {
      const onSetup = wall.setup && wall.spots.some(x => x && x.catalog);
      banner.hidden = !onSetup;
      if (onSetup) banner.innerHTML = `<b>READY-MADE · ${escapeHTML(wall.setup.name)}</b><span>Tap any poster to swap it, or upload your own photo in its place.</span>`;
    }
    document.querySelectorAll('[data-wall-theme]').forEach(b => b.classList.toggle('active', b.dataset.wallTheme === wall.theme && wall.spots.some(x => x && x.catalog)));
  }

  function openSheet(index) {
    activeSpot = index;
    const s = layout().spots[index];
    q('#wallSheetTitle').textContent = s.split
      ? `Spot ${index + 1} · ${s.cols * s.rows}-piece ${s.size} split`
      : `Spot ${index + 1} · ${s.size}${s.land ? ' landscape' : ''}`;
    q('#wallSheetNote').textContent = s.split
      ? `One photo printed across ${s.cols * s.rows} ${s.size} sheets that join into a ${Math.round(s.w)} × ${Math.round(s.h)} cm print. Use a large, sharp image.`
      : `${s.land ? `${s.h} × ${s.w}` : `${s.w} × ${s.h}`} cm print.`;
    q('#wallSheetRemove').hidden = !wall.spots[index];
    const cur = wall.spots[index], swap = q('#wallSheetSwap');
    const curCat = cur && cur.catalog ? (cur.product?.category || catalog().find(p => p.id === cur.catalog.id)?.category) : null;
    if (swap) { swap.hidden = !(cur && cur.catalog && curCat); swap.textContent = 'SWAP FOR ANOTHER INKWAVE POSTER'; }
    if (cur && cur.catalog) q('#wallSheetNote').textContent = curCat ? `InkWave poster: ${cur.catalog.name}. Upload your own photo to replace it, or swap for another poster.` : 'InkWave design for this wall. Upload your own photo or paste a Pinterest link to replace it.';
    const prev = q('#wallSheetPreview');
    if (prev) {
      const got = wall.spots[index];
      prev.hidden = !(got && got.preview);
      prev.style.aspectRatio = `${s.w} / ${s.h}`;
      prev.innerHTML = got && got.preview ? `<img src="${got.preview}" alt="">${s.split ? Array.from({ length: s.cols - 1 }, (_, c) => `<i class="wall-cut v" style="left:${pct(c + 1, s.cols)}"></i>`).join('') + Array.from({ length: s.rows - 1 }, (_, r) => `<i class="wall-cut h" style="top:${pct(r + 1, s.rows)}"></i>`).join('') : ''}<small>EXACT PRINT CROP</small>` : '';
    }
    q('#wallPinInput').value = '';
    q('#wallPinError').textContent = '';
    q('#wallSheet').hidden = false;
    document.documentElement.classList.add('wall-sheet-open');
  }
  function closeSheet() {
    q('#wallSheet').hidden = true;
    document.documentElement.classList.remove('wall-sheet-open');
    activeSpot = -1;
  }

  function wallFinish() {
    const hasCatalog = wall.spots.some(x => x && x.catalog), hasOwn = wall.spots.some(x => x && !x.catalog);
    if (wall.setup && hasCatalog) return `Ready-made: ${wall.setup.name}${hasOwn ? ' + your photos' : ''}`;
    if (hasCatalog) return `Custom wall set · ${(themes().find(t => t.id === wall.theme) || {}).name || 'InkWave'} posters${hasOwn ? ' + your photos' : ''}`;
    return 'Custom wall set';
  }

  function addToBag() {
    const l = layout();
    if (!ready()) return showToast(preparing() ? 'Your posters are still getting print-ready. One moment…' : `Fill all ${l.spots.length} spots first.`);
    const photos = l.spots.flatMap((s, i) => wall.spots[i].pieces);
    if (photos.length !== l.posters) return showToast('Something went wrong preparing your prints. Please re-add one photo and try again.');
    const heroIndex = Math.max(0, l.spots.findIndex(s => s.split));
    const pxId = wall.setup?.id || `layout-${l.id}`, pxName = wall.setup?.name || l.name;
    state.cart.push({
      key: `custom-wall-${l.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      id: `custom-wall-${l.id}`,
      name: `${l.name} · custom wall`,
      image: wall.spots[heroIndex].preview,
      quantity: 1,
      customType: 'wall',
      photoCount: photos.length,
      customPrice: l.price,
      photos,
      options: { size: l.short, finish: wallFinish() }
    });
    saveCart();
    window.inkwavePixel?.addToCart({ id: pxId, name: pxName, value: l.price });
    wall.run++; wall.theme = null; wall.setup = null;
    wall.spots = Array(l.spots.length).fill(null);
    renderIdeas(); render();
    showToast(`${l.name} added · another upgrade for your wall.`);
    if (pageState.open) {
      const snap = pageState.snapshot;
      if (pageState.pushed && history.length > 1) { pageState.pushed = false; history.replaceState(null, '', location.pathname + location.search); }
      else history.replaceState(null, '', location.pathname + location.search);
      closeWallPage();
      void snap;
    }
    setTimeout(openCart, 180);
  }

  function bind() {
    q('#wallLayoutPicker').addEventListener('click', e => {
      const b = e.target.closest('[data-wall-layout]');
      if (b) goToLayout(b.dataset.wallLayout);
    });
    q('#wallCanvas').addEventListener('click', e => {
      const b = e.target.closest('[data-wall-spot]');
      if (b && !wall.busy.has(+b.dataset.wallSpot)) openSheet(+b.dataset.wallSpot);
    });
    q('#wallBulkUpload').addEventListener('change', async e => { const files = [...e.target.files]; e.target.value = ''; await fillEmpty(files); });
    q('#wallSpotUpload').addEventListener('change', async e => {
      const f = e.target.files[0], i = activeSpot; e.target.value = '';
      if (!f || i < 0) return;
      closeSheet();
      try { await fillSpot(i, f); } catch (err) { showToast(err.message || 'That photo could not be prepared.', 5000); }
    });
    q('#wallPinForm').addEventListener('submit', async e => {
      e.preventDefault();
      const i = activeSpot, btn = q('#wallPinButton');
      btn.disabled = true; btn.textContent = 'GETTING IMAGE…'; q('#wallPinError').textContent = '';
      try { await importPinterest(i, q('#wallPinInput').value); closeSheet(); showToast(`Pinterest image added to spot ${i + 1}`); }
      catch (err) { q('#wallPinError').textContent = err.message || 'Could not get that pin.'; }
      finally { btn.disabled = false; btn.textContent = 'ADD FROM PINTEREST'; }
    });
    document.addEventListener('click', e => {
      const b = e.target.closest('[data-wall-setup]'); if (b) return goToWall(b.dataset.wallSetup);
      const lg = e.target.closest('[data-layout-go]'); if (lg) return goToLayout(lg.dataset.layoutGo);
      if (e.target.closest('[data-wall-page-close]')) return leaveWallPage();
      if (e.target.closest('[data-wall-page-bag]')) { if (typeof openCart === 'function') openCart(); return; }
      if (e.target.closest('[data-wall-page-edit]')) { const ed = q('#wallPageEditor'); ed?.scrollIntoView({ behavior: 'smooth', block: 'start' }); ed?.classList.remove('wp-flash'); void ed?.offsetWidth; ed?.classList.add('wp-flash'); return; }
      if (e.target.closest('[data-wall-page-customise]')) { if (ready() && !wall.busy.size) addToBag(); else q('#wallPageEditor')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
      const a = e.target.closest('[data-setup-scroll]');
      if (a) { const g = q('#wallSetupGrid'); g?.scrollBy({ left: Number(a.dataset.setupScroll) * g.clientWidth * 0.92, behavior: 'smooth' }); }
    });
    q('#wallSetupGrid')?.addEventListener('scroll', setupSliderState, { passive: true });
    window.addEventListener('hashchange', routeWall);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && pageState.open && q('#wallSheet').hidden && !document.querySelector('.cart-drawer.open')) leaveWallPage(); });
    window.addEventListener('resize', setupSliderState);
    q('#wallSheetSwap')?.addEventListener('click', () => { const i = activeSpot; closeSheet(); if (i >= 0) swapPoster(i); });
    q('#wallIdeas')?.addEventListener('click', e => { const b = e.target.closest('[data-wall-theme]'); if (b) applyTheme(b.dataset.wallTheme); });
    q('#wallSheetRemove').addEventListener('click', () => { if (activeSpot >= 0) wall.spots[activeSpot] = null; closeSheet(); render(); });
    document.querySelectorAll('[data-wall-sheet-close]').forEach(b => b.addEventListener('click', closeSheet));
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !q('#wallSheet').hidden) closeSheet(); });
    let clearTimer = 0;
    q('#wallClear').addEventListener('click', e => {
      const b = e.currentTarget;
      if (!b.classList.contains('confirm')) {
        b.classList.add('confirm'); b.textContent = 'TAP AGAIN TO CLEAR';
        clearTimeout(clearTimer);
        clearTimer = setTimeout(() => { b.classList.remove('confirm'); b.textContent = 'CLEAR WALL'; }, 3000);
        return;
      }
      clearTimeout(clearTimer); b.classList.remove('confirm'); b.textContent = 'CLEAR WALL';
      wall.run++; wall.theme = null; wall.setup = null;
      wall.spots = wall.spots.map(() => null); render();
    });
    q('#addWallToBag').addEventListener('click', addToBag);
  }

  // Called by the shop script when the wall list arrives ahead of the full catalog (shared wall links).
  window.inkwaveWallEarly = () => { applyAdminPrices(); refreshOpenWall(); };
  function applyAdminPrices() {
    const map = (typeof siteData !== 'undefined' && siteData?.settings?.wallPrices) || {};
    if (window.inkwaveApplyWallPrices && window.inkwaveApplyWallPrices(map)) {
      renderPicker(); render();
      if (pageState.open && pageState.mode === 'layout') renderLayoutPage(layout());
      else if (pageState.open && pageState.mode === 'setup') { const x = setupList().find(k => String(k.id) === String(pageState.id)); if (x) renderWallPage(x); }
    }
  }
  function init() {
    if (!q('#wallCanvas')) return;
    applyAdminPrices();
    wall.spots = Array(layout().spots.length).fill(null);
    renderPicker(); render(); bind(); renderIdeas(); renderSetups(); renderHero();
    // The catalog loads after this script; show ready-made walls once it arrives.
    let last = '', tries = 0;
    const sig = () => `${catalog().length}|${JSON.stringify((typeof siteData !== 'undefined' && siteData?.settings?.wallSetups) || [])}|${JSON.stringify((typeof siteData !== 'undefined' && siteData?.settings?.wallPrices) || {})}`;
    const check = () => { const n = sig() + (typeof siteData !== 'undefined' && siteData && siteData.__live ? '|live' : ''); if (n !== last) { last = n; applyAdminPrices(); renderIdeas(); renderSetups(); animateLayoutCards(); renderHero(); refreshOpenWall(); } };
    // Fast checks while the page starts, then slower ones (the store can take a while on a slow phone network).
    const tick = () => { check(); setTimeout(tick, ++tries < 80 ? 500 : 3000); };
    setTimeout(tick, 300);
    window.addEventListener('inkwave-site-data', check);
    routeWall();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
