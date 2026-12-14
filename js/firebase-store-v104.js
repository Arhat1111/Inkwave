const FIREBASE_VERSION = "12.17.1";
// The shop pages only read the catalog (and write checkout orders), so they use the small
// "Firestore Lite" SDK and skip Firebase Auth: about a quarter of the code to download and run
// on a phone. The admin page keeps the full SDK and signs in as before.
const IS_ADMIN_PAGE = /admin/i.test(location.pathname);

async function importFirebasePart(part) {
  const urls = [
    `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/firebase-${part}.js`,
    `https://esm.sh/firebase@${FIREBASE_VERSION}/${part === 'firestore-lite' ? 'firestore/lite' : part}`
  ];
  let lastError;
  for (const url of urls) {
    try { return await import(url); }
    catch (error) { lastError = error; console.warn(`Firebase ${part} failed from ${url}`, error); }
  }
  throw lastError || new Error(`Firebase ${part} could not be loaded.`);
}

let appSdk, firestoreSdk, authSdk = null;
try {
  if (IS_ADMIN_PAGE) {
    [appSdk, firestoreSdk, authSdk] = await Promise.all([
      importFirebasePart('app'),
      importFirebasePart('firestore'),
      importFirebasePart('auth')
    ]);
  } else {
    [appSdk, firestoreSdk] = await Promise.all([
      importFirebasePart('app'),
      importFirebasePart('firestore-lite').catch(() => importFirebasePart('firestore'))
    ]);
  }
} catch (error) {
  window.INKWAVES_FIREBASE_LOAD_ERROR = error;
  window.dispatchEvent(new CustomEvent('inkwaves-firebase-error', { detail: { message: String(error?.message || error) } }));
  throw error;
}

const { initializeApp } = appSdk;
const { getFirestore, collection, getDocs, doc, getDoc, setDoc, deleteDoc } = firestoreSdk;

const firebaseConfig = {
  apiKey: "AIzaSyBwUGzv4TJoAbs0_WSAZe8pn0KHVdADcEg",
  authDomain: "inkwaves-51327.firebaseapp.com",
  projectId: "inkwaves-51327",
  storageBucket: "inkwaves-51327.firebasestorage.app",
  messagingSenderId: "743178781397",
  appId: "1:743178781397:web:37a2ef39977ec002c7585c",
  measurementId: "G-QEVB57QL8Q"
};

const ADMIN_UID = "WV1xGunguGhnMEl5XmelNztNVZx2";
const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
let auth = authSdk ? authSdk.getAuth(app) : null;
// Auth is only downloaded on the shop pages if something actually needs it.
async function ensureAuth() {
  if (!authSdk) authSdk = await importFirebasePart('auth');
  if (!auth) auth = authSdk.getAuth(app);
  return auth;
}

// Start the two small reads the homepage needs first, at the same time as the big catalog read:
//  · settings/store  — wall setups, prices, review text (lets a shared wall link open sooner)
//  · settings/review-wall — small, ready-made photos for the sliding customer-review wall
const docData = snap => (snap && snap.exists()) ? stripMeta(snap.data()) : null;
let earlyStoreSnap = IS_ADMIN_PAGE ? null : getDoc(doc(db, 'settings', 'store')).catch(() => null);
const IS_HOME_PAGE = !IS_ADMIN_PAGE && (!/\.html?$/i.test(location.pathname) || /\/index\.html?$/i.test(location.pathname));
const reviewWallPromise = !IS_HOME_PAGE ? Promise.resolve(null)
  : getDoc(doc(db, 'settings', 'review-wall')).then(docData).catch(() => null);
if (earlyStoreSnap) earlyStoreSnap.then(snap => {
  const data = docData(snap);
  if (!data) return;
  window.INKWAVES_EARLY_STORE = data;
  window.dispatchEvent(new CustomEvent('inkwave-early-store', { detail: data }));
});
reviewWallPromise.then(data => {
  if (!data || !Array.isArray(data.items) || !data.items.length) return;
  window.INKWAVES_REVIEW_WALL = data;
  window.dispatchEvent(new CustomEvent('inkwave-review-wall', { detail: data }));
});

let lastLoaded = null;
let lastCatalogDocs = { products: [], categories: [] };
const mediaCache = {
  wall: new Map(),
  product: new Map(),
  category: new Map(),
  review: new Map()
};

