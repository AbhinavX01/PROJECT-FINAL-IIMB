'use strict';
/* APV Distributors: online ordering and order tracking.
   Orders are stored in the visitor's browser and confirmed with APV via WhatsApp or email.
   Stage and ETA values are estimates calculated by status(); replace getOrders()/status()
   with a fetch() to a backend when one is available. */

/* ---------- Data ---------- */
const PRODUCTS = [
  { cat: 'Snacks', name: 'Chips' },
  { cat: 'Snacks', name: 'Fryums' },
  { cat: 'Namkeen', name: 'Packaged namkeen' },
  { cat: 'Sweets', name: 'Soan papdi' },
  { cat: 'Sweets', name: 'Packaged rasgulla' },
  { cat: 'Confectionery', name: 'Toffees and candies' },
  { cat: 'Confectionery', name: 'Chocolates' },
  { cat: 'Bakery', name: 'Rusk' },
  { cat: 'Bakery', name: 'Biscuits' }
];
const VANS = ['APV Van 1', 'APV Van 2'];
const STAGES = ['Order received', 'Packed at warehouse', 'Loaded on vehicle', 'Out for delivery', 'Delivered'];
const KEY = 'apvOrders';
const cart = {};
let memOrders = [];
let tracked = null;
let filter = 'All';

/* ---------- Helpers ---------- */
const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function getOrders() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* storage unavailable: use memory */ }
  return memOrders;
}
function saveOrders(list) {
  memOrders = list;
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
}

/* Estimated status. Timeline in minutes: 0 received, 5 packed, 10 loaded, 15 departs. */
function status(o) {
  const el = (Date.now() - o.createdAt) / 1000;
  const total = 15 + o.travel;
  let stage = 0;
  if (el >= 5) stage = 1;
  if (el >= 10) stage = 2;
  if (el >= 15) stage = 3;
  if (el >= total) stage = 4;
  const progress = stage === 4 ? 1 : stage === 3 ? (el - 15) / o.travel : 0;
  return { stage, progress, eta: Math.max(0, Math.ceil(total - el)) };
}
const activeOn = (v, list) => list.filter((o) => o.van === v && status(o).stage < 4);

/* ---------- Catalogue ---------- */
function renderFilters() {
  const cats = ['All'].concat([...new Set(PRODUCTS.map((p) => p.cat))]);
  $('#filters').innerHTML = cats.map((c) =>
    `<button type="button" class="fchip${c === filter ? ' on' : ''}" data-filter="${c}" aria-pressed="${c === filter}">${c}</button>`).join('');
}
function renderCatalog() {
  const box = $('#catalog');
  box.innerHTML = PRODUCTS.map((p, i) => ({ p, i })).filter((x) => filter === 'All' || x.p.cat === filter).map((x) =>
    `<article class="card reveal" data-cat="${x.p.cat}"><span class="cat">${x.p.cat}</span><h3>${x.p.name}</h3>
     <button class="add" type="button" data-add="${x.i}">Add to cargo</button></article>`).join('');
  box.querySelectorAll('.reveal').forEach((el) => io.observe(el));
}

/* ---------- Cargo pod ---------- */
function renderPod() {
  const names = Object.keys(cart);
  const total = names.reduce((s, n) => s + cart[n], 0);
  $('#podCount').textContent = total;
  $('#podItems').innerHTML = names.length
    ? names.map((n) => `<div class="row"><span>${esc(n)}</span><div class="qty">
        <button type="button" data-dec="${esc(n)}" aria-label="Decrease">−</button><b>${cart[n]}</b>
        <button type="button" data-inc="${esc(n)}" aria-label="Increase">+</button></div></div>`).join('')
    : `<div class="empty"><svg viewBox="0 0 120 64"><use href="#van"/></svg><h3>Nothing aboard yet.</h3><p>Add products from the catalogue.</p></div>`;
}
function openPod(open) {
  $('#pod').classList.toggle('show', open);
  $('#overlay').classList.toggle('show', open);
  $('#pod').setAttribute('aria-hidden', String(!open));
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 3200);
}

