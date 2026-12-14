let siteData;
let products=[];
const $=s=>document.querySelector(s);const $$=s=>[...document.querySelectorAll(s)];
const formatINR=v=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(v||0);
const escapeHTML=v=>String(v??'').replace(/[&<>'"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':'&quot;'}[c]));
const clone=v=>JSON.parse(JSON.stringify(v));
function shuffleProducts(list){
  const out=[...(Array.isArray(list)?list:[])];
  for(let i=out.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1));
    [out[i],out[j]]=[out[j],out[i]];
  }
  return out;
}
const PAYMENT_API_BASE=String(window.INKWAVES_PAYMENT_API_BASE||'').trim().replace(/\/$/,'');
const PAYMENT_PAGE_URL=''; // Disabled: customer-decides Payment Pages are not used for secure checkout.
const paymentApi=path=>`${PAYMENT_API_BASE}${path.startsWith('/')?path:`/${path}`}`;
const STORE_API_BASE=String(window.INKWAVES_PAYMENT_API_BASE||'').replace(/\/$/,'');
const storeApiUrl=path=>`${STORE_API_BASE}${path.startsWith('/')?path:`/${path}`}`;
async function firebaseSiteData(base){
  // A first visit on a slow phone network can take well over 10 s to fetch the Firebase SDK, so wait longer
  // (the store waits for it rather than giving up), and try the catalog read twice.
  if(!window.INKWAVES_FIREBASE){await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Firebase did not load.')),60000);window.addEventListener('inkwaves-firebase-ready',()=>{clearTimeout(timer);resolve()},{once:true});window.addEventListener('inkwaves-firebase-error',()=>{clearTimeout(timer);reject(new Error('Firebase did not load.'))},{once:true})})}
  try{return await window.INKWAVES_FIREBASE.loadMergedData(base)}catch(e){await new Promise(r=>setTimeout(r,1500));return window.INKWAVES_FIREBASE.loadMergedData(base)}
}
async function checkoutPost(action,nodePath,payload){if(!PAYMENT_API_BASE && location.hostname && !['localhost','127.0.0.1'].includes(location.hostname)){throw new Error('Payment backend is not connected yet. Deploy the included InkWave Cloudflare Worker and paste its URL into payment-config.js.');}const candidates=PAYMENT_API_BASE?[paymentApi(nodePath)]:[`api.php?action=${encodeURIComponent(action)}`,paymentApi(nodePath)];let last=null;for(const url of candidates){try{const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'});const j=await r.json().catch(()=>({}));if(r.ok)return j;last=new Error(j.error||'Checkout request failed.')}catch(e){last=e}}throw last||new Error('Checkout backend is unavailable.')}
async function assertPaymentBackendReady(){if(!PAYMENT_API_BASE)throw new Error('Secure checkout is not connected.');let r,j;try{r=await fetch(paymentApi('/health'),{cache:'no-store'});j=await r.json().catch(()=>({}));}catch(e){throw new Error('Secure payment service is currently unreachable. Please try again.');}if(!r.ok||!j?.ok)throw new Error('Secure payment service is currently unavailable. Please try again.');if(state.cart.some(isWallItem)&&!(Array.isArray(j.features)&&j.features.includes('custom-wall'))){throw new Error('Custom walls are not switched on at checkout yet. Please try again in a few minutes.')}if(String(j.version||'')!=='11.1'){console.error('InkWave payment backend version mismatch:',j);throw new Error('Secure checkout backend is still on an older version. Deploy the matching V11.1 Cloudflare Worker before taking orders.');}return j;}
function wireImageFallbacks(scope=document){scope.querySelectorAll('img').forEach(img=>{if(img.dataset.fallbackBound)return;img.dataset.fallbackBound='1';img.addEventListener('error',()=>{img.classList.add('remote-image-failed');img.src='assets/image-fallback.svg';},{once:true});});}
function optimizedImageUrl(src,width=720){const value=String(src||'');return value.includes('drive.google.com/thumbnail')?value.replace(/([?&]sz=)w\d+/,'$1w'+width):value}
const mediaRequests={product:new Set(),category:new Set(),reviews:false};
async function hydrateProductMedia(items,scope=document){if(!window.INKWAVES_FIREBASE||typeof window.INKWAVES_FIREBASE.loadProductMedia!=='function')return;const list=(items||[]).filter(p=>p&&!p.image&&!mediaRequests.product.has(String(p.id)));if(!list.length)return;list.forEach(p=>mediaRequests.product.add(String(p.id)));try{const media=await window.INKWAVES_FIREBASE.loadProductMedia(list.map(p=>p.id));list.forEach(p=>{const src=media[p.id];if(!src)return;p.image=src;scope.querySelectorAll(`[data-product-media=\"${CSS.escape(String(p.id))}\"]`).forEach(img=>{img.src=optimizedImageUrl(src,720);img.classList.remove('remote-image-failed')})})}catch(e){console.warn('InkWave product media load skipped:',e)}}
async function hydrateCategoryMedia(items,scope=document){if(!window.INKWAVES_FIREBASE||typeof window.INKWAVES_FIREBASE.loadCategoryMedia!=='function')return;const list=(items||[]).filter(c=>c&&!c.image&&!mediaRequests.category.has(String(c.id)));if(!list.length)return;list.forEach(c=>mediaRequests.category.add(String(c.id)));try{const media=await window.INKWAVES_FIREBASE.loadCategoryMedia(list.map(c=>c.id));list.forEach(c=>{const src=media[c.id];if(!src)return;c.image=src;scope.querySelectorAll(`[data-category-media=\"${CSS.escape(String(c.id))}\"]`).forEach(img=>{img.src=optimizedImageUrl(src,700);img.classList.remove('remote-image-failed')})})}catch(e){console.warn('InkWave category media load skipped:',e)}}
async function hydrateReviewMedia(){if(mediaRequests.reviews||!window.INKWAVES_FIREBASE||typeof window.INKWAVES_FIREBASE.loadReviewMedia!=='function')return;mediaRequests.reviews=true;try{const reviews=siteData.reviews||[],media=await window.INKWAVES_FIREBASE.loadReviewMedia(reviews.map(r=>r.id));reviews.forEach(r=>{const row=media[r.id]||{};r.image=row.avatar||r.image||'';r.productImages=Array.isArray(row.productImages)?row.productImages:(r.productImages||[])});renderReviews();renderSlider()}catch(e){console.warn('InkWave review media load skipped:',e)}}
function setupReviewMediaLoading(){const section=$('#reviews');if(!section)return;if(!('IntersectionObserver'in window)){setTimeout(hydrateReviewMedia,1200);return}const io=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){io.disconnect();hydrateReviewMedia()}},{rootMargin:'500px 0px'});io.observe(section)}
function polaroidPrice(count){count=Math.max(0,Math.min(20,Number(count)||0));return count===20?100:count*10}
const ORDER_POLICY={minimumOrderValue:200,freeDeliveryAbove:300,deliveryCharge:69};
// Cash on Delivery — keep in sync with COD_POLICY in the Cloudflare Worker (the Worker is the final authority).
const COD_POLICY={enabled:true,fee:25,maxOrderValue:2000};
function normalizedCart(){try{return(JSON.parse(localStorage.getItem('inkwave-cart-v4')||'[]')||[]).map(i=>(i.customType==='wall'||String(i.id||'').startsWith('custom-wall-'))?({...i,quantity:1,customType:'wall',photos:Array.isArray(i.photos)?i.photos:[]}):i.customType==='polaroid'?({...i,quantity:1,photoCount:Number(i.photoCount)||0,customPrice:polaroidPrice(i.photoCount),photos:Array.isArray(i.photos)?i.photos:[],options:{size:`${Number(i.photoCount)||0} polaroid${Number(i.photoCount)===1?'':'s'}`,finish:'Custom photo print'}}):({...i,options:{size:i.options?.size||'A4',finish:'Matte Laminated'}}))}catch{return[]}}
const state={activeProduct:null,activeArtwork:'',selection:{size:'A4',finish:'Matte Laminated'},cart:normalizedCart(),filter:'all',query:'',coupon:localStorage.getItem('inkwave-coupon-v4')||'',modalMockup:0,polaroidPhotos:[],secureQuote:null};
const els={};
function ensureDeliveryMarkup(){
  const footer=$('#cartFooter');
  if(footer){
    const subtotalLine=$('#cartSubtotal')?.closest('.price-line');
    if(subtotalLine?.querySelector('span')) subtotalLine.querySelector('span').textContent='Products before offers';
    const savingsLine=$('#offerSavings')?.closest('.price-line');
    let anchor=savingsLine||subtotalLine;

    if(!$('#couponDiscountLine')){
      const row=document.createElement('div');
      row.className='price-line coupon-discount-line';
      row.id='couponDiscountLine';
      row.hidden=true;
      row.innerHTML='<span>Coupon discount</span><strong id="couponDiscount">− ₹0</strong>';
      anchor?.after(row); anchor=row;
    }else anchor=$('#couponDiscountLine');

    if(!$('#deliveryLine')){
      const row=document.createElement('div');
      row.className='price-line delivery-line';
      row.id='deliveryLine';
      row.innerHTML='<span>Delivery charge</span><strong id="deliveryCharge">₹69</strong>';
      anchor?.after(row); anchor=row;
    }else anchor=$('#deliveryLine');

    if(!$('#deliveryMessage')){
      const p=document.createElement('p');
      p.className='delivery-message';
      p.id='deliveryMessage';
      p.textContent='Minimum order ₹200 · ₹69 delivery · free delivery at ₹300 or more.';
      anchor?.after(p); anchor=p;
    }else anchor=$('#deliveryMessage');

    if(!$('#eligibleProductValue')){
      const row=document.createElement('div');
      row.className='price-line eligible-line';
      row.innerHTML='<span>Eligible product value</span><strong id="eligibleProductValue">₹0</strong>';
      anchor?.after(row);
    }

    const totalLine=$('#cartTotal')?.closest('.price-line');
    if(totalLine?.querySelector('span')) totalLine.querySelector('span').textContent='Final payable';

    if(!footer.querySelector('.cart-policy-banner')){
      const banner=document.createElement('div');
      banner.className='cart-policy-banner';
      banner.innerHTML='MINIMUM ORDER ₹200 <span>•</span> ₹69 DELIVERY <span>•</span> FREE AT ₹300+';
      subtotalLine?.before(banner);
    }

    const small=footer.querySelector(':scope > small');
    if(small) small.textContent='Minimum order ₹200 · free delivery at ₹300 or more · otherwise ₹69 delivery';
  }

  const payCard=document.querySelector('.razorpay-payment-card');
  if(payCard && !$('#checkoutProducts')){
    const breakdown=document.createElement('div');
    breakdown.className='checkout-price-breakdown';
    breakdown.setAttribute('aria-label','Order total');
    breakdown.innerHTML='<div><span>Eligible product value</span><strong id="checkoutProducts">₹0</strong></div><div id="checkoutCouponLine" hidden><span>Coupon discount</span><strong id="checkoutCoupon">− ₹0</strong></div><div><span>Delivery</span><strong id="checkoutDelivery">₹69</strong></div><div class="checkout-price-final"><span>Final payable</span><strong id="checkoutFinal">₹0</strong></div>';
    const note=$('#checkoutDeliveryNote');
    if(note) note.before(breakdown); else payCard.appendChild(breakdown);
  }
}
function mapElements(){Object.assign(els,{productGrid:$('#productGrid'),emptyState:$('#emptyState'),productModal:$('#productModal'),overlay:$('#overlay'),modalTitle:$('#modalTitle'),modalCategory:$('#modalCategory'),modalDescription:$('#modalDescription'),modalPrice:$('#modalPrice'),sizeOptions:$('#sizeOptions'),finishOptions:$('#finishOptions'),selectedSizeText:$('#selectedSizeText'),selectedOffer:$('#selectedOffer'),uploadBox:$('#uploadBox'),customUpload:$('#customUpload'),modalMockupTrack:$('#modalMockupTrack'),modalMockupDots:$('#modalMockupDots'),modalFullPageLink:$('#modalFullPageLink'),cartDrawer:$('#cartDrawer'),cartItems:$('#cartItems'),cartEmpty:$('#cartEmpty'),cartFooter:$('#cartFooter'),cartCount:$('#cartCount'),cartSubtotal:$('#cartSubtotal'),offerSavings:$('#offerSavings'),offerMessage:$('#offerMessage'),deliveryCharge:$('#deliveryCharge'),eligibleProductValue:$('#eligibleProductValue'),deliveryLine:$('#deliveryLine'),deliveryMessage:$('#deliveryMessage'),cartTotal:$('#cartTotal'),couponInput:$('#couponInput'),couponMessage:$('#couponMessage'),couponDiscountLine:$('#couponDiscountLine'),couponDiscount:$('#couponDiscount'),checkoutButton:$('#checkoutButton'),checkoutModal:$('#checkoutModal'),checkoutAmount:$('#checkoutAmount'),checkoutDeliveryNote:$('#checkoutDeliveryNote'),checkoutProducts:$('#checkoutProducts'),checkoutCouponLine:$('#checkoutCouponLine'),checkoutCoupon:$('#checkoutCoupon'),checkoutDelivery:$('#checkoutDelivery'),checkoutFinal:$('#checkoutFinal'),toast:$('#toast'),searchField:$('#searchField'),productSearch:$('#productSearch'),polaroidUpload:$('#polaroidUpload'),polaroidUploadCount:$('#polaroidUploadCount'),polaroidPreviewGrid:$('#polaroidPreviewGrid'),polaroidPreviewEmpty:$('#polaroidPreviewEmpty'),polaroidTotal:$('#polaroidTotal'),polaroidPriceHint:$('#polaroidPriceHint'),addPolaroidsToBag:$('#addPolaroidsToBag')})}
window.addEventListener('inkwave-review-wall',e=>{if(reviewWallData)return;reviewWallData=e.detail||null;if(siteData)renderSlider()});
window.addEventListener('inkwave-early-store',e=>{
  // A shared wall link (#wall/<id>) can open as soon as the wall list arrives, before the full catalog.
  const d=e.detail||{};if(!siteData||siteData.__live||!/^#wall\//.test(location.hash)||!d.settings)return;
  siteData.settings={...(siteData.settings||{}),...d.settings};
  try{window.inkwaveWallEarly&&window.inkwaveWallEarly()}catch(err){console.warn(err)}
});
async function loadSite(){
  siteData=window.INKWAVE_DEFAULT_DATA?clone(window.INKWAVE_DEFAULT_DATA):null;
  if(!reviewWallData&&window.INKWAVES_REVIEW_WALL)reviewWallData=window.INKWAVES_REVIEW_WALL;
  if((location.protocol==='http:'||location.protocol==='https:')&&siteData){
    try{siteData=await firebaseSiteData(siteData);siteData.__live=true}catch(e){console.error(e);throw e}
  }
  if(!siteData)throw new Error('Store data missing.');
  products=shuffleProducts(siteData.products||[]);applySiteContent();renderSlider();renderOffers();renderCategories();renderFilters();renderProducts();renderReviews();setupReviewMediaLoading();renderCart();renderPolaroidBuilder();bindEvents();
  try{window.dispatchEvent(new CustomEvent('inkwave-site-data'))}catch(e){}
  if(new URLSearchParams(location.search).get('cart')==='1')setTimeout(openCart,120)
}
function applySiteContent(){const s=window.inkwaveFreshCopy?window.inkwaveFreshCopy(siteData.settings||{}):(siteData.settings||{});const set=(id,v)=>{const e=$(id);if(e&&v!==undefined)e.textContent=v};set('#announcement',s.announcement);{const a=$('#homeAnnouncement');if(a){const t=String(s.announcement||'').trim();a.textContent=t||`FREE DELIVERY ON ${formatINR(ORDER_POLICY.freeDeliveryAbove)}+ · CASH ON DELIVERY AVAILABLE`}}set('#heroKicker',s.heroKicker);set('#heroTitle',s.heroTitle);set('#heroAccent',s.heroAccent);set('#heroDescription',s.heroDescription);set('#mHeroKicker',s.heroKicker);set('#mHeroTitle',s.heroTitle);set('#mHeroAccent',s.heroAccent);set('#mHeroDescription',s.heroDescription);set('#customTitle',s.customTitle);set('#customDescription',s.customDescription);set('#categoriesTitle',s.categoriesTitle);set('#shopTitle',s.shopTitle);set('#aboutTitle',s.aboutTitle);set('#aboutBody',s.aboutBody);if($('#footerEmail'))$('#footerEmail').href=`mailto:${s.email||'helloinkwave.in@gmail.com'}`;if($('#footerInstagram'))$('#footerInstagram').href=s.instagram||'https://instagram.com/inkwavesnitk'}
function categoryName(id){return(siteData.categories||[]).find(c=>c.id===id)?.name||id||'InkWave'}function sizeOrder(){return['A6','A5','A4','A3'].filter(k=>siteData.commerce.sizes[k])}function productSizes(p){const own=p?.sizes&&Object.keys(p.sizes).length?p.sizes:null;return sizeOrder().filter(k=>!own||(own[k]&&own[k].enabled!==false))}function productPrice(p,k){const own=p?.sizes?.[k];return own&&own.price!==null&&own.price!==undefined?Number(own.price):Number(siteData.commerce.sizes[k]?.price||0)}
// The automatic wall shows customer photo reviews (photos of InkWave posters on real walls)
// once there are at least 3; until then it falls back to the admin's hero slides.
// The sliding review wall uses settings/review-wall (small photos, one read) when the admin has built it.
let reviewWallData=null;
function reviewWallReviews(){const items=reviewWallData&&Array.isArray(reviewWallData.items)?reviewWallData.items:[];return items.map(r=>({...r,productImages:Array.isArray(r.photos)?r.photos:[]}))}
function realReviews(){const quick=reviewWallReviews();if(quick.some(r=>r.productImages.length))return quick;return(siteData.reviews||[]).filter(r=>r&&r.product!=='Review placeholder'&&String(r.name||'').toUpperCase()!=='YOUR CUSTOMER')}
function reviewPhotoKey(src){src=String(src||'');return src.length>400?src.length+':'+src.slice(-300):src}
/* order cards so the same person never sits next to themselves */
function spreadByName(list){const groups=new Map();list.forEach(it=>{const k=String(it.name||it.label||'').trim().toLowerCase();if(!groups.has(k))groups.set(k,[]);groups.get(k).push(it)});const out=[];let last='';while(out.length<list.length){const keys=[...groups.keys()].filter(k=>groups.get(k).length).sort((a,b)=>groups.get(b).length-groups.get(a).length);const k=keys.find(x=>x!==last)||keys[0];out.push(groups.get(k).shift());last=k}return out}
function reviewWallItems(){const seen=new Set(),rounds=[[],[]];realReviews().forEach(r=>{const photos=(Array.isArray(r.productImages)?r.productImages:[]).filter(Boolean);const stars='★'.repeat(Math.max(1,Math.min(5,Number(r.rating)||5)));const quote=String(r.text||'').trim();let n=0;photos.forEach(img=>{const k=reviewPhotoKey(img);if(n>=2||seen.has(k))return;seen.add(k);rounds[n].push({image:optimizedImageUrl(img,650),label:r.name||'Customer',stars,caption:quote?`“${quote.length>70?quote.slice(0,68)+'…':quote}”`:(r.location||r.product||'Verified customer'),review:true});n++})});return spreadByName(rounds[0]).concat(spreadByName(rounds[1])).slice(0,36)}
function realWallItems(){const photo=[],text=[],seen=new Set();realReviews().forEach(r=>{const quote=String(r.text||'').trim();const item={name:String(r.name||'Customer').trim(),stars:'★'.repeat(Math.max(1,Math.min(5,Number(r.rating)||5))),quote:quote?`“${quote}”`:(r.location||r.product||'Customer'),long:quote.length>105};const img=(Array.isArray(r.productImages)?r.productImages:[]).filter(Boolean).find(x=>!seen.has(reviewPhotoKey(x)));if(img){seen.add(reviewPhotoKey(img));photo.push({...item,image:optimizedImageUrl(img,600)})}else if(quote)text.push(item)});return spreadByName(photo.length>=3?photo:photo.concat(text))}
let realWallsSig='';
function renderRealWalls(){const section=$('#real-walls'),track=$('#mReviewTrack'),rail=$('#mReviewRail');if(!section||!track||!rail)return;const items=realWallItems();const sig=JSON.stringify(items);if(sig===realWallsSig)return;realWallsSig=sig;section.hidden=!items.length;if(!items.length){track.innerHTML='';return}const card=(it,clone)=>`<article class="rw-card${it.image?'':' rw-text'}"${clone?' aria-hidden="true"':''}><div class="rw-photo">${it.image?`<img src="${escapeHTML(it.image)}" alt="${clone?'':escapeHTML(`Wall photo from ${it.name}`)}" loading="eager" decoding="async" draggable="false">`:'“'}</div><div class="rw-meta"><i>${it.stars}</i><b>${escapeHTML(it.name)}</b></div><p class="rw-quote">${escapeHTML(it.quote)}</p>${it.long?`<button class="rw-more" type="button"${clone?' tabindex="-1"':''}>Read more</button>`:''}</article>`;/* one "set" is wide enough to fill the screen; two sets make a seamless loop */let set=items.slice();while(set.length<8)set=set.concat(items);track.innerHTML=`<div class="rw-set">${set.map((it,i)=>card(it,i>=items.length)).join('')}</div><div class="rw-set" aria-hidden="true">${set.map(it=>card(it,true)).join('')}</div>`;startRealWallsMarquee()}
function startRealWallsMarquee(){const rail=$('#mReviewRail'),track=$('#mReviewTrack');if(!rail||!track||rail.dataset.marquee)return;rail.dataset.marquee='1';const reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;const SPEED=30;let x=0,last=0,running=false,visible=true,drag=null,moved=false,holdUntil=0,openCards=0;const loopWidth=()=>{const sets=track.children;return sets.length>1?sets[1].offsetLeft-sets[0].offsetLeft:0};const draw=()=>{const L=loopWidth();if(L>0)x=((x%L)+L)%L;track.style.transform=`translate3d(${(-x).toFixed(2)}px,0,0)`};const frame=t=>{if(!running){last=0;return}const dt=last?Math.min(.05,(t-last)/1000):0;last=t;if(!reduce&&!drag&&!openCards&&Date.now()>=holdUntil)x+=SPEED*dt;draw();requestAnimationFrame(frame)};const sync=()=>{const should=visible&&!document.hidden&&!!rail.offsetParent;if(should&&!running){running=true;requestAnimationFrame(frame)}else if(!should)running=false};if('IntersectionObserver'in window)new IntersectionObserver(es=>{visible=es.some(e=>e.isIntersecting);sync()}).observe(rail);document.addEventListener('visibilitychange',sync);window.addEventListener('resize',sync,{passive:true});rail.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'&&e.button!==0)return;drag={id:e.pointerId,x0:e.clientX,y0:e.clientY,start:x,axis:null};moved=false});rail.addEventListener('pointermove',e=>{if(!drag||e.pointerId!==drag.id)return;const dx=e.clientX-drag.x0,dy=e.clientY-drag.y0;if(!drag.axis&&(Math.abs(dx)>6||Math.abs(dy)>6)){drag.axis=Math.abs(dx)>Math.abs(dy)?'x':'y';if(drag.axis==='x'){try{rail.setPointerCapture(drag.id)}catch{}}else{drag=null;return}}if(drag.axis==='x'){moved=true;x=drag.start-dx;draw()}});const end=()=>{if(drag){drag=null;holdUntil=Date.now()+1800}};rail.addEventListener('pointerup',end);rail.addEventListener('pointercancel',end);rail.addEventListener('click',e=>{if(moved){e.preventDefault();e.stopPropagation();moved=false;return}const b=e.target.closest('.rw-more');if(!b)return;const card=b.closest('.rw-card');const open=card.classList.toggle('open');b.textContent=open?'Show less':'Read more';openCards=track.querySelectorAll('.rw-card.open').length;if(!openCards)holdUntil=Date.now()+1200},true);sync()}
function renderSlider(){renderRealWalls();const wall=$('#polaroidWall');if(!wall)return;if(!reviewWallData&&!mediaRequests.reviews&&(siteData.reviews||[]).length){const pending=window.INKWAVES_FIREBASE&&window.INKWAVES_FIREBASE.reviewWall;if(pending&&!mediaRequests.reviewWallChecked){mediaRequests.reviewWallChecked=true;pending.then(d=>{if(!(d&&Array.isArray(d.items)&&d.items.length))hydrateReviewMedia()}).catch(()=>hydrateReviewMedia())}else if(!pending)hydrateReviewMedia()}const reviewItems=reviewWallItems();const usingReviews=reviewItems.length>=3;const cap=$('#sliderCaption');if(cap)cap.textContent=usingReviews?'REAL CUSTOMER WALLS ↓':'AUTOMATIC POSTER WALL ↓';$('#verticalSlider')?.classList.toggle('review-wall',usingReviews);const base=usingReviews?reviewItems:(siteData.heroSlides||[]).slice(0,5).map((s,i)=>({image:optimizedImageUrl(s.image,650),label:s.label||`InkWave ${i+1}`,caption:s.caption||'Poster drop'}));if(!base.length)return;const lanes=(n)=>Array.from({length:n},(_,lane)=>{const own=base.filter((_,i)=>i%n===lane);const ordered=base.length>=n*3?own:base.map((_,i)=>base[(i+lane)%base.length]);const cards=ordered.map((item,i)=>`<article class="polaroid-card polaroid-tilt-${(i+lane)%4}"><div class="polaroid-photo"><img src="${escapeHTML(item.image)}" alt="${escapeHTML(item.review?`Customer photo from ${item.label}`:`${item.label} poster`)}" loading="lazy" decoding="async"></div><div class="polaroid-copy"><strong>${item.stars?`<i class="pw-stars">${item.stars}</i> `:''}${escapeHTML(item.label)}</strong><span>${escapeHTML(item.caption)}</span></div></article>`).join('');return`<div class="polaroid-lane lane-${lane+1}"><div class="polaroid-run">${cards}${cards}</div></div>`}).join('');;wall.innerHTML=lanes(2);wireImageFallbacks(wall);const mw=$('#mPolaroidWall');if(mw){mw.innerHTML=lanes(2);wireImageFallbacks(mw)}}
function renderRating(){const avg=4.8,shown='4.8';$$('[data-rating]').forEach(el=>{el.hidden=false;el.setAttribute('role','img');el.setAttribute('aria-label','Rated 4.8 out of 5 from 450+ customer reviews · 1000+ walls covered')});$$('[data-rating-stars]').forEach(el=>el.style.setProperty('--r',`${(avg/5*100).toFixed(1)}%`));$$('[data-rating-text]').forEach(el=>{el.innerHTML=el.closest('.m-hero-rating')?`${shown}/5 · 450+ REVIEWS<br>1000+ WALLS COVERED`:`${shown}/5 · 450+ REVIEWS · 1000+ WALLS COVERED`;if(el.closest('.m-hero-rating'))el.style.lineHeight='1.4'})}
function renderReviews(){renderRating();const reviews=(siteData.reviews||[]).filter(r=>r&&r.product!=='Review placeholder'&&String(r.name||'').toUpperCase()!=='YOUR CUSTOMER'&&String(r.text||'').trim()),track=$('#reviewsTrack');if(!track)return;const reviewSection=$('#reviews');if(reviewSection)reviewSection.hidden=!reviews.length;$$('a[href="#reviews"]').forEach(a=>a.hidden=!reviews.length);if(!reviews.length)return;const stars=n=>'★'.repeat(Math.max(1,Math.min(5,Number(n)||5)))+'☆'.repeat(5-Math.max(1,Math.min(5,Number(n)||5)));track.innerHTML=reviews.map((r,i)=>{const personName=r.name||'Customer';const avatar=r.image?`<button type="button" class="review-avatar-button" data-review-photo="${escapeHTML(r.image)}" data-review-photo-alt="${escapeHTML(personName)}"><img class="review-avatar" src="${escapeHTML(r.image)}" alt="${escapeHTML(personName)}" loading="lazy" decoding="async"></button>`:`<span class="review-avatar review-avatar-fallback">${escapeHTML((personName||'C').trim().charAt(0).toUpperCase())}</span>`;const photos=(Array.isArray(r.productImages)?r.productImages:[]).slice(0,4);const gallery=photos.length?`<div class="review-product-gallery ${photos.length===1?'single':''}">${photos.map((src,j)=>`<button type="button" class="review-product-photo" data-review-photo="${escapeHTML(src)}" data-review-photo-alt="Received product photo ${j+1}" aria-label="Open received product photo ${j+1}"><img src="${escapeHTML(src)}" alt="Received InkWave product photo ${j+1}" loading="lazy" decoding="async"></button>`).join('')}</div>`:'';const title=String(r.title||'').trim();const reviewText=String(r.text||'').trim();return`<article class="review-card"><div class="review-card-top"><span class="review-stars">${stars(r.rating)}</span><span class="review-index">${String(i+1).padStart(2,'0')}</span></div>${gallery}${title?`<h3 class="review-title">${escapeHTML(title)}</h3>`:''}${reviewText?`<p class="review-copy">${escapeHTML(reviewText)}</p>`:''}<div class="review-person">${avatar}<div class="review-person-copy"><strong>${escapeHTML(personName)}</strong><span>${escapeHTML(r.location||'')}</span></div></div>${r.product?`<small>${escapeHTML(r.product)}</small>`:''}</article>`}).join('');const avg=reviews.length?reviews.reduce((a,r)=>a+(Number(r.rating)||5),0)/reviews.length:5;if($('#reviewAverage'))$('#reviewAverage').textContent='4.8';if($('#reviewCount'))$('#reviewCount').innerHTML='450+ reviews<br>1000+ walls covered'}

function openReviewLightbox(src,alt='Review photo'){if(!src)return;let lightbox=$('#reviewLightbox');if(!lightbox){lightbox=document.createElement('div');lightbox.id='reviewLightbox';lightbox.className='review-lightbox';lightbox.hidden=true;lightbox.innerHTML=`<div class="review-lightbox-backdrop" data-review-lightbox-close></div><figure class="review-lightbox-frame"><button type="button" class="review-lightbox-close" data-review-lightbox-close aria-label="Close photo">×</button><img alt=""><figcaption></figcaption></figure>`;document.body.appendChild(lightbox)}const img=lightbox.querySelector('img'),caption=lightbox.querySelector('figcaption');img.src=src;img.alt=alt||'Review photo';caption.textContent=alt||'';lightbox.hidden=false;document.documentElement.classList.add('review-lightbox-open')}
function closeReviewLightbox(){const lightbox=$('#reviewLightbox');if(!lightbox)return;lightbox.hidden=true;lightbox.querySelector('img').removeAttribute('src');document.documentElement.classList.remove('review-lightbox-open')}
function renderOffers(){const sizes=siteData.commerce.sizes;$('#offerGrid').innerHTML=['A3','A4','A5','A6'].filter(k=>sizes[k]).map(k=>`<article class="offer-card"><div><span class="size">${k}</span><span class="price">${formatINR(sizes[k].price)} each</span></div><strong>${escapeHTML(sizes[k].offer)}</strong><small>Automatically applied when the required quantity of ${k} posters is in your bag.</small></article>`).join('')}
async function compressPolaroidPhoto(file){
  if(!file?.type?.startsWith('image/'))throw new Error('Please upload image files only.');
  if(file.size>12*1024*1024)throw new Error(`${file.name} is larger than 12 MB.`);
  const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file)});
  const img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=dataUrl});
  const maxW=480,maxH=600,scale=Math.min(1,maxW/img.width,maxH/img.height),w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale));
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
  return canvas.toDataURL('image/webp',.58);
}

