/* =========================================================
   جمعية مصر بكرة للتنمية - منظومة الحضور
   قاعدة البيانات: Firebase (Auth + Cloud Firestore)
   كل العمليات تتم داخل التطبيق وتعمل بدون إنترنت.
   ========================================================= */
import * as DB from './data.js';
import { buildDashboard, isCadre, parseIds, studentsFromCSV, linkLegacyImport, tempPassword } from './logic.js';
import { officeSettings, initOffice, startOffice, stopOffice, renderOffice, setOfficeBadge, openForm, openSharedDoc } from './office.js';
import { sharedProgress } from './sharedlogic.js';
import { initCheckin, startCheckin, stopCheckin, pendingCheckins, currentWorkplace, currentShifts, currentCalendar, refreshWork, refreshUnverified, checkinAlerts } from './checkin.js';
import { offlineEnabled } from './checkinlogic.js';
import { buildXlsx } from './ooxml.js';
import { ORG, footerTextOf } from './doctemplates.js';
import { deliverXlsx } from './xlsxpreview.js';
import { initReportData } from './reportdataui.js';
import { initReport, renderReportBuilder, renderProgramFilters, setReportPeriod, reportBusy, openSharedReport, openSavedReport, setSharedList } from './report.js';
import { setSharedDocs } from './documents.js';
import { initPerf, refreshPerformance, renderChoicesAdmin } from './perf.js';

const LIBS = {
  chart: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.js',
  qrScanner: 'https://cdn.jsdelivr.net/npm/html5-qrcode@2.3.8/html5-qrcode.min.js',
  qrCode: 'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js'
};

const PROGRAMS_LIST = [
  { name: "تعليم", icon: "fa-book-reader", color: "#3b82f6" }, { name: "كمبيوتر", icon: "fa-laptop", color: "#8b5cf6" },
  { name: "رياضة", icon: "fa-futbol", color: "#22c55e" }, { name: "فن", icon: "fa-palette", color: "#ec4899" },
  { name: "صحة", icon: "fa-stethoscope", color: "#ef4444" }, { name: "تدريب", icon: "fa-chalkboard-teacher", color: "#f59e0b" },
  { name: "بروك", icon: "fa-project-diagram", color: "#6366f1" }, { name: "رحلة", icon: "fa-bus-alt", color: "#14b8a6" },
  { name: "حفلة", icon: "fa-glass-cheers", color: "#f43f5e" }, { name: "نشاط", icon: "fa-puzzle-piece", color: "#eab308" },
  { name: "معسكر", icon: "fa-campground", color: "#10b981" }, { name: "إجتماع", icon: "fa-users", color: "#64748b" }
];

const STORAGE = {
  theme: 'mb_theme',
  lastProgs: 'mb_last_programs',
  lastTeachers: 'mb_last_teachers',
  appearance: 'mb_appearance'
};

const ALL_TIME_START = '2013-01-01';

let currentUser = null;      // الملف الشخصي للمستخدم الحالي من Firestore
let dashboardData = null;    // { status, data } نفس الشكل القديم
let activeStudentFilters = new Set(['all']);
let visibleStudents = [];
let teachersCache = [];      // [{ uid, name }]
let absenceList = [];
let currentStudent = null;
let charts = {};
let qrScanner = null;
let appStarted = false;
let setupInProgress = false; // أثناء إنشاء أول مدير: الحساب يُنشأ قبل ملفه الشخصي

// البيانات الخام القادمة من Firestore (محدثة لحظياً)
const raw = { users: [], students: [], activities: [], leaves: [], attendance: [], performance: [] };
let unsubs = [];
let rangeUnsubs = [];
let cacheOnly = false;
let pendingCount = 0;

/* ================= أدوات مساعدة ================= */

const $ = (id) => document.getElementById(id);

/** حماية من حقن HTML: كل نص قادم من البيانات يمر من هنا قبل وضعه في الصفحة */
function esc(value) {
  return String(value ?? '').replace(/[&<>"'`]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[ch]));
}

function toISODate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function getLocalToday() { return toISODate(new Date()); }

function fmtDate(value) {
  if (!value) return '-';
  const d = new Date(value);
  return isNaN(d) ? String(value).split('T')[0] : d.toLocaleDateString('ar-EG');
}

function showLoader(show) { $('global-loader').style.display = show ? 'flex' : 'none'; }

/* قائمة الحساب (الصورة والاسم أعلى الصفحة) */
function toggleAccountMenu(force) {
  const m = $('account-menu');
  const open = force !== undefined ? force : m.classList.contains('hidden');
  m.classList.toggle('hidden', !open);
  document.querySelector('[data-action="account-menu"]').setAttribute('aria-expanded', open);
}
document.addEventListener('click', (e) => {
  const m = $('account-menu');
  if (!m || m.classList.contains('hidden') || e.target.closest('[data-action="account-menu"]')) return;
  if (e.target.closest('#account-menu') && !e.target.closest('[data-action]')) return;
  toggleAccountMenu(false);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('account-menu') && !$('account-menu').classList.contains('hidden')) toggleAccountMenu(false); });

let toastTimer = null;
function toast(message, type = '') {
  const el = $('toast');
  el.textContent = message;
  el.className = 'toast show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = 'toast'; }, 3200);
}

/** صورة بديلة محلية تحمل الحرف الأول من الاسم (بدلاً من الخدمة الخارجية المتوقفة) */
function avatarFallback(name) {
  const letter = (String(name || '؟').trim().charAt(0) || '؟');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="150"><rect width="150" height="150" fill="#dbeafe"/><text x="50%" y="54%" font-family="Tajawal, Arial" font-size="70" font-weight="700" fill="#2563eb" text-anchor="middle" dominant-baseline="middle">${esc(letter)}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

/** يجرب عدة مسارات للصورة بالترتيب ثم يعرض الحرف الأول */
function setImageWithFallback(img, candidates, name) {
  const list = candidates.filter(Boolean);
  let i = 0;
  img.onerror = () => {
    i++;
    if (i < list.length) img.src = list[i];
    else { img.onerror = null; img.src = avatarFallback(name); }
  };
  img.src = list.length ? list[0] : avatarFallback(name);
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing.dataset.loaded) return resolve();
      existing.addEventListener('load', resolve); existing.addEventListener('error', reject);
      return;
    }
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => { s.dataset.loaded = '1'; resolve(); };
    s.onerror = () => reject(new Error('تعذر تحميل المكتبة'));
    document.head.appendChild(s);
  });
}

/** تصدير جدول إلى ملف CSV يفتح في Excel مع دعم العربية */
function downloadCSV(filename, headers, rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // منع تنفيذ معادلات داخل Excel
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const csv = [headers, ...rows].map(r => r.map(cell).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function isAdmin() { return currentUser && currentUser.role === 'Admin'; }

function canViewReport() {
  if (!currentUser) return false;
  return isAdmin() || currentUser.canViewReport === true;
}

function studentPhone(s) { return s.parentPhone || s.guardianPhone || s.phone || ''; }

function whatsappLink(phone) {
  let p = String(phone).replace(/\D/g, '');
  if (p.startsWith('0')) p = '20' + p.slice(1); // أرقام مصرية
  return 'https://wa.me/' + p;
}

/* ================= حالة الاتصال ================= */

function updateOfflineBanner() {
  const banner = $('offline-banner');
  const parts = [];
  if (!navigator.onLine) parts.push('⚠️ لا يوجد اتصال — التطبيق يعمل من البيانات المحفوظة على الجهاز');
  else if (cacheOnly) parts.push('جاري المزامنة مع قاعدة البيانات...');
  if (pendingCount) parts.push(`${pendingCount} عملية بانتظار الرفع`);
  banner.textContent = parts.join(' • ');
  banner.classList.toggle('hidden', parts.length === 0);
  renderHeroSync();
}

/* ================= الدخول والجلسة ================= */

async function handleLogin(e) {
  e.preventDefault();
  const u = $('user-input').value.trim();
  const p = $('pass-input').value;
  if (!u || !p) return toast('الرجاء إكمال البيانات', 'warning');
  showLoader(true);
  $('login-error').classList.add('hidden');
  try {
    await DB.login(u, p);
    $('pass-input').value = '';
  } catch (err) {
    $('login-error').textContent = DB.translateError(err);
    $('login-error').classList.remove('hidden');
    showLoader(false);
  }
}

async function handleSetup(e) {
  e.preventDefault();
  const name = $('setup-name').value.trim();
  const username = $('setup-username').value.trim();
  const password = $('setup-password').value;
  const err = $('setup-error');
  err.classList.add('hidden');
  if (!name || !/^[a-zA-Z0-9._-]{3,}$/.test(username) || password.length < 6) {
    err.textContent = 'أكمل البيانات: اسم مستخدم إنجليزي (3 أحرف على الأقل) وكلمة مرور 6 أحرف على الأقل';
    return err.classList.remove('hidden');
  }
  showLoader(true);
  setupInProgress = true;
  try {
    await DB.setupFirstAdmin({ name, username, password });
    toast('تم إنشاء حساب المدير بنجاح', 'success');
  } catch (ex) {
    err.textContent = DB.translateError(ex);
    err.classList.remove('hidden');
    showLoader(false);
    if (DB.isSignedIn()) DB.logout();
  } finally {
    setupInProgress = false;
  }
}

async function checkSetupLink() {
  try {
    const done = await DB.isSetupDone();
    $('setup-link').classList.toggle('hidden', done);
  } catch (e) { /* بدون إنترنت أو قبل الإعداد */ }
}

function showLogin() {
  document.body.classList.remove('home-hero');
  $('app-content').style.display = 'none';
  $('login-screen').style.display = 'flex';
  showLoader(false);
  if (!DB.isConfigured) {
    $('config-warning').classList.remove('hidden');
    return;
  }
  checkSetupLink();
}

async function logout() {
  // تسجيل الخروج قبل رفع ما حُفظ بدون إنترنت يُفقده (يُرفع بصلاحية صاحبه فقط)
  if (!confirm(pendingCount
    ? `لديك ${pendingCount} عملية محفوظة على هذا الجهاز لم تُرفع بعد (مثل تسجيل الحضور بدون إنترنت).\nإذا سجلت الخروج الآن قد لا تُرفع. انتظر حتى يعود الإنترنت.\n\nتسجيل الخروج على أي حال؟`
    : 'هل تريد تسجيل الخروج؟')) return;
  stopSubscriptions();
  await DB.logout();
  location.reload();
}

function onSession(profile) {
  if (!profile) { currentUser = null; appStarted = false; stopSubscriptions(); return showLogin(); }
  if (profile.missingProfile) {
    // قد يكون الملف لم يُحمّل بعد من الكاش، أو الحساب غير مسجّل في المنظومة
    if (profile.fromCache || setupInProgress) return;
    showLoader(false);
    toast(profile.error || 'هذا الحساب غير مسجّل في المنظومة. تواصل مع المدير.', 'error');
    return DB.logout();
  }
  if (profile.active === false) {
    toast(profile.loginReplaced ? 'عيّن المدير كلمة مرور جديدة لهذا الحساب. سجّل الدخول بها.' : 'تم إيقاف هذا الحساب. تواصل مع المدير.', 'error');
    return DB.logout();
  }
  const roleChanged = currentUser && (currentUser.role !== profile.role || !!currentUser.canManageFinance !== !!profile.canManageFinance);
  currentUser = profile;
  if (!appStarted || roleChanged) { appStarted = true; startApp(); }
  else applyRoleUI();
}

function applyRoleUI() {
  $('display-name').textContent = currentUser.name || currentUser.username;
  $('display-role').textContent = isAdmin() ? 'المدير' : 'مدرس';
  $('avatar-initial').textContent = (currentUser.name || '؟').charAt(0);
  $('acct-avatar').textContent = $('avatar-initial').textContent;
  $('acct-name').textContent = $('display-name').textContent;
  $('acct-role').textContent = $('display-role').textContent;
  $('tab-btn-general').classList.toggle('hidden', !canViewReport());
  $('tab-btn-programs').classList.toggle('hidden', !canViewReport());
  $('nav-admin').classList.toggle('hidden', !isAdmin());
  document.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !isAdmin()));
  $('admin-leave-btn').classList.toggle('hidden', !isAdmin());
  $('teacher-leave-btn').classList.toggle('hidden', isAdmin());
  $('admin-pending-badge').classList.toggle('hidden', !isAdmin());
  $('notify-btn').classList.toggle('hidden', !('Notification' in window) || Notification.permission !== 'default');
}

function startApp() {
  $('login-screen').style.display = 'none';
  $('app-content').style.display = 'block';
  document.body.classList.toggle('home-hero', !$('view-home').classList.contains('hidden'));
  applyRoleUI();
  stopSubscriptions();
  showLoader(true);
  const onErr = (msg) => toast(msg, 'error');
  unsubs.push(DB.watchUsers(rows => { raw.users = rows; scheduleRecompute(); refreshWork(); }, onErr));
  unsubs.push(DB.watchStudents(rows => { raw.students = rows; scheduleRecompute(); }, onErr));
  unsubs.push(DB.watchActivities(rows => { raw.activities = rows; scheduleRecompute(); }, onErr));
  unsubs.push(DB.watchLeaves(currentUser, rows => { raw.leaves = rows; checkLeaveNotifications(rows); scheduleRecompute(); }, onErr));
  knownShared = null;
  unsubs.push(DB.watchShared(currentUser, onSharedList, (m) => console.warn('shared', m)));
  unsubs.push(DB.watchAppearance(onAppearance, (m) => console.warn('appearance', m)));
  fetchDashboard();
  startOffice(currentUser);
  startCheckin(currentUser);
  presence.date = null;
  watchPresenceFor($('att-date').value);
  renderReportBuilder();
}

/* ================= النسخ المثبتة للتعديل المشترك ================= */

let sharedRows = [];
let knownShared = null;
const migratedShared = new Set();
function onSharedList(rows) {
  // نسخ ثُبّتت قبل ميزة اختيار المدرسين: تظهر لكل المدرسين
  if (isAdmin()) rows.filter(r => !Array.isArray(r.audience) && !migratedShared.has(r._id)).forEach(r => {
    migratedShared.add(r._id);
    DB.setSharedAudience(r._id, ['all']).catch((e) => console.warn('audience', e));
  });
  sharedRows = rows.sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
  if (knownShared && currentUser) {
    rows.filter(r => !knownShared.has(r._id) && r.createdBy !== currentUser.uid).forEach(r => notify('مستند جديد للتعديل', `ثبّت ${r.createdByName || 'المدير'} «${r.title}» لتعديله`));
  }
  knownShared = new Set(rows.map(r => r._id));
  notifyShareDone(rows);
  setSharedList(rows);
  setSharedDocs(rows);
  renderSharedHome();
}