const clone = value => JSON.parse(JSON.stringify(value));
const clean = value => JSON.parse(JSON.stringify(value, (_, v) => v === undefined ? null : v));
const stable = value => JSON.stringify(clean(value));
const isInlineImage = value => typeof value === 'string' && value.startsWith('data:image/');

function stripMeta(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  delete out.updatedAt;
  delete out.createdAt;
  return out;
}

async function readCollection(name) {
  const snap = await getDocs(collection(db, name));
  return snap.docs
    .map(d => ({ id: d.id, ...stripMeta(d.data()) }))
    .sort((a,b)=>(Number(a.order)||0)-(Number(b.order)||0));
}

function safeMediaId(value) {
  return encodeURIComponent(String(value || '').trim());
}

function mediaDocId(kind, id) {
  if (kind === 'review') return `review-media-${String(id)}`;
  return `${kind}-media-${safeMediaId(id)}`;
}

async function readMediaDoc(kind, id) {
  const key = String(id);
  const cache = mediaCache[kind];
  if (cache.has(key)) return cache.get(key);
  const snap = await getDoc(doc(db, 'settings', mediaDocId(kind, key)));
  const value = snap.exists() ? stripMeta(snap.data()) : null;
  cache.set(key, value);
  return value;
}

async function loadMediaBatch(kind, ids) {
  const unique = [...new Set((ids || []).map(String).filter(Boolean))];
  const out = {};
  for (let i = 0; i < unique.length; i += 40) {
    const slice = unique.slice(i, i + 40);
    const rows = await Promise.all(slice.map(async id => [id, await readMediaDoc(kind, id)]));
    rows.forEach(([id, value]) => { if (value) out[id] = value; });
  }
  return out;
}

// Ready-made wall images uploaded by the admin (from a computer or Pinterest).
// Stored like product media: settings/wall-media-<id> = { image }.
async function loadWallMedia(ids) {
  const rows = await loadMediaBatch('wall', ids);
  return Object.fromEntries(Object.entries(rows).map(([id, value]) => [id, value?.image || '']));
}
async function saveWallMedia(id, image) {
  requireAdmin();
  const key = String(id || '').trim();
  if (!/^[A-Za-z0-9_-]{4,60}$/.test(key)) throw new Error('Invalid wall image id.');
  if (!String(image || '').startsWith('data:image/')) throw new Error('Wall image must be an image.');
  await setDoc(doc(db, 'settings', mediaDocId('wall', key)), { image });
  mediaCache.wall.set(key, { image });
  return key;
}

async function loadProductMedia(ids) {
  const rows = await loadMediaBatch('product', ids);
  return Object.fromEntries(Object.entries(rows).map(([id, value]) => [id, value?.image || '']));
}

async function loadCategoryMedia(ids) {
  const rows = await loadMediaBatch('category', ids);
  return Object.fromEntries(Object.entries(rows).map(([id, value]) => [id, value?.image || '']));
}

async function loadReviewMedia(ids) {
  return loadMediaBatch('review', ids);
}

function reviewId(review, index) {
  const current = String(review?.id || '').trim();
  return current || `review-${String(index + 1).padStart(3,'0')}`;
}

