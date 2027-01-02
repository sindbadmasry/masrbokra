/* =========================================================
   نماذج التقارير المالية (دوال خالصة)
   النموذج الواحد يُعرض على الشاشة ويُطبع ويُصدَّر Excel، فلا تختلف الأرقام
   ========================================================= */
import * as F from '../finance.js';
import * as L from './ledger.js';
import { RECEIPT_BOOKS, CHEQUE_STATUS, ACCOUNT_TYPES } from './defaults.js';

const { round2, sum, monthLabel } = F;
const dmy = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(iso || '') ? iso.split('-').reverse().join('/') : iso || '';
export const rangeText = (f) => !f.start && !f.end ? 'كل الفترات' : f.start === f.end ? `يوم ${dmy(f.start)}` : `من ${dmy(f.start)} إلى ${dmy(f.end)}`;
const MONTHS = F.monthLabel ? Array.from({ length: 12 }, (_, i) => F.monthLabel(`2000-${String(i + 1).padStart(2, '0')}`).replace(/\s*\d+.*$/, '')) : [];

export function namesOf(D) {
  const find = (list) => { const m = new Map((list || []).map(x => [x._id, x])); return (id) => m.get(id); };
  const item = find(D.items), project = find(D.projects), party = find(D.parties), account = find(D.accounts), employee = find(D.employees);
  return {
    item: (id) => (item(id) || { name: id ? 'بند محذوف' : '' }).name, itemCode: (id) => (item(id) || {}).code || '',
    project: (id) => (project(id) || { name: id ? 'مشروع محذوف' : '' }).name,
    funder: (id) => !id || id === L.ORG ? L.ORG_NAME : (party(id) || { name: 'ممول محذوف' }).name,
    party: (id) => (party(id) || {}).name || '', account: (id) => (account(id) || (D.accounts || []).find(a => a._id === D.settings.defaultAccountId) || { name: 'الخزنة' }).name,
    employee: (id) => (employee(id) || { name: '—' }).name
  };
}

const signs = (s = {}) => [{ label: s.accountantTitle || 'المحاسب', name: s.accountant }, { label: s.financeOfficerTitle || 'المسؤول المالي', name: s.financeOfficer }, { label: s.chairmanTitle || 'يعتمد، رئيس مجلس الإدارة', name: s.chairman }];
const inRange = (d, f) => (!f.start || d >= f.start) && (!f.end || d <= f.end);
const monthIn = (m, f) => (!f.start || m >= f.start.slice(0, 7)) && (!f.end || m <= f.end.slice(0, 7));
const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || F.createdMillis(a) - F.createdMillis(b);
const num = (rows) => rows.map((r, i) => Object.assign({ n: i + 1 }, r));
const proj = (name) => /^مشروع/.test(name) ? name : `مشروع ${name}`;
const OUT = 'خارج الميزانية';
/** «المصاريف الإدارية (10%)» */
export const adminLabel = (pct, name = 'المصاريف الإدارية') => +pct ? `${name} (${round2(pct)}%)` : name;
const N = { key: 'n', label: 'م', type: 'int', width: 6 };
const settlementFor = (D, project, period) => L.settlementOf({ project, period, transactions: D.transactions, items: D.items, parties: D.parties, settlement: (D.settlements || []).find(s => s._id === L.settlementId(project._id, period)) });
const statusText = (s) => s.status === 'approved' ? `معتمدة${s.revision > 1 ? ` (مراجعة ${s.revision})` : ''}` : 'مسودة';

/* ---------------- التسويات ---------------- */

/** نسخة الممول: مبالغه وحده ومعها المصاريف الإدارية */
export function funderSettlement(D, { project, period, funderId }) {
  const s = settlementFor(D, project, period);
  const f = s.funders.find(x => x.id === funderId) || { id: funderId, name: namesOf(D).funder(funderId), adminPct: 0 };
  const t = s.totals[funderId] || L.dueOf(0, f.adminPct);
  const rows = num(s.rows.filter(r => r.cells[funderId]).map(r => ({ code: r.code, item: r.name, amount: r.cells[funderId], note: r.over[funderId] || '', _go: { itemId: r.itemId, funderId, period, projectId: project._id } })));
  return {
    fileName: `تسوية - ${project.name} - ${f.name} - ${monthLabel(period)}`,
    title: `تسوية شهر ${monthLabel(period)}`, subtitle: `${proj(project.name)} — ${f.name}`, onePage: true, name: 'التسوية',
    kpis: t.admin || t.adminPct ? [{ label: 'إجمالي المصروفات', v: t.subtotal, f: X => X.total('amount') }, { label: adminLabel(t.adminPct), v: t.admin, f: X => X.foot('admin', 'amount') }, { label: 'الإجمالي المستحق', v: t.due, f: X => X.foot('due', 'amount') }] : [{ label: 'الإجمالي المستحق', v: t.due, f: X => X.total('amount') }],
    meta: [['المشروع', project.name], ['الممول', f.name]],
    tables: [{
      id: 'main', totalLabel: t.admin || t.adminPct ? 'إجمالي المصروفات' : 'الإجمالي المستحق',
      columns: [N, { key: 'code', label: 'الكود', type: 'code' }, { key: 'item', label: 'البند', width: 34 }, { key: 'amount', label: 'المبلغ (ج.م)', type: 'money', total: true, width: 18 }, { key: 'note', label: 'ملاحظات', width: 26 }],
      rows,
      footer: !t.admin && !t.adminPct ? [] : [{ id: 'admin', label: adminLabel(t.adminPct), cells: { amount: { v: t.admin, f: X => `ROUND(${X.total('amount')}*${+t.adminPct || 0}/100,2)` } } },
        { id: 'due', label: 'الإجمالي المستحق', strong: true, cells: { amount: { v: t.due, f: X => `${X.total('amount')}+${X.foot('admin', 'amount')}` } } }]
    }],
    words: `فقط وقدره: ${F.amountInWords(t.due)}`, signatures: signs(D.settings)
  };
}

/** نسخة الشؤون: كل الجهات والجمعية، بلا مصاريف إدارية */
export function fullSettlement(D, { project, period }) {
  const s = settlementFor(D, project, period);
  const keyOf = (i) => `f${i}`;
  const rows = num(s.rows.map(r => Object.assign({ code: r.code, item: r.name, total: r.total, _go: { itemId: r.itemId, period, projectId: project._id } }, Object.fromEntries(s.funders.map((f, i) => [keyOf(i), r.cells[f.id] || 0])))));
  const first = keyOf(0), last = keyOf(s.funders.length - 1);
  const penalties = sum(D.transactions.filter(t => L.isLive(t) && L.periodOf(t) === period && (t.lines || []).some(l => l.projectId === project._id)).flatMap(t => t.offsets || []).filter(o => o.kind === 'penalty'), o => o.amount);
  return {
    fileName: `تسوية كاملة - ${project.name} - ${monthLabel(period)}`,
    title: `تسوية شهر ${monthLabel(period)} — كل الجهات`, subtitle: `${proj(project.name)}`, name: 'التسوية الكاملة', onePage: true, portrait: s.funders.length <= 3,
    kpis: [...s.funders.slice(0, 3).map((f, i) => ({ label: f.name, v: s.totals[f.id].subtotal, f: X => X.total(keyOf(i)) })), { label: 'الإجمالي', v: s.total, f: X => X.total('total') }],
    meta: [['المشروع', project.name]],
    tables: [{
      id: 'main',
      columns: [N, { key: 'code', label: 'الكود', type: 'code' }, { key: 'item', label: 'البند', width: 32 }, ...s.funders.map((f, i) => ({ key: keyOf(i), label: f.name, type: 'money', total: true, width: 17 })),
        { key: 'total', label: 'الإجمالي', type: 'money', total: true, strong: true, width: 17, f: X => `SUM(${X.c(first)}:${X.c(last)})` }],
      rows
    }],
    notes: [penalties ? `جزاءات محتجزة من مرتبات الشهر ولم تُنقص التكلفة: ${penalties.toFixed(2)} ج.م` : '', ...s.rows.flatMap(r => Object.entries(r.over).map(([fid, why]) => `تعديل يدوي — ${r.name} (${namesOf(D).funder(fid)}): المحسوب ${(r.computed && r.computed[fid] || 0).toFixed(2)}، السبب: ${why || '-'}`))],
    words: `فقط وقدره: ${F.amountInWords(s.total)}`, signatures: signs(D.settings)
  };
}

