/* =========================================================
   الشؤون الإدارية والمالية
   - لكل الموظفين: طلباتي، مطالباتي المالية، مرتباتي (القسائم والخصومات والسلف)
   - للمالية (المدير أو من له صلاحية canManageFinance):
     الطلبات، المطالبات، الموظفون، الخصومات والمكافآت، السلف، كشوف المرتبات،
     الخزينة (الإيرادات والمصروفات)، الصادر والوارد، التقارير المالية، الإعدادات
   كل شيء يعمل بدون إنترنت ويتزامن لحظياً.
   ========================================================= */
import * as DB from './data.js';
import { buildDashboard } from './logic.js';
import * as F from './finance.js';
import { initDocuments, setDocuments, mountDocuments, refreshDocuments, leaveDocuments, mountShared } from './documents.js';

let ctx = null;   // أدوات مشتركة من app.js
let me = null;    // المستخدم الحالي
let unsubs = [];
let monthUnsub = null;

const S = {
  requests: [], claims: [], employees: [], adjustments: [], advances: [], payrolls: [], payslips: [],
  transactions: [], correspondence: [], leaves: [], documents: [], settings: {}, monthAttendance: [], monthAttendanceKey: ''
};
const UI = { panel: 'home' };

const isFinance = () => !!me && (me.role === 'Admin' || me.canManageFinance === true);
const $ = (id) => document.getElementById(id);
const esc = (v) => ctx.esc(v);
const today = () => ctx.getLocalToday();
const thisMonth = () => today().slice(0, 7);

