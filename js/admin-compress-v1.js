/* InkWave admin · Compress website images (v1)
 * One click shrinks every image already uploaded to the website so pages load fast:
 *   product posters  → max 800 × 1000 px, about 100 KB or less
 *   category images  → max 700 × 875 px, about 70 KB or less
 *   ready-made walls → posters max 700 × 1000 px (~80 KB), product photos max 1400 px (~180 KB)
 * Print files are NOT needed here: the originals are printed from the owner's computer.
 * Wall images are saved straight away; product/category images go live with "Save all changes".
 */
(function () {
  const $ = s => document.querySelector(s);
  const fb = () => window.INKWAVES_FIREBASE;
  const say = m => { try { if (typeof status === 'function') status(m); } catch {} };
  const isData = v => typeof v === 'string' && v.startsWith('data:image/');
  const kb = n => `${Math.round(n * 0.75 / 1024)} KB`;          // base64 chars → bytes
  const TARGET = {
    product: { maxChars: 140000, maxWidth: 800, maxHeight: 1000 },
    category: { maxChars: 95000, maxWidth: 700, maxHeight: 875 },
    wall: { maxChars: 110000, maxWidth: 700, maxHeight: 1000 },
    wallPhoto: { maxChars: 240000, maxWidth: 1400, maxHeight: 1400 }
  };
  window.INKWAVE_IMAGE_TARGET = TARGET;

  async function shrink(src, t) {
    if (!isData(src) || src.length <= t.maxChars) return src;
    const out = await fb().compressImageDataUrl(src, t);
    return out && out.length < src.length ? out : src;
  }

  function mount() {
    const panel = $('#panel-products');
    if (!panel || $('#imgCompressCard')) return;
    const card = document.createElement('section');
    card.id = 'imgCompressCard'; card.className = 'img-compress';
    card.innerHTML = `<div><strong>Make the website load faster</strong>
      <span>Shrinks every poster, category and ready-made wall image already on the website to a small, sharp web size. Your print files on your computer are not touched.</span>
      <small id="imgCompressInfo"></small></div>
      <button type="button" id="imgCompressRun">Compress all images</button>`;
    panel.insertBefore(card, panel.firstElementChild ? panel.firstElementChild.nextSibling : null);
  }

  async function run(btn) {
    if (typeof data === 'undefined' || !data) return alert('The store has not loaded yet. Wait a moment and try again.');
    if (!fb()?.compressImageDataUrl || !fb()?.saveWallMedia) return alert('Firebase is not ready yet. Wait a moment and try again.');
    if (!confirm('Compress every image on the website to a small web size?\n\nPrint quality images stay on your computer. This cannot be undone for the website copies.')) return;
    try { if (typeof collect === 'function') collect(); } catch {}
    btn.disabled = true;
    const info = $('#imgCompressInfo');
    let before = 0, after = 0, count = 0;
    const tick = m => { btn.textContent = m; };
    try {
      const groups = [['product', data.products || []], ['category', data.categories || []]];
      for (const [kind, list] of groups) {
        const items = list.filter(x => isData(x?.image) && x.image.length > TARGET[kind].maxChars);
        for (let i = 0; i < items.length; i++) {
          tick(`${kind === 'product' ? 'Posters' : 'Categories'} ${i + 1}/${items.length}…`);
          const old = items[i].image, next = await shrink(old, TARGET[kind]);
          before += old.length; after += next.length; if (next !== old) { items[i].image = next; count++; }
        }
      }
      // Ready-made wall images (saved right away, one Firebase document each)
      const setups = Array.isArray(data.settings?.wallSetups) ? data.settings.wallSetups : [];
      const photoIds = new Set(setups.flatMap(x => (x.gallery || []).filter(v => String(v).startsWith('img:')).map(v => String(v).slice(4))));
      const ids = [...new Set(setups.flatMap(x => [...(x.spots || []), ...(x.gallery || [])]).filter(v => String(v).startsWith('img:')).map(v => String(v).slice(4)))];
      if (ids.length && fb().loadWallMedia) {
        tick('Loading wall images…');
        const media = await fb().loadWallMedia(ids);
        const big = ids.filter(id => isData(media[id]) && media[id].length > TARGET[photoIds.has(id) ? 'wallPhoto' : 'wall'].maxChars);
        for (let i = 0; i < big.length; i++) {
          tick(`Wall images ${i + 1}/${big.length}…`);
          const id = big[i], old = media[id], next = await shrink(old, TARGET[photoIds.has(id) ? 'wallPhoto' : 'wall']);
          before += old.length; after += next.length;
          if (next !== old) { await fb().saveWallMedia(id, next); count++; }
        }
      }
      try { if (typeof renderAll === 'function') renderAll(); } catch {}
      const msg = count ? `Compressed ${count} image${count === 1 ? '' : 's'}: ${kb(before)} → ${kb(after)}.` : 'Every image is already small. Nothing to compress.';
      if (info) info.textContent = count ? `${msg} Now press "Save all changes" to publish the poster and category images.` : msg;
      say(count ? `${msg} Press Save all changes to publish.` : msg);
    } catch (err) {
      alert(`Stopped: ${err.message || err}. Images compressed so far are kept. Press Save all changes, then run it again.`);
    } finally {
      btn.disabled = false; btn.textContent = 'Compress all images';
    }
  }

  document.addEventListener('click', e => { const b = e.target.closest('#imgCompressRun'); if (b) run(b); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  new MutationObserver(mount).observe(document.documentElement, { childList: true, subtree: true });
})();
