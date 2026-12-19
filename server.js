require('dotenv').config();
const express = require('express');
const fs = require('fs');
const path = require('path');
const storeData = require('./data/store.json');
const { createBot } = require('./bot');

const PORT = Number(process.env.PORT) || 3000;
const BOT_TOKEN = (process.env.BOT_TOKEN || '').trim();
const ADMIN_CHAT_ID = (process.env.ADMIN_CHAT_ID || '').trim();
const WEBAPP_URL = (process.env.WEBAPP_URL || `http://localhost:${PORT}`).trim();

const ORDERS_FILE = path.join(__dirname, 'data', 'orders.json');

function readOrders() {
  try {
    if (!fs.existsSync(ORDERS_FILE)) return [];
    const raw = fs.readFileSync(ORDERS_FILE, 'utf8');
    return JSON.parse(raw || '[]');
  } catch {
    return [];
  }
}

function writeOrders(orders) {
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2), 'utf8');
}

async function ensureImages() {
  const uzumDir = path.join(__dirname, 'public', 'images', 'uzum');
  fs.mkdirSync(uzumDir, { recursive: true });
  const bannerPath = path.join(__dirname, 'public', 'images', 'store-banner.jpg');
  if (!fs.existsSync(bannerPath) && storeData.store.bannerUrl) {
    try {
      const r = await fetch(storeData.store.bannerUrl, { headers: { 'User-Agent': 'Mozilla/5.0' } });
      if (r.ok) fs.writeFileSync(bannerPath, Buffer.from(await r.arrayBuffer()));
    } catch {}
  }
  for (const p of storeData.products) {
    if (!p.image || !p.remoteImage) continue;
    const localPath = path.join(__dirname, 'public', p.image.replace(/^\/+/, ''));
    if (!fs.existsSync(localPath)) {
      try {
        const r = await fetch(p.remoteImage, { headers: { 'User-Agent': 'Mozilla/5.0' } });
        if (r.ok) fs.writeFileSync(localPath, Buffer.from(await r.arrayBuffer()));
      } catch {}
    }
  }
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const botController = createBot({
  token: BOT_TOKEN,
  webAppUrl: WEBAPP_URL,
  adminChatId: ADMIN_CHAT_ID
});

app.get('/health', (req, res) => {
  res.json({ ok: true, service: 'sensor-oyinchoqlar-mini-bot' });
});

app.get('/api/store', (req, res) => {
  res.json({
    store: storeData.store,
    categories: storeData.categories
  });
});

app.get('/api/products', (req, res) => {
  const { category = 'all', q = '' } = req.query;
  const search = String(q).trim().toLowerCase();

  let items = storeData.products;
  if (category && category !== 'all') {
    items = items.filter((p) => p.category === category);
  }
  if (search) {
    items = items.filter(
      (p) =>
        p.title.toLowerCase().includes(search) ||
        p.description.toLowerCase().includes(search) ||
        p.age.toLowerCase().includes(search)
    );
  }

  res.json({ products: items });
});

app.get('/api/orders', (req, res) => {
  const orders = readOrders();
  res.json({ orders: orders.slice(-20).reverse() });
});

app.post('/api/orders', async (req, res) => {
  const { customerName, phone, address, deliveryMethod, items, telegramUserId, telegramUsername } = req.body || {};

  if (!customerName || !String(customerName).trim()) {
    return res.status(400).json({ error: "Ismingizni kiriting" });
  }
  if (!phone || !String(phone).trim()) {
    return res.status(400).json({ error: "Telefon raqamingizni kiriting" });
  }
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: "Savat bo'sh" });
  }

  const productMap = new Map(storeData.products.map((p) => [p.id, p]));
  const normalizedItems = [];
  let total = 0;

  for (const entry of items) {
    const product = productMap.get(Number(entry.id));
    const qty = Math.max(1, Math.min(99, Number(entry.quantity) || 1));
    if (!product) continue;
    normalizedItems.push({
      id: product.id,
      title: product.title,
      price: product.price,
      quantity: qty
    });
    total += product.price * qty;
  }

  if (normalizedItems.length === 0) {
    return res.status(400).json({ error: "Yaroqli mahsulotlar topilmadi" });
  }

  const orders = readOrders();
  const order = {
    id: 1000 + orders.length + 1,
    customerName: String(customerName).trim(),
    phone: String(phone).trim(),
    address: address ? String(address).trim() : '',
    deliveryMethod: deliveryMethod || 'Kuryer orqali',
    items: normalizedItems,
    total,
    telegramUserId: telegramUserId || null,
    telegramUsername: telegramUsername || null,
    status: 'new',
    createdAt: new Date().toISOString()
  };

  orders.push(order);
  writeOrders(orders);

  if (botController) {
    await botController.notifyOrder(order);
  }

  res.status(201).json({ order });
});

app.listen(PORT, async () => {
  console.log(`🌐 SENSOR o'yinchoqlar Mini App serveri ishga tushdi: http://localhost:${PORT}`);
  await ensureImages();
  if (botController) {
    botController.start();
  } else {
    console.log("ℹ️ BOT_TOKEN kiritilmagan — server Demo (WebApp) rejimida ishlamoqda.");
  }
});
