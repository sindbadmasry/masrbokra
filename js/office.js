/* =========================================================
   الشؤون الإدارية والمالية: التنقل والاشتراكات وشؤون الموظفين
   - لكل الموظفين: طلباتي، مطالباتي المالية، مرتباتي
   - للمالية: المصروفات والوارد والتسويات والميزانية والتقارير والإعدادات في js/finance/
   كل شيء يعمل بدون إنترنت ويتزامن لحظياً.
   ========================================================= */
import * as DB from './data.js';
import { buildDashboard } from './logic.js';
import * as F from './finance.js';
import * as L from './finance/ledger.js';
import * as M from './finance/models.js';
import { OLD_CATEGORY_ITEM, PAY_TYPES, ACCOUNT_TYPES, CHEQUE_STATUS } from './finance/defaults.js';
import { createUI } from './finance/ui.js';
import { initCash } from './finance/cash.js';
import { initSettle } from './finance/settle.js';
import { initFunderClaim } from './finance/funderclaim.js';
import { initClaimLetter } from './finance/claimletter.js';
import { initCloud } from './finance/cloud.js';
import { initPeople } from './finance/people.js';
import { initBrooke } from './finance/brooke.js';
import { initReports } from './finance/reports.js';
import { initSettings } from './finance/settings.js';
import { initImport } from './finance/importui.js';
import { THEMES } from './docutil.js';
import { initDocuments, setDocuments, mountDocuments, refreshDocuments, leaveDocuments, mountShared } from './documents.js';

let ctx = null;   // أدوات مشتركة من app.js
let me = null;    // المستخدم الحالي
let unsubs = [];
let monthUnsub = null;

const S = {
  requests: [], claims: [], employees: [], adjustments: [], advances: [], payrolls: [], payslips: [],
  transactions: [], correspondence: [], leaves: [], documents: [], settings: {}, lists: {},
  accounts: [], items: [], parties: [], projects: [], receipts: [], cheques: [], settlements: [], budgets: [], tripSheets: [], brooke: [], assets: [], periods: [], monthAttendance: [], monthAttendanceKey: ''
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
/** رقم بلا عملة للجداول المزدحمة */
const plain = (n) => F.round2(n).toLocaleString('en-US', { minimumFractionDigits: F.round2(n) % 1 ? 2 : 0, maximumFractionDigits: 2 });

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
  Object.assign(core, { ctx, me: () => me });
  const ui = core.ui = createUI(core);
  const mods = [initCash(core), initSettle(core), initPeople(core), initReports(core), initSettings(core), initImport(core), initFunderClaim(core), initCloud(core), initBrooke(core), initClaimLetter(core)];
  core.brooke = mods[8];
  core.settle = mods[1];
  core.cash = mods[0];
  const models = { payroll: () => { const m = payTab() === 'drivers' ? driversModel(currentPayrollData()) : M.payrollTabModel(ui.data(), currentPayrollData(), payTab()); if (M.sheetsOf(m).length) return m; ctx.toast('لا يوجد سائقون في هذا الكشف', 'warning'); return null; }, payrollBook: () => { const m = M.payrollBook(ui.data(), currentPayrollData()); if (m.sheets.length) return m; ctx.toast('لا يوجد موظفون في الكشف', 'warning'); return null; }, claims: () => M.claimsModel(ui.data(), { status: UI.claimStatus }) };
  mods.forEach(m => { Object.assign(PANELS, m.panels); Object.assign(ACTIONS, m.actions); Object.assign(models, m.models); });
  ACTIONS['fin-xl'] = (el) => { const m = models[el.dataset.model](); if (m) ui.excel(m); };
  ACTIONS['fin-print'] = (el) => { const m = models[el.dataset.model](); if (m) ui.printModel(m); };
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
    if (el) { UI[el.dataset.ofChange] = el.type === 'checkbox' ? el.checked : el.value; UI.fMore = 1; core.refresh(true); }
    // سنة العمل اختيار لكل جهاز، وتعيد كل الشاشات إلى شهور هذه السنة
    if (e.target.matches && e.target.matches('[data-of-year]')) { core.ui.remember({ year: e.target.value }); MONTH_KEYS.forEach(k => { delete UI[k]; }); core.redraw(); }
  });
  document.addEventListener('input', (e) => {
    const el = e.target.closest('[data-of-input]');
    if (el) { UI[el.dataset.ofInput] = el.value; UI.fMore = 1; core.typing = el.dataset.ofInput; renderPanel(); core.typing = ''; }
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
    ['requests', 'claims', 'employees', 'adjustments', 'advances', 'payrolls', 'payslips', 'transactions', 'correspondence', 'leaves', 'documents',
      'accounts', 'items', 'parties', 'projects', 'receipts', 'cheques', 'settlements', 'budgets', 'tripSheets', 'brooke', 'assets', 'periods'].forEach(c => sub(c));
    unsubs.push(DB.watchFinanceSettings(s => { const u = S.settings.cloudUrl; S.settings = s || {}; schedule(); if (S.settings.cloudUrl !== u) core.cloud.work(); }, () => {}));
    unsubs.push(DB.watchOffice('attachments', core.cloud.setQueue, () => {}, 'cloud', 'wait'));
  } else {
    sub('requests', 'requesterUid');
    sub('claims', 'requesterUid');
    sub('payslips', 'employeeUid');
    sub('employees', 'uid');
    sub('adjustments', 'employeeUid');
    sub('advances', 'employeeUid');
    sub('tripSheets', 'employeeUid');
    sub('assets', 'employeeUid');
  }
  unsubs.push(DB.watchFinanceLists(l => { S.lists = l || {}; schedule(); }, () => {}));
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
  requestAnimationFrame(() => { queued = false; if (typingInside()) { waiting = true; return; } renderOffice(); });
}
/** تحديث وصل من جهاز آخر أثناء الكتابة: يُؤجَّل الرسم حتى يخرج المستخدم من الخانة */
let waiting = false;
const typingInside = () => { const a = document.activeElement, b = $('office-panel-body'); return !!(a && b && b.contains(a) && a.matches('input:not([type=checkbox]), select, textarea') && !(PANELS[UI.panel] || {}).mount); };
document.addEventListener('focusout', () => { if (waiting) setTimeout(() => { if (waiting && !typingInside()) { waiting = false; schedule(); } }, 120); });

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

const TILES = [ // خدمات كل الموظفين
  { id: 'leaves', icon: 'fa-calendar-alt', title: 'الإجازات', color: '#ea580c', staff: true, view: 'leaves', desc: 'طلب إجازة ومتابعة الرصيد' },
  { id: 'checkins', icon: 'fa-fingerprint', title: 'حضور المدرسين', color: '#16a34a', staff: true, view: 'checkins', desc: 'الحضور بالموقع وطلبات الموافقة' },
  { id: 'my-requests', icon: 'fa-file-signature', title: 'طلباتي', color: '#2563eb', staff: true, desc: 'طلبات إدارية وسلف' },
  { id: 'my-claims', icon: 'fa-receipt', title: 'مطالباتي المالية', color: '#0d9488', staff: true, desc: 'مصروفات دفعتها للجمعية' },
  { id: 'my-salary', icon: 'fa-wallet', title: 'مرتباتي', color: '#7c3aed', staff: true, desc: 'قسائم المرتب والخصومات' },
];

/** أقسام المالية وشاشاتها: [المعرف، الاسم، الأيقونة] */
const SECTIONS = [
  { title: 'المصروفات', icon: 'fa-money-bill-wave', color: '#dc2626', panels: [['expenses', 'كل المصروفات', 'fa-list-ul'], ['grid', 'شبكة الشهر', 'fa-table-cells'], ['claim-letter', 'المطالبات المالية', 'fa-file-invoice-dollar'], ['claims', 'مطالبات الموظفين', 'fa-receipt']] },
  { title: 'الوارد والحسابات', icon: 'fa-hand-holding-heart', color: '#16a34a', panels: [['receipts', 'الإيصالات', 'fa-receipt'], ['cheques', 'الشيكات', 'fa-money-check'], ['treasury', 'الخزينة والحسابات', 'fa-cash-register']] },
  { title: 'التسويات', icon: 'fa-file-signature', color: '#7c3aed', panels: [['settlement', 'التسوية الشهرية', 'fa-calendar-day'], ['funder-claim', 'مطالبة ممول', 'fa-file-invoice'], ['annual', 'التسوية السنوية', 'fa-calendar-check'], ['periods', 'إقفال الشهور', 'fa-lock']] },
  { title: 'الميزانية', icon: 'fa-scale-balanced', color: '#ea580c', panels: [['budget', 'الميزانية التقديرية', 'fa-calculator'], ['budget-actual', 'المقدر والفعلي', 'fa-chart-simple']] },
  { title: 'الموظفون', icon: 'fa-id-badge', color: '#0284c7', panels: [['employees', 'بيانات الموظفين', 'fa-id-badge'], ['payroll', 'كشوف المرتبات', 'fa-money-check-dollar'], ['trips', 'حضور السائقين', 'fa-van-shuttle'], ['adjustments', 'الخصومات والمكافآت', 'fa-scale-unbalanced'], ['advances', 'السلف', 'fa-hand-holding-dollar'], ['liabilities', 'الضرائب والتأمينات', 'fa-percent'], ['requests', 'الطلبات الإدارية', 'fa-inbox']] },
  { title: 'التقارير', icon: 'fa-chart-line', color: '#db2777', panels: [['reports', 'كل التقارير', 'fa-chart-line']] },
  { title: 'المستندات', icon: 'fa-folder-open', color: '#0f766e', panels: [['documents', 'النماذج والمستندات', 'fa-folder-open'], ['correspondence', 'الصادر والوارد', 'fa-envelope-open-text'], ['assets', 'العهد والأصول', 'fa-laptop']] },
  { title: 'الإعدادات', icon: 'fa-sliders', color: '#475569', panels: [['settings', 'كل الإعدادات', 'fa-sliders']] }
];
const MONTH_KEYS = ['payMonth', 'adjMonth', 'gridMonth', 'stMonth', 'trMonth', 'glStart', 'glEnd'];
const sectionOf = (panel) => SECTIONS.find(s => s.panels.some(p => p[0] === panel));

