'use strict';
/* =========================================================
   جمعية مصر بكرة للتنمية - منظومة الحضور
   ========================================================= */

const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbwupj6HnI4efjUTVRcXhWGyXekVAwNUQMQmCQwz4RCAdtQGhhvpTL12c6QHcqSnC9qyew/exec";

// تُستخدم فقط إذا لم يرسل الخادم صلاحية canViewReport مع بيانات المستخدم
const REPORT_USERS_FALLBACK = ['mohamed', 'sohaila', 'admin'];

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
  user: 'mb_user',
  theme: 'mb_theme',
  queue: 'mb_offline_queue',
  dashCache: 'mb_dash_cache',
  lastProgs: 'mb_last_programs',
  lastTeachers: 'mb_last_teachers',
  lastPending: 'mb_last_pending_count',
  leaveStatuses: 'mb_leave_statuses'
};

const ALL_TIME_START = '2013-01-01';
const REFRESH_AFTER_MS = 5 * 60 * 1000;

let currentUser = readJSON(STORAGE.user, null);
let dashboardData = null;
let lastFetchAt = 0;
let activeStudentFilters = new Set(['all']);
let visibleStudents = [];
let teachersCache = [];
let absenceList = [];
let currentStudent = null;
let currentReportImageBox = null;
let charts = {};
let qrScanner = null;

/* ================= أدوات مساعدة ================= */

const $ = (id) => document.getElementById(id);

function readJSON(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* المساحة ممتلئة */ }
}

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
  if (typeof currentUser.canViewReport === 'boolean') return currentUser.canViewReport;
  return REPORT_USERS_FALLBACK.includes(String(currentUser.username || '').toLowerCase());
}

/** تحديد الكادر: يُفضّل حقل صريح من الخادم، ثم الرجوع للطريقة القديمة (كلمة "كادر" في الاسم أو الفترة) */
function isCadre(s) {
  if (typeof s.isCadre === 'boolean') return s.isCadre;
  if (s.type) return String(s.type).includes('كادر');
  return (s.name && s.name.includes('كادر')) || (s.shift && String(s.shift).includes('كادر'));
}

function studentPhone(s) { return s.parentPhone || s.guardianPhone || s.phone || ''; }

function whatsappLink(phone) {
  let p = String(phone).replace(/\D/g, '');
  if (p.startsWith('0')) p = '20' + p.slice(1); // أرقام مصرية
  return 'https://wa.me/' + p;
}

/* ================= الاتصال بالخادم ================= */

class ServerError extends Error {
  constructor(message, code) { super(message || 'خطأ من الخادم'); this.code = code; }
}

/**
 * إرسال طلب إلى Google Apps Script.
 * - يضيف رمز الجلسة (token) لكل طلب ليتحقق الخادم من هوية المستخدم وصلاحيته.
 * - يفحص الرد فعلياً بدلاً من افتراض النجاح.
 * - queueable: عند انقطاع الإنترنت يُحفظ الطلب محلياً ويُرسل لاحقاً.
 */
async function api(payload, { queueable = false } = {}) {
  const body = Object.assign({}, payload);
  if (currentUser) {
    body.token = currentUser.token || '';
    body.authUser = currentUser.username;
  }

  if (queueable && !navigator.onLine) {
    enqueue(body);
    return { status: 'queued' };
  }

  let res;
  try {
    res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(body) });
  } catch (networkErr) {
    if (queueable) { enqueue(body); return { status: 'queued' }; }
    throw new ServerError('تعذر الاتصال بالخادم. تحقق من الإنترنت.', 'NETWORK');
  }
  if (!res.ok) throw new ServerError(`خطأ في الخادم (${res.status})`, 'HTTP');

  let data = null;
  try { data = await res.json(); } catch (e) { data = {}; }

  if (data && (data.status === 'error' || data.status === 'fail')) {
    if (data.code === 'AUTH' || data.code === 'UNAUTHORIZED') {
      toast('انتهت الجلسة، يرجى تسجيل الدخول مرة أخرى', 'error');
      setTimeout(logout, 1500);
    }
    throw new ServerError(data.message, data.code);
  }
  return data || {};
}

/* ---------- طابور الطلبات بدون إنترنت ---------- */

function getQueue() { return readJSON(STORAGE.queue, []); }

function enqueue(body) {
  const q = getQueue();
  q.push({ body, at: Date.now() });
  writeJSON(STORAGE.queue, q);
  updateOfflineBanner();
}

let flushing = false;
async function flushQueue() {
  if (flushing || !navigator.onLine) return;
  const q = getQueue();
  if (!q.length) return;
  flushing = true;
  const remaining = [];
  let sent = 0;
  for (const item of q) {
    try {
      const res = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify(item.body) });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      let data = {}; try { data = await res.json(); } catch (e) { /* رد غير JSON */ }
      if (data.status === 'error') console.warn('رفض الخادم طلباً محفوظاً', data.message, item.body);
      sent++;
    } catch (e) {
      remaining.push(item);
    }
  }
  writeJSON(STORAGE.queue, remaining);
  flushing = false;
  updateOfflineBanner();
  if (sent) { toast(`تم إرسال ${sent} عملية محفوظة بنجاح`, 'success'); fetchDashboard(); }
}

let usingCachedData = false;
function updateOfflineBanner() {
  const banner = $('offline-banner');
  const pending = getQueue().length;
  const parts = [];
  if (!navigator.onLine) parts.push('⚠️ لا يوجد اتصال بالإنترنت');
  if (usingCachedData) parts.push('يتم عرض آخر بيانات محفوظة');
  if (pending) parts.push(`${pending} عملية بانتظار الإرسال`);
  banner.textContent = parts.join(' • ');
  banner.classList.toggle('hidden', parts.length === 0);
}

/* ================= تسجيل الدخول ================= */