/** التسوية السنوية: ملخص ثم ورقة لكل مشروع */
export function annualSettlement(D, { projects, year, funderId = 'all' }) {
  const all = projects.map(project => L.annualOf(Object.assign({}, D, { project, year, funderId })));
  const used = all.filter(a => a.rows.length || a.totals.paid);
  const list = used.length ? used : all.slice(0, 1);
  const who = list[0] ? list[0].funderName : '';
  const net = (v) => v < 0 ? 'مستحق للجمعية' : v > 0 ? 'مقدم من الممول' : 'مسدد';
  const summary = {
    title: `ملخص التسوية السنوية ${year}`, subtitle: who, name: 'ملخص',
    kpis: [['المستحق على الممولين', 'claim'], ['المحصّل بالشيكات', 'paid'], ['الصافي', 'net']].map(([label, k]) => ({ label, v: sum(list, a => a.totals[k]), f: X => X.total(k) })),
    tables: [{ id: 'main', columns: [N, { key: 'project', label: 'المشروع', width: 32 }, { key: 'subtotal', label: 'المصروفات', type: 'money', total: true }, { key: 'claim', label: 'المستحق', type: 'money', total: true }, { key: 'paid', label: 'الشيكات', type: 'money', total: true }, { key: 'net', label: 'الصافي', type: 'money', total: true, strong: true, f: X => `${X.c('paid')}-${X.c('claim')}` }, { key: 'state', label: 'الموقف' }],
      rows: num(list.map(a => ({ project: a.project.name, subtotal: a.totals.subtotal, claim: a.totals.claim, paid: a.totals.paid, net: a.totals.net, state: net(a.totals.net) }))) }],
    notes: ['الصافي = الشيكات − المستحق. السالب (بين قوسين) مبلغ مستحق للجمعية، والموجب مقدم من الممول.'], signatures: signs(D.settings)
  };
  return { fileName: `التسوية السنوية - ${list.length === 1 ? list[0].project.name : 'كل المشاريع'} - ${who} - ${year}`, title: `التسوية السنوية ${year}`, sheets: list.length > 1 ? [summary, ...list.map(a => annualSheet(D, a))] : list.map(a => annualSheet(D, a)) };
}

function annualSheet(D, a) {
  const m = (arr) => Object.fromEntries(arr.map((v, i) => [`m${i}`, v]));
  const keys = a.periods.map((_, i) => `m${i}`);
  const cells = (arr, total, fn, totalFn) => Object.assign(Object.fromEntries(keys.map((k, i) => [k, { v: arr[i], f: X => fn(X, k, i) }])), { total: { v: total, f: totalFn || (X => X.rowNo && `SUM(${X.self.replace(/[A-Z]+/, 'B')}:${X.self.replace(/[A-Z]+/, 'M')})`) } });
  const one = a.adminPct !== null, withAdmin = !!(a.adminPct || a.totals.admin);
  // شهر اعتُمد بنسبة أخرى: تبقى قيمته المعتمدة لا معادلة بالنسبة الحالية
  const adminF = (X, k, i) => Math.abs(round2(a.subtotal[i] * (+a.adminPct || 0) / 100) - a.admin[i]) < 0.005 ? `ROUND(${X.total(k)}*${+a.adminPct || 0}/100,2)` : null;
  const footer = [];
  if (one && !withAdmin) footer.push({ id: 'due', label: 'الإجمالي المستحق', cells: cells(a.due, a.totals.due, (X, k) => X.total(k)) });
  else if (one) footer.push({ id: 'admin', label: adminLabel(a.adminPct), cells: cells(a.admin, a.totals.admin, adminF) }, { id: 'due', label: 'الإجمالي المستحق', cells: cells(a.due, a.totals.due, (X, k) => `${X.total(k)}+${X.foot('admin', k)}`) });
  else footer.push({ id: 'due', label: a.totals.admin ? 'المستحق على الممولين بالإداري' : 'المستحق على الممولين', cells: cells(a.claim, a.totals.claim, () => null) });
  footer.push(
    { id: 'paid', label: 'الشيكات المحصّلة عن الشهر', cells: cells(a.paid, a.totals.paid, () => null) },
    { id: 'net', label: 'الصافي', strong: true, cells: cells(a.net, a.totals.net, (X, k) => `${X.foot('paid', k)}-${X.foot('due', k)}`, X => `${X.foot('paid', 'total')}-${X.foot('due', 'total')}`) },
    { id: 'cum', label: 'الصافي التراكمي', cells: Object.fromEntries(keys.map((k, i) => [k, { v: a.cumulative[i], f: X => i ? `${X.foot('cum', keys[i - 1])}+${X.foot('net', k)}` : X.foot('net', k) }])) }
  );
  return {
    title: `التسوية السنوية ${a.year} — ${a.project.name}`, subtitle: a.funderName, name: a.project.name, portrait: false, freezeCols: 1,
    kpis: [{ label: 'المصروفات', v: a.totals.subtotal, f: X => X.total('total') }, { label: 'المستحق', v: a.totals.claim, f: X => X.foot('due', 'total') }, { label: 'الشيكات', v: a.totals.paid, f: X => X.foot('paid', 'total') }, { label: 'الصافي', v: a.totals.net, f: X => X.foot('net', 'total') }],
    meta: [['المشروع', a.project.name], ['الجهة', a.funderName]],
    tables: [{
      id: 'main', totalLabel: 'إجمالي المصروفات',
      columns: [{ key: 'item', label: 'البند', width: 27 }, ...keys.map((k, i) => ({ key: k, label: MONTHS[i], type: 'money', total: true, width: 12.5 })), { key: 'total', label: 'الإجمالي', type: 'money', total: true, strong: true, width: 15, f: X => `SUM(${X.c('m0')}:${X.c('m11')})` },
        { key: 'share', label: 'النسبة', type: 'pct', f: X => `IF(${X.total('total').replace(/(\d+)/, '$$$1')}=0,0,${X.c('total')}/${X.total('total').replace(/(\d+)/, '$$$1')})` }],
      rows: a.rows.map(r => Object.assign({ item: r.name, total: r.total, share: a.totals.subtotal ? r.total / a.totals.subtotal : 0, _go: { itemId: r.itemId, projectId: a.project._id, year: a.year, funderId: a.funderId === 'all' ? '' : a.funderId } }, m(r.months))), footer
    }, {
      id: 'cheques', title: 'الشيكات المقابلة للتسويات', columns: chequeCols(false).map(c => Object.assign(c, { span: { bank: 2, cover: 7, status: 2 }[c.key] })), rows: a.cheques.map(c => chequeRow(D, c)), totalLabel: 'إجمالي الشيكات'
    }],
    notes: ['الصافي = الشيكات − المستحق. السالب (بين قوسين) مبلغ مستحق للجمعية، والموجب مقدم من الممول.', 'الشيك يظهر في الشهر الذي يغطيه، وليس شهر استلامه. قد يغطي شيك واحد أكثر من شهر أو أكثر من مشروع.'], signatures: signs(D.settings)
  };
}

/* ---------------- الشيكات ---------------- */

const coverText = (D, c) => { const n = namesOf(D); const many = new Set((c.allocations || []).map(a => a.projectId)).size > 1; return (c.allocations || []).map(a => `${monthLabel(a.period)}${many ? ` (${n.project(a.projectId)})` : ''}: ${round2(a.amount).toLocaleString('en-US')}`).join('، '); };
const chequeRow = (D, c) => ({ _id: c._id, no: c.chequeNo, bank: c.bank || '', party: c.partyName || namesOf(D).party(c.partyId), date: c.date, amount: c.amount, status: CHEQUE_STATUS[c.status] || c.status, cover: coverText(D, c), free: L.chequeUnallocated(c), dir: c.direction === 'out' ? 'صادر' : 'وارد' });
const chequeCols = (full = true) => [{ key: 'no', label: 'رقم الشيك', type: 'code', width: full ? 14 : undefined }, { key: 'bank', label: 'البنك', width: full ? 16 : undefined }, ...(full ? [{ key: 'dir', label: 'الاتجاه', width: 9 }, { key: 'party', label: 'الجهة', width: 24 }] : []), { key: 'date', label: 'التاريخ', type: 'date' }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }, { key: 'status', label: 'الحالة', width: full ? 13 : undefined }, { key: 'cover', label: 'مقابل تسوية', width: full ? 34 : undefined }];

export function chequeRegister(D, f = {}) {
  const list = (D.cheques || []).filter(c => inRange(c.date, f) && (!f.partyId || c.partyId === f.partyId) && (!f.status || c.status === f.status) && (!f.funderId || (c.allocations || []).some(a => a.funderId === f.funderId)) && (!f.projectId || (c.allocations || []).some(a => a.projectId === f.projectId))).sort(byDate);
  const by = (st) => sum(list.filter(c => c.direction !== 'out' && st.includes(c.status)), c => c.amount);
  return {
    fileName: `دفتر الشيكات - ${rangeText(f)}`, title: 'دفتر الشيكات', subtitle: rangeText(f), name: 'الشيكات', portrait: false,
    kpis: [{ label: 'تحت التحصيل', v: by(['received']) }, { label: 'مودع ومحصل', v: by(['deposited', 'cleared']) }, { label: 'مرتد وملغي', v: by(['bounced', 'cancelled']) }, { label: 'عدد الشيكات', v: list.length, type: 'int' }],
    tables: [{ id: 'main', filter: true, columns: [N, ...chequeCols()], rows: num(list.map(c => chequeRow(D, c))), totalLabel: 'إجمالي الشيكات' }]
  };
}