async function compressCustomPosterPhoto(file){
  if(!file?.type?.startsWith('image/'))throw new Error('Please choose a JPG, PNG or WebP image.');
  if(file.size>15*1024*1024)throw new Error('Use an image under 15 MB.');
  const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(new Error('Could not read the custom poster image.'));r.readAsDataURL(file)});
  if(window.INKWAVES_FIREBASE?.compressImageDataUrl){
    return window.INKWAVES_FIREBASE.compressImageDataUrl(dataUrl,{maxChars:700000,maxWidth:1100,maxHeight:1400});
  }
  const img=await new Promise((resolve,reject)=>{const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=dataUrl});
  const maxW=900,maxH=1200,scale=Math.min(1,maxW/img.width,maxH/img.height),w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale));
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#fff';ctx.fillRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);return canvas.toDataURL('image/webp',.68);
}
function renderPolaroidBuilder(){
  if(!els.polaroidPreviewGrid)return;
  const count=state.polaroidPhotos.length,total=polaroidPrice(count);
  els.polaroidUploadCount.textContent=`${count} / 20`;
  els.polaroidTotal.textContent=formatINR(total);
  els.polaroidPriceHint.textContent=count===0?'Upload at least 1 photo':count===20?'20-photo bundle applied · you save ₹100':`${count} × ₹10`;
  els.addPolaroidsToBag.disabled=count<1||count>20;
  els.polaroidPreviewEmpty.hidden=count>0;
  els.polaroidPreviewGrid.innerHTML=state.polaroidPhotos.map((p,i)=>`<article class="polaroid-preview-card"><img src="${p.data}" alt="Custom polaroid photo ${i+1}"><button type="button" data-remove-polaroid-preview="${i}" aria-label="Remove photo ${i+1}">×</button><span>${String(i+1).padStart(2,'0')}</span></article>`).join('');
}
async function handlePolaroidUpload(files){
  const selected=[...files].filter(f=>f.type.startsWith('image/'));
  if(!selected.length)return showToast('Choose at least one JPG, PNG or WebP photo.');
  if(selected.length>20)showToast('Only the first 20 photos were selected.',4500);
  const use=selected.slice(0,20);els.addPolaroidsToBag.disabled=true;els.addPolaroidsToBag.textContent='PREPARING PHOTOS…';
  try{const photos=[];for(let i=0;i<use.length;i++){photos.push({name:use[i].name,data:await compressPolaroidPhoto(use[i])})}state.polaroidPhotos=photos;renderPolaroidBuilder();showToast(`${photos.length} photo${photos.length===1?'':'s'} ready for polaroid printing`)}catch(e){showToast(e.message||'One of the photos could not be prepared.',5500)}finally{els.addPolaroidsToBag.textContent='ADD POLAROIDS TO BAG →';els.addPolaroidsToBag.disabled=state.polaroidPhotos.length<1}
}
function addPolaroidsToBag(){
  const count=state.polaroidPhotos.length;if(count<1||count>20)return showToast('Upload between 1 and 20 photos first.');
  const price=polaroidPrice(count),photos=state.polaroidPhotos.map(p=>p.data);
  state.cart.push({key:`custom-polaroid-${Date.now()}-${Math.random().toString(16).slice(2)}`,id:'custom-polaroid',name:'Customized Polaroids',image:photos[0]||'assets/poster-custom.svg',quantity:1,customType:'polaroid',photoCount:count,customPrice:price,photos,options:{size:`${count} polaroid${count===1?'':'s'}`,finish:'Custom photo print'}});
  saveCart();window.inkwavePixel?.addToCart({id:'custom-polaroid',name:'Customized Polaroids',value:price});state.polaroidPhotos=[];if(els.polaroidUpload)els.polaroidUpload.value='';renderPolaroidBuilder();showToast(`${count} polaroid${count===1?'':'s'} added · another upgrade for your wall.`);setTimeout(openCart,180)
}

