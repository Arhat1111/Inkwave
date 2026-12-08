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
  // One click: the InkWave Diamond wall with the print files and photos that ship with the site.
  async function addDiamondStarter(btn) {
    const list = store(), l = layouts().find(k => k.id === 'diamond');
    if (!list || !l || btn.disabled) return;
    btn.disabled = true;
    const get = async path => { const r = await fetch(path, { cache: 'no-store' }); if (!r.ok) throw new Error(`Could not load ${path}`); return r.blob(); };
    try {
      const x = { id: `ws-${Date.now().toString(36)}`, name: 'The InkWave Diamond', tagline: '25 A5 prints in a bold diamond',
        description: 'Our signature diamond wall: 25 InkWave A5 prints in black, cream, lime and orange, arranged in a 1-2-3-4-5-4-3-2-1 diamond. Every neighbour is a different design, and dark and light prints alternate so the wall reads clean from across the room. Hang it as it is, or swap any poster for your own photo before you order. The price stays the same.',
        layout: 'diamond', active: true, spots: [], gallery: [] };
      fit(x);
      for (let i = 0; i < l.spots.length; i++) { btn.textContent = `Uploading poster ${i + 1}/${l.spots.length}…`; x.spots[i] = await saveOwnImage(await get(`assets/walls/diamond/${String(i + 1).padStart(2, '0')}.webp`)); }
      for (const [k, f] of [['1', 'diamond.webp'], ['2', 'diamond-sizes.webp']]) { btn.textContent = `Uploading photo ${k}/2…`; x.gallery.push(await saveOwnImage(await get(`assets/walls/${f}`), true)); }
      list.unshift(x); openId = x.id;
      say('Diamond wall added. Press Save all changes to put it on the website.');
    } catch (err) { alert(err.message || 'The Diamond wall could not be added.'); }
    render();
  }

  let openId = null;                       // setup being edited
  let pick = null;                         // { id, spot } while the poster picker is open
  let pickQuery = '', pickCat = '';

  function fit(x) {
    const l = layoutOf(x);
    x.layout = l.id;
    x.spots = Array.from({ length: l.spots.length }, (_, i) => (x.spots || [])[i] || '');
    return l;
  }

  function render() {
    const root = $('#wallSetupEditor');
    const list = store();
    if (!root || !list) return;
    if (!layouts().length) { root.innerHTML = '<p>Wall layouts did not load. Refresh the page.</p>'; return; }
    ensureOwn(); applyPrices();
    const starter = !list.some(x => x.layout === 'diamond') && layouts().some(l => l.id === 'diamond')
      ? `<div class="ws-starter"><div><strong>InkWave Diamond starter</strong><span>Adds the 25-poster A5 diamond wall with its 25 print files and 2 product photos, uploaded to Firebase for you. Check it, then press Save all changes.</span></div><button type="button" data-ws-starter>+ Add Diamond wall</button></div>` : '';
    root.innerHTML = pricesHTML() + starter + (list.length ? list.map((x, i) => card(x, i)).join('') :
      '<div class="ws-empty"><strong>No wall setups yet.</strong><p>Create one, choose a layout, then tap each frame to pick a poster from your catalog.</p></div>');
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
          <span>${esc(l.name)} · ${l.posters} posters · ₹${l.price}</span>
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
            <p><b>Tap a frame</b> to choose a poster from your catalog, upload an image from your computer, or paste a Pinterest link. The big split frames print one image across several A3 sheets, so use landscape artwork there.</p>
            <div class="ws-fill"><select data-ws-fillcat>${cats.map(c => `<option value="${esc(c.id)}">${esc(c.name || c.id)}</option>`).join('')}</select><button type="button" data-ws-fill>Fill empty frames</button></div>
            <label class="ws-bulk">⬆ Upload posters for empty frames<input type="file" data-ws-bulk accept="image/png,image/jpeg,image/webp" multiple hidden></label>
            <p class="ws-bulk-note">Pick several files at once: they fill the empty frames in number order.</p>
            <button type="button" data-ws-clear>Clear all posters</button>
            <ol class="ws-spot-list">${l.spots.map((s, k) => { const lab = spotLabel(x.spots[k]); return `<li><button type="button" data-ws-spot="${k}"><em>${k + 1}</em><span>${s.split ? `${s.cols * s.rows}-pc A3 split` : s.size}</span><b>${lab ? esc(lab) : '— choose image —'}</b></button></li>`; }).join('')}</ol>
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
        <div class="ws-picker-head"><strong>Frame ${pick.spot + 1} · ${s.split ? `${s.cols * s.rows}-piece A3 split` : s.size}</strong><button type="button" data-ws-close>×</button></div>
        <div class="ws-picker-own">
          <label class="ws-own-upload">⬆ UPLOAD FROM COMPUTER<input type="file" id="wsOwnFile" accept="image/png,image/jpeg,image/webp" hidden></label>
          <form class="ws-own-pin" id="wsOwnPin"><input type="url" id="wsOwnPinInput" placeholder="…or paste a Pinterest link" inputmode="url"><button type="submit" id="wsOwnPinBtn">ADD FROM PINTEREST</button></form>
          <p class="ws-pick-error" id="wsPickError"></p>
          ${s.split ? `<p class="ws-pick-tip">This frame prints one image across ${s.cols * s.rows} A3 sheets (${Math.round(s.w)} × ${Math.round(s.h)} cm), so upload a large, sharp, ${s.w > s.h ? 'landscape' : 'portrait'} image.</p>` : ''}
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
    if (t.closest('[data-ws-starter]')) { addDiamondStarter(t.closest('[data-ws-starter]')); return; }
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