function sharedWhen(ts) {
  const d = ts && ts.toDate ? ts.toDate() : null;
  if (!d) return '';
  const days = Math.round((new Date(getLocalToday()) - new Date(toISODate(d))) / 86400000);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  return days <= 0 ? `اليوم ${hm}` : days === 1 ? `أمس ${hm}` : fmtDate(toISODate(d));
}

/** المدرسون المطلوب منهم تعديل النسخة: كل المدرسين أو المختارون */
function sharedTeachers(r) {
  const all = audienceTeachers();
  const aud = Array.isArray(r.audience) ? r.audience : ['all'];
  return aud.includes('all') ? all : all.filter(u => aud.includes(u.uid));
}

/** تنبيه المدير عندما يُنهي مدرس تعديلاته، وعندما ينهي الجميع */
let knownDone = null;
function notifyShareDone(rows) {
  if (!isAdmin()) return;
  const now = new Map(rows.map(r => [r._id, new Set(Object.keys(r.done || {}).filter(k => r.done[k]))]));
  if (knownDone) rows.forEach(r => {
    const before = knownDone.get(r._id) || new Set();
    const added = [...now.get(r._id)].filter(uid => !before.has(uid));
    if (!added.length) return;
    const p = sharedProgress(r, sharedTeachers(r));
    added.forEach(uid => notify('أنهى تعديلاته', `${(r.done[uid] && r.done[uid].name) || 'مدرس'} أنهى تعديلاته على «${r.title}» (${p.done} من ${p.total})`));
    if (p.allDone) { notify('اكتملت التعديلات', `كل المدرسين أنهوا تعديلاتهم على «${r.title}». يمكنك «إنهاء التعديل» وحفظ النسخة النهائية.`); toast(`كل المدرسين أنهوا تعديلاتهم على «${r.title}»`, 'success'); }
    else toast(`${added.map(uid => r.done[uid].name).join('، ')} أنهى تعديلاته على «${r.title}» — ${p.done} من ${p.total}`, 'info');
  });
  knownDone = now;
}

const SH_STATE = { done: ['أنهى', 'fa-circle-check'], edited: ['يعدّل', 'fa-pen'], none: ['لم يبدأ', 'fa-circle'] };
/* ٥: «المطلوب تعديله» بطاقات على واجهة الرئيسية (تظهر فقط عند وجود نسخ مثبتة) */
function renderSharedHome() {
  const box = $('shared-home');
  if (!box) return;
  box.classList.toggle('hidden', !sharedRows.length);
  box.classList.toggle('multi', sharedRows.length > 1);
  if (!sharedRows.length) { box.innerHTML = ''; return; }
  const me = currentUser && currentUser.uid;
  const n = sharedRows.length;
  box.innerHTML = sharedRows.map((r, i) => {
    const mine = !!(r.done && r.done[me]);
    const icon = r.kind === 'report' ? (r.reportType === 'program' ? 'fa-layer-group' : 'fa-file-contract') : 'fa-file-pen';
    const of = n > 1 ? ` (${i + 1} من ${n})` : '';
    const open = (label, sub, go) => `<button type="button" class="sh-item" data-action="open-shared" data-id="${esc(r._id)}" title="${esc(r.title || '')}">
        <span class="hx-card-ic ${r.kind === 'report' ? 'report' : ''}"><i class="fas ${icon}"></i></span>
        <span class="hx-card-tx"><small>${label}</small><b>${esc(r.title || 'مستند')}</b><em>${esc(sub)}</em></span>
        ${go ? '<span class="hx-card-go" aria-hidden="true"><i class="fas fa-chevron-left"></i></span>' : ''}
      </button>`;
    if (isAdmin()) {
      const sub = `لـ ${audienceText(r.audience)}${r.editors && r.editors.length ? ` · آخر تعديل: ${r.updatedByName || ''} ${sharedWhen(r.updatedAt)}` : ''}`;
      const prog = heroProgressHTML(r);
      return `<div class="hx-card">${open('مثبّت للتعديل' + of, sub, true)}${prog ? `<div class="hx-card-foot">${prog}</div>` : ''}</div>`;
    }
    // المدرس: البطاقة تفتح النسخة، وزر «أنهيت» يبلغ المدير بالانتهاء
    const label = mine ? `<i class="fas fa-circle-check"></i> أبلغت المدير بالانتهاء ${esc(sharedWhen(r.done[me].at))}` : 'مطلوب منك تعديله' + of;
    const sub = `${r.subtitle ? `${r.subtitle} · ` : ''}ثبّته ${r.createdByName || 'المدير'}${r.editors && r.editors.length ? ` · آخر تعديل ${sharedWhen(r.updatedAt)}` : ''}`;
    const btn = mine
      ? `<button type="button" class="hx-pill-btn ghost" data-action="shared-done" data-id="${esc(r._id)}" data-done="0" title="تراجع عن إبلاغ المدير">تراجع</button>`
      : `<button type="button" class="hx-pill-btn" data-action="shared-done" data-id="${esc(r._id)}" data-done="1" title="إبلاغ المدير بأنك أنهيت تعديلاتك"><i class="fas fa-check"></i> أنهيت</button>`;
    return `<div class="hx-card row${mine ? ' done' : ''}">${open(label, sub, false)}${btn}</div>`;
  }).join('');
}

/** متابعة المدير لمن أنهى تعديلاته: سطر مختصر يفتح أسماء المدرسين */
function heroProgressHTML(r) {
  const p = sharedProgress(r, sharedTeachers(r));
  if (!p.total) return '';
  const pct = Math.round(p.done / p.total * 100);
  return `<details class="hx-prog${p.allDone ? ' all' : ''}">
    <summary><b>${p.allDone ? '<i class="fas fa-check-double"></i> الكل أنهى' : `أنهى ${p.done} من ${p.total}`}</b>
      <span class="sh-bar"><span style="width:${pct}%"></span></span>
      <small>الأسماء <i class="fas fa-chevron-down"></i></small></summary>
    <div class="sh-people">${p.list.map(x => `<span class="sh-person ${x.state}" title="${SH_STATE[x.state][0]}${x.at ? ' ' + esc(sharedWhen(x.at)) : ''}"><i class="fas ${SH_STATE[x.state][1]}"></i> ${esc(x.name)}</span>`).join('')}</div>
  </details>`;
}

async function markSharedDone(el) {
  const done = el.dataset.done === '1';
  if (done && !confirm('إبلاغ المدير بأنك أنهيت تعديلاتك على هذه النسخة؟\n(لو عدّلت فيها بعد ذلك يُلغى هذا الإبلاغ حتى تضغطه من جديد)')) return;
  el.disabled = true;
  try {
    await DB.markSharedDone(currentUser, el.dataset.id, done);
    toast(done ? 'تم إبلاغ المدير بأنك أنهيت تعديلاتك' : 'تم التراجع', 'success');
  } catch (e) { el.disabled = false; toast(e.message, 'error'); }
}

/* ================= اختيار المدرسين للنسخ المثبتة ================= */

let audienceResolve = null;

function audienceTeachers() {
  return (raw.users || []).filter(u => u.active !== false && u.role !== 'Admin')
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
}

/** من تظهر لهم النسخة المثبتة: «كل المدرسين» أو أسماؤهم */
function audienceText(aud) {
  if (!Array.isArray(aud) || !aud.length || aud.includes('all')) return 'كل المدرسين';
  const names = aud.map(uid => (raw.users || []).find(u => u.uid === uid)).filter(Boolean).map(u => u.name);
  return names.length ? names.join('، ') : 'مدرسون محددون';
}

/** نافذة اختيار من تظهر لهم النسخة: تعيد ['all'] أو معرّفات المدرسين، أو null عند الإلغاء */
function chooseAudience({ title = 'تثبيت للمدرسين', note = '', current = ['all'], confirm = 'تثبيت' } = {}) {
  if (audienceResolve) { const r = audienceResolve; audienceResolve = null; r(null); }
  const teachers = audienceTeachers();
  const some = Array.isArray(current) && current.length > 0 && !current.includes('all');
  const picked = new Set(some ? current : []);
  $('aud-title').textContent = title;
  $('aud-note').textContent = note;
  $('aud-list').innerHTML = teachers.length
    ? teachers.map(u => `<label class="rb-chip"><input type="checkbox" value="${esc(u.uid)}" ${picked.has(u.uid) ? 'checked' : ''}><span><i class="fas fa-user"></i>${esc(u.name)}</span></label>`).join('')
    : '<span class="muted-note">لا يوجد مدرسون مسجلون بعد.</span>';
  document.querySelector(`input[name="aud-mode"][value="${some ? 'some' : 'all'}"]`).checked = true;
  syncAudienceMode();
  $('aud-confirm').innerHTML = `<i class="fas ${confirm === 'تثبيت' ? 'fa-thumbtack' : 'fa-check'}"></i> ${esc(confirm)}`;
  openModal('audience-modal');
  return new Promise(resolve => { audienceResolve = resolve; });
}

function syncAudienceMode() {
  const some = document.querySelector('input[name="aud-mode"]:checked').value === 'some';
  $('aud-list').classList.toggle('off', !some);
}

function confirmAudience() {
  const some = document.querySelector('input[name="aud-mode"]:checked').value === 'some';
  const uids = [...document.querySelectorAll('#aud-list input:checked')].map(x => x.value);
  if (some && !uids.length) return toast('اختر مدرساً واحداً على الأقل، أو «كل المدرسين»', 'warning');
  const resolve = audienceResolve;
  audienceResolve = null;
  closeModal('audience-modal');
  if (resolve) resolve(some ? uids : ['all']);
}

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name === 'aud-mode') syncAudienceMode();
  else if (t.closest && t.closest('#aud-list') && t.checked) {
    document.querySelector('input[name="aud-mode"][value="some"]').checked = true;
    syncAudienceMode();
  }
});

function openShared(el) {
  const r = sharedRows.find(x => x._id === el.dataset.id);
  if (!r) return toast('انتهى التعديل على هذا المستند', 'warning');
  if (r.kind === 'report') openSharedReport(r); else openSharedDoc(r._id);
}

function stopSubscriptions() {
  unsubs.concat(rangeUnsubs).forEach(fn => { try { fn(); } catch (e) { /* */ } });
  unsubs = []; rangeUnsubs = [];
  stopOffice();
  stopCheckin();
  stopHomeMonth();
  if (presence.unsub) presence.unsub();
  presence = { date: null, uids: new Set(), ready: false, unsub: null };
}

/* ================= تحميل البيانات (لحظي) ================= */

/** الاشتراك في سجلات الحضور والأداء للفترة المختارة */
function fetchDashboard() {
  rangeUnsubs.forEach(fn => fn());
  rangeUnsubs = [];
  const start = $('report-start-date').value, end = $('report-end-date').value;
  const onErr = (msg) => toast(msg, 'error');
  rangeUnsubs.push(DB.watchAttendance(start, end, (rows, meta) => { raw.attendance = rows; cacheOnly = meta.fromCache; scheduleRecompute(); }, onErr));
  rangeUnsubs.push(DB.watchPerformance(start, end, (rows) => { raw.performance = rows; scheduleRecompute(); }, onErr));
}

let recomputeQueued = false;
function scheduleRecompute() {
  if (recomputeQueued) return;
  recomputeQueued = true;
  requestAnimationFrame(() => { recomputeQueued = false; recompute(); });
}

function recompute() {
  if (!currentUser) return;
  const start = $('report-start-date').value, end = $('report-end-date').value;
  const data = buildDashboard({
    students: raw.students, users: raw.users, activities: raw.activities, leaves: raw.leaves,
    attendance: raw.attendance, performance: raw.performance, checkins: raw.checkins || [],
    checkinStart: (currentWorkplace() || {}).startDate || null,
    calendar: currentCalendar(), shifts: currentShifts(),
    start, end, me: currentUser, today: getLocalToday()
  });
  dashboardData = { status: 'success', data };
  renderHome();
  refreshUnverified();
  populateTeacherLists();
  populatePrograms();
  renderUI(data);
  renderAdmin();
  refreshPerformance();
  // تحديث نافذة المدرس المفتوحة إذا وصلت بيانات جديدة (مثل الإجازات بعد الدخول مباشرة)
  if (openProfileUid && $('teacher-profile-modal').style.display === 'flex') {
    const t = data.teachersReport.find(x => x.uid === openProfileUid);
    if (t) {
      $('tp-balance').textContent = t.balance || 0;
      $('tp-present').textContent = t.presentDays || 0;
      $('tp-absent').textContent = t.absentDays || 0;
      $('tp-leaves').textContent = t.leaveDays || 0;
      tpSheetTeacher = t;
      if (!$('tp-sheet').classList.contains('hidden')) renderTeacherSheet(tpSheetFilter);
      setLateTile(t);
      if (!$('tp-late').classList.contains('hidden')) renderTeacherLate(t);
    }
  }
  setReportPeriod(start, end);
  $('report-period-chip').textContent = start === end ? `تقرير يوم ${shortDate(start)}` : `الفترة من ${shortDate(start)} إلى ${shortDate(end)}`;
  renderKpis(data);
  markPreset();
  updateOfflineBanner();
  showLoader(false);
}

function allProgramNames() {
  const names = PROGRAMS_LIST.map(p => p.name);
  (raw.activities || []).forEach(a => { if (a.program && !names.includes(a.program)) names.push(a.program); });
  return names;
}

function populatePrograms() {
  const programs = allProgramNames();
  const currentPerf = $('perf-program').value;
  $('perf-program').innerHTML = '<option value="">اختر البرنامج...</option>' +
    programs.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  if (programs.includes(currentPerf)) $('perf-program').value = currentPerf;
  renderProgramFilters();
}

/* ---------- المدرسون الحاضرون (الحضور بالموقع) ---------- */
// بعد تحديد مكان العمل: لا يُختار في كشف الحضور كمنفذ إلا مدرس سُجّل حضوره في ذلك اليوم
// (من داخل المكان أو بموافقة الإدارة). الأيام السابقة لبدء النظام بلا شرط.
let presence = { date: null, uids: new Set(), ready: false, fromCache: false, unsub: null };
/**
 * بدون إنترنت (والإعداد مفعّل): لا يمكن معرفة حضور الزملاء، فيُسمح باختيار أي مدرس
 * ويُحفظ في الكشف من لم يُتحقق منه (unverifiedUids) ليطابقه المدير مع البصمة لاحقاً
 */