function renderCategories(){const cats=siteData.categories||[],section=$('#categories');if(section)section.hidden=cats.length===0;$('#categoryGrid').innerHTML=cats.map((c,i)=>{const src=optimizedImageUrl(c.image||'assets/image-fallback.svg',700);return`<a class="category-tile" style="--cat-accent:${escapeHTML(c.accent||'#eee')}" href="products.html?category=${encodeURIComponent(c.id)}"><span class="category-number">${String(i+1).padStart(2,'0')}</span><span class="category-art"><img data-category-media="${escapeHTML(c.id)}" src="${escapeHTML(src)}" alt="${escapeHTML(c.name)} poster category" loading="lazy" decoding="async"></span><span class="category-info"><strong>${escapeHTML(c.name)}</strong><small>${escapeHTML(c.subtitle)}</small><b>SHOP CATEGORY →</b></span></a>`}).join('');$('#categoryBar').innerHTML=`<a href="products.html">Shop all</a>${cats.map(c=>`<a href="products.html?category=${encodeURIComponent(c.id)}">${escapeHTML(c.name)}</a>`).join('')}<button data-custom-product>Custom</button>`;wireImageFallbacks($('#categoryGrid'));const track=$('#categoryGrid');hydrateCategoryMedia(cats.slice(0,4),track);if(track&&'IntersectionObserver'in window){const io=new IntersectionObserver(entries=>{entries.forEach(entry=>{if(!entry.isIntersecting)return;const id=entry.target.dataset.categoryMedia,cat=cats.find(c=>String(c.id)===String(id));if(cat)hydrateCategoryMedia([cat],track);io.unobserve(entry.target)})},{root:track,rootMargin:'0px 220px'});track.querySelectorAll('[data-category-media]').forEach(img=>{const cat=cats.find(c=>String(c.id)===String(img.dataset.categoryMedia));if(cat&&!cat.image)io.observe(img)})}requestAnimationFrame(()=>{if(track){track.scrollLeft=0;updateCategorySliderUI()}})}
function updateCategorySliderUI(){
  const track=$('#categoryGrid'),prev=$('#categoryPrev'),next=$('#categoryNext'),thumb=$('#categorySliderThumb'),status=$('#categorySliderStatus');
  if(!track)return;
  const cards=[...track.querySelectorAll('.category-tile')],max=Math.max(0,track.scrollWidth-track.clientWidth),left=Math.max(0,track.scrollLeft);
  if(prev)prev.disabled=left<=4;
  if(next)next.disabled=max<=4||left>=max-4;
  if(thumb){const visible=max<=4?1:Math.max(.12,Math.min(1,track.clientWidth/track.scrollWidth)),travel=100-visible*100,pos=max>0?(left/max)*travel:0;thumb.style.width=`${visible*100}%`;thumb.style.transform=`translateX(${visible>0?pos/visible:0}%)`}
  if(status){let current=0;if(cards.length){let best=Infinity;cards.forEach((card,i)=>{const d=Math.abs(card.offsetLeft-left);if(d<best){best=d;current=i}})}status.textContent=`${String(Math.min(cards.length,current+1)).padStart(2,'0')} / ${String(cards.length||1).padStart(2,'0')}`}
}
function moveCategorySlider(direction){
  const track=$('#categoryGrid');if(!track)return;
  const card=track.querySelector('.category-tile');if(!card)return;
  const gap=parseFloat(getComputedStyle(track).gap)||14;
  track.scrollBy({left:direction*(card.getBoundingClientRect().width+gap),behavior:'smooth'});
}
function renderFilters(){$('#filterChips').innerHTML=`<button class="chip active" data-filter="all">All posters</button>${(siteData.categories||[]).map(c=>`<button class="chip" data-filter="${escapeHTML(c.id)}">${escapeHTML(c.name)}</button>`).join('')}`}
function homeProductLimit(){const w=window.innerWidth;return w>=1180?10:w>=901?8:w>=621?6:w>350?4:2}
function renderProducts(){const q=state.query.trim().toLowerCase(),filtered=products.filter(p=>(state.filter==='all'||p.category===state.filter)&&`${p.name} ${p.category} ${p.description}`.toLowerCase().includes(q)),visible=filtered.slice(0,(state.filter==='all'&&!q)?homeProductLimit():20);els.productGrid.innerHTML=visible.map(p=>{const sizes=productSizes(p),lowest=sizes.length?Math.min(...sizes.map(k=>productPrice(p,k))):0,src=optimizedImageUrl(p.image||'assets/image-fallback.svg',700);return`<article class="product home-product-card"><a class="product-image" href="product.html?id=${encodeURIComponent(p.id)}" aria-label="View ${escapeHTML(p.name)}"><img data-product-media="${escapeHTML(p.id)}" referrerpolicy="no-referrer" src="${escapeHTML(src)}" alt="${escapeHTML(p.name)}" loading="lazy" decoding="async">${p.badge?`<span class="product-badge">${escapeHTML(p.badge)}</span>`:''}</a><div class="product-meta"><span class="product-theme">${escapeHTML(categoryName(p.category))}</span><h3><a href="product.html?id=${encodeURIComponent(p.id)}">${escapeHTML(p.name)}</a></h3><p class="product-card-description">${escapeHTML(p.description||'300 GSM matte laminated poster.')}</p><div class="home-product-bottom"><strong>From ${formatINR(lowest)}</strong><button type="button" data-quick-view="${escapeHTML(p.id)}" ${sizes.length?'':'disabled'}>${sizes.length?'CHOOSE SIZE + ADD':'UNAVAILABLE'}</button></div></div></article>`}).join('');els.emptyState.hidden=filtered.length>0;if(!filtered.length)els.emptyState.textContent=q?'That’s a rare obsession. Try something else?':(products.length?'Nothing here yet. Try another category.':'New posters are being added soon.');wireImageFallbacks(els.productGrid);hydrateProductMedia(visible,els.productGrid)}
function renderOptionButtons(container,options,selected,type,isSize=false){container.innerHTML=Object.entries(options).map(([key,opt])=>`<button class="option-btn ${selected===key?'active':''}" data-option-type="${type}" data-option="${escapeHTML(key)}">${escapeHTML(opt.label||key)}${isSize?`<br><small>${formatINR(opt.price)}</small>`:opt.price?`<br><small>+ ${formatINR(opt.price)}</small>`:''}</button>`).join('')}
function selectionPrice(){if(!state.activeProduct)return 0;const c=siteData.commerce;return productPrice(state.activeProduct,state.selection.size)+(c.finishes[state.selection.finish]?.price||0)}function updateModalPrice(){const s=siteData.commerce.sizes[state.selection.size];els.modalPrice.textContent=formatINR(selectionPrice());els.selectedSizeText.textContent=`${state.selection.size} · ${s.detail}`;els.selectedOffer.textContent=s.offer;if(state.activeProduct?.id==='custom'&&window.inkwaveCustomStudio)inkwaveCustomStudio.refresh()}
function renderModalMockups(){
  els.modalMockupTrack.innerHTML=`<div class="popup-mockup-slide direct-popup-slide"><div class="direct-popup-art"><img class="popup-poster-art" referrerpolicy="no-referrer" src="${escapeHTML(state.activeArtwork)}" alt="${escapeHTML(state.activeProduct.name)}"></div></div>`;
  els.modalMockupDots.innerHTML='';
  state.modalMockup=0;
  if($('#modalMockupPrev'))$('#modalMockupPrev').hidden=true;
  if($('#modalMockupNext'))$('#modalMockupNext').hidden=true;
  els.modalMockupTrack.style.transform='translateX(0)';
  wireImageFallbacks(els.modalMockupTrack);
}
function updateModalMockup(){els.modalMockupTrack.style.transform='translateX(0)'}
function moveModalMockup(){return}
function setModalArtwork(src){state.activeArtwork=src;els.modalMockupTrack.querySelectorAll('.popup-poster-art').forEach(img=>img.src=src)}
function showProductModal(p,custom=false){state.activeProduct=custom?{id:'custom',name:'Your Custom Poster',category:'custom',image:'assets/poster-custom.svg',description:'Upload your own photograph, artwork or design and turn it into a 300 GSM InkWave print.',sizes:{}}:p;state.activeArtwork=state.activeProduct.image;const sizes=productSizes(state.activeProduct);state.selection={size:sizes.includes('A4')?'A4':sizes[0]||'A4',finish:'Matte Laminated'};els.modalTitle.textContent=state.activeProduct.name;els.modalCategory.textContent=custom?'CUSTOM BUILD':categoryName(state.activeProduct.category);els.modalDescription.textContent=state.activeProduct.description;els.customUpload.value='';els.uploadBox.hidden=!custom;if(window.inkwaveCustomStudio){inkwaveCustomStudio.reset();inkwaveCustomStudio.open(custom)}els.modalFullPageLink.hidden=custom;els.modalFullPageLink.href=custom?'products.html':`product.html?id=${encodeURIComponent(state.activeProduct.id)}`;const sizeOptions=Object.fromEntries(sizes.map(k=>[k,{...siteData.commerce.sizes[k],price:productPrice(state.activeProduct,k)}]));renderOptionButtons(els.sizeOptions,sizeOptions,state.selection.size,'size',true);renderOptionButtons(els.finishOptions,siteData.commerce.finishes,state.selection.finish,'finish');renderModalMockups();updateModalPrice();closeMobileMenu();openLayer(els.productModal);window.inkwavePixel?.viewContent({id:state.activeProduct.id,name:state.activeProduct.name,category:custom?'custom':categoryName(state.activeProduct.category),value:selectionPrice()})}
function offerBasePrice(size,prices){const o=siteData.commerce.sizes[size];if(!o||!prices.length)return 0;let remaining=[...prices].sort((a,b)=>b-a),total=0;if(size==='A6'&&o.bundle20Price){while(remaining.length>=20){const group=remaining.splice(0,20),sum=group.reduce((a,b)=>a+b,0);total+=Math.min(sum,Number(o.bundle20Price)||sum)}}const gq=Math.max(1,Number(o.groupQty)||1),pq=Math.max(0,Number(o.payQty)||gq);if(gq>1&&pq<gq){const groups=Math.floor(remaining.length/gq),freeCount=groups*(gq-pq),sorted=[...remaining].sort((a,b)=>a-b),free=sorted.slice(0,freeCount).reduce((a,b)=>a+b,0);total+=remaining.reduce((a,b)=>a+b,0)-free}else total+=remaining.reduce((a,b)=>a+b,0);return total}
function wallLayoutFor(item){return window.inkwaveWallLayout?window.inkwaveWallLayout(item?.id):null}
function isWallItem(item){return item?.customType==='wall'||String(item?.id||'').startsWith('custom-wall-')}
function wallPrice(item){const l=wallLayoutFor(item);return l?l.price:Number(item?.customPrice)||0}
function itemMissingPhotos(item){if(!['wall','polaroid','poster'].includes(item?.customType))return false;const need=Number(item.photoCount)||0;return need>0&&(!Array.isArray(item.photos)||item.photos.filter(Boolean).length<need)}
function calculateCart(){
  const c=siteData.commerce,sizePrices={};let rawBase=0,extras=0,specialBase=0;
  state.cart.forEach(item=>{
    const q=Number(item.quantity)||0;
    if(item.customType==='polaroid'||item.id==='custom-polaroid'){specialBase+=polaroidPrice(item.photoCount)*Math.max(1,q);return}
    if(isWallItem(item)){specialBase+=wallPrice(item);return}
    const size=item.options?.size||'A4',finish=item.options?.finish||'Matte Laminated',product=item.id==='custom'?{sizes:{}}:products.find(x=>x.id===item.id),basePrice=product?productPrice(product,size):Number(c.sizes[size]?.price||0);
    sizePrices[size]=sizePrices[size]||[];
    for(let i=0;i<q;i++)sizePrices[size].push(basePrice);
    rawBase+=basePrice*q;
    extras+=(Number(c.finishes[finish]?.price)||0)*q;
  });
  const offeredBase=Object.entries(sizePrices).reduce((sum,[size,prices])=>sum+offerBasePrice(size,prices),0);
  const offerSavings=Math.max(0,rawBase-offeredBase);
  const rawSubtotal=rawBase+extras+specialBase;
  const merchandiseSubtotal=offeredBase+extras+specialBase;
  const validCoupon=(siteData.settings.couponCode||'').toUpperCase();
  const coupon=(state.coupon===validCoupon&&validCoupon)?Math.round(merchandiseSubtotal*(Number(siteData.settings.couponPercent)||0)/100):0;
  const discountedMerchandise=Math.max(0,merchandiseSubtotal-coupon);
  const minimumMet=merchandiseSubtotal>=ORDER_POLICY.minimumOrderValue;
  const freeDelivery=merchandiseSubtotal>=ORDER_POLICY.freeDeliveryAbove;
  const shipping=freeDelivery?0:ORDER_POLICY.deliveryCharge;
  const total=discountedMerchandise+shipping;
  return{rawSubtotal,merchandiseSubtotal,discountedMerchandise,offerSavings,coupon,shipping,total,minimumMet,freeDelivery,sizePrices,pricingSource:'browser-preview-v11.0'};
}
function secureCartPayload(){
  return state.cart.map(i=>({
    id:i.id,name:i.name,image:String(i.image||'').startsWith('data:')?'':String(i.image||''),quantity:Number(i.quantity)||1,
    options:i.options||{},customType:i.customType||'',photoCount:Number(i.photoCount)||0
  }));
}
function normalizePricing(t){
  const n=v=>Math.max(0,Number(v)||0);
  return{
    rawSubtotal:n(t?.rawSubtotal),merchandiseSubtotal:n(t?.merchandiseSubtotal),discountedMerchandise:n(t?.discountedMerchandise),
    offerSavings:n(t?.offerSavings),coupon:n(t?.coupon),shipping:n(t?.shipping),codFee:n(t?.codFee),paymentMethod:t?.paymentMethod==='cod'?'cod':'online',total:n(t?.total),
    minimumMet:t?.minimumMet!==false,freeDelivery:Boolean(t?.freeDelivery),pricingSource:String(t?.pricingSource||'')
  };
}
function renderCheckoutBreakdown(source){
  const t=normalizePricing(source);
  if(els.checkoutProducts)els.checkoutProducts.textContent=formatINR(t.merchandiseSubtotal);
  if(els.checkoutCouponLine)els.checkoutCouponLine.hidden=!t.coupon;
  if(els.checkoutCoupon)els.checkoutCoupon.textContent=`− ${formatINR(t.coupon)}`;
  if(els.checkoutDelivery)els.checkoutDelivery.textContent=t.freeDelivery?'FREE':formatINR(t.shipping);
  const codLine=document.getElementById('checkoutCodLine');if(codLine){codLine.hidden=!t.codFee;const f=document.getElementById('checkoutCodFee');if(f)f.textContent=formatINR(t.codFee)}
  if(els.checkoutFinal)els.checkoutFinal.textContent=formatINR(t.total);
  if(els.checkoutAmount)els.checkoutAmount.textContent=formatINR(t.total);
  if(els.checkoutDeliveryNote){
    els.checkoutDeliveryNote.textContent=t.freeDelivery
      ? `Free delivery applied because the eligible product value is at least ${formatINR(ORDER_POLICY.freeDeliveryAbove)}.`
      : `${formatINR(ORDER_POLICY.deliveryCharge)} delivery added. Free delivery applies only when the eligible product value is at least ${formatINR(ORDER_POLICY.freeDeliveryAbove)}.`;
  }
}
async function getSecureQuote(paymentMethod='online'){
  if(!state.cart.length)throw new Error('Your bag is empty.');
  await assertPaymentBackendReady();
  const quote=await checkoutPost('quote','/api/quote',{cart:secureCartPayload(),coupon:state.coupon||'',paymentMethod});
  const normalized=normalizePricing(quote);
  if(!normalized.minimumMet)throw new Error(`Minimum order value is ${formatINR(ORDER_POLICY.minimumOrderValue)}.`);
  if(normalized.total<=0)throw new Error('The secure checkout total is invalid.');
  if(paymentMethod==='cod'&&normalized.paymentMethod!=='cod')throw new Error('Cash on Delivery is not available on the checkout server yet.');
  return {...normalized,pricingSource:String(quote?.pricingSource||'server-fixed-v11.1')};
}
// Bag attachments (wall prints, polaroid photos, custom artwork) are far too big for
// localStorage, so they live in IndexedDB keyed by bag item and are restored on load.
const bagFiles=(()=>{let dbp=null;const open=()=>dbp||(dbp=new Promise((res,rej)=>{try{if(!('indexedDB' in window))return rej(new Error('No IndexedDB'));const r=indexedDB.open('inkwave-bag',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('files'))r.result.createObjectStore('files')};r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)}catch(e){rej(e)}}));
const run=async(mode,fn)=>{const db=await open();return new Promise((res,rej)=>{const t=db.transaction('files',mode),req=fn(t.objectStore('files'));t.oncomplete=()=>res(req?req.result:undefined);t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error)})};
return{put:(k,v)=>run('readwrite',s=>s.put(v,k)),get:k=>run('readonly',s=>s.get(k)),keys:()=>run('readonly',s=>s.getAllKeys()),del:k=>run('readwrite',s=>s.delete(k))}})();
const bagSaved=new Map();
function hasAttachments(i){return ['wall','polaroid','poster'].includes(i?.customType)&&Array.isArray(i.photos)&&i.photos.length>0}
function persistBagFiles(){
  const live=new Set(state.cart.map(i=>String(i.key||'')));
  state.cart.forEach(i=>{if(!hasAttachments(i)||!i.key)return;const sig=`${i.photos.length}:${i.photos[0]?.length||0}:${i.photos[i.photos.length-1]?.length||0}`;if(bagSaved.get(i.key)===sig)return;bagSaved.set(i.key,sig);bagFiles.put(i.key,{photos:i.photos,image:String(i.image||'').startsWith('data:')?i.image:''}).catch(e=>{bagSaved.delete(i.key);console.warn('Bag photos could not be saved for later:',e)})});
  bagFiles.keys().then(keys=>keys.forEach(k=>{if(!live.has(String(k))){bagFiles.del(k).catch(()=>{});bagSaved.delete(k)}})).catch(()=>{});
}
async function restoreBagFiles(){
  const need=state.cart.filter(i=>['wall','polaroid','poster'].includes(i.customType)&&Number(i.photoCount)>0&&!hasAttachments(i)&&i.key);
  if(!need.length)return;
  await Promise.all(need.map(async i=>{try{const v=await bagFiles.get(i.key);if(v&&Array.isArray(v.photos)&&v.photos.length){i.photos=v.photos;if(v.image)i.image=v.image;bagSaved.set(i.key,`${v.photos.length}:${v.photos[0]?.length||0}:${v.photos[v.photos.length-1]?.length||0}`)}}catch{}}));
  if(typeof renderCart==='function')renderCart();
}
window.__inkwaveBagRestore=null;
function saveCart(){
  state.secureQuote=null;
  const safe=state.cart.map(i=>{
    if(isWallItem(i))return {...i,quantity:1,customType:'wall',customPrice:wallPrice(i)};
    if(i.customType==='polaroid')return {...i,quantity:1,customPrice:polaroidPrice(i.photoCount),options:{size:`${i.photoCount} polaroid${i.photoCount===1?'':'s'}`,finish:'Custom photo print'}};
    if(i.customType==='poster')return {...i,quantity:1,image:'assets/poster-custom.svg',photos:Array.isArray(i.photos)?i.photos:[],photoCount:1,options:{size:i.options?.size||'A4',finish:'Matte Laminated'}};
    return {...i,image:String(i.image||'').startsWith('data:')?'assets/poster-custom.svg':i.image,options:{size:i.options?.size||'A4',finish:'Matte Laminated'}};
  });
  persistBagFiles();
  // localStorage keeps the light bag; photos come back from IndexedDB on reload.
  const light=safe.map(i=>hasAttachments(i)?({...i,photos:[],image:i.customType==='wall'||String(i.image||'').startsWith('data:')?'assets/poster-custom.svg':i.image}):i);
  try{localStorage.setItem('inkwave-cart-v4',JSON.stringify(light))}catch(e){
    console.warn('Cart attachment data could not be persisted after this tab closes.',e);
    const fallback=safe.map(i=>(i.customType==='polaroid'||i.customType==='poster'||i.customType==='wall')?({...i,photos:[],image:'assets/poster-custom.svg'}):i);
    try{localStorage.setItem('inkwave-cart-v4',JSON.stringify(fallback))}catch{}
  }
  renderCart();
}
function addToCart(){
  const isCustom=state.activeProduct.id==='custom';
  if(isCustom&&window.inkwaveCustomStudio?.ready())state.activeArtwork=inkwaveCustomStudio.bake();
  if(isCustom&&!String(state.activeArtwork||'').startsWith('data:image/'))return showToast('Upload the artwork you want printed before adding the custom poster.');
  const item={key:`${state.activeProduct.id}-${Date.now()}-${Math.random().toString(16).slice(2)}`,id:state.activeProduct.id,name:state.activeProduct.name,image:isCustom?'assets/poster-custom.svg':state.activeArtwork,quantity:1,customType:isCustom?'poster':'',photoCount:isCustom?1:0,photos:isCustom?[state.activeArtwork]:[],options:{...state.selection}};
  state.cart.push(item);saveCart();window.inkwavePixel?.addToCart({id:item.id,name:item.name,value:selectionPriceForItem(item)});closeLayer(els.productModal);setTimeout(openCart,220);showToast(isCustom?'Your design is in the bag · another upgrade for your wall.':'Added to your bag · another upgrade for your wall.');
}
function selectionPriceForItem(item){if(item.customType==='polaroid'||item.id==='custom-polaroid')return polaroidPrice(item.photoCount);if(isWallItem(item))return wallPrice(item);const c=siteData.commerce,p=item.id==='custom'?{sizes:{}}:products.find(x=>x.id===item.id);return(p?productPrice(p,item.options?.size):Number(c.sizes[item.options?.size]?.price||0))+(c.finishes[item.options?.finish]?.price||0)}
function renderBagProgress(t){const box=$('#bagProgress');if(!box)return;box.hidden=!state.cart.length;if(!state.cart.length)return;const min=ORDER_POLICY.minimumOrderValue,free=ORDER_POLICY.freeDeliveryAbove,v=t.merchandiseSubtotal;const pct=Math.max(0,Math.min(100,v/free*100));$('#bagProgressFill').style.width=`${pct}%`;const mark=$('#bagProgressMark');if(mark)mark.style.left=`${min/free*100}%`;const text=$('#bagProgressText');box.classList.toggle('done',t.freeDelivery);box.classList.toggle('below-min',!t.minimumMet);if(!t.minimumMet)text.innerHTML=`Add <b>${formatINR(Math.max(1,min-v))}</b> more to check out · ${formatINR(min)} minimum order`;else if(!t.freeDelivery)text.innerHTML=`You’re just <b>${formatINR(Math.max(1,free-v))}</b> away from free delivery!`;else text.innerHTML='<b>Free delivery unlocked.</b> Your wall thanks you.';const scale=$('#bagProgressScale');if(scale)scale.innerHTML=`<span>${formatINR(0)}</span><span style="left:${min/free*100}%">${formatINR(min)} min</span><span>${formatINR(free)} free</span>`}
function renderCart(){
  if(!siteData)return;
  els.cartCount.textContent=state.cart.reduce((s,i)=>s+i.quantity,0);
  els.cartItems.innerHTML=state.cart.map(item=>{if(isWallItem(item)){const l=wallLayoutFor(item),missing=itemMissingPhotos(item),hasPhotos=Array.isArray(item.photos)&&item.photos.length,thumb=(hasPhotos&&String(item.image||'').startsWith('data:')?item.image:(hasPhotos&&item.photos[0]))||'assets/poster-custom.svg';return`<article class="cart-item polaroid-cart-item wall-cart-item"><img src="${escapeHTML(thumb)}" alt=""><div><h4>${escapeHTML(item.name)}</h4><p class="cart-polaroid-note">${Number(item.photoCount)||0} prints · ${escapeHTML(l?l.short:(item.options?.size||''))}${l?` · ${escapeHTML(l.feet)}`:''}</p>${missing?'<span class="wall-missing-badge">PHOTOS LOST AFTER REFRESH · REMOVE AND REBUILD</span>':'<span class="polaroid-bundle-badge">BUILD YOUR WALL</span>'}</div><div><strong>${formatINR(wallPrice(item))}</strong><button class="cart-remove" data-remove="${item.key}">Remove</button></div></article>`}const pol=item.customType==='polaroid'||item.id==='custom-polaroid';return`<article class="cart-item ${pol?'polaroid-cart-item':''}"><img src="${escapeHTML((item.customType==='poster'&&Array.isArray(item.photos)&&item.photos[0])?item.photos[0]:(item.image||'assets/poster-custom.svg'))}" alt=""><div><h4>${escapeHTML(item.name)}</h4>${pol?`<p class="cart-polaroid-note">${item.photoCount} uploaded photo${item.photoCount===1?'':'s'} · custom polaroid print</p>${item.photoCount===20?'<span class="polaroid-bundle-badge">20 FOR ₹100 BUNDLE</span>':''}`:`<p>${escapeHTML(item.options?.size||'A4')} · ${escapeHTML(item.options?.finish||'Matte Laminated')}</p><div class="cart-qty"><button data-qty="minus" data-key="${item.key}">−</button><span>${item.quantity}</span><button data-qty="plus" data-key="${item.key}">+</button></div>`}</div><div><strong>${formatINR(selectionPriceForItem(item)*item.quantity)}</strong><button class="cart-remove" data-remove="${item.key}">Remove</button></div></article>`}).join('');
  wireImageFallbacks(els.cartItems);
  const t=calculateCart();
  els.cartSubtotal.textContent=formatINR(t.rawSubtotal);
  els.offerSavings.textContent=`− ${formatINR(t.offerSavings)}`;
  if(els.couponDiscountLine)els.couponDiscountLine.hidden=!t.coupon;
  if(els.couponDiscount)els.couponDiscount.textContent=`− ${formatINR(t.coupon)}`;
  if(els.eligibleProductValue)els.eligibleProductValue.textContent=formatINR(t.merchandiseSubtotal);
  if(els.deliveryCharge)els.deliveryCharge.textContent=t.freeDelivery?'FREE':formatINR(t.shipping);
  if(els.deliveryLine)els.deliveryLine.classList.toggle('free',t.freeDelivery);
  els.cartTotal.textContent=formatINR(t.total);
  renderCheckoutBreakdown(t);
  renderBagProgress(t);
  els.cartEmpty.hidden=state.cart.length>0;
  els.cartFooter.hidden=state.cart.length===0;
  els.couponInput.value=state.coupon;
  els.couponMessage.textContent=t.coupon?`${siteData.settings.couponCode} applied · saved ${formatINR(t.coupon)}`:'';
  if(els.deliveryMessage){
    if(!t.minimumMet){
      const more=Math.max(0,ORDER_POLICY.minimumOrderValue-t.merchandiseSubtotal);
      els.deliveryMessage.textContent=`Delivery is ${formatINR(ORDER_POLICY.deliveryCharge)}. Minimum product order is ${formatINR(ORDER_POLICY.minimumOrderValue)} · add ${formatINR(more)} more in products to checkout.`;
      els.deliveryMessage.className='delivery-message minimum-warning';
    }else if(t.freeDelivery){
      els.deliveryMessage.textContent=`FREE delivery unlocked · eligible product value ${formatINR(t.merchandiseSubtotal)}.`;
      els.deliveryMessage.className='delivery-message free-delivery';
    }else{
      const more=Math.max(1,ORDER_POLICY.freeDeliveryAbove-t.merchandiseSubtotal);
      els.deliveryMessage.textContent=`${formatINR(ORDER_POLICY.deliveryCharge)} delivery added · add ${formatINR(more)} more in products for FREE delivery.`;
      els.deliveryMessage.className='delivery-message';
    }
  }
  if(els.checkoutButton){
    els.checkoutButton.disabled=!t.minimumMet;
    els.checkoutButton.textContent=t.minimumMet?'SECURE CHECKOUT':`MINIMUM ₹200 · ADD ${formatINR(Math.max(0,ORDER_POLICY.minimumOrderValue-t.merchandiseSubtotal))} MORE`;
  }
  els.offerMessage.textContent=t.offerSavings?`Size offers applied · you saved ${formatINR(t.offerSavings)}`:(state.cart.some(isWallItem)?'Your custom wall is a fixed price for the whole set.':state.cart.some(i=>i.customType==='polaroid')?'Your custom polaroid set is ready for checkout.':'Add more posters in the same size to unlock bundle offers.');
}
function openLayer(el){el.hidden=false;els.overlay.classList.add('active');document.body.classList.add('locked');requestAnimationFrame(()=>el.classList.add('visible'))}function closeLayer(el){el.classList.remove('visible');setTimeout(()=>{el.hidden=true},200);els.overlay.classList.remove('active');document.body.classList.remove('locked')}function openCart(){els.cartDrawer.classList.add('open');els.cartDrawer.setAttribute('aria-hidden','false');els.overlay.classList.add('active');document.body.classList.add('locked')}function closeCart(){els.cartDrawer.classList.remove('open');els.cartDrawer.setAttribute('aria-hidden','true');els.overlay.classList.remove('active');document.body.classList.remove('locked')}function closeMobileMenu(){$('#mobileMenu').classList.remove('open');$('#menuButton').setAttribute('aria-expanded','false')}function showToast(msg,d=2800){els.toast.textContent=msg;els.toast.classList.add('show');clearTimeout(showToast.t);showToast.t=setTimeout(()=>els.toast.classList.remove('show'),d)}function applyFilter(filter,scroll=true){state.filter=filter;$$('[data-filter]').forEach(b=>b.classList.toggle('active',b.dataset.filter===filter));renderProducts();closeMobileMenu();if(scroll)$('#shop').scrollIntoView({behavior:'smooth',block:'start'})}