// ---------- Catalog index ----------
// settings/catalog-index (+ catalog-index-1, -2 … if the catalog outgrows one document) holds every
// product and category as JSON text, so a visitor's phone makes 1–2 reads instead of ~1,000.
// That keeps the site inside Firestore's free 50,000 reads a day and makes it load faster.
const CATALOG_CHUNK_CHARS = 700000;
function textHash(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(h >>> 0).toString(36)}:${str.length}`;
}
async function readCatalogIndex() {
  const main = docData(await getDoc(doc(db, 'settings', 'catalog-index')));
  if (!main || typeof main.json !== 'string') return null;
  let products = JSON.parse(main.json);
  const categories = JSON.parse(main.categoriesJson || '[]');
  const parts = Math.max(1, Number(main.parts) || 1);
  if (parts > 1) {
    const rest = await Promise.all(Array.from({ length: parts - 1 }, (_, i) => getDoc(doc(db, 'settings', `catalog-index-${i + 1}`)).then(docData)));
    for (const r of rest) {
      if (!r || r.sig !== main.sig || typeof r.json !== 'string') return null;   // half-updated: use the collections
      products = products.concat(JSON.parse(r.json));
    }
  }
  if (!Array.isArray(products) || !Array.isArray(categories) || !products.length) return null;
  return { products, categories };
}
let catalogIndexJob = null;
async function writeCatalogIndex(products, categories) {
  if (!isAdminUser()) return false;
  if (catalogIndexJob) await catalogIndexJob.catch(() => {});
  catalogIndexJob = (async () => {
    const list = (products || []).map(p => clean(p));
    const cats = (categories || []).map(c => clean(c));
    const categoriesJson = JSON.stringify(cats);
    // Signature ignores key order, so an unchanged catalog is never rewritten.
    const sorted = v => Array.isArray(v) ? v.map(sorted) : (v && typeof v === 'object') ? Object.keys(v).sort().reduce((o, k) => (o[k] = sorted(v[k]), o), {}) : v;
    const sig = textHash(JSON.stringify(sorted(list)) + '|' + JSON.stringify(sorted(cats)));
    const cur = docData(await getDoc(doc(db, 'settings', 'catalog-index')));
    if (cur && cur.sig === sig) return false;
    const chunks = [[]]; let size = 0;
    const bytes = new TextEncoder();               // Firestore's 1 MiB limit counts bytes, not characters
    for (const p of list) {
      const n = bytes.encode(JSON.stringify(p)).length + 1;
      if (size + n > CATALOG_CHUNK_CHARS && chunks[chunks.length - 1].length) { chunks.push([]); size = 0; }
      chunks[chunks.length - 1].push(p); size += n;
    }
    // Extra parts first, then the main document that points to them.
    for (let i = 1; i < chunks.length; i++) await setDoc(doc(db, 'settings', `catalog-index-${i}`), { sig, json: JSON.stringify(chunks[i]) });
    await setDoc(doc(db, 'settings', 'catalog-index'), { sig, parts: chunks.length, json: JSON.stringify(chunks[0]), categoriesJson, updatedAt: new Date().toISOString() });
    return true;
  })();
  return catalogIndexJob;
}

async function loadMergedData(baseData, options = {}) {
  const includeAllMedia = Boolean(options.includeAllMedia);
  const base = clone(baseData || {
    settings:{}, heroSlides:[], categories:[], products:[], commerce:{sizes:{},finishes:{}}, reviews:[]
  });

  try {
    const early = earlyStoreSnap;
    earlyStoreSnap = null;                 // reuse the early read once; later loads read fresh
    // Shop pages read the whole catalog from settings/catalog-index (1–2 reads) instead of one
    // read per poster (~1,000). The admin page always reads the real collections and keeps the
    // index up to date.
    const readCatalog = async () => {
      const fast = IS_ADMIN_PAGE ? null : await readCatalogIndex().catch(() => null);
      if (fast) return [fast.products, fast.categories];
      return Promise.all([readCollection('products'), readCollection('categories')]);
    };
    const [[products, categories], settingsSnap] = await Promise.all([
      readCatalog(),
      (early || Promise.resolve(null)).then(snap => snap || getDoc(doc(db, 'settings', 'store')))
    ]);
    if (IS_ADMIN_PAGE) writeCatalogIndex(products, categories).catch(e => console.warn('Catalog index update skipped:', e));

    lastCatalogDocs = {
      products: clone(products),
      categories: clone(categories)
    };

    let legacyProducts = [];
    let legacyCategories = [];
    if (settingsSnap.exists()) {
      const s = stripMeta(settingsSnap.data());
      if (s.settings) base.settings = { ...base.settings, ...s.settings };
      if (s.commerce) base.commerce = { ...base.commerce, ...s.commerce };
      if (Array.isArray(s.heroSlides)) base.heroSlides = s.heroSlides;
      if (Array.isArray(s.reviews)) base.reviews = s.reviews;
      // Compatibility with older InkWave builds that stored the catalog in
      // settings/store rather than one Firestore document per product/category.
      if (Array.isArray(s.products)) legacyProducts = s.products;
      if (Array.isArray(s.categories)) legacyCategories = s.categories;
    }

    // Merge the modern collections with any legacy catalog still stored in
    // settings/store. Modern documents win on duplicate IDs, while legacy-only
    // products/categories remain visible until they are deliberately migrated
    // or removed. This prevents older products from disappearing just because
    // one newer product exists in the dedicated Firestore collection.
    const mergeCatalog = (legacy, modern) => {
      const merged = new Map();
      (Array.isArray(legacy) ? legacy : []).forEach((item, index) => {
        const id = String(item?.id || '').trim();
        if (id) merged.set(id, { ...item, __sourceOrder: Number(item?.order ?? index) });
      });
      (Array.isArray(modern) ? modern : []).forEach((item, index) => {
        const id = String(item?.id || '').trim();
        if (id) {
          const prior = merged.get(id) || {};
          merged.set(id, { ...prior, ...item, __sourceOrder: Number(item?.order ?? prior.__sourceOrder ?? index) });
        }
      });
      return [...merged.values()]
        .sort((a,b)=>(Number(a.__sourceOrder)||0)-(Number(b.__sourceOrder)||0))
        .map(({__sourceOrder, ...item}) => item);
    };

    base.products = mergeCatalog(legacyProducts, products);
    base.categories = mergeCatalog(legacyCategories, categories);
    base.reviews = (base.reviews || []).map((review,index) => ({
      ...review,
      id: reviewId(review,index),
      image: review.image || '',
      productImages: Array.isArray(review.productImages) ? review.productImages : []
    }));

    if (includeAllMedia) {
      const [productMedia, categoryMedia, reviewMedia] = await Promise.all([
        loadProductMedia(base.products.map(p => p.id)),
        loadCategoryMedia(base.categories.map(c => c.id)),
        loadReviewMedia(base.reviews.map(r => r.id))
      ]);

      base.products = base.products.map(p => ({ ...p, image: p.image || productMedia[p.id] || '' }));
      base.categories = base.categories.map(c => ({ ...c, image: c.image || categoryMedia[c.id] || '' }));
      base.reviews = base.reviews.map(r => {
        const media = reviewMedia[r.id] || {};
        return {
          ...r,
          image: media.avatar || r.image || '',
          productImages: Array.isArray(media.productImages)
            ? media.productImages
            : (Array.isArray(r.productImages) ? r.productImages : [])
        };
      });
    }

    lastLoaded = clone(base);
    // The admin keeps the homepage review wall up to date (in the background).
    if (includeAllMedia && IS_ADMIN_PAGE) ensureReviewWall(base.reviews).catch(e => console.warn('Review wall update skipped:', e));
    return base;
  } catch (error) {
    console.error('InkWave Firebase load failed:', error);
    throw new Error('Could not connect to the InkWave Firebase catalog.');
  }
}

async function syncCollection(name, currentItems, previousItems) {
  const next = new Map((currentItems || []).map((item,index) => [String(item.id), clean({...item,order:index})]));
  const prev = new Map((previousItems || []).map(item => [String(item.id), clean(item)]));
  const jobs = [];

  for (const [id, item] of next) {
    const old = prev.get(id);
    if (!old || stable(old) !== stable(item)) {
      const payload = { ...item };
      delete payload.id;
      jobs.push(() => setDoc(doc(db, name, id), payload));
    }
  }

  for (const id of prev.keys()) {
    if (!next.has(id)) jobs.push(() => deleteDoc(doc(db, name, id)));
  }

  for (let i = 0; i < jobs.length; i += 20) {
    await Promise.all(jobs.slice(i, i + 20).map(fn => fn()));
  }
}

function catalogMetadata(item) {
  const out = clean(item || {});
  if (isInlineImage(out.image)) delete out.image;
  return out;
}

async function syncMediaDocs(kind, currentItems) {
  const jobs = [];
  for (const item of currentItems || []) {
    const id = String(item?.id || '');
    if (!id) continue;
    const image = isInlineImage(item?.image) ? item.image : '';
    const currentCached = mediaCache[kind].get(id);
    const cachedImage = currentCached?.image || '';

    if (image) {
      if (cachedImage !== image) {
        jobs.push(async () => {
          await setDoc(doc(db, 'settings', mediaDocId(kind, id)), { image });
          mediaCache[kind].set(id, { image });
        });
      }
    } else if (currentCached) {
      jobs.push(async () => {
        await deleteDoc(doc(db, 'settings', mediaDocId(kind, id)));
        mediaCache[kind].set(id, null);
      });
    }
  }

  for (let i = 0; i < jobs.length; i += 12) {
    await Promise.all(jobs.slice(i, i + 12).map(fn => fn()));
  }
}

async function syncReviewMedia(currentItems, previousItems) {
  const next = new Map((currentItems || []).map(item => [String(item.id), clean(item)]));
  const prev = new Map((previousItems || []).map(item => [String(item.id), clean(item)]));
  const jobs = [];

  for (const [id, item] of next) {
    const old = prev.get(id);
    if (!old || stable(old) !== stable(item)) {
      const payload = { ...item };
      delete payload.id;
      jobs.push(async () => {
        await setDoc(doc(db, 'settings', mediaDocId('review', id)), payload);
        mediaCache.review.set(id, payload);
      });
    }
  }

  for (const id of prev.keys()) {
    if (!next.has(id)) {
      jobs.push(async () => {
        await deleteDoc(doc(db, 'settings', mediaDocId('review', id)));
        mediaCache.review.set(id, null);
      });
    }
  }

  for (let i = 0; i < jobs.length; i += 12) {
    await Promise.all(jobs.slice(i, i + 12).map(fn => fn()));
  }
}

function safetyCheckCatalog(current, previous) {
  if ((previous.products || []).length > 0 && (current.products || []).length === 0) {
    throw new Error('Safety stop: refusing to replace a non-empty Firebase product catalog with an empty one. Remove products individually instead.');
  }
  if ((previous.categories || []).length > 0 && (current.categories || []).length === 0) {
    throw new Error('Safety stop: refusing to replace a non-empty Firebase category catalog with an empty one. Remove categories individually instead.');
  }
}

async function saveWholeStore(data) {
  requireAdmin();
  const current = clean(data);
  const previous = lastLoaded || { products:[], categories:[], reviews:[] };

  safetyCheckCatalog(current, previous);

  current.reviews = (current.reviews || []).map((review,index) => ({
    ...review,
    id: reviewId(review,index),
    productImages: Array.isArray(review.productImages) ? review.productImages.slice(0,4) : []
  }));

  // Ensure we know whether media docs already exist before deciding what to write.
  await Promise.all([
    loadProductMedia((current.products || []).map(p => p.id)),
    loadCategoryMedia((current.categories || []).map(c => c.id)),
    loadReviewMedia((current.reviews || []).map(r => r.id))
  ]);

  const productMetadata = (current.products || []).map(catalogMetadata);
  const categoryMetadata = (current.categories || []).map(catalogMetadata);

  const reviewMedia = current.reviews.map((review,index) => ({
    id: reviewId(review,index),
    avatar: review.image || '',
    productImages: Array.isArray(review.productImages) ? review.productImages.slice(0,4) : []
  }));
  const previousReviewMedia = (previous.reviews || []).map((review,index) => ({
    id: reviewId(review,index),
    avatar: review.image || '',
    productImages: Array.isArray(review.productImages) ? review.productImages.slice(0,4) : []
  }));

  await Promise.all([
    syncCollection('products', productMetadata, lastCatalogDocs.products || []),
    syncCollection('categories', categoryMetadata, lastCatalogDocs.categories || []),
    syncMediaDocs('product', current.products || []),
    syncMediaDocs('category', current.categories || []),
    syncReviewMedia(reviewMedia, previousReviewMedia)
  ]);

  const reviewMetadata = current.reviews.map(review => {
    const { image, productImages, ...metadata } = review;
    return metadata;
  });

  const settingsPayload = clean({
    settings: current.settings || {},
    commerce: current.commerce || {},
    heroSlides: current.heroSlides || [],
    reviews: reviewMetadata,
    schemaVersion: 98
  });

  await setDoc(doc(db, 'settings', 'store'), settingsPayload);

  lastCatalogDocs = {
    products: clone(productMetadata.map((item,index) => ({...item, order:index}))),
    categories: clone(categoryMetadata.map((item,index) => ({...item, order:index})))
  };
  lastLoaded = clone(current);
  try { await writeCatalogIndex(lastCatalogDocs.products, lastCatalogDocs.categories); } catch (e) { console.warn('Catalog index update skipped:', e); }
  ensureReviewWall(current.reviews).catch(e => console.warn('Review wall update skipped:', e));
  return clone(current);
}

// ---------- Homepage review wall ----------
// settings/review-wall holds small copies (about 420 px, ~18 KB) of up to two customer photos per
// review, so the sliding wall on the homepage downloads well under 1 MB in one read instead of every
// full-size review photo. Rebuilt by the admin page whenever the reviews change.
const isRealReview = r => r && r.product !== 'Review placeholder' && String(r.name || '').toUpperCase() !== 'YOUR CUSTOMER';
function reviewWallSig(reviews) {
  return (reviews || []).filter(isRealReview).map(r => [
    r.id, r.name, r.rating, r.text, r.location, r.product,
    (Array.isArray(r.productImages) ? r.productImages : []).slice(0, 2).map(x => `${String(x).length}:${String(x).slice(-48)}`).join(',')
  ].join('|')).join('~');
}
let reviewWallJob = null;
async function ensureReviewWall(reviews, { force = false } = {}) {
  if (!isAdminUser()) return false;
  if (reviewWallJob) await reviewWallJob.catch(() => {});
  reviewWallJob = (async () => {
    const sig = reviewWallSig(reviews);
    if (!force) {
      const cur = docData(await getDoc(doc(db, 'settings', 'review-wall')));
      if (cur && cur.sig === sig) return false;
    }
    const items = [];
    for (const r of (reviews || []).filter(isRealReview)) {
      const photos = [];
      for (const src of (Array.isArray(r.productImages) ? r.productImages : []).filter(isInlineImage).slice(0, 2)) {
        try { photos.push(await compressImageDataUrl(src, { maxChars: 24000, maxWidth: 420, maxHeight: 560 })); } catch {}
      }
      items.push(clean({ id: r.id, name: r.name || '', rating: Number(r.rating) || 5, text: String(r.text || ''),
        location: r.location || '', product: r.product || '', photos }));
    }
    // Stay well under Firestore's 1 MB document limit: drop second photos first, then the oldest reviews.
    let size = JSON.stringify(items).length;
    for (let i = items.length - 1; size > 900000 && i >= 0; i--) {
      if (items[i].photos.length > 1) { size -= items[i].photos[1].length; items[i].photos = items[i].photos.slice(0, 1); }
    }
    while (size > 900000 && items.length) size -= JSON.stringify(items.pop()).length;
    await setDoc(doc(db, 'settings', 'review-wall'), { sig, items, updatedAt: new Date().toISOString() });
    return true;
  })();
  return reviewWallJob;
}

async function removeLegacyCatalogItem(field, id) {
  const settingsRef = doc(db, 'settings', 'store');
  const snap = await getDoc(settingsRef);
  if (!snap.exists()) return;
  const current = stripMeta(snap.data());
  const list = Array.isArray(current?.[field]) ? current[field] : null;
  if (!list) return;
  const next = list.filter(item => String(item?.id || '') !== String(id));
  if (next.length !== list.length) {
    await setDoc(settingsRef, { [field]: clean(next) }, { merge: true });
  }
}

async function deleteProduct(productId) {
  requireAdmin();
  const id = String(productId || '').trim();
  if (!id) throw new Error('Product ID is missing.');

  await Promise.all([
    deleteDoc(doc(db, 'products', id)),
    deleteDoc(doc(db, 'settings', mediaDocId('product', id))),
    removeLegacyCatalogItem('products', id)
  ]);

  mediaCache.product.set(id, null);
  lastCatalogDocs.products = (lastCatalogDocs.products || []).filter(p => String(p.id) !== id);
  if (lastLoaded) lastLoaded.products = (lastLoaded.products || []).filter(p => String(p.id) !== id);
  try { await writeCatalogIndex(lastCatalogDocs.products, lastCatalogDocs.categories); } catch (e) { console.warn('Catalog index update skipped:', e); }
  return true;
}

async function deleteCategory(categoryId) {
  requireAdmin();
  const id = String(categoryId || '').trim();
  if (!id) throw new Error('Category ID is missing.');

  await Promise.all([
    deleteDoc(doc(db, 'categories', id)),
    deleteDoc(doc(db, 'settings', mediaDocId('category', id))),
    removeLegacyCatalogItem('categories', id)
  ]);

  mediaCache.category.set(id, null);
  lastCatalogDocs.categories = (lastCatalogDocs.categories || []).filter(c => String(c.id) !== id);
  if (lastLoaded) lastLoaded.categories = (lastLoaded.categories || []).filter(c => String(c.id) !== id);
  try { await writeCatalogIndex(lastCatalogDocs.products, lastCatalogDocs.categories); } catch (e) { console.warn('Catalog index update skipped:', e); }
  return true;
}

function hasInlineCatalogMedia(data) {
  return Boolean(
    (data?.products || []).some(p => isInlineImage(p?.image)) ||
    (data?.categories || []).some(c => isInlineImage(c?.image))
  );
}

async function optimizeCatalogMedia(data) {
  requireAdmin();
  if (!hasInlineCatalogMedia(data)) return false;
  await saveWholeStore(data);
  return true;
}


/**
 * Restore the archived InkWave catalog without overwriting current products.
 * Only IDs missing from the dedicated Firestore collections are created.
 * Existing modern product/category documents always win.
 */
async function restoreArchivedCatalog(archive, options = {}) {
  requireAdmin();

  const archivedProducts = Array.isArray(archive?.products) ? archive.products : [];
  const archivedCategories = Array.isArray(archive?.categories) ? archive.categories : [];
  if (!archivedProducts.length && !archivedCategories.length) {
    throw new Error('The archived catalog file is empty or invalid.');
  }

  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const [productSnap, categorySnap] = await Promise.all([
    getDocs(collection(db, 'products')),
    getDocs(collection(db, 'categories'))
  ]);

  const existingProducts = new Set(productSnap.docs.map(d => String(d.id)));
  const existingCategories = new Set(categorySnap.docs.map(d => String(d.id)));

  const missingCategories = archivedCategories.filter(c => {
    const id = String(c?.id || '').trim();
    return id && !existingCategories.has(id);
  });
  const missingProducts = archivedProducts.filter(p => {
    const id = String(p?.id || '').trim();
    return id && !existingProducts.has(id);
  });

  const total = missingCategories.length + missingProducts.length;
  let completed = 0;
  onProgress({ completed, total, missingProducts: missingProducts.length, missingCategories: missingCategories.length });

  const categoryBaseOrder = categorySnap.size;
  const productBaseOrder = productSnap.size;

  const writeInBatches = async (items, kind, baseOrder) => {
    for (let i = 0; i < items.length; i += 12) {
      const batch = items.slice(i, i + 12);
      await Promise.all(batch.map(async (item, localIndex) => {
        const id = String(item.id).trim();
        const payload = clean({ ...item, order: baseOrder + i + localIndex, restoredFromArchive: true });
        delete payload.id;
        await setDoc(doc(db, kind, id), payload);
      }));
      completed += batch.length;
      onProgress({ completed, total, missingProducts: missingProducts.length, missingCategories: missingCategories.length });
    }
  };

  // Categories first so restored product filters are immediately valid.
  await writeInBatches(missingCategories, 'categories', categoryBaseOrder);
  await writeInBatches(missingProducts, 'products', productBaseOrder);

  // Force the next dashboard/storefront read to use the newly restored documents.
  lastLoaded = null;
  lastCatalogDocs = { products: [], categories: [] };

  return {
    archivedProducts: archivedProducts.length,
    archivedCategories: archivedCategories.length,
    restoredProducts: missingProducts.length,
    restoredCategories: missingCategories.length,
    skippedProducts: archivedProducts.length - missingProducts.length,
    skippedCategories: archivedCategories.length - missingCategories.length
  };
}

function checkoutOrderId() {
  const d = new Date();
  const stamp = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}`;
  const rand = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).slice(0,6).toUpperCase();
  return `IW-${stamp}-${rand}`;
}

