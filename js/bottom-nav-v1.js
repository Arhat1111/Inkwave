/* InkWave · phone bottom navigation: HOME · EXPLORE · BUILD WALL · BAG.
 * Shown only on screens 760px wide or less (see css/bottom-nav-v1.css).
 * Works on the homepage, the products page and product pages.
 */
(function () {
  if (document.querySelector('.iw-bottom-nav')) return;
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const onHome = page === '' || page === 'index.html' || page === 'index';
  const active = onHome ? 'home' : (page.startsWith('product') ? 'explore' : '');
  const icon = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
    explore: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
    build: '<rect x="3" y="3" width="7.5" height="10" rx="1"/><rect x="13.5" y="3" width="7.5" height="6" rx="1"/><rect x="13.5" y="12" width="7.5" height="9" rx="1"/><rect x="3" y="16" width="7.5" height="5" rx="1"/>',
    bag: '<path d="M6 8h12l-1 12H7L6 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/>'
  };
  const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${icon[k]}</svg>`;
  const link = (k, href, label, extra) =>
    `<a href="${href}" data-bn="${k}"${active === k ? ' aria-current="page"' : ''}${k === 'build' ? ' class="iw-bn-build"' : ''}>${svg(k)}<span>${label}</span>${extra || ''}</a>`;
  const nav = document.createElement('nav');
  nav.className = 'iw-bottom-nav';
  nav.setAttribute('aria-label', 'Quick links');
  nav.innerHTML =
    link('home', onHome ? '#top' : 'index.html', 'Home') +
    link('explore', 'products.html', 'Explore') +
    link('build', onHome ? '#build-wall' : 'index.html#build-wall', 'Build wall') +
    link('bag', onHome ? '#bag' : 'index.html?cart=1', 'Bag', '<b class="iw-bn-count" hidden>0</b>');
  document.body.appendChild(nav);
  document.documentElement.classList.add('has-bottom-nav');

  nav.addEventListener('click', e => {
    const a = e.target.closest('a[data-bn]');
    if (!a || !onHome) return;
    if (a.dataset.bn === 'bag') {
      const btn = document.getElementById('cartButton');
      if (btn) { e.preventDefault(); btn.click(); }
    } else if (a.dataset.bn === 'home') {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  const count = nav.querySelector('.iw-bn-count');
  function fromStorage() {
    try {
      const items = JSON.parse(localStorage.getItem('inkwave-cart-v4') || '[]') || [];
      return items.reduce((n, i) => n + (Number(i && i.quantity) || 0), 0);
    } catch (e) { return 0; }
  }
  function update() {
    const badge = document.getElementById('cartCount') || document.getElementById('productsCartCount') || document.getElementById('productCartCount');
    const n = badge && /^\d+$/.test(badge.textContent.trim()) ? Number(badge.textContent.trim()) : fromStorage();
    count.textContent = n > 99 ? '99+' : String(n);
    count.hidden = !n;
  }
  update();
  ['cartCount', 'productsCartCount', 'productCartCount'].forEach(id => {
    const el = document.getElementById(id);
    if (el && 'MutationObserver' in window) new MutationObserver(update).observe(el, { childList: true, characterData: true, subtree: true });
  });
  window.addEventListener('storage', e => { if (e.key === 'inkwave-cart-v4') update(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
})();