/** أدوات مشتركة تُمرَّر لوحدات js/finance/ */
const core = {
  isFinance: () => isFinance(),
  S, UI, STAY: Symbol('stay'), typing: '',
  esc: (v) => ctx.esc(v), today: () => ctx.getLocalToday(), thisMonth: () => today().slice(0, 7), money, moneyText, plain,
  openForm: (o) => openForm(o), run: (...a) => run(...a), afterSave: (r) => afterSave(r), printDoc: (...a) => printDoc(...a),
  table: (...a) => table(...a), btn: (...a) => btn(...a), mini: (...a) => mini(...a), options: (...a) => options(...a), employeeOptions: () => employeeOptions(),
  themes: Object.entries(THEMES).map(([k, v]) => [k, v.name]),
  /** إعادة رسم محتوى الشاشة المفتوحة. force: حتى لو كان المستخدم يعدّل فيها بضغطة منه */
  refresh: (force) => { const d = PANELS[UI.panel]; if (d && d.refresh && force) d.refresh(true); else renderPanel(); },
  redraw: () => { lastPanel = null; renderPanel(); },
  open: (panel, keep) => { leaving(); UI.panel = panel; if (!keep) { UI.report = ''; UI.setTab = ''; } UI.fMore = 1; lastPanel = null; renderPanel(); window.scrollTo({ top: 0 }); },
  undoBar: (id) => {
    const old = document.querySelector('.fin-undo');
    if (old) old.remove();
    if (!id) return;
    const el = document.createElement('div');
    el.className = 'fin-undo';
    el.innerHTML = `<span>تم الحفظ</span><button data-action="fin-undo" data-id="${id}"><i class="fas fa-rotate-left"></i> تراجع</button>`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 7000);
  }
};
const leaving = () => { if (UI.panel === 'documents' || UI.panel === 'shared-doc') leaveDocuments(); };