async function createCheckoutOrder(orderInput) {
  const id = String(orderInput?.id || checkoutOrderId());
  const createdAt = orderInput?.createdAt || new Date().toISOString();
  const items = [];
  const photoJobs = [];
  let photoSeq = 0;

  for (const row of Array.isArray(orderInput?.items) ? orderInput.items : []) {
    const item = clean({...row});
    const photos = Array.isArray(item.photos) ? item.photos : [];
    delete item.photos;

    if (photos.length) {
      item.photoCount = photos.length;
      item.photoCollection = true;
      item.attachmentType = item.customType === 'poster'
        ? 'custom-poster'
        : (item.customType === 'polaroid' ? 'custom-polaroid' : 'order-image');

      photos.forEach((data,index) => {
        const photoId = String(photoSeq++).padStart(3,'0');
        const label = item.customType === 'poster' ? 'Custom poster artwork' : (item.customType === 'wall' ? `Wall spot ${index+1}` : `Polaroid photo ${index+1}`);
        photoJobs.push(() => setDoc(doc(db,'orders',id,'photos',photoId), clean({
          index,
          itemId: item.id || 'custom-polaroid',
          itemName: item.name || 'Custom item',
          kind: item.attachmentType,
          name: label,
          data,
          createdAt
        })));
      });
    }

    items.push(item);
  }

  const payload = clean({
    customer: orderInput?.customer || {},
    items,
    totals: orderInput?.totals || {},
    coupon: orderInput?.coupon || '',
    paymentStatus: 'pending',
    fulfillmentStatus: 'New',
    paymentSource: 'razorpay-secure-link',
    razorpayPaymentId: '',
    createdAt,
    updatedAt: createdAt
  });

  await setDoc(doc(db,'orders',id), payload);
  for (let i=0;i<photoJobs.length;i+=6) {
    await Promise.all(photoJobs.slice(i,i+6).map(fn=>fn()));
  }
  return {id, ...payload};
}