async function handleLogin(e) {
  e.preventDefault();
  const u = $('user-input').value.trim();
  const p = $('pass-input').value;
  if (!u || !p) return toast('الرجاء إكمال البيانات', 'warning');
  showLoader(true);
  $('login-error').classList.add('hidden');
  try {
    const data = await api({ action: 'login', username: u, password: p });
    currentUser = data.user || {};
    if (data.token && !currentUser.token) currentUser.token = data.token;
    if (!currentUser.username) currentUser.username = u;
    writeJSON(STORAGE.user, currentUser);
    $('pass-input').value = '';
    await initApp();
  } catch (err) {
    $('login-error').textContent = err.code === 'NETWORK' || err.code === 'HTTP' ? 'فشل الاتصال بخادم جوجل' : (err.message || 'خطأ في البيانات');
    $('login-error').classList.remove('hidden');
  }
  showLoader(false);
}

function logout() {
  localStorage.removeItem(STORAGE.user);
  localStorage.removeItem(STORAGE.dashCache);
  location.reload();
}

async function initApp() {
  $('login-screen').style.display = 'none';
  $('app-content').style.display = 'block';
  $('display-name').textContent = currentUser.name || currentUser.username;
  $('display-role').textContent = isAdmin() ? 'المدير' : 'مدرس';
  $('avatar-initial').textContent = (currentUser.name || '؟').charAt(0);

  $('nav-general').classList.toggle('hidden', !canViewReport());
  document.querySelectorAll('.admin-only').forEach(el => el.classList.toggle('hidden', !isAdmin()));
  $('my-info-btn').classList.toggle('hidden', isAdmin());
  $('admin-leave-btn').classList.toggle('hidden', !isAdmin());
  $('teacher-leave-btn').classList.toggle('hidden', isAdmin());
  $('admin-pending-badge').classList.toggle('hidden', !isAdmin());
  $('notify-btn').classList.toggle('hidden', !('Notification' in window) || Notification.permission !== 'default');

  updateOfflineBanner();
  await fetchDashboard();
  flushQueue();
}

/* ================= تحميل البيانات ================= */

async function fetchDashboard() {
  showLoader(true);
  const startDate = $('report-start-date').value;
  const endDate = $('report-end-date').value;
  const cacheKey = `${currentUser.username}|${startDate}|${endDate}`;
  try {
    const data = await api({ action: 'getDashboard', username: currentUser.username, role: currentUser.role, name: currentUser.name, startDate, endDate });
    if (data.status !== 'success') throw new ServerError(data.message || 'تعذر تحميل البيانات');
    dashboardData = data;
    usingCachedData = false;
    lastFetchAt = Date.now();
    writeJSON(STORAGE.dashCache, { key: cacheKey, data, at: Date.now() });
  } catch (err) {
    const cache = readJSON(STORAGE.dashCache, null);
    if (cache && cache.data) {
      dashboardData = cache.data;
      usingCachedData = true;
      toast(cache.key === cacheKey ? 'تعذر التحديث، يتم عرض آخر بيانات محفوظة' : 'تعذر التحديث، البيانات المعروضة لفترة سابقة', 'warning');
    } else {
      toast(err.message || 'تعذر تحميل البيانات', 'error');
    }
  }
  if (dashboardData && dashboardData.data) {
    populateTeacherLists();
    populatePrograms();
    renderUI(dashboardData.data);
    $('report-period-text').textContent = `تقرير عن الفترة: ${startDate} إلى: ${endDate}`;
    checkForNotifications(dashboardData.data);
  }
  updateOfflineBanner();
  showLoader(false);
}

function populatePrograms() {
  const settings = dashboardData.data.settings || [];
  const uniquePrograms = [...new Set(settings.map(s => s.program).filter(Boolean))];
  const currentPerf = $('perf-program').value;
  $('perf-program').innerHTML = '<option value="">اختر البرنامج...</option>' +
    uniquePrograms.map(p => `<option value="${esc(p)}">${esc(p)}</option>`).join('');
  if (uniquePrograms.includes(currentPerf)) $('perf-program').value = currentPerf;

  const previouslyUnchecked = new Set(Array.from(document.querySelectorAll('.report-prog-checkbox:not(:checked)')).map(cb => cb.value));
  $('report-program-filters').innerHTML = uniquePrograms.map(p => `
    <label style="display: flex; align-items: center; gap: 10px; cursor: pointer; background: var(--surface-soft); padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border);">
      <input type="checkbox" value="${esc(p)}" class="report-prog-checkbox" ${previouslyUnchecked.has(p) ? '' : 'checked'} style="width: 18px; height: 18px;">
      <span style="font-weight: 700;">${esc(p)}</span>
    </label>`).join('') || '<span class="muted-note">لا توجد برامج مسجلة.</span>';
}

function populateTeacherLists() {
  const d = dashboardData.data;
  let names = (Array.isArray(d.users) && d.users.length) ? d.users.map(u => u.name) : [currentUser.name];
  names = [...new Set(names.filter(Boolean))];
  teachersCache = names;

  const alreadySelected = getSelectedTeachers();
  const remembered = readJSON(STORAGE.lastTeachers, null);
  const selected = new Set(alreadySelected.length ? alreadySelected : (remembered && remembered.length ? remembered : [currentUser.name]));

  $('teacher-list-upward').innerHTML = names.map((n, i) =>
    `<div class="teacher-option ${selected.has(n) ? 'selected' : ''}" data-action="select-teacher" data-idx="${i}" role="option"><i class="fas fa-user-circle"></i> ${esc(n)}</div>`
  ).join('');
  updateTeacherLabel();

  if (isAdmin()) {
    $('manual-teacher-name').innerHTML = names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
  }
}

function getSelectedTeachers() {
  return Array.from(document.querySelectorAll('#teacher-list-upward .teacher-option.selected'))
    .map(el => teachersCache[+el.dataset.idx]).filter(Boolean);
}

function updateTeacherLabel() {
  const sel = getSelectedTeachers();
  $('teacher-dropdown-label').textContent = sel.length ? sel.join('، ') : 'اختر المدرسين...';
}

/* ================= عرض البيانات ================= */

