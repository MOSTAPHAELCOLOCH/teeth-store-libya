/* ============================================================
   CONFIG – paste your values here
   ============================================================ */
const SHEET_URL = 'https://script.google.com/macros/s/AKfycbwOVTAQyYIq7rYzpEsExyuDQXrQMLtr7M-2Nllp4mpBv3uyQjHaW5sVqQzXXbom31WP_w/exec'; // Google Apps Script web-app URL (https://script.google.com/macros/s/.../exec)
const PIXEL_ID  = '1680206606896485';       // Meta (Facebook) Pixel ID, digits only

const UNIT_PRICE = 99;                    // د.ل per box
const PRODUCT_NAME = 'مسحوق تبييض الأسنان';
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000; // block same phone for 10 minutes

/* ============================================================ */

const SHEET_READY = /^https:\/\/script\.google\.com\//.test(SHEET_URL);
const PIXEL_READY = /^\d{6,}$/.test(PIXEL_ID);
const STORAGE_RECENT = 'tp_recent_orders';
const STORAGE_LAST = 'tp_last_order';

/* ---------- Meta Pixel ---------- */
!function (f, b, e, v, n, t, s) {
  if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
  if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = [];
  if (!PIXEL_READY) return; // keep the stub so fbq() calls are harmless until the ID is set
  t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
}(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');

if (PIXEL_READY) {
  fbq('init', PIXEL_ID);
  fbq('track', 'PageView');
} else {
  console.warn('[Pixel] PIXEL_ID is not set in script.js – tracking is disabled.');
}

function track(event, params) {
  if (PIXEL_READY) fbq('track', event, params);
  else console.info('[Pixel – not sent]', event, params || '');
}

/* ---------- Helpers ---------- */
function loadRecent() {
  try {
    const now = Date.now();
    const data = JSON.parse(localStorage.getItem(STORAGE_RECENT) || '{}');
    for (const k in data) if (now - data[k] > DUPLICATE_WINDOW_MS) delete data[k];
    return data;
  } catch (_) { return {}; }
}

function saveRecent(phone) {
  try {
    const data = loadRecent();
    data[phone] = Date.now();
    localStorage.setItem(STORAGE_RECENT, JSON.stringify(data));
  } catch (_) { /* storage unavailable – ignore */ }
}

function showConfigWarning() {
  const missing = [];
  if (!SHEET_READY) missing.push('SHEET_URL (orders are NOT saved – submissions are simulated)');
  if (!PIXEL_READY) missing.push('PIXEL_ID');
  if (!missing.length) return;
  const bar = document.createElement('div');
  bar.className = 'config-warning';
  bar.textContent = '⚠ Setup needed in script.js: ' + missing.join(' · ');
  document.body.prepend(bar);
}

/* ============================================================
   STORE PAGE
   ============================================================ */
function initStore() {
  document.getElementById('year').textContent = new Date().getFullYear();

  // Build both order forms from the single template
  const tpl = document.getElementById('orderFormTpl');
  document.querySelectorAll('.form-mount').forEach(mount => {
    const prefix = mount.dataset.formId;
    const frag = tpl.content.cloneNode(true);
    frag.querySelectorAll('[data-id]').forEach(el => { el.id = prefix + '-' + el.dataset.id; });
    frag.querySelectorAll('[data-for]').forEach(el => { el.htmlFor = prefix + '-' + el.dataset.for; });
    mount.appendChild(frag);
    setupForm(mount.querySelector('form'));
  });

  // InitiateCheckout – once, the first time any form field gets focus
  let checkoutTracked = false;
  document.addEventListener('focusin', e => {
    if (checkoutTracked || !e.target.closest('.order-form')) return;
    checkoutTracked = true;
    track('InitiateCheckout', { value: UNIT_PRICE, currency: 'LYD', content_name: PRODUCT_NAME });
  });

  setupCompareSlider();
  setupStickyCta();
}

function setupForm(form) {
  const totalEl = form.querySelector('.js-total');
  const msgEl = form.querySelector('.form-msg');
  const btn = form.querySelector('button[type="submit"]');

  const getQty = () => Number(form.querySelector('input[name="qty"]:checked').value);
  const updateTotal = () => { totalEl.textContent = getQty() * UNIT_PRICE; };
  form.addEventListener('change', e => { if (e.target.name === 'qty') updateTotal(); });
  updateTotal();

  const setError = (name, text) => {
    const field = form.elements[name].closest('.field');
    field.classList.toggle('invalid', !!text);
    field.querySelector('.err').textContent = text || '';
  };

  // Clear a field's error as soon as the user edits it
  form.addEventListener('input', e => { if (e.target.name && e.target.name !== 'qty') setError(e.target.name, ''); });
  form.addEventListener('change', e => { if (e.target.name === 'city') setError('city', ''); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (btn.disabled) return;
    msgEl.textContent = '';

    const name = form.elements.name.value.trim().replace(/\s+/g, ' ');
    const phone = form.elements.phone.value.trim(); // accepted as typed – only required
    const city = form.elements.city.value;
    const address = form.elements.address.value.trim().replace(/\s+/g, ' ');
    const qty = getQty();

    let firstInvalid = null;
    const check = (field, ok, text) => {
      setError(field, ok ? '' : text);
      if (!ok && !firstInvalid) firstInvalid = form.elements[field];
    };
    check('name', name.length >= 3, 'اكتب اسمك الكامل');
    check('phone', phone.length > 0, 'اكتب رقم هاتفك');
    check('city', !!city, 'اختار مدينتك');
    check('address', address.length >= 3, 'اكتب العنوان أو الحي');

    if (firstInvalid) { firstInvalid.focus(); return; }

    if (loadRecent()[phone]) {
      msgEl.textContent = 'طلبك بهذا الرقم وصلنا من شوية ✅ بنتصلوا بيك قريب – ما تحتاجش تعاود الطلب.';
      return;
    }

    btn.disabled = true;
    btn.classList.add('loading');

    const order = { name, phone, city, address, qty, product: PRODUCT_NAME };

    try {
      if (SHEET_READY) {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 15000);
        await fetch(SHEET_URL, {
          method: 'POST',
          body: new URLSearchParams({ ...order, qty: String(qty) }),
          mode: 'no-cors',
          signal: ctrl.signal,
        });
        clearTimeout(timer);
      } else {
        console.warn('[Order] SHEET_URL not set – order NOT saved. Simulating success:', order);
        await new Promise(r => setTimeout(r, 800));
      }

      saveRecent(phone);
      try {
        sessionStorage.setItem(STORAGE_LAST, JSON.stringify({
          ...order, total: qty * UNIT_PRICE, id: Date.now().toString(36),
        }));
      } catch (_) { /* ignore */ }

      window.location.href = 'thank-you.html';
    } catch (err) {
      console.error('[Order] submit failed', err);
      msgEl.textContent = 'صار مشكل في الاتصال 😕 تأكد من النت وعاود اضغط "تأكيد الطلب".';
      btn.disabled = false;
      btn.classList.remove('loading');
    }
  });
}