/** كل تسوية ممول: المستحق والمحصل والباقي */
export function matching(D, f = {}) {
  const rows = [];
  (D.projects || []).filter(p => !f.projectId || p._id === f.projectId).forEach(project => (project.funders || []).filter(x => !f.funderId || x.partyId === f.funderId).forEach(x => {
    const periods = new Set(L.expenseLines(D.transactions, { projectId: project._id, funderId: x.partyId }).map(l => l.period));
    (D.cheques || []).filter(L.chequeCounts).forEach(c => (c.allocations || []).filter(a => a.projectId === project._id && a.funderId === x.partyId).forEach(a => periods.add(a.period)));
    [...periods].filter(p => monthIn(p, f)).sort().forEach(period => {
      const s = settlementFor(D, project, period), due = (s.totals[x.partyId] || { due: 0 }).due;
      const paid = L.collectedFor(D.cheques, { projectId: project._id, period, funderId: x.partyId });
      const cheques = (D.cheques || []).filter(L.chequeCounts).filter(c => (c.allocations || []).some(a => a.projectId === project._id && a.period === period && a.funderId === x.partyId));
      rows.push({ month: monthLabel(period), period, project: project.name, funder: namesOf(D).funder(x.partyId), due, paid, left: round2(due - paid), cheques: cheques.map(c => c.chequeNo).join('، '), status: statusText(s) });
    });
  }));
  rows.sort((a, b) => a.period.localeCompare(b.period));
  const free = sum((D.cheques || []).filter(c => L.chequeCounts(c) && inRange(c.date, f)), L.chequeUnallocated);
  return {
    fileName: `مطابقة الشيكات بالتسويات - ${rangeText(f)}`, title: 'مطابقة الشيكات بالتسويات', subtitle: rangeText(f), name: 'المطابقة', portrait: false,
    kpis: [{ label: 'المستحق', v: sum(rows, r => r.due), f: X => X.total('due') }, { label: 'المحصّل', v: sum(rows, r => r.paid), f: X => X.total('paid') }, { label: 'الباقي', v: sum(rows, r => r.left), f: X => X.total('left') }, { label: 'شيكات غير موزعة', v: free }],
    tables: [{ id: 'main', filter: true, columns: [{ key: 'month', label: 'الشهر', width: 15 }, { key: 'project', label: 'المشروع', width: 26 }, { key: 'funder', label: 'الممول', width: 22 }, { key: 'due', label: 'المستحق', type: 'money', total: true }, { key: 'paid', label: 'المحصّل', type: 'money', total: true }, { key: 'left', label: 'الباقي', type: 'money', total: true, strong: true, f: X => `${X.c('due')}-${X.c('paid')}` }, { key: 'cheques', label: 'أرقام الشيكات', width: 20 }, { key: 'status', label: 'التسوية', width: 13 }], rows }]
  };
}

/* ---------------- الميزانية ---------------- */

export function budgetPlan(D, budget) {
  const n = namesOf(D), t = L.budgetTotals(budget, D.projects.find(p => p._id === budget.projectId)), pname = n.project(budget.projectId), withAdmin = !!(t.admin || t.adminPct);
  return {
    fileName: `الميزانية التقديرية - ${pname} - ${budget.year}`, title: `الميزانية التقديرية ${budget.year}`, subtitle: proj(pname), name: 'الميزانية',
    kpis: !withAdmin ? [{ label: 'إجمالي الميزانية', v: t.due, f: X => X.total('amount') }] : [{ label: 'إجمالي البنود', v: t.subtotal, f: X => X.total('amount') }, { label: adminLabel(t.adminPct), v: t.admin, f: X => X.foot('admin', 'amount') }, { label: 'إجمالي الميزانية', v: t.due, f: X => X.foot('due', 'amount') }],
    meta: [['المشروع', pname], ['الممول', budget.funderId && budget.funderId !== 'all' ? n.funder(budget.funderId) : '']],
    tables: [{ id: 'main', columns: [{ key: 'desc', label: 'البيان', width: 40 }, { key: 'item', label: 'البند', width: 22 }, { key: 'qty', label: 'العدد', type: 'int', width: 10 }, { key: 'price', label: 'السعر', type: 'money', width: 14 }, { key: 'amount', label: 'المبلغ', type: 'money', total: true, width: 17, f: X => `ROUND(${X.c('qty')}*${X.c('price')},2)` }],
      sections: (budget.sections || []).filter(s => (s.rows || []).length).map(s => ({ title: s.title, rows: s.rows.map(r => ({ desc: r.description || n.item(r.itemId), item: n.item(r.itemId), qty: +r.qty || 0, price: +r.price || 0, amount: L.budgetRowAmount(r) })) })), totalLabel: withAdmin ? 'إجمالي البنود' : 'إجمالي الميزانية',
      footer: !withAdmin ? [] : [{ id: 'admin', label: adminLabel(t.adminPct), cells: { amount: { v: t.admin, f: X => `ROUND(${X.total('amount')}*${+t.adminPct || 0}/100,2)` } } }, { id: 'due', label: 'إجمالي الميزانية', strong: true, cells: { amount: { v: t.due, f: X => `${X.total('amount')}+${X.foot('admin', 'amount')}` } } }] }],
    words: `فقط وقدره: ${F.amountInWords(t.due)}`, signatures: signs(D.settings)
  };
}

export function budgetActual(D, budget, upTo) {
  const v = L.budgetVsActual({ budget, year: budget.year, transactions: D.transactions, items: D.items, upTo }), pname = namesOf(D).project(budget.projectId);
  return {
    fileName: `الميزانية والفعلي - ${pname} - ${budget.year}`, title: `الميزانية والفعلي ${budget.year}`, subtitle: proj(pname), name: 'الفعلي',
    kpis: [{ label: 'المقدر', v: v.totals.planned, f: X => X.total('planned') }, { label: 'الفعلي', v: v.totals.actual, f: X => X.total('actual') }, { label: 'الباقي', v: v.totals.remaining, f: X => X.total('remaining') }, { label: 'نسبة التنفيذ', v: v.totals.pct || 0, type: 'pct', f: X => X.total('pct') }],
    tables: [{ id: 'main', columns: [{ key: 'code', label: 'الكود', type: 'code' }, { key: 'name', label: 'البند', width: 28 }, { key: 'planned', label: 'المقدر', type: 'money', total: true }, { key: 'actual', label: 'الفعلي', type: 'money', total: true }, { key: 'remaining', label: 'الباقي', type: 'money', total: true, f: X => `${X.c('planned')}-${X.c('actual')}` },
      { key: 'pct', label: 'نسبة التنفيذ', type: 'pct', bar: true, width: 16, total: true, totalV: v.totals.pct || 0, totalF: X => `IF(${X.total('planned')}=0,0,${X.total('actual')}/${X.total('planned')})`, f: (X) => `IF(${X.c('planned')}=0,IF(${X.c('actual')}=0,0,"${OUT}"),${X.c('actual')}/${X.c('planned')})` }, { key: 'projected', label: 'المتوقع لآخر السنة', type: 'money', total: true }],
      rows: v.rows.map(r => Object.assign({ _go: { itemId: r.itemId, projectId: budget.projectId, year: budget.year } }, r, { pct: r.pct === null ? (r.actual ? OUT : 0) : r.pct })) }],
    notes: [`المتوقع = الفعلي ÷ ${v.months} شهراً × 12.`]
  };
}

/* ---------------- الإيصالات والمتبرعون ---------------- */

const liveReceipt = (r) => !r.void;
export function receiptRegister(D, f = {}) {
  const list = (D.receipts || []).filter(r => inRange(r.date, f) && (!f.book || r.book === f.book) && (!f.partyId || r.partyId === f.partyId)).sort((a, b) => String(a.book).localeCompare(b.book) || (parseInt(a.receiptNo, 10) || 0) - (parseInt(b.receiptNo, 10) || 0));
  const live = list.filter(liveReceipt), inkind = f.book === 'inkind';
  const val = (r) => r.void ? 0 : round2(r.book === 'inkind' ? r.estimatedValue : r.amount);
  return {
    fileName: `${f.book ? RECEIPT_BOOKS[f.book] : 'سجل الإيصالات'} - ${rangeText(f)}`, title: f.book ? `سجل ${RECEIPT_BOOKS[f.book]}` : 'سجل التبرعات والاشتراكات', subtitle: rangeText(f), name: 'الإيصالات', portrait: false,
    kpis: [{ label: inkind ? 'القيمة التقديرية' : 'الإجمالي النقدي', v: sum(live.filter(r => inkind || r.book !== 'inkind'), val) }, { label: 'إيصالات سارية', v: live.length, type: 'int' }, { label: 'إيصالات ملغاة', v: list.length - live.length, type: 'int' }],
    tables: [{ id: 'main', filter: true, columns: [N, { key: 'book', label: 'الدفتر', width: 16 }, { key: 'no', label: 'رقم الإيصال', type: 'code', width: 12 }, { key: 'party', label: 'المتبرع', width: 30 }, ...(!f.book || inkind ? [{ key: 'what', label: 'الصنف / الكمية', width: 24 }] : []), { key: 'amount', label: inkind ? 'القيمة التقديرية' : 'المبلغ / القيمة', type: 'money', total: true }, ...(inkind ? [] : [{ key: 'method', label: 'الطريقة', width: 13 }, { key: 'cheque', label: 'رقم الشيك', type: 'code', width: 13 }]), { key: 'date', label: 'التاريخ', type: 'date' }, { key: 'status', label: 'الحالة', width: 16 }, FILE],
      rows: num(list.map(r => ({ _id: r._id, book: RECEIPT_BOOKS[r.book], no: r.receiptNo, party: r.partyName, what: [r.itemDescription, r.quantity].filter(Boolean).join(' — '), amount: val(r), method: r.method || '', cheque: r.chequeNo || '', date: r.date, status: r.void ? `ملغي${r.voidReason ? ': ' + r.voidReason : ''}` : r.review ? 'للمراجعة' : 'ساري', ...docCell(r) }))) }]
  };
}