/** أعداد تأتي من خارج هذا القسم (مثل الإجازات المعلقة) */
const externalBadges = {};
/** ملخص الخزينة لفترة (للتقرير الشامل). null لمن ليست له صلاحية المالية */
export function financeSnapshot(start, end) {
  if (!isFinance()) return null;
  const D = core.ui.data(), st = L.accountStatement({ transactions: D.transactions, accounts: D.accounts, settings: D.settings, start, end });
  return {
    opening: st.opening, income: st.income, expense: st.expense, net: st.net, closing: st.closing,
    count: st.rows.length, categories: F.summarizeByCategory(st.rows),
    used: S.transactions.length > 0 || L.openingTotal(D.accounts, D.settings) !== 0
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
    case 'payroll': return S.payrolls.some(p => p.month === thisMonth()) || !S.employees.length ? 0 : 1;
    case 'expenses': return S.transactions.filter(L.isUnallocated).length;
    case 'cheques': return S.cheques.filter(c => c.direction !== 'out' && c.status === 'received').length;
    case 'receipts': return S.receipts.filter(r => r.review).length;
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
  const fin = isFinance(), tiles = TILES.map(tileHTML).join('');
  root.innerHTML = fin ? `${financeHome()}
    <h4 class="office-group"><i class="fas fa-building-columns"></i> الشؤون الإدارية والمالية</h4>
    <div class="fin-sections">${SECTIONS.map(s => `<section style="--c:${s.color}"><h5><i class="fas ${s.icon}"></i> ${s.title}</h5><div>${s.panels.map(([id, name, icon]) => { const n = tileCount(id); return `<button data-action="of-open" data-panel="${id}"><i class="fas ${icon}"></i><span>${name}</span>${n ? `<b class="tile-count">${n}</b>` : ''}</button>`; }).join('')}</div></section>`).join('')}</div>
    <h4 class="office-group"><i class="fas fa-user"></i> خدماتي</h4><div class="office-grid four">${tiles}</div>` : `<div class="office-grid four">${tiles}</div>`;
}

/** ما يحتاج عملاً الآن: كل بطاقة تفتح مكانه مباشرة */
function financeTasks() {
  const out = [], ui = core.ui, D = ui.data(), prev = F.addMonths(thisMonth(), -1), add = (icon, text, panel, extra = '') => out.push(`<button data-action="fin-task" data-panel="${panel}" ${extra}><i class="fas ${icon}"></i><span>${text}</span><i class="fas fa-chevron-left"></i></button>`);
  const plan = +S.settings.schemaVersion >= L.SCHEMA_VERSION;
  if (!plan && S.transactions.some(t => !t.period)) add('fa-wand-magic-sparkles', 'رقِّ النظام المالي ليستفيد من الحركات القديمة', 'settings', 'data-tab="upgrade"');
  if (!S.projects.length) add('fa-diagram-project', 'ابدأ من هنا: أضف المشروع والممول ونسبة المصاريف الإدارية', 'settings', 'data-tab="projects"');
  const claims = S.claims.filter(c => c.status === 'Approved'), pend = S.claims.filter(c => c.status === 'Pending').length + S.requests.filter(c => c.status === 'Pending').length;
  if (claims.length) add('fa-file-invoice-dollar', `${claims.length} مطالبة معتمدة بانتظار الصرف: ${moneyText(F.sum(claims, c => c.amount))}`, 'claims');
  if (pend) add('fa-inbox', `${pend} طلب أو مطالبة بانتظار المراجعة`, S.claims.some(c => c.status === 'Pending') ? 'claims' : 'requests');
  const open = S.transactions.filter(L.isUnallocated).length;
  if (open) add('fa-diagram-project', `${open} حركة تحتاج توزيعاً على المشاريع`, 'expenses', 'data-key="fState" data-val="open"');
  const ch = S.cheques.filter(c => c.direction !== 'out' && c.status === 'received');
  if (ch.length) add('fa-money-check', `${ch.length} شيك لم يُودع: ${moneyText(F.sum(ch, c => c.amount))}`, 'cheques', 'data-key="chState" data-val="received"');
  S.projects.filter(p => p.active !== false).forEach(p => { const s = S.settlements.find(x => x._id === L.settlementId(p._id, prev)); if ((!s || s.status !== 'approved') && L.expenseLines(S.transactions, { projectId: p._id, from: prev, to: prev }).length) add('fa-file-signature', `تسوية ${esc(p.name)} عن ${F.monthLabel(prev)} لم تُعتمد`, 'settlement', `data-key="stMonth" data-val="${prev}" data-key2="stProject" data-val2="${esc(p._id)}"`); });
  const year = today().slice(0, 4);
  S.budgets.filter(b => String(b.year) === year).forEach(b => { const over = L.budgetVsActual({ budget: b, year, transactions: D.transactions, items: D.items }).rows.filter(x => x.planned && x.actual > x.planned); if (over.length) add('fa-gauge-high', `${over.length} بند تجاوز ميزانيته: ${esc(over.slice(0, 2).map(x => x.name).join('، '))}`, 'budget-actual', `data-key="stProject" data-val="${esc(b.projectId)}"`); });
  const late = L.liabilitiesOf(S.payrolls, S.transactions, '', prev).filter(x => x.insLeft > 0.004 || x.taxLeft > 0.004);
  if (late.length) add('fa-percent', `ضرائب وتأمينات لم تُسدد: ${moneyText(F.sum(late, x => x.insLeft + x.taxLeft))}`, 'liabilities');
  D.accounts.filter(a => a.type === 'custody').forEach(a => { const v = L.balanceOf(a._id, D); if (v > 0.004) add('fa-hand-holding-dollar', `عهدة مفتوحة — ${esc(a.name)}: ${moneyText(v)}`, 'treasury', `data-key="txAccount" data-val="${esc(a._id)}"`); });
  return out;
}

function financeHome() {
  const D = core.ui.data(), tasks = financeTasks(), month = thisMonth(), mt = F.monthlySummary(S.transactions, month.slice(0, 4)).find(m => m.month === month) || { income: 0, expense: 0 };
  const wait = F.sum(S.cheques.filter(c => c.direction !== 'out' && c.status === 'received'), c => c.amount);
  return `<div class="office-summary home fin four">
      <button class="kpi green" data-action="fin-kpi" data-k="accounts" aria-haspopup="dialog"><i class="fas fa-cash-register"></i><div><b>${money(L.balanceOf('', D))}</b><span>رصيد كل الحسابات</span></div></button>
      <button class="kpi blue" data-action="fin-kpi" data-k="income" aria-haspopup="dialog"><i class="fas fa-arrow-down"></i><div><b>${money(mt.income)}</b><span>وارد ${F.monthLabel(month)}</span></div></button>
      <button class="kpi orange" data-action="fin-kpi" data-k="expense" aria-haspopup="dialog"><i class="fas fa-arrow-up"></i><div><b>${money(mt.expense)}</b><span>منصرف ${F.monthLabel(month)}</span></div></button>
      <button class="kpi violet" data-action="fin-kpi" data-k="cheques" aria-haspopup="dialog"><i class="fas fa-money-check"></i><div><b>${money(wait)}</b><span>شيكات تحت التحصيل</span></div></button>
    </div>
    <div class="fin-quick"><button class="main" data-action="fin-new-expense"><i class="fas fa-plus"></i> تسجيل مصروف</button><button data-action="fin-new-receipt"><i class="fas fa-receipt"></i> إيصال تبرع</button><button data-action="fin-new-cheque"><i class="fas fa-money-check"></i> شيك</button><button data-action="fin-transfer"><i class="fas fa-right-left"></i> تحويل</button></div>
    ${tasks.length ? `<h4 class="office-group"><i class="fas fa-bell"></i> يحتاج منك</h4><div class="fin-tasks">${tasks.join('')}</div>` : ''}`;
}

/** تفاصيل بطاقات الأرقام في الرئيسية: قائمة داخل نافذة، ومجموعها يساوي رقم البطاقة */
function kpiModal(kind, tab = 'wait') {
  const ui = core.ui, D = ui.data(), now = thisMonth();
  const line = (main, sub, side, attrs = '') => `<${attrs ? 'button' : 'div'} class="fin-item" ${attrs}><span class="fin-item-main"><b>${main}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="fin-item-side">${side}</span></${attrs ? 'button' : 'div'}>`;
  const total = (label, v) => `<div class="fin-kpi-total"><span>${label}</span><b>${money(v)}</b></div>`;
  let title, body, panel, go;
  if (kind === 'accounts') {
    const list = ui.accounts(true).map(a => ({ a, v: L.balanceOf(a._id, D) })).filter(x => x.a.active !== false || x.v);
    title = 'أرصدة الحسابات'; panel = 'treasury'; go = 'فتح الخزينة والحسابات';
    body = total('رصيد كل الحسابات', L.balanceOf('', D)) + `<div class="fin-list">${list.map(({ a, v }) => line(esc(a.name), `${ACCOUNT_TYPES[a.type] || ''}${a.active === false ? ' • موقوف' : ''}`, money(v), `data-action="fin-kpi-open" data-panel="treasury" data-id="${esc(a._id)}"`)).join('')}</div>`;
  } else if (kind === 'cheques') {
    const all = S.cheques.filter(c => c.direction !== 'out').sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const got = all.filter(c => ['deposited', 'cleared'].includes(c.status)), wait = all.filter(c => c.status === 'received'), out = all.length - got.length - wait.length, list = tab === 'got' ? got : wait;
    const t = (id, label, l) => `<button role="tab" aria-selected="${tab === id}" class="chip ${tab === id ? 'on' : ''}" data-action="fin-kpi" data-k="cheques" data-tab="${id}">${label} (${l.length})</button>`;
    title = 'الشيكات الواردة'; panel = 'cheques'; go = 'فتح دفتر الشيكات';
    body = `<div class="fin-chips" role="tablist">${t('wait', 'غير محصلة', wait)}${t('got', 'محصلة', got)}</div>${total(tab === 'got' ? 'إجمالي المحصل' : 'إجمالي تحت التحصيل', F.sum(list, c => c.amount))}
      <div class="fin-list">${list.map(c => line(`شيك ${esc(c.chequeNo)}`, [esc(c.partyName || ''), esc(c.bank || ''), esc(ctx.fmtDate(c.date)), tab === 'got' ? CHEQUE_STATUS[c.status] : ''].filter(Boolean).join(' • '), money(c.amount))).join('') || ui.empty(tab === 'got' ? 'لا توجد شيكات محصلة' : 'لا توجد شيكات تحت التحصيل')}</div>${out ? `<p class="muted-note">${out} شيك مرتد أو ملغي غير محسوب هنا.</p>` : ''}`;
  } else {
    const thisYear = now.slice(0, 4), lastYear = String(thisYear - 1), year = tab === lastYear ? lastYear : thisYear;
    const inc = kind === 'income', months = F.monthlySummary(S.transactions, year).filter(m => m.month <= now).reverse();
    title = `${inc ? 'الوارد' : 'المنصرف'} شهرياً — ${year}`; panel = inc ? 'treasury' : 'expenses'; go = inc ? 'فتح الخزينة والحسابات' : 'فتح المصروفات';
    body = `<div class="fin-chips" role="tablist">${[thisYear, lastYear].map(y => `<button role="tab" aria-selected="${y === year}" class="chip ${y === year ? 'on' : ''}" data-action="fin-kpi" data-k="${kind}" data-tab="${y}">${y}</button>`).join('')}</div>` + total(`إجمالي ${inc ? 'الوارد' : 'المنصرف'} ${year === thisYear ? 'حتى اليوم' : `سنة ${year}`}`, F.sum(months, m => m[kind])) + `<div class="fin-list">${months.map(m => line(F.monthLabel(m.month), m.month === now ? 'الشهر الجاري' : '', money(m[kind]))).join('')}</div>`;
  }
  $('office-modal-body').innerHTML = `<h3 class="fin-kpi-title">${title}</h3>${body}<button class="btn btn-outline" data-action="fin-kpi-open" data-panel="${panel}">${go}</button>`;
  ctx.openModal('office-modal');
}

function tileHTML(t) {
  const n = tileCount(t.id);
  const action = t.view ? `data-action="switch-view" data-view="${t.view}"` : `data-action="of-open" data-panel="${t.id}"`;
  return `<button class="office-tile" ${action}>
    <i class="fas ${t.icon}" style="color:${t.color}; background:${t.color}1a;"></i>
    <span class="tile-text"><span class="tile-title">${t.title}</span>${t.desc ? `<small>${t.desc}</small>` : ''}</span>${n ? `<b class="tile-count">${n}</b>` : ''}</button>`;
}

function panelShell(title, toolbar, body) {
  const sec = isFinance() && sectionOf(UI.panel), year = core.ui.year(), years = [...new Set([year, ...yearOptions(), String(+today().slice(0, 4) + 1)])].sort().reverse();
  const nav = sec ? `<nav class="fin-nav" aria-label="أقسام المالية">${SECTIONS.map(s => `<button class="${s === sec ? 'on' : ''}" ${s === sec ? 'aria-current="true"' : ''} data-action="of-open" data-panel="${s.panels[0][0]}"><i class="fas ${s.icon}"></i> ${s.title}</button>`).join('')}</nav>
    ${sec.panels.length > 1 ? `<div class="fin-subnav">${sec.panels.map(([id, name]) => { const n = tileCount(id); return `<button class="${id === UI.panel ? 'on' : ''}" data-action="of-open" data-panel="${id}">${name}${n ? ` <b>${n}</b>` : ''}</button>`; }).join('')}</div>` : ''}` : '';
  return `<div class="office-panel-head">
      <button class="icon-btn" data-action="of-home" aria-label="رجوع"><i class="fas fa-arrow-right"></i></button>
      <h3>${title}</h3>${sec ? `<label class="fin-yearpick">سنة العمل <select class="input-field" data-of-year>${options(years, year)}</select></label>` : ''}
    </div>${nav}
    ${toolbar ? `<div class="office-toolbar">${toolbar}</div>` : ''}
    <div id="office-panel-body">${body}</div>${sec && !['documents', 'settings'].includes(UI.panel) ? '<button class="fin-fab" data-action="fin-new-expense" aria-label="تسجيل مصروف"><i class="fas fa-plus"></i> تسجيل</button>' : ''}`;
}

let lastPanel = null;
function renderPanel() {
  const root = $('office-root');
  if (!root || UI.panel === 'home') return renderOffice();
  const def = PANELS[UI.panel];
  if (!def || (!def.staff && !isFinance())) { UI.panel = 'home'; return renderOffice(); }
  const sec = sectionOf(UI.panel), named = sec && sec.panels.find(x => x[0] === UI.panel);
  const tile = TILES.find(t => t.id === UI.panel) || (named ? { title: named[1] } : def.title ? { title: def.title } : null);
  // شريط الأدوات يُرسم مرة عند فتح القسم حتى لا يفقد المستخدم موضع الكتابة
  const fresh = lastPanel !== UI.panel || !$('office-panel-body');
  if (fresh) {
    root.innerHTML = panelShell(tile ? tile.title : '', def.toolbar ? def.toolbar() : '', '');
    lastPanel = UI.panel;
    showActiveTab(root);
  }
  // أقسام تدير رسمها بنفسها (المحرر لا يُعاد رسمه مع كل تحديث للبيانات)
  if (def.mount) { if (fresh) def.mount($('office-panel-body')); else if (def.refresh) def.refresh(); return; }
  $('office-panel-body').innerHTML = def.body();
  if (def.after) def.after();
}
/** القسم المفتوح يبقى ظاهراً في شريط الأقسام على الهاتف */
function showActiveTab(root) {
  root.querySelectorAll('.fin-nav, .fin-subnav').forEach(n => { const on = n.querySelector('.on'); if (on) { const a = on.getBoundingClientRect(), b = n.getBoundingClientRect(); n.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2); } });
}

function table(headers, rows, empty = 'لا توجد بيانات') {
  return `<div class="table-container"><table class="office-table"><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>${rows.length ? rows.join('') : `<tr><td colspan="${headers.length}" class="muted-note" style="padding:20px;">${empty}</td></tr>`}</tbody></table></div>`;
}