const moneyFmt = new Intl.NumberFormat('ar-EG-u-nu-latn', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** المبلغ كنص (للإشعارات ورسائل التأكيد) */
export const moneyText = (n) => `${moneyFmt.format(F.round2(n))}\u00a0ج.م`;
/** المبلغ داخل الصفحة: لا ينكسر على سطرين */
export const money = (n) => `<span class="money">${moneyText(n)}</span>`;

function badge(status) {
  const cls = { Pending: 'bg-pending', Approved: 'bg-approved', Paid: 'bg-approved', Done: 'bg-approved', paid: 'bg-approved', approved: 'bg-approved', Rejected: 'bg-rejected', Cancelled: 'bg-rejected', draft: 'bg-pending', Active: 'bg-pending', Closed: 'bg-approved' }[status] || 'bg-pending';
  const label = F.STATUS_LABELS[status] || { Active: 'جارية', Closed: 'مسددة' }[status] || status;
  return `<span class="badge ${cls}">${esc(label)}</span>`;
}

const options = (list, selected) => list.map(o => {
  const [v, l] = Array.isArray(o) ? o : [o, o];
  return `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
}).join('');

function employeeOf(uid) { return S.employees.find(e => e.uid && e.uid === uid); }
function employeeName(id) { const e = S.employees.find(x => x._id === id); return e ? e.name : '—'; }
function approvedMonths() {
  if (isFinance()) return S.payrolls.filter(p => p.status === 'approved' || p.status === 'paid').map(p => p.month);
  return [...new Set(S.payslips.map(p => p.month))];
}

/* ================= الاشتراكات ================= */

export function initOffice(context) {
  ctx = context;
  ctx.registerActions(ACTIONS);
  initDocuments({
    esc, toast: ctx.toast, today, me: () => me, settings: () => S.settings || {}, employees: () => S.employees,
    programs: ctx.getPrograms, students: ctx.getStudents, activities: ctx.getActivities || (() => []),
    registerActions: ctx.registerActions, openForm,
    isAdmin: () => !!me && me.role === 'Admin', isFinance: () => isFinance(),
    goHome: () => { UI.panel = 'home'; lastPanel = null; renderOffice(); window.scrollTo({ top: 0 }); },
    openSavedReport: (r) => ctx.openSavedReport(r),
    chooseAudience: (o) => ctx.chooseAudience(o), audienceText: (a) => ctx.audienceText(a)
  });
  document.addEventListener('change', (e) => {
    const el = e.target.closest('[data-of-change]');
    if (el) { UI[el.dataset.ofChange] = el.type === 'checkbox' ? el.checked : el.value; renderPanel(); }
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-of-input]');
    if (el) { UI[el.dataset.ofInput] = el.value; renderPanel(); }
  });
}

/** فتح مستند مشترك للتعديل (من الشاشة الرئيسية) */
export function openSharedDoc(id) {
  if (UI.panel === 'documents' || UI.panel === 'shared-doc') leaveDocuments();
  UI.panel = 'shared-doc'; UI.sharedId = id; lastPanel = null;
  ctx.switchView('office');
  window.scrollTo({ top: 0 });
}

export function startOffice(user) {
  stopOffice();
  me = user;
  const sub = (col, field) => {
    const onRows = (rows) => {
      const prev = S[col];
      S[col] = rows;
      checkNotifications(col, prev, rows);
      if (col === 'documents') { setDocuments(rows); return; }
      schedule();
    };
    unsubs.push(DB.watchOffice(col, onRows, (m) => ctx.toast(m, 'error'), field, field ? me.uid : undefined));
  };
  if (isFinance()) {
    ['requests', 'claims', 'employees', 'adjustments', 'advances', 'payrolls', 'payslips', 'transactions', 'correspondence', 'leaves', 'documents'].forEach(c => sub(c));
    unsubs.push(DB.watchFinanceSettings(s => { S.settings = s || {}; schedule(); }, () => {}));
  } else {
    sub('requests', 'requesterUid');
    sub('claims', 'requesterUid');
    sub('payslips', 'employeeUid');
    sub('employees', 'uid');
    sub('adjustments', 'employeeUid');
    sub('advances', 'employeeUid');
  }
  UI.panel = 'home';
  renderOffice();
}

export function stopOffice() {
  leaveDocuments();
  setDocuments([]);
  unsubs.forEach(fn => { try { fn(); } catch (e) { /* */ } });
  unsubs = [];
  if (monthUnsub) { monthUnsub(); monthUnsub = null; S.monthAttendanceKey = ''; }
  Object.keys(S).forEach(k => { if (Array.isArray(S[k])) S[k] = []; });
}

let queued = false;
function schedule() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; renderOffice(); });
}

/** اشتراك في حضور شهر معين (لحساب الغياب في المرتبات) */
function ensureMonthAttendance(month) {
  if (S.monthAttendanceKey === month) return;
  if (monthUnsub) monthUnsub();
  S.monthAttendanceKey = month;
  S.monthAttendance = [];
  const { start, end } = F.monthRange(month);
  monthUnsub = DB.watchAttendance(start, end, rows => { S.monthAttendance = rows; schedule(); }, m => ctx.toast(m, 'error'));
}

/* ================= الإشعارات ================= */

const seen = {};
function checkNotifications(col, prev, rows) {
  if (!['requests', 'claims', 'payslips'].includes(col)) return;
  if (!seen[col]) { seen[col] = true; return; } // أول تحميل
  const before = new Map(prev.map(r => [r._id, r.status]));
  rows.forEach(r => {
    const old = before.get(r._id);
    if (col === 'payslips' && old === undefined && r.employeeUid === me.uid) {
      ctx.notify('قسيمة مرتب جديدة', `${F.monthLabel(r.month)}: صافي ${moneyText(r.net)}`);
    } else if (isFinance() && old === undefined && r.status === 'Pending' && r.requesterUid !== me.uid) {
      ctx.notify(col === 'claims' ? 'مطالبة مالية جديدة' : 'طلب إداري جديد', `${r.requesterName}: ${r.title || r.type || r.category} ${r.amount ? '— ' + moneyText(r.amount) : ''}`);
    } else if (r.requesterUid === me.uid && old && old !== r.status) {
      ctx.notify(col === 'claims' ? 'تحديث مطالبتك المالية' : 'تحديث طلبك', `${r.title || r.type || r.category}: ${F.STATUS_LABELS[r.status] || r.status}`);
    }
  });
}

/* ================= العرض ================= */

const TILES = [
  { id: 'leaves', icon: 'fa-calendar-alt', title: 'الإجازات', color: '#ea580c', staff: true, view: 'leaves', desc: 'طلب إجازة ومتابعة الرصيد' },
  { id: 'checkins', icon: 'fa-fingerprint', title: 'حضور المدرسين', color: '#16a34a', staff: true, view: 'checkins', desc: 'الحضور بالموقع وطلبات الموافقة' },
  { id: 'my-requests', icon: 'fa-file-signature', title: 'طلباتي', color: '#2563eb', staff: true, desc: 'طلبات إدارية وسلف' },
  { id: 'my-claims', icon: 'fa-receipt', title: 'مطالباتي المالية', color: '#0d9488', staff: true, desc: 'مصروفات دفعتها للجمعية' },
  { id: 'my-salary', icon: 'fa-wallet', title: 'مرتباتي', color: '#7c3aed', staff: true, desc: 'قسائم المرتب والخصومات' },
  { id: 'documents', icon: 'fa-folder-open', title: 'النماذج والمستندات', color: '#0f766e', desc: 'تقارير وكشوف ومحاضر وخطابات' },
  { id: 'requests', icon: 'fa-inbox', title: 'الطلبات الإدارية', color: '#2563eb', desc: 'اعتماد ورفض الطلبات' },
  { id: 'claims', icon: 'fa-file-invoice-dollar', title: 'المطالبات المالية', color: '#0d9488', desc: 'اعتماد وصرف المطالبات' },
  { id: 'payroll', icon: 'fa-money-check-alt', title: 'كشوف المرتبات', color: '#7c3aed', desc: 'الكشف الشهري والقسائم' },
  { id: 'adjustments', icon: 'fa-balance-scale', title: 'الخصومات والمكافآت', color: '#dc2626', desc: 'جزاءات وحوافز ومكافآت' },
  { id: 'advances', icon: 'fa-hand-holding-usd', title: 'السلف', color: '#ea580c', desc: 'أقساط تُخصم من المرتب' },
  { id: 'treasury', icon: 'fa-cash-register', title: 'الخزينة والتعاملات', color: '#16a34a', desc: 'الإيرادات والمصروفات والرصيد' },
  { id: 'employees', icon: 'fa-id-badge', title: 'شؤون الموظفين', color: '#0284c7', desc: 'الرواتب والبدلات والتأمينات' },
  { id: 'correspondence', icon: 'fa-envelope-open-text', title: 'الصادر والوارد', color: '#64748b', desc: 'سجل المراسلات بالترقيم' },
  { id: 'reports', icon: 'fa-chart-line', title: 'التقارير المالية', color: '#db2777', desc: 'الملخص الشهري والسنوي' },
  { id: 'settings', icon: 'fa-sliders-h', title: 'الإعدادات المالية', color: '#475569', desc: 'الخزينة والتوقيعات والعنوان' }
];

/** أعداد تأتي من خارج هذا القسم (مثل الإجازات المعلقة) */
const externalBadges = {};
/** ملخص الخزينة لفترة (للتقرير الشامل). null لمن ليست له صلاحية المالية */
export function financeSnapshot(start, end) {
  if (!isFinance()) return null;
  const st = F.treasuryStatement({ transactions: S.transactions, openingBalance: S.settings.openingBalance, start, end });
  return {
    opening: st.opening, income: st.income, expense: st.expense, net: st.net, closing: st.closing,
    count: st.rows.length, categories: F.summarizeByCategory(st.rows),
    used: S.transactions.length > 0 || !!+S.settings.openingBalance
  };
}

/** هل للمستخدم الحالي صلاحية المالية؟ */
export const canSeeFinance = () => isFinance();

/** إعدادات الجمعية (العنوان والتليفون وأسماء المعتمدين) إن كانت محملة */
export function officeSettings() { return S.settings || {}; }

export function setOfficeBadge(id, n) {
  if (externalBadges[id] === n) return;
  externalBadges[id] = n;
  if (ctx && me && UI.panel === 'home') schedule();
}

function tileCount(id) {
  const pending = (list) => list.filter(r => r.status === 'Pending').length;
  if (id in externalBadges) return externalBadges[id];
  switch (id) {
    case 'my-requests': return pending(S.requests.filter(r => r.requesterUid === me.uid));
    case 'my-claims': return pending(S.claims.filter(r => r.requesterUid === me.uid));
    case 'requests': return pending(S.requests);
    case 'claims': return pending(S.claims) + S.claims.filter(c => c.status === 'Approved').length;
    case 'payroll': return S.payrolls.some(p => p.month === thisMonth()) ? 0 : 1;
    default: return 0;
  }
}

export function renderOffice() {
  const root = $('office-root');
  if (!root || !me) return;
  if (UI.panel === 'home') return renderHome(root);
  renderPanel();
}

function renderHome(root) {
  const tiles = TILES.filter(t => t.staff || isFinance());
  const fin = isFinance();
  let summary = '';
  if (fin) {
    const st = F.treasuryStatement({ transactions: S.transactions, openingBalance: S.settings.openingBalance });
    const month = thisMonth();
    const pr = S.payrolls.find(p => p.month === month);
    summary = `
      <div class="office-summary home">
        <div class="kpi green"><i class="fas fa-cash-register"></i><div><b>${money(st.closing)}</b><span>رصيد الخزينة</span></div></div>
        <div class="kpi orange"><i class="fas fa-hourglass-half"></i><div><b>${S.requests.filter(r => r.status === 'Pending').length + S.claims.filter(r => r.status === 'Pending').length}</b><span>بانتظار المراجعة</span></div></div>
        <div class="kpi violet"><i class="fas fa-money-check-dollar"></i><div><b>${pr ? F.STATUS_LABELS[pr.status] : 'لم يُعتمد'}</b><span>مرتبات ${F.monthLabel(month)}</span></div></div>
      </div>`;
  }
  root.innerHTML = `
    ${summary}
    ${fin ? '<h4 class="office-group"><i class="fas fa-user"></i> خدماتي</h4>' : ''}
    <div class="office-grid four">${tiles.filter(t => t.staff).map(tileHTML).join('')}</div>
    ${fin ? `<h4 class="office-group"><i class="fas fa-building-columns"></i> الشؤون الإدارية والمالية</h4><div class="office-grid">${tiles.filter(t => !t.staff).map(tileHTML).join('')}</div>` : ''}`;
}

function tileHTML(t) {
  const n = tileCount(t.id);
  const action = t.view ? `data-action="switch-view" data-view="${t.view}"` : `data-action="of-open" data-panel="${t.id}"`;
  return `<button class="office-tile" ${action}>
    <i class="fas ${t.icon}" style="color:${t.color}; background:${t.color}1a;"></i>
    <span class="tile-text"><span class="tile-title">${t.title}</span>${t.desc ? `<small>${t.desc}</small>` : ''}</span>${n ? `<b class="tile-count">${n}</b>` : ''}</button>`;
}

function panelShell(title, toolbar, body) {
  return `<div class="office-panel-head">
      <button class="icon-btn" data-action="of-home" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button>
      <h3>${title}</h3>
    </div>
    ${toolbar ? `<div class="office-toolbar">${toolbar}</div>` : ''}
    <div id="office-panel-body">${body}</div>`;
}

let lastPanel = null;
function renderPanel() {
  const root = $('office-root');
  if (!root || UI.panel === 'home') return renderOffice();
  const def = PANELS[UI.panel];
  if (!def || (!def.staff && !isFinance())) { UI.panel = 'home'; return renderOffice(); }
  const tile = TILES.find(t => t.id === UI.panel) || (def.title ? { title: def.title } : null);
  // شريط الأدوات يُرسم مرة عند فتح القسم حتى لا يفقد المستخدم موضع الكتابة
  const fresh = lastPanel !== UI.panel || !$('office-panel-body');
  if (fresh) {
    root.innerHTML = panelShell(tile ? tile.title : '', def.toolbar ? def.toolbar() : '', '');
    lastPanel = UI.panel;
  }
  // أقسام تدير رسمها بنفسها (المحرر لا يُعاد رسمه مع كل تحديث للبيانات)
  if (def.mount) { if (fresh) def.mount($('office-panel-body')); else if (def.refresh) def.refresh(); return; }
  $('office-panel-body').innerHTML = def.body();
  if (def.after) def.after();
}

function table(headers, rows, empty = 'لا توجد بيانات') {
  return `<div class="table-container"><table class="office-table"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.length ? rows.join('') : `<tr><td colspan="${headers.length}" class="muted-note" style="padding:20px;">${empty}</td></tr>`}</tbody></table></div>`;
}

const btn = (action, label, icon, cls = 'btn-primary', extra = '') => `<button class="btn ${cls} btn-sm" data-action="${action}" ${extra}><i class="fas ${icon}"></i> ${label}</button>`;
const mini = (action, icon, title, color, extra = '') => `<button class="icon-btn mini" data-action="${action}" title="${title}" aria-label="${title}" ${extra} style="color:${color}"><i class="fas ${icon}"></i></button>`;
const monthInput = (key) => `<input type="month" class="input-field" data-of-change="${key}" value="${esc(UI[key] || thisMonth())}">`;
const statusFilter = (key, list) => `<select class="input-field" data-of-change="${key}">${options([['', 'كل الحالات'], ...list.map(s => [s, F.STATUS_LABELS[s]])], UI[key])}</select>`;

/* ================= الأقسام ================= */

const PANELS = {
  /* ---------- النماذج والمستندات (documents.js) ---------- */
  documents: { mount: (el) => mountDocuments(el), refresh: () => refreshDocuments() },
  /* ---------- مستند ثبّته المدير للتعديل المشترك (لكل الأعضاء) ---------- */
  'shared-doc': { staff: true, title: 'مستند مشترك للتعديل', mount: (el) => mountShared(el, UI.sharedId) },

  /* ---------- طلباتي ---------- */
  'my-requests': {
    staff: true,
    toolbar: () => btn('of-new-request', 'طلب جديد', 'fa-plus'),
    body: () => {
      const mine = S.requests.filter(r => r.requesterUid === me.uid).sort(byNewest);
      return table(['التاريخ', 'الطلب', 'المبلغ', 'الحالة', ''], mine.map(r => `<tr>
        <td>${esc(ctx.fmtDate(r.date))}</td>
        <td style="text-align:right;"><b>${esc(r.type)}</b>${r.title ? ` — ${esc(r.title)}` : ''}${r.decisionNote ? `<br><small class="text-muted">ملاحظة الإدارة: ${esc(r.decisionNote)}</small>` : ''}</td>
        <td>${r.amount ? money(r.amount) : '-'}</td>
        <td>${badge(r.status)}</td>
        <td>${mini('of-print-request', 'fa-print', 'طباعة', 'var(--text-muted)', `data-id="${r._id}"`)}${r.status === 'Pending' ? mini('of-cancel-mine', 'fa-ban', 'إلغاء', 'var(--danger)', `data-col="requests" data-id="${r._id}"`) : ''}</td>
      </tr>`), 'لم تقدم أي طلبات بعد');
    }
  },

  /* ---------- مطالباتي ---------- */
  'my-claims': {
    staff: true,
    toolbar: () => btn('of-new-claim', 'مطالبة جديدة', 'fa-plus', 'btn-success'),
    body: () => {
      const mine = S.claims.filter(r => r.requesterUid === me.uid).sort(byNewest);
      const total = F.sum(mine.filter(c => c.status === 'Paid'), c => c.amount);
      return `<p class="muted-note">إجمالي ما تم صرفه لك: <b>${money(total)}</b></p>` +
        table(['التاريخ', 'البند', 'المبلغ', 'الحالة', ''], mine.map(c => `<tr>
          <td>${esc(ctx.fmtDate(c.date))}</td>
          <td style="text-align:right;"><b>${esc(c.category)}</b><br><small>${esc(c.description || '')}</small>${c.decisionNote ? `<br><small class="text-muted">ملاحظة: ${esc(c.decisionNote)}</small>` : ''}</td>
          <td>${money(c.amount)}</td>
          <td>${badge(c.status)}</td>
          <td>${c.status === 'Pending' ? mini('of-cancel-mine', 'fa-ban', 'إلغاء', 'var(--danger)', `data-col="claims" data-id="${c._id}"`) : ''}</td>
        </tr>`), 'لا توجد مطالبات');
    }
  },

  /* ---------- مرتباتي ---------- */
  'my-salary': {
    staff: true,
    body: () => {
      const emp = S.employees.find(e => e.uid === me.uid);
      const slips = S.payslips.filter(p => p.employeeUid === me.uid).sort((a, b) => b.month.localeCompare(a.month));
      const months = approvedMonths();
      const advs = S.advances.filter(a => a.employeeUid === me.uid && a.status !== 'Cancelled');
      const adjs = S.adjustments.filter(a => a.employeeUid === me.uid && String(a.month).startsWith(today().slice(0, 4))).sort((a, b) => b.month.localeCompare(a.month));
      return `
        ${emp ? `<div class="card"><div class="profile-row"><span>الوظيفة</span><span>${esc(emp.jobTitle || '-')}</span></div>
          <div class="profile-row"><span>تاريخ التعيين</span><span>${esc(ctx.fmtDate(emp.hireDate))}</span></div>
          <div class="profile-row"><span>طريقة الصرف</span><span>${esc(emp.paymentMethod || 'نقدي')}</span></div></div>`
          : '<p class="muted-note">لم يتم ربط حسابك بملف موظف بعد. تواصل مع الإدارة.</p>'}
        <h4 class="office-group">قسائم المرتب</h4>
        ${table(['الشهر', 'الإجمالي', 'الخصومات', 'الصافي', ''], slips.map(p => `<tr>
          <td>${esc(F.monthLabel(p.month))}</td><td>${money(p.gross)}</td><td style="color:var(--danger)">${money(p.deductions)}</td>
          <td><b>${money(p.net)}</b><br>${badge(p.status || 'approved')}</td>
          <td>${mini('of-print-slip', 'fa-print', 'طباعة القسيمة', 'var(--primary)', `data-id="${p._id}"`)}</td></tr>`), 'لا توجد قسائم بعد')}
        <h4 class="office-group">الخصومات والمكافآت (هذا العام)</h4>
        ${table(['الشهر', 'النوع', 'البيان', 'المبلغ'], adjs.map(a => `<tr><td>${esc(F.monthLabel(a.month))}</td>
          <td>${a.kind === 'bonus' ? '<span class="badge bg-approved">إضافة</span>' : '<span class="badge bg-rejected">خصم</span>'}</td>
          <td>${esc(a.category)}${a.reason ? ` — ${esc(a.reason)}` : ''}</td><td>${money(a.amount)}</td></tr>`), 'لا يوجد')}
        <h4 class="office-group">السلف</h4>
        ${table(['البداية', 'المبلغ', 'الأقساط', 'المتبقي'], advs.map(a => `<tr><td>${esc(F.monthLabel(a.startMonth))}</td><td>${money(a.amount)}</td>
          <td>${esc(a.installments)}</td><td><b>${money(F.advanceRemaining(a, months))}</b></td></tr>`), 'لا توجد سلف')}`;
    }
  },

  /* ---------- الطلبات (المالية) ---------- */
  requests: {
    toolbar: () => `${statusFilter('reqStatus', ['Pending', 'Approved', 'Done', 'Rejected', 'Cancelled'])}
      <select class="input-field" data-of-change="reqType">${options([['', 'كل الأنواع'], ...F.REQUEST_TYPES], UI.reqType)}</select>
      ${btn('of-export-requests', 'Excel', 'fa-file-excel', 'btn-outline')}`,
    body: () => {
      const list = S.requests.filter(r => (!UI.reqStatus || r.status === UI.reqStatus) && (!UI.reqType || r.type === UI.reqType)).sort(byPendingThenNewest);
      return table(['التاريخ', 'مقدم الطلب', 'الطلب', 'المبلغ', 'الحالة', 'إجراء'], list.map(r => `<tr>
        <td>${esc(ctx.fmtDate(r.date))}</td><td><b>${esc(r.requesterName)}</b></td>
        <td style="text-align:right;"><b>${esc(r.type)}</b>${r.title ? ` — ${esc(r.title)}` : ''}${r.details ? `<br><small>${esc(r.details)}</small>` : ''}${r.type === 'سلفة' && r.installments ? `<br><small class="text-muted">على ${esc(r.installments)} أقساط</small>` : ''}</td>
        <td>${r.amount ? money(r.amount) : '-'}</td><td>${badge(r.status)}</td>
        <td class="actions-cell">${r.status === 'Pending' ? mini('of-approve-request', 'fa-check-circle', 'اعتماد', 'var(--success)', `data-id="${r._id}"`) + mini('of-reject', 'fa-times-circle', 'رفض', 'var(--danger)', `data-col="requests" data-id="${r._id}"`) : ''}
          ${r.status === 'Approved' && r.type !== 'سلفة' ? mini('of-done-request', 'fa-flag-checkered', 'تم التنفيذ', 'var(--primary)', `data-id="${r._id}"`) : ''}
          ${mini('of-print-request', 'fa-print', 'طباعة', 'var(--text-muted)', `data-id="${r._id}"`)}</td></tr>`), 'لا توجد طلبات');
    }
  },

  /* ---------- المطالبات (المالية) ---------- */
  claims: {
    toolbar: () => `${statusFilter('claimStatus', ['Pending', 'Approved', 'Paid', 'Rejected', 'Cancelled'])}
      ${btn('of-new-claim-for', 'تسجيل مطالبة', 'fa-plus', 'btn-success')}
      ${btn('of-export-claims', 'Excel', 'fa-file-excel', 'btn-outline')}`,
    body: () => {
      const list = S.claims.filter(c => !UI.claimStatus || c.status === UI.claimStatus).sort(byPendingThenNewest);
      const due = F.sum(S.claims.filter(c => c.status === 'Approved'), c => c.amount);
      return `<p class="muted-note">معتمد بانتظار الصرف: <b>${money(due)}</b></p>` +
        table(['التاريخ', 'الموظف', 'البند', 'المبلغ', 'الحالة', 'إجراء'], list.map(c => `<tr>
          <td>${esc(ctx.fmtDate(c.date))}</td><td><b>${esc(c.requesterName)}</b></td>
          <td style="text-align:right;"><b>${esc(c.category)}</b><br><small>${esc(c.description || '')}</small></td>
          <td>${money(c.amount)}</td><td>${badge(c.status)}</td>
          <td class="actions-cell">${c.status === 'Pending' ? mini('of-approve-claim', 'fa-check-circle', 'اعتماد', 'var(--success)', `data-id="${c._id}"`) + mini('of-reject', 'fa-times-circle', 'رفض', 'var(--danger)', `data-col="claims" data-id="${c._id}"`) : ''}
            ${c.status === 'Approved' ? mini('of-pay-claim', 'fa-money-bill-wave', 'صرف', 'var(--success)', `data-id="${c._id}"`) : ''}
            ${c.status === 'Paid' || c.status === 'Approved' ? mini('of-print-voucher', 'fa-print', 'إذن صرف', 'var(--text-muted)', `data-id="${c._id}"`) : ''}</td></tr>`), 'لا توجد مطالبات');
    }
  },

  /* ---------- الموظفون ---------- */
  employees: {
    toolbar: () => `${btn('of-new-employee', 'موظف جديد', 'fa-user-plus')}
      ${btn('of-import-users', 'إضافة المستخدمين كموظفين', 'fa-users', 'btn-outline')}
      <input type="search" class="input-field" placeholder="بحث..." data-of-input="empSearch" value="${esc(UI.empSearch || '')}">`,
    body: () => {
      const term = (UI.empSearch || '').toLowerCase();
      const list = [...S.employees].filter(e => !term || String(e.name).toLowerCase().includes(term) || String(e.jobTitle || '').toLowerCase().includes(term))
        .sort((a, b) => (a.active === false) - (b.active === false) || String(a.name).localeCompare(String(b.name), 'ar'));
      const active = S.employees.filter(e => e.active !== false);
      return `<p class="muted-note">${active.length} موظف نشط — إجمالي الرواتب الأساسية والبدلات: <b>${money(F.sum(active, e => (+e.baseSalary || 0) + (+e.allowances || 0)))}</b></p>` +
        table(['الاسم', 'الوظيفة', 'الأساسي', 'الحساب', ''], list.map(e => `<tr style="${e.active === false ? 'opacity:.5' : ''}">
          <td><b>${esc(e.name)}</b></td><td>${esc(e.jobTitle || '-')}<br><small class="text-muted">${esc(e.department || '')}</small></td>
          <td>${money(e.baseSalary)}</td><td>${e.uid ? '<i class="fas fa-link" style="color:var(--success)" title="مرتبط بحساب"></i>' : '<span class="text-muted">-</span>'}</td>
          <td>${mini('of-edit-employee', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${e._id}"`)}</td></tr>`), 'لا يوجد موظفون. أضفهم أو استوردهم من المستخدمين.');
    }
  },

  /* ---------- الخصومات والمكافآت ---------- */
  adjustments: {
    toolbar: () => `${monthInput('adjMonth')} ${btn('of-new-adjustment', 'خصم / مكافأة', 'fa-plus')}`,
    body: () => {
      const month = UI.adjMonth || thisMonth();
      const list = S.adjustments.filter(a => a.month === month).sort((a, b) => employeeName(a.employeeId).localeCompare(employeeName(b.employeeId), 'ar'));
      const locked = payrollLocked(month);
      return `${locked ? `<p class="muted-note" style="color:var(--warning)">كشف مرتبات ${F.monthLabel(month)} معتمد — أي تعديل هنا لن يظهر فيه إلا بعد "إعادة فتح الكشف".</p>` : ''}
        <p class="muted-note">إضافات: <b style="color:var(--success)">${money(F.sum(list.filter(a => a.kind === 'bonus'), a => a.amount))}</b> — خصومات: <b style="color:var(--danger)">${money(F.sum(list.filter(a => a.kind === 'deduction'), a => a.amount))}</b></p>` +
        table(['الموظف', 'النوع', 'البيان', 'المبلغ', ''], list.map(a => `<tr>
          <td><b>${esc(employeeName(a.employeeId))}</b></td>
          <td>${a.kind === 'bonus' ? '<span class="badge bg-approved">إضافة</span>' : '<span class="badge bg-rejected">خصم</span>'}</td>
          <td>${esc(a.category)}${a.reason ? `<br><small>${esc(a.reason)}</small>` : ''}</td><td>${money(a.amount)}</td>
          <td>${mini('of-delete', 'fa-trash', 'حذف', 'var(--danger)', `data-col="adjustments" data-id="${a._id}"`)}</td></tr>`), 'لا توجد خصومات أو مكافآت لهذا الشهر');
    }
  },

  /* ---------- السلف ---------- */
  advances: {
    toolbar: () => `${btn('of-new-advance', 'سلفة جديدة', 'fa-plus')}
      <label class="inline-check"><input type="checkbox" data-of-change="advAll" ${UI.advAll ? 'checked' : ''}> عرض المسددة</label>`,
    body: () => {
      const months = approvedMonths();
      const list = S.advances.map(a => Object.assign({}, a, { remaining: F.advanceRemaining(a, months) }))
        .filter(a => UI.advAll || (a.status !== 'Cancelled' && a.remaining > 0))
        .sort((a, b) => b.startMonth.localeCompare(a.startMonth));
      return `<p class="muted-note">إجمالي المتبقي على الموظفين: <b>${money(F.sum(list.filter(a => a.status !== 'Cancelled'), a => a.remaining))}</b></p>` +
        table(['الموظف', 'المبلغ', 'الأقساط', 'المتبقي', ''], list.map(a => `<tr style="${a.status === 'Cancelled' ? 'opacity:.5' : ''}">
          <td><b>${esc(employeeName(a.employeeId))}</b><br><small class="text-muted">من ${esc(F.monthLabel(a.startMonth))}</small></td>
          <td>${money(a.amount)}</td><td>${esc(a.installments)} × ${money(F.advanceSchedule(a)[0].amount)}</td>
          <td><b>${a.status === 'Cancelled' ? 'ملغاة' : money(a.remaining)}</b></td>
          <td>${a.status !== 'Cancelled' ? mini('of-cancel-advance', 'fa-ban', 'إلغاء السلفة', 'var(--danger)', `data-id="${a._id}"`) : ''}</td></tr>`), 'لا توجد سلف جارية');
    }
  },

  /* ---------- المرتبات ---------- */
  payroll: {
    toolbar: () => `${monthInput('payMonth')}`,
    body: () => {
      const month = UI.payMonth || thisMonth();
      const stored = S.payrolls.find(p => p.month === month);
      const data = stored || computeMonthPayroll(month);
      const status = stored ? stored.status : 'draft';
      const actions = !stored
        ? btn('of-approve-payroll', 'اعتماد الكشف وإصدار القسائم', 'fa-check', 'btn-success')
        : status === 'approved'
          ? btn('of-pay-payroll', 'تسجيل الصرف في الخزينة', 'fa-money-bill-wave', 'btn-success') + btn('of-reopen-payroll', 'إعادة فتح الكشف', 'fa-undo', 'btn-outline')
          : `<span class="muted-note">تم الصرف ${stored.paidAt ? 'بتاريخ ' + esc(ctx.fmtDate(stored.paidDate)) : ''}</span>`;
      return `
        <div class="office-summary">
          <div class="stat-item"><span class="value">${data.totals.employees}</span><span class="label">موظف</span></div>
          <div class="stat-item"><span class="value" style="font-size:16px; color:var(--danger)">${money(data.totals.deductions)}</span><span class="label">الخصومات</span></div>
          <div class="stat-item"><span class="value" style="font-size:16px; color:var(--success)">${money(data.totals.net)}</span><span class="label">صافي المستحق</span></div>
        </div>
        <div class="btn-row" style="align-items:center;">${badge(status)} ${actions}
          ${btn('of-print-payroll', 'طباعة الكشف', 'fa-print', 'btn-outline')} ${btn('of-export-payroll', 'Excel', 'fa-file-excel', 'btn-outline')}</div>
        ${!stored ? absenceAlertHTML(data) : ''}
        ${!stored ? '<p class="muted-note">هذه معاينة محسوبة تلقائياً من بيانات الموظفين والخصومات والسلف والغياب. بعد الاعتماد يُحفظ الكشف كما هو ويستطيع كل موظف رؤية قسيمته.</p>' : ''}
        ${table(['الموظف', 'الإجمالي', 'الخصومات', 'الصافي', ''], data.lines.map((l, i) => `<tr>
          <td style="text-align:right;"><b>${esc(l.name)}</b><br><small class="text-muted">${esc(l.jobTitle)}</small></td>
          <td>${money(l.gross)}</td><td style="color:var(--danger)">${money(l.deductions)}</td><td><b>${money(l.net)}</b></td>
          <td>${mini('of-view-line', 'fa-eye', 'التفاصيل', 'var(--primary)', `data-idx="${i}"`)}</td></tr>`), 'لا يوجد موظفون نشطون. أضفهم من "شؤون الموظفين".')}`;
    }
  },

  /* ---------- الخزينة ---------- */
  treasury: {
    toolbar: () => `<input type="date" class="input-field" data-of-change="txStart" value="${esc(UI.txStart || thisMonth() + '-01')}" aria-label="من">
      <input type="date" class="input-field" data-of-change="txEnd" value="${esc(UI.txEnd || F.monthRange(thisMonth()).end)}" aria-label="إلى">
      <select class="input-field" data-of-change="txType">${options([['', 'الكل'], ['income', 'إيرادات'], ['expense', 'مصروفات']], UI.txType)}</select>
      ${btn('of-new-tx', 'إيراد', 'fa-plus', 'btn-success', 'data-type="income"')} ${btn('of-new-tx', 'مصروف', 'fa-minus', 'btn-danger', 'data-type="expense"')}
      ${btn('of-print-statement', 'طباعة', 'fa-print', 'btn-outline')} ${btn('of-export-tx', 'Excel', 'fa-file-excel', 'btn-outline')}`,
    body: () => {
      const st = statement();
      const rows = st.rows.filter(r => !UI.txType || r.type === UI.txType);
      return `
        <div class="office-summary four">
          <div class="stat-item"><span class="value small">${money(st.opening)}</span><span class="label">رصيد أول المدة</span></div>
          <div class="stat-item"><span class="value small" style="color:var(--success)">${money(st.income)}</span><span class="label">الإيرادات</span></div>
          <div class="stat-item"><span class="value small" style="color:var(--danger)">${money(st.expense)}</span><span class="label">المصروفات</span></div>
          <div class="stat-item"><span class="value small" style="color:var(--primary)">${money(st.closing)}</span><span class="label">رصيد آخر المدة</span></div>
        </div>` +
        table(['التاريخ', 'البيان', 'وارد', 'منصرف', 'الرصيد', ''], rows.map(t => `<tr>
          <td>${esc(ctx.fmtDate(t.date))}</td>
          <td style="text-align:right;"><b>${esc(t.category)}</b> ${t.party ? '— ' + esc(t.party) : ''}<br><small class="text-muted">${esc(t.description || '')} ${t.method ? '• ' + esc(t.method) : ''} ${t.reference ? '• ' + esc(t.reference) : ''}</small></td>
          <td style="color:var(--success)">${t.type === 'income' ? money(t.amount) : ''}</td>
          <td style="color:var(--danger)">${t.type === 'expense' ? money(t.amount) : ''}</td>
          <td><b>${money(t.balance)}</b></td>
          <td>${mini('of-print-receipt', 'fa-print', 'إيصال', 'var(--text-muted)', `data-id="${t._id}"`)}${!t.source ? mini('of-edit-tx', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${t._id}"`) + mini('of-delete', 'fa-trash', 'حذف', 'var(--danger)', `data-col="transactions" data-id="${t._id}"`) : ''}</td></tr>`), 'لا توجد حركات في هذه الفترة');
    }
  },

  /* ---------- الصادر والوارد ---------- */
  correspondence: {
    toolbar: () => `<select class="input-field" data-of-change="corDir">${options([['', 'الكل'], ['in', 'الوارد'], ['out', 'الصادر']], UI.corDir)}</select>
      <input type="search" class="input-field" placeholder="بحث في الموضوع أو الجهة..." data-of-input="corSearch" value="${esc(UI.corSearch || '')}">
      ${btn('of-new-cor', 'وارد', 'fa-sign-in-alt', 'btn-primary', 'data-dir="in"')} ${btn('of-new-cor', 'صادر', 'fa-sign-out-alt', 'btn-primary', 'data-dir="out"')}
      ${btn('of-print-cor', 'طباعة السجل', 'fa-print', 'btn-outline')}`,
    body: () => table(['رقم القيد', 'التاريخ', 'الجهة', 'الموضوع', 'الحالة', ''], correspondenceList().map(c => `<tr>
        <td><span class="badge ${c.direction === 'in' ? 'bg-approved' : 'bg-pending'}">${c.direction === 'in' ? 'وارد' : 'صادر'}</span><br><b>${esc(c.serial)}</b></td>
        <td>${esc(ctx.fmtDate(c.date))}</td><td>${esc(c.party)}</td>
        <td style="text-align:right;">${esc(c.subject)}${c.reference ? `<br><small class="text-muted">مرجع: ${esc(c.reference)}</small>` : ''}${c.notes ? `<br><small>${esc(c.notes)}</small>` : ''}</td>
        <td>${esc(c.followUp || '-')}</td>
        <td>${mini('of-edit-cor', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${c._id}"`)}${mini('of-delete', 'fa-trash', 'حذف', 'var(--danger)', `data-col="correspondence" data-id="${c._id}"`)}</td></tr>`), 'السجل فارغ')
  },

  /* ---------- التقارير ---------- */
  reports: {
    toolbar: () => `<select class="input-field" data-of-change="repYear">${options(yearOptions(), UI.repYear || today().slice(0, 4))}</select>
      ${btn('of-print-annual', 'طباعة التقرير', 'fa-print', 'btn-outline')}`,
    body: () => {
      const year = UI.repYear || today().slice(0, 4);
      const r = annualReport(year);
      return `
        <div class="office-summary four">
          <div class="stat-item"><span class="value small" style="color:var(--success)">${money(r.income)}</span><span class="label">الإيرادات</span></div>
          <div class="stat-item"><span class="value small" style="color:var(--danger)">${money(r.expense)}</span><span class="label">المصروفات</span></div>
          <div class="stat-item"><span class="value small">${money(r.income - r.expense)}</span><span class="label">الفائض / العجز</span></div>
          <div class="stat-item"><span class="value small" style="color:var(--primary)">${money(r.payroll)}</span><span class="label">المرتبات</span></div>
        </div>
        <div class="card chart-card"><h4>الإيرادات والمصروفات شهرياً</h4><div class="chart-box"><canvas id="office-chart"></canvas></div></div>
        ${annualTablesHTML(r)}`;
    },
    after: () => drawAnnualChart()
  },

  /* ---------- الإعدادات ---------- */
  settings: {
    body: () => `<div class="card">
      <div class="profile-row"><span>رصيد الخزينة الافتتاحي</span><span>${money(S.settings.openingBalance || 0)}</span></div>
      <div class="profile-row"><span>عدد أيام الشهر لحساب أجر اليوم</span><span>${esc(S.settings.workDaysPerMonth || 30)}</span></div>
      <div class="profile-row"><span>اسم المسؤول المالي (للتوقيعات)</span><span>${esc(S.settings.financeOfficer || '-')}</span></div>
      <div class="profile-row"><span>اسم رئيس مجلس الإدارة (للاعتماد)</span><span>${esc(S.settings.chairman || '-')}</span></div>
      <div class="profile-row"><span>عنوان الجمعية (أسفل المستندات)</span><span>${esc(S.settings.orgAddress || '-')}</span></div>
      <div class="profile-row"><span>تليفون الجمعية (أسفل المستندات)</span><span dir="ltr">${esc(S.settings.orgPhone || '-')}</span></div>
      <button class="btn btn-primary" data-action="of-edit-settings" style="margin-top:15px;"><i class="fas fa-pen"></i> تعديل</button>
    </div>
    <p class="muted-note">من يرى هذا القسم: المدير، ومن تُفعّل له صلاحية "الشؤون الإدارية والمالية" من شاشة الإدارة ← المستخدمون.</p>`
  }
};

/* ================= حسابات مساعدة ================= */

const byNewest = (a, b) => String(b.date || '').localeCompare(String(a.date || ''));
const byPendingThenNewest = (a, b) => (a.status !== 'Pending') - (b.status !== 'Pending') || byNewest(a, b);

function payrollLocked(month) { return S.payrolls.some(p => p.month === month); }

function computeMonthPayroll(month) {
  ensureMonthAttendance(month);
  const { start, end } = F.monthRange(month);
  const users = ctx.getUsers();
  const dash = buildDashboard({ users, students: [], attendance: S.monthAttendance, performance: [], leaves: S.leaves, activities: [], checkins: ctx.getCheckins ? ctx.getCheckins() : [], checkinStart: ctx.getCheckinStart ? ctx.getCheckinStart() : null, calendar: ctx.getCalendar ? ctx.getCalendar() : [], shifts: ctx.getShifts ? ctx.getShifts() : undefined, start, end, me, today: today() });
  const absences = new Map();
  dash.teachersReport.forEach(t => absences.set(t.uid, { absentDays: t.absentDays, absentDates: t.absentDates || [], unpaidLeaveDays: 0 }));
  S.leaves.filter(l => l.status === 'Approved' && l.type === 'بدون أجر' && l.date >= start && l.date <= end).forEach(l => {
    const a = absences.get(l.teacherUid) || { absentDays: 0, unpaidLeaveDays: 0 };
    a.unpaidLeaveDays++;
    absences.set(l.teacherUid, a);
  });
  return F.computePayroll({ month, employees: S.employees, adjustments: S.adjustments, advances: S.advances, absences, settings: S.settings });
}

function currentPayrollData() {
  const month = UI.payMonth || thisMonth();
  return S.payrolls.find(p => p.month === month) || computeMonthPayroll(month);
}

function statement() {
  return F.treasuryStatement({
    transactions: S.transactions, openingBalance: S.settings.openingBalance,
    start: UI.txStart || thisMonth() + '-01', end: UI.txEnd || F.monthRange(thisMonth()).end
  });
}

function correspondenceList() {
  const term = (UI.corSearch || '').toLowerCase();
  return S.correspondence.filter(c => (!UI.corDir || c.direction === UI.corDir) &&
    (!term || `${c.subject} ${c.party} ${c.serial}`.toLowerCase().includes(term))).sort(byNewest);
}

function yearOptions() {
  const years = new Set([today().slice(0, 4)]);
  S.transactions.forEach(t => years.add(String(t.date).slice(0, 4)));
  return [...years].sort().reverse();
}

function annualReport(year) {
  const tx = S.transactions.filter(t => String(t.date).startsWith(year));
  const months = F.monthlySummary(S.transactions, year);
  return {
    year, months,
    categories: F.summarizeByCategory(tx),
    income: F.sum(months, m => m.income), expense: F.sum(months, m => m.expense), payroll: F.sum(months, m => m.payroll),
    payrolls: S.payrolls.filter(p => p.month.startsWith(year)).sort((a, b) => a.month.localeCompare(b.month)),
    requests: F.countByStatus(S.requests.filter(r => String(r.date).startsWith(year))),
    claims: S.claims.filter(c => String(c.date).startsWith(year)),
    advances: S.advances.filter(a => a.status !== 'Cancelled').map(a => Object.assign({}, a, { remaining: F.advanceRemaining(a, approvedMonths()) })).filter(a => a.remaining > 0)
  };
}

function annualTablesHTML(r) {
  const claimsPaid = F.sum(r.claims.filter(c => c.status === 'Paid'), c => c.amount);
  return `
    <h4 class="office-group">الملخص الشهري</h4>
    ${table(['الشهر', 'الإيرادات', 'المصروفات', 'منها مرتبات', 'الصافي'], r.months.map(m => `<tr><td>${F.monthLabel(m.month)}</td>
      <td style="color:var(--success)">${money(m.income)}</td><td style="color:var(--danger)">${money(m.expense)}</td><td>${money(m.payroll)}</td><td><b>${money(m.net)}</b></td></tr>`))}
    <h4 class="office-group">حسب البند</h4>
    ${table(['النوع', 'البند', 'عدد الحركات', 'الإجمالي'], r.categories.map(c => `<tr><td>${c.type === 'income' ? 'إيراد' : 'مصروف'}</td><td>${esc(c.category)}</td><td>${c.count}</td><td>${money(c.total)}</td></tr>`))}
    <h4 class="office-group">كشوف المرتبات</h4>
    ${table(['الشهر', 'عدد الموظفين', 'الإجمالي', 'الخصومات', 'الصافي', 'الحالة'], r.payrolls.map(p => `<tr><td>${F.monthLabel(p.month)}</td><td>${p.totals.employees}</td>
      <td>${money(p.totals.gross)}</td><td>${money(p.totals.deductions)}</td><td><b>${money(p.totals.net)}</b></td><td>${badge(p.status)}</td></tr>`))}
    <h4 class="office-group">الطلبات والمطالبات</h4>
    ${table(['البيان', 'العدد / القيمة'], [
      `<tr><td>طلبات قيد المراجعة</td><td>${r.requests.Pending || 0}</td></tr>`,
      `<tr><td>طلبات معتمدة / منفذة</td><td>${(r.requests.Approved || 0) + (r.requests.Done || 0)}</td></tr>`,
      `<tr><td>طلبات مرفوضة</td><td>${r.requests.Rejected || 0}</td></tr>`,
      `<tr><td>مطالبات مالية مصروفة</td><td>${r.claims.filter(c => c.status === 'Paid').length} — ${money(claimsPaid)}</td></tr>`,
      `<tr><td>مطالبات بانتظار الصرف</td><td>${money(F.sum(r.claims.filter(c => c.status === 'Approved'), c => c.amount))}</td></tr>`
    ])}
    <h4 class="office-group">السلف القائمة</h4>
    ${table(['الموظف', 'المبلغ', 'المتبقي'], r.advances.map(a => `<tr><td>${esc(employeeName(a.employeeId))}</td><td>${money(a.amount)}</td><td><b>${money(a.remaining)}</b></td></tr>`), 'لا توجد سلف قائمة')}`;
}

let officeChart = null;
async function drawAnnualChart() {
  const canvas = $('office-chart');
  if (!canvas) return;
  try { await ctx.loadScript(ctx.LIBS.chart); } catch (e) { /* */ }
  if (typeof Chart === 'undefined' || !document.body.contains(canvas)) return;
  const r = annualReport(UI.repYear || today().slice(0, 4));
  if (officeChart) officeChart.destroy();
  officeChart = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: r.months.map(m => F.monthLabel(m.month).split(' ')[0]),
      datasets: [
        { label: 'إيرادات', data: r.months.map(m => m.income), backgroundColor: '#16a34a', borderRadius: 4 },
        { label: 'مصروفات', data: r.months.map(m => m.expense), backgroundColor: '#dc2626', borderRadius: 4 }
      ]
    },
    options: { responsive: true, maintainAspectRatio: false, animation: false, plugins: { legend: { position: 'bottom' } } }
  });
}

/* ================= النماذج ================= */

/**
 * نافذة نموذج عامة.
 * fields: [{ id, label, type: text|number|date|month|select|textarea|checkbox|info, options, value, required, min, step, help }]
 */
export function openForm({ title, fields, submitLabel = 'حفظ', onSubmit, danger }) {
  const body = $('office-modal-body');
  body.innerHTML = `<h3 style="margin-top:0;">${title}</h3>
    <form id="office-form" novalidate>
      ${fields.map(f => fieldHTML(f)).join('')}
      <div class="btn-row" style="margin-top:15px;">
        <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${submitLabel}</button>
      </div>
      <p id="office-form-error" class="hidden" style="color:var(--danger); font-weight:800;"></p>
    </form>`;
  const form = $('office-form');
  const sync = () => fields.forEach(f => {
    if (!f.showIf) return;
    const wrap = form.querySelector(`[data-field-wrap="${f.id}"]`);
    if (wrap) wrap.classList.toggle('hidden', !f.showIf(readForm(fields)));
  });
  form.addEventListener('change', sync);
  sync();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = readForm(fields);
    const err = $('office-form-error');
    const missing = fields.find(f => f.required && (!f.showIf || f.showIf(values)) && (values[f.id] === '' || values[f.id] == null || (f.type === 'number' && !(values[f.id] > 0 || (f.min === 0 && values[f.id] === 0)))));
    if (missing) { err.textContent = `يرجى إدخال: ${missing.label}`; err.classList.remove('hidden'); return; }
    err.classList.add('hidden');
    ctx.showLoader(true);
    try {
      const msg = await onSubmit(values);
      ctx.closeModal('office-modal');
      if (msg !== false) afterSave(msg);
    } catch (ex) {
      err.textContent = ex.message || 'حدث خطأ';
      err.classList.remove('hidden');
    }
    ctx.showLoader(false);
  });
  ctx.openModal('office-modal');
}