function renderUI(d) {
  renderStudentsTable();
  renderAbsenceTable();

  if (isAdmin()) {
    $('table-programs').tBodies[0].innerHTML = (d.programs || []).map(p =>
      `<tr><td style="font-weight:800;">${esc(p.name)}</td><td><span class="badge bg-approved">${esc(p.days)} يوم</span></td></tr>`
    ).join('') || emptyRow(2);

    $('table-teachers-report').tBodies[0].innerHTML = (d.teachersReport || []).map((t, i) =>
      `<tr class="clickable" data-action="open-teacher" data-idx="${i}">
        <td style="font-weight:800; color: var(--info);"><i class="fas fa-user-circle"></i> ${esc(t.name)}</td>
        <td style="color:var(--success); font-weight:900;">${esc(t.presentDays || 0)}</td>
        <td style="color:var(--danger); font-weight:900;">${esc(t.absentDays || 0)}</td>
        <td style="color:var(--warning); font-weight:900;">${esc(t.leaveDays || 0)}</td>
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
    const count = d.pendingLeavesCount ?? pending.length;
    $('header-pending-count').textContent = count;
    $('admin-pending-badge').classList.toggle('hidden', false);
  }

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
  try { await loadScript(LIBS.chart); } catch (e) { return toast('تعذر تحميل مكتبة الرسوم البيانية', 'error'); }
  const d = dashboardData.data;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  Chart.defaults.font.family = 'Tajawal, sans-serif';
  Chart.defaults.color = dark ? '#cbd5e1' : '#334155';
  Chart.defaults.borderColor = dark ? '#1f2a44' : '#e2e8f0';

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
  $('ids-count').textContent = n ? `(${n} طالب)` : '';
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

/* ================= إرسال البيانات ================= */

function afterSubmit(res, successMsg) {
  if (res.status === 'queued') toast('لا يوجد إنترنت — تم الحفظ وسيُرسل تلقائياً عند عودة الاتصال', 'warning');
  else toast(successMsg, 'success');
}

async function submitAttendance() {
  const ids = getIds();
  const date = $('att-date').value;
  const programs = Array.from(document.querySelectorAll('#prog-chips .chip.selected')).map(c => c.dataset.val);
  const teachers = getSelectedTeachers();

  if (!ids.length || !date || !programs.length || !teachers.length) {
    return toast('يرجى إكمال البيانات الأساسية (الطلاب، البرامج، والمدرسين).', 'warning');
  }
  writeJSON(STORAGE.lastProgs, programs);
  writeJSON(STORAGE.lastTeachers, teachers);

  showLoader(true);
  try {
    const res = await api({ action: 'submitAttendance', ids: [...new Set(ids)].join(' '), customDate: date, programs: programs.join(' - '), teachers: teachers.join(' - '), notes: '' }, { queueable: true });
    afterSubmit(res, `تم إرسال كشف الحضور بنجاح (${new Set(ids).size} طالب)`);
    $('att-student-ids').value = '';
    updateIdsCount();
    $('teacher-list-upward').classList.remove('show');
    if (res.status !== 'queued') await fetchDashboard();
  } catch (e) {
    toast(e.message || 'حدث خطأ أثناء إرسال البيانات.', 'error');
  }
  showLoader(false);
}

function renderKeywords() {
  const prog = $('perf-program').value;
  const box = $('perf-keywords');
  if (!prog) { box.innerHTML = '<p class="muted-note">يرجى اختيار البرنامج أولاً لظهور الأنشطة.</p>'; return; }
  const kws = [...new Set((dashboardData.data.settings || []).filter(s => s.program === prog).map(s => s.keyword).filter(Boolean))];
  box.innerHTML = kws.length
    ? kws.map(k => `<button type="button" class="chip" data-action="toggle-chip" data-val="${esc(k)}">${esc(k)}</button>`).join('')
    : '<p class="muted-note">لا توجد أنشطة مسجلة. يمكنك إضافتها يدوياً بالأسفل.</p>';
}

async function submitPerformanceData() {
  const date = $('perf-date').value;
  const prog = $('perf-program').value;
  const keywords = Array.from(document.querySelectorAll('#perf-keywords .chip.selected')).map(c => c.dataset.val);
  const newActivity = $('perf-new-activity').value.trim();
  const newLevel = $('perf-new-level').value.trim();
  const notes = $('prog-notes').value.trim();

  if (!date || !prog) return toast('يرجى اختيار التاريخ والبرنامج.', 'warning');
  if (!keywords.length && !newActivity) return toast('يرجى اختيار نشاط من القائمة أو إدخال نشاط جديد يدوياً.', 'warning');

  showLoader(true);
  try {
    const res = await api({ action: 'submitPerformance', date, teacherName: currentUser.name, program: prog, keywords, newActivity, newLevel, notes }, { queueable: true });
    afterSubmit(res, 'تم الحفظ بنجاح');
    $('perf-new-activity').value = ''; $('perf-new-level').value = ''; $('prog-notes').value = '';
    closeModal('performance-modal');
    if (res.status !== 'queued') await fetchDashboard();
  } catch (e) { toast(e.message || 'حدث خطأ.', 'error'); }
  showLoader(false);
}

async function submitManualLeave() {
  const teacherName = $('manual-teacher-name').value;
  const leaveDate = $('manual-leave-date').value;
  const leaveType = $('manual-leave-type').value;
  if (!teacherName || !leaveDate) return toast('يرجى إكمال البيانات', 'warning');
  showLoader(true);
  try {
    await api({ action: 'addManualLeave', adminRole: currentUser.role, teacherName, leaveDate, leaveType });
    toast('تم تسجيل الإجازة بنجاح', 'success');
    closeModal('admin-leave-modal');
    await fetchDashboard();
  } catch (e) { toast(e.message || 'حدث خطأ في التسجيل', 'error'); }
  showLoader(false);
}

async function submitLeaveRequest() {
  const leaveDate = $('req-leave-date').value;
  const leaveType = $('req-leave-type').value;
  if (!leaveDate) return toast('اختر تاريخ الإجازة', 'warning');
  showLoader(true);
  try {
    const res = await api({ action: 'requestLeave', teacherName: currentUser.name, leaveDate, leaveType }, { queueable: true });
    afterSubmit(res, 'تم إرسال طلبك للإدارة بنجاح');
    closeModal('teacher-leave-modal');
    if (res.status !== 'queued') await fetchDashboard();
  } catch (e) { toast(e.message || 'فشل الإرسال', 'error'); }
  showLoader(false);
}

async function manageLeave(reqId, newStatus) {
  showLoader(true);
  try {
    await api({ action: 'manageLeave', reqId, newStatus, role: currentUser.role });
    toast(newStatus === 'Approved' ? 'تم قبول الطلب' : 'تم رفض الطلب', 'success');
    await fetchDashboard();
  } catch (e) { toast(e.message || 'حدث خطأ', 'error'); }
  showLoader(false);
}

async function updateStudentLevel() {
  if (!currentStudent) return;
  const level = $('modal-student-level').value.trim();
  if (!level) return toast('يرجى إدخال المستوى أولاً', 'warning');
  showLoader(true);
  try {
    await api({ action: 'updateStudentLevel', studentId: currentStudent.id, level });
    toast('تم تحديث المستوى بنجاح', 'success');
    await fetchDashboard();
  } catch (e) { toast('خطأ في التحديث: ' + (e.message || ''), 'error'); }
  showLoader(false);
}

/* ================= النوافذ المنبثقة ================= */

function openModal(id) {
  const m = $(id);
  m.style.display = 'flex';
  const focusable = m.querySelector('input, select, textarea, button:not(.close-modal)');
  if (focusable) setTimeout(() => focusable.focus({ preventScroll: true }), 50);
}

function closeModal(id) {
  $(id).style.display = 'none';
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
  try { await loadScript(LIBS.qrCode); } catch (e) { return toast('تعذر تحميل مولّد QR', 'error'); }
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

function openTeacherProfileModal(t) {
  $('tp-name').textContent = t.name || '';
  setImageWithFallback($('tp-img'), [t.photo, t.username && `images/${encodeURIComponent(t.username)}.jpg`, `images/${encodeURIComponent(t.name)}.jpg`], t.name);
  $('tp-balance').textContent = t.balance || 0;
  $('tp-present').textContent = t.presentDays || 0;
  $('tp-absent').textContent = t.absentDays || 0;
  $('tp-leaves').textContent = t.leaveDays || 0;
  const dates = t.leaveDates || [];
  $('tp-leave-dates-content').innerHTML = dates.length
    ? `<ul>${dates.map(d => `<li>${esc(fmtDate(d))}</li>`).join('')}</ul>`
    : '<span class="muted-note">لا توجد إجازات معتمدة في هذه الفترة.</span>';
  $('tp-leave-dates-list').style.display = 'none';
  openModal('teacher-profile-modal');
}

function openMyInfo() {
  const d = dashboardData && dashboardData.data;
  if (!d || !d.teachersReport) return toast('جاري تحميل البيانات...', 'warning');
  const mine = d.teachersReport.find(t => t.name === currentUser.name);
  if (mine) openTeacherProfileModal(Object.assign({ username: currentUser.username }, mine));
  else toast('لم يتم العثور على إحصائيات لك.', 'warning');
}

/* ================= التنقل والفلاتر ================= */

function switchView(viewName) {
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  const view = $('view-' + viewName);
  view.classList.remove('hidden');
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = 'fadeIn 0.4s ease';
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === viewName));
  window.scrollTo({ top: 0 });
}

function switchSubTab(name) {
  document.querySelectorAll('.sub-view').forEach(v => v.classList.add('hidden'));
  document.querySelectorAll('.sub-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('sub-view-' + name).classList.remove('hidden');
  if (name === 'charts') renderCharts();
}

function filterTable(inputId, tableId) {
  const term = $(inputId).value.toLowerCase();
  document.querySelectorAll(`#${tableId} tbody tr`).forEach(row => {
    row.style.display = row.innerText.toLowerCase().includes(term) ? '' : 'none';
  });
}