function paymentWaitingPanel(orderId,amount){
  let box=document.getElementById('inkwavesPaymentWaiting');
  if(!box){box=document.createElement('div');box.id='inkwavesPaymentWaiting';box.className='payment-waiting';box.innerHTML=`<div><span>RAZORPAY PAYMENT</span><strong id="paymentWaitingTitle">WAITING FOR PAYMENT…</strong><p id="paymentWaitingText"></p><button type="button" id="paymentCheckNow">CHECK PAYMENT NOW</button></div>`;document.body.appendChild(box)}
  box.classList.add('show');
  document.getElementById('paymentWaitingTitle').textContent='WAITING FOR PAYMENT…';
  document.getElementById('paymentWaitingText').textContent=`Order ${orderId} · ${formatINR(amount)}. Complete Razorpay in the payment window. This page will confirm automatically.`;
  return box;
}
function closePaymentWaiting(){document.getElementById('inkwavesPaymentWaiting')?.classList.remove('show')}
async function getPublicPaymentStatus(orderId,paymentLinkId){
  const u=new URL(paymentApi('/api/order-status'));u.searchParams.set('orderId',orderId);u.searchParams.set('paymentLinkId',paymentLinkId);
  const r=await fetch(u,{cache:'no-store'});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||'Could not check payment yet.');return j
}
async function waitForCapturedPayment(orderId,paymentLinkId,paymentWindow,amount){
  paymentWaitingPanel(orderId,amount);
  let stopped=false,checking=false;
  const finish=()=>{stopped=true;window.inkwavePixel?.queuePurchase({orderId,value:amount,ids:state.cart.map(i=>i.id),numItems:state.cart.reduce((s,i)=>s+(Number(i.quantity)||1),0),method:'online'});closePaymentWaiting();try{if(paymentWindow&&!paymentWindow.closed)paymentWindow.close()}catch{};localStorage.removeItem('inkwave-cart-v4');localStorage.removeItem('inkwave-coupon-v4');window.location.assign(`order-confirmed.html?order_id=${encodeURIComponent(orderId)}&paid=1`)};
  const check=async()=>{if(stopped||checking)return false;checking=true;try{const s=await getPublicPaymentStatus(orderId,paymentLinkId);if(s.paymentStatus==='paid'){finish();return true}document.getElementById('paymentWaitingText').textContent=`Order ${orderId} · ${formatINR(amount)}. Razorpay status: ${String(s.paymentStatus||'pending').toUpperCase()}. Complete payment in the payment window.`}catch(e){console.info('Payment status check:',e)}finally{checking=false}return false};
  document.getElementById('paymentCheckNow').onclick=check;
  const onMessage=e=>{if(e.origin===location.origin&&e.data?.type==='inkwaves-razorpay-return'&&e.data?.orderId===orderId)check()};window.addEventListener('message',onMessage);
  const started=Date.now();const timer=setInterval(async()=>{if(stopped){clearInterval(timer);window.removeEventListener('message',onMessage);return}if(await check()){clearInterval(timer);window.removeEventListener('message',onMessage);return}if(Date.now()-started>12*60*1000){clearInterval(timer);window.removeEventListener('message',onMessage);document.getElementById('paymentWaitingTitle').textContent='PAYMENT STATUS CHECK';document.getElementById('paymentWaitingText').textContent='If money was deducted, use CHECK PAYMENT NOW. Your order stays saved and Admin can also verify it from Razorpay.'}},3000);
  await check();
}