export function missingReceipts(D) {
  const rows = Object.keys(RECEIPT_BOOKS).flatMap(b => L.missingReceiptNos(D.receipts, b).map(no => ({ book: RECEIPT_BOOKS[b], no: String(no), state: 'غير مسجل: ملغي أم لم يُدخل؟' })));
  (D.receipts || []).filter(r => r.void).forEach(r => rows.push({ book: RECEIPT_BOOKS[r.book], no: r.receiptNo, state: `ملغي: ${r.voidReason || ''}` }));
  return { fileName: 'أرقام الإيصالات الناقصة والملغاة', title: 'أرقام الإيصالات الناقصة والملغاة', name: 'الأرقام الناقصة', tables: [{ id: 'main', columns: [N, { key: 'book', label: 'الدفتر' }, { key: 'no', label: 'رقم الإيصال', type: 'code' }, { key: 'state', label: 'الموقف', width: 40 }], rows: num(rows) }] };
}

export function topDonors(D, f = {}) {
  const m = new Map();
  (D.receipts || []).filter(r => liveReceipt(r) && inRange(r.date, f)).forEach(r => { const k = L.norm(r.partyName) || '-'; const x = m.get(k) || { party: r.partyName || 'فاعل خير', count: 0, cash: 0, inkind: 0 }; x.count++; if (r.book === 'inkind') x.inkind = round2(x.inkind + (+r.estimatedValue || 0)); else x.cash = round2(x.cash + (+r.amount || 0)); m.set(k, x); });
  const rows = num([...m.values()].map(x => Object.assign(x, { total: round2(x.cash + x.inkind) })).sort((a, b) => b.total - a.total));
  return { fileName: `كشف المتبرعين - ${rangeText(f)}`, title: 'كشف المتبرعين', subtitle: rangeText(f), name: 'المتبرعون', kpis: [{ label: 'عدد المتبرعين', v: rows.length, type: 'int' }, { label: 'الإجمالي', v: sum(rows, r => r.total), f: X => X.total('total') }], tables: [{ id: 'main', filter: true, columns: [N, { key: 'party', label: 'المتبرع', width: 32 }, { key: 'count', label: 'الإيصالات', type: 'int', total: true }, { key: 'cash', label: 'نقدي وشيكات', type: 'money', total: true }, { key: 'inkind', label: 'عيني (تقديري)', type: 'money', total: true }, { key: 'total', label: 'الإجمالي', type: 'money', total: true, strong: true, f: X => `${X.c('cash')}+${X.c('inkind')}` }], rows }] };
}

/* ---------------- الحسابات والحركات ---------------- */

const docText = (t) => [t.voucherNo ? `إذن ${t.voucherNo}` : '', t.receiptNo ? `إيصال ${t.receiptNo}` : '', t.chequeNo ? `شيك ${t.chequeNo}` : '', t.reference || ''].filter(Boolean).join(' • ');
export const txText = (t, n) => t.type === 'transfer' ? `تحويل من ${n.account(t.accountId)} إلى ${n.account(t.toAccountId)}` : [t.category, t.party, t.description].filter(Boolean).join(' — ');

export function accountModel(D, f = {}) {
  const st = L.accountStatement({ transactions: D.transactions, accounts: D.accounts, settings: D.settings, accountId: f.accountId || '', start: f.start, end: f.end });
  const n = namesOf(D), name = f.accountId ? n.account(f.accountId) : 'كل الحسابات';
  return {
    fileName: `كشف حساب - ${name} - ${rangeText(f)}`, title: `كشف حساب ${name}`, subtitle: rangeText(f), name: 'كشف حساب', portrait: false,
    kpis: [{ label: 'رصيد أول المدة', v: st.opening, f: X => X.param('open') }, { label: 'الوارد', v: st.income, f: X => X.total('in') }, { label: 'المنصرف', v: st.expense, f: X => X.total('out') }, { label: 'رصيد آخر المدة', v: st.closing, f: X => `${X.param('open')}+${X.total('in')}-${X.total('out')}` }],
    params: [{ id: 'open', label: 'رصيد أول المدة', v: st.opening, type: 'money' }],
    tables: [{ id: 'main', columns: [{ key: 'date', label: 'التاريخ', type: 'date' }, { key: 'text', label: 'البيان', width: 44 }, { key: 'doc', label: 'المستند', width: 20 }, ...(f.accountId ? [] : [{ key: 'acc', label: 'الحساب', width: 15 }]), { key: 'in', label: 'وارد', type: 'money', total: true }, { key: 'out', label: 'منصرف', type: 'money', total: true }, { key: 'balance', label: 'الرصيد', type: 'money', strong: true, f: (X, r) => r._first ? `${X.param('open')}+${X.c('in')}-${X.c('out')}` : `${X.prev('balance', 'main')}+${X.c('in')}-${X.c('out')}` }],
      rows: st.rows.map((t, i) => ({ _id: t._id, _first: !i, date: t.date, text: txText(t, n), doc: docText(t), acc: n.account(t.accountId), in: t.in, out: t.out, balance: t.balance })) }]
  };
}

export function balances(D, f = {}) {
  const rows = (D.accounts || []).map(a => { const s = L.accountStatement({ transactions: D.transactions, accounts: D.accounts, settings: D.settings, accountId: a._id, start: f.start, end: f.end }); return { name: a.name, type: ACCOUNT_TYPES[a.type] || '', opening: s.opening, in: s.income, out: s.expense, closing: s.closing }; });
  return { fileName: `أرصدة الحسابات - ${rangeText(f)}`, title: 'أرصدة الحسابات', subtitle: rangeText(f), name: 'الأرصدة', kpis: [{ label: 'إجمالي الأرصدة', v: sum(rows, r => r.closing), f: X => X.total('closing') }], tables: [{ id: 'main', columns: [{ key: 'name', label: 'الحساب', width: 24 }, { key: 'type', label: 'النوع', width: 14 }, { key: 'opening', label: 'أول المدة', type: 'money', total: true }, { key: 'in', label: 'وارد', type: 'money', total: true }, { key: 'out', label: 'منصرف', type: 'money', total: true }, { key: 'closing', label: 'آخر المدة', type: 'money', total: true, strong: true, f: X => `${X.c('opening')}+${X.c('in')}-${X.c('out')}` }], rows }], notes: ['الوارد والمنصرف هنا يشملان التحويلات بين الحسابات.'] };
}

/** تفصيل المصروفات بالسطور، حسب تاريخ الصرف */
/** خلية مستند: اسم أول مستند ورابطه على Google Drive */
const docCell = (x) => { const d = (x.docs || [])[0], more = (x.docs || []).length - 1; return d ? { file: `${d.name}${more > 0 ? ` (+${more})` : ''}`, _links: d.url ? { file: d.url } : undefined } : { file: x.attachmentCount ? 'محفوظ في البرنامج' : '' }; };
const FILE = { key: 'file', label: 'صورة المستند', width: 24 };

/** كل مستندات مصروفات تسوية أو فترة: سطر لكل مستند برابطه. f كما في L.expenseLines */
export function docsOf(D, f) {
  const n = namesOf(D), seen = new Map();
  L.expenseLines(D.transactions, f).filter(l => (l.tx.docs || []).length).forEach(l => { const k = seen.get(l.tx._id) || { tx: l.tx, items: new Set(), amount: 0 }; k.items.add(l.itemId); k.amount = round2(k.amount + l.amount); seen.set(l.tx._id, k); });
  return [...seen.values()].sort((a, b) => byDate(a.tx, b.tx)).flatMap(k => k.tx.docs.map((d, i) => ({ id: d.id, driveId: d.driveId || '', url: d.url || '', mime: d.mime, pages: d.pages || 1, itemIds: [...k.items], date: k.tx.date, item: [...k.items].map(n.item).join('، '), text: txText(k.tx, n), amount: i ? '' : k.amount, file: d.url ? d.name : `${d.name} (لم يُرفع بعد)`, name: d.name, _links: d.url ? { file: d.url } : undefined })));
}
/** النموذج ومعه ورقة «المستندات»، والبند يفتح مستنده */
export function withDocs(D, m, f) {
  const docs = docsOf(D, f); if (!docs.length) return m;
  const page = { title: `مستندات ${m.title}`, subtitle: m.subtitle, name: 'المستندات', portrait: false, tables: [{ id: 'main', filter: true, columns: [N, { key: 'date', label: 'التاريخ', type: 'date' }, { key: 'item', label: 'البند', width: 22 }, { key: 'text', label: 'البيان', width: 38 }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }, { key: 'pages', label: 'صفحات', type: 'int' }, { key: 'file', label: 'المستند (اضغط لفتحه)', width: 34 }], rows: num(docs) }] };
  const [first, ...rest] = sheetsOf(m), main = Object.assign({}, first, { tables: first.tables.map((t, i) => i || !t.rows ? t : Object.assign({}, t, { rows: t.rows.map(r => { const mine = r._go && docs.filter(d => d.itemIds.includes(r._go.itemId)); return mine && mine.length ? Object.assign({}, r, { _links: { item: mine.length === 1 && mine[0].url ? mine[0].url : "#'المستندات'!A1" } }) : r; }) })) });
  return { fileName: m.fileName, title: m.title, sheets: [main, ...rest, page] };
}