function setRange(start, end) {
  $('report-start-date').value = start;
  $('report-end-date').value = end;
}
function setFilterToToday() { const t = getLocalToday(); setRange(t, t); fetchDashboard(); }
function setFilterToMonth() {
  const now = new Date();
  setRange(toISODate(new Date(now.getFullYear(), now.getMonth(), 1)), toISODate(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
  fetchDashboard();
}
function setFilterAllTime() { setRange(ALL_TIME_START, getLocalToday()); fetchDashboard(); }
function applyDateFilter() {
  const s = $('report-start-date').value, e = $('report-end-date').value;
  if (s && e && s > e) return toast('تاريخ البداية بعد تاريخ النهاية', 'warning');
  fetchDashboard();
}

/* ================= التصدير ================= */

function stamp() { return `${$('report-start-date').value}_${$('report-end-date').value}`; }

function exportStudents() {
  downloadCSV(`الطلاب_${stamp()}.csv`, ['الكود', 'الاسم', 'الفترة', 'أيام الحضور', 'الحصص', 'المستوى', 'البرامج'],
    visibleStudents.map(s => [s.id, s.name, s.shift, s.days || 0, s.lectures || 0, s.newLevel || s.currentLevel || '', [...new Set(s.programs || [])].join(' - ')]));
}
function exportAbsence() {
  downloadCSV(`متابعة_الغياب_${stamp()}.csv`, ['الكود', 'الاسم', 'الفترة', 'أيام الحضور', 'الهاتف'],
    absenceList.map(s => [s.id, s.name, s.shift, s.days, studentPhone(s)]));
}
function exportPrograms() {
  downloadCSV(`البرامج_${stamp()}.csv`, ['البرنامج', 'إجمالي الأيام'], (dashboardData.data.programs || []).map(p => [p.name, p.days]));
}
function exportTeachers() {
  downloadCSV(`المدرسين_${stamp()}.csv`, ['المدرس', 'حضور', 'غياب', 'إجازات', 'الرصيد'],
    (dashboardData.data.teachersReport || []).map(t => [t.name, t.presentDays || 0, t.absentDays || 0, t.leaveDays || 0, t.balance || 0]));
}
function exportLeaves() {
  downloadCSV(`الإجازات_${stamp()}.csv`, ['المدرس', 'التاريخ', 'النوع', 'الحالة'],
    getAllLeaves(dashboardData.data).map(l => [l.teacher || currentUser.name, fmtDate(l.date), l.type || '', { Approved: 'مقبول', Rejected: 'مرفوض', Pending: 'قيد المراجعة' }[l.status] || l.status]));
}

/* ================= الإشعارات ================= */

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

function checkForNotifications(d) {
  if (usingCachedData) return;
  const leaves = getAllLeaves(d);
  if (isAdmin()) {
    const count = d.pendingLeavesCount ?? leaves.filter(l => l.status === 'Pending').length;
    const last = readJSON(STORAGE.lastPending, null);
    if (last !== null && count > last) notify('طلب إجازة جديد', `يوجد ${count} طلب إجازة بانتظار المراجعة`);
    writeJSON(STORAGE.lastPending, count);
  } else {
    const prev = readJSON(STORAGE.leaveStatuses, {});
    const next = {};
    leaves.forEach(l => {
      next[l.id] = l.status;
      if (prev[l.id] === 'Pending' && l.status !== 'Pending') {
        notify('تم الرد على طلب الإجازة', `طلب ${fmtDate(l.date)}: ${l.status === 'Approved' ? 'مقبول ✅' : 'مرفوض ❌'}`);
      }
    });
    writeJSON(STORAGE.leaveStatuses, Object.assign(prev, next));
  }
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

/* ================= التقرير الشامل ================= */

function imageSection(sectionId) {
  return `<div id="img-container-${sectionId}" style="display: flex; flex-wrap: wrap; gap: 15px; margin: 15px 0;"></div>
    <button class="btn btn-outline btn-sm no-print" style="margin-bottom:20px;" data-action="add-image-slot" data-target="img-container-${sectionId}"><i class="fas fa-plus"></i> إضافة صورة لهذا القسم</button>`;
}

function removableHeading(icon, title, sectionId) {
  return `<h2 class="section-head"><i class="fas ${icon}"></i> ${title}
    <button class="btn-remove no-print" data-action="remove-section" data-target="${sectionId}">حذف القسم <i class="fas fa-trash-alt"></i></button></h2>`;
}

async function generateAnalyticalReport() {
  if (!dashboardData || !dashboardData.data) return toast('الرجاء الانتظار حتى يتم تحميل البيانات.', 'warning');
  const d = dashboardData.data;
  $('smart-report-container').classList.add('hidden');
  $('ai-loading').style.display = 'block';
  await new Promise(r => setTimeout(r, 300));

  const hidden = (id) => $(id) && $(id).checked;
  const hideKpi = hidden('hide-kpi'), hideCharts = hidden('hide-charts'), hideCadres = hidden('hide-cadres'),
        hideStudents = hidden('hide-students'), hideTeachers = hidden('hide-teachers'),
        hidePrograms = hidden('hide-programs'), hideNotes = hidden('hide-notes');
  const selectedProgs = Array.from(document.querySelectorAll('.report-prog-checkbox:checked')).map(cb => cb.value);

  const startDate = $('report-start-date').value || 'بداية الفترة';
  const endDate = $('report-end-date').value || 'نهاية الفترة';
  const students = d.students || [], teachers = d.teachersReport || [], settings = d.settings || [];
  const totalAttendance = students.reduce((sum, s) => sum + (s.days || 0), 0);

  let html = `<h2><i class="fas fa-file-alt"></i> مقدمة عامة</h2>
    <p>يستعرض هذا التقرير الفني والإداري الشامل الأداء العام لـ <strong>جمعية مصر بكرة للتنمية</strong> خلال الفترة من <strong>${esc(startDate)}</strong> حتى <strong>${esc(endDate)}</strong>.</p>`;

  if (!hideKpi) {
    html += `<div id="sec-kpi">${removableHeading('fa-tachometer-alt', 'لوحة مؤشرات الأداء الرئيسية', 'sec-kpi')}
      <div class="report-stats-grid">
        <div class="report-stat-card"><span class="rp-value">${students.length}</span><span class="rp-label">إجمالي المستفيدين</span></div>
        <div class="report-stat-card"><span class="rp-value">${totalAttendance}</span><span class="rp-label">مرات حضور الطلاب</span></div>
        <div class="report-stat-card"><span class="rp-value">${students.length ? (totalAttendance / students.length).toFixed(1) : 0}</span><span class="rp-label">متوسط أيام الحضور</span></div>
        ${!hideTeachers ? `<div class="report-stat-card"><span class="rp-value">${teachers.length}</span><span class="rp-label">عدد المدرسين</span></div>` : ''}
      </div>${imageSection('kpi')}</div>`;
  }

  if (!hideCharts) {
    html += `<div id="sec-charts">${removableHeading('fa-chart-bar', 'المؤشرات البيانية', 'sec-charts')}
      <div class="chart-grid"><div class="chart-box"><canvas id="report-chart-programs"></canvas></div><div class="chart-box"><canvas id="report-chart-shifts"></canvas></div></div></div>`;
  }

  const upgraded = students.filter(s => s.currentLevel && s.newLevel && s.currentLevel !== s.newLevel);
  if (upgraded.length) {
    html += `<div id="honor-board-section">${removableHeading('fa-award', 'لوحة الشرف (ترقيات المستويات)', 'honor-board-section')}
      <p>نهنئ الطلاب الذين أظهروا تقدماً متميزاً وانتقلوا إلى مستويات جديدة خلال هذه الفترة:</p>
      <div class="table-container"><table class="report-table"><thead><tr><th style="width:15%">الكود</th><th style="width:40%">اسم الطالب</th><th style="width:20%">المستوى السابق</th><th style="width:25%">المستوى الجديد</th></tr></thead><tbody>
      ${upgraded.map(s => `<tr><td>#${esc(s.id)}</td><td style="color:var(--primary); font-weight:900;">${esc(s.name)}</td><td>${esc(s.currentLevel)}</td><td><span class="badge bg-approved" style="font-size:13px;">${esc(s.newLevel)}</span> <i class="fas fa-arrow-up" style="color:var(--success);"></i></td></tr>`).join('')}
      </tbody></table></div>${imageSection('honor-board')}</div>`;
  }

  if (!hideCadres) {
    const cadres = students.filter(isCadre).sort((a, b) => (b.days || 0) - (a.days || 0));
    html += `<div id="sec-cadres">${removableHeading('fa-star', 'تقرير الكوادر (قادة المستقبل)', 'sec-cadres')}`;
    if (cadres.length) {
      html += `<p>إجمالي عدد الكوادر المشاركة: <strong>${cadres.length}</strong> كادر.</p>
        <div class="table-container"><table class="report-table"><thead><tr><th style="width:15%">ترتيب</th><th>اسم الكادر</th><th style="width:20%">حضور</th><th style="width:30%">البرامج</th></tr></thead><tbody>
        ${cadres.map((c, i) => `<tr class="${i < 3 ? 'honor-row' : ''}"><td>${i < 3 ? '<i class="fas fa-medal" style="color: gold;"></i>' : i + 1}</td><td style="color:var(--primary);">${esc(c.name)}</td><td>${esc(c.days || 0)}</td><td>${esc((c.programs && c.programs.length) ? [...new Set(c.programs)].join('، ') : 'غير مسجل')}</td></tr>`).join('')}
        </tbody></table></div>`;
    } else {
      html += `<p class="muted-note">لا توجد بيانات كوادر مسجلة في هذه الفترة.</p>`;
    }
    html += imageSection('cadres') + '</div>';
  }

  if (!hideStudents) {
    const top = [...students].sort((a, b) => (b.days || 0) - (a.days || 0)).slice(0, 3);
    html += `<div id="sec-students">${removableHeading('fa-user-graduate', 'تحليل الأداء الطلابي العام', 'sec-students')}`;
    if (top.length) html += `<h3>قائمة الشرف للأكثر التزاماً</h3><ul>${top.map(s => `<li><strong>${esc(s.name)}</strong> (${esc(s.days || 0)} يوم حضور).</li>`).join('')}</ul>`;
    html += imageSection('students') + '</div>';
  }

  if (!hideTeachers) {
    html += `<div id="sec-teachers">${removableHeading('fa-chalkboard-teacher', 'الأداء الإداري والتدريس', 'sec-teachers')}`;
    if (teachers.length) {
      html += `<div class="table-container"><table class="report-table"><thead><tr><th>المدرس</th><th>حضور فعلي</th><th>غياب</th><th>إجازات</th></tr></thead><tbody>
        ${teachers.map(t => `<tr><td>${esc(t.name)}</td><td style="color:var(--success);">${esc(t.presentDays || 0)}</td><td style="color:var(--danger);">${esc(t.absentDays || 0)}</td><td style="color:var(--warning);">${esc(t.leaveDays || 0)}</td></tr>`).join('')}
        </tbody></table></div>`;
    }
    html += imageSection('teachers') + '</div>';
  }

  if (!hidePrograms) html += buildProgramsSection(settings, teachers, students, selectedProgs, hideTeachers);

  if (!hideNotes) {
    const notes = (d.notes || []).filter(n => n && String(n).trim());
    html += `<div id="sec-notes">${removableHeading('fa-lightbulb', 'التوصيات والملاحظات الإدارية والفنية', 'sec-notes')}`;
    html += notes.length ? `<ul>${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : `<p class="muted-note">لم يتم تدوين أي توصيات في سجلات الحضور لهذه الفترة.</p>`;
    html += '</div>';
  }

  $('ai-loading').style.display = 'none';
  $('smart-report-content').innerHTML = html;
  $('smart-report-container').classList.remove('hidden');
  $('report-controls').classList.remove('hidden');

  if (!hideCharts) renderReportCharts(d);
}

function buildProgramsSection(settings, teachers, students, selectedProgs, hideTeachers) {
  let html = `<div id="sec-programs">${removableHeading('fa-chart-line', 'التقرير الفني (البرامج)', 'sec-programs')}`;
  const active = settings.filter(s => s.count > 0 && selectedProgs.includes(s.program));
  const narrative = $('narrative-toggle').checked;

  if (!active.length) {
    html += selectedProgs.length
      ? `<p class="muted-note" style="font-style:italic;">لم يتم تسجيل إحصائيات لهذه البرامج في هذه الفترة.</p>`
      : `<p style="color:var(--warning); font-weight:bold;">يرجى اختيار برنامج واحد على الأقل من نافذة (تخصيص التقرير) لعرض الإحصائيات الفنية.</p>`;
    return html + imageSection('programs') + '</div>';
  }

  const progTeachers = {}, progStudents = {};
  teachers.forEach(t => Object.keys(t.programs || {}).forEach(p => { (progTeachers[p] = progTeachers[p] || new Set()).add(t.name); }));
  students.forEach(s => (s.programs || []).forEach(p => { (progStudents[p] = progStudents[p] || new Set()).add(s.id); }));

  const map = {};
  active.forEach(s => {
    const lvl = s.level || 'عام';
    ((map[s.program] = map[s.program] || {})[lvl] = map[s.program][lvl] || []).push(s);
  });

  if (!narrative) {
    html += `<div class="table-container"><table class="report-table"><thead><tr>
      <th style="width:12%">البرنامج</th><th style="width:10%">المستوى</th><th style="width:50%">النشاط المنفذ</th>
      ${!hideTeachers ? '<th style="width:15%">المدرسين</th>' : ''}<th style="width:13%">المستفيدين</th></tr></thead><tbody>`;
    Object.keys(map).forEach(prog => {
      const levels = map[prog];
      const total = Object.values(levels).reduce((n, a) => n + a.length, 0);
      let first = true;
      Object.keys(levels).forEach(lvl => {
        levels[lvl].forEach((act, i) => {
          html += '<tr>';
          if (first) html += `<td rowspan="${total}" style="font-weight:900; background:var(--surface-soft);">${esc(prog)}</td>`;
          if (i === 0) html += `<td rowspan="${levels[lvl].length}" style="font-weight:bold; color:var(--info);">${esc(lvl)}</td>`;
          html += `<td style="text-align:right; padding:8px; line-height:1.4;"><span class="editable-text">${esc(act.keyword)}</span> <span style="color:var(--text-muted); font-size:11px;">(${esc(act.count)})</span></td>`;
          if (first) {
            if (!hideTeachers) html += `<td rowspan="${total}" style="font-size:12px;"><span class="editable-text">${esc(progTeachers[prog] ? [...progTeachers[prog]].join('، ') : 'غير محدد')}</span></td>`;
            html += `<td rowspan="${total}" style="font-weight:bold; color:var(--primary);">${progStudents[prog] ? progStudents[prog].size : 0}</td>`;
          }
          html += '</tr>';
          first = false;
        });
      });
    });
    html += '</tbody></table></div>';
  } else {
    Object.keys(map).forEach(prog => {
      const levels = map[prog];
      const teachersTxt = progTeachers[prog] ? [...progTeachers[prog]].join(' و ') : 'نخبة من المدربين';
      const count = progStudents[prog] ? progStudents[prog].size : 0;
      const levelTexts = Object.keys(levels).map(lvl => `في <strong>${esc(lvl)}</strong> تم تقديم (${levels[lvl].map(a => esc(a.keyword)).join('، و')})`);
      html += `<h3 style="color: var(--secondary); margin-top: 20px;"><i class="fas fa-caret-left"></i> برنامج ${esc(prog)}</h3>
        <p class="editable-text narrative-para">تم تنفيذ أنشطة <strong>برنامج ${esc(prog)}</strong> بنجاح
        ${!hideTeachers ? `تحت إشراف المدربين: (<span style="color:var(--primary); font-weight:bold;">${esc(teachersTxt)}</span>)، ` : ''}
        وقد استفاد من البرنامج <strong>${count}</strong> مستفيداً. وتضمنت الفعاليات المستويات والأنشطة التالية: ${levelTexts.join('؛ بالإضافة إلى أنه ')}.</p>`;
    });
  }
  return html + imageSection('programs') + '</div>';
}

async function renderReportCharts(d) {
  try { await loadScript(LIBS.chart); } catch (e) { return; }
  Chart.defaults.font.family = 'Tajawal, sans-serif';
  const progs = d.programs || [];
  ['report-chart-programs', 'report-chart-shifts'].forEach(id => { if (charts[id]) charts[id].destroy(); });
  if (!$('report-chart-programs')) return;
  charts['report-chart-programs'] = new Chart($('report-chart-programs'), {
    type: 'bar',
    data: { labels: progs.map(p => p.name), datasets: [{ label: 'أيام النشاط', data: progs.map(p => p.days || 0), backgroundColor: progs.map(p => (PROGRAMS_LIST.find(x => x.name === p.name) || {}).color || '#2563eb'), borderRadius: 6 }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, title: { display: true, text: 'أيام النشاط لكل برنامج' } } }
  });
  const shifts = {};
  (d.students || []).forEach(s => { const k = isCadre(s) ? 'كوادر' : (s.shift || 'غير محدد'); shifts[k] = (shifts[k] || 0) + 1; });
  charts['report-chart-shifts'] = new Chart($('report-chart-shifts'), {
    type: 'pie',
    data: { labels: Object.keys(shifts), datasets: [{ data: Object.values(shifts), backgroundColor: ['#f59e0b', '#6366f1', '#0d9488', '#94a3b8', '#ec4899'] }] },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { position: 'bottom' }, title: { display: true, text: 'توزيع المستفيدين' } } }
  });
}

function addDynamicImageSlot(containerId) {
  const container = $(containerId);
  if (!container) return;
  const div = document.createElement('div');
  div.className = 'report-image-placeholder';
  div.dataset.action = 'pick-report-image';
  div.innerHTML = `<i class="fas fa-image"></i><span>إضافة صورة</span>`;
  container.appendChild(div);
}

/** ضغط الصورة قبل وضعها في التقرير لتخفيف حجم الصفحة والطباعة */
function compressImage(file, maxSide = 1200, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = reject;
    img.src = url;
  });
}