function fieldHTML(f) {
  const id = `of-f-${f.id}`;
  const val = f.value ?? '';
  let input;
  if (f.type === 'info') return `<div class="muted-note" data-field-wrap="${f.id}" style="margin-bottom:12px;">${f.html}</div>`;
  if (f.type === 'select') input = `<select id="${id}" class="input-field">${options(f.options, val)}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${id}" class="input-field" rows="${f.rows || 3}">${esc(val)}</textarea>`;
  else if (f.type === 'checkbox') return `<label class="inline-check" data-field-wrap="${f.id}" style="margin-bottom:12px;"><input type="checkbox" id="${id}" ${val ? 'checked' : ''}> ${f.label}</label>`;
  else input = `<input id="${id}" type="${f.type || 'text'}" class="input-field" value="${esc(val)}" ${f.min != null ? `min="${f.min}"` : ''} ${f.type === 'number' ? `step="${f.step || '0.01'}" inputmode="decimal"` : ''} ${f.dir ? `dir="${f.dir}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.suggest && f.suggest.length ? `list="${id}-dl" autocomplete="off"` : ''}>`
    + (f.suggest && f.suggest.length ? `<datalist id="${id}-dl">${f.suggest.map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>` : '');
  if (f.type === 'textarea' && f.placeholder) input = input.replace('<textarea ', `<textarea placeholder="${esc(f.placeholder)}" `);
  return `<div class="input-group" data-field-wrap="${f.id}"><label for="${id}">${f.label}${f.required ? ' *' : ''}</label>${input}${f.help ? `<small class="muted-note">${f.help}</small>` : ''}</div>`;
}