export function expenseDetail(D, f = {}) {
  const n = namesOf(D);
  const rows = L.expenseLines(D.transactions, f).sort((a, b) => byDate(a.tx, b.tx)).map(l => ({ _id: l.tx._id, date: l.date, period: l.period === l.date.slice(0, 7) ? '' : monthLabel(l.period), item: n.item(l.itemId), project: n.project(l.projectId), funder: n.funder(l.funderId), text: [l.tx.party, l.tx.description, l.note].filter(Boolean).join(' — '), doc: docText(l.tx), ...docCell(l.tx), amount: l.amount }));
  return { fileName: `المصروفات - ${rangeText(f)}`, title: 'تفصيل المصروفات', subtitle: [rangeText(f), f.projectId && n.project(f.projectId), f.itemId && n.item(f.itemId), f.funderId && n.funder(f.funderId)].filter(Boolean).join(' — '), name: 'المصروفات', portrait: false, kpis: [{ label: 'الإجمالي', v: sum(rows, r => r.amount), f: X => X.total('amount') }, { label: 'عدد السطور', v: rows.length, type: 'int' }],
    tables: [{ id: 'main', filter: true, columns: [{ key: 'date', label: 'التاريخ', type: 'date' }, { key: 'item', label: 'البند', width: 22 }, { key: 'project', label: 'المشروع', width: 20 }, { key: 'funder', label: 'الممول', width: 17 }, { key: 'text', label: 'البيان', width: 36 }, { key: 'doc', label: 'المستند', width: 16 }, FILE, { key: 'period', label: 'يخص شهر', width: 13 }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }], rows }] };
}

export function incomeDetail(D, f = {}) {
  const n = namesOf(D);
  const list = D.transactions.filter(t => F.inTotals(t) && t.type === 'income' && inRange(t.date, f) && (!f.accountId || (t.accountId || D.settings.defaultAccountId) === f.accountId)).sort(byDate);
  return { fileName: `الإيرادات - ${rangeText(f)}`, title: 'تفصيل الإيرادات', subtitle: rangeText(f), name: 'الإيرادات', portrait: false, kpis: [{ label: 'الإجمالي', v: sum(list, t => t.amount), f: X => X.total('amount') }], tables: [{ id: 'main', filter: true, columns: [{ key: 'date', label: 'التاريخ', type: 'date' }, { key: 'cat', label: 'النوع', width: 16 }, { key: 'party', label: 'من', width: 28 }, { key: 'text', label: 'البيان', width: 30 }, { key: 'doc', label: 'المستند', width: 18 }, { key: 'acc', label: 'الحساب', width: 15 }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }], rows: list.map(t => ({ _id: t._id, date: t.date, cat: t.category, party: t.party, text: t.description, doc: docText(t), acc: n.account(t.accountId), amount: t.amount })) }] };
}

/* ---------------- المشاريع ---------------- */

export function projectsSummary(D, f = {}) {
  const lines = L.expenseLines(D.transactions, { projectId: f.projectId, itemId: f.itemId, funderId: f.funderId, from: f.start && f.start.slice(0, 7), to: f.end && f.end.slice(0, 7) });
  const n = namesOf(D), ids = [...new Set(lines.map(l => l.projectId))], order = new Map((D.items || []).map(i => [i._id, +i.order || 0])), m = new Map();
  lines.forEach(l => { if (!m.has(l.itemId)) m.set(l.itemId, { _go: { itemId: l.itemId, projectId: f.projectId || '', funderId: f.funderId || '', from: f.start && f.start.slice(0, 7), to: f.end && f.end.slice(0, 7) }, item: n.item(l.itemId), total: 0 }); const r = m.get(l.itemId), k = `p${ids.indexOf(l.projectId)}`; r[k] = round2((r[k] || 0) + l.amount); r.total = round2(r.total + l.amount); });
  return { fileName: `ملخص المشاريع - ${rangeText(f)}`, title: 'مصروفات المشاريع بالبنود', subtitle: `${rangeText(f)} (بالشهر المحاسبي)`, name: 'المشاريع', portrait: ids.length <= 3, kpis: [{ label: 'إجمالي التكلفة', v: sum(lines, l => l.amount), f: X => X.total('total') }, { label: 'عدد المشاريع', v: ids.length, type: 'int' }],
    tables: [{ id: 'main', columns: [{ key: 'item', label: 'البند', width: 28 }, ...ids.map((id, i) => ({ key: `p${i}`, label: n.project(id), type: 'money', total: true })), { key: 'total', label: 'الإجمالي', type: 'money', total: true, strong: true, f: ids.length ? X => `SUM(${X.c('p0')}:${X.c(`p${ids.length - 1}`)})` : undefined }], rows: [...m.entries()].sort((a, b) => (order.get(a[0]) || 0) - (order.get(b[0]) || 0)).map(x => x[1]) }] };
}

export function monthsCompare(D, f = {}) {
  const lines = L.expenseLines(D.transactions, { projectId: f.projectId, itemId: f.itemId, funderId: f.funderId, from: f.start && f.start.slice(0, 7), to: f.end && f.end.slice(0, 7) });
  const n = namesOf(D), months = [...new Set(lines.map(l => l.period))].sort().slice(-12), m = new Map();
  lines.filter(l => months.includes(l.period)).forEach(l => { const r = m.get(l.itemId) || { item: n.item(l.itemId), total: 0 }; const k = `p${months.indexOf(l.period)}`; r[k] = round2((r[k] || 0) + l.amount); r.total = round2(r.total + l.amount); m.set(l.itemId, r); });
  return { fileName: `مقارنة الشهور - ${rangeText(f)}`, title: 'مقارنة الشهور', subtitle: [rangeText(f), f.projectId && n.project(f.projectId)].filter(Boolean).join(' — '), name: 'الشهور', portrait: false, freezeCols: 1, tables: [{ id: 'main', columns: [{ key: 'item', label: 'البند', width: 26 }, ...months.map((p, i) => ({ key: `p${i}`, label: monthLabel(p), type: 'money', total: true, width: 13 })), { key: 'total', label: 'الإجمالي', type: 'money', total: true, strong: true }], rows: [...m.values()].sort((a, b) => b.total - a.total) }] };
}

/* ---------------- المرتبات والالتزامات ---------------- */

const payStatus = (p) => ({ approved: 'معتمد', paid: 'تم الصرف' })[p.status] || 'معاينة قبل الاعتماد';
function payLine(l) {
  const c = L.payrollCost(l), base = round2(l.baseSalary);
  return { name: l.name, job: l.jobTitle || '', base, trips: l.trips || 0, extra: round2(l.gross - base), absence: c.unearned, ins: c.held.insurance, tax: c.held.tax, advance: c.held.advance, penalty: c.held.penalty, net: round2(l.net), cost: c.cost, employer: round2(l.employerInsurance), insured: l.insured || c.held.insurance ? 'نعم' : 'لا' };
}
const NET = X => `${X.c('base')}+${X.c('extra')}-${X.c('absence')}-${X.c('ins')}-${X.c('tax')}-${X.c('advance')}-${X.c('penalty')}`;
const M = (key, label, o) => Object.assign({ key, label, type: 'money', total: true, width: 13 }, o);

export function payrollModel(D, payroll, group = '') {
  const rows = num(payroll.lines.map(payLine)), t = payroll.totals;
  return {
    fileName: `${group ? `كشف مرتبات ${group}` : 'كشف المرتبات'} - ${monthLabel(payroll.month)}`, title: `كشف مرتبات ${group ? `${group} عن ` : ''}شهر ${monthLabel(payroll.month)}`, subtitle: payStatus(payroll), name: group || 'المرتبات', portrait: false,
    kpis: [{ label: 'عدد الموظفين', v: rows.length, type: 'int' }, { label: 'إجمالي المستحقات', v: round2(t.gross), f: X => `${X.total('base')}+${X.total('extra')}` }, { label: 'صافي المنصرف', v: sum(rows, r => r.net), f: X => X.total('net') }],
    tables: [{ id: 'main', columns: [N, { key: 'name', label: 'الموظف', width: 26 }, { key: 'job', label: 'الوظيفة', width: 16 }, M('base', 'الأساسي'), M('extra', 'بدلات ومكافآت'), M('absence', 'غياب'), M('ins', 'تأمينات'), M('tax', 'ضرائب'), M('advance', 'سلف'), M('penalty', 'جزاءات'), M('net', 'الصافي', { strong: true, width: 15, f: NET }), { key: 'sign', label: 'التوقيع', width: 18 }], rows }],
    words: `صافي المنصرف: ${F.amountInWords(sum(rows, r => r.net))}`, signatures: signs(D.settings)
  };
}