function presenceUnverifiable() {
  return offlineEnabled(currentWorkplace()) && (!navigator.onLine || (presence.ready && presence.fromCache));
}
function presenceRequired(date) {
  const w = currentWorkplace();
  return !!(w && w.startDate && date && date >= w.startDate);
}
function watchPresenceFor(date) {
  if (presence.date === date && presence.unsub) return;
  if (presence.unsub) presence.unsub();
  presence = { date, uids: new Set(), ready: false, fromCache: false, unsub: null };
  if (!date || !currentUser) return populateTeacherLists();
  presence.unsub = DB.watchPresence(date, (rows, meta) => {
    presence.uids = new Set(rows.map(r => r.uid));
    presence.ready = true;
    presence.fromCache = !!(meta && meta.fromCache);
    populateTeacherLists();
  }, (m) => console.warn('presence', m));
  populateTeacherLists();
}
const teacherVerified = (t) => !presenceRequired($('att-date').value) || presence.uids.has(t.uid);
const teacherPresent = (t) => teacherVerified(t) || presenceUnverifiable();

function populateTeacherLists() {
  const users = (raw.users || []).filter(u => u.active !== false)
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  const list = users.length ? users.map(u => ({ uid: u.uid, name: u.name })) : [{ uid: currentUser.uid, name: currentUser.name }];
  const required = presenceRequired($('att-date').value);
  const loose = required && presenceUnverifiable();
  const signature = list.map(t => t.uid + t.name).join('|') + `#${required}:${loose}:${[...presence.uids].sort().join(',')}`;
  if (populateTeacherLists.last === signature) return; // لا تعيد رسم القائمة وتفقد الاختيار
  populateTeacherLists.last = signature;

  const alreadySelected = getSelectedTeachers().map(t => t.uid);
  const remembered = (JSON.parse(localStorage.getItem(STORAGE.lastTeachers) || '[]') || []).map(t => (typeof t === 'string' ? t : t.uid));
  const selected = new Set(alreadySelected.length ? alreadySelected : (remembered.length ? remembered : [currentUser.uid]));
  teachersCache = list;

  $('teacher-list-upward').innerHTML = list.map((t, i) => {
    const ok = teacherPresent(t);
    const sel = ok && (selected.has(t.uid) || selected.has(t.name));
    const unv = ok && !teacherVerified(t);
    return `<button type="button" class="teacher-option ${sel ? 'selected' : ''} ${ok ? '' : 'locked'}" data-action="select-teacher" data-idx="${i}" role="option" ${ok ? '' : 'aria-disabled="true" title="لم يُسجَّل حضوره في هذا اليوم"'}><span class="t-av">${esc(String(t.name || '?').trim().charAt(0))}</span><span class="t-name">${esc(t.name)}</span>${ok ? (unv ? '<small class="t-unv"><i class="fas fa-wifi"></i> يُتحقق لاحقاً</small>' : '') : '<small class="t-lock"><i class="fas fa-lock"></i> لم يسجل حضوره</small>'}</button>`;
  }).join('');
  const note = $('teacher-presence-note');
  note.classList.toggle('hidden', !required);
  note.classList.toggle('is-offline', loose);
  note.innerHTML = loose
    ? '<i class="fas fa-wifi"></i> بدون إنترنت: يمكن اختيار أي مدرس الآن، ويتحقق البرنامج من حضوره بالبصمة عند الاتصال ويُبلغ الإدارة بمن لم يسجل حضوره.'
    : '<i class="fas fa-fingerprint"></i> يُختار فقط المدرس الذي سُجّل حضوره في هذا اليوم (بزر البصمة في الرئيسية أو بموافقة الإدارة).';
  updateTeacherLabel();

  if (isAdmin()) {
    $('manual-teacher-name').innerHTML = list.map((t, i) => `<option value="${i}">${esc(t.name)}</option>`).join('');
  }
}

function getSelectedTeachers() {
  return Array.from(document.querySelectorAll('#teacher-list-upward .teacher-option.selected'))
    .map(el => teachersCache[+el.dataset.idx]).filter(Boolean);
}

function updateTeacherLabel() {
  const sel = getSelectedTeachers();
  $('teacher-dropdown-label').textContent = sel.length ? `${sel.length} مختار` : 'اختر مدرساً واحداً على الأقل';
  document.querySelectorAll('#teacher-list-upward .teacher-option').forEach(el => el.setAttribute('aria-selected', el.classList.contains('selected')));
}

/* ================= عرض البيانات ================= */

function renderUI(d) {
  renderStudentsTable();
  renderAbsenceTable();

  if (isAdmin()) {
    $('table-teachers-report').tBodies[0].innerHTML = (d.teachersReport || []).map((t, i) =>
      `<tr class="clickable" data-action="open-teacher" data-idx="${i}">
        <td style="font-weight:800; color: var(--info);"><i class="fas fa-user-circle"></i> ${esc(t.name)}${t.surplusDays ? ` <button type="button" class="surplus-badge" data-action="open-teacher-sheet" data-idx="${i}" data-filter="extra" title="حضر أياماً زيادة عن جدوله">+${t.surplusDays} زيادة</button>` : ''}${t.pendingDays ? ` <small style="color:#8a6d00" title="طلبات حضور معلّقة"><i class="fas fa-hourglass-half"></i>${t.pendingDays}</small>` : ''}</td>
        <td><button type="button" class="count-link" style="color:var(--success);" data-action="open-teacher-sheet" data-idx="${i}" data-filter="present" title="كشف أيام الحضور">${esc(t.presentDays || 0)}</button></td>
        <td><button type="button" class="count-link" style="color:var(--danger);" data-action="open-teacher-sheet" data-idx="${i}" data-filter="absent" title="كشف أيام الغياب">${esc(t.absentDays || 0)}</button></td>
        <td><button type="button" class="count-link" style="color:var(--warning);" data-action="open-teacher-sheet" data-idx="${i}" data-filter="leave" title="كشف الإجازات">${esc(t.leaveDays || 0)}</button></td>
      </tr>`).join('') || emptyRow(4);
    filterTable('teacher-search', 'table-teachers-report');
  }

  renderLeaves(d);

  if (isAdmin() && !$('sub-view-charts').classList.contains('hidden')) renderCharts();
}

function emptyRow(cols, text = 'لا توجد بيانات') {
  return `<tr><td colspan="${cols}" class="muted-note" style="padding: 20px;">${text}</td></tr>`;
}

function getAllLeaves(d) {
  if (!isAdmin()) return d.myLeaves || [];
  const all = [...(d.pendingLeaves || []), ...(d.allLeaves || d.myLeaves || [])];
  const seen = new Set();
  return all.filter(l => { if (seen.has(l.id)) return false; seen.add(l.id); return true; });
}

function renderLeaves(d) {
  const leaves = getAllLeaves(d);
  const pending = leaves.filter(l => l.status === 'Pending');
  const history = leaves.filter(l => l.status !== 'Pending');

  if (isAdmin()) {
    const count = (d.pendingLeavesCount ?? pending.length) + checkinAlerts();
    $('header-pending-count').textContent = count;
    $('header-pending-count').classList.toggle('hidden', !count);
    $('admin-pending-badge').classList.toggle('hidden', false);
    $('nav-office-count').textContent = count;
    $('nav-office-count').classList.toggle('hidden', !count);
  }
  setOfficeBadge('leaves', isAdmin() ? pending.length : 0);

  $('table-leaves-pending').tBodies[0].innerHTML = pending.map(l => {
    let actions = '-';
    if (isAdmin()) {
      actions = `<div style="display:flex; justify-content:center; gap:8px;">
        <button data-action="manage-leave" data-id="${esc(l.id)}" data-status="Approved" aria-label="قبول" style="color:var(--success); border:none; background:none; font-size:22px; cursor:pointer;"><i class="fas fa-check-circle"></i></button>
        <button data-action="manage-leave" data-id="${esc(l.id)}" data-status="Rejected" aria-label="رفض" style="color:var(--danger); border:none; background:none; font-size:22px; cursor:pointer;"><i class="fas fa-times-circle"></i></button>
      </div>`;
    }
    return `<tr><td style="font-weight:700;">${esc(l.teacher || currentUser.name)}</td><td>${esc(fmtDate(l.date))}</td><td>${esc(l.type || 'إجازة')}</td><td>${actions}</td></tr>`;
  }).join('') || emptyRow(4, 'لا توجد طلبات جارية');

  $('table-leaves-history').tBodies[0].innerHTML = history.map(l => {
    const ok = l.status === 'Approved';
    return `<tr><td style="font-weight:700;">${esc(l.teacher || currentUser.name)}</td><td>${esc(fmtDate(l.date))}</td><td>${esc(l.type || 'إجازة')}</td><td><span class="badge ${ok ? 'bg-approved' : 'bg-rejected'}">${ok ? 'مقبول' : 'مرفوض'}</span></td></tr>`;
  }).join('') || emptyRow(4, 'لا يوجد سجل');
}

/* ---------- جدول الطلاب ---------- */

function toggleStudentFilter(type) {
  if (type === 'all') {
    activeStudentFilters = new Set(['all']);
  } else {
    activeStudentFilters.delete('all');
    if (activeStudentFilters.has(type)) activeStudentFilters.delete(type);
    else activeStudentFilters.add(type);
    if (activeStudentFilters.size === 0) activeStudentFilters.add('all');
  }
  document.querySelectorAll('#student-filters-container .control-item').forEach(btn => {
    btn.classList.toggle('active', activeStudentFilters.has(btn.dataset.filter));
  });
  renderStudentsTable();
}

function renderStudentsTable() {
  if (!dashboardData || !dashboardData.data) return;
  const term = $('student-search').value.trim().toLowerCase();
  const f = activeStudentFilters;
  const hasCondition = f.has('صباحي') || f.has('مسائي') || f.has('كوادر');

  let filtered = (dashboardData.data.students || []).filter(s => {
    const matchSearch = (s.name || '').toLowerCase().includes(term) || String(s.id ?? '').includes(term);
    if (!matchSearch) return false;
    if (f.has('all') || !hasCondition) return true;
    return (f.has('صباحي') && s.shift === 'صباحي') ||
           (f.has('مسائي') && s.shift === 'مسائي') ||
           (f.has('كوادر') && isCadre(s));
  });

  if (f.has('top')) filtered.sort((a, b) => (b.days || 0) - (a.days || 0));
  visibleStudents = filtered;

  $('visible-student-count').textContent = filtered.length + ' طالب';
  $('table-students').tBodies[0].innerHTML = filtered.map((s, i) => `
    <tr class="clickable" data-action="open-student" data-idx="${i}">
      <td style="font-weight:900; color:var(--primary)">${esc(s.id)}</td>
      <td style="font-weight:700;">${esc(s.name)}<br><span style="font-size:11px; color:var(--text-muted);">${esc(s.shift || '')}</span></td>
      <td><span class="badge bg-approved" style="font-size:13px;">${esc(s.days || 0)} يوم</span></td>
    </tr>`).join('') || emptyRow(3, 'لا يوجد طلاب مطابقون');
}

/* ---------- متابعة الغياب ---------- */

function renderAbsenceTable() {
  if (!dashboardData || !dashboardData.data) return;
  const d = dashboardData.data;
  const threshold = Math.max(0, parseInt($('absence-threshold').value, 10) || 0);
  const attended = new Map((d.students || []).map(s => [String(s.id), s]));
  const base = (d.allStudents && d.allStudents.length) ? d.allStudents : (d.students || []);

  absenceList = base.map(s => {
    const a = attended.get(String(s.id));
    return Object.assign({}, s, a || {}, { days: a ? (a.days || 0) : 0 });
  }).filter(s => s.days <= threshold).sort((a, b) => a.days - b.days || String(a.name).localeCompare(String(b.name), 'ar'));

  $('absence-count').textContent = absenceList.length;
  $('table-absence').tBodies[0].innerHTML = absenceList.map((s, i) => {
    const phone = studentPhone(s);
    const contact = phone
      ? `<a href="${esc(whatsappLink(phone))}" target="_blank" rel="noopener" aria-label="واتساب" style="color:#16a34a; font-size:20px; margin-left:8px;"><i class="fab fa-whatsapp"></i></a><a href="tel:${esc(phone)}" aria-label="اتصال" style="color:var(--info); font-size:18px;"><i class="fas fa-phone"></i></a>`
      : '<span class="muted-note">-</span>';
    return `<tr class="alert-row">
      <td>${esc(s.id)}</td>
      <td class="clickable" data-action="open-absent" data-idx="${i}" style="font-weight:700;">${esc(s.name)}<br><span style="font-size:11px; color:var(--text-muted);">${esc(s.shift || '')}</span></td>
      <td><span class="badge bg-rejected">${esc(s.days)}</span></td>
      <td>${contact}</td>
    </tr>`;
  }).join('') || emptyRow(4, 'ممتاز! لا يوجد طلاب تحت الحد المحدد');
}

/* ---------- الرسوم البيانية ---------- */

async function renderCharts() {
  if (!dashboardData || !dashboardData.data) return;
  try { await loadScript(LIBS.chart); } catch (e) { /* */ }
  if (typeof Chart === 'undefined') return toast('الرسوم البيانية تحتاج اتصالاً بالإنترنت أول مرة', 'warning');
  const d = dashboardData.data;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  Chart.defaults.font.family = '"IBM Plex Sans Arabic", Tajawal, sans-serif';
  Chart.defaults.color = dark ? '#cbd5e1' : '#334155';
  Chart.defaults.borderColor = dark ? '#1f2a44' : '#e2e8f0';
  // الأعداد صحيحة دائماً (أيام، طلاب): لا كسور على المحاور
  Chart.defaults.scales.linear.ticks.precision = 0;

  const colorFor = (name, i) => (PROGRAMS_LIST.find(p => p.name === name) || {}).color || ['#2563eb', '#0d9488', '#f59e0b', '#ec4899', '#8b5cf6', '#22c55e'][i % 6];

  const make = (id, config) => {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart($(id), Object.assign({ options: {} }, config));
  };
  const baseOpts = { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } } };

  const progs = d.programs || [];
  make('chart-programs', {
    type: 'bar',
    data: { labels: progs.map(p => p.name), datasets: [{ data: progs.map(p => p.days || 0), backgroundColor: progs.map((p, i) => colorFor(p.name, i)), borderRadius: 6 }] },
    options: baseOpts
  });

  const shiftCounts = {};
  (d.students || []).forEach(s => { const k = isCadre(s) ? 'كوادر' : (s.shift || 'غير محدد'); shiftCounts[k] = (shiftCounts[k] || 0) + 1; });
  make('chart-shifts', {
    type: 'doughnut',
    data: { labels: Object.keys(shiftCounts), datasets: [{ data: Object.values(shiftCounts), backgroundColor: ['#f59e0b', '#6366f1', '#0d9488', '#94a3b8', '#ec4899'] }] },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } }
  });

  const top = [...(d.students || [])].sort((a, b) => (b.days || 0) - (a.days || 0)).slice(0, 10);
  make('chart-top', {
    type: 'bar',
    data: { labels: top.map(s => s.name), datasets: [{ data: top.map(s => s.days || 0), backgroundColor: '#2563eb', borderRadius: 6 }] },
    options: Object.assign({}, baseOpts, { indexAxis: 'y' })
  });

  const teachers = d.teachersReport || [];
  make('chart-teachers', {
    type: 'bar',
    data: {
      labels: teachers.map(t => t.name),
      datasets: [
        { label: 'حضور', data: teachers.map(t => t.presentDays || 0), backgroundColor: '#16a34a', borderRadius: 4 },
        { label: 'غياب', data: teachers.map(t => t.absentDays || 0), backgroundColor: '#dc2626', borderRadius: 4 },
        { label: 'إجازات', data: teachers.map(t => t.leaveDays || 0), backgroundColor: '#ea580c', borderRadius: 4 }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } }, scales: { x: { stacked: true }, y: { stacked: true } } }
  });
}

