const tg = window.Telegram?.WebApp;
if (tg) {
  tg.ready();
  tg.expand();
}

const state = {
  store: null,
  categories: [],
  products: [],
  activeCategory: 'all',
  searchQuery: '',
  cart: JSON.parse(localStorage.getItem('sensor_cart') || '{}')
};

const els = {
  categoryChips: document.getElementById('categoryChips'),
  productGrid: document.getElementById('productGrid'),
  productCount: document.getElementById('productCount'),
  catalogTitle: document.getElementById('catalogTitle'),
  emptyState: document.getElementById('emptyState'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  resetFiltersBtn: document.getElementById('resetFiltersBtn'),
  bottomCartBar: document.getElementById('bottomCartBar'),
  cartBarCount: document.getElementById('cartBarCount'),
  cartBarTotal: document.getElementById('cartBarTotal'),
  openCartBtn: document.getElementById('openCartBtn'),
  productModal: document.getElementById('productModal'),
  productModalBody: document.getElementById('productModalBody'),
  closeProductModal: document.getElementById('closeProductModal'),
  cartModal: document.getElementById('cartModal'),
  cartModalBody: document.getElementById('cartModalBody'),
  closeCartModal: document.getElementById('closeCartModal')
};

function formatPrice(num) {
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
}

function saveCart() {
  localStorage.setItem('sensor_cart', JSON.stringify(state.cart));
  updateCartBar();
}

function haptic(type = 'light') {
  try { tg?.HapticFeedback?.impactOccurred(type); } catch {}
}

async function init() {
  const [storeRes, prodRes] = await Promise.all([
    fetch('/api/store').then((r) => r.json()),
    fetch('/api/products').then((r) => r.json())
  ]);
  state.store = storeRes.store;
  state.categories = storeRes.categories;
  state.products = prodRes.products;
  renderCategories();
  renderProducts();
  updateCartBar();
  bindEvents();
}

function renderCategories() {
  els.categoryChips.innerHTML = state.categories
    .map((cat) => `<button class="chip ${state.activeCategory === cat.id ? 'active' : ''}" data-cat="${cat.id}">${cat.icon} ${cat.name}</button>`)
    .join('');
}

function getFilteredProducts() {
  const q = state.searchQuery.trim().toLowerCase();
  return state.products.filter((p) => {
    const matchCat = state.activeCategory === 'all' || p.category === state.activeCategory;
    const matchSearch = !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q) || p.age.toLowerCase().includes(q);
    return matchCat && matchSearch;
  });
}

function renderProducts() {
  const items = getFilteredProducts();
  const activeCatObj = state.categories.find((c) => c.id === state.activeCategory);
  els.catalogTitle.textContent = state.activeCategory === 'all' ? "Barcha o'yinchoqlar" : activeCatObj?.name || "O'yinchoqlar";
  els.productCount.textContent = `${items.length} ta`;

  if (items.length === 0) {
    els.productGrid.innerHTML = '';
    els.emptyState.classList.remove('hidden');
    return;
  }

  els.emptyState.classList.add('hidden');
  els.productGrid.innerHTML = items.map((p) => {
    const qty = state.cart[p.id] || 0;
    return `
      <article class="product-card" data-product-id="${p.id}">
        <div class="product-thumb" style="background: ${p.bgGradient}">
          <span class="product-badge">${p.badge}</span>
          ${p.image ? `<img src="${p.image}" alt="${p.title}" loading="lazy" />` : `<span class="product-emoji">${p.emoji}</span>`}
          <span class="product-age">${p.age}</span>
        </div>
        <div class="product-body">
          <h4 class="product-title">${p.title}</h4>
          <div class="product-meta">⭐ ${p.rating} (${p.reviews}) • ${p.orders} buyurtma</div>
          <div class="product-prices">
            ${p.oldPrice ? `<span class="old-price">${formatPrice(p.oldPrice)}</span>` : ''}
            <span class="current-price">${formatPrice(p.price)}</span>
          </div>
          <div class="product-actions" onclick="event.stopPropagation()">
            ${qty > 0
              ? `<div class="qty-stepper"><button data-dec="${p.id}">−</button><span>${qty}</span><button data-inc="${p.id}">+</button></div>`
              : `<button class="add-btn" data-add="${p.id}">+ Savatga</button>`}
          </div>
        </div>
      </article>`;
  }).join('');
}