async function loadCheckoutOrders() {
  requireAdmin();
  const snap = await getDocs(collection(db,'orders'));
  return snap.docs
    .map(d => ({id:d.id, ...d.data()}))
    .sort((a,b)=>String(b.createdAt||'').localeCompare(String(a.createdAt||'')));
}

async function loadOrderPhotos(orderId) {
  requireAdmin();
  const snap = await getDocs(collection(db,'orders',String(orderId),'photos'));
  return snap.docs
    .map(d=>({id:d.id,...d.data()}))
    .sort((a,b)=>(Number(a.index)||0)-(Number(b.index)||0));
}

async function updateCheckoutOrder(orderId, patch) {
  requireAdmin();
  await setDoc(doc(db,'orders',String(orderId)), clean({...patch, updatedAt:new Date().toISOString()}), {merge:true});
}

function currentUser() { return auth ? auth.currentUser : null; }
function isAdminUser(user = currentUser()) { return Boolean(user && user.uid === ADMIN_UID); }
function requireAdmin() {
  if (!isAdminUser()) throw new Error('Your Firebase admin session is not authorized.');
}

async function signInAdmin(email, password) {
  await ensureAuth();
  const credential = await authSdk.signInWithEmailAndPassword(auth, String(email || '').trim(), password || '');
  if (!isAdminUser(credential.user)) {
    await authSdk.signOut(auth);
    throw new Error('This Firebase account is not authorized for InkWave admin.');
  }
  return credential.user;
}