async function startSecureRazorpayPayment(customer,localTotals,paymentWindow){
  if(!PAYMENT_API_BASE)throw new Error('Secure Razorpay checkout is not connected yet. Deploy the private InkWave payment worker, then paste its workers.dev URL into payment-config.js.');
  await assertPaymentBackendReady();
  if(!window.INKWAVES_FIREBASE){
    await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Firebase order sync did not load.')),10000);window.addEventListener('inkwaves-firebase-ready',()=>{clearTimeout(t);resolve()},{once:true})});
  }
  const orderItems=state.cart.map(i=>({
    id:i.id,name:i.name,image:String(i.image||'').startsWith('data:')?'':String(i.image||''),quantity:Number(i.quantity)||1,
    options:i.options||{},customType:i.customType||'',photoCount:Number(i.photoCount)||0,photos:Array.isArray(i.photos)?i.photos:[]
  }));
  if(!orderItems.length)throw new Error('Your bag is empty.');
  const secureCart=orderItems.map(({photos,...i})=>i);

  // The Worker is the final pricing authority. Quote first, then save exactly those totals in Firebase.
  const official=await getSecureQuote();
  state.secureQuote=official;
  renderCheckoutBreakdown(official);

  let created;
  try{
    const {codFee:_cf,paymentMethod:_pm,...onlineTotals}=official;
    created=await window.INKWAVES_FIREBASE.createCheckoutOrder({customer,items:orderItems,totals:onlineTotals,coupon:state.coupon||''});
  }catch(err){
    const message=String(err?.message||'');
    if(message.toLowerCase().includes('missing or insufficient permissions')||String(err?.code||'').includes('permission-denied')){
      throw new Error('Order saving is blocked by Firebase rules. Publish the Firestore rules before taking payments.');
    }
    throw err;
  }

  const result=await checkoutPost('create-payment-link','/api/create-payment-link',{orderId:created.id,cart:secureCart,coupon:state.coupon||'',customer});
  if(!result?.shortUrl)throw new Error('Razorpay did not return a secure payment link.');
  const officialAmount=Number(result.amount)||0;
  const officialShipping=Number(result.shipping)||0;
  if(officialAmount!==official.total||officialShipping!==official.shipping){
    console.error('InkWave secure pricing mismatch',{quote:official,payment:result});
    throw new Error('Checkout pricing changed unexpectedly. Please reopen your bag and try again.');
  }
  const pendingSummary={id:created.id,createdAt:Date.now(),amount:officialAmount,shipping:officialShipping,merchandiseSubtotal:Number(result.merchandiseSubtotal)||official.merchandiseSubtotal,customer,cart:secureCart,paymentLinkId:result.paymentLinkId||''};
  sessionStorage.setItem('inkwaves-pending-order',JSON.stringify(pendingSummary));
  localStorage.setItem('inkwaves-last-order-id',created.id);
  localStorage.setItem('inkwaves-last-order-summary',JSON.stringify(pendingSummary));
  showToast(`${officialShipping?`${formatINR(officialShipping)} delivery included · `:'FREE delivery · '}Razorpay total ${formatINR(officialAmount)}`,2600);
  if(paymentWindow&&!paymentWindow.closed){paymentWindow.location.replace(result.shortUrl);await waitForCapturedPayment(created.id,result.paymentLinkId,paymentWindow,officialAmount)}
  else{showToast('Popup was blocked. Opening Razorpay in this tab…',2400);setTimeout(()=>window.location.assign(result.shortUrl),300)}
  return true;
}