function updateCartBar() {
  let count = 0;
  let total = 0;
  for (const [idStr, qty] of Object.entries(state.cart)) {
    const p = state.products.find((item) => item.id === Number(idStr));
    if (p && qty > 0) { count += qty; total += p.price * qty; }
  }
  els.cartBarCount.textContent = count;
  els.cartBarTotal.textContent = formatPrice(total);
  els.bottomCartBar.classList.toggle('hidden', count === 0);
}

function changeQty(productId, delta) {
  const next = (state.cart[productId] || 0) + delta;
  if (next <= 0) delete state.cart[productId];
  else state.cart[productId] = next;
  haptic('light');
  saveCart();
  renderProducts();
}

function openProductDetail(productId) {
  const p = state.products.find((item) => item.id === productId);
  if (!p) return;
  const qty = state.cart[p.id] || 0;
  els.productModalBody.innerHTML = `
    <div class="detail-hero" style="background: ${p.bgGradient}">
      ${p.image ? `<img src="${p.image}" alt="${p.title}" />` : p.emoji}
    </div>
    <h3 class="detail-title">${p.title}</h3>
    <div class="store-stats">
      <span>⭐ <strong>${p.rating}</strong> (${p.reviews} sharh)</span>
      <span>•</span><span>👶 ${p.age}</span>
      <span>•</span><span>📦 ${p.orders} buyurtma</span>
    </div>
    <p class="detail-desc">${p.description}</p>
    <div class="product-prices" style="margin-bottom: 14px;">
      ${p.oldPrice ? `<span class="old-price">${formatPrice(p.oldPrice)}</span>` : ''}
      <span class="current-price" style="font-size: 20px;">${formatPrice(p.price)}</span>
    </div>
    <div class="detail-footer">
      <a href="${p.uzumUrl}" target="_blank" rel="noopener" class="secondary-btn" style="text-decoration:none;">Uzum'da ↗</a>
      <button id="modalAddBtn" class="primary-btn">${qty > 0 ? `Savatda: ${qty} ta (+1 qo'shish)` : "Savatga qo'shish"}</button>
    </div>`;
  document.getElementById('modalAddBtn').onclick = () => { changeQty(p.id, 1); openProductDetail(p.id); };
  els.productModal.classList.remove('hidden');
}

function openCartModal() {
  const cartEntries = Object.entries(state.cart)
    .map(([id, qty]) => ({ product: state.products.find((p) => p.id === Number(id)), quantity: qty }))
    .filter((e) => e.product && e.quantity > 0);

  if (cartEntries.length === 0) {
    els.cartModalBody.innerHTML = `<div class="empty-state"><div class="empty-emoji">🛒</div><p>Savatingiz hozircha bo'sh</p></div>`;
    els.cartModal.classList.remove('hidden');
    return;
  }

  const total = cartEntries.reduce((sum, e) => sum + e.product.price * e.quantity, 0);
  const tgUser = tg?.initDataUnsafe?.user;
  const defaultName = tgUser ? [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ') : '';

  els.cartModalBody.innerHTML = `
    <h3 style="margin: 0 0 10px;">🛒 Savat</h3>
    <div>
      ${cartEntries.map(({ product, quantity }) => `
        <div class="cart-item-row">
          <div class="cart-item-icon" style="background:${product.bgGradient}">
            ${product.image ? `<img src="${product.image}" alt="${product.title}" />` : product.emoji}
          </div>
          <div class="cart-item-info">
            <h4>${product.title}</h4>
            <span>${formatPrice(product.price)} × ${quantity} = <strong>${formatPrice(product.price * quantity)}</strong></span>
          </div>
          <div class="qty-stepper" style="min-width: 86px;">
            <button data-cart-dec="${product.id}">−</button>
            <span>${quantity}</span>
            <button data-cart-inc="${product.id}">+</button>
          </div>
        </div>`).join('')}
    </div>
    <form id="checkoutForm" class="checkout-form">
      <div class="form-group"><label for="customerName">Ismingiz</label><input id="customerName" type="text" required placeholder="Masalan: Dilnoza" value="${defaultName}" /></div>
      <div class="form-group"><label for="customerPhone">Telefon raqamingiz</label><input id="customerPhone" type="tel" required placeholder="+998 90 123 45 67" /></div>
      <div class="form-group"><label for="deliveryMethod">Yetkazib berish usuli</label><select id="deliveryMethod"><option value="Toshkent bo'ylab kuryer">Toshkent bo'ylab kuryer</option><option value="O'zbekiston bo'ylab pochta">O'zbekiston bo'ylab pochta</option><option value="Uzum Market punktidan olish">Uzum Market punktidan olish</option></select></div>
      <div class="form-group"><label for="customerAddress">Manzil (ixtiyoriy)</label><input id="customerAddress" type="text" placeholder="Tuman, ko'cha, uy..." /></div>
      <button type="submit" id="submitOrderBtn" class="primary-btn" style="width:100%; padding:13px; margin-top:4px;">Buyurtma berish • ${formatPrice(total)}</button>
    </form>`;

  els.cartModalBody.querySelectorAll('[data-cart-dec]').forEach((btn) => { btn.onclick = () => { changeQty(Number(btn.dataset.cartDec), -1); openCartModal(); }; });
  els.cartModalBody.querySelectorAll('[data-cart-inc]').forEach((btn) => { btn.onclick = () => { changeQty(Number(btn.dataset.cartInc), 1); openCartModal(); }; });

  document.getElementById('checkoutForm').onsubmit = async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submitOrderBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Yuborilmoqda...';
    const payload = {
      customerName: document.getElementById('customerName').value,
      phone: document.getElementById('customerPhone').value,
      deliveryMethod: document.getElementById('deliveryMethod').value,
      address: document.getElementById('customerAddress').value,
      items: cartEntries.map((entry) => ({ id: entry.product.id, quantity: entry.quantity })),
      telegramUserId: tgUser?.id || null,
      telegramUsername: tgUser?.username || null
    };
    try {
      const res = await fetch('/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Xatolik yuz berdi');
      state.cart = {};
      saveCart();
      renderProducts();
      haptic('medium');
      els.cartModalBody.innerHTML = `<div class="order-success"><div class="success-icon">🎉</div><h3 style="margin:0 0 6px;">Buyurtmangiz qabul qilindi!</h3><p style="color:var(--text-muted); font-size:14px;">Buyurtma raqami: <strong>#${data.order.id}</strong><br />Jami summa: <strong>${formatPrice(data.order.total)}</strong><br /><br />Tez orada menejerimiz siz bilan bog'lanadi!</p><button id="doneOrderBtn" class="primary-btn" style="width:100%; padding:12px;">Do'konga qaytish</button></div>`;
      document.getElementById('doneOrderBtn').onclick = () => els.cartModal.classList.add('hidden');
    } catch (err) {
      alert(err.message);
      submitBtn.disabled = false;
      submitBtn.textContent = `Buyurtma berish • ${formatPrice(total)}`;
    }
  };
  els.cartModal.classList.remove('hidden');
}