/* ================= البحث وإضافة الطلاب ================= */

let searchMatches = [];
function handleStudentSearch() {
  const term = $('search-student-name').value.trim().toLowerCase();
  const dropdown = $('search-student-dropdown');
  if (!term || !dashboardData || !dashboardData.data) { dropdown.classList.remove('show'); return; }

  const source = dashboardData.data.allStudents || dashboardData.data.students || [];
  searchMatches = source.filter(s => (s.name || '').toLowerCase().includes(term) || String(s.id ?? '').includes(term)).slice(0, 15);

  dropdown.innerHTML = searchMatches.length
    ? searchMatches.map((s, i) => `
      <div class="teacher-option" data-action="pick-student" data-idx="${i}">
        <span style="font-weight:bold; flex: 1; text-align: right;">${esc(s.name)}</span>
        <span class="student-option-id">#${esc(s.id)}</span>
      </div>`).join('')
    : `<div class="teacher-option" style="justify-content:center; color:var(--text-muted);">لا توجد نتائج في قاعدة البيانات</div>`;
  dropdown.classList.add('show');
}

function getIds() { return $('att-student-ids').value.trim().split(/\s+/).filter(Boolean); }

function appendStudentId(id) {
  id = String(id).trim();
  if (!id) return false;
  const ids = getIds();
  if (ids.includes(id)) return false;
  ids.push(id);
  $('att-student-ids').value = ids.join(' ') + ' ';
  updateIdsCount();
  return true;
}

function updateIdsCount() {
  const n = new Set(getIds()).size;
  $('ids-count').textContent = n ? `${n} طالب` : '';
}

/* ---------- مسح QR ---------- */

async function openScanner() {
  openModal('scanner-modal');
  $('scan-results').innerHTML = '';
  try {
    await loadScript(LIBS.qrScanner);
    qrScanner = new Html5Qrcode('qr-reader');
    let lastText = '', lastAt = 0;
    await qrScanner.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 220, height: 220 } }, (text) => {
      const now = Date.now();
      if (text === lastText && now - lastAt < 2500) return;
      lastText = text; lastAt = now;
      const id = parseScannedId(text);
      const added = appendStudentId(id);
      const student = findStudent(id);
      if (navigator.vibrate) navigator.vibrate(added ? 80 : [40, 40, 40]);
      $('scan-results').insertAdjacentHTML('afterbegin',
        `<span class="badge ${added ? 'bg-approved' : 'bg-pending'}">${esc(student ? student.name : '#' + id)}${added ? '' : ' (مضاف)'}</span>`);
    });
  } catch (err) {
    console.error(err);
    $('qr-reader').innerHTML = `<p class="muted-note" style="padding:15px;">تعذر تشغيل الكاميرا. تأكد من السماح للتطبيق باستخدامها.</p>`;
  }
}

function parseScannedId(text) {
  const t = String(text).trim();
  const m = t.match(/^MB[:\-]?(\S+)$/i);
  return m ? m[1] : t;
}

function findStudent(id) {
  const d = dashboardData && dashboardData.data;
  if (!d) return null;
  return (d.allStudents || []).concat(d.students || []).find(s => String(s.id) === String(id)) || null;
}

async function stopScanner() {
  if (qrScanner) {
    try { await qrScanner.stop(); qrScanner.clear(); } catch (e) { /* متوقف بالفعل */ }
    qrScanner = null;
  }
}

/* ================= الأوامر (كانت في السيرفر) ================= */

function afterSubmit(result, successMsg) {
  if (result === 'local') toast('تم الحفظ على الجهاز وسيُرفع تلقائياً عند توفر الإنترنت', 'warning');
  else toast(successMsg, 'success');
}

async function submitAttendance() {
  const ids = parseIds($('att-student-ids').value);
  const date = $('att-date').value;
  const programs = Array.from(document.querySelectorAll('#prog-chips .chip.selected')).map(c => c.dataset.val);
  const teachers = getSelectedTeachers();

  if (!ids.length || !date || !programs.length || !teachers.length) {
    return toast('يرجى إكمال البيانات الأساسية (الطلاب، البرامج، والمدرسين).', 'warning');
  }
  const absentTeachers = teachers.filter(t => !teacherPresent(t));
  if (absentTeachers.length) return toast(`لا يمكن اختيار ${absentTeachers.map(t => t.name).join('، ')}: لم يُسجَّل حضوره في ${fmtDate(date)}`, 'warning');
  const known = new Set((raw.students || []).map(s => String(s.id)));
  const unknown = known.size ? ids.filter(id => !known.has(id)) : [];
  if (unknown.length && !confirm(`الأكواد التالية غير مسجلة في قاعدة الطلاب:\n${unknown.join(' ، ')}\n\nهل تريد الإرسال على أي حال؟`)) return;

  localStorage.setItem(STORAGE.lastProgs, JSON.stringify(programs));
  localStorage.setItem(STORAGE.lastTeachers, JSON.stringify(teachers.map(t => t.uid)));

  showLoader(true);
  try {
    const unverifiedUids = teachers.filter(t => t.uid && !teacherVerified(t)).map(t => t.uid);
    const result = await DB.submitAttendance(currentUser, { date, studentIds: ids, programs, teachers, unverifiedUids });
    afterSubmit(result, `تم إرسال كشف الحضور بنجاح (${ids.length} طالب)`);
    $('att-student-ids').value = '';
    updateIdsCount();
    closeModal('attendance-modal');
  } catch (e) {
    toast(e.message || 'حدث خطأ أثناء حفظ البيانات.', 'error');
  }
  showLoader(false);
}

async function submitManualLeave() {
  const teacher = teachersCache[+$('manual-teacher-name').value];
  const date = $('manual-leave-date').value;
  const type = $('manual-leave-type').value;
  if (!teacher || !date) return toast('يرجى إكمال البيانات', 'warning');
  showLoader(true);
  try {
    afterSubmit(await DB.addManualLeave(currentUser, { teacher, date, type }), 'تم تسجيل الإجازة بنجاح');
    closeModal('admin-leave-modal');
  } catch (e) { toast(e.message || 'حدث خطأ في التسجيل', 'error'); }
  showLoader(false);
}

async function submitLeaveRequest() {
  const date = $('req-leave-date').value;
  const type = $('req-leave-type').value;
  if (!date) return toast('اختر تاريخ الإجازة', 'warning');
  if ((raw.leaves || []).some(l => l.date === date && l.status !== 'Rejected')) return toast('يوجد طلب إجازة لنفس اليوم بالفعل', 'warning');
  showLoader(true);
  try {
    afterSubmit(await DB.requestLeave(currentUser, { date, type }), 'تم إرسال طلبك للإدارة بنجاح');
    closeModal('teacher-leave-modal');
  } catch (e) { toast(e.message || 'فشل الإرسال', 'error'); }
  showLoader(false);
}

async function manageLeave(reqId, newStatus) {
  showLoader(true);
  try {
    afterSubmit(await DB.setLeaveStatus(currentUser, reqId, newStatus), newStatus === 'Approved' ? 'تم قبول الطلب' : 'تم رفض الطلب');
  } catch (e) { toast(e.message || 'حدث خطأ', 'error'); }
  showLoader(false);
}

async function updateStudentLevel() {
  if (!currentStudent) return;
  const level = $('modal-student-level').value.trim();
  if (!level) return toast('يرجى إدخال المستوى أولاً', 'warning');
  if (currentStudent.unregistered) return toast('هذا الكود غير مسجل في قاعدة الطلاب. أضفه من شاشة الإدارة أولاً.', 'warning');
  showLoader(true);
  try {
    afterSubmit(await DB.updateStudentLevel(currentUser, currentStudent.id, level), 'تم تحديث المستوى بنجاح');
  } catch (e) { toast('خطأ في التحديث: ' + (e.message || ''), 'error'); }
  showLoader(false);
}

async function changePassword() {
  const oldP = $('pw-old').value, newP = $('pw-new').value;
  if (!oldP || newP.length < 6) return toast('أدخل كلمة المرور الحالية وكلمة جديدة من 6 أحرف على الأقل', 'warning');
  if (!navigator.onLine) return toast('تغيير كلمة المرور يحتاج اتصالاً بالإنترنت', 'warning');
  showLoader(true);
  try {
    await DB.changeMyPassword(oldP, newP);
    $('pw-old').value = ''; $('pw-new').value = '';
    closeModal('password-modal');
    toast('تم تغيير كلمة المرور', 'success');
  } catch (e) { toast(DB.translateError(e), 'error'); }
  showLoader(false);
}

/* ================= شاشة الإدارة ================= */

let editingStudent = null;
let editingUser = null;
let adminStudentRows = [];
let adminRecordRows = [];