function setupCompareSlider() {
  document.querySelectorAll('.compare').forEach(box => {
    const range = box.querySelector('.compare-range');
    const set = v => box.style.setProperty('--pos', v + '%');
    range.addEventListener('input', () => set(range.value));
    set(range.value);
  });
}

function setupStickyCta() {
  const cta = document.getElementById('stickyCta');
  const order = document.getElementById('order');
  if (!cta || !order || !('IntersectionObserver' in window)) return;
  new IntersectionObserver(([entry]) => {
    cta.classList.toggle('hidden', entry.isIntersecting);
  }, { rootMargin: '0px 0px -20% 0px' }).observe(order);
}

/* ============================================================
   THANK-YOU PAGE
   ============================================================ */
function initThanks() {
  let order = null;
  try { order = JSON.parse(sessionStorage.getItem(STORAGE_LAST) || 'null'); } catch (_) { /* ignore */ }

  const box = document.getElementById('summary');
  if (!order) { box.hidden = true; return; }

  const rows = [
    ['الاسم', order.name],
    ['الهاتف', order.phone],
    ['المدينة', order.city],
    ['العنوان', order.address],
    ['الكمية', order.qty],
    ['المجموع', order.total + ' د.ل'],
  ];
  box.innerHTML = '';
  rows.forEach(([label, value], i) => {
    const row = document.createElement('div');
    if (i === rows.length - 1) row.className = 'sum-total';
    const dt = document.createElement('dt'); dt.textContent = label;
    const dd = document.createElement('dd'); dd.textContent = value;
    if (label === 'الهاتف') dd.dir = 'ltr';
    row.append(dt, dd);
    box.appendChild(row);
  });

  // Fire Purchase only once per order (not again on refresh)
  const firedKey = 'tp_purchase_' + order.id;
  try {
    if (!localStorage.getItem(firedKey)) {
      track('Purchase', { value: order.total, currency: 'LYD', content_name: PRODUCT_NAME, num_items: order.qty });
      localStorage.setItem(firedKey, '1');
    }
  } catch (_) {
    track('Purchase', { value: order.total, currency: 'LYD', content_name: PRODUCT_NAME, num_items: order.qty });
  }
}

/* ---------- Boot ---------- */
document.addEventListener('DOMContentLoaded', () => {
  showConfigWarning();
  if (document.body.dataset.page === 'thanks') initThanks();
  else initStore();
});