async function onReportImageChosen() {
  const file = this.files[0];
  const box = currentReportImageBox;
  this.value = '';
  if (!file || !box) return;
  try {
    const dataUrl = await compressImage(file);
    let img = box.querySelector('.uploaded-report-img');
    if (!img) { img = document.createElement('img'); img.className = 'uploaded-report-img'; img.alt = ''; box.appendChild(img); }
    img.src = dataUrl;
    box.querySelectorAll('i, span').forEach(el => { el.style.display = 'none'; });
  } catch (e) { toast('تعذر قراءة الصورة', 'error'); }
}

function toggleEditMode() {
  const report = $('smart-report-container');
  const editing = report.getAttribute('contenteditable') === 'true';
  report.setAttribute('contenteditable', editing ? 'false' : 'true');
  report.style.border = editing ? '' : '2px dashed var(--warning)';
  $('edit-mode-btn').innerHTML = editing ? 'تعديل يدوي <i class="fas fa-pen"></i>' : 'إنهاء التعديل <i class="fas fa-check"></i>';
  toast(editing ? 'تم إغلاق وضع التعديل اليدوي.' : 'وضع التعديل مفعل. التقرير بالكامل قابل للتعديل الآن.', editing ? '' : 'warning');
}

/* ================= ربط الأحداث ================= */