function renderAdmin() {
  if (!isAdmin()) return;
  const term = $('admin-student-search').value.trim().toLowerCase();
  const all = [...(raw.students || [])].sort((a, b) => String(a.id).localeCompare(String(b.id), 'ar', { numeric: true }));
  adminStudentRows = all.filter(s => !term || String(s.name || '').toLowerCase().includes(term) || String(s.id).includes(term));
  $('admin-students-count').textContent = `${all.length} طالب`;
  $('table-admin-students').tBodies[0].innerHTML = adminStudentRows.slice(0, 300).map((s, i) => `
    <tr class="clickable" data-action="edit-student" data-idx="${i}" style="${s.active === false ? 'opacity:0.5' : ''}">
      <td style="font-weight:900; color:var(--primary)">${esc(s.id)}</td>
      <td style="font-weight:700;">${esc(s.name)}${isCadre(s) ? ' <span class="badge bg-pending">كادر</span>' : ''}</td>
      <td>${esc(s.shift || '-')}</td>
      <td><i class="fas fa-pen text-muted"></i></td>
    </tr>`).join('') || emptyRow(4, 'لا يوجد طلاب. أضف طالباً أو استورد ملف CSV.');

  const users = [...(raw.users || [])].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  $('table-admin-users').tBodies[0].innerHTML = users.map(u => `
    <tr class="clickable" data-action="edit-user" data-uid="${esc(u.uid)}" style="${u.active === false ? 'opacity:0.5' : ''}">
      <td style="font-weight:800;">${esc(u.name)}</td>
      <td dir="ltr">${esc(u.username || '')}</td>
      <td><span class="badge ${u.role === 'Admin' ? 'bg-pending' : 'bg-approved'}">${u.role === 'Admin' ? 'مدير' : 'مدرس'}</span></td>
      <td>${esc(u.annualBalance ?? 21)}</td>
    </tr>`).join('') || emptyRow(4);

  adminRecordRows = [...(raw.attendance || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  $('table-admin-records').tBodies[0].innerHTML = adminRecordRows.map((r, i) => `
    <tr>
      <td>${esc(fmtDate(r.date))}</td>
      <td style="font-size:12px;">${esc((r.programs || []).join('، '))}</td>
      <td style="font-size:12px;">${esc(r.createdByName || '')}<br><span class="text-muted">${esc((r.teacherNames || []).join('، '))}</span></td>
      <td>${esc((r.studentIds || []).length)} <button class="icon-btn danger" style="padding:4px 8px; font-size:12px;" data-action="delete-record" data-idx="${i}" aria-label="حذف السجل"><i class="fas fa-trash"></i></button></td>
    </tr>`).join('') || emptyRow(4, 'لا توجد سجلات في هذه الفترة');

  const activeStudents = all.filter(s => s.active !== false).length;
  const activeUsers = users.filter(u => u.active !== false).length;
  $('admin-users-count').textContent = `${users.length} مستخدم`;
  $('admin-records-count').textContent = `${adminRecordRows.length} سجل`;
  $('admin-kpis').innerHTML = [
    ['fa-user-graduate', activeStudents, 'طالب مسجل', 'blue'],
    ['fa-chalkboard-user', activeUsers, 'مستخدم نشط', 'green'],
    ['fa-list-check', adminRecordRows.length, 'سجل حضور في الفترة', 'violet'],
    ['fa-square-check', (raw.activities || []).filter(a => a && a.keyword && !a.hidden).length, 'اختيار للأداء اليومي', 'orange']
  ].map(([i, v, l, c]) => `<div class="kpi ${c}"><i class="fas ${i}"></i><div><b>${esc(v.toLocaleString('en-US'))}</b><span>${l}</span></div></div>`).join('');

  renderChoicesAdmin();
}

function switchAdminTab(name) {
  document.querySelectorAll('.admin-view').forEach(v => v.classList.add('hidden'));
  document.querySelectorAll('.admin-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('admin-view-' + name).classList.remove('hidden');
}

function openStudentEditor(s) {
  editingStudent = s || null;
  $('se-id').value = s ? s.id : '';
  $('se-id').disabled = !!s;
  $('se-name').value = s ? s.name || '' : '';
  $('se-shift').value = s ? s.shift || '' : 'صباحي';
  $('se-type').value = s && isCadre(s) ? 'كادر' : 'طالب';
  $('se-level').value = s ? s.newLevel || s.currentLevel || '' : '';
  $('se-guardian').value = s ? s.guardianName || '' : '';
  $('se-phone').value = s ? studentPhone(s) : '';
  $('se-active').checked = !s || s.active !== false;
  $('se-delete').classList.toggle('hidden', !s);
  openModal('student-edit-modal');
}

async function saveStudentForm() {
  const id = $('se-id').value.trim();
  const name = $('se-name').value.trim();
  if (!id || !name) return toast('الكود والاسم مطلوبان', 'warning');
  if (/[\/\s]/.test(id)) return toast('الكود يجب ألا يحتوي على مسافات أو /', 'warning');
  if (!editingStudent && (raw.students || []).some(s => String(s.id) === id)) return toast('هذا الكود مستخدم لطالب آخر', 'warning');
  const level = $('se-level').value.trim();
  const student = {
    id, name, shift: $('se-shift').value, type: $('se-type').value, isCadre: $('se-type').value === 'كادر',
    guardianName: $('se-guardian').value.trim(), parentPhone: $('se-phone').value.trim(), active: $('se-active').checked
  };
  if (editingStudent) student.newLevel = level;
  else student.currentLevel = level;
  try {
    afterSubmit(await DB.saveStudent(currentUser, student), 'تم حفظ بيانات الطالب');
    closeModal('student-edit-modal');
  } catch (e) { toast(e.message, 'error'); }
}

async function deleteStudentForm() {
  if (!editingStudent || !confirm(`حذف الطالب "${editingStudent.name}" نهائياً؟\nسجلات حضوره السابقة ستبقى. (يمكنك بدلاً من ذلك إلغاء علامة "طالب نشط")`)) return;
  try {
    afterSubmit(await DB.deleteStudent(editingStudent.id), 'تم حذف الطالب');
    closeModal('student-edit-modal');
  } catch (e) { toast(e.message, 'error'); }
}

async function importStudentsFile() {
  const file = this.files[0];
  this.value = '';
  if (!file) return;
  const { students, errors } = studentsFromCSV(await file.text());
  if (!students.length) return toast(errors[0] || 'لا توجد بيانات صالحة في الملف', 'error');
  const existing = new Set((raw.students || []).map(s => String(s.id)));
  const updates = students.filter(s => existing.has(s.id)).length;
  const msg = `سيتم استيراد ${students.length} طالب (${students.length - updates} جديد، ${updates} تحديث).` +
    (errors.length ? `\n\nتم تجاهل ${errors.length} سطر:\n${errors.slice(0, 8).join('\n')}` : '') + '\n\nمتابعة؟';
  if (!confirm(msg)) return;
  showLoader(true);
  try { afterSubmit(await DB.importStudents(currentUser, students), `تم استيراد ${students.length} طالب`); }
  catch (e) { toast(e.message, 'error'); }
  showLoader(false);
}

function downloadStudentsTemplate() {
  const rows = (raw.students || []).length
    ? raw.students.map(s => [s.id, s.name, s.shift || '', isCadre(s) ? 'كادر' : 'طالب', s.guardianName || '', studentPhone(s), s.newLevel || s.currentLevel || ''])
    : [['1', 'اسم الطالب', 'صباحي', 'طالب', 'اسم ولي الأمر', '01000000000', 'مستوى أول']];
  downloadCSV('الطلاب.csv', ['الكود', 'الاسم', 'الفترة', 'التصنيف', 'ولي الأمر', 'الهاتف', 'المستوى'], rows);
}

function openUserEditor(uid) {
  const u = uid ? (raw.users || []).find(x => x.uid === uid) : null;
  editingUser = u;
  $('ue-name').value = u ? u.name || '' : '';
  $('ue-username').value = u ? u.username || '' : '';
  $('ue-username').disabled = !!u;
  $('ue-password-group').classList.toggle('hidden', !!u);
  $('ue-online-note').classList.toggle('hidden', !!u);
  $('ue-password').value = '';
  $('ue-role').value = u ? u.role || 'Teacher' : 'Teacher';
  $('ue-balance').value = u ? (u.annualBalance ?? 21) : 21;
  $('ue-report').checked = u ? !!u.canViewReport : false;
  $('ue-finance').checked = u ? !!u.canManageFinance : false;
  $('ue-active').checked = !u || u.active !== false;
  // كلمة مرورك أنت تغيّرها من زر المفتاح
  $('ue-setpw-btn').classList.toggle('hidden', !u || u.uid === currentUser.uid);
  openModal('user-edit-modal');
}

async function saveUserForm() {
  const name = $('ue-name').value.trim();
  const data = {
    name, role: $('ue-role').value, annualBalance: +$('ue-balance').value || 0,
    canViewReport: $('ue-report').checked, canManageFinance: $('ue-finance').checked, active: $('ue-active').checked
  };
  if (!name) return toast('الاسم مطلوب', 'warning');
  if (editingUser && editingUser.uid === currentUser.uid && (data.role !== 'Admin' || !data.active)) {
    return toast('لا يمكنك إزالة صلاحية المدير أو إيقاف حسابك أنت', 'warning');
  }
  showLoader(true);
  try {
    if (editingUser) {
      afterSubmit(await DB.updateUserProfile(editingUser.uid, data), 'تم حفظ التعديلات');
    } else {
      const username = $('ue-username').value.trim();
      const password = $('ue-password').value;
      if (!/^[a-zA-Z0-9._-]{3,}$/.test(username)) throw new Error('اسم المستخدم بالإنجليزية فقط (3 أحرف على الأقل)');
      if (password.length < 6) throw new Error('كلمة المرور 6 أحرف على الأقل');
      if (!navigator.onLine) throw new Error('إنشاء مستخدم جديد يحتاج اتصالاً بالإنترنت');
      await DB.createUserAccount(Object.assign({ username, password }, data));
      toast(`تم إنشاء المستخدم ${username}`, 'success');
    }
    closeModal('user-edit-modal');
  } catch (e) { toast(DB.translateError(e), 'error'); }
  showLoader(false);
}

function openSetPassword() {
  const u = editingUser;
  if (!u) return;
  $('sp-for').textContent = `للمستخدم: ${u.name || ''} (${u.username || ''})`;
  $('sp-password').value = tempPassword();
  closeModal('user-edit-modal');
  openModal('set-password-modal');
}

async function setPassword() {
  const u = editingUser;
  const password = $('sp-password').value.trim();
  if (!u) return;
  if (password.length < 6) return toast('كلمة المرور 6 أحرف على الأقل', 'warning');
  showLoader(true);
  try {
    await DB.setUserPassword(currentUser, u, password);
    closeModal('set-password-modal');
    alert(`تم تعيين كلمة المرور الجديدة.\n\nاسم المستخدم: ${u.username}\nكلمة المرور: ${password}\n\nسلّمها للمستخدم واطلب منه تغييرها من زر المفتاح أعلى الشاشة.`);
  } catch (e) { toast(DB.translateError(e), 'error'); }
  showLoader(false);
}

async function deleteRecord(idx) {
  const r = adminRecordRows[idx];
  if (!r || !confirm(`حذف سجل حضور يوم ${fmtDate(r.date)} (${(r.studentIds || []).length} طالب)؟`)) return;
  try { afterSubmit(await DB.deleteAttendance(r._id), 'تم حذف السجل'); } catch (e) { toast(e.message, 'error'); }
}

async function exportBackupFile() {
  if (!navigator.onLine && !confirm('أنت غير متصل. النسخة ستحتوي على البيانات المحفوظة على هذا الجهاز فقط. متابعة؟')) return;
  showLoader(true);
  try {
    const backup = await DB.exportBackup();
    const blob = new Blob([JSON.stringify(backup, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `masrbokra-backup-${getLocalToday()}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    toast('تم تحميل النسخة الاحتياطية', 'success');
  } catch (e) { toast(DB.translateError(e), 'error'); }
  showLoader(false);
}

async function importBackupFile() {
  const file = this.files[0];
  this.value = '';
  if (!file) return;
  let backup;
  try { backup = JSON.parse(await file.text()); } catch (e) { return toast('الملف ليس JSON صالحاً', 'error'); }
  if (!backup || !backup.collections) return toast('ملف غير صالح', 'error');

  // حسابات المستخدمين الموجودة في الملف ولم تُنشأ بعد (ملف النقل من Google Sheets)
  const existing = new Set((raw.users || []).map(u => String(u.username || '').toLowerCase()));
  const fileUsers = (backup.collections.users || []).filter(u => u && u.username);
  const missing = fileUsers.filter(u => !existing.has(String(u.username).toLowerCase()));

  const counts = Object.entries(backup.collections).filter(([k]) => k !== 'users').map(([k, v]) => `${k}: ${v.length}`).join('\n');
  const usersLine = missing.length
    ? `\n\nسيتم إنشاء ${missing.length} حساب مستخدم جديد بكلمات مرور مؤقتة (يُحمَّل ملف بها بعد الانتهاء):\n${missing.map(u => `${u.name} (${u.username})`).join('، ')}`
    : '';
  if (!confirm(`سيتم استرجاع:\n${counts}${usersLine}\n\nمتابعة؟`)) return;
  if (missing.length && !navigator.onLine) return toast('إنشاء الحسابات يحتاج اتصالاً بالإنترنت', 'warning');

  showLoader(true);
  const created = [], failed = [];
  try {
    for (const u of missing) {
      const password = tempPassword();
      try {
        const uid = await DB.createUserAccount({
          username: u.username, name: u.name, password, role: u.role === 'Admin' ? 'Admin' : 'Teacher',
          annualBalance: u.annualBalance ?? 21, canViewReport: !!u.canViewReport
        });
        created.push({ uid, username: String(u.username).toLowerCase(), name: u.name, password });
      } catch (e) {
        failed.push(`${u.username}: ${DB.translateError(e)}`);
      }
    }
    const allUsers = (raw.users || []).concat(created);
    const { collections, unlinked } = linkLegacyImport(backup.collections, allUsers, currentUser);
    const n = await DB.importBackup({ collections });
    if (created.length) {
      downloadCSV(`حسابات_المستخدمين_${getLocalToday()}.csv`, ['الاسم', 'اسم المستخدم', 'كلمة المرور المؤقتة'],
        created.map(c => [c.name, c.username, c.password]));
    }
    toast(`تم استرجاع ${n} سجل${created.length ? ` وإنشاء ${created.length} حساب` : ''}`, 'success');
    const notes = [];
    if (failed.length) notes.push(`تعذر إنشاء هذه الحسابات:\n${failed.join('\n')}`);
    if (unlinked.length) notes.push(`أسماء في السجلات بدون حساب مطابق (حُفظت بالاسم فقط):\n${unlinked.join('، ')}`);
    if (created.length) notes.push('تم تحميل ملف بكلمات المرور المؤقتة. سلّم كل مستخدم كلمته واطلب منه تغييرها من زر المفتاح أعلى الشاشة.');
    if (notes.length) alert(notes.join('\n\n'));
  } catch (e) {
    toast(DB.translateError(e), 'error');
    if (created.length) {
      downloadCSV(`حسابات_المستخدمين_${getLocalToday()}.csv`, ['الاسم', 'اسم المستخدم', 'كلمة المرور المؤقتة'], created.map(c => [c.name, c.username, c.password]));
    }
  }
  showLoader(false);
}

/* ================= النوافذ المنبثقة ================= */

function openModal(id) {
  const m = $(id);
  m.style.display = 'flex';
  const focusable = m.querySelector('input, select, textarea, button:not(.close-modal)');
  // لا يُسحب المؤشر ممن بدأ الكتابة فعلاً
  if (focusable) setTimeout(() => { if (!m.contains(document.activeElement)) focusable.focus({ preventScroll: true }); }, 50);
}

function closeModal(id) {
  $(id).style.display = 'none';
  if (id === 'audience-modal' && audienceResolve) { const r = audienceResolve; audienceResolve = null; r(null); }
  if (id === 'scanner-modal') stopScanner();
  if (id === 'student-modal') $('student-card-area').innerHTML = '';
}

function openStudentModal(s) {
  currentStudent = s;
  $('modal-name').textContent = s.name || '';
  $('modal-code').textContent = 'كود: ' + (s.id ?? '');
  setImageWithFallback($('modal-img'), [s.photo, `images/${encodeURIComponent(s.id)}.jpg`], s.name);
  $('modal-days').textContent = s.days || 0;
  $('modal-lecs').textContent = s.lectures || 0;
  $('modal-student-level').value = s.newLevel || s.currentLevel || '';
  $('student-card-area').innerHTML = '';

  const rows = [];
  if (s.shift) rows.push(['الفترة', esc(s.shift)]);
  if (isCadre(s)) rows.push(['التصنيف', 'كادر']);
  if (s.currentLevel) rows.push(['المستوى الحالي', esc(s.currentLevel)]);
  if (s.newLevel && s.newLevel !== s.currentLevel) rows.push(['المستوى الجديد', esc(s.newLevel)]);
  if (s.guardianName || s.parentName) rows.push(['ولي الأمر', esc(s.guardianName || s.parentName)]);
  const phone = studentPhone(s);
  if (phone) rows.push(['الهاتف', `<a href="tel:${esc(phone)}">${esc(phone)}</a> &nbsp; <a href="${esc(whatsappLink(phone))}" target="_blank" rel="noopener" style="color:#16a34a;"><i class="fab fa-whatsapp"></i></a>`]);
  if (s.lastDate) rows.push(['آخر حضور', esc(fmtDate(s.lastDate))]);
  $('modal-profile-rows').innerHTML = rows.map(([k, v]) => `<div class="profile-row"><span>${k}</span><span>${v}</span></div>`).join('');

  const counts = {};
  (Array.isArray(s.programs) ? s.programs : []).forEach(p => { counts[p] = (counts[p] || 0) + 1; });
  $('modal-programs-list').innerHTML = Object.keys(counts).map(p => {
    const pd = PROGRAMS_LIST.find(pl => pl.name === p) || { icon: 'fa-check', color: '#4f46e5' };
    return `<div class="chip selected" style="padding: 6px 14px; font-size:13px; border-color:${pd.color}; color:${pd.color}; background: var(--surface-soft);"><i class="fas ${pd.icon}"></i> <span>${esc(p)}</span><span style="background:${pd.color}; color:white; border-radius:10px; padding: 2px 8px; font-size:11px;">${counts[p]}</span></div>`;
  }).join('') || '<span class="muted-note">لا يوجد</span>';

  const dates = Array.isArray(s.dates) ? s.dates : (Array.isArray(s.attendanceDates) ? s.attendanceDates : []);
  $('modal-history-wrap').classList.toggle('hidden', !dates.length);
  $('modal-history').innerHTML = dates.map(dt => `<span class="badge">${esc(fmtDate(dt))}</span>`).join('');

  openModal('student-modal');
}

async function showStudentCard() {
  if (!currentStudent) return;
  const s = currentStudent;
  try { await loadScript(LIBS.qrCode); } catch (e) { /* */ }
  if (typeof QRCode === 'undefined') return toast('مولّد QR يحتاج اتصالاً بالإنترنت أول مرة', 'warning');
  $('student-card-area').innerHTML = `
    <div class="id-card">
      <div class="qr" id="card-qr"></div>
      <div class="info">
        <div style="display:flex; align-items:center; gap:6px; margin-bottom:6px;"><img class="logo" src="logo.jpg" alt=""><strong style="font-size:12px;">جمعية مصر بكرة للتنمية</strong></div>
        <h4>${esc(s.name)}</h4>
        <small>الكود: ${esc(s.id)}</small>
        ${s.shift ? `<small>الفترة: ${esc(s.shift)}</small>` : ''}
      </div>
    </div>
    <button class="btn btn-primary" data-action="print-card"><i class="fas fa-print"></i> طباعة الكارت</button>`;
  new QRCode($('card-qr'), { text: String(s.id), width: 110, height: 110, correctLevel: QRCode.CorrectLevel.M });
}

function printCard() {
  document.body.classList.add('printing-card');
  window.print();
  setTimeout(() => document.body.classList.remove('printing-card'), 500);
}

let openProfileUid = null;
function openTeacherProfileModal(t) {
  openProfileUid = t.uid || null;
  $('tp-name').textContent = t.name || '';
  setImageWithFallback($('tp-img'), [t.photo, t.username && `images/${encodeURIComponent(t.username)}.jpg`, `images/${encodeURIComponent(t.name)}.jpg`], t.name);
  $('tp-balance').textContent = t.balance || 0;
  $('tp-present').textContent = t.presentDays || 0;
  $('tp-absent').textContent = t.absentDays || 0;
  $('tp-leaves').textContent = t.leaveDays || 0;
  tpSheetTeacher = t;
  $('tp-sheet').classList.add('hidden');
  $('tp-late').classList.add('hidden');
  setLateTile(t);
  openModal('teacher-profile-modal');
}

/** كشف أيام المدرس في الفترة: التاريخ واليوم والحالة (حضور / غياب / إجازة بنوعها) */
let tpSheetTeacher = null, tpSheetFilter = 'all';
const TP_STATUS = {
  present: ['حضور', 'var(--success)', 'fa-check'], absent: ['غياب', 'var(--danger)', 'fa-times'], leave: ['إجازة', 'var(--warning)', 'fa-umbrella-beach'],
  extra: ['إضافي', 'var(--primary)', 'fa-plus'], pending: ['معلّق', '#8a6d00', 'fa-hourglass-half']
};
const SHIFT_AR = { morning: 'صباحي', evening: 'مسائي' };
const WD_AR = { 6: 'السبت', 0: 'الأحد', 1: 'الاثنين', 2: 'الثلاثاء', 3: 'الأربعاء', 4: 'الخميس', 5: 'الجمعة' };
const hmText = (m) => (m >= 60 ? `${Math.floor(m / 60)} س ${m % 60} د` : `${m} د`);
/** كارت «تأخير»: عدد أيام التأخير وإجماليه */
function setLateTile(t) {
  const late = (t.lateness || []).filter(r => r.minutes > 0);
  const total = late.reduce((s, r) => s + r.minutes, 0);
  $('tp-late-count').textContent = late.length;
  $('tp-late-total').textContent = total ? hmText(total) : '';
}
/** تقرير مواعيد الحضور والتأخير (يُفتح من كارت «تأخير») */
function renderTeacherLate(t) {
  const rows = t.lateness || [];
  $('tp-late').classList.remove('hidden');
  if (!rows.length) {
    $('tp-late-summary').innerHTML = '';
    $('tp-late-body').innerHTML = '<tr><td colspan="4" class="muted-note" style="padding:16px;">لا توجد أيام مسجّلة بزر البصمة في هذه الفترة.</td></tr>';
    return;
  }
  const late = rows.filter(r => r.minutes > 0);
  const total = late.reduce((s, r) => s + r.minutes, 0);
  const hm = hmText;
  $('tp-late-summary').innerHTML = `<span>أيام مسجّلة: <b>${rows.length}</b></span><span>في الموعد: <b style="color:var(--success)">${rows.length - late.length}</b></span>
    <span>متأخر: <b style="color:var(--danger)">${late.length}</b></span><span>إجمالي التأخير: <b>${hm(total)}</b></span>${late.length ? `<span>متوسط: <b>${hm(Math.round(total / late.length))}</b></span>` : ''}`;
  $('tp-late-body').innerHTML = rows.map((r) => `<tr><td>${esc(shortDate(r.date))}</td><td>${SHIFT_AR[r.shift] || ''}</td><td dir="ltr">${esc(r.time)}${r.inside ? '' : ' <small title="بموافقة المدير">✓م</small>'}</td>
    <td style="font-weight:800; color:${r.minutes ? 'var(--danger)' : 'var(--success)'}">${r.minutes ? hm(r.minutes) : 'في الموعد'}</td></tr>`).join('');
}
function renderTeacherSheet(filter = 'all') {
  const t = tpSheetTeacher;
  if (!t) return;
  tpSheetFilter = filter;
  const log = t.dayLog || [];
  const rows = log.filter(r => filter === 'all' || r.status === filter);
  const d = dashboardData && dashboardData.data;
  $('tp-sheet-period').textContent = d && d.start ? `(${shortDate(d.start)} — ${shortDate(d.end)})` : '';
  document.querySelectorAll('#tp-sheet .tp-filters .chip').forEach(c => {
    const n = c.dataset.filter === 'all' ? log.length : log.filter(r => r.status === c.dataset.filter).length;
    c.classList.toggle('selected', c.dataset.filter === filter);
    c.textContent = `${TP_STATUS[c.dataset.filter] ? TP_STATUS[c.dataset.filter][0] : 'الكل'} (${n})`;
  });
  const weekday = (s) => new Date(s + 'T00:00:00').toLocaleDateString('ar-EG', { weekday: 'long' });
  const sum = [];
  if (t.schedule) sum.push(`<span>جدوله: <b>${t.schedule.length ? [6, 0, 1, 2, 3, 4, 5].filter(x => t.schedule.includes(x)).map(x => WD_AR[x]).join('، ') : 'بدون أيام'}</b></span>`);
  if (t.compensatedDays) sum.push(`<span>غياب عوّضه حضور إضافي: <b>${t.compensatedDays}</b></span>`);
  if (t.surplusDays) sum.push(`<span class="tp-surplus"><i class="fas fa-star"></i> حضر <b>${t.surplusDays}</b> يوم زيادة عن جدوله</span>`);
  if (t.pendingDays) sum.push(`<span style="color:#8a6d00">طلبات حضور معلّقة: <b>${t.pendingDays}</b></span>`);
  $('tp-sheet-summary').innerHTML = sum.join('');
  $('tp-sheet-body').innerHTML = rows.length ? rows.map((r, i) => {
    const [label, color, icon] = TP_STATUS[r.status];
    return `<tr><td>${i + 1}</td><td>${esc(fmtDate(r.date))}</td><td>${esc(weekday(r.date))}</td>
      <td style="color:${color}; font-weight:800;"><i class="fas ${icon}"></i> ${label}${r.type ? ` <small>(${esc(r.type)})</small>` : ''}${r.note ? ` <small class="text-muted">— ${esc(r.note)}</small>` : ''}${r.compensatedBy ? ` <small style="color:var(--success)">(عوّضه حضور ${esc(shortDate(r.compensatedBy))})</small>` : ''}${r.compensates ? ` <small>(عوّض غياب ${esc(shortDate(r.compensates))})</small>` : ''}</td></tr>`;
  }).join('') : `<tr><td colspan="4" class="muted-note" style="padding:16px;">لا توجد أيام ${filter === 'all' ? '' : TP_STATUS[filter][0]} في هذه الفترة.</td></tr>`;
  $('tp-sheet').classList.remove('hidden');
  $('tp-late').classList.add('hidden');
}

/* ================= الرئيسية: لوحة البصمة ================= */

// حضور الشهر الحالي للحلقة حول البصمة (مستقل عن فترة التقارير)
const home = { month: '', attendance: [], unsub: null, lastSync: null };

function watchHomeMonth() {
  const today = getLocalToday();
  const month = today.slice(0, 7);
  if (home.month === month && home.unsub) return;
  if (home.unsub) home.unsub();
  home.month = month;
  home.attendance = [];
  home.unsub = DB.watchAttendance(month + '-01', month + '-31', (rows) => { home.attendance = rows; scheduleRecompute(); }, (m) => console.warn('home month', m));
}

function stopHomeMonth() {
  if (home.unsub) home.unsub();
  home.unsub = null; home.month = '';
}

function renderHome() {
  if (!currentUser || !$('fg-month')) return;
  const today = getLocalToday();
  if (home.month !== today.slice(0, 7)) watchHomeMonth();
  const day = new Date(today + 'T00:00:00');
  $('hx-date-text').textContent = day.toLocaleDateString('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long' });
  const me = (raw.users || []).find(u => u.uid === currentUser.uid) || currentUser;
  const ciStart = (currentWorkplace() || {}).startDate || null;
  // المدير لا يُسجَّل في كشوف الحضور، فحضوره يُحسب من بدء البصمة فقط
  let start = home.month + '-01';
  if (isAdmin()) start = !ciStart ? today : ciStart > start ? ciStart : start;
  const d = buildDashboard({
    students: [], users: [me], activities: [], performance: [], leaves: raw.leaves, attendance: home.attendance,
    checkins: raw.checkins || [], checkinStart: ciStart,
    calendar: currentCalendar(), shifts: currentShifts(),
    start, end: today, me: currentUser, today
  });
  const t = d.teachersReport.find(x => x.uid === currentUser.uid) || {};
  const present = t.presentDays || 0, absent = t.absentDays || 0, leave = t.leaveDays || 0;
  const total = present + absent;
  const pct = total ? Math.round(present / total * 100) : 0;
  const arc = $('fg-arc');
  arc.setAttribute('stroke-dasharray', `${pct} 100`);
  arc.style.opacity = pct ? 1 : 0;
  const month = day.toLocaleDateString('ar-EG-u-nu-latn', { month: 'long' });
  const since = start.endsWith('-01') ? `في ${month}` : `منذ ${new Date(start + 'T00:00:00').toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' })}`;
  $('fg-month').innerHTML = total || leave
    ? `حضورك ${since}: <span class="pct">${pct}%</span> · حاضر <b>${present}</b> · غائب <b>${absent}</b>${leave ? ` · إجازة <b>${leave}</b>` : ''}`
    : `لا توجد أيام عمل محسوبة لك ${since} بعد`;
  if (navigator.onLine && !cacheOnly) home.lastSync = new Date();
  renderHeroSync();
  fitHome();
}

/** سطر «آخر تحديث» على الواجهة، ويحل محل شريط الاتصال في الرئيسية */
function renderHeroSync() {
  const el = $('hx-updated-text');
  if (!el) return;
  const box = el.parentElement;
  const off = !navigator.onLine;
  const pending = pendingCount ? ` · ${pendingCount} عملية بانتظار الرفع` : '';
  box.classList.toggle('offline', off || !!pendingCount);
  box.classList.toggle('syncing', !off && cacheOnly);
  box.querySelector('i').className = 'fas ' + (off ? 'fa-triangle-exclamation' : 'fa-rotate-right');
  const time = (home.lastSync || new Date()).toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
  el.textContent = off ? `بدون إنترنت: يعمل من البيانات المحفوظة${pending}`
    : cacheOnly ? `جاري المزامنة...${pending}` : `آخر تحديث ${time}${pending}`;
}

/**
 * تصغير البصمة (ثم مساحة الصورة) حتى يظهر كل الجزء السفلي حتى «بياناتي»
 * فوق شريط القائمة بدون سحب للأعلى
 */
const FIT = { gauge: 128, art: 0, gaugeMin: 110, raf: 0 };
function fitHome() {
  cancelAnimationFrame(FIT.raf);
  FIT.raf = requestAnimationFrame(() => {
    const hero = $('home-hero'), gauge = $('fp-panel'), btn = $('my-info-btn');
    if (!hero || !gauge || !btn || !document.body.classList.contains('home-hero') || $('view-home').classList.contains('hidden')) return;
    ['--hx-art', '--hx-min'].forEach(v => hero.style.removeProperty(v));
    hero.classList.remove('squeezed');
    gauge.style.removeProperty('--fg-size');
    const nav = document.querySelector('.bottom-nav');
    const navTop = nav ? nav.getBoundingClientRect().top : innerHeight;
    const limit = navTop > innerHeight / 2 ? navTop - 12 : innerHeight - 28;
    const over = () => btn.getBoundingClientRect().bottom + scrollY - limit;
    let o = over();
    if (o <= 0) return;
    // ١) البصمة حتى حجم مريح، ٢) ثم مساحة الصورة، ٣) ثم البصمة لأصغر حجم
    const size = gauge.getBoundingClientRect().width;
    const g = Math.max(Math.min(FIT.gauge, size), size - o);
    gauge.style.setProperty('--fg-size', g + 'px');
    if ((o = over()) <= 0) return;
    const art = hero.querySelector('.hx-art').getBoundingClientRect().height;
    hero.style.setProperty('--hx-min', '0px');
    const a = Math.max(FIT.art, art - o);
    hero.style.setProperty('--hx-art', a + 'px');
    // مساحة الصورة صارت ضيقة: تُغمَّق أسفلها حتى لا تتداخل كتابتها مع الأزرار
    hero.classList.toggle('squeezed', a < 130);
    if ((o = over()) <= 0) return;
    gauge.style.setProperty('--fg-size', Math.max(FIT.gaugeMin, g - o) + 'px');
  });
}

/** علامات الساعة داخل البصمة */
function drawGaugeTicks() {
  const g = $('fg-ticks');
  if (!g || g.childElementCount) return;
  let h = '';
  for (let i = 0; i < 60; i++) {
    const a = i * Math.PI / 30, major = i % 5 === 0, r1 = major ? 95 : 99, r2 = 104;
    const x = (r) => (140 + r * Math.sin(a)).toFixed(1), y = (r) => (140 - r * Math.cos(a)).toFixed(1);
    h += `<line${major ? ' class="major"' : ''} x1="${x(r1)}" y1="${y(r1)}" x2="${x(r2)}" y2="${y(r2)}"/>`;
  }
  g.innerHTML = h;
}

/* ---------- إعدادات المظهر (المدير) ---------- */

function renderAppearanceAdmin() {
  const grid = $('ap-grid');
  if (!grid) return;
  const has = IMG_DATA.test(appearance.homeBgData || '');
  let cur = HOME_BGS.includes(appearance.homeBg) ? appearance.homeBg : 'newyear';
  if (cur === 'custom' && !has) cur = 'newyear';
  grid.querySelectorAll('.ap-opt').forEach(b => { const on = b.dataset.bg === cur; b.classList.toggle('active', on); b.setAttribute('aria-checked', String(on)); });
  const thumb = $('ap-custom-thumb');
  thumb.style.backgroundImage = has ? `url("${appearance.homeBgData}")` : '';
  thumb.classList.toggle('has', has);
  $('ap-festive').checked = appearance.festive !== false;
}

async function saveAppearanceSetting(patch, msg) {
  showLoader(true);
  try { afterSubmit(await DB.saveAppearance(currentUser, patch), msg); }
  catch (e) { toast(e.message || 'تعذر حفظ المظهر', 'error'); renderAppearanceAdmin(); }
  showLoader(false);
}

function chooseHomeBg(bg) {
  if (bg === 'custom' && !IMG_DATA.test(appearance.homeBgData || '')) return $('ap-file').click();
  saveAppearanceSetting({ homeBg: bg }, 'تم تغيير خلفية الرئيسية');
}

/** تصغير الصورة على الجهاز قبل حفظها (مستند Firestore لا يتجاوز 1 ميجا) */
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const tries = [[1600, 0.8], [1600, 0.68], [1280, 0.66], [1024, 0.6]];
      for (const [side, q] of tries) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext('2d');
        g.fillStyle = '#1c0640'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/jpeg', q);
        if (data.length < 850000) return resolve(data);
      }
      reject(new Error('الصورة كبيرة جداً'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('تعذر قراءة الصورة، اختر صورة JPG أو PNG')); };
    img.src = url;
  });
}

async function onHomeBgFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  showLoader(true);
  try {
    const data = await shrinkImage(file);
    showLoader(false);
    await saveAppearanceSetting({ homeBg: 'custom', homeBgData: data }, 'تم رفع الصورة وتغيير خلفية الرئيسية');
  } catch (e) { showLoader(false); toast(e.message, 'error'); }
}

/** مشاركة بطاقة التهنئة من الهاتف (أو تحميلها إن لم تتوفر المشاركة) */
async function shareGreeting() {
  const url = 'img/greeting-2027.jpg';
  try {
    const blob = await (await fetch(url)).blob();
    const file = new File([blob], 'masr-bokra-2027.jpg', { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      return await navigator.share({ files: [file], title: 'جمعية مصر بكرة للتنمية', text: 'كل عام وأنتم بخير، جمعية مصر بكرة للتنمية تهنئكم بالعام الجديد 2027' });
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = url; a.download = 'تهنئة-مصر-بكرة-2027.jpg';
  document.body.appendChild(a); a.click(); a.remove();
}

function openAttendance() {
  openModal('attendance-modal');
}

/* مظهر الرئيسية: الخلفية (تهنئة العام الجديد، بنفسجي، أو صورة يرفعها المدير) والزينة */
const HOME_BGS = ['newyear', 'purple', 'custom'];
const IMG_DATA = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
let appearance = {};

function onAppearance(a) {
  appearance = a || {};
  const keep = { homeBg: appearance.homeBg || 'newyear', festive: appearance.festive !== false, homeBgData: appearance.homeBg === 'custom' ? (appearance.homeBgData || '') : '' };
  try { localStorage.setItem(STORAGE.appearance, JSON.stringify(keep)); }
  catch (e) { try { localStorage.setItem(STORAGE.appearance, JSON.stringify(Object.assign(keep, { homeBgData: '' }))); } catch (e2) { /* */ } }
  applyAppearance(appearance);
  if (isAdmin()) renderAppearanceAdmin();
}

function applyAppearance(a) {
  const hero = $('home-hero');
  if (!hero || !a) return;
  let bg = HOME_BGS.includes(a.homeBg) ? a.homeBg : 'newyear';
  const custom = bg === 'custom' && IMG_DATA.test(a.homeBgData || '');
  if (bg === 'custom' && !custom) bg = 'newyear';
  hero.dataset.bg = bg;
  $('hx-bg').style.backgroundImage = custom ? `url("${a.homeBgData}")` : '';
  const festive = a.festive !== false;
  hero.classList.toggle('festive', festive);
  renderDeco(festive);
}

/** زينة معلّقة على ركني الورقة البيضاء */
function renderDeco(on) {
  const box = document.querySelector('.hx-deco');
  if (!box) return;
  if (!on) { box.innerHTML = ''; return; }
  if (box.childElementCount) return;
  const ball = (x, len, r, id) => `<g class="orn"><line x1="${x}" y1="0" x2="${x}" y2="${len}" stroke="#c9a64a" stroke-width="1.3" stroke-opacity=".75"/>
    <rect x="${x - 3.5}" y="${len - 1}" width="7" height="5" rx="1.5" fill="#d8b04f"/>
    <circle cx="${x}" cy="${len + 4 + r}" r="${r}" fill="url(#${id})"/>
    <ellipse cx="${x - r * .35}" cy="${len + 4 + r * .6}" rx="${r * .28}" ry="${r * .18}" fill="#fff" fill-opacity=".55" transform="rotate(-30 ${x - r * .35} ${len + 4 + r * .6})"/></g>`;
  const star = (x, len) => `<g class="orn"><line x1="${x}" y1="0" x2="${x}" y2="${len}" stroke="#c9a64a" stroke-width="1.3" stroke-opacity=".75"/>
    <path transform="translate(${x} ${len + 11})" d="M0-11 3.2-3.6 11-3.4 4.9 1.6 7 9.3 0 5 -7 9.3 -4.9 1.6 -11-3.4 -3.2-3.6Z" fill="url(#hxg-gold)"/></g>`;
  const svg = (cls) => `<svg class="${cls}" viewBox="0 0 108 130" aria-hidden="true"><defs>
    <radialGradient id="hxg-gold" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffe7a3"/><stop offset=".6" stop-color="#f2b938"/><stop offset="1" stop-color="#b97c06"/></radialGradient>
    <radialGradient id="hxg-mag" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ffc2e2"/><stop offset=".55" stop-color="#ff4fa3"/><stop offset="1" stop-color="#b0127a"/></radialGradient>
    <radialGradient id="hxg-vio" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#ddd0ff"/><stop offset=".55" stop-color="#8b5cf6"/><stop offset="1" stop-color="#5b21b6"/></radialGradient></defs>
    ${ball(22, 34, 11, 'hxg-mag')}${star(54, 62)}${ball(86, 16, 9, 'hxg-vio')}${ball(38, 88, 8, 'hxg-gold')}</svg>`;
  box.innerHTML = svg('l') + svg('r');
}

function openMyInfo() {
  const d = dashboardData && dashboardData.data;
  if (!d || !d.teachersReport) return toast('جاري تحميل البيانات...', 'warning');
  const mine = d.teachersReport.find(t => t.uid === currentUser.uid) || d.teachersReport.find(t => t.name === currentUser.name);
  if (mine) openTeacherProfileModal(Object.assign({ username: currentUser.username }, mine));
  else toast('لم يتم العثور على إحصائيات لك.', 'warning');
}

/* ================= التنقل والفلاتر ================= */

function switchView(viewName) {
  // التقرير الشامل صار تبويباً داخل التقارير
  if (viewName === 'general') { switchView('reports'); return switchSubTab('general'); }
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  const view = $('view-' + viewName);
  view.classList.remove('hidden');
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = 'viewIn .35s cubic-bezier(.2,.8,.2,1)';
  // صفحة فرعية (مثل الإجازات) تُبرز القسم الذي تتبعه في القائمة
  const navView = view.dataset.parent || viewName;
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === navView));
  document.body.classList.toggle('home-hero', viewName === 'home');
  window.scrollTo({ top: 0 });
  if (viewName === 'home') fitHome();
  if (viewName === 'office') renderOffice();
}

function switchSubTab(name) {
  document.querySelectorAll('#view-reports .sub-view').forEach(v => v.classList.add('hidden'));
  document.querySelectorAll('#reports-sub-tabs .sub-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('sub-view-' + name).classList.remove('hidden');
  if (name === 'charts') renderCharts();
}

function filterTable(inputId, tableId) {
  const term = $(inputId).value.toLowerCase();
  document.querySelectorAll(`#${tableId} tbody tr`).forEach(row => {
    row.style.display = row.innerText.toLowerCase().includes(term) ? '' : 'none';
  });
}

function shortDate(iso) {
  const [y, m, d] = String(iso || '').split('-');
  return y && m && d ? `${+d}/${+m}/${y}` : '-';
}

function renderKpis(d) {
  const st = d.students || [];
  const total = st.reduce((a, s) => a + (s.days || 0), 0);
  const progs = (d.programs || []).filter(p => p.days > 0).length;
  const items = [
    ['fa-calendar-check', d.workingDays || 0, 'يوم نشاط', 'blue'],
    ['fa-user-check', st.length, 'طالب حضر', 'green'],
    ['fa-list-check', total, 'إجمالي الحضور', 'violet'],
    ['fa-layer-group', progs, 'برنامج نُفّذ', 'orange']
  ];
  $('report-kpis').innerHTML = items.map(([i, v, l, c]) => `<div class="kpi ${c}"><i class="fas ${i}"></i><div><b>${esc(v.toLocaleString('en-US'))}</b><span>${l}</span></div></div>`).join('');
}

function presetRanges() {
  const now = new Date(), t = getLocalToday();
  return {
    today: [t, t],
    month: [toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0))],
    year: [`${now.getFullYear()}-01-01`, `${now.getFullYear()}-12-31`],
    all: [ALL_TIME_START, t]
  };
}

function markPreset() {
  const s = $('report-start-date').value, e = $('report-end-date').value, r = presetRanges();
  document.querySelectorAll('.period-seg [data-preset]').forEach(b => {
    const [a, z] = r[b.dataset.preset];
    const on = a === s && z === e;
    b.classList.toggle('active', on); b.setAttribute('aria-pressed', on);
  });
}

function setRange(start, end) {
  $('report-start-date').value = start;
  $('report-end-date').value = end;
}
function applyPreset(name) { setRange(...presetRanges()[name]); markPreset(); fetchDashboard(); }
function setFilterToToday() { applyPreset('today'); }
function setFilterToMonth() { applyPreset('month'); }
function setFilterYear() { applyPreset('year'); }
function setFilterAllTime() { applyPreset('all'); }
function applyDateFilter() {
  const s = $('report-start-date').value, e = $('report-end-date').value;
  if (s && e && s > e) return toast('تاريخ البداية بعد تاريخ النهاية', 'warning');
  fetchDashboard();
}

/* ================= التصدير ================= */

function stamp() { return `${$('report-start-date').value}_${$('report-end-date').value}`; }

/** جدول واحد إلى ملف Excel بترويسة الجمعية (أو معاينته) */
function exportTable(fileName, title, headers, rows, subtitle = '') {
  const longest = (i) => rows.reduce((n, r) => Math.max(n, String(r[i] ?? '').length), headers[i].length);
  const columns = headers.map((label, i) => { const num = rows.length > 0 && rows.every(r => typeof r[i] === 'number' || r[i] === ''); return { label, width: Math.min(3.2, Math.max(0.8, longest(i) / 11)), num, center: num }; });
  const bytes = buildXlsx({ orientation: headers.length > 6 ? 'landscape' : 'portrait', header: ORG, docLine: { ref: '', date: fmtDate(getLocalToday()) }, title, subtitle, sheetName: title, signatures: [], footer: footerTextOf(officeSettings()),
    blocks: [{ kind: 'table', columns, rows: rows.map((r, i) => ({ type: 'data', stripe: i % 2 === 1, cells: r.map(v => ({ v: v ?? '' })) })) }, ...(rows.length ? [] : [{ kind: 'para', text: 'لا توجد بيانات', align: 'center' }])] }, {});
  const name = `${fileName.replace(/[\\/:*?"<>|]/g, '-')}.xlsx`;
  deliverXlsx(bytes, name, () => { const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); });
}
const periodText = () => `من ${$('report-start-date').value} إلى ${$('report-end-date').value}`;

/** أزرار السكانر في الرئيسية: الملفات تبقى على هاتف صاحبها */
function scanMenu(open = $('scan-menu').hidden) { if (open) import('./docscan.js').catch(() => {}); $('scan-menu').hidden = !open; $('hx-scan').setAttribute('aria-expanded', open); if (open) $('scan-menu').querySelector('button').focus({ preventScroll: true }); }
function exportStudents() {
  exportTable(`الطلاب_${stamp()}`, 'حضور الطلاب', ['الكود', 'الاسم', 'الفترة', 'أيام الحضور', 'الحصص', 'المستوى', 'البرامج'],
    visibleStudents.map(s => [String(s.id), s.name, s.shift, s.days || 0, s.lectures || 0, s.newLevel || s.currentLevel || '', [...new Set(s.programs || [])].join(' - ')]), periodText());
}
function exportAbsence() {
  exportTable(`متابعة_الغياب_${stamp()}`, 'متابعة الغياب', ['الكود', 'الاسم', 'الفترة', 'أيام الحضور', 'الهاتف'],
    absenceList.map(s => [String(s.id), s.name, s.shift, s.days || 0, String(studentPhone(s) || '')]), periodText());
}
function exportTeachers() {
  exportTable(`المدرسين_${stamp()}`, 'كشف المدرسين', ['المدرس', 'حضور', 'غياب', 'إجازات', 'الرصيد'],
    (((dashboardData || {}).data || {}).teachersReport || []).map(t => [t.name, t.presentDays || 0, t.absentDays || 0, t.leaveDays || 0, t.balance || 0]), periodText());
}
function exportLeaves() {
  exportTable(`الإجازات_${stamp()}`, 'سجل الإجازات', ['المدرس', 'التاريخ', 'النوع', 'الحالة'],
    getAllLeaves(dashboardData.data).map(l => [l.teacher || currentUser.name, l.date, l.type || '', { Approved: 'مقبول', Rejected: 'مرفوض', Pending: 'قيد المراجعة' }[l.status] || l.status]));
}

/* ================= الوضع الليلي ================= */

function applyThemeIcon() {
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  $('theme-icon').className = dark ? 'fas fa-sun' : 'fas fa-moon';
  document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#0b1220' : '#2563eb');
}
function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(STORAGE.theme, next);
  applyThemeIcon();
  if (!$('sub-view-charts').classList.contains('hidden')) renderCharts();
}

/* ================= الإشعارات (لحظية) ================= */

async function enableNotifications() {
  if (!('Notification' in window)) return toast('المتصفح لا يدعم الإشعارات', 'warning');
  const p = await Notification.requestPermission();
  $('notify-btn').classList.add('hidden');
  toast(p === 'granted' ? 'تم تفعيل الإشعارات' : 'لم يتم السماح بالإشعارات', p === 'granted' ? 'success' : 'warning');
}

async function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (reg) reg.showNotification(title, { body, icon: 'icon-192x192.png', badge: 'icon-192x192.png', lang: 'ar', dir: 'rtl' });
    else new Notification(title, { body, icon: 'icon-192x192.png' });
  } catch (e) { /* تجاهل */ }
}