function readForm(fields) {
  const out = {};
  fields.forEach(f => {
    const el = document.getElementById(`of-f-${f.id}`);
    if (!el) return;
    if (f.type === 'checkbox') out[f.id] = el.checked;
    else if (f.type === 'number') out[f.id] = el.value === '' ? '' : F.round2(el.value);
    else out[f.id] = el.value.trim();
  });
  return out;
}

function afterSave(res) {
  if (res && res.result === 'local') ctx.toast('تم الحفظ على الجهاز وسيُرفع تلقائياً عند توفر الإنترنت', 'warning');
  else ctx.toast((res && res.message) || 'تم الحفظ بنجاح', 'success');
}

async function run(ops, message, label) {
  const r = await DB.officeBatch(me, ops, label);
  return Object.assign(r, { message });
}

const employeeOptions = () => [['', 'اختر الموظف...'], ...S.employees.filter(e => e.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')).map(e => [e._id, e.name])];

/* ================= الطباعة ================= */

function printDoc(title, inner) {
  const area = $('print-area');
  const s = S.settings || {};
  area.innerHTML = `<div class="print-doc">
    <div class="print-head">
      <img src="logo.jpg" alt="" onerror="this.remove()">
      <div><h2>جمعية مصر بكرة للتنمية</h2><small>مشهرة برقم 5198 لسنة 2013 - وزارة التضامن الاجتماعي</small></div>
      <div class="print-date">${esc(ctx.fmtDate(today()))}</div>
    </div>
    <h3 class="print-title">${title}</h3>
    ${inner}
    <div class="print-signs">
      <div><b>المسؤول المالي</b><span>${esc(s.financeOfficer || '')}</span></div>
      <div><b>يعتمد، رئيس مجلس الإدارة</b><span>${esc(s.chairman || '')}</span></div>
    </div>
  </div>`;
  document.body.classList.add('printing-area');
  window.print();
  setTimeout(() => document.body.classList.remove('printing-area'), 500);
}

/** المدرسون الذين سُجّل لهم غياب في شهر الكشف (من كشوف الحضور، بعد استبعاد الإجازات المعتمدة) */
function absenceLines(data) {
  return data.lines.map((l, i) => Object.assign({ idx: i }, l)).filter(l => l.absence && l.absence.days > 0);
}

const shortDay = (d) => new Date(d + 'T00:00:00').toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'long' });

