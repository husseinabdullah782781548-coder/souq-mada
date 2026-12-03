import { CFG } from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, signInAnonymously,
  createUserWithEmailAndPassword, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, getDoc,
  query, where, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* ===== الإعداد والحالة ===== */
const app = initializeApp(CFG.firebase), auth = getAuth(app), db = getFirestore(app);
let PHN = "", VER = null, verUnsub = null;  // رقم العميل المؤكد + حالة تحققه
const D = { cats: [], shops: [], products: [], offers: [], orders: [], shopOrders: [], mine: [], ver: [] };
const S = { wa: "", zones: "" };
let U = null, isAdmin = false, V = { t: "home" }, E = null, q = "", cart = {};
try { cart = JSON.parse(localStorage.getItem("mada_cart") || "{}"); } catch (_) {}
const saveCart = () => { try { localStorage.setItem("mada_cart", JSON.stringify(cart)); } catch (_) {} };
const ST = ["جديد", "قيد التجهيز", "جاهز للاستلام", "قيد التوصيل", "مكتمل", "ملغي"];

/* ===== أدوات ===== */
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => Number(n || 0).toLocaleString("ar-YE") + " ريال";
const by = (k, id) => D[k].find(x => x.id == id);
const today = () => new Date().toISOString().slice(0, 10);
const ok = s => s && s.on !== false;
const vis = p => ok(by("shops", p.shopId));
const ready = () => U && (U.email || VER?.status == "ok");
const myShop = () => (U && U.email) ? D.shops.find(s => s.ownerUid == U.uid && s.on !== false) : null;
const img = u => u ? `<img src="${esc(u)}" alt="" loading="lazy">` : `<div class="im"></div>`;
const waNum = p => { let w = String(p || "").replace(/\D/g, ""); if (w.length == 9) w = "967" + w; if (w[0] == "0") w = "967" + w.slice(1); return w; };
const zones = () => (S.zones || "").split("\n").map(l => l.split(":")).filter(z => z[0] && z[1])
  .map(z => ({ n: z[0].trim(), f: /^\s*\d+\s*$/.test(z[1]) ? +z[1] : null }));
