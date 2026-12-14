/* InkWave · Meta Pixel (2345506546213079)
   One file for every customer page. index.html already has Meta's base code
   inline; on other pages this file loads it. PageView is sent once per page.

   Helpers (all safe to call when the Pixel is blocked or not loaded):
     inkwavePixel.viewContent({ id, name, category, value })
     inkwavePixel.addToCart({ id, name, value, quantity })
     inkwavePixel.initiateCheckout({ value, ids, numItems })
     inkwavePixel.queuePurchase({ orderId, value, ids, numItems, method })
       -> stored, then sent ONCE from order-confirmed.html (eventID = order id)

   Browsers that send Global Privacy Control get consent revoked, so nothing is sent. */
(function () {
  var PIXEL_ID = '2345506546213079';
  var PENDING = 'inkwave-px-purchase';
  var FIRED = 'inkwave-px-fired';

  if (!window.fbq) {
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments) };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = []; t = b.createElement(e); t.async = !0;
      t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s)
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
    if (navigator.globalPrivacyControl === true) window.fbq('consent', 'revoke');
    window.fbq('init', PIXEL_ID);
    window.fbq('track', 'PageView');
  } else if (navigator.globalPrivacyControl === true) {
    window.fbq('consent', 'revoke');
  }

  function send(name, data, opts) {
    try { if (typeof window.fbq === 'function') window.fbq('track', name, data, opts || {}); } catch (e) { /* never break the shop */ }
  }
  function money(v) { v = Number(v); return isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0; }
  function readJSON(k, fallback) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; } }
  function writeJSON(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  // the same item re-rendering (wall pages fill in progressively) must not count twice
  var lastView = { id: '', at: 0 };

  var api = {
    viewContent: function (p) {
      if (!p || !p.id) return;
      var now = Date.now();
      if (lastView.id === p.id && now - lastView.at < 30000) return;
      lastView = { id: p.id, at: now };
      var d = { content_ids: [String(p.id)], content_type: 'product', currency: 'INR' };
      if (p.name) d.content_name = String(p.name);
      if (p.category) d.content_category = String(p.category);
      if (money(p.value)) d.value = money(p.value);
      send('ViewContent', d);
    },
    addToCart: function (p) {
      if (!p || !p.id) return;
      var q = Math.max(1, Number(p.quantity) || 1);
      var d = { content_ids: [String(p.id)], content_type: 'product', currency: 'INR', contents: [{ id: String(p.id), quantity: q }] };
      if (p.name) d.content_name = String(p.name);
      if (money(p.value)) d.value = money(p.value);
      send('AddToCart', d);
    },
    initiateCheckout: function (p) {
      p = p || {};
      var d = { currency: 'INR', content_type: 'product' };
      if (money(p.value)) d.value = money(p.value);
      if (p.ids && p.ids.length) d.content_ids = p.ids.map(String);
      if (p.numItems) d.num_items = Number(p.numItems) || undefined;
      send('InitiateCheckout', d);
    },
    // Called only after the order is confirmed (online: Razorpay says paid; COD: order saved).
    queuePurchase: function (p) {
      if (!p || !p.orderId) return;
      writeJSON(PENDING, { orderId: String(p.orderId), value: money(p.value), ids: (p.ids || []).map(String), numItems: Number(p.numItems) || 0, method: p.method || '', at: Date.now() });
    },
    // order-confirmed.html: send the queued purchase for this order, once.
    flushPurchase: function (orderId, opts) {
      opts = opts || {};
      var pending = readJSON(PENDING, null);
      if (!pending || !orderId || pending.orderId !== String(orderId)) return false;
      if (Date.now() - (pending.at || 0) > 3 * 24 * 3600 * 1000) { try { localStorage.removeItem(PENDING); } catch (e) {} return false; }
      var fired = readJSON(FIRED, []);
      if (fired.indexOf(pending.orderId) !== -1) { try { localStorage.removeItem(PENDING); } catch (e) {} return false; }
      var d = { currency: 'INR', value: pending.value, content_type: 'product' };
      if (pending.ids.length) d.content_ids = pending.ids;
      if (pending.numItems) d.num_items = pending.numItems;
      send('Purchase', d, { eventID: 'purchase-' + pending.orderId });
      fired.push(pending.orderId); writeJSON(FIRED, fired.slice(-50));
      try { localStorage.removeItem(PENDING); } catch (e) {}
      return true;
    },
    hasFired: function (orderId) { return readJSON(FIRED, []).indexOf(String(orderId)) !== -1; }
  };
  window.inkwavePixel = api;
})();