function absenceAlertHTML(data) {
  const list = absenceLines(data);
  if (!list.length) return '';
  const row = (l) => {
    const a = l.absence;
    const state = a.applied === 'auto' ? '<span class="pa-state ok"><i class="fas fa-check"></i> مخصوم في الكشف</span>'
      : a.applied === 'manual' ? `<span class="pa-state ok"><i class="fas fa-check"></i> خُصم ${money(a.manualAmount)} ببند «غياب»</span>`
        : btn('of-apply-absence', 'خصم', 'fa-minus-circle', 'btn-danger pa-btn', `data-idx="${l.idx}"`);
    return `<li><div><b>${esc(l.name)}</b>: غاب <b>${a.days}</b> ${a.days === 1 ? 'يوم' : a.days === 2 ? 'يومين' : a.days <= 10 ? 'أيام' : 'يوماً'} ويستحق خصم <b>${money(a.amount)}</b>
      <small class="text-muted">(أجر اليوم ${money(l.dailyRate)})</small>
      ${a.dates.length ? `<div class="pa-dates">${a.dates.map(d => `<span>${esc(shortDay(d))}</span>`).join('')}</div>` : ''}</div>${state}</li>`;
  };
  const pending = list.filter(l => !l.absence.applied).length;
  return `<div class="payroll-alert" role="alert">
    <div class="pa-title"><i class="fas fa-triangle-exclamation"></i> تنبيه غياب — ${list.length} ${list.length === 1 ? 'موظف' : list.length <= 10 ? 'موظفين' : 'موظفاً'}${pending ? ` (${pending} بدون خصم)` : ''}</div>
    <ul>${list.map(row).join('')}</ul>
    <small class="text-muted">الغياب = أيام سُجّل فيها حضور بالجمعية ولم يُسجَّل فيها المدرس ولا إجازة معتمدة له. الخصم = أجر اليوم × الأيام. لخصمه تلقائياً كل شهر فعّل «خصم أيام الغياب» في بيانات الموظف.</small>
  </div>`;
}

function slipHTML(l, month) {
  const earn = l.items.filter(i => i.kind === 'earning'), ded = l.items.filter(i => i.kind === 'deduction');
  const rows = Math.max(earn.length, ded.length);
  let body = '';
  for (let i = 0; i < rows; i++) {
    body += `<tr><td>${esc(earn[i] ? earn[i].label : '')}</td><td>${earn[i] ? money(earn[i].amount) : ''}</td>
      <td>${esc(ded[i] ? ded[i].label : '')}</td><td>${ded[i] ? money(ded[i].amount) : ''}</td></tr>`;
  }
  return `<div class="slip">
    <div class="slip-head"><div><b>الاسم:</b> ${esc(l.name)}</div><div><b>الوظيفة:</b> ${esc(l.jobTitle || '-')}</div><div><b>الشهر:</b> ${esc(F.monthLabel(month))}</div></div>
    <table class="report-table"><thead><tr><th colspan="2">المستحقات</th><th colspan="2">الاستقطاعات</th></tr></thead><tbody>${body}
      <tr style="font-weight:900;"><td>الإجمالي</td><td>${money(l.gross)}</td><td>الإجمالي</td><td>${money(l.deductions)}</td></tr></tbody></table>
    <p class="slip-net">صافي المستحق: ${money(l.net)}<br><small>${esc(F.amountInWords(l.net))}</small></p>
    <div class="print-signs"><div><b>توقيع المستلم</b><span></span></div></div>
  </div>`;
}

/* ================= الإجراءات ================= */