function toast(m) {
  let t = $("#tt"); if (!t) { t = document.createElement("div"); t.id = "tt"; document.body.appendChild(t); }
  t.textContent = m; t.style.display = "block"; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = "none", 3500);
}
function ping(msg) {
  toast(msg || "🔔 طلب جديد وصل!");
  try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); setTimeout(() => o.stop(), 500); } catch (_) {}
  if (navigator.vibrate) navigator.vibrate(400);
}
async function up(file) {
  if (!CFG.cloudinary.cloud || !CFG.cloudinary.preset) throw new Error("لم يُضبط Cloudinary في firebase-config.js");
  const f = new FormData(); f.append("file", file); f.append("upload_preset", CFG.cloudinary.preset);
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CFG.cloudinary.cloud}/image/upload`, { method: "POST", body: f });
  const j = await r.json(); if (!j.secure_url) throw new Error("فشل رفع الصورة");
  return j.secure_url.replace("/upload/", "/upload/f_auto,q_auto,w_900/");
}
function offerOf(p) {
  const o = D.offers.find(o => o.productId == p.id && o.active !== false && (!o.from || o.from <= today()) && (!o.to || o.to >= today()));
  if (!o) return null; const v = +o.value || 0, np = o.kind == "pct" ? p.price * (1 - v / 100) : p.price - v;
  return np > 0 && np < p.price ? { np: Math.round(np), pc: Math.round((1 - np / p.price) * 100) } : null;
}
const price = p => offerOf(p)?.np ?? +p.price;

/* ===== أرقام الجوال اليمنية ===== */
const YE = /^7[01378]\d{7}$/;   // 70 71 73 77 78 + 7 أرقام
const yeLocal = v => { let d = String(v || "").replace(/[٠-٩]/g, c => "٠١٢٣٤٥٦٧٨٩".indexOf(c)).replace(/\D/g, ""); d = d.replace(/^00/, ""); if (d.startsWith("967")) d = d.slice(3); return d.replace(/^0/, ""); };
const yemenOk = e164 => /^\+9677[01378]\d{7}$/.test(e164 || "");

/* ===== البيانات الحيّة ===== */
let subs = [], subKey = "", firstSnap = {};
function listen(src, k) {
  return onSnapshot(src, s => {
    D[k] = s.docs.map(d => ({ id: d.id, ...d.data() }));
    const newDocs = firstSnap[k] && s.docChanges().some(c => c.type == "added");
    firstSnap[k] = true;
    if (newDocs && k == "ver" && isAdmin && s.docChanges().some(c => c.type == "added" && c.doc.data().status == "pending")) ping("📱 طلب تحقق جديد وصل!");
    else if (newDocs && ((k == "orders" && isAdmin) || (k == "shopOrders" && !isAdmin))) ping();
    render();
  }, e => console.error(k, e));
}
let pubSubs = [];
function startPub() {
  if (pubSubs.length) return;
  pubSubs = ["cats", "shops", "products", "offers"].map(k => listen(collection(db, k), k));
}
onSnapshot(doc(db, "settings", "main"), s => { Object.assign(S, s.data() || {}); render(); }, e => console.error("settings", e));
function stopAll() {
  pubSubs.forEach(f => f()); pubSubs = []; subs.forEach(f => f()); subs = []; subKey = "";
  Object.keys(D).forEach(k => D[k] = []); firstSnap = {};
}

function syncSubs() {
  if (!U || !ready()) return; const sh = myShop(), key = U.uid + "|" + isAdmin + "|" + (sh ? sh.id : "");
  if (key == subKey) return; subKey = key; subs.forEach(f => f()); subs = [];
  D.orders = []; D.shopOrders = []; D.mine = []; D.ver = []; firstSnap.orders = firstSnap.shopOrders = firstSnap.mine = false;
  if (isAdmin) { subs.push(listen(collection(db, "orders"), "orders"), listen(collection(db, "shopOrders"), "shopOrders"), listen(collection(db, "verify"), "ver")); }
  else if (sh) subs.push(listen(query(collection(db, "shopOrders"), where("shopId", "==", sh.id)), "shopOrders"));
  else subs.push(listen(query(collection(db, "orders"), where("customerUid", "==", U.uid)), "mine"));
}

onAuthStateChanged(auth, async u => {
  U = u; isAdmin = false; VER = null; PHN = ""; if (verUnsub) { verUnsub(); verUnsub = null; }
  if (!u) { stopAll(); if (V.t != "login") V = { t: "phone" }; render(true); return; }
  if (u.email) {   // مدير أو صاحب محل
    try { isAdmin = (await getDoc(doc(db, "admins", u.uid))).exists(); } catch (_) {}
    startPub(); if (V.t == "phone" || V.t == "login") V = { t: isAdmin ? "admin" : "panel" }; render(true); return;
  }
  // عميل: جلسة مجهولة + تحقق الرقم عبر واتساب (تؤكده الإدارة)
  verUnsub = onSnapshot(doc(db, "verify", u.uid), s => {
    VER = s.exists() ? s.data() : null;
    if (VER?.status == "ok") { PHN = "+967" + VER.phone; startPub(); if (V.t == "phone" || V.t == "login") V = { t: "home" }; }
    else { stopAll(); if (V.t != "login") V = { t: "phone" }; }
    render(true);
  }, e => console.error("verify", e));
});

/* ===== الرسم والتنقل ===== */
function render(force) {
  syncSubs(); nav();
  const a = document.activeElement;
  if (!force && a && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return;
  draw();
}
function draw() {
  if (!ready() && V.t != "login") V = { t: "phone" };
  const m = $("#m"), views = { phone: phoneV, home: homeV, cat: catV, shop: shopV, cart: cartV, orders: ordersV, login: loginV, admin: adminV, panel: panelV, form: formV };
  (views[V.t] || homeV)(m);
}
function nav() {
  if (!ready()) { $("#nv").innerHTML = ""; return; }
  const n = Object.values(cart).reduce((a, b) => a + b, 0), st = !!U.email;
  const t = [["home", "الرئيسية"], ["cart", "السلة" + (n ? ` (${n})` : "")]];
  if (isAdmin) { const c = D.orders.filter(o => o.status == 0).length + D.ver.filter(x => x.status != "ok").length; t.push(["admin", "المدير" + (c ? ` (${c})` : "")]); }
  else if (st) t.push(["panel", "محلي"]); else t.push(["orders", "طلباتي"]);
  if (st) t.push(["out", "خروج"]);
  $("#nv").innerHTML = t.map(([k, l]) => `<button class="${V.t == k ? "a" : ""}" onclick="go('${k}')">${l}</button>`).join("");
}
function go(t, x) {
  if (t == "out") { signOut(auth); V = { t: "phone" }; return; }
  V = { t, x, sec: null }; scrollTo(0, 0); render(true);
}

/* ===== واجهة العميل ===== */
function pcard(p) {
  const s = by("shops", p.shopId), o = offerOf(p), off = p.avail === false || s?.open === false;
  return `<div class="c">${img(p.img)}<b>${esc(p.name)}</b><div style="font-size:13px;color:var(--mut)">${esc(s?.name)}</div>
  <div>${o ? `<span class="o">${money(p.price)}</span> ` : ""}<span class="p">${money(price(p))}</span>${o ? ` <span class="badge">-${o.pc}%</span>` : ""}</div>
  ${off ? `<span class="badge c0">غير متاح</span>` : `<button onclick="add('${p.id}')">أضف إلى السلة</button>`}</div>`;
}
function shopRow(s) {
  return `<div class="c r" onclick="go('shop','${s.id}')" style="cursor:pointer"><div style="flex:0 0 70px">${img(s.img)}</div>
  <div><b>${esc(s.name)}</b><br><small>${esc(by("cats", s.cat)?.name)} · ${s.open === false ? "مغلق" : "مفتوح"}</small></div></div>`;
}
function add(id) { cart[id] = (cart[id] || 0) + 1; saveCart(); nav(); toast("أُضيف إلى السلة"); }
function homeV(m) {
  const lq = q.toLowerCase();
  let h = `<div class="hero2"><b>أهلاً بك في سوق مدى</b><span>سوق مدى.. كل ما تحتاجه في مكان واحد</span></div><input id="qs" placeholder="ابحث عن محل أو منتج أو وجبة…" value="${esc(q)}">`;
  if (q) {
    const r = D.products.filter(p => vis(p) && (p.name + " " + (p.desc || "") + " " + (by("shops", p.shopId)?.name || "")).toLowerCase().includes(lq));
    const sh = D.shops.filter(s => ok(s) && (s.name + " " + (s.desc || "")).toLowerCase().includes(lq));
    h += `<h3>المحلات</h3>${sh.map(shopRow).join("") || "<p>لا نتائج</p>"}<h3>المنتجات</h3><div class="g">${r.map(pcard).join("") || "<p>لا نتائج</p>"}</div>`;
  } else {
    const live = D.products.filter(p => vis(p) && offerOf(p));
    h += `<h3>الأقسام</h3><div class="g">${[...D.cats].sort((a, b) => a.order - b.order).map(c => `<div class="c t" onclick="go('cat','${c.id}')">${img(c.img)}<b>${esc(c.name)}</b></div>`).join("") || "<p>لم تُضف أقسام بعد</p>"}</div>`
      + (live.length ? `<h3>العروض والخصومات</h3><div class="g">${live.map(pcard).join("")}</div>` : "")
      + `<h3>المحلات المميزة</h3>${D.shops.filter(ok).slice(0, 6).map(shopRow).join("")}<h3>منتجات مقترحة</h3><div class="g">${D.products.filter(vis).slice(0, 6).map(pcard).join("")}</div>`;
  }
  m.innerHTML = h;
  $("#qs").oninput = e => { q = e.target.value.trim(); const p = e.target.selectionStart; draw(); const j = $("#qs"); j.focus(); j.setSelectionRange(p, p); };
}
function catV(m) {
  m.innerHTML = `<button class="s" onclick="go('home')">رجوع</button><h3>${esc(by("cats", V.x)?.name)}</h3>` +
    (D.shops.filter(s => ok(s) && s.cat == V.x).map(shopRow).join("") || "<p>لا توجد محلات</p>");
}
function shopV(m) {
  const s = by("shops", V.x); if (!s) return go("home");
  m.innerHTML = `<button class="s" onclick="go('cat','${s.cat}')">رجوع</button>${s.img ? `<img class="cover" src="${esc(s.img)}" alt="">` : ""}
  <h3>${esc(s.name)} <span class="badge ${s.open === false ? "c0" : ""}">${s.open === false ? "مغلق" : "مفتوح"}</span></h3><p>${esc(s.desc)}</p>${s.phone ? `<p>📞 ${esc(s.phone)}</p>` : ""}
  <div class="g">${D.products.filter(p => p.shopId == s.id).map(pcard).join("") || "<p>لا منتجات</p>"}</div>`;
}
function cartV(m) {
  const ids = Object.keys(cart).filter(i => by("products", i));
  if (!ids.length) { m.innerHTML = "<p>السلة فارغة</p>"; return; }
  const g = {}; ids.forEach(i => { const p = by("products", i); (g[p.shopId] = g[p.shopId] || []).push(p); });
  let tot = 0;
  m.innerHTML = Object.entries(g).map(([sid, ps]) => {
    let st = 0;
    const rows = ps.map(p => { const l = price(p) * cart[p.id]; st += l;
      return `<div class="r"><span>${esc(p.name)}</span><span class="x">${cart[p.id]}×</span><button class="x s" onclick="dec('${p.id}')">−</button><button class="x" onclick="add('${p.id}');draw()">+</button><b class="x">${money(l)}</b></div>`; }).join("");
    tot += st; return `<div class="c"><b>${esc(by("shops", sid)?.name)}</b>${rows}<div class="p">الإجمالي: ${money(st)}</div></div>`;
  }).join("") + `<div class="c"><select id="zn">${zones().map((z, i) => `<option value="${i}">${esc(z.n)} — ${z.f == null ? "يحدده المدير بعد الطلب" : money(z.f)}</option>`).join("") || '<option value="-1">رسوم التوصيل غير محددة</option>'}</select>
  <input id="cn" placeholder="الاسم"><input id="cp" type="tel" dir="ltr" placeholder="رقم الهاتف" value="${esc(PHN ? PHN.slice(4) : "")}"><input id="ca" placeholder="العنوان (المدينة – الحي)">
  <div class="p" id="gt"></div><button onclick="order()">تأكيد الطلب وإرساله عبر واتساب</button></div>`;
  const upd = () => { const z = zones()[+$("#zn").value]; $("#gt").textContent = z && z.f == null ? "الإجمالي: " + money(tot) + " + التوصيل (يحدده المدير بعد الطلب)" : "الإجمالي مع التوصيل: " + money(tot + (z ? z.f : 0)); };
  $("#zn").onchange = upd; upd();
}
function dec(id) { cart[id]--; if (cart[id] < 1) delete cart[id]; saveCart(); render(true); }
async function order() {
  const n = $("#cn").value.trim(), ph = $("#cp").value.trim(), ad = $("#ca").value.trim(), z = zones()[+$("#zn").value] || { n: "غير محدد", f: 0 };
  if (!n || !ph || !ad) return toast("أكمل الاسم والهاتف والعنوان");
  if (!U) return toast("جاري الاتصال… حاول بعد ثوانٍ");
  const g = {}; Object.keys(cart).forEach(i => { const p = by("products", i); if (p) (g[p.shopId] = g[p.shopId] || []).push({ n: p.name, q: cart[i], pr: price(p) }); });
  let tot = z.f || 0, msg = `طلب جديد من تطبيق سوق مدى\n\nاسم العميل: ${n}\nرقم الهاتف: ${ph}\nالعنوان: ${ad}\n`, k = 0; const shops = [];
  for (const [sid, it] of Object.entries(g)) {
    const st = it.reduce((a, b) => a + b.q * b.pr, 0); tot += st; k++; shops.push({ shopId: sid, name: by("shops", sid)?.name || "", items: it, sub: st });
    msg += `\nالطلب ${k}:\nالمحل: ${by("shops", sid)?.name}\n` + it.map(x => `- ${x.n} × ${x.q} = ${x.q * x.pr} ريال`).join("\n") + `\nإجمالي الطلب: ${st} ريال\n`;
  }
  msg += `\nرسوم التوصيل (${z.n}): ${z.f == null ? "يحددها المدير لاحقاً" : z.f + " ريال"}\nالإجمالي النهائي: ${tot} ريال${z.f == null ? " (بدون التوصيل)" : ""}`;
  try {
    const id = doc(collection(db, "orders")).id, b = writeBatch(db), at = Date.now();
    b.set(doc(db, "orders", id), { customerUid: U.uid, name: n, phone: ph, addr: ad, zone: z.n, fee: z.f || 0, pend: z.f == null, total: tot, status: 0, at, msg, shops });
    shops.forEach(s => b.set(doc(collection(db, "shopOrders")), { orderId: id, shopId: s.shopId, items: s.items, sub: s.sub, status: 0, at }));
    await b.commit();
  } catch (e) { return toast("تعذّر حفظ الطلب: " + (e.message || e)); }
  cart = {}; saveCart(); nav(); window.LM = msg;
  const w = waNum(S.wa), url = "https://wa.me/" + w + "?text=" + encodeURIComponent(msg);
  $("#m").innerHTML = `<div class="hero2"><b>✓ تم حفظ طلبك</b><span>اضغط الزر لإرسال تفاصيل الطلب عبر واتساب</span></div>` +
    (w ? `<a class="btn" href="${url}" target="_blank" rel="noopener">إرسال الطلب عبر واتساب</a>` : `<div class="c">رقم واتساب المدير غير مضبوط.</div>`) +
    `<button class="s" onclick="navigator.clipboard.writeText(window.LM).then(()=>toast('تم نسخ الرسالة'))">نسخ نص الطلب</button><button class="s" onclick="go('home')">العودة للرئيسية</button>`;
}
function ordersV(m) {
  m.innerHTML = `<h3>طلباتي</h3>` + ([...D.mine].sort((a, b) => b.at - a.at).map(o => `<div class="c"><span class="badge">${ST[o.status]}</span> ${new Date(o.at).toLocaleDateString("ar")}
    ${o.pend ? `<span class="badge c0">رسوم التوصيل ستُحدد قريباً</span>` : ""}<pre>${esc(o.msg)}</pre></div>`).join("") || "<p>لا توجد طلبات بعد</p>")
    + `<p style="color:var(--mut);font-size:13px">ملاحظة: طلباتك مرتبطة برقم جوالك.</p>`;
}
function loginV(m) {
  m.innerHTML = `<div class="hero2"><b>دخول الإدارة وأصحاب المحلات</b><span>للمدير وأصحاب المحلات فقط</span></div>
  <input id="le" type="email" dir="ltr" placeholder="البريد الإلكتروني"><input id="lp" type="password" dir="ltr" placeholder="كلمة المرور"><button onclick="login()">دخول</button>`
    + (U && U.email ? "" : `<button class="s" onclick="V.t='phone';render(true)">رجوع</button>`);
}
/* ===== الدخول برقم الجوال (اليمن فقط) — تحقق عبر واتساب تؤكده الإدارة ===== */
function phoneV(m) {
  if (VER && VER.status == "pending") {
    const w = waNum(S.wa), txt = `رمز التحقق لسوق مدى: ${VER.code}\nرقمي: +967${VER.phone}`;
    m.innerHTML = `<div class="hero2"><b>خطوة أخيرة: أكّد رقمك على واتساب</b><span dir="ltr">+967${esc(VER.phone)}</span></div>
    <div class="c" style="text-align:center">رمز التحقق<br><b dir="ltr" style="font-size:32px;letter-spacing:6px">${esc(VER.code)}</b></div>
    <p>اضغط الزر وأرسل الرسالة <b>من واتساب نفس الرقم</b>. بعد أن تؤكدها الإدارة يفتح الموقع لك تلقائياً.</p>`
    + (w ? `<a class="btn" href="https://wa.me/${w}?text=${encodeURIComponent(txt)}" target="_blank" rel="noopener">إرسال الرمز عبر واتساب</a>` : `<div class="c">رقم واتساب الإدارة غير مضبوط بعد.</div>`)
    + `<button class="s" onclick="cancelVerify()">تغيير الرقم</button>`;
  } else m.innerHTML = `<div class="hero2"><b>أهلاً بك في سوق مدى</b><span>سجّل دخولك برقم جوالك اليمني</span></div>
    <label>رقم الجوال</label><div class="r" dir="ltr"><span class="x"><b>+967</b></span><input id="ph" type="tel" inputmode="numeric" placeholder="7XXXXXXXX"></div>
    <button id="sb" onclick="requestVerify()">متابعة</button>
    <p style="color:var(--mut);font-size:13px">الأرقام اليمنية فقط (70 · 71 · 73 · 77 · 78). ستؤكد رقمك بإرسال رمز على واتساب.</p>
    <button class="s" onclick="V.t='login';render(true)">دخول الإدارة وأصحاب المحلات</button>`;
}
async function requestVerify() {
  const n = yeLocal($("#ph").value);
  if (!YE.test(n)) return toast("أدخل رقماً يمنياً صحيحاً (9 أرقام يبدأ بـ 70 أو 71 أو 73 أو 77 أو 78)");
  const b = $("#sb"); b.disabled = true;
  try {
    if (!auth.currentUser) await signInAnonymously(auth);
    const a = new Uint32Array(1); crypto.getRandomValues(a);
    await setDoc(doc(db, "verify", auth.currentUser.uid), { phone: n, code: String(100000 + a[0] % 900000), at: Date.now(), status: "pending" });
  } catch (e) { b.disabled = false; toast("تعذّر الإرسال: " + (e.code || e.message)); }
}
async function cancelVerify() { try { await deleteDoc(doc(db, "verify", U.uid)); } catch (e) { toast("تعذّر التغيير"); } }

/* ===== النماذج العامة (مدير + صاحب محل) ===== */
const SCH = {
  cats: { t: "الأقسام", f: [["name", "اسم القسم"], ["order", "الترتيب", "num"], ["img", "الصورة", "file"]], n: "name" },
  shops: { t: "المحلات", f: [["name", "اسم المحل"], ["cat", "القسم", "sel", "cats"], ["img", "الشعار/الغلاف", "file"], ["desc", "الوصف", "area"], ["phone", "هاتف المحل"], ["open", "مفتوح", "bool"], ["on", "مفعّل", "bool"]], n: "name" },
  products: { t: "المنتجات", f: [["shopId", "المحل", "sel", "shops"], ["name", "اسم المنتج"], ["price", "السعر (ريال)", "num"], ["img", "الصورة", "file"], ["desc", "الوصف", "area"], ["avail", "متوفر", "bool"]], n: "name" },
  offers: { t: "العروض", f: [["productId", "المنتج", "sel", "products"], ["kind", "النوع", "opt", ["fixed:قيمة ثابتة", "pct:نسبة مئوية"]], ["value", "قيمة الخصم", "num"], ["from", "البداية", "date"], ["to", "النهاية", "date"], ["active", "نشط", "bool"]], n: "productId" }
};
function edit(c, id, pre, back) { E = { c, id: id || "", pre: pre || {}, back: back || { t: "admin", sec: c } }; V = { t: "form" }; scrollTo(0, 0); render(true); }
function back() { V = E.back; E = null; render(true); }
function formV(m) {
  const sc = SCH[E.c], x = E.id ? by(E.c, E.id) || {} : E.pre, mine = myShop();
  let h = `<button class="s" onclick="back()">رجوع</button><h3>${E.id ? "تعديل" : "إضافة"} — ${sc.t}</h3>`;
  h += sc.f.map(([k, l, t, o]) => {
    if (k == "shopId" && !isAdmin) return "";
    const v = x[k] ?? "", id = "f_" + k; let s = `<label>${l}</label>`;
    if (t == "bool") s += `<select id="${id}"><option value="1">نعم</option><option value="0" ${x[k] === false ? "selected" : ""}>لا</option></select>`;
    else if (t == "sel") {
      let list = D[o]; if (o == "products" && !isAdmin) list = list.filter(p => p.shopId == mine?.id);
      s += `<select id="${id}">${list.map(y => `<option value="${y.id}" ${v == y.id ? "selected" : ""}>${esc(y.name)}</option>`).join("")}</select>`;
    }
    else if (t == "opt") s += `<select id="${id}">${o.map(a => { const [b, c] = a.split(":"); return `<option value="${b}" ${v == b ? "selected" : ""}>${c}</option>`; }).join("")}</select>`;
    else if (t == "file") s += `<input type="file" accept="image/*" id="${id}"><input type="hidden" id="${id}u" value="${esc(v)}">${v ? img(v) : ""}`;
    else if (t == "area") s += `<textarea id="${id}" rows="3">${esc(v)}</textarea>`;
    else s += `<input id="${id}" type="${t == "num" ? "number" : t == "date" ? "date" : "text"}" value="${esc(v)}">`;
    return s;
  }).join("");
  h += `<button onclick="saveForm()">حفظ</button>` + (E.id ? `<button class="d" onclick="delItem()">حذف</button>` : "");
  if (isAdmin && E.c == "shops" && E.id) {
    h += `<h3>حساب صاحب المحل</h3>` + (x.ownerUid
      ? `<div class="c">مرتبط بالحساب: <b dir="ltr">${esc(x.ownerEmail)}</b></div><button class="s" onclick="resetPw('${esc(x.ownerEmail)}')">إرسال رابط تغيير كلمة المرور</button><button class="d" onclick="cancelOwner('${E.id}')">إلغاء صاحب المحل</button>`
      : `<input id="oe" type="email" dir="ltr" placeholder="البريد الإلكتروني لصاحب المحل"><input id="op" dir="ltr" placeholder="كلمة مرور (6 أحرف على الأقل)"><button onclick="mkOwner('${E.id}')">إنشاء الحساب وربطه بالمحل</button>`);
  }
  m.innerHTML = h;
}
async function saveForm() {
  const sc = SCH[E.c], d = {};
  try {
    for (const [k, , t] of sc.f) {
      if (k == "shopId" && !isAdmin) { d.shopId = myShop().id; continue; }
      const e = $("#f_" + k); if (!e) continue;
      if (t == "bool") d[k] = e.value == "1"; else if (t == "num") d[k] = +e.value || 0;
      else if (t == "file") { d[k] = $("#f_" + k + "u").value; if (e.files[0]) { toast("جاري رفع الصورة…"); d[k] = await up(e.files[0]); } }
      else d[k] = e.value.trim();
    }
    if (E.c == "products" && !(d.price > 0)) return toast("السعر غير صحيح");
    if (E.c == "offers") {
      const p = by("products", d.productId); if (!p) return toast("اختر المنتج"); d.shopId = p.shopId;
      if (d.kind == "pct" ? !(d.value > 0 && d.value < 100) : !(d.value > 0 && d.value < p.price)) return toast("قيمة الخصم غير صحيحة");
    }
    if (E.c == "shops" && !E.id) { d.on = d.on ?? true; }
    E.id ? await updateDoc(doc(db, E.c, E.id), d) : await addDoc(collection(db, E.c), d);
    toast("تم الحفظ"); back();
  } catch (e) { toast("تعذّر الحفظ: " + (e.message || e)); }
}
async function delItem() {
  if (!confirm("تأكيد الحذف؟")) return;
  try { await deleteDoc(doc(db, E.c, E.id)); if (E.c == "products") await Promise.all(D.offers.filter(o => o.productId == E.id).map(o => deleteDoc(doc(db, "offers", o.id)))); back(); }
  catch (e) { toast("تعذّر الحذف: " + (e.message || e)); }
}
async function mkOwner(sid) {
  const em = $("#oe").value.trim(), pw = $("#op").value;
  if (!em || pw.length < 6) return toast("أدخل بريداً وكلمة مرور (6 أحرف على الأقل)");
  try {
    const sec = initializeApp(CFG.firebase, "sec" + Date.now()), sa = getAuth(sec), c = await createUserWithEmailAndPassword(sa, em, pw);
    await updateDoc(doc(db, "shops", sid), { ownerUid: c.user.uid, ownerEmail: em }); await signOut(sa);
    toast("تم إنشاء الحساب — أرسل البريد وكلمة المرور لصاحب المحل");
  } catch (e) { toast("تعذّر الإنشاء: " + (e.code || e.message)); }
}
async function cancelOwner(sid) {
  if (!confirm("إلغاء صاحب المحل؟ سيفقد الوصول فوراً.")) return;
  try { await updateDoc(doc(db, "shops", sid), { ownerUid: "", ownerEmail: "" }); toast("أُلغي صاحب المحل"); } catch (e) { toast("تعذّر الإلغاء"); }
}
async function resetPw(em) { try { await sendPasswordResetEmail(auth, em); toast("أُرسل رابط تغيير كلمة المرور"); } catch (e) { toast("تعذّر الإرسال"); } }

/* ===== لوحة المدير ===== */
function adminV(m) {
  if (!isAdmin) return loginV(m);
  const s = V.sec;
  if (s == "orders") return ordersAdm(m);
  if (s == "ver") return verV(m);
  if (s == "set") return setV(m);
  if (s) return listV(m, s);
  const od = D.orders, t0 = new Date().setHours(0, 0, 0, 0), live = D.products.filter(offerOf).length, okO = od.filter(o => o.status != 5);
  m.innerHTML = `<h3>ملخص السوق</h3><div class="c">طلبات اليوم: ${od.filter(o => o.at >= t0).length}<br>إجمالي الطلبات: ${od.length}<br>مكتملة: ${od.filter(o => o.status == 4).length} · ملغاة: ${od.filter(o => o.status == 5).length}
  <br>المحلات: ${D.shops.length} · المنتجات: ${D.products.length} · عروض نشطة: ${live}<br>رسوم التوصيل: ${money(okO.reduce((a, o) => a + (o.fee || 0), 0))}<br>قيمة الطلبات: ${money(okO.reduce((a, o) => a + o.total, 0))}</div>`
    + Object.entries(SCH).map(([k, v]) => `<button onclick="V.sec='${k}';render(true)">إدارة ${v.t}</button>`).join("")
    + `<button onclick="V.sec='orders';render(true)">إدارة الطلبات${od.filter(o => o.status == 0).length ? " (" + od.filter(o => o.status == 0).length + " جديد)" : ""}</button><button onclick="V.sec='set';render(true)">رسوم التوصيل ورقم واتساب</button>
  <button onclick="V.sec='ver';render(true)">طلبات التحقق${D.ver.filter(x => x.status != "ok").length ? " (" + D.ver.filter(x => x.status != "ok").length + " جديد)" : ""}</button><button class="s" onclick="enablePush()">تفعيل إشعارات الهاتف</button><button class="s" onclick="backup()">تنزيل نسخة احتياطية</button>`;
}
function verV(m) {
  const L = [...D.ver].sort((a, b) => b.at - a.at), pend = L.filter(x => x.status != "ok"), okl = L.filter(x => x.status == "ok");
  const row = (x, p) => `<div class="c"><b dir="ltr">+967${esc(x.phone)}</b>${p ? ` · الرمز: <b dir="ltr">${esc(x.code)}</b>` : ""}
    <div style="font-size:13px;color:var(--mut)">${new Date(x.at).toLocaleString("ar")}</div>
    <div class="r"><a class="btn x" style="font-size:14px;padding:10px;margin:4px 0" target="_blank" rel="noopener" href="https://wa.me/967${esc(x.phone)}">فتح واتساب الرقم</a>
    ${p ? `<button class="x" onclick="verOk('${x.id}')">تأكيد</button>` : ""}<button class="x ${p ? "d" : "s"}" onclick="verDel('${x.id}')">${p ? "رفض" : "إلغاء الوصول"}</button></div></div>`;
  m.innerHTML = `<button class="s" onclick="V.sec=null;render(true)">رجوع</button><h3>طلبات التحقق</h3>
  <p style="color:var(--mut);font-size:13px">أكّد الطلب فقط إذا وصلتك رسالة واتساب من <b>نفس الرقم</b> وفيها <b>نفس الرمز</b>.</p>`
    + (pend.map(x => row(x, true)).join("") || "<p>لا طلبات بانتظار التأكيد</p>") + `<h3>الأرقام المؤكدة (${okl.length})</h3>` + (okl.slice(0, 50).map(x => row(x, false)).join("") || "<p>لا يوجد</p>");
}
async function verOk(id) { try { await updateDoc(doc(db, "verify", id), { status: "ok", approvedAt: Date.now() }); toast("تم التأكيد"); } catch (e) { toast("تعذّر الحفظ"); } }
async function verDel(id) { if (!confirm("تأكيد؟")) return; try { await deleteDoc(doc(db, "verify", id)); toast("تم"); } catch (e) { toast("تعذّر الحفظ"); } }
function listV(m, s) {
  const sc = SCH[s];
  m.innerHTML = `<button class="s" onclick="V.sec=null;render(true)">رجوع</button><h3>${sc.t}</h3><button onclick="edit('${s}')">+ إضافة</button>` +
    D[s].map(x => `<div class="c r"><span>${esc(s == "offers" ? by("products", x.productId)?.name : x[sc.n])}</span><button class="x s" onclick="edit('${s}','${x.id}')">تعديل</button></div>`).join("");
}
function setV(m) {
  m.innerHTML = `<button class="s" onclick="V.sec=null;render(true)">رجوع</button><h3>الإعدادات</h3><label>رقم واتساب المدير (مع رمز الدولة)</label><input id="s1" dir="ltr" value="${esc(S.wa)}">
  <label>مناطق التوصيل — سطر لكل منطقة، «الاسم:الرسوم» أو «الاسم:متغير» (يحددها المدير لكل طلب)</label><textarea id="s2" rows="6">${esc(S.zones)}</textarea><button onclick="saveS()">حفظ</button>`;
}
async function saveS() { try { await setDoc(doc(db, "settings", "main"), { wa: $("#s1").value.trim(), zones: $("#s2").value.trim() }, { merge: true }); toast("تم الحفظ"); } catch (e) { toast("تعذّر الحفظ"); } }
function ordersAdm(m) {
  m.innerHTML = `<button class="s" onclick="V.sec=null;render(true)">رجوع</button><h3>الطلبات</h3>` + ([...D.orders].filter(o => !o.hidden).sort((a, b) => b.at - a.at).map(o => `<div class="c"><b>${esc(o.name)}</b> ${esc(o.phone)} ${o.pend ? '<span class="badge c0">بانتظار تحديد رسوم التوصيل</span>' : ""}
    <pre>${esc(o.msg)}</pre><div class="r"><input type="number" id="fe${o.id}" value="${o.fee}"><button class="x" onclick="setFee('${o.id}')">تحديد رسوم التوصيل</button></div>
    <a class="btn" style="font-size:15px;padding:10px" target="_blank" rel="noopener" href="https://wa.me/${waNum(o.phone)}?text=${encodeURIComponent(o.msg)}">إبلاغ العميل بالمبلغ</a>
    <select onchange="setStatus('${o.id}',+this.value)">${ST.map((s, i) => `<option value="${i}" ${o.status == i ? "selected" : ""}>${s}</option>`).join("")}</select>${o.status >= 4 ? `<button class="s" onclick="hideOrder('${o.id}')">إزالة من القائمة</button>` : ""}</div>`).join("") || "<p>لا طلبات</p>");
}
async function hideOrder(id) {
  if (!confirm("إزالة الطلب من القائمة؟ (تبقى الإحصائيات كما هي)")) return;
  try { await updateDoc(doc(db, "orders", id), { hidden: true }); toast("أُزيل من القائمة"); } catch (e) { toast("تعذّر الحفظ"); }
}
async function setFee(id) {
  const f = +$("#fe" + id).value; if (isNaN(f) || f < 0) return toast("رسوم غير صحيحة");
  const o = by("orders", id), total = o.shops.reduce((a, s) => a + s.sub, 0) + f;
  const msg = o.msg.replace(/رسوم التوصيل[^\n]*\nالإجمالي النهائي:[^\n]*/, "رسوم التوصيل: " + f + " ريال\nالإجمالي النهائي: " + total + " ريال");
  try { await updateDoc(doc(db, "orders", id), { fee: f, total, pend: false, msg }); toast("تم تحديد رسوم التوصيل"); } catch (e) { toast("تعذّر الحفظ"); }
}
async function setStatus(id, v) {
  try { const b = writeBatch(db); b.update(doc(db, "orders", id), { status: v }); D.shopOrders.filter(x => x.orderId == id).forEach(x => b.update(doc(db, "shopOrders", x.id), { status: v })); await b.commit(); toast("تم تحديث الحالة"); }
  catch (e) { toast("تعذّر الحفظ"); }
}
function backup() {
  const b = new Blob([JSON.stringify({ cats: D.cats, shops: D.shops, products: D.products, offers: D.offers, settings: S }, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "mada-backup-" + today() + ".json"; a.click();
}

/* ===== لوحة صاحب المحل ===== */
function panelV(m) {
  const s = myShop();
  if (!s) { m.innerHTML = `<div class="c">حسابك غير مربوط بمحل مفعّل. تواصل مع إدارة سوق مدى.</div>`; return; }
  const ps = D.products.filter(p => p.shopId == s.id), back = { t: "panel" };
  m.innerHTML = `<div class="hero2"><b>${esc(s.name)}</b><span>لوحة صاحب المحل — محلك فقط</span></div>
  <button onclick="edit('products','',{shopId:'${s.id}'},{t:'panel'})">+ إضافة منتج</button><button onclick="edit('offers','',{},{t:'panel'})">+ إضافة عرض</button><button class="s" onclick="enablePush()">تفعيل إشعارات الهاتف</button>
  <h3>منتجاتي</h3>` + (ps.map(p => `<div class="c"><b>${esc(p.name)}</b> ${offerOf(p) ? `<span class="badge">عرض ${offerOf(p).pc}%</span>` : ""}
    <div class="r"><input type="number" id="mq${p.id}" value="${p.price}"><button class="x" onclick="qPrice('${p.id}')">حفظ السعر</button></div>
    <div class="r"><button class="s" onclick="qAvail('${p.id}',${p.avail === false})">${p.avail === false ? "جعله متوفراً" : "إيقاف التوفر"}</button><button class="s" onclick="edit('products','${p.id}',{},{t:'panel'})">تعديل</button></div></div>`).join("") || "<p>لا منتجات بعد</p>")
    + `<h3>طلبات محلي</h3>` + ([...D.shopOrders].sort((a, b) => b.at - a.at).map(o => `<div class="c">${new Date(o.at).toLocaleString("ar")}<br>${o.items.map(i => esc(i.n) + " × " + i.q).join("<br>")}<div class="p">${money(o.sub)}</div>
    <select onchange="shopStatus('${o.id}',+this.value)">${ST.slice(0, 4).map((x, i) => `<option value="${i}" ${o.status == i ? "selected" : ""}>${x}</option>`).join("")}</select></div>`).join("") || "<p>لا طلبات</p>");
}
async function qPrice(id) { const v = +$("#mq" + id).value; if (!(v > 0)) return toast("السعر غير صحيح"); try { await updateDoc(doc(db, "products", id), { price: v }); toast("تم حفظ السعر"); } catch (e) { toast("تعذّر الحفظ"); } }
async function qAvail(id, v) { try { await updateDoc(doc(db, "products", id), { avail: v }); } catch (e) { toast("تعذّر الحفظ"); } }
async function shopStatus(id, v) { try { await updateDoc(doc(db, "shopOrders", id), { status: v }); toast("تم التحديث"); } catch (e) { toast("تعذّر الحفظ"); } }

/* ===== إشعارات الهاتف (المرحلة 2 — تحتاج Blaze + Functions) ===== */
async function enablePush() {
  try {
    if (!CFG.vapidKey) return toast("الإشعارات الفورية تحتاج المرحلة 2 (انظر README)");
    const { getMessaging, getToken } = await import("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js");
    if (await Notification.requestPermission() != "granted") return toast("لم يتم السماح بالإشعارات");
    const reg = await navigator.serviceWorker.register("firebase-messaging-sw.js?cfg=" + encodeURIComponent(JSON.stringify(CFG.firebase)));
    const token = await getToken(getMessaging(app), { vapidKey: CFG.vapidKey, serviceWorkerRegistration: reg });
    await setDoc(doc(db, "fcmTokens", U.uid), { token, role: isAdmin ? "admin" : "owner", at: Date.now() }); toast("تم تفعيل الإشعارات");
  } catch (e) { toast("تعذّر التفعيل: " + (e.message || e)); }
}

Object.assign(window, { requestVerify, cancelVerify, verOk, verDel, go, add, dec, order, login, edit, back, saveForm, delItem, mkOwner, cancelOwner, resetPw, saveS, setFee, setStatus, hideOrder, backup,
  qPrice, qAvail, shopStatus, enablePush, render, toast, V: new Proxy({}, { get: (_, k) => V[k], set: (_, k, v) => (V[k] = v, true) }) });