let knownLeaves = null; // id -> status
function checkLeaveNotifications(leaves) {
  const next = new Map(leaves.map(l => [l.id, l.status]));
  if (knownLeaves) {
    leaves.forEach(l => {
      const before = knownLeaves.get(l.id);
      if (isAdmin() && before === undefined && l.status === 'Pending' && l.teacherUid !== currentUser.uid) {
        notify('طلب إجازة جديد', `${l.teacher} — ${fmtDate(l.date)} (${l.type})`);
      }
      if (!isAdmin() && before === 'Pending' && l.status !== 'Pending') {
        notify('تم الرد على طلب الإجازة', `طلب ${fmtDate(l.date)}: ${l.status === 'Approved' ? 'مقبول ✅' : 'مرفوض ❌'}`);
      }
    });
  }
  knownLeaves = next;
}

/* ================= ربط الأحداث ================= */

const ACTIONS = {
  'logout': () => logout(),
  'account-menu': () => toggleAccountMenu(),
  'toggle-theme': toggleTheme,
  'show-setup': () => { $('login-form').classList.add('hidden'); $('setup-form').classList.remove('hidden'); },
  'hide-setup': () => { $('setup-form').classList.add('hidden'); $('login-form').classList.remove('hidden'); },
  // الجرس: طلبات الحضور المعلقة أولاً إن لم توجد إجازات معلقة
  'go-leaves': () => switchView(checkinAlerts() && !(raw.leaves || []).some(l => l.status === 'Pending') ? 'checkins' : 'leaves'),
  'switch-view': (el) => switchView(el.dataset.view),
  'sub-tab': (el) => switchSubTab(el.dataset.tab),
  'open-shared': (el) => openShared(el),
  'shared-done': (el) => markSharedDone(el),
  'admin-tab': (el) => switchAdminTab(el.dataset.tab),
  'open-modal': (el) => openModal(el.dataset.modal),
  'close-modal': (el) => closeModal(el.closest('.modal').id),
  'my-info': openMyInfo,
  'open-attendance': openAttendance,
  'ap-bg': (el) => chooseHomeBg(el.dataset.bg),
  'ap-upload': () => $('ap-file').click(),
  'ap-share': shareGreeting,
  'toggle-chip': (el) => { el.classList.toggle('selected'); updateProgCount(); },
  'teachers-all': () => { document.querySelectorAll('#teacher-list-upward .teacher-option:not(.locked)').forEach(el => el.classList.add('selected')); updateTeacherLabel(); },
  'teachers-none': () => { document.querySelectorAll('#teacher-list-upward .teacher-option').forEach(el => el.classList.remove('selected')); updateTeacherLabel(); },
  'select-teacher': (el) => {
    if (el.classList.contains('locked')) return toast('لا يُختار إلا مدرس سُجّل حضوره في هذا اليوم (بزر البصمة أو بموافقة الإدارة)', 'warning');
    el.classList.toggle('selected'); updateTeacherLabel();
  },
  'pick-student': (el) => {
    const s = searchMatches[+el.dataset.idx];
    if (s) { if (!appendStudentId(s.id)) toast('الطالب مضاف بالفعل'); }
    $('search-student-name').value = '';
    $('search-student-dropdown').classList.remove('show');
    $('search-student-name').focus();
  },
  'open-scanner': openScanner,
  'submit-attendance': submitAttendance,
  'submit-manual-leave': submitManualLeave,
  'submit-leave-request': submitLeaveRequest,
  'manage-leave': (el) => manageLeave(el.dataset.id, el.dataset.status),
  'update-level': updateStudentLevel,
  'change-password': changePassword,
  'student-card': showStudentCard,
  'print-card': printCard,
  'student-filter': (el) => toggleStudentFilter(el.dataset.filter),
  'open-student': (el) => openStudentModal(visibleStudents[+el.dataset.idx]),
  'open-absent': (el) => openStudentModal(absenceList[+el.dataset.idx]),
  'open-teacher': (el) => openTeacherProfileModal(dashboardData.data.teachersReport[+el.dataset.idx]),
  'tp-late': () => { if (!tpSheetTeacher) return; $('tp-sheet').classList.add('hidden'); renderTeacherLate(tpSheetTeacher); $('tp-late').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
  'tp-sheet': (el) => { renderTeacherSheet(el.dataset.filter || 'all'); $('tp-sheet').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); },
  'open-teacher-sheet': (el) => { openTeacherProfileModal(dashboardData.data.teachersReport[+el.dataset.idx]); renderTeacherSheet(el.dataset.filter || 'all'); },
  'filter-today': setFilterToToday,
  'filter-month': setFilterToMonth,
  'filter-all-time': setFilterAllTime,
  'filter-year': setFilterYear,
  'apply-date-filter': applyDateFilter,
  'export-students': exportStudents,
  'export-absence': exportAbsence,
  'aud-confirm': confirmAudience,
  'export-teachers': exportTeachers,
  'export-leaves': exportLeaves,
  'enable-notifications': enableNotifications,
  // الإدارة
  'new-student': () => openStudentEditor(null),
  'edit-student': (el) => openStudentEditor(adminStudentRows[+el.dataset.idx]),
  'save-student': saveStudentForm,
  'delete-student': deleteStudentForm,
  'import-students': () => $('students-csv-input').click(),
  'students-template': downloadStudentsTemplate,
  'new-user': () => openUserEditor(null),
  'edit-user': (el) => openUserEditor(el.dataset.uid),
  'save-user': saveUserForm,
  'open-set-password': openSetPassword,
  'generate-password': () => { $('sp-password').value = tempPassword(); },
  'set-password': setPassword,
  'delete-record': (el) => deleteRecord(+el.dataset.idx),
  'scan-menu': () => scanMenu(),
  'scan-open': (el) => { scanMenu(false); const k = el.dataset.k; import('./docscan.js').then(m => m.scanDocuments({ toast, device: true, ocr: k === 'ocr', start: k === 'ocr' ? '' : k })).catch(() => toast('تعذر فتح السكانر. تحقق من الاتصال', 'error')); },
  'export-backup': exportBackupFile,
  'import-backup': () => $('backup-input').click()
};