const btn1 = (action, label, icon, cls = 'btn-primary', extra = '') => `<button class="btn ${cls} btn-sm" data-action="${action}" ${extra}><i class="fas ${icon}"></i> ${label}</button>`;
/** كل زر Excel يظهر ومعه زر معاينة لنفس الملف */
const btn = (action, label, icon, cls, extra = '') => icon === 'fa-file-excel' ? `<span class="xl-pair">${btn1(action, label, icon, cls, extra)}${btn1(action, 'معاينة', 'fa-eye', 'btn-outline', `${extra} data-preview aria-label="معاينة ${label}"`)}<button class="btn btn-outline btn-sm xl-send" data-action="${action}" ${extra} data-send title="إرسال" aria-label="إرسال ${label}"><i class="fas fa-paper-plane"></i></button></span>` : btn1(action, label, icon, cls, extra);
const mini = (action, icon, title, color, extra = '') => (icon === 'fa-file-excel' ? mini(action, 'fa-eye', `معاينة ${title}`, 'var(--text-muted)', `${extra} data-preview`) + mini(action, 'fa-paper-plane', `إرسال ${title}`, 'var(--primary)', `${extra} data-send`) : '') + `<button class="icon-btn mini" data-action="${action}" title="${title}" aria-label="${title}" ${extra} style="color:${color}"><i class="fas ${icon}"></i></button>`;
const monthInput = (key) => `<input type="month" class="input-field" data-of-change="${key}" value="${esc(core.ui.month(key))}">`;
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
          <td>${mini('fin-attach', c.attachmentCount ? 'fa-paperclip' : 'fa-camera', 'المستندات', c.attachmentCount ? 'var(--success)' : 'var(--text-muted)', `data-col="claims" data-id="${c._id}"`)}${c.status === 'Pending' ? mini('of-cancel-mine', 'fa-ban', 'إلغاء', 'var(--danger)', `data-col="claims" data-id="${c._id}"`) : ''}</td>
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
        ${S.tripSheets.length ? `<h4 class="office-group">كشف المرات</h4>${table(['الشهر', 'أيام العمل', 'المرات', 'المستحق'], S.tripSheets.filter(t => t.employeeUid === me.uid).sort((a, b) => b.period.localeCompare(a.period)).map(t => { const x = L.tripTotals(t); return `<tr><td>${esc(F.monthLabel(t.period))}</td><td>${x.days}</td><td>${x.count}</td><td>${money(x.amount)}</td></tr>`; }))}` : ''}
        ${S.assets.some(a => a.employeeUid === me.uid) ? `<h4 class="office-group">في عهدتي</h4>${table(['الصنف', 'العدد', 'تاريخ الاستلام'], S.assets.filter(a => a.employeeUid === me.uid).map(a => `<tr><td><b>${esc(a.name)}</b>${a.code ? ` <small dir="ltr">${esc(a.code)}</small>` : ''}</td><td>${esc(a.quantity || 1)}</td><td>${esc(ctx.fmtDate(a.date))}</td></tr>`))}` : ''}
        <h4 class="office-group">السلف</h4>
        ${table(['البداية', 'المبلغ', 'الأقساط', 'المتبقي'], advs.map(a => `<tr><td>${esc(F.monthLabel(a.startMonth))}</td><td>${money(a.amount)}</td>
          <td>${esc(a.installments)}</td><td><b>${money(F.advanceRemaining(a, months))}</b></td></tr>`), 'لا توجد سلف')}`;
    }
  },

  /* ---------- الطلبات (المالية) ---------- */
  requests: {
    toolbar: () => `${statusFilter('reqStatus', ['Pending', 'Approved', 'Done', 'Rejected', 'Cancelled'])}
      <select class="input-field" data-of-change="reqType">${options([['', 'كل الأنواع'], ...core.ui.list('requests', F.REQUEST_TYPES)], UI.reqType)}</select>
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
      ${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-success', 'data-model="claims"')}${btn('fin-print', 'طباعة', 'fa-print', 'btn-outline', 'data-model="claims"')}`,
    body: () => {
      const list = S.claims.filter(c => !UI.claimStatus || c.status === UI.claimStatus).sort(byPendingThenNewest);
      const due = F.sum(S.claims.filter(c => c.status === 'Approved'), c => c.amount);
      return `<p class="muted-note">معتمد بانتظار الصرف: <b>${money(due)}</b></p>` +
        table(['التاريخ', 'الموظف', 'البند', 'المبلغ', 'الحالة', 'إجراء'], list.map(c => `<tr>
          <td>${esc(ctx.fmtDate(c.date))}</td><td><b>${esc(c.requesterName)}</b></td>
          <td style="text-align:right;"><b>${esc(c.category)}</b><br><small>${esc(c.description || '')}</small></td>
          <td>${money(c.amount)}</td><td>${badge(c.status)}</td>
          <td class="actions-cell">${mini('fin-attach', c.attachmentCount ? 'fa-paperclip' : 'fa-camera', c.attachmentCount ? `المستندات (${c.attachmentCount})` : 'إضافة مستند', c.attachmentCount ? 'var(--success)' : 'var(--text-muted)', `data-col="claims" data-id="${c._id}"`)}${c.status === 'Pending' ? mini('of-approve-claim', 'fa-check-circle', 'اعتماد', 'var(--success)', `data-id="${c._id}"`) + mini('of-reject', 'fa-times-circle', 'رفض', 'var(--danger)', `data-col="claims" data-id="${c._id}"`) : ''}
            ${c.status === 'Approved' ? mini('of-pay-claim', 'fa-money-bill-wave', 'صرف', 'var(--success)', `data-id="${c._id}"`) : ''}
            ${c.status === 'Paid' || c.status === 'Approved' ? mini('of-print-voucher', 'fa-print', 'إذن صرف', 'var(--text-muted)', `data-id="${c._id}"`) : ''}</td></tr>`), 'لا توجد مطالبات');
    }
  },

  /* ---------- الموظفون ---------- */
  employees: {
    toolbar: () => `${btn('of-new-employee', 'موظف جديد', 'fa-user-plus')}
      ${btn('of-paste-teachers', 'لصق قائمة مدرسين', 'fa-paste', 'btn-outline')}
      ${btn('of-import-users', 'إضافة المستخدمين كموظفين', 'fa-users', 'btn-outline')}
      <input type="search" class="input-field" placeholder="بحث..." data-of-input="empSearch" value="${esc(UI.empSearch || '')}">`,
    body: () => {
      const term = (UI.empSearch || '').toLowerCase();
      const list = [...S.employees].filter(e => !term || String(e.name).toLowerCase().includes(term) || String(e.jobTitle || '').toLowerCase().includes(term))
        .sort((a, b) => (a.active === false) - (b.active === false) || String(a.name).localeCompare(String(b.name), 'ar'));
      const active = S.employees.filter(e => e.active !== false);
      return `<p class="muted-note">${active.length} موظف نشط — إجمالي الرواتب الأساسية والبدلات: <b>${money(F.sum(active, e => F.salaryFor(e, thisMonth()) + (+e.allowances || 0)))}</b></p>` +
        table(['الاسم', 'الوظيفة', 'الأساسي', 'الحساب', ''], list.map(e => `<tr style="${e.active === false ? 'opacity:.5' : ''}">
          <td><b>${esc(e.name)}</b></td><td>${esc(e.jobTitle || '-')}<br><small class="text-muted">${esc(e.department || '')}</small></td>
          <td>${money(F.salaryFor(e, thisMonth()))}</td><td>${e.uid ? '<i class="fas fa-link" style="color:var(--success)" title="مرتبط بحساب"></i>' : '<span class="text-muted">-</span>'}</td>
          <td>${mini('of-edit-employee', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${e._id}"`)}${me.role === 'Admin' ? mini('of-delete-employee', 'fa-trash', 'حذف', 'var(--danger)', `data-id="${e._id}"`) : ''}</td></tr>`), 'لا يوجد موظفون. أضفهم أو استوردهم من المستخدمين.');
    }
  },

  /* ---------- الخصومات والمكافآت ---------- */
  adjustments: {
    toolbar: () => `${monthInput('adjMonth')} ${btn('of-new-adjustment', 'خصم / مكافأة', 'fa-plus')}`,
    body: () => {
      const month = core.ui.month('adjMonth');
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
      const month = core.ui.month('payMonth');
      const stored = S.payrolls.find(p => p.month === month);
      const data = stored || computeMonthPayroll(month);
      const status = stored ? stored.status : 'draft';
      const actions = !stored
        ? btn('of-approve-payroll', 'اعتماد الكشف وإصدار القسائم', 'fa-check', 'btn-success')
        : status === 'approved'
          ? btn('of-pay-payroll', 'تسجيل الصرف في الخزينة', 'fa-money-bill-wave', 'btn-success') + btn('of-reopen-payroll', 'إعادة فتح الكشف', 'fa-undo', 'btn-outline')
          : `<span class="muted-note">تم الصرف ${stored.paidAt ? 'بتاريخ ' + esc(ctx.fmtDate(stored.paidDate)) : ''}</span>`;
      const tab = payTab(), inTab = (t) => (l) => t === 'bank' ? F.isBankPaid(l) && l.net > 0 : F.staffGroup(l) === t, part = F.payrollPart(data, inTab(tab));
      const rows = part.lines.map(l => `<tr>
          <td style="text-align:right;"><b>${esc(l.name)}</b><br><small class="text-muted">${esc(l.jobTitle)}</small></td>
          <td>${money(l.gross)}</td><td style="color:var(--danger)">${money(l.deductions)}</td><td><b>${money(l.net)}</b></td>
          <td>${mini('of-view-line', 'fa-eye', 'التفاصيل', 'var(--primary)', `data-idx="${l.idx}"`)}</td></tr>`);
      const driversHTML = () => !part.lines.length ? core.ui.empty('لا يوجد سائقون. اكتب الوظيفة «سائق» في بيانات الموظف.') : `
        <select class="input-field" data-of-change="payDriver" aria-label="السائق">${options([['', 'كل السائقين'], ...part.lines.map(l => [l.employeeId, l.name])], UI.payDriver)}</select>
        ${M.sheetsOf(driversModel(data)).map(m => `<h4 class="office-group">${esc(m.title)}</h4>${core.ui.modelHTML(m)}`).join('')}`;
      const tabsHTML = `
        <div class="fin-chips" role="tablist">${PAY_TABS.map(([id, name]) => `<button type="button" role="tab" aria-selected="${id === tab}" class="chip ${id === tab ? 'on' : ''}" data-action="of-pay-tab" data-tab="${id}">${name} (${id === 'brooke' ? S.brooke.length : data.lines.filter(inTab(id)).length})</button>`).join('')}</div>`;
      if (tab === 'brooke') return tabsHTML + core.brooke.html();
      return `${tabsHTML}
        <div class="office-summary">
          <div class="stat-item"><span class="value">${part.totals.employees}</span><span class="label">موظف</span></div>
          <div class="stat-item"><span class="value" style="font-size:16px; color:var(--danger)">${money(part.totals.deductions)}</span><span class="label">الخصومات</span></div>
          <div class="stat-item"><span class="value" style="font-size:16px; color:var(--success)">${money(part.totals.net)}</span><span class="label">صافي المستحق</span></div>
        </div>
        <p class="muted-note">صافي كل الكشوف: <b>${money(data.totals.net)}</b> لعدد ${data.totals.employees} موظف. الاعتماد والصرف يشملان كل التبويبات.</p>
        <div class="btn-row" style="align-items:center;">${badge(status)} ${actions}
          ${btn('of-print-payroll', 'طباعة الكشف', 'fa-print', 'btn-outline')} ${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-success', 'data-model="payroll"')} ${btn('fin-xl', 'Excel كل الكشوف', 'fa-file-excel', 'btn-outline', 'data-model="payrollBook"')}</div>
        ${!stored ? absenceAlertHTML(data) : ''}
        ${!stored ? '<p class="muted-note">هذه معاينة محسوبة تلقائياً من بيانات الموظفين والخصومات والسلف والغياب. بعد الاعتماد يُحفظ الكشف كما هو ويستطيع كل موظف رؤية قسيمته.</p>' : ''}
        ${tab === 'drivers' ? driversHTML()
          : tab === 'bank' ? table(['الاسم', 'مبلغ التحويل'], part.lines.map(l => `<tr><td style="text-align:right;"><b>${esc(l.name)}</b></td><td><b>${money(l.net)}</b></td></tr>`), 'لا يوجد من يستلم بتحويل بنكي. اختر «تحويل بنكي» في طريقة صرف المرتب ببيانات الموظف.')
            : table(['الموظف', 'الإجمالي', 'الخصومات', 'الصافي', ''], rows, tab === 'teachers' ? 'لا يوجد مدرسون نشطون. اكتب الوظيفة «مدرس» في بيانات الموظف.' : 'لا يوجد عمال نشطون. أضفهم من «بيانات الموظفين».')}`;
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
  return F.computePayroll({ month, employees: S.employees, adjustments: S.adjustments, advances: S.advances, absences, tripSheets: S.tripSheets, settings: S.settings });
}

const PAY_TABS = [['teachers', 'كشف المدرسين'], ['drivers', 'كشف السائقين'], ['workers', 'كشف العمال'], ['bank', 'التحويل البنكي'], ['brooke', 'كشف بروك']];
const payTab = () => UI.payTab || 'teachers';
const driversModel = (data) => M.payrollTabModel(core.ui.data(), data, 'drivers', data.lines.some(l => l.employeeId === UI.payDriver && F.staffGroup(l) === 'drivers') ? UI.payDriver : '');

function currentPayrollData() {
  const month = core.ui.month('payMonth');
  return S.payrolls.find(p => p.month === month) || computeMonthPayroll(month);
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

/* ================= النماذج ================= */

/**
 * نافذة نموذج عامة.
 * fields: [{ id, label, type: text|number|date|month|select|textarea|checkbox|info, options, value, required, min, step, help }]
 */
export function openForm({ title, fields, submitLabel = 'حفظ', onSubmit, danger, again, wide }) {
  const body = $('office-modal-body'), main = fields.filter(f => !f.more), more = fields.filter(f => f.more);
  body.innerHTML = `<h3 style="margin-top:0;">${title}</h3>
    <form id="office-form" novalidate>
      ${main.map(f => fieldHTML(f)).join('')}
      ${more.length ? `<details class="fin-more"><summary>تفاصيل أكثر</summary><div>${more.map(f => fieldHTML(f)).join('')}</div></details>` : ''}
      <div class="btn-row" style="margin-top:15px;">
        <button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${submitLabel}</button>${again ? '<button type="submit" class="btn btn-outline" data-again="1">حفظ وإضافة آخر</button>' : ''}
      </div>
      <p id="office-form-error" class="hidden" style="color:var(--danger); font-weight:800;"></p>
    </form>`;
  const form = $('office-form');
  form.classList.toggle('wide', !!wide);
  fields.forEach(f => { if (f.type === 'custom' && f.mount) f.mount(form); });
  const sync = () => fields.forEach(f => {
    if (!f.showIf) return;
    const wrap = form.querySelector(`[data-field-wrap="${f.id}"]`);
    if (wrap) wrap.classList.toggle('hidden', !f.showIf(readForm(fields)));
  });
  form.addEventListener('change', (e) => { sync(); fields.forEach(f => { if (f.onChange && e.target.id === `of-f-${f.id}`) f.onChange(readForm(fields)); }); });
  sync();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = readForm(fields), next = e.submitter && e.submitter.dataset.again;
    const err = $('office-form-error');
    const bad = fields.find(f => f.type === 'number' && (!f.showIf || f.showIf(values)) && Number.isNaN(values[f.id]));
    if (bad) { err.textContent = `${bad.label}: اكتب رقماً صحيحاً`; err.classList.remove('hidden'); return; }
    const missing = fields.find(f => f.required && (!f.showIf || f.showIf(values)) && (values[f.id] === '' || values[f.id] == null || (f.empty && f.empty(values[f.id])) || (f.type === 'number' && !(values[f.id] > 0 || (f.min === 0 && values[f.id] === 0)))));
    if (missing) { err.textContent = `يرجى إدخال: ${missing.label}`; err.classList.remove('hidden'); return; }
    err.classList.add('hidden');
    ctx.showLoader(true);
    try {
      const msg = await onSubmit(values);
      if (msg !== core.STAY) {
        if (msg !== false) afterSave(msg);
        if (next) again(values); else ctx.closeModal('office-modal');
      }
    } catch (ex) {
      err.textContent = ex.message || 'حدث خطأ';
      err.classList.remove('hidden');
    }
    ctx.showLoader(false);
  });
  ctx.openModal('office-modal');
  const first = form.querySelector('.big-num');
  if (first && !first.value) first.focus({ preventScroll: true });
}

function fieldHTML(f) {
  const id = `of-f-${f.id}`;
  const val = f.value ?? '';
  let input;
  if (f.type === 'info') return `<div class="muted-note" data-field-wrap="${f.id}" style="margin-bottom:12px;">${f.html}</div>`;
  if (f.type === 'custom') return `<div class="input-group ${f.wide ? 'full' : ''}" data-field-wrap="${f.id}"><label ${f.wide ? '' : `for="${id}"`}>${f.label}${f.required ? ' *' : ''}</label>${f.html()}</div>`;
  if (f.type === 'select') input = `<select id="${id}" class="input-field">${options(f.options, val)}</select>`;
  else if (f.type === 'textarea') input = `<textarea id="${id}" class="input-field" rows="${f.rows || 3}">${esc(val)}</textarea>`;
  else if (f.type === 'checkbox') return `<label class="inline-check" data-field-wrap="${f.id}" style="margin-bottom:12px;"><input type="checkbox" id="${id}" ${val ? 'checked' : ''}> ${f.label}</label>`;
  else input = `<input id="${id}" type="${f.type === 'number' ? 'text' : f.type || 'text'}" class="input-field ${f.big ? 'big-num' : ''}" value="${esc(val)}" ${f.type === 'number' ? 'inputmode="decimal" autocomplete="off"' : f.inputmode ? `inputmode="${f.inputmode}"` : ''} ${f.dir ? `dir="${f.dir}"` : ''} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ''} ${f.suggest && f.suggest.length ? `list="${id}-dl" autocomplete="off"` : ''}>`
    + (f.suggest && f.suggest.length ? `<datalist id="${id}-dl">${f.suggest.map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>` : '');
  if (f.type === 'textarea' && f.placeholder) input = input.replace('<textarea ', `<textarea placeholder="${esc(f.placeholder)}" `);
  return `<div class="input-group" data-field-wrap="${f.id}"><label for="${id}">${f.label}${f.required ? ' *' : ''}</label>${input}${f.help ? `<small class="muted-note">${f.help}</small>` : ''}</div>`;
}

function readForm(fields) {
  const out = {};
  fields.forEach(f => {
    if (f.type === 'custom') { out[f.id] = f.read(); return; }
    const el = document.getElementById(`of-f-${f.id}`);
    if (!el) return;
    if (f.type === 'checkbox') out[f.id] = el.checked;
    else if (f.type === 'number') { const n = L.parseNum(el.value); out[f.id] = typeof n === 'number' && !Number.isNaN(n) ? F.round2(n) : n; }
    else out[f.id] = el.value.trim();
  });
  return out;
}

function afterSave(res) {
  if (res && res.result === 'local') ctx.toast('تم الحفظ على الجهاز وسيُرفع تلقائياً عند توفر الإنترنت', 'warning');
  else ctx.toast((res && res.message) || 'تم الحفظ بنجاح', 'success');
}

/** المجموعات التي يُسجل كل تعديل فيها بالقديم والجديد */
const AUDITED = new Set(['transactions', 'receipts', 'cheques', 'settlements', 'budgets', 'projects', 'items', 'parties', 'accounts', 'employees', 'payrolls', 'advances', 'adjustments', 'claims', 'requests', 'periods', 'tripSheets', 'brooke', 'assets', 'meta', 'correspondence']);
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Firestore لا يقبل undefined */
const clean = (v) => Array.isArray(v) ? v.map(clean) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, clean(x)])) : v;

function auditOps(ops, message) {
  const list = ops.filter(o => AUDITED.has(o.col));
  if (!list.length) return [];
  const entry = (data) => ({ op: 'add', col: 'auditLog', data });
  if (list.length > 15) return [entry({ col: list[0].col, docId: '', action: 'bulk', label: `${message || 'تعديل مجمع'} (${list.length} سجل)` })];
  return list.map(o => {
    const old = o.col === 'meta' ? (o.id === 'finance' ? S.settings : S.lists) : (S[o.col] || []).find(x => x._id === o.id), data = o.data || {};
    const keys = Object.keys(data).filter(k => !['updatedAt', 'updatedBy', 'snapshot'].includes(k) && !same(old && old[k], data[k]));
    const pick = (src) => Object.fromEntries(keys.filter(k => src[k] !== undefined).map(k => [k, JSON.stringify(src[k]).length > 3000 ? '…' : src[k]]));
    const ref = Object.assign({}, old, data), label = [ref.receiptNo && `إيصال ${ref.receiptNo}`, ref.chequeNo && `شيك ${ref.chequeNo}`, ref.name || ref.partyName || ref.party || ref.requesterName, ref.amount && plain(ref.amount), o.col === 'periods' || o.col === 'payrolls' ? F.monthLabel(o.id) : ''].filter(Boolean).join(' — ');
    return entry(clean({ col: o.col, docId: o.id || '', action: data.void ? 'void' : o.op === 'set' && !old ? 'add' : o.op, label, before: old && o.op !== 'delete' ? pick(old) : null, after: o.op === 'delete' ? null : pick(data) }));
  });
}

async function run(ops, message, label) {
  ops = ops.map(o => o.data ? Object.assign({}, o, { data: clean(o.data) }) : o);
  if (isFinance()) {
    // رسالة واضحة قبل أن ترفضها قواعد الأمان
    const months = ops.filter(o => o.col === 'transactions' && !(o.op === 'update' && Object.keys(o.data).every(k => k === 'attachmentCount' || k === 'docs'))).flatMap(o => { const old = S.transactions.find(t => t._id === o.id) || {}; return [o.data && o.data.date, o.data && o.data.period, old.date, old.period]; }).filter(Boolean).map(d => String(d).slice(0, 7));
    const closed = months.find(m => core.ui.isClosed(m));
    if (closed) throw new Error(`${F.monthLabel(closed)} مقفل. يفتحه المدير من التسويات ← إقفال الشهور.`);
    ops = [...ops, ...auditOps(ops, message)];
  }
  const r = await DB.officeBatch(me, ops, label);
  return Object.assign(r, { message });
}

const employeeOptions = () => [['', 'اختر الموظف...'], ...S.employees.filter(e => e.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')).map(e => [e._id, e.name])];

/* ================= الطباعة ================= */

function printDoc(title, inner, landscape) { printPages([{ title, inner }], landscape); }

/** كل عنصر صفحة مستقلة بترويستها وتوقيعاتها. sign: توقيع إضافي قبل توقيعات الإدارة */
function printPages(pages, landscape) {
  const area = $('print-area');
  const s = S.settings || {};
  area.innerHTML = pages.map(({ title, inner, sign }) => `<div class="print-doc">
    <div class="print-head">
      <img src="logo.jpg" alt="" onerror="this.remove()">
      <div><h2>جمعية مصر بكرة للتنمية</h2><small>مشهرة برقم 5198 لسنة 2013 - وزارة التضامن الاجتماعي</small></div>
      <div class="print-date">${esc(ctx.fmtDate(today()))}</div>
    </div>
    <h3 class="print-title">${title}</h3>
    ${inner}
    <div class="print-signs">
      ${sign ? `<div><b>${esc(sign.label)}</b><span>${esc(sign.name || '')}</span></div>` : ''}<div><b>المسؤول المالي</b><span>${esc(s.financeOfficer || '')}</span></div>
      <div><b>يعتمد، رئيس مجلس الإدارة</b><span>${esc(s.chairman || '')}</span></div>
    </div>
  </div>`).join('');
  document.body.classList.add('printing-area');
  let page = $('print-page');
  if (!page) { page = document.createElement('style'); page.id = 'print-page'; document.head.appendChild(page); }
  page.textContent = landscape ? '@media print { @page { size: A4 landscape; } }' : '';
  window.print();
  setTimeout(() => { document.body.classList.remove('printing-area'); page.textContent = ''; }, 500);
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
  'of-home': () => { leaving(); UI.panel = 'home'; lastPanel = null; renderOffice(); window.scrollTo({ top: 0 }); },
  'of-open': (el) => { UI.fState = ''; UI.chState = ''; core.open(el.dataset.panel); },

  /* ----- الموظف ----- */
  'of-new-request': () => openForm({
    title: 'طلب إداري جديد',
    fields: [
      { id: 'type', label: 'نوع الطلب', type: 'select', options: core.ui.list('requests', F.REQUEST_TYPES), value: 'سلفة', required: true },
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
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: core.ui.list('methods', F.PAYMENT_METHODS), value: emp.paymentMethod || 'نقدي' }, accountField(),
        { id: 'note', label: 'ملاحظة', type: 'textarea' }
      ],
      onSubmit: (v) => {
        const advId = DB.newId('advances');
        return run([
          { op: 'update', col: 'requests', id: r._id, data: Object.assign(decision('Approved', v.note), { amount: v.amount, installments: parseInt(v.installments, 10) || 1, advanceId: advId }) },
          { op: 'add', col: 'advances', id: advId, data: { employeeId: emp._id, employeeUid: emp.uid || '', name: emp.name, amount: v.amount, installments: parseInt(v.installments, 10) || 1, startMonth: v.startMonth, status: 'Active', requestId: r._id, date: today() } },
          { op: 'add', col: 'transactions', data: advanceTx(v, emp, advId) }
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
  'of-export-requests': () => ctx.exportTable(`الطلبات ${today()}`, 'الطلبات الإدارية', ['التاريخ', 'مقدم الطلب', 'النوع', 'العنوان', 'التفاصيل', 'المبلغ', 'الحالة', 'ملاحظة القرار'],
    [...S.requests].filter(r => (!UI.reqStatus || r.status === UI.reqStatus) && (!UI.reqType || r.type === UI.reqType)).sort(byNewest).map(r => [r.date, r.requesterName, r.type, r.title, r.details, +r.amount || '', F.STATUS_LABELS[r.status] || r.status, r.decisionNote || ''])),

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
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: core.ui.list('methods', F.PAYMENT_METHODS), value: 'نقدي' },
        accountField(), { id: 'reference', label: 'رقم الإيصال / المرجع', type: 'text' },
        core.ui.linesField({ total: () => F.round2(c.amount), suggestItem: OLD_CATEGORY_ITEM[c.category], optional: true })
      ],
      onSubmit: (v) => {
        if (v.lines.error) throw new Error(v.lines.error);
        const txId = DB.newId('transactions');
        return run([
          { op: 'update', col: 'claims', id: c._id, data: { status: 'Paid', paidDate: v.date, transactionId: txId, paidByName: me.name } },
          { op: 'add', col: 'transactions', id: txId, data: { date: v.date, period: v.date.slice(0, 7), type: 'expense', category: core.cash.mainCategory(v.lines.lines, 'مطالبات'), amount: F.round2(c.amount), party: c.requesterName, method: v.method, reference: v.reference, accountId: v.accountId, voucherNo: core.cash.nextVoucher(), lines: v.lines.lines, attachmentCount: (c.docs || []).length, ...(c.docs ? { docs: c.docs } : {}), description: `${c.category}: ${c.description || ''}`, source: { kind: 'claim', id: c._id } } }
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
  /* ----- الموظفون ----- */
  'of-new-employee': () => employeeForm(null),
  'of-edit-employee': (el) => employeeForm(S.employees.find(e => e._id === el.dataset.id)),
  'of-delete-employee': async (el) => {
    const e = S.employees.find(x => x._id === el.dataset.id);
    if (!e || me.role !== 'Admin') return;
    const used = L.employeeRecords(e._id, S);
    if (used.length) return ctx.toast(`لا يمكن حذف ${e.name}: له ${used.join('، ')}. أوقفه من «تعديل» بإلغاء «على رأس العمل».`, 'warning');
    if (!confirm(`حذف ملف الموظف «${e.name}» نهائياً؟ لا يمكن التراجع.${e.uid ? '\nحساب دخوله للبرنامج يبقى كما هو.' : ''}`)) return;
    try { afterSave(await run([{ op: 'delete', col: 'employees', id: e._id }], `تم حذف ${e.name}`)); } catch (ex) { ctx.toast(ex.message, 'error'); }
  },
  'of-paste-teachers': () => {
    const rate = F.ratesFor(S.settings.rates, thisMonth());
    openForm({
      title: 'لصق قائمة مدرسين', wide: true, submitLabel: 'معاينة وحفظ',
      fields: [
        { id: 'i', type: 'info', html: `كل مدرس في سطر: الاسم ثم الأجر التأميني (صفر لغير المؤمن عليه) ثم إجمالي الاستحقاق شاملاً البدلات الثابتة. الاسم المسجل من قبل يُحدَّث ولا يتكرر.${rate && +rate.employeeInsPct ? '' : '<br><b>لم تُدخل نسبة التأمينات بعد:</b> لن تُخصم حصة الموظف حتى تضيفها من الإعدادات ← الضرائب والتأمينات.'}` },
        { id: 'text', label: 'القائمة', type: 'textarea', rows: 12, required: true, wide: true },
        { id: 'min', label: 'الحد الأدنى للأجر التأميني', type: 'number', min: 0, value: (rate && rate.insMin) || '', help: 'من يقل أجره التأميني عنه يُرفع إليه' }
      ],
      onSubmit: (v) => {
        const { rows, errors } = L.parseTeacherList(v.text, v.min);
        if (errors.length) throw new Error(errors.join(' — '));
        const same = (r) => S.employees.filter(e => L.norm(e.name) === L.norm(r.name)), twice = rows.find(r => same(r).length > 1);
        if (twice) throw new Error(`يوجد أكثر من موظف باسم ${twice.name}. عدّله من بياناته`);
        if (!confirm(`حفظ ${rows.length} مدرس بإجمالي ${moneyText(F.sum(rows, r => r.total))}؟\n\n${rows.map(r => `• ${r.name}: ${plain(r.total)}${r.insured ? ` — تأميني ${plain(r.insuranceWage)}` : ''}${same(r).length ? ' (تحديث)' : ''}`).join('\n')}`)) return core.STAY;
        return run(rows.map(r => {
          const [old] = same(r), data = { baseSalary: r.total, allowances: 0, payType: 'monthly', insured: r.insured, insuranceWage: r.insuranceWage, insurance: 0 };
          if (old) return { op: 'update', col: 'employees', id: old._id, data: Object.assign(data, F.staffGroup(old) === 'teachers' ? {} : { jobTitle: 'مدرس' }) };
          return { op: 'add', col: 'employees', data: Object.assign(data, { name: r.name, jobTitle: 'مدرس', active: true, paymentMethod: 'نقدي', deductAbsence: false }) };
        }), `تم حفظ ${rows.length} مدرس`);
      }
    });
  },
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
      { id: 'dcat', label: 'البند', type: 'select', options: core.ui.list('deductions', F.DEDUCTION_CATEGORIES), showIf: v => v.kind === 'deduction' },
      { id: 'bcat', label: 'البند', type: 'select', options: core.ui.list('bonuses', F.BONUS_CATEGORIES), showIf: v => v.kind === 'bonus' },
      { id: 'amount', label: 'المبلغ', type: 'number', required: true },
      { id: 'month', label: 'يُحتسب في شهر', type: 'month', value: core.ui.month('adjMonth'), required: true },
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
      { id: 'method', label: 'طريقة الصرف', type: 'select', options: core.ui.list('methods', F.PAYMENT_METHODS), showIf: v => v.withTx }, accountField(v => v.withTx)
    ],
    onSubmit: (v) => {
      const emp = S.employees.find(e => e._id === v.employeeId);
      const advId = DB.newId('advances');
      const ops = [{ op: 'add', col: 'advances', id: advId, data: { employeeId: emp._id, employeeUid: emp.uid || '', name: emp.name, amount: v.amount, installments: parseInt(v.installments, 10) || 1, startMonth: v.startMonth, status: 'Active', date: today() } }];
      if (v.withTx) ops.push({ op: 'add', col: 'transactions', data: advanceTx(v, emp, advId) });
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
    const month = core.ui.month('payMonth');
    if (payrollLocked(month)) return ctx.toast('الكشف معتمد بالفعل. أعد فتحه أولاً.', 'warning');
    const l = computeMonthPayroll(month).lines[+el.dataset.idx];
    if (!l || !l.absence || !l.absence.days) return;
    const a = l.absence;
    if (!confirm(`خصم غياب ${l.name}: ${a.days} يوم × ${moneyText(l.dailyRate)} = ${moneyText(a.amount)} من مرتب ${F.monthLabel(month)}؟`)) return;
    run([{ op: 'add', col: 'adjustments', data: { employeeId: l.employeeId, employeeUid: l.employeeUid || '', name: l.name, kind: 'deduction', category: 'غياب', amount: a.amount, month,
      reason: `${a.days} يوم: ${a.dates.map(shortDay).join('، ')}` } }], 'تمت إضافة خصم الغياب').then(afterSave).catch(e => ctx.toast(e.message, 'error'));
  },
  'of-approve-payroll': async () => {
    const month = core.ui.month('payMonth');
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
    const month = core.ui.month('payMonth');
    const p = S.payrolls.find(x => x.month === month);
    if (!p || p.status === 'paid') return;
    if (!confirm('إعادة فتح الكشف؟ سيتم حذف القسائم الصادرة ويمكنك تعديل البيانات ثم الاعتماد من جديد.')) return;
    const ops = [{ op: 'delete', col: 'payrolls', id: month }];
    p.lines.forEach(l => ops.push({ op: 'delete', col: 'payslips', id: `${month}_${l.employeeId}` }));
    try { afterSave(await run(ops, 'تمت إعادة فتح الكشف')); } catch (e) { ctx.toast(e.message, 'error'); }
  },
  'of-pay-payroll': () => {
    const month = core.ui.month('payMonth');
    const p = S.payrolls.find(x => x.month === month);
    if (!p) return;
    const post = L.payrollPosting(p, S.employees, null);
    openForm({
      title: `صرف مرتبات ${F.monthLabel(month)} — ${money(p.totals.net)}`, submitLabel: 'تأكيد الصرف',
      fields: [
        { id: 'date', label: 'تاريخ الصرف', type: 'date', value: today(), required: true },
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: core.ui.list('methods', F.PAYMENT_METHODS), value: 'نقدي' },
        accountField(), { id: 'reference', label: 'المرجع', type: 'text' },
        ...(post.missing.length ? [{ id: 'm', type: 'info', html: `<b>${post.missing.length} موظف بلا توزيع محفوظ:</b> ${esc(post.missing.join('، '))}.<br>اختر أين يُحمَّل مرتبهم. لحفظه دائماً: بيانات الموظف ← توزيع التكلفة.` },
          ...(core.ui.projects().length ? [{ id: 'projectId', label: 'المشروع', type: 'select', options: core.ui.projects().map(x => [x._id, x.name]) }, { id: 'funderId', label: 'الممول', type: 'select', options: [...new Map(core.ui.projects().flatMap(x => core.ui.funders(x._id))).entries()], value: L.ORG }, { id: 'itemId', label: 'البند', type: 'select', options: core.ui.items('expense').map(i => [i._id, i.name]), value: 'i501' }] : [])] : [])
      ],
      onSubmit: (v) => {
        if (v.projectId && !core.ui.funders(v.projectId).some(([f]) => f === v.funderId)) throw new Error('هذا الممول غير مضاف للمشروع المختار');
        const full = L.payrollPosting(p, S.employees, v.projectId ? { projectId: v.projectId, itemId: v.itemId, funderId: v.funderId, tripItemId: 'i401' } : null);
        const txId = DB.newId('transactions');
        const ops = [
          { op: 'update', col: 'payrolls', id: month, data: { status: 'paid', paidDate: v.date, paidAt: v.date, transactionId: txId } },
          { op: 'add', col: 'transactions', id: txId, data: { date: v.date, period: month, type: 'expense', category: 'مرتبات', amount: full.amount, accountId: v.accountId, voucherNo: core.cash.nextVoucher(), lines: full.lines, offsets: full.offsets, party: `${p.totals.employees} موظف`, method: v.method, reference: v.reference, description: `مرتبات شهر ${F.monthLabel(month)}`, source: { kind: 'payroll', id: month } } }
        ];
        p.lines.forEach(l => ops.push({ op: 'update', col: 'payslips', id: `${month}_${l.employeeId}`, data: { status: 'paid' } }));
        return run(ops, 'تم تسجيل صرف المرتبات في الخزينة', 'payPayroll');
      }
    });
  },
  'of-print-payroll': () => {
    const d = currentPayrollData(), tab = payTab(), month = F.monthLabel(d.month);
    if (tab === 'bank') return core.ui.printModel(M.bankModel(core.ui.data(), d));
    if (tab === 'drivers') {
      const list = M.sheetsOf(driversModel(d));
      if (!list.length) return ctx.toast('لا يوجد سائقون في هذا الكشف', 'warning');
      return printPages(list.map(m => ({ title: esc(m.title), inner: core.ui.modelHTML(m), sign: m.signatures[0] })));
    }
    const p = F.payrollPart(d, l => F.staffGroup(l) === tab);
    printDoc(`كشف مرتبات ${F.STAFF_GROUPS[tab]} عن شهر ${month}`, `<table class="report-table">
      <thead><tr><th>م</th><th>الاسم</th><th>الوظيفة</th><th>الإجمالي</th><th>الخصومات</th><th>الصافي</th><th>التوقيع</th></tr></thead>
      <tbody>${p.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}</td><td>${esc(l.jobTitle)}</td><td>${money(l.gross)}</td><td>${money(l.deductions)}</td><td><b>${money(l.net)}</b></td><td style="width:18%"></td></tr>`).join('')}
      <tr style="font-weight:900;"><td colspan="3">الإجمالي</td><td>${money(p.totals.gross)}</td><td>${money(p.totals.deductions)}</td><td>${money(p.totals.net)}</td><td></td></tr></tbody></table>
      <p><b>صافي الإجمالي:</b> ${esc(F.amountInWords(p.totals.net))}</p>`);
  },
  'of-pay-tab': (el) => { UI.payTab = el.dataset.tab; core.refresh(true); },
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
  /** بطاقات «يحتاج منك»: تفتح الشاشة بالفلتر المناسب */
  'fin-kpi': (el) => kpiModal(el.dataset.k, el.dataset.tab),
  'fin-kpi-open': (el) => { ctx.closeModal('office-modal'); UI.txAccount = el.dataset.id || ''; UI.chState = ''; UI.fState = ''; core.open(el.dataset.panel); },
  'fin-task': (el) => { const d = el.dataset; if (d.key) UI[d.key] = d.val; if (d.key2) UI[d.key2] = d.val2; if (d.tab) UI.setTab = d.tab; core.open(d.panel, !!d.tab); }
};