function bindEvents() {
  els.categoryChips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    state.activeCategory = btn.dataset.cat;
    haptic('light');
    renderCategories();
    renderProducts();
  });
  els.searchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    els.clearSearchBtn.classList.toggle('hidden', !state.searchQuery);
    renderProducts();
  });
  els.clearSearchBtn.addEventListener('click', () => {
    state.searchQuery = '';
    els.searchInput.value = '';
    els.clearSearchBtn.classList.add('hidden');
    renderProducts();
  });
  els.resetFiltersBtn.addEventListener('click', () => {
    state.activeCategory = 'all';
    state.searchQuery = '';
    els.searchInput.value = '';
    els.clearSearchBtn.classList.add('hidden');
    renderCategories();
    renderProducts();
  });
  els.productGrid.addEventListener('click', (e) => {
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) { changeQty(Number(addBtn.dataset.add), 1); return; }
    const incBtn = e.target.closest('[data-inc]');
    if (incBtn) { changeQty(Number(incBtn.dataset.inc), 1); return; }
    const decBtn = e.target.closest('[data-dec]');
    if (decBtn) { changeQty(Number(decBtn.dataset.dec), -1); return; }
    const card = e.target.closest('[data-product-id]');
    if (card) openProductDetail(Number(card.dataset.productId));
  });
  els.openCartBtn.addEventListener('click', openCartModal);
  els.closeProductModal.addEventListener('click', () => els.productModal.classList.add('hidden'));
  els.closeCartModal.addEventListener('click', () => els.cartModal.classList.add('hidden'));
  els.productModal.addEventListener('click', (e) => { if (e.target === els.productModal) els.productModal.classList.add('hidden'); });
  els.cartModal.addEventListener('click', (e) => { if (e.target === els.cartModal) els.cartModal.classList.add('hidden'); });
}

init();
