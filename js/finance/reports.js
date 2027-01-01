/* =========================================================
   التقارير: فلتر واحد لكل التقارير، وكل تقرير على الشاشة ومطبوع وExcel
   ========================================================= */
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';
import { RECEIPT_BOOKS } from './defaults.js';

/** [المعرف، الاسم، الأيقونة، الفلاتر المستخدمة، دالة البناء، بلا فترة] */
const CATALOG = [
  ['عام', [
    ['full', 'التقرير الشامل للفترة', 'fa-layer-group', ['project'], (D, f) => M.comprehensive(D, f)],
    ['annual', 'التسوية السنوية', 'fa-calendar-check', ['project', 'funder'], (D, f) => M.annualSettlement(D, { projects: D.projects.some(p => !f.projectId || p._id === f.projectId) ? D.projects.filter(p => !f.projectId || p._id === f.projectId) : [{ _id: '', name: 'المشروع', funders: [] }], year: (f.end || '').slice(0, 4) || f.year, funderId: f.funderId || 'all' })]]],
  ['المشاريع', [
    ['projects', 'مصروفات المشاريع بالبنود', 'fa-diagram-project', ['project', 'funder', 'item'], M.projectsSummary], ['months', 'مقارنة الشهور', 'fa-chart-column', ['project', 'funder', 'item'], M.monthsCompare],
    ['expenses', 'تفصيل المصروفات', 'fa-list-ul', ['project', 'funder', 'item'], M.expenseDetail]]],
  ['الحسابات والتبرعات', [
    ['balances', 'أرصدة الحسابات', 'fa-scale-balanced', [], M.balances], ['account', 'كشف حساب', 'fa-file-lines', ['account'], M.accountModel], ['income', 'تفصيل الإيرادات', 'fa-arrow-trend-up', ['account'], M.incomeDetail],
    ['receipts', 'سجل الإيصالات', 'fa-receipt', ['book', 'party'], M.receiptRegister], ['donors', 'كشف المتبرعين', 'fa-hand-holding-heart', [], M.topDonors], ['missing', 'الأرقام الناقصة والملغاة', 'fa-hashtag', [], (D) => M.missingReceipts(D), true]]],
  ['الشيكات', [
    ['cheques', 'دفتر الشيكات', 'fa-money-check', ['project', 'funder'], M.chequeRegister], ['matching', 'مطابقة الشيكات بالتسويات', 'fa-link', ['project', 'funder'], M.matching]]],
  ['المرتبات والالتزامات', [
    ['employees', 'إجمالي مرتبات الموظفين', 'fa-users', [], M.employeesReport], ['employee', 'كشف موظف', 'fa-user', ['employee'], M.employeeMonths], ['claims', 'المطالبات المالية', 'fa-file-invoice-dollar', [], M.claimsModel], ['advances', 'السلف', 'fa-hand-holding-dollar', [], (D) => M.advancesModel(D), true],
    ['tax', 'الضرائب والتأمينات', 'fa-percent', [], M.taxInsurance], ['trips', 'كشف السائقين', 'fa-van-shuttle', [], (D, f) => M.tripsModel(D, (f.end || f.start).slice(0, 7))], ['assets', 'العهد والأصول', 'fa-laptop', [], (D) => M.assetsModel(D), true]]],
  ['المراجعة', [
    ['open', 'حركات تحتاج توزيعاً', 'fa-circle-question', [], M.unallocatedModel], ['nodoc', 'مصروفات بلا مستند', 'fa-image', [], M.noDocModel], ['void', 'الحركات الملغاة', 'fa-ban', [], M.voidedModel]]]
];
const find = (id) => CATALOG.flatMap(([, l]) => l).find(r => r[0] === id);