/** السلفة خروج نقدية وليست تكلفة مشروع: تُسترد من المرتبات */
const advanceTx = (v, emp, advId) => ({ date: today(), period: today().slice(0, 7), type: 'expense', category: 'سلف', amount: v.amount, party: emp.name, method: v.method, accountId: v.accountId || core.ui.defaultAccount(), voucherNo: core.cash.nextVoucher(), description: `سلفة على ${v.installments} أقساط`, lines: [], offsets: [{ kind: 'advance', amount: -F.round2(v.amount) }], source: { kind: 'advance', id: advId } });
const accountField = (more) => ({ id: 'accountId', label: 'دُفع من', type: 'select', options: core.ui.accountOptions(), value: core.ui.defaultAccount(), showIf: more });

function decision(status, note) {
  return { status, decisionNote: note || '', decidedByName: me.name, decidedDate: today() };
}

function claimForm(uid, name) {
  openForm({
    title: uid === me.uid ? 'مطالبة مالية جديدة' : `مطالبة مالية باسم ${esc(name)}`,
    fields: [
      { id: 'date', label: 'تاريخ المصروف', type: 'date', value: today(), required: true },
      { id: 'category', label: 'البند', type: 'select', options: core.ui.list('claims', F.CLAIM_CATEGORIES), required: true },
      { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true },
      { id: 'description', label: 'الوصف (ما الذي تم صرفه ولماذا)', type: 'textarea', required: true },
      core.ui.attachField({ label: 'الفاتورة أو المستند', name: () => `فاتورة ${$('of-f-category').value}` })
    ],
    submitLabel: 'إرسال المطالبة', wide: true,
    onSubmit: (v) => { const id = DB.newId('claims'); return run([{ op: 'add', col: 'claims', id, data: { ...core.ui.docMeta(v.files), date: v.date, category: v.category, amount: v.amount, description: v.description, requesterUid: uid, requesterName: name, status: 'Pending' } }, ...core.ui.attachOps(v.files, 'claims', id)], 'تم إرسال المطالبة', 'newClaim'); }
  });
}