/* ---------- Orders ---------- */
function placeOrder(ev) {
  ev.preventDefault();
  const shop = $('#shop'), phone = $('#phone'), area = $('#area'), msg = $('#formMsg');
  const names = Object.keys(cart);
  const badShop = !shop.value.trim();
  const badPhone = !/^\d{10}$/.test(phone.value.replace(/\s/g, ''));
  const badArea = !area.value.trim();
  shop.classList.toggle('err', badShop);
  phone.classList.toggle('err', badPhone);
  area.classList.toggle('err', badArea);
  msg.classList.remove('ok');
  if (!names.length) { msg.textContent = 'Add at least one product to your cargo.'; return; }
  if (badShop || badPhone || badArea) { msg.textContent = 'Please enter shop name, a 10-digit phone number and your area.'; return; }

  const list = getOrders();
  const van = VANS.indexOf(VANS.slice().sort((a, b) => activeOn(a, list).length - activeOn(b, list).length)[0]);
  const queue = activeOn(VANS[van], list).length;
  const order = {
    id: 'APV-' + (1001 + list.length),
    shop: shop.value.trim(), phone: phone.value.trim(), area: area.value.trim(), note: $('#note').value.trim(),
    items: names.map((n) => ({ name: n, qty: cart[n] })),
    van: VANS[van], travel: 25 + queue * 10, createdAt: Date.now()
  };
  list.push(order);
  saveOrders(list);
  Object.keys(cart).forEach((k) => delete cart[k]);
  ev.target.reset();
  msg.textContent = '';
  renderPod(); openPod(false);
  tracked = order.id;
  $('#trackId').value = order.id;
  renderAll();
  toast('Order ' + order.id + ' created. Send it to APV to confirm.');
  $('#track').scrollIntoView();
}

/* ---------- Fleet + tracker ---------- */
function renderFleet() {
  const list = getOrders();
  $('#fleet').innerHTML = VANS.map((v) => {
    const act = activeOn(v, list);
    const out = act.filter((o) => status(o).stage === 3);
    const p = out.length ? out.reduce((s, o) => s + status(o).progress, 0) / out.length : 0;
    const state = out.length ? 'On route' : act.length ? 'Loading at warehouse' : 'Ready at warehouse';
    const load = act.length
      ? act.map((o) => `${esc(o.id)} (${esc(o.shop)}, ETA ${status(o).eta} min)`).join(' · ')
      : 'No orders on board';
    return `<article class="van-card"><div class="van-top"><b>${v}</b><span class="pill">${state}</span></div>
      <div class="lane"><span class="home">Warehouse</span><span class="dest">Retailers</span>
      <svg viewBox="0 0 120 64" style="left:${(p * 88 + 6).toFixed(1)}%"><use href="#van"/></svg></div>
      <p class="load"><b>Load:</b> ${load}</p></article>`;
  }).join('');
}
function orderText(o) {
  return 'APV order ' + o.id + '\nShop: ' + o.shop + '\nPhone: ' + o.phone + '\nArea: ' + o.area + '\n' +
    o.items.map((i) => '- ' + i.name + ' x ' + i.qty).join('\n') + (o.note ? '\nNote: ' + o.note : '');
}
function renderTracker() {
  const box = $('#tracker');
  const list = getOrders();
  const o = list.find((x) => x.id.toLowerCase() === String(tracked || '').toLowerCase());
  if (!o) {
    box.innerHTML = tracked
      ? '<p>No order found with that ID. Check the ID and try again.</p>'
      : '<div class="empty-track"><svg viewBox="0 0 120 64" aria-hidden="true"><use href="#van"/></svg><h4>No order selected</h4><p>Place an order, then track its vehicle and delivery estimate here.</p></div>';
    return;
  }
  const s = status(o);
  box.innerHTML = `<h4>${esc(o.id)} · ${esc(o.shop)}</h4>
    <p class="eta">${s.stage === 4 ? 'Delivered' : 'ETA ' + s.eta + ' min'}</p>
    <p>Loaded on: <b style="color:var(--fg)">${esc(o.van)}</b></p>
    <div class="bar" role="progressbar" aria-valuenow="${Math.round(s.progress * 100)}" aria-valuemin="0" aria-valuemax="100"><i style="width:${s.progress * 100}%"></i></div>
    <ol class="stages">${STAGES.map((n, i) => `<li class="${i < s.stage || s.stage === 4 ? 'done' : i === s.stage ? 'now' : ''}">${n}</li>`).join('')}</ol>
    <p style="font-size:.84rem">Items: ${o.items.map((i) => esc(i.name) + ' × ' + i.qty).join(', ')}</p>
    <p style="font-size:.84rem;margin-top:12px">Send this order to APV so our team can confirm and pack it:</p>
    <div class="send">
      <a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/917398184665?text=${encodeURIComponent(orderText(o))}">Send on WhatsApp</a>
      <a class="btn ghost" href="mailto:Apv.Distributors@gmail.com?subject=${encodeURIComponent('Order ' + o.id)}&body=${encodeURIComponent(orderText(o))}">Send by email</a>
    </div>`;
}
function renderChips() {
  $('#myOrders').innerHTML = getOrders().slice(-5).reverse()
    .map((o) => `<button class="chip" type="button" data-track="${esc(o.id)}">${esc(o.id)}</button>`).join('');
}
function renderAll() { renderFleet(); renderTracker(); renderChips(); }