function bindEvents() {
  // تغيير التاريخ يطبّق الفترة مباشرة (بدون زر "تطبيق")
  let rangeTimer = null;
  ['report-start-date', 'report-end-date'].forEach(id => $(id).addEventListener('change', () => {
    clearTimeout(rangeTimer);
    rangeTimer = setTimeout(() => { markPreset(); applyDateFilter(); }, 250);
  }));
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el && ACTIONS[el.dataset.action]) {
      e.preventDefault();
      ACTIONS[el.dataset.action](el, e);
    }
    if (!$('scan-menu').hidden && !e.target.closest('#scan-menu, #hx-scan')) scanMenu(false);
    if (!e.target.closest('#search-student-name, #search-student-dropdown')) $('search-student-dropdown').classList.remove('show');
    if (e.target.classList && e.target.classList.contains('modal')) closeModal(e.target.id);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('scan-menu').hidden) { scanMenu(false); $('hx-scan').focus(); }
      document.querySelectorAll('.modal').forEach(m => { if (m.style.display === 'flex') closeModal(m.id); });
      $('search-student-dropdown').classList.remove('show');
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-action][role="button"]')) {
      e.preventDefault(); e.target.click();
    }
  });

  $('login-form').addEventListener('submit', handleLogin);
  $('setup-form').addEventListener('submit', handleSetup);
  $('search-student-name').addEventListener('input', handleStudentSearch);
  $('search-student-name').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = $('search-student-dropdown').querySelector('[data-action="pick-student"]');
      if (first) first.click();
    }
  });
  $('att-student-ids').addEventListener('input', updateIdsCount);
  $('student-search').addEventListener('input', renderStudentsTable);
  $('teacher-search').addEventListener('input', () => filterTable('teacher-search', 'table-teachers-report'));
  $('admin-student-search').addEventListener('input', renderAdmin);
  $('absence-threshold').addEventListener('input', renderAbsenceTable);
  $('att-date').addEventListener('change', () => { if (currentUser) watchPresenceFor($('att-date').value); });
  $('students-csv-input').addEventListener('change', importStudentsFile);
  $('backup-input').addEventListener('change', importBackupFile);
  $('ap-file').addEventListener('change', (e) => onHomeBgFile(e.target));
  $('ap-festive').addEventListener('change', (e) => saveAppearanceSetting({ festive: e.target.checked }, e.target.checked ? 'تم تفعيل زينة العام الجديد' : 'تم إخفاء الزينة'));

  // تغير الاتصال يغيّر شرط اختيار المدرسين في كشف الحضور (بدون إنترنت)
  const onNet = () => { updateOfflineBanner(); if (currentUser) populateTeacherLists(); };
  window.addEventListener('online', onNet);
  window.addEventListener('offline', onNet);
}