async function signOutAdmin() { await ensureAuth(); await authSdk.signOut(auth); }
async function getAdminIdToken(forceRefresh=false) { requireAdmin(); return auth.currentUser.getIdToken(Boolean(forceRefresh)); }
async function waitForAuth() {
  await ensureAuth();
  return new Promise(resolve => {
    const stop = authSdk.onAuthStateChanged(auth, user => { stop(); resolve(user); });
  });
}

function imageFromDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read this image. Try another JPG, PNG or WebP file.'));
    img.src = dataUrl;
  });
}

async function compressImageDataUrl(dataUrl, options = {}) {
  const maxChars = options.maxChars || 620000;
  const maxW = options.maxWidth || 1000;
  const maxH = options.maxHeight || 1250;
  const img = await imageFromDataUrl(dataUrl);
  let scale = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
  let quality = 0.82;
  let result = '';

  for (let attempt = 0; attempt < 10; attempt++) {
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    result = canvas.toDataURL('image/webp', quality);
    if (!result.startsWith('data:image/webp')) result = canvas.toDataURL('image/jpeg', quality);
    if (result.length <= maxChars) return result;
    if (quality > 0.5) quality -= 0.08;
    else scale *= 0.82;
  }

  if (result.length > 850000) throw new Error('Image is still too large after compression. Please use a simpler or smaller image.');
  return result;
}

window.INKWAVES_FIREBASE = {
  app, db, ADMIN_UID,
  get auth() { return auth; },
  reviewWall: reviewWallPromise, ensureReviewWall, writeCatalogIndex,
  loadMergedData, saveWholeStore, optimizeCatalogMedia, restoreArchivedCatalog, deleteProduct, deleteCategory,
  loadProductMedia, loadCategoryMedia, loadReviewMedia, loadWallMedia, saveWallMedia,
  createCheckoutOrder, loadCheckoutOrders, loadOrderPhotos, updateCheckoutOrder, checkoutOrderId,
  signInAdmin, signOutAdmin, getAdminIdToken, waitForAuth,
  currentUser, isAdminUser,
  compressImageDataUrl
};
window.dispatchEvent(new CustomEvent('inkwaves-firebase-ready'));