/* ---------- Setup ---------- */
const io = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('in');
    e.target.querySelectorAll('[data-n]').forEach((c) => {
      const t = +c.dataset.n, suffix = c.dataset.s || '';
      let i = 0;
      const id = setInterval(() => { i += Math.max(1, Math.ceil(t / 40)); if (i >= t) { i = t; clearInterval(id); } c.textContent = i + (i === t ? suffix : ''); }, 30);
    });
    io.unobserve(e.target);
  });
}, { threshold: 0.15 });

document.addEventListener('DOMContentLoaded', () => {
  const existing = getOrders();
  tracked = existing.length ? existing[existing.length - 1].id : null;
  renderFilters();
  renderCatalog(); renderPod(); renderAll();
  const m = $('#marq'); m.innerHTML += m.innerHTML;
  $$('.reveal').forEach((el) => io.observe(el));

  /* delegated events */
  $('#catalog').addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    const n = PRODUCTS[+b.dataset.add].name;
    cart[n] = (cart[n] || 0) + 1;
    renderPod(); toast(n + ' added to cargo');
  });
  $('#podItems').addEventListener('click', (e) => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
    if (inc) cart[inc.dataset.inc]++;
    if (dec && --cart[dec.dataset.dec] <= 0) delete cart[dec.dataset.dec];
    if (inc || dec) renderPod();
  });
  $('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    filter = b.dataset.filter; renderFilters(); renderCatalog();
  });
  $('#myOrders').addEventListener('click', (e) => {
    const b = e.target.closest('[data-track]');
    if (!b) return;
    tracked = b.dataset.track; $('#trackId').value = tracked; renderTracker();
  });
  $('#faqList').addEventListener('click', (e) => {
    const btn = e.target.closest('button');
    if (!btn) return;
    const q = btn.closest('.q'), a = q.querySelector('.a'), wasOpen = q.classList.contains('open');
    $$('.q.open').forEach((o) => { o.classList.remove('open'); o.querySelector('.a').style.maxHeight = 0; o.querySelector('button').setAttribute('aria-expanded', 'false'); });
    if (!wasOpen) { q.classList.add('open'); a.style.maxHeight = a.scrollHeight + 'px'; btn.setAttribute('aria-expanded', 'true'); }
  });
  $('#trackForm').addEventListener('submit', (e) => {
    e.preventDefault();
    tracked = $('#trackId').value.trim();
    renderTracker();
  });
  $('#orderForm').addEventListener('submit', placeOrder);
  $('#podOpen').addEventListener('click', () => openPod(true));
  $('#podClose').addEventListener('click', () => openPod(false));
  $('#overlay').addEventListener('click', () => openPod(false));

  const burger = $('#burger'), links = $('#links');
  burger.addEventListener('click', () => { const o = links.classList.toggle('show'); burger.setAttribute('aria-expanded', String(o)); });
  links.addEventListener('click', () => links.classList.remove('show'));

  const top = $('#toTop');
  top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('scroll', () => {
    top.classList.toggle('show', window.scrollY > 600);
    let cur = '';
    $$('main section[id]').forEach((s) => { if (s.getBoundingClientRect().top < 140) cur = s.id; });
    $$('.links a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + cur));
  }, { passive: true });

  /* hero ETA countdown + respect reduced motion */
  let heroEta = 12;
  const heroEl = $('#heroEta');
  setInterval(() => { heroEta = heroEta <= 1 ? 12 : heroEta - 1; if (heroEl) heroEl.textContent = heroEta; }, 1000);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const svg = document.querySelector('.map-card svg');
    if (svg && svg.pauseAnimations) svg.pauseAnimations();
  }

  setInterval(renderAll, 1000); /* refresh estimates (1 second of page time = 1 minute of delivery estimate) */
});