const ACTIONS = {
  'logout': () => { if (confirm('هل تريد تسجيل الخروج؟')) logout(); },
  'toggle-theme': toggleTheme,
  'go-leaves': () => switchView('leaves'),
  'switch-view': (el) => switchView(el.dataset.view),
  'sub-tab': (el) => switchSubTab(el.dataset.tab),
  'open-modal': (el) => openModal(el.dataset.modal),
  'close-modal': (el) => closeModal(el.closest('.modal').id),
  'my-info': openMyInfo,
  'toggle-chip': (el) => el.classList.toggle('selected'),
  'toggle-teacher-dropdown': () => $('teacher-list-upward').classList.toggle('show'),
  'select-teacher': (el) => { el.classList.toggle('selected'); updateTeacherLabel(); },
  'pick-student': (el) => {
    const s = searchMatches[+el.dataset.idx];
    if (s) { if (!appendStudentId(s.id)) toast('الطالب مضاف بالفعل'); }
    $('search-student-name').value = '';
    $('search-student-dropdown').classList.remove('show');
    $('search-student-name').focus();
  },
  'open-scanner': openScanner,
  'submit-attendance': submitAttendance,
  'submit-performance': submitPerformanceData,
  'submit-manual-leave': submitManualLeave,
  'submit-leave-request': submitLeaveRequest,
  'manage-leave': (el) => manageLeave(el.dataset.id, el.dataset.status),
  'update-level': updateStudentLevel,
  'student-card': showStudentCard,
  'print-card': printCard,
  'student-filter': (el) => toggleStudentFilter(el.dataset.filter),
  'open-student': (el) => openStudentModal(visibleStudents[+el.dataset.idx]),
  'open-absent': (el) => openStudentModal(absenceList[+el.dataset.idx]),
  'open-teacher': (el) => openTeacherProfileModal(dashboardData.data.teachersReport[+el.dataset.idx]),
  'toggle-leave-dates': () => { const l = $('tp-leave-dates-list'); l.style.display = l.style.display === 'block' ? 'none' : 'block'; },
  'filter-today': setFilterToToday,
  'filter-month': setFilterToMonth,
  'filter-all-time': setFilterAllTime,
  'apply-date-filter': applyDateFilter,
  'export-students': exportStudents,
  'export-absence': exportAbsence,
  'export-programs': exportPrograms,
  'export-teachers': exportTeachers,
  'export-leaves': exportLeaves,
  'enable-notifications': enableNotifications,
  'generate-report': generateAnalyticalReport,
  'apply-report-filters': () => { closeModal('report-filter-modal'); generateAnalyticalReport(); },
  'print-report': () => {
    if ($('smart-report-container').classList.contains('hidden')) return toast('أنشئ التقرير أولاً', 'warning');
    window.print();
  },
  'toggle-edit': toggleEditMode,
  'add-image-slot': (el) => addDynamicImageSlot(el.dataset.target),
  'remove-section': (el) => { const s = $(el.dataset.target); if (s && confirm('حذف هذا القسم من التقرير؟')) s.remove(); },
  'pick-report-image': (el) => { currentReportImageBox = el; $('report-image-input').click(); }
};