/** كشف سائق واحد: سطر لكل خط في كل يوم، ثم الإضافات والخصومات والصافي والتوقيع */
export function driverPayModel(D, payroll, l) {
  const s = l.tripSheet || (l.payType === 'trip' || l.payType === 'day' ? (D.tripSheets || []).find(t => t.employeeId === l.employeeId && t.period === payroll.month) : null), routes = (s && s.routes) || [], base = round2(l.baseSalary);
  let rows = Object.keys((s && s.days) || {}).sort().flatMap(d => routes.map((r, i) => ({ route: r.name, day: `${payroll.month}-${d}`, count: +(s.days[d] || [])[i] || 0, rate: +r.rate || 0 })).filter(r => r.count).map(r => Object.assign(r, { amount: round2(r.count * r.rate) })));
  // مرتب شهري، أو كشف اعتُمد قبل حفظ تفصيل الأيام ثم تغير الحضور: المعتمد هو المرجع
  if (Math.abs(sum(rows, r => r.amount) - base) > 0.05) rows = base ? [{ route: l.trips ? `أجر ${l.trips} مرة (المعتمد)` : 'الراتب الشهري', day: '', count: 1, rate: base, amount: base }] : [];
  const main = (l.items || []).slice(base ? 1 : 0), extra = main.map((i, k) => ({ id: `x${k}`, label: i.label, v: i.kind === 'deduction' ? -i.amount : i.amount }));
  const footer = extra.length ? [...extra.map(x => ({ id: x.id, label: x.label, cells: { amount: { v: x.v } } })), { id: 'net', label: 'الصافي المستحق', strong: true, cells: { amount: { v: round2(l.net), f: X => [X.total('amount'), ...extra.map(x => X.foot(x.id, 'amount'))].join('+') } } }] : [];
  return {
    fileName: `كشف السائق ${l.name} - ${monthLabel(payroll.month)}`, title: `كشف مرتب السائق / ${l.name} — ${monthLabel(payroll.month)}`, subtitle: payStatus(payroll), name: l.name,
    kpis: [{ label: 'عدد المرات', v: l.trips || 0, type: 'int' }, { label: 'الصافي المستحق', v: round2(l.net), f: X => extra.length ? X.foot('net', 'amount') : X.total('amount') }],
    tables: [{ id: 'main', columns: [{ key: 'route', label: 'خط السير', width: 26 }, { key: 'day', label: 'اليوم', type: 'date', width: 16 }, { key: 'count', label: 'عدد المرات', type: 'int', width: 12, total: true }, { key: 'rate', label: 'السعر', type: 'money' }, { key: 'amount', label: 'الإجمالي', type: 'money', total: true, strong: true, f: X => `ROUND(${X.c('count')}*${X.c('rate')},2)` }], rows, footer }],
    words: `الصافي المستحق: ${F.amountInWords(round2(l.net))}`, onePage: true, signatures: [{ label: 'توقيع السائق', name: l.name }, ...signs(D.settings).slice(1)]
  };
}

/** كشف البنك: الاسم ومبلغ التحويل فقط */
export function bankModel(D, payroll) {
  const rows = payroll.lines.filter(l => F.isBankPaid(l) && l.net > 0).map(l => ({ name: l.name, net: round2(l.net) }));
  return {
    fileName: `كشف التحويل البنكي - ${monthLabel(payroll.month)}`, title: `كشف التحويل البنكي — مرتبات شهر ${monthLabel(payroll.month)}`, subtitle: payStatus(payroll), name: 'التحويل البنكي', kpis: [],
    tables: [{ id: 'main', columns: [{ key: 'name', label: 'الاسم', span: 2 }, { key: 'net', label: 'مبلغ التحويل', type: 'money', width: 24, total: true, strong: true }], rows }],
    words: `إجمالي التحويل: ${F.amountInWords(sum(rows, r => r.net))}`, signatures: signs(D.settings)
  };
}

/** نموذج تبويب من كشف الشهر. driverId: سائق واحد بدل الكل */
export function payrollTabModel(D, payroll, tab, driverId = '') {
  if (tab === 'bank') return bankModel(D, payroll);
  const part = F.payrollPart(payroll, l => F.staffGroup(l) === tab && (tab !== 'drivers' || !driverId || l.employeeId === driverId));
  if (tab !== 'drivers') return payrollModel(D, part, F.STAFF_GROUPS[tab]);
  const sheets = part.lines.map(l => driverPayModel(D, payroll, l));
  return sheets.length === 1 ? sheets[0] : { fileName: `كشف مرتبات السائقين - ${monthLabel(payroll.month)}`, title: `كشف مرتبات السائقين — ${monthLabel(payroll.month)}`, sheets };
}
/** ملف واحد: المدرسون، كل سائق في ورقة، العمال، والبنك. الفئة الفارغة لا ورقة لها */
export function payrollBook(D, payroll) {
  const filled = (m) => m.tables[0].rows.length || m.kpis.some(k => k.v);
  return { fileName: `كشوف المرتبات - ${monthLabel(payroll.month)}`, title: `كشوف مرتبات شهر ${monthLabel(payroll.month)}`, sheets: ['teachers', 'drivers', 'workers', 'bank'].flatMap(t => sheetsOf(payrollTabModel(D, payroll, t))).filter(filled) };
}

export function brookeModel(D, b) {
  return {
    fileName: `كشف بروك - ${F.monthsText(b.months).replace(/^عن /, '')}`.slice(0, 120), title: 'كشف بروك', subtitle: F.monthsText(b.months), name: 'كشف بروك', kpis: [],
    tables: [{ id: 'main', columns: [{ key: 'name', label: 'الاسم', width: 36 }, { key: 'amount', label: 'المبلغ', type: 'money', width: 20, total: true, strong: true }, { key: 'sign', label: 'التوقيع', width: 32 }], rows: b.rows.map(r => ({ name: r.name, amount: round2(r.amount) })) }],
    words: `الإجمالي: ${F.amountInWords(b.total)}`, signatures: signs(D.settings)
  };
}

/** كشف فارق الزيادة السنوية بأثر رجعي */
export function raiseModel(D, r) {
  const rows = num(r.rows.filter(x => x.due)), groups = [...new Set(rows.map(F.staffGroup))], who = rows.length === 1 ? rows[0].name : groups.length === 1 ? F.STAFF_GROUPS[groups[0]] : 'الموظفين', span = `من ${monthLabel(r.from)} إلى ${monthLabel(r.reportMonth)}`;
  return {
    fileName: `فارق الزيادة السنوية - ${who} - ${monthLabel(r.reportMonth)}`, title: `كشف مرتبات ${who} — فارق الزيادة السنوية بأثر رجعي`, subtitle: `زيادة ${r.pct}% — ${span}`, name: 'فارق الزيادة', portrait: false,
    kpis: [{ label: 'العدد', v: rows.length, type: 'int' }, { label: 'إجمالي الفارق المستحق', v: sum(rows, x => x.due), f: X => X.total('due') }],
    tables: [{ id: 'main', columns: [N, { key: 'name', label: 'الاسم', width: 28 }, M('oldBase', 'الأساسي قبل الزيادة', { width: 16 }), M('newBase', 'الأساسي بعد الزيادة', { width: 16 }), M('monthly', 'الفارق الشهري', { width: 15, f: X => `${X.c('newBase')}-${X.c('oldBase')}` }), { key: 'months', label: 'عدد الشهور', type: 'int', width: 11 }, M('due', 'الفارق المستحق', { width: 17, strong: true, f: X => `ROUND(${X.c('monthly')}*${X.c('months')},2)` }), { key: 'sign', label: 'التوقيع', width: 20 }], rows }],
    words: `إجمالي الفارق المستحق: ${F.amountInWords(sum(rows, x => x.due))}`, notes: [`الفارق شامل شهر ${monthLabel(r.reportMonth)}، ومُضاف ضمن مرتب هذا الشهر. الأساسي الجديد يسري من ${monthLabel(r.effective)}.`], signatures: signs(D.settings)
  };
}