export function initReports(core) {
  const { S, UI, ui, esc, options, btn } = core;
  const filters = () => Object.assign({ projectId: UI.rpProject || undefined, funderId: UI.rpFunder || undefined, itemId: UI.rpItem || undefined, accountId: UI.rpAccount || undefined, book: UI.rpBook || undefined, partyId: UI.rpParty || undefined, employeeId: UI.rpEmployee || (S.employees[0] || {})._id, year: ui.year() }, ui.range('year'));
  const build = (id = UI.report) => { const r = find(id); if (!r) return null; const f = filters(); const use = Object.assign({ start: f.start, end: f.end, year: f.year }, ...r[3].map(k => ({ [`${k === 'book' ? 'book' : k + 'Id'}`]: f[k === 'book' ? 'book' : k + 'Id'] }))); return r[4](ui.data(), use); };
  const sel = (key, label, list) => `<select class="input-field" data-of-change="${key}" aria-label="${label}">${options(list, UI[key])}</select>`;
  const controls = {
    project: () => sel('rpProject', 'المشروع', [['', 'كل المشاريع'], ...ui.projects(true).map(p => [p._id, p.name])]),
    funder: () => sel('rpFunder', 'الممول', [['', 'كل الجهات'], ...new Map(ui.projects(true).flatMap(p => ui.funders(p._id))).entries()]),
    item: () => sel('rpItem', 'البند', [['', 'كل البنود'], ...ui.items('expense', true).map(i => [i._id, i.name])]), account: () => sel('rpAccount', 'الحساب', [['', 'كل الحسابات'], ...ui.accounts(true).map(a => [a._id, a.name])]),
    book: () => sel('rpBook', 'الدفتر', [['', 'كل الدفاتر'], ...Object.entries(RECEIPT_BOOKS)]), party: () => sel('rpParty', 'المتبرع', [['', 'كل المتبرعين'], ...ui.parties('donor').map(p => [p._id, p.name])]), employee: () => sel('rpEmployee', 'الموظف', S.employees.map(e => [e._id, e.name]))
  };
  const panels = {
    reports: {
      body: () => {
        const r = find(UI.report);
        if (!r) return CATALOG.map(([g, list]) => `<h4 class="office-group">${esc(g)}</h4><div class="office-grid">${list.map(([id, name, icon]) => `<button class="office-tile" data-action="rp-open" data-id="${id}"><i class="fas ${icon}"></i><span class="tile-text"><span class="tile-title">${esc(name)}</span></span></button>`).join('')}</div>`).join('') + yearHTML();
        const m = build();
        return `<div class="fin-report-head"><button class="btn btn-outline btn-sm" data-action="rp-open" data-id=""><i class="fas fa-arrow-right"></i> كل التقارير</button><h4>${esc(r[1])}</h4></div>
          ${r[5] ? '' : ui.rangeBar('year')}${r[3].length ? `<div class="office-toolbar">${r[3].map(k => controls[k]()).join('')}</div>` : ''}<div class="btn-row">${btn('rp-xl', 'Excel', 'fa-file-excel', 'btn-success')}${btn('rp-print', 'طباعة / PDF', 'fa-print', 'btn-outline')}</div>${ui.sheetsHTML(m)}`;
      }
    }
  };
  /** ملخص سنة العمل أسفل قائمة التقارير */
  function yearHTML() {
    const y = ui.year(), months = F.monthlySummary(S.transactions, y), max = Math.max(1, ...months.map(m => Math.max(m.income, m.expense)));
    const inc = F.sum(months, m => m.income), exp = F.sum(months, m => m.expense);
    return `<h4 class="office-group">سنة ${y} في نظرة</h4><div class="office-summary four"><div class="stat-item"><span class="value small pos">${core.money(inc)}</span><span class="label">الإيرادات</span></div><div class="stat-item"><span class="value small neg">${core.money(exp)}</span><span class="label">المصروفات</span></div><div class="stat-item"><span class="value small">${core.money(inc - exp)}</span><span class="label">الفائض / العجز</span></div></div>
      <div class="fin-year" role="img" aria-label="الإيرادات والمصروفات لكل شهر"><div class="fin-legend"><span><i class="in"></i>إيرادات</span><span><i class="out"></i>مصروفات</span></div>${months.map(m => `<div title="${esc(F.monthLabel(m.month))}: إيرادات ${core.plain(m.income)}، مصروفات ${core.plain(m.expense)}"><span><i class="in" style="height:${m.income / max * 100}%"></i><i class="out" style="height:${m.expense / max * 100}%"></i></span><small>${esc(F.monthLabel(m.month).split(' ')[0])}</small></div>`).join('')}</div>`;
  }
  const actions = {
    'rp-open': (el) => { UI.report = el.dataset.id; core.refresh(); window.scrollTo({ top: 0 }); },
    'rp-xl': () => ui.excel(build()), 'rp-print': () => ui.printModel(build()),
    'fin-preset': (el) => { ui.remember({ preset: el.dataset.p }); UI.fMore = 1; core.refresh(true); }
  };
  return { panels, actions, build };
}
