const { Bot, InlineKeyboard, Keyboard, InputFile } = require('grammy');
const fs = require('fs');
const path = require('path');
const storeData = require('./data/store.json');

const ORDERS_FILE = path.join(__dirname, 'data', 'orders.json');

function formatPrice(num) {
  return String(num).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + " so'm";
}

function readOrders() {
  try {
    if (!fs.existsSync(ORDERS_FILE)) return [];
    return JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8') || '[]');
  } catch {
    return [];
  }
}

function saveOrderToFile(order) {
  const orders = readOrders();
  orders.push(order);
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2), 'utf8');
  return order;
}

function getLocalImagePath(relPath) {
  if (!relPath) return null;
  const full = path.join(__dirname, 'public', relPath.replace(/^\/+/, ''));
  return fs.existsSync(full) ? full : null;
}

function formatOrderMessage(order) {
  const lines = [
    `🆔 Buyurtma: <b>#${order.id || 'Yangi'}</b>`,
    `👤 Mijoz: <b>${order.customerName}</b>`,
    `📱 Telefon: <b>${order.phone}</b>`,
    `🚚 Yetkazish: ${order.deliveryMethod || 'Kuryer orqali'}`,
    order.address ? `📍 Manzil: ${order.address}` : null,
    '',
    '🛒 <b>Mahsulotlar:</b>',
    ...(order.items || []).map(
      (item, idx) =>
        `${idx + 1}. ${item.title} × ${item.quantity} = <b>${formatPrice(item.price * item.quantity)}</b>`
    ),
    '',
    `💰 Jami: <b>${formatPrice(order.total)}</b>`
  ].filter((line) => line !== null);

  return lines.join('\n');
}

