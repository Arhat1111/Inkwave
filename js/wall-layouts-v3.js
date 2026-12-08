/* InkWave · Build Your Wall layouts (v3)
 * Shared by the homepage wall builder and the admin panel.
 * Prices must match WALL_LAYOUTS in cloudflare-worker/inkwaves-payment-worker.js.
 *
 * Each layout is drawn on its own room photo (assets/walls/<id>.webp). A spot is
 * one frame in that photo, or a SPLIT: one photo printed across several A3 sheets
 * that join edge to edge (several frames in the photo).
 * spot = [paper, box %(x, y, w, h of the room photo), cols, rows, landscape sheets]
 * Each printed sheet is one uploaded file, so photoCount = number of sheets.
 * Sheet order: spot order, then left→right, top→bottom inside a split.
 */
(function () {
  const PAPER = { A3: { w: 29.7, h: 42 }, A4: { w: 21, h: 29.7 }, A5: { w: 14.8, h: 21 } };
  const SINGLE = { A3: 99, A4: 69, A5: 39 }; // regular one-by-one prices, for the struck price
  const RAW = [{"id":"compact","name":"The Starter","tag":"EASY START","price":249,"image":"assets/walls/compact.webp","card":"assets/walls/compact-card.webp","aspect":1.3215,"feet":"2.5 × 2.0 ft","spots":[["A4",[8.2,8.7,18.55,36.06],1,1,0],["A3",[33.2,14.74,33.6,66.79],1,1,0],["A4",[72.85,9.24,18.82,35.7],1,1,0],["A4",[8.33,50.62,18.55,34.81],1,1,0],["A4",[73.12,50.98,18.68,34.81],1,1,0]]},{"id":"studio","name":"The Zigzag","tag":"LEVEL UP","price":299,"image":"assets/walls/studio.webp","card":"assets/walls/studio-card.webp","aspect":1.4321,"feet":"3.8 × 2.6 ft","spots":[["A4",[8.07,9.1,15.34,31.36],1,1,0],["A4",[25.43,18.35,15.14,29.77],1,1,0],["A4",[42.58,9.25,15.14,31.21],1,1,0],["A4",[59.74,18.35,15.04,29.77],1,1,0],["A4",[76.69,9.1,15.24,31.36],1,1,0],["A4",[8.07,48.84,15.34,29.48],1,1,0],["A4",[25.43,54.34,15.24,30.49],1,1,0],["A4",[42.58,48.84,15.14,29.48],1,1,0],["A4",[59.74,54.34,15.14,30.49],1,1,0],["A4",[76.69,48.84,15.24,29.48],1,1,0]]},{"id":"large","name":"The Statement","tag":"PRO","price":479,"image":"assets/walls/large.webp","card":"assets/walls/large-card.webp","aspect":1.167,"feet":"4.5 × 3.0 ft","spots":[["A5",[19.02,7.47,9.7,15.38],1,1,0],["A5",[31.45,7.47,9.7,15.38],1,1,0],["A5",[43.97,7.47,9.6,15.38],1,1,0],["A5",[56.4,7.47,9.6,15.38],1,1,0],["A5",[68.83,7.47,9.6,15.38],1,1,0],["A4",[8.1,26.7,12.9,20.99],1,1,0],["A3",[23.73,31.21,52.26,35.27],3,1,0],["A4",[78.72,26.7,13.09,20.99],1,1,0],["A4",[8.1,50.77,12.99,19.67],1,1,0],["A4",[78.81,50.77,13.09,19.67],1,1,0],["A5",[20.9,73.63,8.85,13.96],1,1,0],["A5",[32.67,73.63,8.95,13.96],1,1,0],["A5",[44.54,73.63,8.95,13.96],1,1,0],["A5",[56.4,73.63,8.76,13.96],1,1,0],["A5",[68.08,73.63,9.23,13.96],1,1,0]]},{"id":"duo","name":"The Double Take","tag":"DOUBLE UP","price":549,"image":"assets/walls/duo.webp","card":"assets/walls/duo-card.webp","aspect":0.9946,"feet":"4.3 × 4.1 ft","spots":[["A5",[14.1,9.92,10.95,14.78],1,1,0],["A4",[28.52,6.36,12.58,18.45],1,1,0],["A5",[44.79,10.36,9.87,14.46],1,1,0],["A4",[58.35,6.47,12.58,18.45],1,1,0],["A5",[74.4,10.03,11.17,14.78],1,1,0],["A4",[8.13,28.59,14.1,19.74],1,1,0],["A3",[25.81,29.88,48.37,38.62],2,2,1],["A4",[77.77,28.59,13.99,19.74],1,1,0],["A4",[8.35,51.13,13.88,18.66],1,1,0],["A4",[77.98,51.13,13.88,18.66],1,1,0],["A5",[15.84,74.76,9.65,13.7],1,1,0],["A4",[28.96,73.35,12.26,16.07],1,1,0],["A5",[44.9,74.76,9.87,13.81],1,1,0],["A4",[58.46,73.35,12.15,16.07],1,1,0],["A5",[74.3,74.76,10.09,13.92],1,1,0]]},{"id":"mosaic","name":"The Mosaic","tag":"COLLECTOR","price":599,"image":"assets/walls/mosaic.webp","card":"assets/walls/mosaic-card.webp","aspect":1.2432,"feet":"4.5 × 3.5 ft","spots":[["A4",[17.1,6.11,11.09,19.89],1,1,0],["A4",[30.99,6.11,10.75,19.89],1,1,0],["A4",[44.12,6.11,10.84,19.79],1,1,0],["A4",[57.41,6.11,10.75,19.79],1,1,0],["A4",[70.96,6.11,11.01,19.89],1,1,0],["A4",[8.04,28.0,9.82,18.53],1,1,0],["A3",[21.25,28.95,57.32,36.42],3,1,0],["A4",[81.96,28.0,9.91,18.53],1,1,0],["A4",[8.21,48.84,9.65,18.21],1,1,0],["A4",[82.05,48.84,9.91,18.21],1,1,0],["A4",[19.14,68.42,10.16,18.42],1,1,0],["A4",[32.01,68.42,10.25,18.42],1,1,0],["A4",[44.79,68.42,10.25,18.42],1,1,0],["A4",[57.66,68.42,10.33,18.42],1,1,0],["A4",[70.62,68.42,10.25,18.32],1,1,0]]},{"id":"hero","name":"The Centrepiece","tag":"MAIN CHARACTER","price":666,"image":"assets/walls/hero.webp","card":"assets/walls/hero-card.webp","aspect":0.9718,"feet":"4.7 × 4.9 ft","spots":[["A5",[31.82,10.48,8.07,12.07],1,1,0],["A4",[43.43,5.37,12.87,17.36],1,1,0],["A5",[59.66,10.57,8.07,12.16],1,1,0],["A4",[17.23,19.21,11.42,16.21],1,1,0],["A3",[31.55,25.81,36.54,45.9],2,2,0],["A4",[70.9,19.21,11.6,16.21],1,1,0],["A5",[8.07,35.68,6.53,11.45],1,1,0],["A4",[17.23,38.24,11.51,16.65],1,1,0],["A4",[70.99,38.24,11.6,16.65],1,1,0],["A5",[85.4,35.68,6.53,11.45],1,1,0],["A5",[8.16,49.78,6.44,11.72],1,1,0],["A5",[85.49,49.87,6.44,11.72],1,1,0],["A4",[17.23,57.71,11.51,16.65],1,1,0],["A4",[70.99,57.71,11.79,16.65],1,1,0],["A5",[32.37,74.71,8.61,11.98],1,1,0],["A4",[44.51,74.71,11.7,14.98],1,1,0],["A5",[59.47,74.71,7.98,11.98],1,1,0]]},{"id":"showcase","name":"The Takeover","tag":"BIG SCREEN","price":739,"image":"assets/walls/showcase.webp","card":"assets/walls/showcase-card.webp","aspect":1.4893,"feet":"5.7 × 3.1 ft","spots":[["A5",[6.54,11.6,6.36,15.33],1,1,0],["A4",[15.22,9.73,10.47,22.93],1,1,0],["A3",[27.93,12.8,44.14,67.73],3,2,0],["A4",[74.22,9.73,10.56,22.93],1,1,0],["A5",[87.29,11.6,6.36,15.6],1,1,0],["A5",[6.62,30.27,6.27,14.67],1,1,0],["A5",[87.29,30.27,6.27,14.67],1,1,0],["A4",[15.4,36.13,10.3,22.53],1,1,0],["A4",[74.31,36.0,10.47,22.67],1,1,0],["A5",[6.62,48.67,6.27,15.07],1,1,0],["A5",[87.29,48.53,6.27,15.07],1,1,0],["A4",[15.4,62.13,10.38,21.6],1,1,0],["A4",[74.31,62.13,10.38,21.6],1,1,0],["A5",[6.62,67.2,6.27,14.53],1,1,0],["A5",[87.29,67.2,6.36,14.4],1,1,0]]},{"id":"diamond","name":"The Diamond","tag":"BOLD DIAMOND","price":699,"image":"assets/walls/diamond.webp","card":"assets/walls/diamond-card.webp","aspect":1.0,"feet":"4.9 × 3.7 ft","readyOnly":true,"spots":[["A5",[1.196,41.547,9.569,13.557],1,1,0],["A5",[12.201,34.051,9.569,13.557],1,1,0],["A5",[12.201,49.043,9.569,13.557],1,1,0],["A5",[23.206,26.555,9.569,13.557],1,1,0],["A5",[23.206,41.547,9.569,13.557],1,1,0],["A5",[23.206,56.539,9.569,13.557],1,1,0],["A5",[34.211,19.059,9.569,13.557],1,1,0],["A5",[34.211,34.051,9.569,13.557],1,1,0],["A5",[34.211,49.043,9.569,13.557],1,1,0],["A5",[34.211,64.035,9.569,13.557],1,1,0],["A5",[45.215,11.563,9.569,13.557],1,1,0],["A5",[45.215,26.555,9.569,13.557],1,1,0],["A5",[45.215,41.547,9.569,13.557],1,1,0],["A5",[45.215,56.539,9.569,13.557],1,1,0],["A5",[45.215,71.531,9.569,13.557],1,1,0],["A5",[56.22,19.059,9.569,13.557],1,1,0],["A5",[56.22,34.051,9.569,13.557],1,1,0],["A5",[56.22,49.043,9.569,13.557],1,1,0],["A5",[56.22,64.035,9.569,13.557],1,1,0],["A5",[67.225,26.555,9.569,13.557],1,1,0],["A5",[67.225,41.547,9.569,13.557],1,1,0],["A5",[67.225,56.539,9.569,13.557],1,1,0],["A5",[78.23,34.051,9.569,13.557],1,1,0],["A5",[78.23,49.043,9.569,13.557],1,1,0],["A5",[89.234,41.547,9.569,13.557],1,1,0]]}];

  const layouts = RAW.map(r => {
    const l = { ...r, defaultPrice: r.price };
    l.spots = r.spots.map(([size, box, cols, rows, land]) => {
      const p = PAPER[size], sheetW = land ? p.h : p.w, sheetH = land ? p.w : p.h;
      return { size, land: !!land, cols, rows, split: cols * rows > 1, sheetW, sheetH, w: +(sheetW * cols).toFixed(2), h: +(sheetH * rows).toFixed(2),
        x: box[0], y: box[1], bw: box[2], bh: box[3] };
    });
    l.sheets = [];
    l.spots.forEach((s, si) => {
      s.firstSheet = l.sheets.length;
      for (let rr = 0; rr < s.rows; rr++) for (let c = 0; c < s.cols; c++) {
        l.sheets.push({ spot: si, piece: rr * s.cols + c, pieces: s.cols * s.rows, size: s.size, land: s.land,
          x: s.x + c * s.bw / s.cols, y: s.y + rr * s.bh / s.rows, w: s.bw / s.cols, h: s.bh / s.rows });
      }
    });
    l.counts = l.sheets.reduce((m, s) => ((m[s.size] = (m[s.size] || 0) + 1), m), {});
    l.posters = l.sheets.length;
    l.separate = l.sheets.reduce((sum, s) => sum + SINGLE[s.size], 0);
    const singles = l.spots.filter(s => !s.split).reduce((m, s) => ((m[s.size] = (m[s.size] || 0) + 1), m), {});
    l.short = [
      ...l.spots.filter(s => s.split).map(s => `${s.cols * s.rows}-pc A3 split`),
      ...['A3', 'A4', 'A5'].filter(k => singles[k]).map(k => `${singles[k]} ${k}`)
    ].join(' + ');
    return l;
  });

  // Draw a layout's room photo with an image in each spot (used by the homepage
  // ready-made cards and the admin editor). images[i] = URL or '' for an empty spot.
  // opts.spotAttr adds data-<attr>="i" to each spot so it can be clicked.
  function mock(l, images = [], opts = {}) {
    const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const spots = l.spots.map((s, i) => {
      const src = images[i] || '';
      const cuts = s.split ? [
        ...Array.from({ length: s.cols - 1 }, (_, c) => `<i class="wm-cut v" style="left:${(c + 1) / s.cols * 100}%"></i>`),
        ...Array.from({ length: s.rows - 1 }, (_, r) => `<i class="wm-cut h" style="top:${(r + 1) / s.rows * 100}%"></i>`)
      ].join('') : '';
      const attr = opts.spotAttr ? ` data-${opts.spotAttr}="${i}"` : '';
      const tag = opts.spotAttr ? 'button type="button"' : 'span';
      const close = opts.spotAttr ? 'button' : 'span';
      return `<${tag} class="wm-spot ${src ? 'on' : ''} ${s.split ? 'split' : ''}"${attr} style="left:${s.x}%;top:${s.y}%;width:${s.bw}%;height:${s.bh}%">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : (opts.spotAttr ? `<b>+</b><small>${s.split ? `${s.cols * s.rows}× A3` : s.size}</small>` : '')}${cuts}${opts.numbers ? `<em>${i + 1}</em>` : ''}</${close}>`;
    }).join('');
    return `<div class="wall-mock" style="aspect-ratio:${l.aspect};background-image:url('${esc(opts.base || '')}${esc(l.image)}')">${spots}</div>`;
  }

  // Prices set in the admin panel (settings.wallPrices = { layoutId: rupees }) replace the defaults above.
  // The Cloudflare Worker reads the same values, so checkout charges what the site shows.
  function applyPrices(map) {
    let changed = false;
    layouts.forEach(l => {
      const n = Math.round(Number(map && map[l.id]));
      const next = Number.isFinite(n) && n >= 49 && n <= 20000 ? n : l.defaultPrice;
      if (next !== l.price) { l.price = next; changed = true; }
    });
    return changed;
  }
  // readyOnly layouts are only sold as ready-made walls, never offered in Build Your Wall.
  window.INKWAVE_WALL_LAYOUTS = layouts;
  window.inkwaveApplyWallPrices = applyPrices;
  window.inkwaveWallMock = mock;
  window.inkwaveWallLayout = id => layouts.find(l => l.id === String(id || '').replace(/^custom-wall-/, ''));
})();