/** توزيع تكلفة الموظف على المشاريع والممولين بالنسبة */
function allocationField(e) {
  const ui = core.ui, list = ((e && e.allocation) || []).map(a => Object.assign({}, a));
  let box = null;
  const read = () => list.forEach((a, i) => box.querySelectorAll(`[data-k="${i}"]`).forEach(x => { a[x.dataset.f] = x.value; }));
  const draw = () => {
    box.innerHTML = list.map((a, i) => `<div class="fin-line split alloc"><select class="input-field" data-k="${i}" data-f="projectId" aria-label="المشروع">${options(ui.projects().map(p => [p._id, p.name]), a.projectId)}</select><select class="input-field" data-k="${i}" data-f="itemId" aria-label="البند">${options(ui.items('expense').map(x => [x._id, x.name]), a.itemId)}</select><select class="input-field" data-k="${i}" data-f="funderId" aria-label="الممول">${options(ui.funders(a.projectId), a.funderId)}</select><input class="input-field" inputmode="decimal" data-k="${i}" data-f="pct" value="${esc(a.pct)}" placeholder="%" aria-label="النسبة"><button type="button" class="icon-btn mini" data-del="${i}" aria-label="حذف" style="color:var(--danger)"><i class="fas fa-times"></i></button></div>`).join('') + `<button type="button" class="btn btn-outline btn-sm" data-add><i class="fas fa-plus"></i> ${list.length ? 'جهة أخرى' : 'تحديد المشروع والممول'}</button>`;
  };
  return {
    id: 'allocation', label: 'توزيع تكلفته على المشاريع', type: 'custom', wide: true, html: () => '<div id="al-box"></div><small class="muted-note">يُستخدم تلقائياً عند صرف المرتبات. مجموع النسب 100%.</small>',
    mount: () => {
      box = $('al-box'); draw();
      box.addEventListener('change', (ev) => { read(); if (ev.target.dataset.f === 'projectId') draw(); });
      box.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (!b) return; read(); if (b.dataset.del) list.splice(+b.dataset.del, 1); else { const p = ui.projects()[0]; if (!p) return ctx.toast('أضف مشروعاً أولاً من الإعدادات', 'warning'); const pay = $('of-f-payType'); list.push({ projectId: p._id, itemId: pay && pay.value === 'trip' ? 'i401' : 'i501', funderId: ui.funders(p._id)[0][0], pct: Math.max(0, 100 - F.sum(list, a => L.parseNum(a.pct))) }); } draw(); });
    },
    read: () => { read(); return list.map(a => ({ projectId: a.projectId, itemId: a.itemId, funderId: a.funderId, pct: L.parseNum(a.pct) || 0 })); }
  };
}