function createBot({ token, webAppUrl, adminChatId }) {
  if (!token) return null;

  const bot = new Bot(token);
  const { store, categories, products } = storeData;
  const isHttps = typeof webAppUrl === 'string' && webAppUrl.startsWith('https://');

  const sessions = new Map();
  function getSession(userId) {
    if (!sessions.has(userId)) {
      sessions.set(userId, { cart: {}, step: null, draft: {} });
    }
    return sessions.get(userId);
  }

  function mainReplyKeyboard() {
    return new Keyboard()
      .text('🛍 Katalog').text('🛒 Savat').row()
      .text('📦 Buyurtmalarim').text("ℹ️ Do'kon haqida")
      .resized();
  }

  function categoriesInlineKeyboard() {
    const kb = new InlineKeyboard();
    categories.forEach((cat, idx) => {
      kb.text(`${cat.icon} ${cat.name}`, `cat:${cat.id}:0`);
      if (idx % 2 === 1) kb.row();
    });
    if (categories.length % 2 === 1) kb.row();
    if (isHttps) {
      kb.webApp("🌐 Mini App'da ochish", webAppUrl).row();
    }
    kb.url("🟣 Uzum Marketda ko'rish", store.uzumUrl);
    return kb;
  }

  function getProductsByCategory(catId) {
    if (!catId || catId === 'all') return products;
    return products.filter((p) => p.category === catId);
  }

  function productCaption(p) {
    const discount = p.oldPrice ? `<s>${formatPrice(p.oldPrice)}</s> → ` : '';
    return [
      `<b>${p.title}</b>`,
      '',
      `🏷 <b>${p.badge}</b> | 👶 Yosh: <b>${p.age}</b>`,
      `⭐ ${p.rating} (${p.reviews} sharh) • 📦 ${p.orders} buyurtma`,
      '',
      `💰 Narxi: ${discount}<b>${formatPrice(p.price)}</b>`,
      '',
      p.description
    ].join('\n');
  }

  function productKeyboard(p, catId, index, total, userId) {
    const sess = getSession(userId);
    const qty = sess.cart[p.id] || 0;
    const prevIdx = (index - 1 + total) % total;
    const nextIdx = (index + 1) % total;

    const kb = new InlineKeyboard();
    if (qty > 0) {
      kb.text('➖', `cart:dec:${p.id}:${catId}:${index}`)
        .text(`🛒 Savatda: ${qty} ta`, 'cart:view')
        .text('➕', `cart:inc:${p.id}:${catId}:${index}`)
        .row();
    } else {
      kb.text("➕ Savatga qo'shish", `cart:inc:${p.id}:${catId}:${index}`).row();
    }

    if (total > 1) {
      kb.text('⬅️ Oldingi', `cat:${catId}:${prevIdx}`)
        .text(`${index + 1} / ${total}`, 'noop')
        .text('Keyingi ➡️', `cat:${catId}:${nextIdx}`)
        .row();
    }

    kb.text('🛒 Savatga o‘tish', 'cart:view')
      .text('📂 Kategoriyalar', 'cats:list')
      .row();
    kb.url("🟣 Uzum'da ko'rish", p.uzumUrl);
    return kb;
  }

  async function sendWelcome(ctx) {
    const firstName = ctx.from?.first_name || 'Mehmon';
    const caption = [
      `Assalomu alaykum, <b>${firstName}</b>! 👋`,
      '',
      `🧸 <b>${store.name}</b> rasmiy sotuv botiga xush kelibsiz!`,
      `✨ <i>"${store.slogan}"</i>`,
      '',
      `⭐ Reyting: <b>${store.rating}</b> (${store.reviews.toLocaleString('ru-RU')} sharh)`,
      `📦 Buyurtmalar: <b>${store.orders.toLocaleString('ru-RU')}+</b>`,
      '',
      "👇 Pastdagi tugmalardan foydalanib rasmli katalogni ko'ring va buyurtma bering:"
    ].join('\n');

    const bannerPath = getLocalImagePath('/images/store-banner.jpg');
    if (bannerPath) {
      await ctx.replyWithPhoto(new InputFile(bannerPath), {
        caption,
        parse_mode: 'HTML',
        reply_markup: mainReplyKeyboard()
      });
    } else {
      await ctx.reply(caption, {
        parse_mode: 'HTML',
        reply_markup: mainReplyKeyboard()
      });
    }

    await ctx.reply('📂 Kategoriyani tanlang:', {
      reply_markup: categoriesInlineKeyboard()
    });
  }

  async function showCart(ctx, edit = false) {
    const sess = getSession(ctx.from.id);
    const entries = Object.entries(sess.cart)
      .map(([id, qty]) => ({
        product: products.find((p) => p.id === Number(id)),
        quantity: qty
      }))
      .filter((e) => e.product && e.quantity > 0);

    if (entries.length === 0) {
      const kb = new InlineKeyboard().text('🛍 Katalogga o‘tish', 'cats:list');
      const msg = "🛒 Savatingiz hozircha bo'sh.\n\nMahsulot tanlash uchun katalogni oching:";
      if (edit) {
        return ctx.editMessageText(msg, { reply_markup: kb }).catch(() => ctx.reply(msg, { reply_markup: kb }));
      }
      return ctx.reply(msg, { reply_markup: kb });
    }

    let total = 0;
    const lines = ['🛒 <b>Sizning savatingiz:</b>', ''];
    const kb = new InlineKeyboard();

    entries.forEach(({ product, quantity }, i) => {
      const sum = product.price * quantity;
      total += sum;
      lines.push(`${i + 1}. <b>${product.title}</b>`);
      lines.push(`   ${formatPrice(product.price)} × ${quantity} = <b>${formatPrice(sum)}</b>`);
      kb.text(`➖ ${product.emoji}`, `cartpage:dec:${product.id}`)
        .text(`${quantity} ta`, 'noop')
        .text(`➕ ${product.emoji}`, `cartpage:inc:${product.id}`)
        .row();
    });

    lines.push('', `💰 <b>Jami: ${formatPrice(total)}</b>`);

    kb.text('✅ Buyurtma berish', 'checkout:start')
      .text('🗑 Tozalash', 'cart:clear')
      .row();
    kb.text("🛍 Yana qo'shish", 'cats:list');

    const text = lines.join('\n');
    if (edit) {
      return ctx.editMessageText(text, { parse_mode: 'HTML', reply_markup: kb }).catch(() =>
        ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb })
      );
    }
    return ctx.reply(text, { parse_mode: 'HTML', reply_markup: kb });
  }

  async function finalizeOrder(ctx, sess) {
    const entries = Object.entries(sess.cart)
      .map(([id, qty]) => {
        const p = products.find((item) => item.id === Number(id));
        return p && qty > 0 ? { id: p.id, title: p.title, price: p.price, quantity: qty } : null;
      })
      .filter(Boolean);

    if (entries.length === 0) {
      sess.step = null;
      return ctx.reply("Savatingiz bo'shab qolgan.", { reply_markup: mainReplyKeyboard() });
    }

    const total = entries.reduce((s, item) => s + item.price * item.quantity, 0);
    const existing = readOrders();
    const order = saveOrderToFile({
      id: 1000 + existing.length + 1,
      customerName: sess.draft.customerName,
      phone: sess.draft.phone,
      deliveryMethod: sess.draft.deliveryMethod || "Toshkent bo'ylab kuryer",
      address: sess.draft.address || '',
      items: entries,
      total,
      telegramUserId: ctx.from.id,
      telegramUsername: ctx.from.username || null,
      status: 'new',
      createdAt: new Date().toISOString()
    });

    sess.cart = {};
    sess.step = null;
    sess.draft = {};

    const summary = formatOrderMessage(order);
    await ctx.reply(
      `🎉 <b>Buyurtmangiz qabul qilindi!</b>\n\n${summary}\n\nTez orada menejerimiz siz bilan bog‘lanadi!`,
      { parse_mode: 'HTML', reply_markup: mainReplyKeyboard() }
    );

    if (adminChatId) {
      try {
        await bot.api.sendMessage(
          adminChatId,
          `🆕 <b>Yangi buyurtma #${order.id}!</b>\n\n${summary}`,
          { parse_mode: 'HTML' }
        );
      } catch (err) {
        console.warn('Admin notify failed:', err.message);
      }
    }
  }

  bot.command('start', async (ctx) => {
    const sess = getSession(ctx.from.id);
    sess.step = null;
    await sendWelcome(ctx);
  });

  bot.command('catalog', async (ctx) => {
    await ctx.reply('📂 Kategoriyani tanlang:', {
      reply_markup: categoriesInlineKeyboard()
    });
  });

  bot.command('cart', async (ctx) => {
    await showCart(ctx, false);
  });

  bot.hears('🛍 Katalog', async (ctx) => {
    await ctx.reply('📂 Kategoriyani tanlang:', {
      reply_markup: categoriesInlineKeyboard()
    });
  });

  bot.hears('🛒 Savat', async (ctx) => {
    await showCart(ctx, false);
  });

  bot.hears('📦 Buyurtmalarim', async (ctx) => {
    const myOrders = readOrders()
      .filter((o) => Number(o.telegramUserId) === ctx.from.id)
      .slice(-5)
      .reverse();

    if (myOrders.length === 0) {
      return ctx.reply("Sizda hali buyurtmalar yo'q. 🛍 Katalogdan mahsulot tanlab ko'ring!");
    }

    const text = myOrders
      .map(
        (o) =>
          `🆔 <b>#${o.id}</b> — <b>${formatPrice(o.total)}</b>\n📦 ${o.items.map((i) => `${i.title} (${i.quantity})`).join(', ')}`
      )
      .join('\n\n');

    await ctx.reply(`📦 <b>Oxirgi buyurtmalaringiz:</b>\n\n${text}`, { parse_mode: 'HTML' });
  });

  bot.hears("ℹ️ Do'kon haqida", async (ctx) => {
    await ctx.reply(
      [
        `🏪 <b>${store.name}</b>`,
        `💬 Shior: <i>${store.slogan}</i>`,
        `📅 Uzum Marketda: ${store.since}`,
        `⭐ Reyting: ${store.rating} (${store.reviews} sharh)`,
        `📦 Buyurtmalar: ${store.orders}+`,
        `🏢 Sotuvchi: ${store.legalName}`,
        '',
        `🔗 <a href="${store.uzumUrl}">Uzum Marketdagi sahifa</a>`
      ].join('\n'),
      { parse_mode: 'HTML', disable_web_page_preview: true }
    );
  });

  bot.callbackQuery('noop', (ctx) => ctx.answerCallbackQuery());

  bot.callbackQuery('cats:list', async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply('📂 Kategoriyani tanlang:', {
      reply_markup: categoriesInlineKeyboard()
    });
  });

  bot.callbackQuery(/^cat:([^:]+):(\d+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const catId = ctx.match[1];
    const index = Number(ctx.match[2]);
    const list = getProductsByCategory(catId);
    if (list.length === 0) {
      return ctx.reply("Bu kategoriyada hozircha mahsulot yo'q.");
    }
    const safeIdx = Math.max(0, Math.min(list.length - 1, index));
    const product = list[safeIdx];
    const imgPath = getLocalImagePath(product.image);
    const caption = productCaption(product);
    const kb = productKeyboard(product, catId, safeIdx, list.length, ctx.from.id);

    if (ctx.callbackQuery.message?.photo && imgPath) {
      try {
        await ctx.editMessageMedia(
          {
            type: 'photo',
            media: new InputFile(imgPath),
            caption,
            parse_mode: 'HTML'
          },
          { reply_markup: kb }
        );
        return;
      } catch {}
    }

    if (imgPath) {
      await ctx.replyWithPhoto(new InputFile(imgPath), {
        caption,
        parse_mode: 'HTML',
        reply_markup: kb
      });
    } else {
      await ctx.reply(caption, { parse_mode: 'HTML', reply_markup: kb });
    }
  });

  bot.callbackQuery(/^cart:(inc|dec):(\d+):([^:]+):(\d+)$/, async (ctx) => {
    const action = ctx.match[1];
    const productId = Number(ctx.match[2]);
    const catId = ctx.match[3];
    const index = Number(ctx.match[4]);

    const sess = getSession(ctx.from.id);
    const next = (sess.cart[productId] || 0) + (action === 'inc' ? 1 : -1);
    if (next <= 0) delete sess.cart[productId];
    else sess.cart[productId] = next;

    await ctx.answerCallbackQuery({
      text: next > 0 ? `Savatda: ${next} ta` : 'Savatdan olib tashlandi'
    });

    const list = getProductsByCategory(catId);
    const product = list[index] || products.find((p) => p.id === productId);
    if (product) {
      await ctx.editMessageReplyMarkup({
        reply_markup: productKeyboard(product, catId, index, list.length, ctx.from.id)
      }).catch(() => {});
    }
  });

  bot.callbackQuery('cart:view', async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCart(ctx, false);
  });

  bot.callbackQuery(/^cartpage:(inc|dec):(\d+)$/, async (ctx) => {
    const action = ctx.match[1];
    const productId = Number(ctx.match[2]);
    const sess = getSession(ctx.from.id);
    const next = (sess.cart[productId] || 0) + (action === 'inc' ? 1 : -1);
    if (next <= 0) delete sess.cart[productId];
    else sess.cart[productId] = next;

    await ctx.answerCallbackQuery();
    await showCart(ctx, true);
  });

  bot.callbackQuery('cart:clear', async (ctx) => {
    const sess = getSession(ctx.from.id);
    sess.cart = {};
    await ctx.answerCallbackQuery({ text: 'Savat tozalandi' });
    await showCart(ctx, true);
  });

  bot.callbackQuery('checkout:start', async (ctx) => {
    await ctx.answerCallbackQuery();
    const sess = getSession(ctx.from.id);
    if (Object.keys(sess.cart).length === 0) {
      return ctx.reply("Savatingiz bo'sh.");
    }
    sess.step = 'ask_name';
    sess.draft = {};
    const defaultName = [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ');
    const kb = new Keyboard().text(defaultName || 'Mijoz').text('❌ Bekor qilish').resized();
    await ctx.reply('1/3. Ismingizni kiriting (yoki tugmani bosing):', { reply_markup: kb });
  });

  bot.callbackQuery(/^delivery:(.+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const sess = getSession(ctx.from.id);
    if (sess.step !== 'ask_delivery') return;
    sess.draft.deliveryMethod = ctx.match[1];
    await finalizeOrder(ctx, sess);
  });

  bot.on('message:contact', async (ctx) => {
    const sess = getSession(ctx.from.id);
    if (sess.step !== 'ask_phone') return;
    sess.draft.phone = ctx.message.contact.phone_number;
    sess.step = 'ask_delivery';

    const kb = new InlineKeyboard()
      .text("🚚 Toshkent bo'ylab kuryer", "delivery:Toshkent bo'ylab kuryer").row()
      .text("📮 O'zbekiston bo'ylab pochta", "delivery:O'zbekiston bo'ylab pochta").row()
      .text('🟣 Uzum Market punktidan olish', 'delivery:Uzum Market punktidan olish');

    await ctx.reply('3/3. Yetkazib berish usulini tanlang:', { reply_markup: kb });
  });

  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    const sess = getSession(ctx.from.id);

    if (text === '❌ Bekor qilish') {
      sess.step = null;
      sess.draft = {};
      return ctx.reply('Buyurtma bekor qilindi.', { reply_markup: mainReplyKeyboard() });
    }

    if (sess.step === 'ask_name') {
      sess.draft.customerName = text;
      sess.step = 'ask_phone';
      const kb = new Keyboard()
        .requestContact('📱 Telefon raqamni yuborish').row()
        .text('❌ Bekor qilish')
        .resized();
      return ctx.reply('2/3. Telefon raqamingizni yuboring (masalan: +998901234567):', {
        reply_markup: kb
      });
    }

    if (sess.step === 'ask_phone') {
      sess.draft.phone = text;
      sess.step = 'ask_delivery';
      const kb = new InlineKeyboard()
        .text("🚚 Toshkent bo'ylab kuryer", "delivery:Toshkent bo'ylab kuryer").row()
        .text("📮 O'zbekiston bo'ylab pochta", "delivery:O'zbekiston bo'ylab pochta").row()
        .text('🟣 Uzum Market punktidan olish', 'delivery:Uzum Market punktidan olish');
      return ctx.reply('3/3. Yetkazib berish usulini tanlang:', { reply_markup: kb });
    }
  });

  bot.on('message:web_app_data', async (ctx) => {
    try {
      const payload = JSON.parse(ctx.message.web_app_data.data);
      const summary = formatOrderMessage(payload);
      await ctx.reply(`✅ Buyurtmangiz qabul qilindi!\n\n${summary}`, { parse_mode: 'HTML' });
      if (adminChatId) {
        await bot.api.sendMessage(adminChatId, `🆕 <b>Yangi buyurtma (Mini App)!</b>\n\n${summary}`, {
          parse_mode: 'HTML'
        });
      }
    } catch (err) {
      console.error('web_app_data parse error:', err);
    }
  });

  bot.catch((err) => {
    console.error('Telegram bot error:', err.error || err);
  });

  return {
    bot,
    async start() {
      if (isHttps) {
        try {
          await bot.api.setChatMenuButton({
            menu_button: {
              type: 'web_app',
              text: "Do'kon",
              web_app: { url: webAppUrl }
            }
          });
        } catch (err) {
          console.warn('Could not set menu button:', err.message);
        }
      }
      bot.start({
        onStart: (botInfo) => {
          console.log(`🤖 Telegram bot ishga tushdi: @${botInfo.username}`);
        }
      });
    },
    async notifyOrder(order) {
      const text = formatOrderMessage(order);
      if (order.telegramUserId) {
        try {
          await bot.api.sendMessage(
            order.telegramUserId,
            `✅ <b>Buyurtmangiz qabul qilindi!</b>\n\n${text}`,
            { parse_mode: 'HTML' }
          );
        } catch (err) {
          console.warn('Could not notify customer via Telegram:', err.message);
        }
      }
      if (adminChatId) {
        try {
          await bot.api.sendMessage(
            adminChatId,
            `🆕 <b>Yangi buyurtma #${order.id}</b>\n\n${text}`,
            { parse_mode: 'HTML' }
          );
        } catch (err) {
          console.warn('Could not notify admin via Telegram:', err.message);
        }
      }
    }
  };
}

module.exports = { createBot };