function updateProgCount() {
  const n = document.querySelectorAll('#prog-chips .chip.selected').length;
  $('prog-count').textContent = n ? `${n} مختار` : '';
}

function renderProgramChips() {
  const remembered = new Set(JSON.parse(localStorage.getItem(STORAGE.lastProgs) || '[]'));
  $('prog-chips').innerHTML = PROGRAMS_LIST.map(p =>
    `<button type="button" class="chip ${remembered.has(p.name) ? 'selected' : ''}" data-action="toggle-chip" data-val="${esc(p.name)}"><i class="fas ${p.icon}" style="color: ${p.color};"></i> ${esc(p.name)}</button>`
  ).join('');
  updateProgCount();
}

function init() {
  bindEvents();
  initOffice({
    esc, toast, showLoader, openModal, closeModal, fmtDate, getLocalToday, downloadCSV, exportTable, loadScript, notify, LIBS, switchView,
    getUsers: () => raw.users || [],
    getCheckins: () => raw.checkins || [],
    getCheckinStart: () => (currentWorkplace() || {}).startDate || null,
    getCalendar: () => currentCalendar(), getShifts: () => currentShifts(),
    getPrograms: () => allProgramNames(),
    getStudents: () => raw.students || [],
    getActivities: () => raw.activities || [],
    openSavedReport: (r) => openSavedReport(r),
    chooseAudience, audienceText,
    registerActions: (map) => Object.assign(ACTIONS, map)
  });
  initCheckin({
    esc, toast, openModal, closeModal, fmtDate, getLocalToday, notify, switchView,
    showLoader: (show) => showLoader(show),
    onCheckins: (rows) => { raw.checkins = rows; scheduleRecompute(); },
    onCalendar: () => scheduleRecompute(),
    getUsers: () => raw.users || [],
    getAttendance: () => raw.attendance || [],
    onWorkplace: () => { if (currentUser) { watchPresenceFor($('att-date').value); scheduleRecompute(); } },
    onBadge: (n) => { setOfficeBadge('checkins', n); if (dashboardData && dashboardData.data && isAdmin()) renderLeaves(dashboardData.data); },
    registerActions: (map) => Object.assign(ACTIONS, map)
  });
  initPerf({
    esc, toast, showLoader, openModal, closeModal, getLocalToday, afterSubmit, openForm,
    getRaw: () => raw,
    getRange: () => ({ start: $('report-start-date').value, end: $('report-end-date').value }),
    me: () => currentUser,
    isAdmin: () => isAdmin(),
    programList: () => PROGRAMS_LIST,
    programNames: () => allProgramNames(),
    registerActions: (map) => Object.assign(ACTIONS, map)
  });
  initReportData({
    esc, toast, getLocalToday, openModal, closeModal, showLoader,
    me: () => currentUser, isAdmin: () => isAdmin(),
    getRaw: () => raw, programNames: () => allProgramNames(),
    registerActions: (map) => Object.assign(ACTIONS, map)
  });
  initReport({
    esc, toast, getLocalToday,
    getData: () => (dashboardData && dashboardData.data) || null,
    getRaw: () => raw,
    getRange: () => ({ start: $('report-start-date').value, end: $('report-end-date').value }),
    me: () => currentUser,
    isAdmin: () => isAdmin(),
    canViewReport: () => canViewReport(),
    openTab: (name) => { switchView('reports'); switchSubTab(name); },
    programNames: () => allProgramNames(),
    chooseAudience, audienceText,
    registerActions: (map) => Object.assign(ACTIONS, map)
  });
  applyThemeIcon();
  drawGaugeTicks();
  addEventListener('resize', fitHome);
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(fitHome);
    ['home-hero', 'fg-month', 'shared-home'].forEach(id => $(id) && ro.observe($(id)));
  }
  try { applyAppearance(JSON.parse(localStorage.getItem(STORAGE.appearance) || '{}')); } catch (e) { applyAppearance({}); }
  renderProgramChips();
  const today = getLocalToday();
  ['att-date', 'manual-leave-date', 'req-leave-date', 'perf-date'].forEach(id => { $(id).value = today; });
  // افتراضي التقارير: من بداية العام الجاري
  setRange(...presetRanges().year);
  markPreset();
  updateOfflineBanner();

  if (!DB.isConfigured) return showLogin();
  showLoader(true);
  DB.onPendingWritesChange(n => { pendingCount = n; updateOfflineBanner(); });
  DB.onWriteError((msg) => toast('تعذر رفع عملية محفوظة: ' + msg, 'error'));
  DB.watchSession(onSession);
}

init();

/* ================= Service Worker ================= */

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    if (!reg) return;
    reg.update();
    // فحص التحديث كلما عاد المستخدم للتطبيق (التطبيق المثبت على الجوال يبقى مفتوحاً في الخلفية)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) nw.postMessage({ action: 'SKIP_WAITING' });
      });
    });
  }).catch(err => console.warn('SW registration failed', err));

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    const busy = reportBusy() || getIds().length > 0;
    if (busy) { toast('يتوفر تحديث جديد، سيُطبق عند إعادة فتح التطبيق'); return; }
    refreshing = true;
    window.location.reload();
  });
}
