/* InkWave admin · Ready-made wall setups (v1)
 * Needs js/wall-layouts-v3.js. Uses the admin page's global `data` and `status()`.
 * Setups are saved with "Save all changes" inside data.settings.wallSetups:
 *   [{ id, name, tagline, layout, active, spots: [productId, …] }]
 * Each spot holds a catalog product id; the homepage only shows a setup once
 * every spot has a poster. Customers can still swap any poster for their own photo.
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
    root.innerHTML = list.length ? list.map((x, i) => card(x, i)).join('') :
      '<div class="ws-empty"><strong>No wall setups yet.</strong><p>Create one, choose a layout, then tap each frame to pick a poster from your catalog.</p></div>';
  }

  function card(x, i) {
    const l = fit(x);
    const filled = x.spots.filter(id => product(id)).length, total = l.spots.length;
    const complete = filled === total;
    const open = openId === x.id;
    const imgs = x.spots.map(id => thumb(product(id)?.image, 420));
    const cats = (typeof data !== 'undefined' && Array.isArray(data.categories)) ? data.categories : [];
    return `<section class="ws-card ${open ? 'open' : ''}" data-ws="${esc(x.id)}">
      <div class="ws-summary">
        <button type="button" class="ws-thumb" data-ws-toggle="${esc(x.id)}">${window.inkwaveWallMock(l, imgs)}</button>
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
          <div class="ws-wide"><label>Description on the wall page (optional — leave empty for an automatic one)</label><textarea data-ws-field="description" rows="3" placeholder="e.g. Built around a gold-on-black Mustang panorama, with vintage racing prints either side.">${esc(x.description)}</textarea></div>
        </div>
        <div class="ws-editor">
          <div class="ws-wall">${window.inkwaveWallMock(l, imgs, { spotAttr: 'ws-spot', numbers: true })}</div>
          <div class="ws-tools">
            <p><b>Tap a frame</b> to choose its poster. The big split frames print one poster across several A3 sheets, so use landscape artwork there when you have it.</p>
            <div class="ws-fill"><select data-ws-fillcat>${cats.map(c => `<option value="${esc(c.id)}">${esc(c.name || c.id)}</option>`).join('')}</select><button type="button" data-ws-fill>Fill empty frames</button></div>
            <button type="button" data-ws-clear>Clear all posters</button>
            <ol class="ws-spot-list">${l.spots.map((s, k) => { const p = product(x.spots[k]); return `<li><button type="button" data-ws-spot="${k}"><em>${k + 1}</em><span>${s.split ? `${s.cols * s.rows}-pc A3 split` : s.size}</span><b>${p ? esc(p.name) : '— choose poster —'}</b></button></li>`; }).join('')}</ol>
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
      <div class="ws-picker-card">
        <div class="ws-picker-head"><strong>Frame ${pick.spot + 1} · ${s.split ? `${s.cols * s.rows}-piece A3 split` : s.size}</strong><button type="button" data-ws-close>×</button></div>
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
  document.addEventListener('change', e => { if (e.target.id === 'wsPickCat') { pickCat = e.target.value; renderPicker(); } });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pick) { pick = null; renderPicker(); } });

  window.renderWallSetupsAdmin = render;
})();