function employeeForm(e) {
  const users = ctx.getUsers();
  const linked = new Set(S.employees.filter(x => !e || x._id !== e._id).map(x => x.uid).filter(Boolean));
  openForm({
    title: e ? `ملف الموظف: ${esc(e.name)}` : 'موظف جديد',
    fields: [
      { id: 'name', label: 'الاسم', type: 'text', value: e ? e.name : '', required: true },
      { id: 'uid', label: 'مرتبط بحساب في التطبيق', type: 'select', options: [['', 'بدون حساب'], ...users.filter(u => !linked.has(u.uid)).map(u => [u.uid, `${u.name} (${u.username || ''})`])], value: e ? e.uid || '' : '', help: 'الربط يسمح للموظف برؤية قسائم مرتبه، ويُستخدم لحساب غيابه من سجلات الحضور' },
      { id: 'jobTitle', label: 'الوظيفة', type: 'text', value: e ? e.jobTitle || '' : '', suggest: ['مدرس', 'سائق', 'عامل'], help: 'تحدد كشف المرتبات: مدرس أو سائق، وما عداهما في كشف العمال' },
      { id: 'department', label: 'القسم / البرنامج', type: 'text', value: e ? e.department || '' : '' },
      { id: 'hireDate', label: 'تاريخ التعيين', type: 'date', value: e ? e.hireDate || '' : '' },
      { id: 'nationalId', label: 'الرقم القومي', type: 'text', value: e ? e.nationalId || '' : '', dir: 'ltr' },
      { id: 'phone', label: 'الهاتف', type: 'tel', value: e ? e.phone || '' : '', dir: 'ltr' },
      { id: 'payType', label: 'طريقة حساب الأجر', type: 'select', options: Object.entries(PAY_TYPES), value: e ? e.payType || 'monthly' : 'monthly', help: 'السائق يُحسب أجره من «حضور السائقين»: عدد المرات × سعر الخط' },
      { id: 'baseSalary', label: 'الراتب الأساسي الشهري', type: 'number', value: e ? e.baseSalary || 0 : 0, min: 0, showIf: v => v.payType === 'monthly', help: e && F.salaryFor(e, thisMonth()) !== F.round2(e.baseSalary) ? `بعد الزيادة السنوية. الساري هذا الشهر: ${moneyText(F.salaryFor(e, thisMonth()))}` : '' },
      { id: 'allowances', label: 'بدلات ثابتة شهرية', type: 'number', value: e ? e.allowances || 0 : 0, min: 0 },
      { id: 'insured', label: 'مؤمن عليه (بنسب الإعدادات)', type: 'checkbox', value: e ? !!e.insured : false },
      { id: 'insuranceNumber', label: 'الرقم التأميني', type: 'text', value: e ? e.insuranceNumber || '' : '', dir: 'ltr', showIf: v => v.insured },
      { id: 'insuranceWage', label: 'الأجر التأميني', type: 'number', value: e ? e.insuranceWage || 0 : 0, min: 0, showIf: v => v.insured, help: 'صفر = الراتب الأساسي' },
      { id: 'insurance', label: 'استقطاع تأمينات شهري ثابت', type: 'number', value: e ? e.insurance || 0 : 0, min: 0, showIf: v => !v.insured },
      { id: 'taxable', label: 'تُخصم منه ضريبة كسب العمل', type: 'checkbox', value: e ? !!e.taxable : false },
      { id: 'taxFixed', label: 'ضريبة شهرية ثابتة', type: 'number', value: e ? e.taxFixed || 0 : 0, min: 0, showIf: v => v.taxable, help: 'صفر = تُحسب من شرائح الإعدادات' },
      allocationField(e),
      { id: 'paymentMethod', label: 'طريقة صرف المرتب', type: 'select', options: core.ui.list('methods', F.PAYMENT_METHODS), value: e ? e.paymentMethod || 'نقدي' : 'نقدي' },
      { id: 'account', label: 'رقم الحساب / المحفظة', type: 'text', value: e ? e.account || '' : '', dir: 'ltr' },
      { id: 'deductAbsence', label: 'خصم أيام الغياب تلقائياً من سجلات الحضور', type: 'checkbox', value: e ? !!e.deductAbsence : false },
      { id: 'active', label: 'على رأس العمل', type: 'checkbox', value: e ? e.active !== false : true },
      { id: 'notes', label: 'ملاحظات', type: 'textarea', value: e ? e.notes || '' : '' }
    ],
    onSubmit: (v) => { if (v.allocation.length && F.round2(F.sum(v.allocation, a => a.pct)) !== 100) throw new Error('مجموع نسب توزيع التكلفة يجب أن يساوي 100%'); return run([e ? { op: 'update', col: 'employees', id: e._id, data: Object.assign(v, { baseSalary: +v.baseSalary || 0 }) } : { op: 'add', col: 'employees', data: v }], 'تم حفظ ملف الموظف'); }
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