const ACTIONS = {
  'of-home': () => { if (UI.panel === 'documents' || UI.panel === 'shared-doc') leaveDocuments(); UI.panel = 'home'; lastPanel = null; renderOffice(); window.scrollTo({ top: 0 }); },
  'of-open': (el) => { UI.panel = el.dataset.panel; lastPanel = null; renderPanel(); window.scrollTo({ top: 0 }); },

  /* ----- الموظف ----- */
  'of-new-request': () => openForm({
    title: 'طلب إداري جديد',
    fields: [
      { id: 'type', label: 'نوع الطلب', type: 'select', options: F.REQUEST_TYPES, value: 'سلفة', required: true },
      { id: 'title', label: 'عنوان مختصر', type: 'text' },
      { id: 'details', label: 'التفاصيل', type: 'textarea' },
      { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', min: 0, showIf: v => ['سلفة', 'طلب شراء', 'صيانة', 'عهدة'].includes(v.type), required: true },
      { id: 'installments', label: 'عدد الأقساط', type: 'number', step: '1', value: 1, min: 1, showIf: v => v.type === 'سلفة' },
      { id: 'date', label: 'التاريخ', type: 'date', value: today(), required: true }
    ],
    submitLabel: 'إرسال الطلب',
    onSubmit: (v) => run([{ op: 'add', col: 'requests', data: {
      type: v.type, title: v.title, details: v.details, date: v.date,
      amount: ['سلفة', 'طلب شراء', 'صيانة', 'عهدة'].includes(v.type) ? (+v.amount || 0) : 0,
      installments: v.type === 'سلفة' ? Math.max(1, parseInt(v.installments, 10) || 1) : 0,
      requesterUid: me.uid, requesterName: me.name, status: 'Pending'
    } }], 'تم إرسال الطلب للإدارة', 'newRequest')
  }),
  'of-new-claim': () => claimForm(me.uid, me.name),
  'of-new-claim-for': () => {
    const users = ctx.getUsers().filter(u => u.active !== false);
    openForm({
      title: 'تسجيل مطالبة باسم موظف',
      fields: [{ id: 'uid', label: 'الموظف', type: 'select', options: users.map(u => [u.uid, u.name]), required: true }],
      submitLabel: 'متابعة',
      onSubmit: async (v) => { const u = users.find(x => x.uid === v.uid); setTimeout(() => claimForm(u.uid, u.name), 50); return false; }
    });
  },
  'of-cancel-mine': async (el) => {
    if (!confirm('إلغاء هذا الطلب؟')) return;
    try { afterSave(await run([{ op: 'update', col: el.dataset.col, id: el.dataset.id, data: { status: 'Cancelled' } }], 'تم الإلغاء')); }
    catch (e) { ctx.toast(e.message, 'error'); }
  },
  'of-print-slip': (el) => {
    const p = S.payslips.find(x => x._id === el.dataset.id);
    if (p) printDoc(`قسيمة مرتب شهر ${F.monthLabel(p.month)}`, slipHTML(p, p.month));
  },
  'of-print-request': (el) => {
    const r = S.requests.find(x => x._id === el.dataset.id);
    if (!r) return;
    printDoc(`نموذج ${esc(r.type)}`, `<table class="report-table print-kv">
      <tr><th>مقدم الطلب</th><td>${esc(r.requesterName)}</td></tr><tr><th>التاريخ</th><td>${esc(ctx.fmtDate(r.date))}</td></tr>
      <tr><th>نوع الطلب</th><td>${esc(r.type)}</td></tr><tr><th>العنوان</th><td>${esc(r.title || '-')}</td></tr>
      <tr><th>التفاصيل</th><td>${esc(r.details || '-')}</td></tr>
      ${r.amount ? `<tr><th>المبلغ</th><td>${money(r.amount)}<br><small>${esc(F.amountInWords(r.amount))}</small></td></tr>` : ''}
      ${r.installments ? `<tr><th>الأقساط</th><td>${esc(r.installments)}</td></tr>` : ''}
      <tr><th>الحالة</th><td>${esc(F.STATUS_LABELS[r.status] || r.status)}${r.decidedByName ? ` — ${esc(r.decidedByName)}` : ''}${r.decisionNote ? `<br>${esc(r.decisionNote)}` : ''}</td></tr>
    </table><div class="print-signs"><div><b>توقيع مقدم الطلب</b><span></span></div></div>`);
  },

  /* ----- الطلبات ----- */
  'of-approve-request': (el) => {
    const r = S.requests.find(x => x._id === el.dataset.id);
    if (!r) return;
    if (r.type !== 'سلفة') {
      return openForm({
        title: `اعتماد: ${esc(r.type)}`, submitLabel: 'اعتماد',
        fields: [{ id: 'note', label: 'ملاحظة (اختياري)', type: 'textarea' }],
        onSubmit: (v) => run([{ op: 'update', col: 'requests', id: r._id, data: decision('Approved', v.note) }], 'تم اعتماد الطلب')
      });
    }
    const emp = employeeOf(r.requesterUid);
    if (!emp) return ctx.toast(`لا يوجد ملف موظف مرتبط بحساب ${r.requesterName}. أضفه من "شؤون الموظفين" أولاً.`, 'warning');
    openForm({
      title: `اعتماد سلفة ${esc(r.requesterName)}`, submitLabel: 'اعتماد وصرف السلفة',
      fields: [
        { id: 'amount', label: 'المبلغ المعتمد', type: 'number', value: r.amount, required: true },
        { id: 'installments', label: 'عدد الأقساط', type: 'number', step: '1', value: r.installments || 1, required: true },
        { id: 'startMonth', label: 'يبدأ الخصم من شهر', type: 'month', value: F.addMonths(thisMonth(), 1), required: true },
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: F.PAYMENT_METHODS, value: emp.paymentMethod || 'نقدي' },
        { id: 'note', label: 'ملاحظة', type: 'textarea' }
      ],
      onSubmit: (v) => {
        const advId = DB.newId('advances');
        return run([
          { op: 'update', col: 'requests', id: r._id, data: Object.assign(decision('Approved', v.note), { amount: v.amount, installments: parseInt(v.installments, 10) || 1, advanceId: advId }) },
          { op: 'add', col: 'advances', id: advId, data: { employeeId: emp._id, employeeUid: emp.uid || '', name: emp.name, amount: v.amount, installments: parseInt(v.installments, 10) || 1, startMonth: v.startMonth, status: 'Active', requestId: r._id, date: today() } },
          { op: 'add', col: 'transactions', data: { date: today(), type: 'expense', category: 'سلف', amount: v.amount, party: emp.name, method: v.method, description: `سلفة على ${v.installments} أقساط`, source: { kind: 'advance', id: advId } } }
        ], 'تم اعتماد السلفة وتسجيلها في الخزينة', 'approveAdvance');
      }
    });
  },
  'of-done-request': async (el) => {
    try { afterSave(await run([{ op: 'update', col: 'requests', id: el.dataset.id, data: { status: 'Done', doneAt: today() } }], 'تم تسجيل التنفيذ')); }
    catch (e) { ctx.toast(e.message, 'error'); }
  },
  'of-reject': (el) => openForm({
    title: 'رفض', submitLabel: 'تأكيد الرفض', danger: true,
    fields: [{ id: 'note', label: 'سبب الرفض', type: 'textarea', required: true }],
    onSubmit: (v) => run([{ op: 'update', col: el.dataset.col, id: el.dataset.id, data: decision('Rejected', v.note) }], 'تم الرفض')
  }),
  'of-export-requests': () => ctx.downloadCSV(`الطلبات_${today()}.csv`, ['التاريخ', 'مقدم الطلب', 'النوع', 'العنوان', 'التفاصيل', 'المبلغ', 'الحالة', 'ملاحظة القرار'],
    S.requests.sort(byNewest).map(r => [r.date, r.requesterName, r.type, r.title, r.details, r.amount || '', F.STATUS_LABELS[r.status] || r.status, r.decisionNote || ''])),

  /* ----- المطالبات ----- */
  'of-approve-claim': (el) => openForm({
    title: 'اعتماد المطالبة', submitLabel: 'اعتماد',
    fields: [{ id: 'amount', label: 'المبلغ المعتمد', type: 'number', value: (S.claims.find(c => c._id === el.dataset.id) || {}).amount, required: true },
      { id: 'note', label: 'ملاحظة', type: 'textarea' }],
    onSubmit: (v) => run([{ op: 'update', col: 'claims', id: el.dataset.id, data: Object.assign(decision('Approved', v.note), { amount: v.amount }) }], 'تم اعتماد المطالبة')
  }),
  'of-pay-claim': (el) => {
    const c = S.claims.find(x => x._id === el.dataset.id);
    if (!c) return;
    openForm({
      title: `صرف مطالبة ${esc(c.requesterName)} — ${money(c.amount)}`, submitLabel: 'تأكيد الصرف',
      fields: [
        { id: 'date', label: 'تاريخ الصرف', type: 'date', value: today(), required: true },
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: F.PAYMENT_METHODS, value: 'نقدي' },
        { id: 'reference', label: 'رقم الإيصال / المرجع', type: 'text' }
      ],
      onSubmit: (v) => {
        const txId = DB.newId('transactions');
        return run([
          { op: 'update', col: 'claims', id: c._id, data: { status: 'Paid', paidDate: v.date, transactionId: txId, paidByName: me.name } },
          { op: 'add', col: 'transactions', id: txId, data: { date: v.date, type: 'expense', category: 'مطالبات', amount: F.round2(c.amount), party: c.requesterName, method: v.method, reference: v.reference, description: `${c.category}: ${c.description || ''}`, source: { kind: 'claim', id: c._id } } }
        ], 'تم الصرف وتسجيله في الخزينة', 'payClaim');
      }
    });
  },
  'of-print-voucher': (el) => {
    const c = S.claims.find(x => x._id === el.dataset.id);
    if (!c) return;
    printDoc('إذن صرف نقدية', `<table class="report-table print-kv">
      <tr><th>صرف للسيد/ة</th><td>${esc(c.requesterName)}</td></tr>
      <tr><th>مبلغ وقدره</th><td>${money(c.amount)}<br><small>${esc(F.amountInWords(c.amount))}</small></td></tr>
      <tr><th>وذلك قيمة</th><td>${esc(c.category)} — ${esc(c.description || '')}</td></tr>
      <tr><th>تاريخ المطالبة</th><td>${esc(ctx.fmtDate(c.date))}</td></tr>
      <tr><th>تاريخ الصرف</th><td>${esc(ctx.fmtDate(c.paidDate))}</td></tr>
    </table><div class="print-signs"><div><b>توقيع المستلم</b><span></span></div></div>`);
  },
  'of-export-claims': () => ctx.downloadCSV(`المطالبات_${today()}.csv`, ['التاريخ', 'الموظف', 'البند', 'الوصف', 'المبلغ', 'الحالة', 'تاريخ الصرف'],
    S.claims.sort(byNewest).map(c => [c.date, c.requesterName, c.category, c.description, c.amount, F.STATUS_LABELS[c.status] || c.status, c.paidDate || ''])),

  /* ----- الموظفون ----- */
  'of-new-employee': () => employeeForm(null),
  'of-edit-employee': (el) => employeeForm(S.employees.find(e => e._id === el.dataset.id)),
  'of-import-users': async () => {
    const linked = new Set(S.employees.map(e => e.uid).filter(Boolean));
    const users = ctx.getUsers().filter(u => !linked.has(u.uid) && u.active !== false);
    if (!users.length) return ctx.toast('كل المستخدمين لديهم ملفات موظفين بالفعل');
    if (!confirm(`إنشاء ملفات موظفين لـ ${users.length} مستخدم؟ (يمكنك بعدها تعديل الرواتب)`)) return;
    try {
      afterSave(await run(users.map(u => ({ op: 'add', col: 'employees', data: { name: u.name, uid: u.uid, jobTitle: u.role === 'Admin' ? 'مدير' : 'مدرس', baseSalary: 0, allowances: 0, insurance: 0, active: true, paymentMethod: 'نقدي', deductAbsence: false } })), `تمت إضافة ${users.length} موظف`));
    } catch (e) { ctx.toast(e.message, 'error'); }
  },

  /* ----- الخصومات والمكافآت ----- */
  'of-new-adjustment': () => openForm({
    title: 'خصم أو مكافأة',
    fields: [
      { id: 'employeeId', label: 'الموظف', type: 'select', options: employeeOptions(), required: true },
      { id: 'kind', label: 'النوع', type: 'select', options: [['deduction', 'خصم'], ['bonus', 'مكافأة / إضافة']], value: 'deduction' },
      { id: 'dcat', label: 'البند', type: 'select', options: F.DEDUCTION_CATEGORIES, showIf: v => v.kind === 'deduction' },
      { id: 'bcat', label: 'البند', type: 'select', options: F.BONUS_CATEGORIES, showIf: v => v.kind === 'bonus' },
      { id: 'amount', label: 'المبلغ', type: 'number', required: true },
      { id: 'month', label: 'يُحتسب في شهر', type: 'month', value: UI.adjMonth || thisMonth(), required: true },
      { id: 'reason', label: 'السبب / البيان', type: 'text' }
    ],
    onSubmit: (v) => {
      const emp = S.employees.find(e => e._id === v.employeeId);
      if (payrollLocked(v.month) && !confirm(`كشف ${F.monthLabel(v.month)} معتمد بالفعل. سيُحفظ البند لكنه لن يظهر في الكشف إلا بعد إعادة فتحه. متابعة؟`)) return false;
      return run([{ op: 'add', col: 'adjustments', data: { employeeId: emp._id, employeeUid: emp.uid || '', name: emp.name, kind: v.kind, category: v.kind === 'bonus' ? v.bcat : v.dcat, amount: v.amount, month: v.month, reason: v.reason } }], 'تم الحفظ');
    }
  }),

  /* ----- السلف ----- */
  'of-new-advance': () => openForm({
    title: 'تسجيل سلفة',
    fields: [
      { id: 'employeeId', label: 'الموظف', type: 'select', options: employeeOptions(), required: true },
      { id: 'amount', label: 'المبلغ', type: 'number', required: true },
      { id: 'installments', label: 'عدد الأقساط الشهرية', type: 'number', step: '1', value: 1, required: true },
      { id: 'startMonth', label: 'يبدأ الخصم من شهر', type: 'month', value: F.addMonths(thisMonth(), 1), required: true },
      { id: 'withTx', label: 'تسجيل المبلغ كمصروف في الخزينة الآن', type: 'checkbox', value: true },
      { id: 'method', label: 'طريقة الصرف', type: 'select', options: F.PAYMENT_METHODS, showIf: v => v.withTx }
    ],
    onSubmit: (v) => {
      const emp = S.employees.find(e => e._id === v.employeeId);
      const advId = DB.newId('advances');
      const ops = [{ op: 'add', col: 'advances', id: advId, data: { employeeId: emp._id, employeeUid: emp.uid || '', name: emp.name, amount: v.amount, installments: parseInt(v.installments, 10) || 1, startMonth: v.startMonth, status: 'Active', date: today() } }];
      if (v.withTx) ops.push({ op: 'add', col: 'transactions', data: { date: today(), type: 'expense', category: 'سلف', amount: v.amount, party: emp.name, method: v.method, description: `سلفة على ${v.installments} أقساط`, source: { kind: 'advance', id: advId } } });
      return run(ops, 'تم تسجيل السلفة');
    }
  }),
  'of-cancel-advance': async (el) => {
    if (!confirm('إلغاء السلفة؟ لن تُخصم أقساطها من المرتبات القادمة. (حركة الخزينة إن وُجدت تبقى كما هي)')) return;
    try { afterSave(await run([{ op: 'update', col: 'advances', id: el.dataset.id, data: { status: 'Cancelled' } }], 'تم الإلغاء')); }
    catch (e) { ctx.toast(e.message, 'error'); }
  },

  /* ----- المرتبات ----- */
  'of-view-line': (el) => {
    const data = currentPayrollData();
    const l = data.lines[+el.dataset.idx];
    if (!l) return;
    $('office-modal-body').innerHTML = `<h3 style="margin-top:0;">${esc(l.name)} — ${esc(F.monthLabel(data.month))}</h3>${slipHTML(l, data.month)}
      <button class="btn btn-outline" data-action="of-print-line" data-idx="${el.dataset.idx}"><i class="fas fa-print"></i> طباعة القسيمة</button>`;
    ctx.openModal('office-modal');
  },
  'of-print-line': (el) => {
    const data = currentPayrollData();
    const l = data.lines[+el.dataset.idx];
    if (l) printDoc(`قسيمة مرتب شهر ${F.monthLabel(data.month)}`, slipHTML(l, data.month));
  },
  'of-apply-absence': (el) => {
    const month = UI.payMonth || thisMonth();
    if (payrollLocked(month)) return ctx.toast('الكشف معتمد بالفعل. أعد فتحه أولاً.', 'warning');
    const l = computeMonthPayroll(month).lines[+el.dataset.idx];
    if (!l || !l.absence || !l.absence.days) return;
    const a = l.absence;
    if (!confirm(`خصم غياب ${l.name}: ${a.days} يوم × ${moneyText(l.dailyRate)} = ${moneyText(a.amount)} من مرتب ${F.monthLabel(month)}؟`)) return;
    run([{ op: 'add', col: 'adjustments', data: { employeeId: l.employeeId, employeeUid: l.employeeUid || '', name: l.name, kind: 'deduction', category: 'غياب', amount: a.amount, month,
      reason: `${a.days} يوم: ${a.dates.map(shortDay).join('، ')}` } }], 'تمت إضافة خصم الغياب').then(afterSave).catch(e => ctx.toast(e.message, 'error'));
  },
  'of-approve-payroll': async () => {
    const month = UI.payMonth || thisMonth();
    const data = computeMonthPayroll(month);
    if (!data.lines.length) return ctx.toast('لا يوجد موظفون في الكشف', 'warning');
    const unapplied = absenceLines(data).filter(l => !l.absence.applied);
    const pendingCi = (ctx.getCheckins ? ctx.getCheckins() : []).filter(c => c.status === 'Pending' && String(c.date).startsWith(month));
    if (pendingCi.length && !confirm(`يوجد ${pendingCi.length} طلب حضور معلّق في ${F.monthLabel(month)} (${[...new Set(pendingCi.map(c => c.name))].join('، ')}).\nيُفضّل الموافقة عليها أو رفضها أولاً من الإدارية ← حضور المدرسين، لأنها لا تُحسب حضوراً ولا غياباً حتى يُبت فيها. متابعة الاعتماد؟`)) return;
    if (unapplied.length && !confirm(`تنبيه غياب:\n${unapplied.map(l => `• ${l.name}: غاب ${l.absence.days} يوم ويستحق خصم ${moneyText(l.absence.amount)}`).join('\n')}\n\nهذه الخصومات غير مطبقة في الكشف (اضغط «خصم» بجانب كل موظف لتطبيقها). اعتماد الكشف بدونها؟`)) return;
    if (!navigator.onLine && !confirm('أنت غير متصل. سيُعتمد الكشف على الجهاز ويُرفع لاحقاً. تأكد أن بيانات الغياب محدثة. متابعة؟')) return;
    if (!confirm(`اعتماد كشف مرتبات ${F.monthLabel(month)}؟\nعدد الموظفين: ${data.totals.employees}\nصافي الإجمالي: ${moneyText(data.totals.net)}`)) return;
    const ops = [{ op: 'set', col: 'payrolls', id: month, data: { month, status: 'approved', lines: data.lines, totals: data.totals, approvedByName: me.name, approvedDate: today() } }];
    data.lines.forEach(l => ops.push({ op: 'set', col: 'payslips', id: `${month}_${l.employeeId}`, data: Object.assign({}, l, { month, status: 'approved' }) }));
    ctx.showLoader(true);
    try { afterSave(await run(ops, 'تم اعتماد الكشف وإصدار القسائم', 'approvePayroll')); } catch (e) { ctx.toast(e.message, 'error'); }
    ctx.showLoader(false);
  },
  'of-reopen-payroll': async () => {
    const month = UI.payMonth || thisMonth();
    const p = S.payrolls.find(x => x.month === month);
    if (!p || p.status === 'paid') return;
    if (!confirm('إعادة فتح الكشف؟ سيتم حذف القسائم الصادرة ويمكنك تعديل البيانات ثم الاعتماد من جديد.')) return;
    const ops = [{ op: 'delete', col: 'payrolls', id: month }];
    p.lines.forEach(l => ops.push({ op: 'delete', col: 'payslips', id: `${month}_${l.employeeId}` }));
    try { afterSave(await run(ops, 'تمت إعادة فتح الكشف')); } catch (e) { ctx.toast(e.message, 'error'); }
  },
  'of-pay-payroll': () => {
    const month = UI.payMonth || thisMonth();
    const p = S.payrolls.find(x => x.month === month);
    if (!p) return;
    openForm({
      title: `صرف مرتبات ${F.monthLabel(month)} — ${money(p.totals.net)}`, submitLabel: 'تأكيد الصرف',
      fields: [
        { id: 'date', label: 'تاريخ الصرف', type: 'date', value: today(), required: true },
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: F.PAYMENT_METHODS, value: 'نقدي' },
        { id: 'reference', label: 'المرجع', type: 'text' }
      ],
      onSubmit: (v) => {
        const txId = DB.newId('transactions');
        const ops = [
          { op: 'update', col: 'payrolls', id: month, data: { status: 'paid', paidDate: v.date, paidAt: v.date, transactionId: txId } },
          { op: 'add', col: 'transactions', id: txId, data: { date: v.date, type: 'expense', category: 'مرتبات', amount: F.round2(p.totals.net), party: `${p.totals.employees} موظف`, method: v.method, reference: v.reference, description: `مرتبات شهر ${F.monthLabel(month)}`, source: { kind: 'payroll', id: month } } }
        ];
        p.lines.forEach(l => ops.push({ op: 'update', col: 'payslips', id: `${month}_${l.employeeId}`, data: { status: 'paid' } }));
        return run(ops, 'تم تسجيل صرف المرتبات في الخزينة', 'payPayroll');
      }
    });
  },
  'of-print-payroll': () => {
    const d = currentPayrollData();
    printDoc(`كشف مرتبات شهر ${F.monthLabel(d.month)}`, `<table class="report-table">
      <thead><tr><th>م</th><th>الاسم</th><th>الوظيفة</th><th>الإجمالي</th><th>الخصومات</th><th>الصافي</th><th>التوقيع</th></tr></thead>
      <tbody>${d.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td>${esc(l.jobTitle)}</td><td>${money(l.gross)}</td><td>${money(l.deductions)}</td><td><b>${money(l.net)}</b></td><td style="width:18%"></td></tr>`).join('')}
      <tr style="font-weight:900;"><td colspan="3">الإجمالي</td><td>${money(d.totals.gross)}</td><td>${money(d.totals.deductions)}</td><td>${money(d.totals.net)}</td><td></td></tr></tbody></table>
      <p><b>صافي الإجمالي:</b> ${esc(F.amountInWords(d.totals.net))}</p>`);
  },
  'of-export-payroll': () => {
    const d = currentPayrollData();
    ctx.downloadCSV(`مرتبات_${d.month}.csv`, ['الاسم', 'الوظيفة', 'الأساسي', 'أيام الغياب', 'إجازة بدون أجر', 'الإجمالي', 'الخصومات', 'الصافي', 'التفاصيل'],
      d.lines.map(l => [l.name, l.jobTitle, l.baseSalary, l.absentDays, l.unpaidLeaveDays, l.gross, l.deductions, l.net, l.items.map(i => `${i.kind === 'earning' ? '+' : '-'}${i.label}: ${i.amount}`).join(' | ')]));
  },

  /* ----- الخزينة ----- */
  'of-new-tx': (el) => txForm(null, el.dataset.type),
  'of-edit-tx': (el) => { const t = S.transactions.find(x => x._id === el.dataset.id); if (t) txForm(t, t.type); },
  'of-print-receipt': (el) => {
    const t = S.transactions.find(x => x._id === el.dataset.id);
    if (!t) return;
    printDoc(t.type === 'income' ? 'إيصال استلام نقدية' : 'إذن صرف نقدية', `<table class="report-table print-kv">
      <tr><th>${t.type === 'income' ? 'استلمنا من' : 'صرف إلى'}</th><td>${esc(t.party || '-')}</td></tr>
      <tr><th>مبلغ وقدره</th><td>${money(t.amount)}<br><small>${esc(F.amountInWords(t.amount))}</small></td></tr>
      <tr><th>البند</th><td>${esc(t.category)}</td></tr><tr><th>البيان</th><td>${esc(t.description || '-')}</td></tr>
      <tr><th>التاريخ</th><td>${esc(ctx.fmtDate(t.date))}</td></tr><tr><th>طريقة الدفع</th><td>${esc(t.method || '-')} ${t.reference ? '— ' + esc(t.reference) : ''}</td></tr>
    </table><div class="print-signs"><div><b>${t.type === 'income' ? 'المستلم (أمين الخزينة)' : 'توقيع المستلم'}</b><span></span></div></div>`);
  },
  'of-print-statement': () => {
    const st = statement();
    printDoc(`كشف حساب الخزينة من ${ctx.fmtDate(UI.txStart || thisMonth() + '-01')} إلى ${ctx.fmtDate(UI.txEnd || F.monthRange(thisMonth()).end)}`, `
      <table class="report-table"><thead><tr><th>التاريخ</th><th>البيان</th><th>وارد</th><th>منصرف</th><th>الرصيد</th></tr></thead><tbody>
      <tr><td colspan="4"><b>رصيد أول المدة</b></td><td><b>${money(st.opening)}</b></td></tr>
      ${st.rows.map(t => `<tr><td>${esc(ctx.fmtDate(t.date))}</td><td>${esc(t.category)} ${t.party ? '— ' + esc(t.party) : ''} ${t.description ? '— ' + esc(t.description) : ''}</td><td>${t.type === 'income' ? money(t.amount) : ''}</td><td>${t.type === 'expense' ? money(t.amount) : ''}</td><td>${money(t.balance)}</td></tr>`).join('')}
      <tr style="font-weight:900;"><td colspan="2">الإجمالي / رصيد آخر المدة</td><td>${money(st.income)}</td><td>${money(st.expense)}</td><td>${money(st.closing)}</td></tr></tbody></table>`);
  },
  'of-export-tx': () => {
    const st = statement();
    ctx.downloadCSV(`الخزينة_${UI.txStart || ''}_${UI.txEnd || ''}.csv`, ['التاريخ', 'النوع', 'البند', 'الجهة', 'البيان', 'طريقة الدفع', 'المرجع', 'وارد', 'منصرف', 'الرصيد'],
      st.rows.map(t => [t.date, t.type === 'income' ? 'إيراد' : 'مصروف', t.category, t.party, t.description, t.method, t.reference, t.type === 'income' ? t.amount : '', t.type === 'expense' ? t.amount : '', t.balance]));
  },

  /* ----- الصادر والوارد ----- */
  'of-new-cor': (el) => corForm(null, el.dataset.dir),
  'of-edit-cor': (el) => { const c = S.correspondence.find(x => x._id === el.dataset.id); if (c) corForm(c, c.direction); },
  'of-print-cor': () => printDoc('سجل الصادر والوارد', `<table class="report-table"><thead><tr><th>النوع</th><th>رقم القيد</th><th>التاريخ</th><th>الجهة</th><th>الموضوع</th><th>المرجع</th><th>المتابعة</th></tr></thead><tbody>
    ${correspondenceList().map(c => `<tr><td>${c.direction === 'in' ? 'وارد' : 'صادر'}</td><td>${esc(c.serial)}</td><td>${esc(ctx.fmtDate(c.date))}</td><td>${esc(c.party)}</td><td>${esc(c.subject)}</td><td>${esc(c.reference || '')}</td><td>${esc(c.followUp || '')}</td></tr>`).join('')}</tbody></table>`),

  /* ----- عام ----- */
  'of-delete': async (el) => {
    if (!confirm('حذف هذا السجل نهائياً؟')) return;
    try { afterSave(await run([{ op: 'delete', col: el.dataset.col, id: el.dataset.id }], 'تم الحذف')); }
    catch (e) { ctx.toast(e.message, 'error'); }
  },
  'of-print-annual': () => {
    const year = UI.repYear || today().slice(0, 4);
    const r = annualReport(year);
    printDoc(`التقرير المالي لعام ${year}`, `<div class="report-stats-grid">
      <div class="report-stat-card"><span class="rp-value" style="font-size:18px">${money(r.income)}</span><span>الإيرادات</span></div>
      <div class="report-stat-card"><span class="rp-value" style="font-size:18px">${money(r.expense)}</span><span>المصروفات</span></div>
      <div class="report-stat-card"><span class="rp-value" style="font-size:18px">${money(r.income - r.expense)}</span><span>الفائض / العجز</span></div></div>
      ${annualTablesHTML(r)}`);
  },
  'of-edit-settings': () => openForm({
    title: 'الإعدادات المالية',
    fields: [
      { id: 'openingBalance', label: 'رصيد الخزينة الافتتاحي (قبل أول حركة مسجلة)', type: 'number', value: S.settings.openingBalance || 0, min: 0 },
      { id: 'workDaysPerMonth', label: 'عدد أيام الشهر لحساب أجر اليوم', type: 'number', step: '1', value: S.settings.workDaysPerMonth || 30, required: true, help: 'أجر اليوم = الراتب الأساسي ÷ هذا الرقم (يُستخدم في خصم الغياب والإجازة بدون أجر)' },
      { id: 'financeOfficer', label: 'اسم المسؤول المالي', type: 'text', value: S.settings.financeOfficer || '' },
      { id: 'chairman', label: 'اسم رئيس مجلس الإدارة', type: 'text', value: S.settings.chairman || '' },
      { id: 'orgAddress', label: 'عنوان الجمعية', type: 'text', value: S.settings.orgAddress || '', help: 'يُطبع أسفل كل المستندات والنماذج (Word و Excel والطباعة)' },
      { id: 'orgPhone', label: 'تليفون الجمعية', type: 'text', value: S.settings.orgPhone || '' }
    ],
    onSubmit: (v) => run([{ op: 'set', col: 'meta', id: 'finance', merge: true, data: { openingBalance: +v.openingBalance || 0, workDaysPerMonth: parseInt(v.workDaysPerMonth, 10) || 30, financeOfficer: v.financeOfficer, chairman: v.chairman, orgAddress: (v.orgAddress || '').trim(), orgPhone: (v.orgPhone || '').trim() } }], 'تم حفظ الإعدادات')
  })
};

function decision(status, note) {
  return { status, decisionNote: note || '', decidedByName: me.name, decidedDate: today() };
}

function claimForm(uid, name) {
  openForm({
    title: uid === me.uid ? 'مطالبة مالية جديدة' : `مطالبة مالية باسم ${esc(name)}`,
    fields: [
      { id: 'date', label: 'تاريخ المصروف', type: 'date', value: today(), required: true },
      { id: 'category', label: 'البند', type: 'select', options: F.CLAIM_CATEGORIES, required: true },
      { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true },
      { id: 'description', label: 'الوصف (ما الذي تم صرفه ولماذا)', type: 'textarea', required: true }
    ],
    submitLabel: 'إرسال المطالبة',
    onSubmit: (v) => run([{ op: 'add', col: 'claims', data: { date: v.date, category: v.category, amount: v.amount, description: v.description, requesterUid: uid, requesterName: name, status: 'Pending' } }], 'تم إرسال المطالبة', 'newClaim')
  });
}

function employeeForm(e) {
  const users = ctx.getUsers();
  const linked = new Set(S.employees.filter(x => !e || x._id !== e._id).map(x => x.uid).filter(Boolean));
  openForm({
    title: e ? `ملف الموظف: ${esc(e.name)}` : 'موظف جديد',
    fields: [
      { id: 'name', label: 'الاسم', type: 'text', value: e ? e.name : '', required: true },
      { id: 'uid', label: 'مرتبط بحساب في التطبيق', type: 'select', options: [['', 'بدون حساب'], ...users.filter(u => !linked.has(u.uid)).map(u => [u.uid, `${u.name} (${u.username || ''})`])], value: e ? e.uid || '' : '', help: 'الربط يسمح للموظف برؤية قسائم مرتبه، ويُستخدم لحساب غيابه من سجلات الحضور' },
      { id: 'jobTitle', label: 'الوظيفة', type: 'text', value: e ? e.jobTitle || '' : '' },
      { id: 'department', label: 'القسم / البرنامج', type: 'text', value: e ? e.department || '' : '' },
      { id: 'hireDate', label: 'تاريخ التعيين', type: 'date', value: e ? e.hireDate || '' : '' },
      { id: 'nationalId', label: 'الرقم القومي', type: 'text', value: e ? e.nationalId || '' : '', dir: 'ltr' },
      { id: 'phone', label: 'الهاتف', type: 'tel', value: e ? e.phone || '' : '', dir: 'ltr' },
      { id: 'baseSalary', label: 'الراتب الأساسي الشهري', type: 'number', value: e ? e.baseSalary || 0 : 0, min: 0 },
      { id: 'allowances', label: 'بدلات ثابتة شهرية', type: 'number', value: e ? e.allowances || 0 : 0, min: 0 },
      { id: 'insurance', label: 'استقطاع تأمينات شهري', type: 'number', value: e ? e.insurance || 0 : 0, min: 0 },
      { id: 'paymentMethod', label: 'طريقة صرف المرتب', type: 'select', options: F.PAYMENT_METHODS, value: e ? e.paymentMethod || 'نقدي' : 'نقدي' },
      { id: 'account', label: 'رقم الحساب / المحفظة', type: 'text', value: e ? e.account || '' : '', dir: 'ltr' },
      { id: 'deductAbsence', label: 'خصم أيام الغياب تلقائياً من سجلات الحضور', type: 'checkbox', value: e ? !!e.deductAbsence : false },
      { id: 'active', label: 'على رأس العمل', type: 'checkbox', value: e ? e.active !== false : true },
      { id: 'notes', label: 'ملاحظات', type: 'textarea', value: e ? e.notes || '' : '' }
    ],
    onSubmit: (v) => run([e ? { op: 'update', col: 'employees', id: e._id, data: v } : { op: 'add', col: 'employees', data: v }], 'تم حفظ ملف الموظف')
  });
}

function txForm(t, type) {
  const cats = type === 'income' ? F.INCOME_CATEGORIES : F.EXPENSE_CATEGORIES;
  openForm({
    title: `${t ? 'تعديل' : 'تسجيل'} ${type === 'income' ? 'إيراد' : 'مصروف'}`,
    fields: [
      { id: 'date', label: 'التاريخ', type: 'date', value: t ? t.date : today(), required: true },
      { id: 'category', label: 'البند', type: 'select', options: cats, value: t ? t.category : cats[0], required: true },
      { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', value: t ? t.amount : '', required: true },
      { id: 'party', label: type === 'income' ? 'من (المتبرع / الجهة)' : 'إلى (المورد / المستفيد)', type: 'text', value: t ? t.party || '' : '' },
      { id: 'method', label: 'طريقة الدفع', type: 'select', options: F.PAYMENT_METHODS, value: t ? t.method : 'نقدي' },
      { id: 'reference', label: 'رقم الإيصال / الفاتورة / المرجع', type: 'text', value: t ? t.reference || '' : '' },
      { id: 'description', label: 'البيان', type: 'textarea', value: t ? t.description || '' : '' }
    ],
    onSubmit: (v) => run([t ? { op: 'update', col: 'transactions', id: t._id, data: Object.assign(v, { type }) } : { op: 'add', col: 'transactions', data: Object.assign(v, { type }) }], 'تم الحفظ في الخزينة', 'saveTx')
  });
}

function corForm(c, direction) {
  const year = (c ? c.date : today()).slice(0, 4);
  openForm({
    title: `${c ? 'تعديل' : 'تسجيل'} ${direction === 'in' ? 'وارد' : 'صادر'}`,
    fields: [
      { id: 'serial', label: 'رقم القيد', type: 'text', value: c ? c.serial : F.nextSerial(S.correspondence, direction, year), required: true, dir: 'ltr' },
      { id: 'date', label: 'التاريخ', type: 'date', value: c ? c.date : today(), required: true },
      { id: 'party', label: direction === 'in' ? 'الجهة الواردة منها' : 'الجهة المرسل إليها', type: 'text', value: c ? c.party : '', required: true },
      { id: 'subject', label: 'الموضوع', type: 'text', value: c ? c.subject : '', required: true },
      { id: 'reference', label: 'رقم الخطاب لدى الجهة', type: 'text', value: c ? c.reference || '' : '' },
      { id: 'followUp', label: 'المتابعة / الحالة', type: 'select', options: ['جديد', 'قيد المتابعة', 'تم الرد', 'تم الحفظ'], value: c ? c.followUp : 'جديد' },
      { id: 'notes', label: 'ملاحظات', type: 'textarea', value: c ? c.notes || '' : '' }
    ],
    onSubmit: (v) => run([c ? { op: 'update', col: 'correspondence', id: c._id, data: v } : { op: 'add', col: 'correspondence', data: Object.assign(v, { direction }) }], 'تم الحفظ')
  });
}
