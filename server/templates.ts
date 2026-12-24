import type { ProjectStack } from './types.ts';

export interface StarterTemplate {
  id: string;
  titleAr: string;
  titleEn: string;
  descriptionAr: string;
  descriptionEn: string;
  stack: ProjectStack;
  slugBase: string;
  image: string;
  files: Record<string, string>;
}

export const STARTER_TEMPLATES: StarterTemplate[] = [
  {
    id: 'agency-landing',
    titleAr: 'موقع شركة تقنية متكامل',
    titleEn: 'Tech Agency Multi-Page Site',
    descriptionAr: 'صفحة رئيسية وخدمات ونموذج تواصل بتصميم متجاوب ودعم كامل للعربية RTL.',
    descriptionEn: 'Responsive homepage, services view, and contact form with clean RTL/LTR layout.',
    stack: 'multipage',
    slugBase: 'signal-web',
    image: '/src/assets/images/madar_template_landing_1798087792789.jpg',
    files: {
      'index.html': `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>نخبة للحلول الرقمية</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="site-header">
    <a class="brand" href="index.html">نخبة الرقمية</a>
    <nav class="nav">
      <a href="index.html" class="active">الرئيسية</a>
      <a href="services.html">الخدمات</a>
      <a href="#contact">تواصل معنا</a>
    </nav>
    <a class="btn-primary" href="#contact">اطلب مشروعاً</a>
  </header>

  <main>
    <section class="hero">
      <p class="kicker">تطوير مواقع · أنظمة سحابية · واجهات حديثة</p>
      <h1>نبني منصات رقمية سريعة وجاهزة للنمو</h1>
      <p class="lead">فريق هندسي متخصص في تصميم وتنفيذ تطبيقات الويب المتجاوبة للمؤسسات والشركات الناشئة في العالم العربي.</p>
      <div class="hero-actions">
        <a class="btn-primary" href="services.html">استكشف خدماتنا</a>
        <a class="btn-ghost" href="#work">أعمال مختارة</a>
      </div>
    </section>

    <section id="work" class="section">
      <h2>أعمال مختارة</h2>
      <div class="grid-3">
        <article class="card">
          <span class="meta">منصة تجارة · 2026</span>
          <h3>متجر رافد للإلكترونيات</h3>
          <p>تحسين سرعة التحميل بنسبة 64% مع تجربة شراء سلسة للهواتف.</p>
        </article>
        <article class="card">
          <span class="meta">لوحة تشغيل · 2026</span>
          <h3>نظام بوابة اللوجستيات</h3>
          <p>متابعة الشحنات والفواتير اليومية في واجهة واحدة سهلة الاستخدام.</p>
        </article>
        <article class="card">
          <span class="meta">موقع تعريفي · 2025</span>
          <h3>مكتب معمار للهندسة</h3>
          <p>عرض مشاريع معمارية عالية الدقة مع نموذج حجز استشارات مباشر.</p>
        </article>
      </div>
    </section>

    <section id="contact" class="section contact-box">
      <h2>ابدأ مشروعك معنا</h2>
      <p class="lead">أرسل تفاصيل فكرتك وسنتواصل معك بخطة تنفيذ وجدول زمني واضح.</p>
      <form id="contactForm" class="contact-form">
        <div class="row-2">
          <input type="text" name="name" placeholder="الاسم الكامل" required />
          <input type="email" name="email" placeholder="البريد الإلكتروني" required />
        </div>
        <textarea name="message" rows="4" placeholder="صف مشروعك بإيجاز..." required></textarea>
        <button type="submit" class="btn-primary">إرسال الطلب</button>
        <p id="formFeedback" class="feedback"></p>
      </form>
    </section>
  </main>

  <footer class="footer">
    <span>© 2026 نخبة الرقمية — جميع الحقوق محفوظة</span>
    <span>بُني ونُشر عبر Madar Studio</span>
  </footer>
  <script src="app.js"></script>
</body>
</html>`,
      'services.html': `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>الخدمات — نخبة الرقمية</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="site-header">
    <a class="brand" href="index.html">نخبة الرقمية</a>
    <nav class="nav">
      <a href="index.html">الرئيسية</a>
      <a href="services.html" class="active">الخدمات</a>
      <a href="index.html#contact">تواصل معنا</a>
    </nav>
    <a class="btn-primary" href="index.html#contact">اطلب مشروعاً</a>
  </header>

  <main class="section">
    <p class="kicker">الخدمات الهندسية</p>
    <h1>حلول مصممة وفق احتياج فريقك</h1>
    <div class="grid-3" style="margin-top: 28px;">
      <article class="card">
        <span class="meta">01 · الواجهات</span>
        <h3>مواقع ومنصات سريعة</h3>
        <p>تصميم عربي وإنجليزي متجاوب يعمل بكفاءة على الهواتف والحواسيب.</p>
      </article>
      <article class="card">
        <span class="meta">02 · التطبيقات</span>
        <h3>لوحات تحكم وتطبيقات SaaS</h3>
        <p>إدارة المستخدمين، التقارير، وصلاحيات الفرق داخل بيئة آمنة.</p>
      </article>
      <article class="card">
        <span class="meta">03 · التكامل</span>
        <h3>واجهات برمجة واستضافة</h3>
        <p>ربط أنظمة الدفع والإشعارات مع نشر مستمر ومراقبة أداء.</p>
      </article>
    </div>
  </main>

  <footer class="footer">
    <span>© 2026 نخبة الرقمية</span>
    <a href="index.html" style="color: #93c5fd;">العودة للرئيسية</a>
  </footer>
</body>
</html>`,
      'styles.css': `:root {
  --bg: #070b18;
  --surface: #0f172a;
  --border: #1e2a4a;
  --text: #f1f5f9;
  --muted: #94a3b8;
  --accent: #3b82f6;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  font-family: system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.65;
  padding: 0 20px;
}
.site-header, main, .footer {
  max-width: 1120px;
  margin: 0 auto;
}
.site-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 20px 0;
  border-bottom: 1px solid var(--border);
}
.brand {
  color: var(--text);
  font-weight: 700;
  font-size: 1.15rem;
  text-decoration: none;
  white-space: nowrap;
}
.nav { display: flex; gap: 20px; }
.nav a {
  color: var(--muted);
  text-decoration: none;
  font-size: 0.92rem;
  white-space: nowrap;
}
.nav a.active, .nav a:hover { color: var(--text); }
.btn-primary {
  display: inline-block;
  background: var(--accent);
  color: #fff;
  border: none;
  padding: 10px 20px;
  border-radius: 8px;
  font-size: 0.9rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
  white-space: nowrap;
}
.btn-primary:hover { background: #2563eb; }
.btn-ghost {
  display: inline-block;
  border: 1px solid var(--border);
  color: var(--text);
  padding: 10px 20px;
  border-radius: 8px;
  font-size: 0.9rem;
  text-decoration: none;
  white-space: nowrap;
}
.hero {
  padding: 80px 0 64px;
  max-width: 720px;
}
.kicker {
  color: #60a5fa;
  font-size: 0.85rem;
  margin-bottom: 12px;
}
.hero h1, h1 {
  font-size: clamp(2rem, 4vw, 3.2rem);
  line-height: 1.2;
  margin-bottom: 16px;
}
.lead { color: var(--muted); font-size: 1.05rem; margin-bottom: 24px; }
.hero-actions { display: flex; gap: 12px; flex-wrap: wrap; }
.section { padding: 48px 0; }
.section h2 { font-size: 1.5rem; margin-bottom: 20px; }
.grid-3 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: 16px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 22px;
}
.card .meta { color: #93c5fd; font-size: 0.8rem; display: block; margin-bottom: 8px; }
.card h3 { font-size: 1.1rem; margin-bottom: 8px; }
.card p { color: var(--muted); font-size: 0.92rem; }
.contact-box {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 32px;
  margin-top: 24px;
}
.contact-form { display: flex; flex-direction: column; gap: 14px; }
.row-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
input, textarea {
  background: var(--bg);
  border: 1px solid var(--border);
  color: var(--text);
  padding: 12px 14px;
  border-radius: 8px;
  font: inherit;
  width: 100%;
}
.feedback { color: #34d399; font-size: 0.9rem; min-height: 22px; }
.footer {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 28px 0 40px;
  border-top: 1px solid var(--border);
  margin-top: 48px;
  color: var(--muted);
  font-size: 0.85rem;
}
@media (max-width: 640px) {
  .site-header { flex-wrap: wrap; }
  .nav { order: 3; width: 100%; }
}`,
      'app.js': `const form = document.getElementById('contactForm');
const feedback = document.getElementById('formFeedback');
if (form && feedback) {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    feedback.textContent = 'شكراً لك يا ' + name + '، تم استلام طلبك بنجاح وسنعاود التواصل قريباً.';
    form.reset();
  });
}`,
    },
  },
  {
    id: 'ecommerce-store',
    titleAr: 'متجر إلكتروني مع سلة شراء',
    titleEn: 'Interactive E-Commerce Store',
    descriptionAr: 'كتالوج منتجات تفاعلي مع تصفية الفئات، سلة مشتريات فورية، وحساب الإجمالي.',
    descriptionEn: 'Interactive storefront with category filter, live shopping cart drawer, and checkout summary.',
    stack: 'html',
    slugBase: 'obsidian-store',
    image: '/src/assets/images/madar_template_store_1798087792730.jpg',
    files: {
      'index.html': `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>أوبسيديان للتقنية — متجر إلكتروني</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="topbar">
    <span class="logo">أوبسيديان</span>
    <div class="filters">
      <button class="filter-btn active" data-cat="all">الكل</button>
      <button class="filter-btn" data-cat="audio">الصوتيات</button>
      <button class="filter-btn" data-cat="wear">الساعات</button>
      <button class="filter-btn" data-cat="desk">المكتب</button>
    </div>
    <button id="cartToggle" class="cart-btn">السلة (<span id="cartCount">0</span>)</button>
  </header>

  <main class="container">
    <section class="intro">
      <h1>أجهزة منتقاة بتصميم هادئ وأداء دقيق</h1>
      <p>شحن سريع · ضمان سنتين · دفع عند الاستلام أو إلكترونياً</p>
    </section>
    <section id="productGrid" class="grid"></section>
  </main>

  <aside id="cartPanel" class="cart-panel hidden">
    <div class="cart-head">
      <h2>سلة المشتريات</h2>
      <button id="closeCart" class="close-btn">إغلاق</button>
    </div>
    <div id="cartItems" class="cart-items"></div>
    <div class="cart-footer">
      <div class="total-row">
        <span>الإجمالي</span>
        <strong id="cartTotal">$0</strong>
      </div>
      <button id="checkoutBtn" class="buy-btn">تأكيد الطلب</button>
      <p id="checkoutMsg" class="checkout-msg"></p>
    </div>
  </aside>

  <script src="store.js"></script>
</body>
</html>`,
      'styles.css': `* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  background: #080c19;
  color: #eef2ff;
  font-family: system-ui, -apple-system, sans-serif;
  min-height: 100vh;
}
.topbar {
  max-width: 1180px;
  margin: 0 auto;
  padding: 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 1px solid #1e2a4a;
  flex-wrap: wrap;
}
.logo { font-size: 1.2rem; font-weight: 700; }
.filters { display: flex; gap: 6px; }
.filter-btn {
  background: transparent;
  color: #94a3b8;
  border: 1px solid transparent;
  padding: 7px 14px;
  border-radius: 6px;
  cursor: pointer;
  font: inherit;
  font-size: 0.88rem;
}
.filter-btn.active {
  background: #14203d;
  color: #ffffff;
  border-color: #294072;
}
.cart-btn {
  background: #3b82f6;
  color: #fff;
  border: none;
  padding: 9px 18px;
  border-radius: 8px;
  font-weight: 600;
  cursor: pointer;
}
.container { max-width: 1180px; margin: 0 auto; padding: 36px 20px 60px; }
.intro { margin-bottom: 32px; }
.intro h1 { font-size: clamp(1.7rem, 3.2vw, 2.5rem); margin-bottom: 8px; }
.intro p { color: #94a3b8; font-size: 0.95rem; }
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 18px;
}
.product-card {
  background: #0f172a;
  border: 1px solid #1e2a4a;
  border-radius: 10px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.product-art {
  height: 120px;
  border-radius: 8px;
  background: linear-gradient(135deg, #131f3b, #1d2850);
  border: 1px solid #26355e;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #93c5fd;
  font-weight: 600;
  font-size: 0.95rem;
}
.product-meta { color: #94a3b8; font-size: 0.8rem; }
.product-row { display: flex; align-items: center; justify-content: space-between; margin-top: auto; padding-top: 8px; }
.price { font-variant-numeric: tabular-nums; font-weight: 700; font-size: 1.05rem; }
.add-btn {
  background: #1d4ed8;
  color: #fff;
  border: none;
  padding: 8px 14px;
  border-radius: 6px;
  cursor: pointer;
  font-size: 0.85rem;
}
.cart-panel {
  position: fixed;
  top: 0;
  left: 0;
  height: 100vh;
  width: min(360px, 100vw);
  background: #0d1426;
  border-right: 1px solid #1e2a4a;
  padding: 20px;
  display: flex;
  flex-direction: column;
  z-index: 50;
}
.hidden { display: none; }
.cart-head { display: flex; justify-content: space-between; align-items: center; padding-bottom: 14px; border-bottom: 1px solid #1e2a4a; }
.close-btn { background: transparent; color: #94a3b8; border: 1px solid #1e2a4a; padding: 6px 12px; border-radius: 6px; cursor: pointer; }
.cart-items { flex: 1; overflow-y: auto; padding: 14px 0; display: flex; flex-direction: column; gap: 10px; }
.cart-item { display: flex; justify-content: space-between; align-items: center; padding: 10px; background: #131d36; border-radius: 8px; font-size: 0.9rem; }
.remove-btn { background: transparent; color: #f87171; border: none; cursor: pointer; font-size: 0.8rem; }
.cart-footer { border-top: 1px solid #1e2a4a; padding-top: 14px; }
.total-row { display: flex; justify-content: space-between; margin-bottom: 12px; font-variant-numeric: tabular-nums; }
.buy-btn { width: 100%; background: #3b82f6; color: #fff; border: none; padding: 12px; border-radius: 8px; font-weight: 600; cursor: pointer; }
.checkout-msg { margin-top: 10px; font-size: 0.85rem; color: #34d399; }`,
      'store.js': `const products = [
  { id: 1, name: 'سماعة أستوديو لاسلكية', cat: 'audio', label: 'الصوتيات', price: 240, code: 'HD-90' },
  { id: 2, name: 'ساعة تيتانيوم ذكية', cat: 'wear', label: 'الساعات', price: 310, code: 'TI-4' },
  { id: 3, name: 'مصباح مكتب معماري', cat: 'desk', label: 'المكتب', price: 95, code: 'LT-2' },
  { id: 4, name: 'مكبر صوت مكتبي نقي', cat: 'audio', label: 'الصوتيات', price: 185, code: 'SP-7' },
  { id: 5, name: 'قاعدة شحن مغناطيسية', cat: 'desk', label: 'المكتب', price: 68, code: 'CH-1' },
  { id: 6, name: 'سوار رياضي منسوج', cat: 'wear', label: 'الساعات', price: 42, code: 'BD-3' },
];
let cart = [];
let activeCat = 'all';

function renderProducts() {
  const grid = document.getElementById('productGrid');
  const filtered = activeCat === 'all' ? products : products.filter((p) => p.cat === activeCat);
  grid.innerHTML = filtered.map((p) => (
    '<article class="product-card">' +
      '<div class="product-art">' + p.code + '</div>' +
      '<div class="product-meta">' + p.label + '</div>' +
      '<h3>' + p.name + '</h3>' +
      '<div class="product-row">' +
        '<span class="price">$' + p.price + '</span>' +
        '<button class="add-btn" data-id="' + p.id + '">أضف للسلة</button>' +
      '</div>' +
    '</article>'
  )).join('');
  grid.querySelectorAll('.add-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = products.find((p) => p.id === Number(btn.dataset.id));
      if (item) {
        cart.push(item);
        renderCart();
      }
    });
  });
}

function renderCart() {
  document.getElementById('cartCount').textContent = String(cart.length);
  const total = cart.reduce((sum, item) => sum + item.price, 0);
  document.getElementById('cartTotal').textContent = '$' + total;
  const wrap = document.getElementById('cartItems');
  if (!cart.length) {
    wrap.innerHTML = '<p style="color:#94a3b8;font-size:0.9rem;">السلة فارغة حالياً.</p>';
    return;
  }
  wrap.innerHTML = cart.map((item, idx) => (
    '<div class="cart-item">' +
      '<div><strong>' + item.name + '</strong><div style="color:#93c5fd;">$' + item.price + '</div></div>' +
      '<button class="remove-btn" data-idx="' + idx + '">حذف</button>' +
    '</div>'
  )).join('');
  wrap.querySelectorAll('.remove-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      cart.splice(Number(btn.dataset.idx), 1);
      renderCart();
    });
  });
}

document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.filter-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    activeCat = btn.dataset.cat;
    renderProducts();
  });
});

document.getElementById('cartToggle').addEventListener('click', () => {
  document.getElementById('cartPanel').classList.remove('hidden');
});
document.getElementById('closeCart').addEventListener('click', () => {
  document.getElementById('cartPanel').classList.add('hidden');
});
document.getElementById('checkoutBtn').addEventListener('click', () => {
  const msg = document.getElementById('checkoutMsg');
  if (!cart.length) { msg.textContent = 'أضف منتجاً واحداً على الأقل.'; return; }
  msg.textContent = 'تم تسجيل طلبك التجريبي بنجاح بقيمة $' + cart.reduce((s, i) => s + i.price, 0);
  cart = [];
  renderCart();
});

renderProducts();
renderCart();`,
    },
  },
  {
    id: 'react-analytics',
    titleAr: 'لوحة مهام وتحليلات (React + TS)',
    titleEn: 'Task & Analytics App (React + TS)',
    descriptionAr: 'تطبيق React مع TypeScript لإدارة المهام وحالات التنفيذ مع تصفية وحفظ محلي.',
    descriptionEn: 'React + TypeScript task tracker with status tabs, live counts, and clean dark UI.',
    stack: 'react-ts',
    slugBase: 'orbit-tasks',
    image: '/src/assets/images/madar_template_dashboard_1798087792220.jpg',
    files: {
      'src/App.tsx': `import React, { useState } from 'react';

interface Task {
  id: number;
  title: string;
  team: string;
  done: boolean;
}

const INITIAL: Task[] = [
  { id: 1, title: 'مراجعة واجهة الصفحة الرئيسية', team: 'التصميم', done: true },
  { id: 2, title: 'إعداد قاعدة بيانات المستخدمين', team: 'الخلفية', done: false },
  { id: 3, title: 'اختبار الاستجابة على الهواتف', team: 'الجودة', done: false },
];

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(INITIAL);
  const [title, setTitle] = useState('');
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('all');

  const visible = tasks.filter((t) =>
    filter === 'all' ? true : filter === 'done' ? t.done : !t.done
  );

  function addTask(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setTasks([{ id: Date.now(), title: title.trim(), team: 'عام', done: false }, ...tasks]);
    setTitle('');
  }

  function toggleTask(id: number) {
    setTasks(tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)));
  }

  const doneCount = tasks.filter((t) => t.done).length;

  return (
    <div style={{ minHeight: '100vh', background: '#070b18', color: '#eef2ff', padding: '32px 20px', fontFamily: 'system-ui, sans-serif', direction: 'rtl' }}>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 26 }}>لوحة متابعة المهام</h1>
            <p style={{ margin: '6px 0 0', color: '#94a3b8', fontSize: 14 }}>
              مكتمل {doneCount} من أصل {tasks.length} مهام
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6, background: '#0f172a', padding: 4, borderRadius: 8, border: '1px solid #1e2a4a' }}>
            {(['all', 'open', 'done'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setFilter(k)}
                style={{
                  border: 'none',
                  padding: '6px 14px',
                  borderRadius: 6,
                  cursor: 'pointer',
                  fontSize: 13,
                  background: filter === k ? '#2563eb' : 'transparent',
                  color: filter === k ? '#fff' : '#94a3b8',
                }}
              >
                {k === 'all' ? 'الكل' : k === 'open' ? 'نشطة' : 'مكتملة'}
              </button>
            ))}
          </div>
        </header>

        <form onSubmit={addTask} style={{ display: 'flex', gap: 10, marginBottom: 20 }}>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="أضف مهمة جديدة..."
            style={{ flex: 1, background: '#0f172a', border: '1px solid #1e2a4a', color: '#fff', padding: '12px 14px', borderRadius: 8 }}
          />
          <button type="submit" style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '12px 20px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}>
            إضافة
          </button>
        </form>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {visible.map((t) => (
            <div
              key={t.id}
              onClick={() => toggleTask(t.id)}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '14px 16px',
                background: '#0f172a',
                border: '1px solid #1e2a4a',
                borderRadius: 8,
                cursor: 'pointer',
                opacity: t.done ? 0.65 : 1,
              }}
            >
              <span style={{ textDecoration: t.done ? 'line-through' : 'none' }}>{t.title}</span>
              <span style={{ fontSize: 12, color: '#93c5fd' }}>{t.team} · {t.done ? 'منجز' : 'قيد التنفيذ'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
`,
      'src/styles.css': `* { box-sizing: border-box; }
body { margin: 0; background: #070b18; }`,
    },
  },
];