function bindEvents() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el && ACTIONS[el.dataset.action]) {
      e.preventDefault();
      ACTIONS[el.dataset.action](el, e);
    }
    // إغلاق القوائم المنسدلة عند الضغط خارجها
    if (!e.target.closest('#teacher-dropdown-container')) $('teacher-list-upward').classList.remove('show');
    if (!e.target.closest('#search-student-name, #search-student-dropdown')) $('search-student-dropdown').classList.remove('show');
    // إغلاق النافذة عند الضغط على الخلفية
    if (e.target.classList && e.target.classList.contains('modal')) closeModal(e.target.id);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.modal').forEach(m => { if (m.style.display === 'flex') closeModal(m.id); });
      $('search-student-dropdown').classList.remove('show');
    }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-action][role="button"]')) {
      e.preventDefault(); e.target.click();
    }
  });

  $('login-form').addEventListener('submit', handleLogin);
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
  $('absence-threshold').addEventListener('input', renderAbsenceTable);
  $('perf-program').addEventListener('change', renderKeywords);
  $('narrative-toggle').addEventListener('change', generateAnalyticalReport);
  $('report-image-input').addEventListener('change', onReportImageChosen);

  window.addEventListener('online', () => { updateOfflineBanner(); flushQueue(); });
  window.addEventListener('offline', updateOfflineBanner);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentUser && Date.now() - lastFetchAt > REFRESH_AFTER_MS) {
      fetchDashboard();
      flushQueue();
    }
  });
}

