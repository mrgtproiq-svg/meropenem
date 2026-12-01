// موقف الميرونيم — v2.0
// Two modes: LOCAL (no Firebase config: single user, data on device)
//            CLOUD (Firebase: accounts, roles, multi-hospital, offline sync)
const CFG = window.MERO_CONFIG || {};
const FBV = "10.14.1";
const DOMAIN = "meropenem.app";
const MONTHS = ["كانون الثاني","شباط","آذار","نيسان","أيار","حزيران","تموز","آب","أيلول","تشرين الأول","تشرين الثاني","كانون الأول"];
const ROLE = {admin:"المدير",supervisor:"مسؤول سريرية",pharmacist:"صيدلاني ردهة",local:"مستخدم"};
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const show = (id, on = true) => { $(id).hidden = !on; };

const S = {
  mode: CFG.firebase ? "cloud" : "local",
  profile: null, uid: null, cfg: null,
  hospitals: [], users: [], entries: [],
  month: "", wardF: "", hospF: "", q: "",
  editId: null, manualQ: false,
  form: { gender: "", dose: "1000", freq: "3", cs: "لا", chgDose: "500", chgFreq: "3" }, chgOn: false, warnF: false,
  pending: false, settingUp: false, entered: false, dataKey: "",
};

/* ---------------- UI helpers ---------------- */
function toast(t) { const e = $("toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 2600); }
function confirmSheet(title, desc, yes = "تأكيد", danger = false, no = "تراجع") {
  return new Promise(res => {
    $("shT").textContent = title; $("shD").textContent = desc || ""; $("shYes").textContent = yes; $("shNo").textContent = no;
    $("shYes").className = "btn pri"; $("shYes").style.background = danger ? "var(--bad)" : "";
    show("sheet"); $("toast").classList.remove("on");
    const done = v => { show("sheet", false); $("shYes").onclick = $("shNo").onclick = null; res(v); };
    $("shYes").onclick = () => done(true); $("shNo").onclick = () => done(false);
  });
}
$("sheet").onclick = e => { if (e.target.id === "sheet") $("shNo").click(); };
const T0 = Date.now();
function screen(id) {
  const wait = 1400 - (Date.now() - T0);
  if (id !== "splash" && wait > 0 && !screen.shown) { clearTimeout(screen.t); screen.t = setTimeout(() => screen(id), wait); return; }
  if (id !== "splash") screen.shown = true;
  ["splash","login","setup","blocked","app"].forEach(s => show(s, s === id));
  if (id === "app") renderAll();
}
function setSync() {
  const el = $("sync"); if (S.mode === "local") { el.className = "sync"; el.lastChild.textContent = "على الجهاز"; return; }
  const on = navigator.onLine;
  el.className = "sync" + (!on ? " off" : S.pending ? " pend" : "");
  el.lastChild.textContent = !on ? (S.pending ? "أوفلاين · بانتظار الرفع" : "أوفلاين") : (S.pending ? "جاري الرفع" : "متزامن");
}
addEventListener("online", setSync); addEventListener("offline", setSync);

/* ---------------- clinical helpers ---------------- */
const norm = s => String(s || "").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
function autoQ(days, dose, freq, chg) {
  const o = { q1: 0, q5: 0 }, add = (dz, n) => { if (dz === "1000") o.q1 += n; else o.q5 += n; };
  days = +days || 0; freq = +freq || 0;
  if (chg && chg.day > 0 && chg.day < days) { add(dose, chg.day * freq); add(chg.dose, (days - chg.day) * (+chg.freq || 0)); }
  else add(dose, days * freq);
  return o;
}
const qTxt = o => [o.q1 ? o.q1 + " × 1g" : "", o.q5 ? o.q5 + " × 500mg" : ""].filter(Boolean).join(" + ") || "0";
function checks(e) {
  const w = [];
  if (!(e.age >= 1 && e.age <= 100)) w.push("العمر " + e.age + "؟");
  if (e.days > 60) w.push("الرقود " + e.days + " يوم؟");
  if (!(e.q1 || 0) && !(e.q5 || 0)) w.push("الكمية صفر");
  else { const a = autoQ(e.days, e.dose, e.freq, e.chg); if (a.q1 !== (e.q1 || 0) || a.q5 !== (e.q5 || 0)) w.push("كمية معدّلة (" + qTxt(e) + ") تختلف عن المحسوبة (" + qTxt(a) + ")"); }
  if (e.dose === "500" && e.freq === "1" && !e.chg) w.push("500mg مرة واحدة يومياً غير معتادة");
  return w;
}
function dupOf(e) { const n = norm(e.name); return S.entries.find(x => x.id !== e.id && x.month === e.month && norm(x.name) === n && (x.hospitalId || "") === (e.hospitalId || "")); }
const nextMonth = m => { let y = +m.slice(0, 4), mo = +m.slice(5) + 1; if (mo > 12) { mo = 1; y++; } return y + "-" + String(mo).padStart(2, "0"); };
const prevMonth = m => { let y = +m.slice(0, 4), mo = +m.slice(5) - 1; if (mo < 1) { mo = 12; y--; } return y + "-" + String(mo).padStart(2, "0"); };
const allEntries = () => S.mode === "local" ? local.data.entries : S.entries;

/* ---------------- month selectors ---------------- */
(() => {
  const now = new Date(), y = now.getFullYear();
  $("mSel").innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join("");
  $("ySel").innerHTML = [y - 1, y, y + 1].map(v => `<option>${v}</option>`).join("");
  $("mSel").value = String(now.getMonth() + 1); $("ySel").value = String(y);
  S.month = y + "-" + String(now.getMonth() + 1).padStart(2, "0");
  const ch = () => { if (S.editId) resetForm(); S.month = $("ySel").value + "-" + String($("mSel").value).padStart(2, "0"); store.watchMonth(); renderAll(); paintMonth(); };
  $("mSel").onchange = ch; $("ySel").onchange = ch;
})();

/* ---------------- tabs ---------------- */
document.querySelectorAll(".tabs button,#deskTabs button").forEach(b => b.onclick = () => tab(b.dataset.tab));
document.body.dataset.tab = "vEntry";
function tab(id) {
  if (id === "vList" && matchMedia("(min-width:1100px)").matches) id = "vEntry";
  ["vEntry","vList","vAdmin","vMe"].forEach(v => show(v, v === id)); document.body.dataset.tab = id;
  document.querySelectorAll("#deskTabs button").forEach(b => { if (b.dataset.tab === id || (id === "vList" && b.dataset.tab === "vEntry")) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  document.querySelectorAll(".tabs button").forEach(b => { if (b.dataset.tab === id) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  scrollTo(0, 0);
}

/* ---------------- scope helpers ---------------- */
const P = () => S.profile || {};
const hospById = id => S.hospitals.find(h => h.id === id);
function myHospitals() { return P().role === "admin" ? S.hospitals : S.hospitals.filter(h => h.id === P().hospitalId); }
function wardsOf(hid) { return (hospById(hid)?.wards) || []; }

/* ================= LOCAL STORE ================= */
const LS = "mero-v2";
const local = {
  data: { entries: [], settings: { dept: "صحة الكرخ", hosp: "اليرموك التعليمي" } },
  load() { try { const o = JSON.parse(localStorage.getItem(LS) || "null"); if (o) this.data = Object.assign(this.data, o); } catch (e) {}
           try { const v1 = JSON.parse(localStorage.getItem("mero-v1") || "null"); if (v1 && v1.entries && !this.data.migrated) { const ids = new Set(this.data.entries.map(e => e.id)); v1.entries.forEach(e => !ids.has(e.id) && this.data.entries.push(e)); this.data.migrated = true; this.persist(); } } catch (e) {} },
  persist() { try { localStorage.setItem(LS, JSON.stringify(this.data)); return true; } catch (e) { toast("تعذّر الحفظ — مساحة المتصفح ممتلئة"); return false; } },
};

/* ================= STORE (facade) ================= */
let fb = null; // firebase modules when cloud
const store = {
  unsubE: null,
  async start() {
    if (S.mode === "local") {
      local.load(); try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
      S.profile = { role: "local", name: "", hospitalId: "local" };
      S.hospitals = [{ id: "local", name: local.data.settings.hosp, dept: local.data.settings.dept, wards: [] }];
      this.watchMonth(); enterApp(); return;
    }
    try { await cloudInit(); } catch (e) { console.error(e); $("splashMsg").textContent = "تعذّر تحميل النظام. يحتاج التشغيل الأول اتصالاً بالإنترنت."; }
  },
  watchMonth() {
    if (S.mode === "local") { S.entries = local.data.entries.filter(e => e.month === S.month); return; }
    cloudWatchEntries();
  },
  newId() { return S.mode === "local" ? "e" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) : fb.fs.doc(fb.fs.collection(fb.db, "entries")).id; },
  save(rec) {
    if (S.mode === "local") {
      const i = local.data.entries.findIndex(e => e.id === rec.id);
      if (i >= 0) local.data.entries[i] = rec; else local.data.entries.push(rec);
      if (!local.persist()) return false; this.watchMonth(); renderAll(); return true;
    }
    fb.fs.setDoc(fb.fs.doc(fb.db, "entries", rec.id), rec).catch(e => toast("رُفض الحفظ: " + errMsg(e)));
    trackPending(); return true;
  },
  remove(id) {
    if (S.mode === "local") { local.data.entries = local.data.entries.filter(e => e.id !== id); local.persist(); this.watchMonth(); renderAll(); return; }
    fb.fs.deleteDoc(fb.fs.doc(fb.db, "entries", id)).catch(e => toast("رُفض الحذف: " + errMsg(e))); trackPending();
  },
};

/* ================= CLOUD ================= */
function trackPending() {
  if (!fb) return; S.pending = true; setSync();
  const t = ++trackPending.n; fb.fs.waitForPendingWrites(fb.db).then(() => { if (t === trackPending.n) { S.pending = false; setSync(); } }).catch(() => {});
}
trackPending.n = 0;
function errMsg(e) {
  const c = (e && e.code) || "";
  return ({
    "auth/invalid-credential": "اسم المستخدم أو كلمة المرور غير صحيحة", "auth/wrong-password": "كلمة المرور غير صحيحة", "auth/user-not-found": "المستخدم غير موجود",
    "auth/invalid-email": "اسم المستخدم غير صالح", "auth/email-already-in-use": "اسم المستخدم مستخدم سابقاً", "auth/weak-password": "كلمة المرور قصيرة (6 أحرف على الأقل)",
    "auth/network-request-failed": "لا يوجد اتصال بالإنترنت", "auth/too-many-requests": "محاولات كثيرة، انتظر قليلاً ثم حاول", "auth/requires-recent-login": "سجّل خروج ودخول من جديد ثم حاول",
    "permission-denied": "ليست لديك صلاحية لهذا الإجراء", "unavailable": "السيرفر غير متاح حالياً",
  })[c] || (e && e.message) || "خطأ غير معروف";
}
const toEmail = u => u.trim().toLowerCase() + "@" + DOMAIN;
const validUser = u => /^[a-z0-9._-]{3,30}$/i.test(u.trim());

async function cloudInit() {
  const base = `https://www.gstatic.com/firebasejs/${FBV}/`;
  const [app, auth, fs] = await Promise.all([import(base + "firebase-app.js"), import(base + "firebase-auth.js"), import(base + "firebase-firestore.js")]);
  const a = app.initializeApp(CFG.firebase);
  let db;
  try { db = fs.initializeFirestore(a, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }); }
  catch (e) { db = fs.getFirestore(a); }
  let au; try { au = auth.initializeAuth(a, { persistence: [auth.indexedDBLocalPersistence, auth.browserLocalPersistence] }); } catch (e) { au = auth.getAuth(a); }
  fb = { app, auth, fs, a, db, au };
  // public config (exists? accounts enabled?)
  fs.onSnapshot(fs.doc(db, "config", "app"), snap => { S.cfg = snap.exists() ? snap.data() : null; $("toSetup").hidden = !!S.cfg || snap.metadata.fromCache; gate(); renderAdmin(); }, () => {});
  auth.onAuthStateChanged(fb.au, user => {
    S.uid = user ? user.uid : null;
    if (store.unsubP) { store.unsubP(); store.unsubP = null; }
    stopData();
    if (!user) { S.profile = null; S.entered = false; screen("login"); return; }
    store.unsubP = fs.onSnapshot(fs.doc(db, "users", user.uid), snap => {
      if (!snap.exists() && snap.metadata.fromCache) { if (!S.entered) { $("splashMsg").textContent = "بانتظار الاتصال لتحميل الحساب…"; screen("splash"); } return; }
      S.profile = snap.exists() ? snap.data() : { missing: true };
      gate();
    }, e => { if (e.code === "unavailable" || !S.uid) return; S.profile = { missing: true }; gate(); });
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  });
}
let dataOn = false;
function gate() {
  if (S.mode !== "cloud" || !S.uid || S.settingUp) return;
  const p = S.profile; if (!p) return;
  let why = "";
  if (p.missing) why = "هذا الحساب غير مسجل بالنظام. تواصل مع المدير.";
  else if (p.active === false) why = "حسابك موقوف من قبل المدير.";
  else if (p.role !== "admin" && S.cfg && S.cfg.accountsEnabled === false) why = "حسابات المستخدمين موقفة حالياً من قبل المدير.";
  if (why) { stopData(); S.entered = false; $("bD").textContent = why; screen("blocked"); return; }
  const key = [p.role, p.hospitalId, p.ward].join("|");
  if (!dataOn || key !== S.dataKey) { stopData(); S.dataKey = key; startData(); }
  if (!S.entered) { S.entered = true; enterApp(); } else { fillPlace(); renderAll(); }
}
function startData() {
  dataOn = true; const { fs, db } = fb;
  store.unsubH = fs.onSnapshot(fs.collection(db, "hospitals"), s => { S.hospitals = s.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar")); fillPlace(); renderAll(); }, e => console.warn(e));
  if (P().role === "admin") store.unsubU = fs.onSnapshot(fs.collection(db, "users"), s => { S.users = s.docs.map(d => ({ id: d.id, ...d.data() })); renderAdmin(); }, e => console.warn(e));
  cloudWatchEntries();
}
function stopData() {
  dataOn = false;
  ["unsubH","unsubU","unsubE"].forEach(k => { if (store[k]) { store[k](); store[k] = null; } });
  S.entries = []; S.hospitals = []; S.users = [];
}
function cloudWatchEntries() {
  if (!fb || !dataOn) return;
  const { fs, db } = fb, p = P();
  if (store.unsubE) { store.unsubE(); store.unsubE = null; }
  const c = [fs.where("month", "==", S.month)];
  if (p.role !== "admin") c.push(fs.where("hospitalId", "==", p.hospitalId || "-"));
  if (p.role === "pharmacist") c.push(fs.where("ward", "==", p.ward || "-"));
  store.unsubE = fs.onSnapshot(fs.query(fs.collection(db, "entries"), ...c), { includeMetadataChanges: true }, s => {
    S.entries = s.docs.map(d => d.data()); if (s.metadata.hasPendingWrites) S.pending = true; setSync(); renderAll();
  }, e => { if (S.uid) toast("تعذّر قراءة الحالات: " + errMsg(e)); });
}

/* login / setup / logout */
$("loginF").onsubmit = async ev => {
  ev.preventDefault(); $("lErr").textContent = "";
  const u = $("lU").value, p = $("lP").value;
  if (!validUser(u) || !p) { $("lErr").textContent = "أدخل اسم المستخدم وكلمة المرور"; return; }
  $("lBtn").disabled = true;
  try { await fb.auth.signInWithEmailAndPassword(fb.au, toEmail(u), p); }
  catch (e) { $("lErr").textContent = errMsg(e); }
  $("lBtn").disabled = false;
};
$("toSetup").onclick = () => screen("setup");
$("setupF").onsubmit = async ev => {
  ev.preventDefault(); $("suErr").textContent = "";
  const n = $("suN").value.trim(), u = $("suU").value.trim(), p = $("suP").value;
  if (!n || !validUser(u)) { $("suErr").textContent = "اكتب الاسم واسم مستخدم إنكليزي (3 أحرف أو أكثر)"; return; }
  S.settingUp = true;
  try {
    const cred = await fb.auth.createUserWithEmailAndPassword(fb.au, toEmail(u), p);
    const b = fb.fs.writeBatch(fb.db);
    b.set(fb.fs.doc(fb.db, "users", cred.user.uid), { name: n, username: u.toLowerCase(), role: "admin", hospitalId: "", ward: "", active: true, createdAt: Date.now() });
    b.set(fb.fs.doc(fb.db, "config", "app"), { adminUid: cred.user.uid, accountsEnabled: true, createdAt: Date.now() });
    await b.commit();
    S.settingUp = false; gate();
    toast("تم إعداد النظام. أضف أول مستشفى من تبويب الإدارة.");
  } catch (e) { S.settingUp = false; $("suErr").textContent = errMsg(e); }
};
const logout = async () => {
  if (S.pending) { await confirmSheet("توجد حالات لم تُرفع بعد", "اتصل بالإنترنت وانتظر حتى تظهر «متزامن» ثم سجّل الخروج، حتى لا تضيع الحالات.", "حسناً"); return; }
  if (!(await confirmSheet("تسجيل خروج؟", "تُمسح نسخة البيانات المحفوظة على هذا الجهاز، وتبقى محفوظة في النظام."))) return;
  S.uid = null; stopData();
  try { await fb.auth.signOut(fb.au); await fb.fs.terminate(fb.db); await fb.fs.clearIndexedDbPersistence(fb.db); } catch (e) {}
  location.reload();
};
$("outBtn").onclick = logout; $("bOut").onclick = () => fb.auth.signOut(fb.au);

/* ================= ENTER APP ================= */
function enterApp() {
  const p = P();
  screen("app");
  $("tabAdmin").hidden = p.role !== "admin"; $("dTabAdmin").hidden = p.role !== "admin"; tab(document.body.dataset.tab || "vEntry");
  show("outBtn", S.mode === "cloud"); show("pwCard", S.mode === "cloud"); show("localSet", S.mode === "local");
  fillPlace(); paintSeg(); recalc(true); renderAll(); setSync(); paintMonth();
}

/* ---------------- place (hospital/ward) selectors ---------------- */
function fillPlace() {
  const p = P(); if (!p.role) return;
  const showCard = S.mode === "cloud" && p.role !== "pharmacist";
  show("placeCard", showCard); show("hospWrap", p.role === "admin");
  const hs = myHospitals();
  const keepH = $("fHosp").value;
  $("fHosp").innerHTML = hs.map(h => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("") || `<option value="">— أضف مستشفى من الإدارة —</option>`;
  if (keepH && hs.some(h => h.id === keepH)) $("fHosp").value = keepH;
  else if (p.hospitalId && hs.some(h => h.id === p.hospitalId)) $("fHosp").value = p.hospitalId;
  fillWard();
  // ledger hospital filter (admin)
  show("scopeCard", p.role === "admin");
  if (p.role === "admin") {
    const k = S.hospF;
    $("lHosp").innerHTML = `<option value="">كل المستشفيات</option>` + hs.map(h => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("");
    $("lHosp").value = hs.some(h => h.id === k) ? k : "";
  }
  // app bar
  const h = hospById(p.hospitalId);
  $("abW").textContent = S.mode === "local" ? local.data.settings.hosp :
    [p.name, ROLE[p.role], p.role === "admin" ? "" : h?.name, p.role === "pharmacist" ? p.ward : ""].filter(Boolean).join(" · ");
  $("wardChip").textContent = p.role === "pharmacist" ? p.ward || "" : "";
}
function fillWard(sel) {
  const ws = wardsOf($("fHosp").value);
  const keep = sel ?? $("fWard").value;
  $("fWard").innerHTML = ws.length ? ws.map(w => `<option>${esc(w)}</option>`).join("") : `<option value="">— بدون ردهات —</option>`;
  if (keep && ws.includes(keep)) $("fWard").value = keep;
}
$("fHosp").onchange = () => fillWard();

/* ---------------- form ---------------- */
function paintSeg() { document.querySelectorAll("#frm .seg").forEach(g => g.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.v === S.form[g.dataset.k])))); }
document.querySelectorAll("#frm .seg").forEach(g => g.onclick = e => { const b = e.target.closest("button"); if (!b) return; S.form[g.dataset.k] = b.dataset.v; paintSeg(); g.classList.remove("bad"); if (g.dataset.k === "dose") { S.manualQ = false; recalc(true); } else if (["freq","chgDose","chgFreq"].includes(g.dataset.k)) recalc(); });
function recalc(force) {
  const d = parseInt($("fDays").value, 10) || 0, chg = curChg();
  if (!S.manualQ || force) { const a = autoQ(d, S.form.dose, S.form.freq, chg); $("fQ1").value = a.q1 || ""; $("fQ5").value = a.q5 || ""; }
  const q1 = +$("fQ1").value || 0, q5 = +$("fQ5").value || 0;
  if (q1 && q5) { $("cBig").textContent = q1 + " + " + q5; $("cUnit").textContent = "فيال 1g + فيال 500mg"; }
  else if (q5) { $("cBig").textContent = q5; $("cUnit").textContent = "فيال 500mg"; }
  else { $("cBig").textContent = q1; $("cUnit").textContent = "فيال 1g"; }
  $("cLbl").innerHTML = S.manualQ ? 'كمية معدّلة يدوياً · <a href="#" id="cReset" style="color:inherit">إرجاع للحساب التلقائي</a>'
    : chg && chg.day < d ? esc(chg.day + " يوم " + (S.form.dose === "1000" ? "1g" : "500mg") + " ×" + S.form.freq + " ثم " + (d - chg.day) + " يوم " + (chg.dose === "1000" ? "1g" : "500mg") + " ×" + chg.freq)
    : (d ? S.form.freq + " × " + d + " يوم" : "التكرار × أيام الرقود");
  document.querySelectorAll("#dChips button").forEach(b => b.setAttribute("aria-pressed", String(+b.textContent === d)));
}
function curChg() { const day = parseInt($("fChgDay").value, 10); return S.chgOn && day > 0 ? { day, dose: S.form.chgDose, freq: S.form.chgFreq } : null; }
function setChg(on, c) {
  S.chgOn = on; show("chgBox", on); show("chgTog", !on);
  if (c) { $("fChgDay").value = c.day; S.form.chgDose = c.dose; S.form.chgFreq = c.freq; }
  else if (on && !$("fChgDay").value) { const d = parseInt($("fDays").value, 10) || 0; $("fChgDay").value = d > 1 ? Math.floor(d / 2) : 1; S.form.chgDose = S.form.dose === "1000" ? "500" : "1000"; S.form.chgFreq = S.form.freq; }
  if (!on) $("fChgDay").value = "";
  paintSeg(); recalc();
}
$("chgTog").onclick = () => { S.manualQ = false; setChg(true); };
$("chgDel").onclick = () => { S.manualQ = false; setChg(false); };
$("fChgDay").oninput = () => recalc();
$("cMinus").onclick = () => { $("fChgDay").value = Math.max(1, (parseInt($("fChgDay").value, 10) || 1) - 1); recalc(); };
$("cPlus").onclick = () => { $("fChgDay").value = (parseInt($("fChgDay").value, 10) || 0) + 1; recalc(); };
$("cLbl").onclick = e => { if (e.target.id !== "cReset") return; e.preventDefault(); S.manualQ = false; recalc(true); };
$("fDays").oninput = () => recalc();
$("dMinus").onclick = () => { $("fDays").value = Math.max(1, (parseInt($("fDays").value, 10) || 1) - 1); recalc(); };
$("dPlus").onclick = () => { $("fDays").value = (parseInt($("fDays").value, 10) || 0) + 1; recalc(); };
["fQ1","fQ5"].forEach(i => $(i).oninput = () => { S.manualQ = true; recalc(); });
function resetForm() {
  S.editId = null; S.manualQ = false;
  ["fName","fAge","fDx","fQ1","fQ5"].forEach(i => $(i).value = "");
  S.form.gender = ""; S.form.cs = "لا"; // dose, freq & days kept for speed
  S.chgOn = false; $("fChgDay").value = ""; show("chgBox", false); show("chgTog");
  paintSeg(); recalc(true); $("fErr").textContent = ""; show("editBanner", false); paintMonth();
}
$("cancelEdit").onclick = resetForm;
const ORDER = ["fName", "fAge", "fDx", "fDays"];
$("frm").addEventListener("keydown", e => { if (e.key !== "Enter") return; const i = ORDER.indexOf(e.target.id);
  if (i > -1 && i < ORDER.length - 1) { e.preventDefault(); $(ORDER[i + 1]).focus(); } else if (i === ORDER.length - 1) { e.preventDefault(); e.target.blur(); } });
addEventListener("focusin", e => { if (e.target.matches && e.target.matches("input.in,textarea.in")) document.body.classList.add("kb"); });
addEventListener("focusout", () => setTimeout(() => { const el = document.activeElement; if (!(el && el.matches && el.matches("input.in,textarea.in"))) document.body.classList.remove("kb"); }, 250));
$("dChips").onclick = e => { const b = e.target.closest("button"); if (!b) return; $("fDays").value = b.textContent; $("fDays").removeAttribute("aria-invalid"); recalc(); };
["fName","fAge","fDx","fDays"].forEach(i => $(i).addEventListener("input", () => $(i).removeAttribute("aria-invalid")));
function monthLabel() { return MONTHS[+S.month.slice(5) - 1] + " " + S.month.slice(0, 4); }
function paintMonth() {
  const n = new Date(), cur = n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0");
  $("saveBtn").textContent = (S.editId ? "حفظ التعديل" : "حفظ الحالة") + " · " + MONTHS[+S.month.slice(5) - 1];
  $("mWarn").hidden = S.month === cur || !!S.editId;
  $("mWarn").textContent = "تنبيه: الحالات الجديدة ستُسجَّل في شهر " + monthLabel() + " وليس الشهر الحالي.";
}
$("frm").onsubmit = async ev => {
  ev.preventDefault();
  const p = P(), name = $("fName").value.trim(), age = $("fAge").value.trim(), dx = $("fDx").value.trim(), days = $("fDays").value.trim();
  const miss = [], bad = [];
  if (!name) { miss.push("الاسم"); bad.push("fName"); } if (!S.form.gender) { miss.push("الجنس"); bad.push("gender"); }
  if (!age) { miss.push("العمر"); bad.push("fAge"); } if (!dx) { miss.push("التشخيص"); bad.push("fDx"); } if (!days) { miss.push("أيام الرقود"); bad.push("fDays"); }
  let hospitalId = "local", ward = "";
  if (S.mode === "cloud") {
    hospitalId = p.role === "admin" ? $("fHosp").value : p.hospitalId;
    ward = p.role === "pharmacist" ? p.ward : $("fWard").value;
    if (!hospitalId) miss.push("المستشفى");
  }
  if (miss.length) {
    const msg = "يرجى إكمال: " + miss.join("، "); $("fErr").textContent = msg; toast("يرجى إكمال " + miss.length + (miss.length === 1 ? " حقل" : " حقول"));
    bad.forEach(id => id === "gender" ? document.querySelector('.seg[data-k=gender]').classList.add("bad") : $(id).setAttribute("aria-invalid", "true"));
    const first = bad[0]; const el = first === "gender" ? document.querySelector('.seg[data-k=gender]') : $(first);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); if (first !== "gender") el.focus({ preventScroll: true }); }
    return; }
  const old = S.editId ? S.entries.find(e => e.id === S.editId) : null;
  if (S.editId && !old) { resetForm(); toast("الحالة لم تعد متاحة للتعديل"); return; }
  const rec = {
    id: S.editId || store.newId(), month: old ? old.month : S.month, hospitalId, ward,
    createdBy: old ? old.createdBy : (S.uid || "local"), createdAt: old ? old.createdAt : Date.now(), updatedAt: Date.now(),
    name, gender: S.form.gender, age: +age, dx, dose: S.form.dose, freq: S.form.freq, days: +days,
    q1: +$("fQ1").value || 0, q5: +$("fQ5").value || 0, cs: S.form.cs,
  };
  const chg = curChg(); if (chg && chg.day < rec.days) rec.chg = chg;
  const wasEdit = !!S.editId;
  const dup = dupOf(rec);
  if (dup && !wasEdit && !(await confirmSheet("المريض «" + dup.name + "» مسجّل مسبقاً هذا الشهر", dup.age + " سنة · " + dup.dx + " · " + dup.days + " يوم · " + qTxt(dup), "حفظ كحالة جديدة", false, "رجوع"))) return;
  const w = checks(rec);
  if (w.length && !(await confirmSheet("تحقّق قبل الحفظ", w.join(" · "), "حفظ رغم ذلك", false, "تصحيح"))) return;
  if (!store.save(rec)) return;
  resetForm(); toast(wasEdit ? "تم حفظ التعديل" : "تم حفظ: " + name + (S.mode === "cloud" && !navigator.onLine ? " (يُرفع عند عودة الاتصال)" : ""));
  if (wasEdit) tab("vList"); else $("fName").focus();
};
function editEntry(id) {
  const x = S.entries.find(e => e.id === id); if (!x) return;
  S.editId = id; $("fName").value = x.name || ""; $("fAge").value = x.age ?? ""; $("fDx").value = x.dx || ""; $("fDays").value = x.days ?? "";
  Object.assign(S.form, { gender: x.gender, dose: x.dose, freq: x.freq, cs: x.cs }); paintSeg();
  if (S.mode === "cloud" && P().role !== "pharmacist") { if (P().role === "admin") $("fHosp").value = x.hospitalId; fillWard(x.ward); }
  S.chgOn = !!x.chg; show("chgBox", !!x.chg); show("chgTog", !x.chg); $("fChgDay").value = x.chg ? x.chg.day : ""; if (x.chg) { S.form.chgDose = x.chg.dose; S.form.chgFreq = x.chg.freq; } paintSeg();
  const a = autoQ(x.days, x.dose, x.freq, x.chg); S.manualQ = a.q1 !== (x.q1 || 0) || a.q5 !== (x.q5 || 0);
  $("fQ1").value = x.q1 || ""; $("fQ5").value = x.q5 || ""; recalc();
  show("editBanner"); paintMonth(); tab("vEntry");
}

/* ---------------- ledger ---------------- */
function scoped() {
  let l = S.entries.filter(e => e.month === S.month);
  if (P().role === "admin" && S.hospF) l = l.filter(e => e.hospitalId === S.hospF);
  if (S.wardF) l = l.filter(e => (e.ward || "") === S.wardF);
  return l.sort((a, b) => (a.hospitalId || "").localeCompare(b.hospitalId || "") || (a.ward || "").localeCompare(b.ward || "", "ar") || a.createdAt - b.createdAt);
}
$("lHosp").onchange = () => { S.hospF = $("lHosp").value; S.wardF = ""; renderList(); };
$("q").oninput = () => { S.q = $("q").value.trim(); renderList(); };
function renderList() {
  const p = P(), all = scoped();
  const warnOf = e => { const w = checks(e); if (dupOf(e)) w.unshift("مكرر؟"); return w; };
  const W = new Map(all.map(e => [e.id, warnOf(e)])); const nW = all.filter(e => W.get(e.id).length).length;
  if (!nW) S.warnF = false;
  $("reviewBtn").hidden = !nW; $("reviewBtn").setAttribute("aria-pressed", String(S.warnF));
  $("reviewBtn").textContent = S.warnF ? "عرض كل الحالات (" + all.length + ")" : "⚠ مراجعة قبل الإرسال: " + (nW === 1 ? "حالة واحدة تحتاج تدقيق" : nW + (nW <= 10 ? " حالات" : " حالة") + " تحتاج تدقيق");
  const qn = norm(S.q);
  let shown = S.warnF ? all.filter(e => W.get(e.id).length) : all;
  if (qn) shown = shown.filter(e => norm(e.name).includes(qn) || norm(e.dx).includes(qn));
  if (S.mode === "local") { const lb = local.data.lastBackup, days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
    const need = local.data.entries.length >= 3 && (days == null || days >= 7);
    show("bkWarn", need); if (need) $("bkWarn").textContent = (days == null ? "لم تُحفظ أي نسخة احتياطية بعد" : "آخر نسخة احتياطية قبل " + days + " يوم") + " — احفظ نسخة من تبويب «حسابي»."; }
  $("sN").textContent = all.length;
  $("s1").textContent = all.reduce((s, e) => s + (+e.q1 || 0), 0);
  $("s5").textContent = all.reduce((s, e) => s + (+e.q5 || 0), 0);
  // ward filters & summary
  const multi = S.mode === "cloud" && p.role !== "pharmacist";
  let base = S.entries.filter(e => e.month === S.month); if (p.role === "admin" && S.hospF) base = base.filter(e => e.hospitalId === S.hospF);
  const wards = [...new Set(base.map(e => e.ward || ""))].filter(Boolean).sort((a, b) => a.localeCompare(b, "ar"));
  show("wardFilters", multi && wards.length > 1);
  $("wardFilters").innerHTML = [`<button type="button" data-w="" aria-pressed="${!S.wardF}">كل الردهات</button>`].concat(wards.map(w => `<button type="button" data-w="${esc(w)}" aria-pressed="${S.wardF === w}">${esc(w)}</button>`)).join("");
  show("wardSum", multi && wards.length > 0 && !S.wardF);
  $("wardRows").innerHTML = wards.map(w => { const l = base.filter(e => e.ward === w); return `<div class="wardrow"><span>${esc(w)}</span><b>${l.length} مريض · <bdi dir="ltr">${l.reduce((s, e) => s + (+e.q1 || 0), 0)} × 1g</bdi> · <bdi dir="ltr">${l.reduce((s, e) => s + (+e.q5 || 0), 0)} × 500mg</bdi></b></div>`; }).join("");
  $("listH").textContent = "حالات " + MONTHS[+S.month.slice(5) - 1] + " " + S.month.slice(0, 4);
  const showH = p.role === "admin" && !S.hospF;
  $("list").innerHTML = shown.length ? shown.map((e, i) => {
    const q = [e.q1 ? e.q1 + " × 1g" : "", e.q5 ? e.q5 + " × 500mg" : ""].filter(Boolean).join(" + ") || "0";
    const place = [showH ? hospById(e.hospitalId)?.name : "", multi ? e.ward : ""].filter(Boolean).join(" · ");
    return `<div class="ent"><div class="n">${i + 1}</div><div class="m" data-ed="${esc(e.id)}"><div class="t">${esc(e.name)}</div>
      <div class="d">${esc(e.gender)} · ${esc(e.age)} سنة · ${esc(e.dx)}${place ? " · " + esc(place) : ""}</div>
      <div class="tags"><span class="tag" dir="ltr">${e.dose === "1000" ? "1 g" : "500 mg"}</span><span class="tag" dir="ltr">1×${esc(e.freq)}</span><span class="tag">${esc(e.days)} يوم</span>${e.cs === "نعم" ? '<span class="tag">فحص حساسية ✓</span>' : ""}${e.chg ? '<span class="tag">تغيّرت الجرعة يوم ' + esc(e.chg.day) + '</span>' : ""}${W.get(e.id).map(t => '<span class="tag w">' + esc(t) + '</span>').join("")}</div></div>
      <div class="qty">${e.q1 && e.q5 ? `<b>${e.q1}+${e.q5}</b><span dir="ltr">1g+500mg</span>` : e.q5 ? `<b>${e.q5}</b><span dir="ltr">500mg</span>` : `<b>${e.q1 || 0}</b><span dir="ltr">1g</span>`}</div>
      <div class="a">      <button type="button" data-co="${esc(e.id)}" aria-label="ترحيل للشهر التالي" title="ترحيل للشهر التالي"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 12H6M11 7l-5 5 5 5"/></svg></button>
      <button type="button" data-del="${esc(e.id)}" aria-label="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg></button></div></div>`;
  }).join("") : (S.q ? `<div class="empty">لا توجد نتائج مطابقة.</div>` : `<div class="empty"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>لا توجد حالات مسجّلة لشهر ${esc(monthLabel())}.<br><button type="button" class="btn sec" data-go="vEntry">إضافة أول حالة</button></div>`);
  renderDx();
}
const DX_SEED = ["Sepsis", "Intra-abdominal infection", "Peritonitis", "Perforated viscus", "Diabetic foot", "Post-op wound infection"];
function renderDx() {
  const cnt = new Map(); allEntries().forEach(e => { if (e.dx) cnt.set(e.dx, (cnt.get(e.dx) || 0) + 1); });
  const ranked = [...cnt.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  const top = [...new Set(ranked.concat(DX_SEED))].slice(0, 6);
  $("dxChips").innerHTML = top.map(d => `<button type="button" dir="auto">${esc(d)}</button>`).join("");
  $("dxList").innerHTML = ranked.slice(0, 100).map(d => `<option value="${esc(d)}">`).join("");
}
$("dxChips").onclick = e => { const b = e.target.closest("button"); if (!b) return; $("fDx").value = b.textContent; $("fDx").removeAttribute("aria-invalid"); };
$("reviewBtn").onclick = () => { S.warnF = !S.warnF; renderList(); };
function carryOver(id) {
  const x = S.entries.find(e => e.id === id); if (!x) return;
  const nm = nextMonth(x.month); resetForm();
  $("ySel").value = nm.slice(0, 4); if (![...$("ySel").options].some(o => o.value === nm.slice(0, 4))) $("ySel").add(new Option(nm.slice(0, 4)));
  $("ySel").value = nm.slice(0, 4); $("mSel").value = String(+nm.slice(5)); $("mSel").onchange();
  $("fName").value = x.name; $("fAge").value = x.age; $("fDx").value = x.dx;
  Object.assign(S.form, { gender: x.gender, dose: x.chg ? x.chg.dose : x.dose, freq: x.chg ? x.chg.freq : x.freq, cs: x.cs });
  if (S.mode === "cloud" && P().role !== "pharmacist") { if (P().role === "admin") $("fHosp").value = x.hospitalId; fillWard(x.ward); }
  $("fDays").value = ""; paintSeg(); recalc(true); tab("vEntry");
  toast("تم نقل بيانات " + x.name + " إلى " + monthLabel() + " — أدخل أيام الرقود لهذا الشهر"); $("fDays").focus();
}
$("fName").addEventListener("blur", async () => {
  const n = norm($("fName").value); if (!n || S.editId || S.mode !== "local") return;
  const pm = prevMonth(S.month), hit = local.data.entries.find(e => e.month === pm && norm(e.name) === n);
  if (!hit || $("fAge").value || $("fDx").value) return;
  if (await confirmSheet("«" + hit.name + "» مسجّل في " + MONTHS[+pm.slice(5) - 1], "ملء بياناته (العمر، التشخيص، الجرعة) لمتابعة العلاج هذا الشهر؟", "ملء البيانات", false, "لا")) {
    $("fAge").value = hit.age; $("fDx").value = hit.dx; Object.assign(S.form, { gender: hit.gender, dose: hit.chg ? hit.chg.dose : hit.dose, freq: hit.chg ? hit.chg.freq : hit.freq, cs: hit.cs }); paintSeg(); recalc(true); $("fDays").focus(); }
});
$("wardFilters").onclick = e => { const b = e.target.closest("[data-w]"); if (!b) return; S.wardF = b.dataset.w; renderList(); };
$("list").onclick = async e => {
  const ed = e.target.closest("[data-ed]"), dl = e.target.closest("[data-del]");
  const go = e.target.closest("[data-go]"); if (go) { tab(go.dataset.go); $("fName").focus(); return; }
  const co = e.target.closest("[data-co]");
  if (co) { carryOver(co.dataset.co); return; }
  if (ed) editEntry(ed.dataset.ed);
  if (dl) { const x = S.entries.find(v => v.id === dl.dataset.del); if (!x) return;
    if (await confirmSheet("حذف " + (x.name || "الحالة") + "؟", "لا يمكن التراجع عن الحذف.", "حذف", true)) { store.remove(x.id); if (S.editId === x.id) resetForm(); toast("تم حذف الحالة"); } }
};

/* ---------------- export (ministry template) ---------------- */
const xe = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const cS = (r, s, v) => v === "" || v == null ? `<c r="${r}" s="${s}"/>` : `<c r="${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
const cN = (r, s, v) => v === "" || v == null || isNaN(v) ? `<c r="${r}" s="${s}"/>` : `<c r="${r}" s="${s}"><v>${+v}</v></c>`;
async function buildXlsx(list) {
  const bin = Uint8Array.from(atob(window.MERO_TPL), c => c.charCodeAt(0));
  const zip = await JSZip.loadAsync(bin), path = "xl/worksheets/sheet2.xml";
  let xml = await zip.file(path).async("string");
  const m = +S.month.slice(5);
  const rows = list.map((e, i) => {
    const r = i + 2, h = S.mode === "local" ? { name: local.data.settings.hosp, dept: local.data.settings.dept } : (hospById(e.hospitalId) || {});
    return `<row r="${r}" spans="1:13" ht="15" customHeight="1">` + cN("A" + r, 11, m) + cS("B" + r, 9, h.dept || "") + cS("C" + r, 9, h.name || "") +
      cS("D" + r, 13, e.name) + cS("E" + r, 13, e.gender) + cN("F" + r, 21, e.age) + cS("G" + r, 13, e.dx) + cS("H" + r, 12, e.dose === "1000" ? "1g" : "500mg") +
      cS("I" + r, 23, "1*" + e.freq) + cN("J" + r, 22, e.days) + cN("K" + r, 23, e.q1 || "") + cN("L" + r, 13, e.q5 || "") + cS("M" + r, 10, e.cs) + `</row>`;
  }).join("");
  zip.file(path, xml.replace("%%ROWS%%", rows).replace("%%LAST%%", String(Math.max(1, list.length + 1))));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
function exportName() {
  const p = P(); let place = "";
  if (S.mode === "local") place = local.data.settings.hosp;
  else if (p.role === "admin") place = S.hospF ? hospById(S.hospF)?.name : "كل المستشفيات";
  else place = hospById(p.hospitalId)?.name || "";
  if (S.wardF) place += " - " + S.wardF; else if (p.role === "pharmacist") place += " - " + (p.ward || "");
  return ("موقف الميرونيم - " + place + " - " + MONTHS[+S.month.slice(5) - 1] + " " + S.month.slice(0, 4)).replace(/[\\/:*?"<>|]/g, "-") + ".xlsx";
}
let pendingShare = null;
async function saveFile(name, blob, share) {
  if (window.claude && claude.use) { // running inside the Claude preview
    const dl = await claude.use("downloads").catch(() => null);
    if (!dl) { toast("التنزيل غير متاح بهذه المعاينة"); return; }
    try { await dl.save({ filename: name, data: blob }); toast("تم حفظ الملف"); } catch (e) { if (e?.code !== "declined") toast("ما تم التنزيل"); }
    return;
  }
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  if (share && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); pendingShare = null; }
    catch (e) { if (e.name === "NotAllowedError") { pendingShare = file; toast("الملف جاهز — اضغط «مشاركة الموقف» مرة ثانية"); } else if (e.name !== "AbortError") toast("تعذّرت المشاركة"); }
    return;
  }
  const url = URL.createObjectURL(blob), a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000); toast("تم حفظ الملف في مجلد التنزيلات");
}
async function doExport(share) {
  if (share && pendingShare) { const f = pendingShare; pendingShare = null; navigator.share({ files: [f] }).catch(e => { if (e.name !== "AbortError") toast("تعذّرت المشاركة"); }); return; }
  S.warnF = false; const l = scoped(); if (!l.length) { toast("لا توجد حالات للتصدير"); return; }
  const nW = l.filter(e => checks(e).length || dupOf(e)).length;
  if (nW && !(await confirmSheet((nW === 1 ? "توجد حالة واحدة تحتاج تدقيق" : "توجد " + nW + (nW <= 10 ? " حالات" : " حالة") + " تحتاج تدقيق"), "يُفضّل مراجعتها قبل الإرسال. الحالات معلّمة بالأصفر في السجل.", "تصدير على أي حال", false, "مراجعة"))) { S.warnF = true; renderList(); return; }
  try { await saveFile(exportName(), await buildXlsx(l), share); } catch (e) { console.error(e); toast("صار خطأ بتجهيز الملف"); }
}
const CAN_SHARE = !!(navigator.canShare && !(window.claude && claude.use) && matchMedia("(pointer:coarse)").matches && (() => { try { return navigator.canShare({ files: [new File(["x"], "t.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })] }); } catch (e) { return false; } })());
$("expBtn").textContent = CAN_SHARE ? "مشاركة الموقف" : "تصدير Excel";
$("shareBtn").textContent = "حفظ فقط"; $("shareBtn").hidden = !CAN_SHARE;
$("expBtn").onclick = () => doExport(CAN_SHARE);
$("shareBtn").onclick = () => doExport(false);

/* ---------------- admin ---------------- */
function renderAdmin() {
  if (P().role !== "admin") return;
  $("accToggle").checked = !S.cfg || S.cfg.accountsEnabled !== false;
  $("hCount").textContent = S.hospitals.length;
  $("hList").innerHTML = S.hospitals.length ? S.hospitals.map(h => `<div class="li"><div class="m"><div class="t">${esc(h.name)}</div><div class="d">${esc(h.dept)} · ${(h.wards || []).length} ردهة: ${esc((h.wards || []).join("، "))}</div></div><button type="button" data-he="${esc(h.id)}">تعديل</button></div>`).join("")
    : `<div class="empty" style="padding:12px">ما كو مستشفيات. أضف أول مستشفى.</div>`;
  const us = S.users.slice().sort((a, b) => (a.role === "admin" ? -1 : 0) - (b.role === "admin" ? -1 : 0) || (a.name || "").localeCompare(b.name || "", "ar"));
  $("uCount").textContent = us.length;
  $("uList").innerHTML = us.map(u => `<div class="li"><div class="m"><div class="t">${esc(u.name)} <span class="badge ${esc(u.role)}">${esc(ROLE[u.role] || u.role)}</span>${u.active === false ? ' <span class="badge off">موقوف</span>' : ""}</div>
    <div class="d" dir="auto">${esc(u.username)}${u.role !== "admin" ? " · " + esc(hospById(u.hospitalId)?.name || "—") + (u.role === "pharmacist" ? " · " + esc(u.ward) : "") : ""}</div></div>
    ${u.role === "admin" ? "" : `<button type="button" data-ut="${esc(u.id)}">${u.active === false ? "تفعيل" : "إيقاف"}</button>`}</div>`).join("");
  const hs = S.hospitals, keep = $("uH").value;
  $("uH").innerHTML = hs.map(h => `<option value="${esc(h.id)}">${esc(h.name)}</option>`).join("") || `<option value="">— أضف مستشفى أولاً —</option>`;
  if (keep && hs.some(h => h.id === keep)) $("uH").value = keep;
  fillUW();
}
$("accToggle").onchange = async () => {
  const v = $("accToggle").checked;
  if (!v && !(await confirmSheet("إيقاف حسابات المستخدمين؟", "كل الصيادلة والمسؤولين ما يكدرون يدخلون لحد ما ترجع تفعلها. بياناتهم تبقى محفوظة.", "إيقاف", true))) { $("accToggle").checked = true; return; }
  fb.fs.updateDoc(fb.fs.doc(fb.db, "config", "app"), { accountsEnabled: v }).then(() => toast(v ? "تم تفعيل الحسابات" : "تم إيقاف الحسابات")).catch(e => { toast(errMsg(e)); $("accToggle").checked = !v; });
};
$("hList").onclick = e => { const b = e.target.closest("[data-he]"); if (!b) return; const h = hospById(b.dataset.he); if (!h) return;
  $("hId").value = h.id; $("hN").value = h.name; $("hD").value = h.dept || ""; $("hW").value = (h.wards || []).join("\n"); $("hBtn").textContent = "حفظ التعديل";
  $("hF").closest("details").open = true; $("hN").focus(); };
$("hF").onsubmit = ev => {
  ev.preventDefault(); $("hErr").textContent = "";
  const name = $("hN").value.trim(), dept = $("hD").value.trim(), wards = [...new Set($("hW").value.split("\n").map(s => s.trim()).filter(Boolean))];
  if (!name || !dept) { $("hErr").textContent = "اكتب اسم المستشفى والدائرة"; return; }
  const id = $("hId").value || fb.fs.doc(fb.fs.collection(fb.db, "hospitals")).id;
  fb.fs.setDoc(fb.fs.doc(fb.db, "hospitals", id), { name, dept, wards }).catch(e => toast(errMsg(e))); trackPending();
  $("hF").reset(); $("hId").value = ""; $("hBtn").textContent = "حفظ المستشفى"; $("hF").closest("details").open = false; toast("تم حفظ المستشفى");
};
let uRole = "pharmacist";
$("uRole").onclick = e => { const b = e.target.closest("button"); if (!b) return; uRole = b.dataset.v; $("uRole").querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x === b))); fillUW(); };
function fillUW() { show("uWWrap", uRole === "pharmacist"); const ws = wardsOf($("uH").value); $("uW").innerHTML = ws.map(w => `<option>${esc(w)}</option>`).join("") || `<option value="">— أضف ردهات للمستشفى —</option>`; }
$("uH").onchange = fillUW;
$("uF").onsubmit = async ev => {
  ev.preventDefault(); $("uErr").textContent = "";
  const name = $("uN").value.trim(), u = $("uU").value.trim(), pw = $("uP").value, hid = $("uH").value, ward = uRole === "pharmacist" ? $("uW").value : "";
  if (!name || !validUser(u)) { $("uErr").textContent = "اكتب الاسم واسم مستخدم إنكليزي (حروف وأرقام، 3 أو أكثر)"; return; }
  if (pw.length < 6) { $("uErr").textContent = "كلمة المرور 6 أحرف على الأقل"; return; }
  if (!hid) { $("uErr").textContent = "اختر المستشفى"; return; }
  if (uRole === "pharmacist" && !ward) { $("uErr").textContent = "اختر الردهة"; return; }
  if (!navigator.onLine) { $("uErr").textContent = "إنشاء الحسابات يحتاج إنترنت"; return; }
  $("uBtn").disabled = true;
  let sec;
  try {
    sec = fb.app.initializeApp(CFG.firebase, "sec" + Date.now());
    const sa = fb.auth.initializeAuth(sec, { persistence: fb.auth.inMemoryPersistence });
    const cred = await fb.auth.createUserWithEmailAndPassword(sa, toEmail(u), pw);
    await fb.auth.signOut(sa);
    await fb.fs.setDoc(fb.fs.doc(fb.db, "users", cred.user.uid), { name, username: u.toLowerCase(), role: uRole, hospitalId: hid, ward, active: true, createdAt: Date.now() });
    $("uF").reset(); fillUW(); $("uDet").open = false;
    toast("انشأ الحساب: " + u.toLowerCase());
  } catch (e) { $("uErr").textContent = errMsg(e); }
  finally { if (sec) fb.app.deleteApp(sec).catch(() => {}); $("uBtn").disabled = false; }
};
$("uList").onclick = async e => { const b = e.target.closest("[data-ut]"); if (!b) return; const u = S.users.find(x => x.id === b.dataset.ut); if (!u) return;
  const off = u.active !== false;
  if (off && !(await confirmSheet("إيقاف حساب " + u.name + "؟", "ما يكدر يدخل لحد ما تفعّله. حالاته تبقى محفوظة.", "إيقاف", true))) return;
  fb.fs.updateDoc(fb.fs.doc(fb.db, "users", u.id), { active: !off }).catch(er => toast(errMsg(er))); };

/* ---------------- me / settings / backup ---------------- */
function renderMe() {
  const p = P();
  $("meCard").innerHTML = S.mode === "local"
    ? `<h2>وضع الاستخدام الشخصي</h2><div class="note" style="margin:0">البيانات محفوظة على هذا الجهاز فقط. احفظ نسخة احتياطية بين فترة وفترة.</div>`
    : `<h2>${esc(p.name)} <span class="badge ${esc(p.role)}">${esc(ROLE[p.role] || "")}</span></h2><div class="note" style="margin:0" dir="auto">${esc(p.username)}${p.role !== "admin" ? " · " + esc(hospById(p.hospitalId)?.name || "") : ""}${p.role === "pharmacist" ? " · " + esc(p.ward) : ""}</div>`;
  if (S.mode === "local") { $("sDept").value = local.data.settings.dept; $("sHosp").value = local.data.settings.hosp; }
  const lb = local.data.lastBackup;
  $("bkNote").textContent = S.mode === "local" ? "تحفظ كل الحالات بملف يمكن استرجاعه على أي جهاز. " + (lb ? "آخر نسخة: " + new Date(lb).toLocaleDateString("ar-IQ") : "لم تُحفظ نسخة بعد.") : "تحفظ حالات الشهر المعروض بملف. البيانات محفوظة أصلاً في النظام.";
  $("rsLbl").hidden = S.mode !== "local";
  show("installCard", !matchMedia("(display-mode: standalone)").matches && !navigator.standalone);
}
$("sSave").onclick = () => { local.data.settings = { dept: $("sDept").value.trim() || "صحة الكرخ", hosp: $("sHosp").value.trim() || "اليرموك التعليمي" }; local.persist(); S.hospitals[0] = { id: "local", name: local.data.settings.hosp, dept: local.data.settings.dept, wards: [] }; fillPlace(); toast("تم الحفظ"); };
$("pwBtn").onclick = async () => { $("pwErr").textContent = ""; const v = $("pw1").value; if (v.length < 6) { $("pwErr").textContent = "6 أحرف على الأقل"; return; }
  try { await fb.auth.updatePassword(fb.au.currentUser, v); $("pw1").value = ""; toast("تغيّرت كلمة المرور"); } catch (e) { $("pwErr").textContent = errMsg(e); } };
$("bkBtn").onclick = () => { if (S.mode === "local") { local.data.lastBackup = Date.now(); local.persist(); renderAll(); } const data = S.mode === "local" ? local.data : { month: S.month, entries: scoped() };
  saveFile("نسخة الميرونيم " + new Date().toISOString().slice(0, 10) + ".json", new Blob([JSON.stringify(data, null, 1)], { type: "application/json" })); };
$("rsIn").onchange = async () => { const f = $("rsIn").files[0]; if (!f) return;
  try { const o = JSON.parse(await f.text()); const inc = Array.isArray(o.entries) ? o.entries.filter(e => e && e.id && e.month) : [];
    if (!inc.length) throw 0;
    if (!(await confirmSheet("استرجاع " + inc.length + " حالة؟", "الحالات الموجودة تبقى، والمكررة تتحدّث من الملف."))) return;
    const map = new Map(local.data.entries.map(e => [e.id, e])); inc.forEach(e => map.set(e.id, e)); local.data.entries = [...map.values()];
    if (o.settings) local.data.settings = o.settings; local.persist(); store.watchMonth(); renderAll(); toast("تم الاسترجاع");
  } catch (e) { toast("الملف غير صالح"); } $("rsIn").value = ""; };
let deferredInstall = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); deferredInstall = e; show("instBtn"); });
$("instBtn").onclick = async () => { if (!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice.catch(() => {}); deferredInstall = null; show("instBtn", false); };

function renderAll() { if ($("app").hidden) return; renderList(); renderAdmin(); renderMe(); }

/* ---------------- boot ---------------- */
if ("serviceWorker" in navigator && !(window.claude && claude.use) && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  let hadCtrl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!hadCtrl) { hadCtrl = true; return; } if (!S.editId && !$("fName").value) location.reload(); });
}
store.start();