/** لكل موظف: أخذ كام، اتخصم كام، ضريبته، ومؤمن عليه أم لا */
export function employeesReport(D, f = {}) {
  const m = new Map();
  (D.payrolls || []).filter(p => monthIn(p.month, f)).forEach(p => p.lines.filter(l => !f.employeeId || l.employeeId === f.employeeId).forEach(l => {
    const x = payLine(l), r = m.get(l.employeeId);
    if (!r) return m.set(l.employeeId, Object.assign(x, { months: 1 }));
    r.months++; if (x.insured === 'نعم') r.insured = 'نعم';
    ['base', 'extra', 'absence', 'ins', 'tax', 'advance', 'penalty', 'net', 'cost', 'employer'].forEach(k => { r[k] = round2(r[k] + x[k]); });
  }));
  const rows = num([...m.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')));
  return { fileName: `مرتبات الموظفين - ${rangeText(f)}`, title: 'إجمالي مرتبات الموظفين', subtitle: rangeText(f), name: 'الموظفون', portrait: false, kpis: [{ label: 'صافي المنصرف', v: sum(rows, r => r.net), f: X => X.total('net') }, { label: 'التكلفة على المشاريع', v: sum(rows, r => r.cost), f: X => X.total('cost') }, { label: 'حصة الجمعية في التأمينات', v: sum(rows, r => r.employer), f: X => X.total('employer') }],
    tables: [{ id: 'main', columns: [N, { key: 'name', label: 'الموظف', width: 26 }, { key: 'months', label: 'الشهور', type: 'int', width: 8 }, M('base', 'الأساسي'), M('extra', 'بدلات ومكافآت'), M('absence', 'غياب'), M('ins', 'تأمينات'), M('tax', 'ضرائب'), M('advance', 'سلف'), M('penalty', 'جزاءات'), M('net', 'الصافي', { strong: true, f: NET }), M('cost', 'التكلفة'), M('employer', 'حصة الجمعية'), { key: 'insured', label: 'مؤمن عليه', width: 10, center: true }], rows }], notes: ['التكلفة = المرتب كاملاً شاملاً الضرائب وحصة الموظف في التأمينات، ولا يُنقصها الخصم الجزائي. الشهور المعتمدة فقط.'] };
}

/** شهور موظف واحد */
export function employeeMonths(D, f = {}) {
  const e = (D.employees || []).find(x => x._id === f.employeeId) || {};
  const rows = (D.payrolls || []).filter(p => monthIn(p.month, f)).sort((a, b) => a.month.localeCompare(b.month)).flatMap(p => p.lines.filter(l => l.employeeId === f.employeeId).map(l => Object.assign(payLine(l), { month: monthLabel(p.month) })));
  return { fileName: `كشف موظف - ${e.name || ''} - ${rangeText(f)}`, title: `كشف مرتبات ${e.name || ''}`, subtitle: rangeText(f), name: 'كشف موظف', portrait: false, meta: [['الوظيفة', e.jobTitle], ['الرقم التأميني', e.insuranceNumber], ['مؤمن عليه', e.insured || +e.insurance ? 'نعم' : 'لا']], kpis: [{ label: 'صافي ما استلمه', v: sum(rows, r => r.net), f: X => X.total('net') }, { label: 'الضرائب', v: sum(rows, r => r.tax), f: X => X.total('tax') }, { label: 'التأمينات', v: sum(rows, r => r.ins), f: X => X.total('ins') }],
    tables: [{ id: 'main', columns: [{ key: 'month', label: 'الشهر', width: 16 }, M('base', 'الأساسي'), M('extra', 'بدلات ومكافآت'), M('absence', 'غياب'), M('ins', 'تأمينات'), M('tax', 'ضرائب'), M('advance', 'سلف'), M('penalty', 'جزاءات'), M('net', 'الصافي', { strong: true, f: NET })], rows }] };
}

export function taxInsurance(D, f = {}) {
  const months = L.liabilitiesOf(D.payrolls, D.transactions, f.start && f.start.slice(0, 7), f.end && f.end.slice(0, 7));
  const m = new Map();
  (D.payrolls || []).filter(p => monthIn(p.month, f)).forEach(p => p.lines.forEach(l => { const c = L.payrollCost(l); if (!c.held.tax && !c.held.insurance && !l.employerInsurance) return; const r = m.get(l.employeeId) || { name: l.name, no: ((D.employees || []).find(e => e._id === l.employeeId) || {}).insuranceNumber || '', wage: 0, emp: 0, org: 0, tax: 0 }; r.wage = round2(l.insuranceBase); r.emp = round2(r.emp + c.held.insurance); r.org = round2(r.org + (+l.employerInsurance || 0)); r.tax = round2(r.tax + c.held.tax); m.set(l.employeeId, r); }));
  const W = { width: 15 };
  return { fileName: `الضرائب والتأمينات - ${rangeText(f)}`, title: 'الضرائب والتأمينات', subtitle: rangeText(f), name: 'الضرائب والتأمينات', portrait: false, kpis: [{ label: 'تأمينات لم تُسدد', v: sum(months, r => r.insLeft), f: X => X.t('months').total('insLeft') }, { label: 'ضرائب لم تُسدد', v: sum(months, r => r.taxLeft), f: X => X.t('months').total('taxLeft') }],
    tables: [
      { id: 'months', title: 'المستحق والمدفوع لكل شهر', columns: [{ key: 'label', label: 'الشهر', width: 26 }, M('insEmployee', 'حصة الموظفين', W), M('insEmployer', 'حصة الجمعية', W), M('insPaid', 'تأمينات مدفوعة', W), M('insLeft', 'باقي التأمينات', { width: 15, f: X => `${X.c('insEmployee')}+${X.c('insEmployer')}-${X.c('insPaid')}` }), M('tax', 'الضرائب', W), M('taxPaid', 'ضرائب مدفوعة', W), M('taxLeft', 'باقي الضرائب', { width: 15, f: X => `${X.c('tax')}-${X.c('taxPaid')}` })].map(c => Object.assign(c, { f: c.f && ((fn) => X => fn(Object.assign({}, X, X.t('months'))))(c.f) })), rows: months.map(r => Object.assign({ label: monthLabel(r.period) }, r)) },
      { id: 'people', title: 'لكل موظف', columns: [{ key: 'name', label: 'الموظف', width: 26 }, { key: 'no', label: 'الرقم التأميني', type: 'code', width: 15 }, { key: 'wage', label: 'الأجر التأميني', type: 'money' }, { key: 'emp', label: 'حصته', type: 'money', total: true }, { key: 'org', label: 'حصة الجمعية', type: 'money', total: true }, { key: 'tax', label: 'الضريبة', type: 'money', total: true }], rows: [...m.values()], totalLabel: 'الإجمالي' }
    ] };
}

export function tripsModel(D, month, employeeId) {
  const sheets = (D.tripSheets || []).filter(t => t.period === month && (!employeeId || t.employeeId === employeeId)), n = namesOf(D);
  const rows = sheets.flatMap(s => { const t = L.tripTotals(s); return s.routes.map((r, i) => ({ name: n.employee(s.employeeId), route: r.name, days: Object.values(s.days || {}).filter(d => +(d || [])[i]).length, count: t.counts[i], rate: +r.rate || 0, amount: t.amounts[i] })); });
  const one = sheets.length === 1 && sheets[0];
  const daily = one ? Object.keys(one.days || {}).sort().filter(d => (one.days[d] || []).some(Number)).map(d => Object.assign({ day: `${month}-${d}` }, Object.fromEntries(one.routes.map((_, i) => [`r${i}`, +(one.days[d] || [])[i] || 0])))) : [];
  return { fileName: `كشف السائقين - ${monthLabel(month)}`, title: `كشف حضور السائقين — ${monthLabel(month)}`, name: 'السائقون', kpis: [{ label: 'عدد المرات', v: rows.reduce((a, r) => a + r.count, 0), type: 'int', f: X => X.total('count') }, { label: 'المستحق', v: sum(rows, r => r.amount), f: X => X.total('amount') }],
    tables: [{ id: 'main', columns: [{ key: 'name', label: 'السائق', width: 24 }, { key: 'route', label: 'الخط', width: 22 }, { key: 'days', label: 'الأيام', type: 'int' }, { key: 'count', label: 'المرات', type: 'int', total: true }, { key: 'rate', label: 'سعر المرة', type: 'money' }, { key: 'amount', label: 'المستحق', type: 'money', total: true, strong: true, f: X => `ROUND(${X.c('count')}*${X.c('rate')},2)` }].map((c, i) => i === 4 ? c : c), rows, totalLabel: 'الإجمالي' },
      ...(one ? [{ id: 'days', title: 'تفصيل الأيام', columns: [{ key: 'day', label: 'اليوم', type: 'date' }, ...one.routes.map((r, i) => ({ key: `r${i}`, label: r.name, type: 'int', total: true }))], rows: daily }] : [])], signatures: [{ label: 'السائق', name: one ? n.employee(one.employeeId) : '' }, ...signs(D.settings).slice(0, 2)] };
}

export function advancesModel(D) {
  const months = (D.payrolls || []).filter(p => p.status === 'approved' || p.status === 'paid').map(p => p.month);
  const rows = (D.advances || []).filter(a => a.status !== 'Cancelled').map(a => { const left = F.advanceRemaining(a, months); return { name: namesOf(D).employee(a.employeeId), start: monthLabel(a.startMonth), n2: a.installments, amount: a.amount, paid: round2(a.amount - left), left }; }).sort((a, b) => b.left - a.left);
  return { fileName: 'كشف السلف', title: 'كشف السلف', name: 'السلف', kpis: [{ label: 'المتبقي على الموظفين', v: sum(rows, r => r.left), f: X => X.total('left') }], tables: [{ id: 'main', columns: [{ key: 'name', label: 'الموظف', width: 26 }, { key: 'start', label: 'بداية الخصم', width: 16 }, { key: 'n2', label: 'الأقساط', type: 'int' }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }, { key: 'paid', label: 'المسدد', type: 'money', total: true }, { key: 'left', label: 'المتبقي', type: 'money', total: true, strong: true, f: X => `${X.c('amount')}-${X.c('paid')}` }], rows }] };
}

/** المطالبات المالية: كل مبلغ في عمود حالته، فلا يدخل المرفوض والملغي في أي إجمالي */
export function claimsModel(D, f = {}) {
  const tx = new Map(D.transactions.map(t => [t._id, t])), S = F.STATUS_LABELS;
  const list = (D.claims || []).filter(c => inRange(c.date, f) && (!f.status || c.status === f.status)).sort(byDate);
  const split = (c) => ({ paid: c.status === 'Paid' ? round2(c.amount) : 0, due: c.status === 'Approved' ? round2(c.amount) : 0, wait: c.status === 'Pending' ? round2(c.amount) : 0 });
  const rows = num(list.map(c => { const t = tx.get(c.transactionId) || {}; return { date: c.date, name: c.requesterName, cat: c.category, text: c.description || '', amount: round2(c.amount), status: S[c.status] || c.status, ...split(c), paidDate: c.paidDate || '', doc: t.voucherNo ? `إذن ${t.voucherNo}` : '', note: [c.decidedByName, c.decisionNote].filter(Boolean).join(': '), ...docCell(c) }; }));
  const by = new Map();
  list.forEach(c => { const k = c.requesterName || '', r = by.get(k) || { name: k, n2: 0, paid: 0, due: 0, wait: 0 }, s = split(c); r.n2++; ['paid', 'due', 'wait'].forEach(x => { r[x] = round2(r[x] + s[x]); }); by.set(k, r); });
  const money = [{ key: 'paid', label: 'تم صرفه', type: 'money', total: true }, { key: 'due', label: 'معتمد ينتظر الصرف', type: 'money', total: true }, { key: 'wait', label: 'قيد المراجعة', type: 'money', total: true }];
  const title = `المطالبات المالية${f.status ? ` — ${S[f.status]}` : ''}`, period = f.start || f.end ? rangeText(f) : '';
  return {
    fileName: [title, period].filter(Boolean).join(' - '), title, subtitle: period, name: 'المطالبات', portrait: false,
    kpis: [{ label: 'عدد المطالبات', v: rows.length, type: 'int' }, ...money.map(c => ({ label: c.label, v: sum(rows, r => r[c.key]), f: X => X.t('main').total(c.key) }))],
    tables: [
      { id: 'main', filter: true, columns: [N, { key: 'date', label: 'التاريخ', type: 'date' }, { key: 'name', label: 'صاحب المطالبة', width: 22 }, { key: 'cat', label: 'البند', width: 16 }, { key: 'text', label: 'البيان', width: 30 }, { key: 'amount', label: 'المبلغ', type: 'money' }, { key: 'status', label: 'الحالة', width: 13 }, ...money, { key: 'paidDate', label: 'تاريخ الصرف', type: 'date' }, { key: 'doc', label: 'إذن الصرف', width: 11 }, FILE, { key: 'note', label: 'القرار', width: 22 }], rows },
      { id: 'by', title: 'ملخص كل موظف', columns: [{ key: 'name', label: 'صاحب المطالبة', width: 26 }, { key: 'n2', label: 'العدد', type: 'int', total: true }, ...money], rows: [...by.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')) }
    ],
    notes: ['المطالبات المرفوضة والملغاة تظهر في السجل ولا تدخل في الإجماليات.'], signatures: signs(D.settings)
  };
}

export function assetsModel(D) {
  const n = namesOf(D);
  return { fileName: 'سجل العهد والأصول', title: 'سجل العهد والأصول', name: 'العهد', portrait: false, tables: [{ id: 'main', filter: true, columns: [N, { key: 'name', label: 'الصنف', width: 28 }, { key: 'code', label: 'الكود', type: 'code' }, { key: 'qty', label: 'العدد', type: 'int' }, { key: 'value', label: 'القيمة', type: 'money', total: true }, { key: 'holder', label: 'في عهدة', width: 24 }, { key: 'date', label: 'تاريخ التسليم', type: 'date', width: 14 }, { key: 'status', label: 'الحالة', width: 14 }], rows: num((D.assets || []).map(a => ({ name: a.name, code: a.code, qty: +a.quantity || 1, value: +a.value || 0, holder: a.employeeId ? n.employee(a.employeeId) : 'المخزن', date: a.date, status: a.status }))) }], signatures: signs(D.settings) };
}

/* ---------------- المراجعة ---------------- */

const reviewModel = (title, name, f, list, D, why) => { const n = namesOf(D); return { fileName: `${title} - ${rangeText(f)}`, title, subtitle: rangeText(f), name, portrait: false, tables: [{ id: 'main', filter: true, columns: [{ key: 'date', label: 'التاريخ', type: 'date' }, { key: 'text', label: 'البيان', width: 44 }, { key: 'doc', label: 'المستند', width: 18 }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }, { key: 'why', label: 'ملاحظة', width: 30 }], rows: list.sort(byDate).map(t => ({ _id: t._id, date: t.date, text: txText(t, n), doc: docText(t), amount: t.amount, why: why(t) })) }] }; };
export const voidedModel = (D, f) => reviewModel('الحركات الملغاة', 'الملغاة', f, D.transactions.filter(t => t.void && inRange(t.date, f)), D, t => t.voidReason || '');
export const unallocatedModel = (D, f) => reviewModel('حركات تحتاج توزيعاً', 'بلا توزيع', f, D.transactions.filter(t => L.isUnallocated(t) && inRange(t.date, f)), D, t => `الباقي بلا توزيع: ${L.allocationGap(t).toFixed(2)}`);
export const noDocModel = (D, f) => reviewModel('مصروفات بلا صورة مستند', 'بلا مستند', f, D.transactions.filter(t => L.isLive(t) && t.type === 'expense' && !t.noCash && !t.attachmentCount && inRange(t.date, f)), D, () => '');

/* ---------------- التقرير الشامل ---------------- */

export function comprehensive(D, f = {}) {
  const st = L.accountStatement({ transactions: D.transactions, accounts: D.accounts, settings: D.settings, start: f.start, end: f.end });
  const live = D.transactions.filter(t => F.inTotals(t) && inRange(t.date, f)), cats = F.summarizeByCategory(live);
  const receipts = (D.receipts || []).filter(r => liveReceipt(r) && inRange(r.date, f)), cheques = (D.cheques || []).filter(c => c.direction !== 'out' && inRange(c.date, f)), pays = (D.payrolls || []).filter(p => monthIn(p.month, f));
  const li = L.liabilitiesOf(D.payrolls, D.transactions, '', f.end && f.end.slice(0, 7)), dues = matching(D, f);
  const kv = (label, v, note = '') => ({ label, v, note });
  const summary = {
    title: 'التقرير المالي الشامل', subtitle: rangeText(f), name: 'ملخص',
    kpis: [{ label: 'رصيد أول المدة', v: st.opening }, { label: 'الوارد', v: st.income, f: X => X.t('cats').total('inc') }, { label: 'المنصرف', v: st.expense, f: X => X.t('cats').total('exp') }, { label: 'رصيد آخر المدة', v: st.closing }],
    tables: [
      { id: 'main', title: 'أهم الأرقام', totalLabel: false, columns: [{ key: 'label', label: 'البيان', width: 40 }, { key: 'v', label: 'القيمة', type: 'money', width: 20 }, { key: 'note', label: 'ملاحظة', span: 2 }], rows: [
        kv('الفائض / العجز في الفترة', st.net), kv('تبرعات واشتراكات بإيصالات', sum(receipts.filter(r => r.book !== 'inkind'), r => r.amount), `${receipts.filter(r => r.book !== 'inkind').length} إيصال`),
        kv('تبرعات عينية (قيمة تقديرية)', sum(receipts.filter(r => r.book === 'inkind'), r => r.estimatedValue), `${receipts.filter(r => r.book === 'inkind').length} إيصال`),
        kv('شيكات واردة', sum(cheques, c => c.amount), `${cheques.length} شيك`), kv('منها تحت التحصيل', sum(cheques.filter(c => c.status === 'received'), c => c.amount)),
        kv('مستحق على الممولين لم يُحصّل', dues.kpis[2].v, 'تسويات شهور الفترة'), kv('صافي المرتبات', sum(pays, p => p.totals.net), `${pays.length} كشف معتمد`),
        kv('تأمينات لم تُسدد', sum(li, r => r.insLeft), 'حتى آخر الفترة'), kv('ضرائب لم تُسدد', sum(li, r => r.taxLeft), 'حتى آخر الفترة'),
        kv('حركات بلا توزيع على المشاريع', sum(live.filter(L.isUnallocated), t => t.amount), `${live.filter(L.isUnallocated).length} حركة`)] },
      { id: 'cats', title: 'الإيرادات والمصروفات حسب النوع', columns: [{ key: 'cat', label: 'البند', width: 40 }, { key: 'inc', label: 'إيرادات', type: 'money', total: true, width: 20 }, { key: 'exp', label: 'مصروفات', type: 'money', total: true, span: 2 }], rows: cats.map(c => ({ cat: c.category, inc: c.type === 'income' ? c.total : 0, exp: c.type === 'income' ? 0 : c.total })) }
    ], signatures: signs(D.settings)
  };
  const rest = [balances(D, f), projectsSummary(D, f), incomeDetail(D, f), expenseDetail(D, f), receiptRegister(D, f), chequeRegister(D, f), dues, employeesReport(D, f), taxInsurance(D, f), claimsModel(D, { start: f.start, end: f.end })];
  return { fileName: `التقرير المالي الشامل - ${rangeText(f)}`, title: 'التقرير المالي الشامل', sheets: [summary, ...rest.filter(m => m.tables.some(t => (t.rows || []).length))] };
}

export const sheetsOf = (m) => m.sheets || [m];