async function startRazorpayCheckout(customer){
  const paymentWindow=window.open('about:blank','inkwavesRazorpayPayment','width=540,height=760,resizable=yes,scrollbars=yes');
  if(paymentWindow){try{paymentWindow.document.write('<!doctype html><title>InkWave Razorpay</title><body style="font-family:Arial,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0"><p>Preparing secure Razorpay payment…</p></body>');paymentWindow.document.close()}catch{}}
  try{
    const totals=calculateCart();
    if(!totals.minimumMet){const more=Math.max(0,ORDER_POLICY.minimumOrderValue-totals.merchandiseSubtotal);throw new Error(`Minimum order value is ${formatINR(ORDER_POLICY.minimumOrderValue)}. Add ${formatINR(more)} more to your bag.`);}
    if(totals.total<=0)throw new Error('Your order total must be greater than zero.');
    closeLayer(els.checkoutModal);
    await startSecureRazorpayPayment(customer,totals,paymentWindow);
  }catch(e){
    try{if(paymentWindow&&!paymentWindow.closed)paymentWindow.close()}catch{}
    closePaymentWaiting();console.error(e);showToast(e?.message||'Secure Razorpay checkout could not start.',7500);
  }
}


/* ---------- Cash on Delivery ---------- */
function currentPaymentMethod(){return document.querySelector('input[name="paymentMethod"]:checked')?.value==='cod'?'cod':'online'}
function setPaymentMethodUI(method){
  const cod=method==='cod';
  const radio=document.querySelector(`input[name="paymentMethod"][value="${cod?'cod':'online'}"]`);if(radio)radio.checked=true;
  const card=document.querySelector('.razorpay-payment-card');if(card)card.classList.toggle('is-cod',cod);
  const head=document.querySelector('.razorpay-payment-head strong');if(head)head.textContent=cod?'Cash on Delivery':'Razorpay Secure Checkout';
  const pill=document.querySelector('.razorpay-payment-head .secure-pill');if(pill)pill.textContent=cod?'PAY ON ARRIVAL':'SECURE';
  const methods=document.querySelector('.razorpay-methods');if(methods)methods.hidden=cod;
  const info=document.querySelector('.razorpay-payment-card > p:not(.checkout-delivery-note)');
  if(info)info.textContent=cod?`Pay in cash (or UPI to the delivery agent, where offered) when your order arrives. A ${formatINR(COD_POLICY.fee)} COD fee is added. We'll message you on WhatsApp to confirm your order before shipping.`:'You will be redirected to Razorpay to complete the payment securely.';
  const btnLabel=document.querySelector('.razorpay-pay-button > span');if(btnLabel)btnLabel.textContent=cod?'PLACE COD ORDER':'PAY SECURELY';
  const etaEl=document.getElementById('checkoutEta');if(etaEl)etaEl.textContent=cod?'Cash on delivery orders arrive in 6–7 days.':'Express delivery in 4–5 days.';const intro=document.querySelector('.checkout-copy > p');if(intro)intro.textContent=cod?'Enter your delivery details and place your Cash on Delivery order.':'Enter your delivery details, then complete your payment securely with Razorpay.';
  const wa=document.querySelector('.whatsapp-optin span');if(wa)wa.textContent=cod?'Message me on WhatsApp at this number to confirm my COD order and share updates.':'Send my paid-order confirmation and invoice link to this mobile number on WhatsApp.';
  const sec=document.querySelector('.checkout-security-note');if(sec)sec.textContent=cod?'COD orders are confirmed with you on WhatsApp or a call before they are shipped. Unconfirmed orders may be cancelled.':'Payment is completed on Razorpay. InkWave does not collect or store your card or UPI credentials.';
}
let paymentMethodRequest=0;
async function selectPaymentMethod(method){
  const req=++paymentMethodRequest;
  setPaymentMethodUI(method);
  const btn=document.querySelector('.razorpay-pay-button');if(btn)btn.disabled=true;
  try{
    if(method==='cod'&&!COD_POLICY.enabled)throw new Error('Cash on Delivery is not available right now.');
    const quote=await getSecureQuote(method);
    if(req!==paymentMethodRequest)return;
    state.secureQuote=quote;renderCheckoutBreakdown(quote);
  }catch(e){
    if(req!==paymentMethodRequest)return;
    console.error(e);showToast(e?.message||'Could not update the order total.',6500);
    if(method==='cod'){setPaymentMethodUI('online');try{const q=await getSecureQuote('online');state.secureQuote=q;renderCheckoutBreakdown(q)}catch{}}
  }finally{if(req===paymentMethodRequest&&btn)btn.disabled=false}
}
let codSubmitting=false;
async function startCodCheckout(customer){
  if(codSubmitting)return;
  codSubmitting=true;
  const btn=document.querySelector('.razorpay-pay-button');const label=btn?.querySelector('span');
  if(btn)btn.disabled=true;if(label)label.textContent='PLACING ORDER…';
  try{
    const totals=calculateCart();
    if(!totals.minimumMet){const more=Math.max(0,ORDER_POLICY.minimumOrderValue-totals.merchandiseSubtotal);throw new Error(`Minimum order value is ${formatINR(ORDER_POLICY.minimumOrderValue)}. Add ${formatINR(more)} more to your bag.`)}
    await assertPaymentBackendReady();
    if(!window.INKWAVES_FIREBASE){
      await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(new Error('Order saving did not load. Please refresh and try again.')),10000);window.addEventListener('inkwaves-firebase-ready',()=>{clearTimeout(t);resolve()},{once:true})});
    }
    const orderItems=state.cart.map(i=>({
      id:i.id,name:i.name,image:String(i.image||'').startsWith('data:')?'':String(i.image||''),quantity:Number(i.quantity)||1,
      options:i.options||{},customType:i.customType||'',photoCount:Number(i.photoCount)||0,photos:Array.isArray(i.photos)?i.photos:[]
    }));
    if(!orderItems.length)throw new Error('Your bag is empty.');
    const secureCart=orderItems.map(({photos,...i})=>i);
    // Server decides the COD total (products + delivery + COD fee). It is saved with the order and re-checked in Admin.
    const official=await getSecureQuote('cod');
    renderCheckoutBreakdown(official);
    let created;
    try{
      created=await window.INKWAVES_FIREBASE.createCheckoutOrder({customer,items:orderItems,totals:{...official},coupon:state.coupon||'',paymentMethod:'cod'});
    }catch(err){
      const message=String(err?.message||'');
      if(message.toLowerCase().includes('missing or insufficient permissions')||String(err?.code||'').includes('permission-denied')){
        throw new Error('COD order could not be saved (Firebase rules). Please pay online for now, or contact us.');
      }
      throw err;
    }
    const summary={id:created.id,createdAt:Date.now(),amount:official.total,shipping:official.shipping,codFee:official.codFee,paymentMethod:'cod',merchandiseSubtotal:official.merchandiseSubtotal,customer,cart:secureCart};
    localStorage.setItem('inkwaves-last-order-id',created.id);
    localStorage.setItem('inkwaves-last-order-summary',JSON.stringify(summary));
    window.inkwavePixel?.queuePurchase({orderId:created.id,value:official.total,ids:orderItems.map(i=>i.id),numItems:orderItems.reduce((s,i)=>s+(Number(i.quantity)||1),0),method:'cod'});
    localStorage.removeItem('inkwave-cart-v4');localStorage.removeItem('inkwave-coupon-v4');
    state.cart=[];state.coupon='';
    window.location.assign(`order-confirmed.html?order_id=${encodeURIComponent(created.id)}&cod=1`);
  }catch(e){
    console.error(e);showToast(e?.message||'Your COD order could not be placed.',7500);
    codSubmitting=false;if(btn)btn.disabled=false;if(label)label.textContent='PLACE COD ORDER';
  }
}