function renderProgramChips() {
  const remembered = new Set(readJSON(STORAGE.lastProgs, []));
  $('prog-chips').innerHTML = PROGRAMS_LIST.map(p =>
    `<button type="button" class="chip ${remembered.has(p.name) ? 'selected' : ''}" data-action="toggle-chip" data-val="${esc(p.name)}"><i class="fas ${p.icon}" style="color: ${p.color};"></i> ${esc(p.name)}</button>`
  ).join('');
}

function init() {
  bindEvents();
  applyThemeIcon();
  renderProgramChips();
  const today = getLocalToday();
  ['att-date', 'manual-leave-date', 'req-leave-date', 'perf-date'].forEach(id => { $(id).value = today; });
  setRange(today, today);
  if (currentUser) initApp();
  else $('login-screen').style.display = 'flex';
}

document.addEventListener('DOMContentLoaded', init);

/* ================= Service Worker ================= */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then(reg => {
      reg.update();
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
      // لا نعيد التحميل أثناء تعديل تقرير أو وجود بيانات مكتوبة لم تُرسل
      const busy = $('smart-report-container').getAttribute('contenteditable') === 'true' || getIds().length > 0;
      if (busy) { toast('يتوفر تحديث جديد، سيُطبق عند إعادة فتح التطبيق'); return; }
      refreshing = true;
      window.location.reload();
    });
  });
}