function applyCoupon(){const code=els.couponInput.value.trim().toUpperCase(),valid=(siteData.settings.couponCode||'').toUpperCase();if(code===valid&&valid){state.coupon=code;localStorage.setItem('inkwave-coupon-v4',code);renderCart();showToast(`${code} applied`)}else{state.coupon='';localStorage.removeItem('inkwave-coupon-v4');renderCart();els.couponMessage.textContent=code?'That code is not valid.':''}}
function bindEvents(){document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#reviewLightbox')?.hidden)closeReviewLightbox()});if(els.polaroidUpload)els.polaroidUpload.addEventListener('change',e=>handlePolaroidUpload(e.target.files));if(els.addPolaroidsToBag)els.addPolaroidsToBag.addEventListener('click',addPolaroidsToBag);const categoryTrack=$('#categoryGrid');$('#categoryPrev')?.addEventListener('click',()=>moveCategorySlider(-1));$('#categoryNext')?.addEventListener('click',()=>moveCategorySlider(1));if(categoryTrack){let categoryScrollTimer;categoryTrack.addEventListener('scroll',()=>{clearTimeout(categoryScrollTimer);categoryScrollTimer=setTimeout(updateCategorySliderUI,35)},{passive:true});categoryTrack.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'){e.preventDefault();moveCategorySlider(-1)}if(e.key==='ArrowRight'){e.preventDefault();moveCategorySlider(1)}})}const reviewTrack=$('#reviewsTrack');if(reviewTrack){const scrollReviews=d=>reviewTrack.scrollBy({left:d*Math.min(reviewTrack.clientWidth*.88,420),behavior:'smooth'});$('#reviewPrev')?.addEventListener('click',()=>scrollReviews(-1));$('#reviewNext')?.addEventListener('click',()=>scrollReviews(1))}document.addEventListener('click',e=>{const reviewClose=e.target.closest('[data-review-lightbox-close]');if(reviewClose){closeReviewLightbox();return}const reviewPhoto=e.target.closest('[data-review-photo]');if(reviewPhoto){e.preventDefault();openReviewLightbox(reviewPhoto.dataset.reviewPhoto,reviewPhoto.dataset.reviewPhotoAlt||reviewPhoto.querySelector('img')?.alt||'Review photo');return}const pr=e.target.closest('[data-remove-polaroid-preview]');if(pr){state.polaroidPhotos.splice(Number(pr.dataset.removePolaroidPreview),1);renderPolaroidBuilder();return}const qv=e.target.closest('[data-quick-view]');if(qv){e.preventDefault();e.stopPropagation();const p=products.find(x=>x.id===qv.dataset.quickView);if(p)showProductModal(p,false);return}const md=e.target.closest('[data-modal-mockup]');if(md){state.modalMockup=Number(md.dataset.modalMockup)||0;updateModalMockup();return}const f=e.target.closest('[data-filter]');if(f){applyFilter(f.dataset.filter,false);return}const tf=e.target.closest('[data-theme-filter]');if(tf){e.preventDefault();applyFilter(tf.dataset.themeFilter);return}const cp=e.target.closest('[data-custom-product]');if(cp){e.preventDefault();showProductModal(null,true)}});els.productSearch.addEventListener('input',e=>{state.query=e.target.value;renderProducts()});$('#searchToggle').addEventListener('click',()=>{els.searchField.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>els.productSearch.focus(),400)});els.productModal.addEventListener('click',e=>{const o=e.target.closest('[data-option-type]');if(!o)return;state.selection[o.dataset.optionType]=o.dataset.option;[...o.parentElement.children].forEach(c=>c.classList.toggle('active',c===o));updateModalPrice()});$('#modalMockupPrev').addEventListener('click',()=>moveModalMockup(-1));$('#modalMockupNext').addEventListener('click',()=>moveModalMockup(1));els.customUpload.addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;if(window.inkwaveCustomStudio&&state.activeProduct?.id==='custom'){await inkwaveCustomStudio.load(f);e.target.value='';return}try{showToast('Preparing your custom poster artwork…',1800);const compressed=await compressCustomPosterPhoto(f);setModalArtwork(compressed);showToast('Artwork ready · it will be attached to your order')}catch(err){showToast(err?.message||'Could not prepare this image.',5500);e.target.value=''}});$('#addToCartButton').addEventListener('click',addToCart);$$('[data-close-modal]').forEach(b=>b.addEventListener('click',()=>closeLayer(els.productModal)));$('#cartButton').addEventListener('click',openCart);$('#closeCart').addEventListener('click',closeCart);els.cartItems.addEventListener('click',e=>{const q=e.target.closest('[data-qty]'),rm=e.target.closest('[data-remove]');if(q){const i=state.cart.find(x=>x.key===q.dataset.key);if(i){i.quantity=Math.max(1,Math.min(50,i.quantity+(q.dataset.qty==='plus'?1:-1)));saveCart()}}if(rm){state.cart=state.cart.filter(i=>i.key!==rm.dataset.remove);saveCart()}});$('#applyCoupon').addEventListener('click',applyCoupon);els.couponInput.addEventListener('keydown',e=>{if(e.key==='Enter')applyCoupon()});$('#checkoutButton').addEventListener('click',async()=>{try{await window.__inkwaveBagRestore}catch{}if(state.cart.some(itemMissingPhotos)){showToast('Some uploaded photos were lost when the page reloaded. Remove that item and add it again before checkout.',6500);return}const totals=calculateCart();if(!totals.minimumMet){const more=Math.max(0,ORDER_POLICY.minimumOrderValue-totals.merchandiseSubtotal);showToast(`Minimum order is ${formatINR(ORDER_POLICY.minimumOrderValue)} · add ${formatINR(more)} more.`,4500);return}const button=els.checkoutButton,oldText=button.textContent;button.disabled=true;button.textContent='CHECKING DELIVERY…';try{const quote=await getSecureQuote();state.secureQuote=quote;renderCheckoutBreakdown(quote);setPaymentMethodUI('online');window.inkwavePixel?.initiateCheckout({value:quote.total,ids:state.cart.map(i=>i.id),numItems:state.cart.reduce((s,i)=>s+(Number(i.quantity)||1),0)});closeCart();setTimeout(()=>{openLayer(els.checkoutModal);els.checkoutModal.scrollTop=0;requestAnimationFrame(()=>{els.checkoutModal.scrollTop=0})},220)}catch(err){console.error(err);showToast(err?.message||'Could not verify delivery and checkout total.',6500)}finally{button.disabled=false;button.textContent=oldText;renderCart()}});$$('[data-close-checkout]').forEach(b=>b.addEventListener('click',()=>closeLayer(els.checkoutModal)));$('#checkoutForm').addEventListener('submit',e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.target));const method=data.paymentMethod==='cod'?'cod':'online';delete data.paymentMethod;if(method==='cod')startCodCheckout(data);else startRazorpayCheckout(data)});$$('input[name="paymentMethod"]').forEach(r=>r.addEventListener('change',()=>{if(r.checked)selectPaymentMethod(r.value)}));els.overlay.addEventListener('click',()=>{if(els.productModal.classList.contains('visible'))closeLayer(els.productModal);else if(els.checkoutModal.classList.contains('visible'))closeLayer(els.checkoutModal);else closeCart()});$('#menuButton').addEventListener('click',e=>{const m=$('#mobileMenu'),open=m.classList.toggle('open');e.currentTarget.setAttribute('aria-expanded',String(open))});$$('#mobileMenu a').forEach(a=>a.addEventListener('click',closeMobileMenu));document.addEventListener('keydown',e=>{if(e.key==='Enter'&&document.activeElement?.dataset?.quickView){e.preventDefault();const p=products.find(x=>x.id===document.activeElement.dataset.quickView);if(p)showProductModal(p,false)}if(e.key!=='Escape')return;if(els.productModal.classList.contains('visible'))closeLayer(els.productModal);else if(els.checkoutModal.classList.contains('visible'))closeLayer(els.checkoutModal);else if(els.cartDrawer.classList.contains('open'))closeCart();else closeMobileMenu()})}
let homeResizeTimer;window.addEventListener('resize',()=>{clearTimeout(homeResizeTimer);homeResizeTimer=setTimeout(()=>{if(state.filter==='all'&&!state.query.trim())renderProducts();updateCategorySliderUI()},140)});
ensureDeliveryMarkup();mapElements();loadSite().catch(e=>{console.error(e);showToast('Store preview could not start. Check that all website files are kept together.',6000)});

// Bring bag photos back from IndexedDB after a reload.
window.__inkwaveBagRestore=restoreBagFiles();
