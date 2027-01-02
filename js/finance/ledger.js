/* =========================================================
   دفتر الحسابات (دوال خالصة قابلة للاختبار)
   كل حركة فلوس سجل واحد في transactions:
   - amount  ما دخل أو خرج فعلاً من الحساب
   - lines   التكلفة المحمّلة على المشاريع (مشروع × بند × ممول)
   - offsets ما استُقطع ولم يُدفع بعد (+) أو سُدد مما استُقطع سابقاً (−)
   والقاعدة: مجموع lines = amount + مجموع offsets
   ========================================================= */
import { round2, sum, createdMillis, addMonths } from '../finance.js';
export { tripSheetId, tripTotals, ratesFor, insuranceOf, taxOf, adjustmentKind } from '../finance.js';

export const ORG = 'org';
export const ORG_NAME = 'الجمعية';
const EPS = 0.005;

export const isLive = (t) => !!t && !t.void;
/** حركة تؤثر على رصيد الحسابات (البيانات التاريخية المستوردة لا تؤثر) */
export const isCash = (t) => isLive(t) && !t.noCash;
export const periodOf = (t) => t.period || String(t.date || '').slice(0, 7);
export const linesTotal = (t) => sum(t.lines || [], l => l.amount);
export const offsetsTotal = (t) => sum(t.offsets || [], o => o.amount);
/** الفرق بين التكلفة الموزعة وما يجب توزيعه (صفر = الحركة موزعة بالكامل) */
export const allocationGap = (t) => round2(round2(t.amount) + offsetsTotal(t) - linesTotal(t));
export const isUnallocated = (t) => isLive(t) && t.type === 'expense' && Math.abs(allocationGap(t)) >= EPS;
export const periodsOfYear = (year) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);

/** توحيد الحروف العربية للبحث */
export const norm = (s) => String(s ?? '').replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
  .replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/\s+/g, ' ').trim().toLowerCase();

/* ---------------- الحسابات والأرصدة ---------------- */

export const openingTotal = (accounts, settings = {}) => (accounts || []).length ? sum(accounts, a => a.openingBalance) : round2(settings.openingBalance);

const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || createdMillis(a) - createdMillis(b);

/** أثر الحركة على حساب (أو على كل الحسابات معاً إذا لم يُحدد حساب) */
export function effectOn(t, accountId, defaultId) {
  if (!isCash(t)) return 0;
  const from = t.accountId || defaultId || '';
  const v = round2(t.amount);
  if (t.type === 'transfer') return !accountId ? 0 : (t.toAccountId === accountId ? v : 0) - (from === accountId ? v : 0);
  if (accountId && from !== accountId) return 0;
  return t.type === 'income' ? v : -v;
}

/** كشف حساب لفترة بالرصيد الجاري. بدون accountId: كل الحسابات */
export function accountStatement({ transactions, accounts = [], settings = {}, accountId = '', start, end }) {
  const def = settings.defaultAccountId;
  const acc = accounts.find(a => a._id === accountId);
  const base = accountId ? round2(acc && acc.openingBalance) : openingTotal(accounts, settings);
  const all = (transactions || []).filter(t => isCash(t) && effectOn(t, accountId, def) !== 0).sort(byDate);
  const opening = round2(base + sum(all.filter(t => start && t.date < start), t => effectOn(t, accountId, def)));
  let balance = opening;
  const rows = all.filter(t => (!start || t.date >= start) && (!end || t.date <= end)).map(t => {
    const effect = effectOn(t, accountId, def);
    balance = round2(balance + effect);
    return Object.assign({}, t, { effect, in: effect > 0 ? effect : 0, out: effect < 0 ? round2(-effect) : 0, balance });
  });
  const income = sum(rows, r => r.in), expense = sum(rows, r => r.out);
  return { opening, rows, income, expense, net: round2(income - expense), closing: round2(opening + income - expense) };
}

export const balanceOf = (accountId, ctx) => accountStatement(Object.assign({}, ctx, { accountId })).closing;

/* ---------------- التجميع: مشروع × شهر × بند × ممول ---------------- */

/**
 * سطور المصروفات المطابقة للفلتر.
 * from/to بالشهر المحاسبي (YYYY-MM)، أو start/end بتاريخ الصرف.
 */
export function expenseLines(transactions, f = {}) {
  const out = [];
  for (const t of transactions || []) {
    if (!isLive(t) || t.type !== 'expense') continue;
    const period = periodOf(t);
    if ((f.from && period < f.from) || (f.to && period > f.to) || (f.start && t.date < f.start) || (f.end && t.date > f.end)) continue;
    for (const l of t.lines || []) {
      if ((f.projectId && l.projectId !== f.projectId) || (f.itemId && l.itemId !== f.itemId) || (f.funderId && (l.funderId || ORG) !== f.funderId)) continue;
      out.push({ tx: t, period, date: t.date, projectId: l.projectId, itemId: l.itemId, funderId: l.funderId || ORG, amount: round2(l.amount), note: l.note || '' });
    }
  }
  return out;
}

const itemSort = (items) => {
  const m = new Map((items || []).map(i => [i._id, i]));
  return { get: (id) => m.get(id) || { _id: id, code: '', name: 'بند محذوف', order: 9999 }, cmp: (a, b) => (m.get(a) ? +m.get(a).order || 0 : 9999) - (m.get(b) ? +m.get(b).order || 0 : 9999) || String(a).localeCompare(String(b)) };
};

/** المصاريف الإدارية مفعلة في المشروع؟ الإيقاف لا يمسح النسب المحفوظة */
export const adminOn = (project) => !(project && project.adminOff);

/** ممولو المشروع بالترتيب، والجمعية آخرهم، ومعهم أي ممول له مصروفات فعلية */
export function fundersOf(project, parties = [], extra = []) {
  const name = (id) => id === ORG ? ORG_NAME : (parties.find(p => p._id === id) || {}).name || 'ممول محذوف';
  const list = ((project && project.funders) || []).map(f => ({ id: f.partyId, name: name(f.partyId), adminPct: adminOn(project) ? +f.adminPct || 0 : 0 }));
  extra.forEach(id => { if (id !== ORG && !list.some(f => f.id === id)) list.push({ id, name: name(id), adminPct: 0 }); });
  list.push({ id: ORG, name: ORG_NAME, adminPct: 0 });
  return list;
}

/** المصاريف الإدارية والمستحق لممول: التقريب لكل جزء حتى يطابق المطبوع */
export function dueOf(subtotal, adminPct) {
  const s = round2(subtotal), admin = round2(s * (+adminPct || 0) / 100);
  return { subtotal: s, adminPct: +adminPct || 0, admin, due: round2(s + admin) };
}

/* ---------------- التسوية الشهرية ---------------- */

export const settlementId = (projectId, period) => `${projectId}_${period}`;

function liveSettlement({ project, period, transactions, items, parties, overrides = [] }) {
  const lines = expenseLines(transactions, { projectId: project._id, from: period, to: period });
  const cells = new Map();
  const cell = (itemId) => { if (!cells.has(itemId)) cells.set(itemId, { computed: {}, cells: {}, over: {} }); return cells.get(itemId); };
  lines.forEach(l => { const c = cell(l.itemId); c.computed[l.funderId] = round2((c.computed[l.funderId] || 0) + l.amount); });
  cells.forEach(c => { c.cells = Object.assign({}, c.computed); });
  overrides.forEach(o => { const c = cell(o.itemId); c.cells[o.funderId] = round2(o.amount); c.over[o.funderId] = o.reason || ''; });
  const funders = fundersOf(project, parties, [...new Set([...lines.map(l => l.funderId), ...overrides.map(o => o.funderId)])]);
  const order = itemSort(items);
  const rows = [...cells.keys()].sort(order.cmp).map(id => {
    const it = order.get(id), c = cells.get(id);
    return { itemId: id, code: it.code || '', name: it.name, cells: c.cells, computed: c.computed, over: c.over, total: sum(Object.values(c.cells)) };
  }).filter(r => r.total || Object.keys(r.over).length || Object.values(r.cells).some(Boolean));
  const totals = {};
  funders.forEach(f => { totals[f.id] = dueOf(sum(rows, r => r.cells[f.id]), f.adminPct); });
  return { rows, funders, totals, total: sum(rows, r => r.total) };
}

/**
 * تسوية شهر لمشروع. المعتمدة تُقرأ من النسخة المحفوظة،
 * ويظهر في drift ما تغير في الحركات بعد الاعتماد.
 */
export function settlementOf(p) {
  const s = p.settlement || null;
  const live = liveSettlement(Object.assign({}, p, { overrides: (s && s.overrides) || [] }));
  const base = { projectId: p.project._id, period: p.period, status: (s && s.status) || 'draft', revision: (s && s.revision) || 0, settlement: s };
  if (!s || s.status !== 'approved' || !s.snapshot) return Object.assign(base, live, { drift: 0 });
  const snap = s.snapshot;
  return Object.assign(base, { rows: snap.rows, funders: snap.funders, totals: snap.totals, total: snap.total }, { drift: round2(live.total - snap.total), live });
}

export const snapshotOf = (r) => JSON.parse(JSON.stringify({
  rows: r.rows.map(({ itemId, code, name, cells, over, total }) => ({ itemId, code, name, cells, over, total })), funders: r.funders, totals: r.totals, total: r.total
}));

/* ---------------- الشيكات مقابل التسويات ---------------- */

export const chequeCounts = (c) => c.direction !== 'out' && !['bounced', 'cancelled'].includes(c.status);

export function collectedFor(cheques, { projectId, period, funderId }) {
  return sum((cheques || []).filter(chequeCounts).flatMap(c => (c.allocations || [])
    .filter(a => a.projectId === projectId && a.period === period && a.funderId === funderId)), a => a.amount);
}
export const chequeUnallocated = (c) => round2(round2(c.amount) - sum(c.allocations || [], a => a.amount));

/** تسويات ممول لم تُحصَّل بالكامل، من الأقدم */
export function openDues({ funderId, projects, transactions, items, parties, settlements, cheques }) {
  const out = [];
  for (const project of projects || []) {
    const f = (project.funders || []).find(x => x.partyId === funderId);
    if (!f) continue;
    const periods = [...new Set(expenseLines(transactions, { projectId: project._id, funderId }).map(l => l.period))].sort();
    for (const period of periods) {
      const s = settlementOf({ project, period, transactions, items, parties, settlement: (settlements || []).find(x => x._id === settlementId(project._id, period)) });
      const due = (s.totals[funderId] || { due: 0 }).due;
      const collected = collectedFor(cheques, { projectId: project._id, period, funderId });
      const remaining = round2(due - collected);
      if (due && Math.abs(remaining) >= EPS) out.push({ projectId: project._id, projectName: project.name, period, funderId, due, collected, remaining, status: s.status });
    }
  }
  return out.sort((a, b) => a.period.localeCompare(b.period) || String(a.projectName).localeCompare(String(b.projectName), 'ar'));
}

/** توزيع مبلغ على المستحقات من الأقدم */
export function suggestAllocations(amount, dues) {
  let left = round2(amount);
  const out = [];
  for (const d of dues) {
    if (left < EPS) break;
    if (d.remaining <= 0) continue;
    const v = Math.min(left, d.remaining);
    out.push({ projectId: d.projectId, period: d.period, funderId: d.funderId, amount: round2(v) });
    left = round2(left - v);
  }
  return out;
}

/* ---------------- التسوية السنوية ---------------- */

/**
 * البنود × 12 شهراً، ثم الإداري والمستحق والشيكات والصافي.
 * الصافي = الشيكات − المستحق: السالب مستحق للجمعية، والموجب مقدم من الممول.
 * funderId = 'all' لكل الممولين والجمعية معاً
 */
export function annualOf({ project, year, funderId = 'all', transactions, items, parties, settlements, cheques }) {
  const periods = periodsOfYear(year);
  const months = periods.map(period => settlementOf({ project, period, transactions, items, parties, settlement: (settlements || []).find(x => x._id === settlementId(project._id, period)) }));
  const pick = (cells) => funderId === 'all' ? sum(Object.values(cells)) : round2(cells[funderId]);
  const ids = new Map();
  months.forEach((m, i) => m.rows.forEach(r => {
    if (!ids.has(r.itemId)) ids.set(r.itemId, { itemId: r.itemId, code: r.code, name: r.name, months: Array(12).fill(0) });
    ids.get(r.itemId).months[i] = pick(r.cells);
  }));
  const order = itemSort(items);
  const rows = [...ids.values()].map(r => Object.assign(r, { total: sum(r.months) })).filter(r => r.months.some(Boolean)).sort((a, b) => order.cmp(a.itemId, b.itemId));
  const subtotal = periods.map((_, i) => sum(rows, r => r.months[i]));
  const chosen = (m) => m.funders.filter(f => funderId === 'all' ? true : f.id === funderId);
  const admin = months.map(m => sum(chosen(m), f => (m.totals[f.id] || { admin: 0 }).admin));
  const due = subtotal.map((s, i) => round2(s + admin[i]));
  const allocs = (cheques || []).filter(chequeCounts).flatMap(c => (c.allocations || []).map(a => Object.assign({ cheque: c }, a)))
    .filter(a => a.projectId === project._id && String(a.period).startsWith(String(year)) && (funderId === 'all' || a.funderId === funderId));
  const paid = periods.map(p => sum(allocs.filter(a => a.period === p), a => a.amount));
  // في نسخة الكل يُقارن المحصّل بمستحق الممولين فقط، لأن مصروف الجمعية لا يقابله شيك
  const claim = funderId === 'all' ? months.map(m => sum(m.funders.filter(f => f.id !== ORG), f => (m.totals[f.id] || { due: 0 }).due)) : due;
  const net = paid.map((v, i) => round2(v - claim[i]));
  let run = 0;
  const cumulative = net.map(v => (run = round2(run + v)));
  const f = funderId === 'all' ? null : fundersOf(project, parties, [funderId]).find(x => x.id === funderId);
  return {
    project, year: String(year), funderId, funderName: f ? f.name : 'كل الجهات', adminPct: f ? f.adminPct : null, periods, rows, subtotal, admin, due, claim, paid, net, cumulative,
    totals: { subtotal: sum(subtotal), admin: sum(admin), due: sum(due), claim: sum(claim), paid: sum(paid), net: sum(net) },
    cheques: [...new Map(allocs.map(a => [a.cheque._id, a.cheque])).values()].sort((a, b) => String(a.date).localeCompare(String(b.date)))
  };
}

/* ---------------- الميزانية ---------------- */

export const budgetId = (projectId, year) => `${projectId}_${year}`;
export const budgetRowAmount = (r) => round2((+r.qty || 0) * (+r.price || 0));
/** المشروع بلا مصاريف إدارية: لا تُحسب في ميزانيته، إلا ميزانية اعتُمدت بها */
export function budgetTotals(b, project) {
  const sections = ((b && b.sections) || []).map(s => sum(s.rows || [], budgetRowAmount));
  return Object.assign({ sections }, dueOf(sum(sections), b && (adminOn(project) || b.status === 'approved') ? b.adminPct : 0));
}
export function budgetByItem(b) {
  const m = new Map();
  ((b && b.sections) || []).forEach(s => (s.rows || []).forEach(r => { if (r.itemId) m.set(r.itemId, round2((m.get(r.itemId) || 0) + budgetRowAmount(r))); }));
  return m;
}

/** المقدر والفعلي لكل بند. upTo: آخر شهر يدخل في المتوقع */
export function budgetVsActual({ budget, year, transactions, items, upTo }) {
  const plan = budgetByItem(budget), actual = new Map();
  const funderId = budget.funderId && budget.funderId !== 'all' ? budget.funderId : undefined;
  expenseLines(transactions, { projectId: budget.projectId, funderId, from: `${year}-01`, to: `${year}-12` })
    .forEach(l => actual.set(l.itemId, round2((actual.get(l.itemId) || 0) + l.amount)));
  const months = upTo && upTo.startsWith(String(year)) ? +upTo.slice(5, 7) : 12;
  const order = itemSort(items);
  const rows = [...new Set([...plan.keys(), ...actual.keys()])].sort(order.cmp).map(id => {
    const it = order.get(id), planned = plan.get(id) || 0, spent = actual.get(id) || 0;
    return { itemId: id, code: it.code, name: it.name, planned, actual: spent, remaining: round2(planned - spent), pct: planned ? spent / planned : null, projected: round2(spent / months * 12) };
  });
  const planned = sum(rows, r => r.planned), spent = sum(rows, r => r.actual);
  return { rows, months, totals: { planned, actual: spent, remaining: round2(planned - spent), pct: planned ? spent / planned : null, projected: sum(rows, r => r.projected) } };
}

/* ---------------- الإيصالات ---------------- */

export const receiptId = (book, no) => `${book}_${String(no).trim()}`;
const bookNumbers = (receipts, book) => (receipts || []).filter(r => r.book === book).map(r => parseInt(r.receiptNo, 10)).filter(Number.isFinite);
/** الرقم المقترح: التالي لآخر إيصال سُجل في الدفتر (قد تعمل الجمعية بأكثر من دفتر ورقي) */
export function nextReceiptNo(receipts, book) {
  const last = (receipts || []).filter(r => r.book === book && Number.isFinite(parseInt(r.receiptNo, 10))).sort((a, b) => createdMillis(b) - createdMillis(a) || parseInt(b.receiptNo, 10) - parseInt(a.receiptNo, 10))[0];
  if (!last) return '';
  const used = new Set(bookNumbers(receipts, book));
  let n = parseInt(last.receiptNo, 10) + 1;
  while (used.has(n)) n++;
  return String(n);
}
/** أرقام ناقصة داخل التسلسل. فجوة أكبر من maxGap تعني دفتراً آخر وليست إيصالات ناقصة */
export function missingReceiptNos(receipts, book, maxGap = 25) {
  const nums = [...new Set(bookNumbers(receipts, book))].sort((a, b) => a - b);
  const out = [];
  for (let i = 1; i < nums.length; i++) if (nums[i] - nums[i - 1] > 1 && nums[i] - nums[i - 1] <= maxGap) for (let n = nums[i - 1] + 1; n < nums[i]; n++) out.push(n);
  return out;
}

/* ---------------- المرتبات على الدفتر ---------------- */

/** نوع الاستقطاع. الكشوف القديمة لا تحمل cat فيُستنتج من الاسم */
export function deductionKind(item) {
  const cat = item.cat || '', label = item.label || '';
  if (cat) return cat;
  if (label === 'قسط سلفة') return 'advance';
  if (label.startsWith('تأمينات')) return 'insurance';
  if (label.startsWith('ضرائب')) return 'tax';
  if (label.startsWith('غياب') || label.startsWith('إجازة بدون أجر')) return 'absence';
  return 'penalty';
}

/**
 * تكلفة الموظف على المشروع: المرتب كاملاً شاملاً الضرائب والتأمينات،
 * ولا يُنقصه الخصم الجزائي. الغياب والإجازة بدون أجر لم تُستحق فتُنقصه.
 */
export function payrollCost(line) {
  const held = { tax: 0, insurance: 0, advance: 0, penalty: 0 };
  let unearned = 0;
  (line.items || []).filter(i => i.kind === 'deduction').forEach(i => {
    const k = deductionKind(i);
    if (k === 'absence') unearned = round2(unearned + i.amount);
    else held[k in held ? k : 'penalty'] = round2(held[k in held ? k : 'penalty'] + i.amount);
  });
  return { cost: round2(line.gross - unearned), net: round2(line.net), unearned, held };
}

/** قيد صرف كشف مرتبات: المدفوع والمستقطع والتكلفة الموزعة. missing: موظفون بلا توزيع */
export function payrollPosting(payroll, employees, fallback) {
  const emp = new Map((employees || []).map(e => [e._id, e]));
  const held = { tax: 0, insurance: 0, advance: 0, penalty: 0 }, byKey = new Map(), missing = [];
  let amount = 0;
  for (const l of payroll.lines || []) {
    const c = payrollCost(l), e = emp.get(l.employeeId) || {};
    amount = round2(amount + c.net);
    Object.keys(held).forEach(k => { held[k] = round2(held[k] + c.held[k]); });
    let alloc = (e.allocation || []).filter(a => a.projectId && a.itemId && +a.pct > 0);
    if (!alloc.length && fallback && fallback.projectId) alloc = [Object.assign({ pct: 100 }, fallback, e.payType === 'trip' && fallback.tripItemId ? { itemId: fallback.tripItemId } : null)];
    if (!alloc.length) { if (c.cost) missing.push(l.name); continue; }
    const pct = alloc.reduce((t, a) => t + (+a.pct), 0);
    let left = c.cost;
    alloc.forEach((a, i) => {
      const v = i === alloc.length - 1 ? left : round2(c.cost * a.pct / pct);
      left = round2(left - v);
      const key = [a.projectId, a.itemId, a.funderId || ORG].join('|');
      byKey.set(key, round2((byKey.get(key) || 0) + v));
    });
  }
  const lines = [...byKey].filter(([, v]) => v).map(([k, v]) => { const [projectId, itemId, funderId] = k.split('|'); return { projectId, itemId, funderId, amount: v }; });
  return { amount, offsets: Object.entries(held).filter(([, v]) => v).map(([kind, v]) => ({ kind, amount: v })), lines, missing };
}

/** رصيد ما استُقطع ولم يُسدد، أو ما على الموظفين من سلف (بالسالب) */
export function offsetBalance(transactions, kind) {
  return sum((transactions || []).filter(isLive).flatMap(t => t.offsets || []).filter(o => o.kind === kind), o => o.amount);
}

/** التزامات الضرائب والتأمينات لكل شهر: المستحق والمدفوع والباقي */
export function liabilitiesOf(payrolls, transactions, from, to) {
  const row = (period) => ({ period, tax: 0, insEmployee: 0, insEmployer: 0, taxPaid: 0, insPaid: 0 });
  const m = new Map();
  const at = (p) => { if (!m.has(p)) m.set(p, row(p)); return m.get(p); };
  (payrolls || []).forEach(p => (p.lines || []).forEach(l => {
    const c = payrollCost(l), r = at(p.month);
    r.tax = round2(r.tax + c.held.tax); r.insEmployee = round2(r.insEmployee + c.held.insurance); r.insEmployer = round2(r.insEmployer + (+l.employerInsurance || 0));
  }));
  (transactions || []).filter(t => isLive(t) && t.settles).forEach(t => {
    const r = at(t.settles.period);
    if (t.settles.kind === 'tax') r.taxPaid = round2(r.taxPaid + t.amount); else r.insPaid = round2(r.insPaid + t.amount);
  });
  return [...m.values()].filter(r => (!from || r.period >= from) && (!to || r.period <= to)).map(r => {
    const insurance = round2(r.insEmployee + r.insEmployer);
    return Object.assign(r, { insurance, taxLeft: round2(r.tax - r.taxPaid), insLeft: round2(insurance - r.insPaid) });
  }).sort((a, b) => a.period.localeCompare(b.period));
}

/** قيد سداد ضرائب أو تأمينات: ما استُقطع يُقفل، والباقي (حصة الجمعية) تكلفة */
export function settleLiability({ kind, amount, withheldLeft, line }) {
  const closed = round2(Math.min(round2(amount), Math.max(0, withheldLeft)));
  const cost = round2(amount - closed);
  return { offsets: closed ? [{ kind, amount: -closed }] : [], lines: cost && line ? [Object.assign({}, line, { amount: cost })] : [] };
}

/* ---------------- الفترات ---------------- */

export function presetRange(key, today) {
  const d = new Date(today + 'T12:00:00Z');
  const iso = (x) => x.toISOString().slice(0, 10);
  const shift = (n) => { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return iso(x); };
  const month = today.slice(0, 7), year = today.slice(0, 4);
  const last = (m) => { const [y, mm] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mm, 0)).getUTCDate()).padStart(2, '0')}`; };
  switch (key) {
    case 'today': return [today, today];
    case 'yesterday': return [shift(-1), shift(-1)];
    case 'week': return [shift(-((d.getUTCDay() + 1) % 7)), today]; // الأسبوع يبدأ السبت
    case 'lastMonth': { const m = addMonths(month, -1); return [`${m}-01`, last(m)]; }
    case 'quarter': { const q = Math.floor((+month.slice(5) - 1) / 3) * 3 + 1; const a = `${year}-${String(q).padStart(2, '0')}`; return [`${a}-01`, last(addMonths(a, 2))]; }
    case 'year': return [`${year}-01-01`, `${year}-12-31`];
    default: return [`${month}-01`, last(month)];
  }
}

/* ---------------- الترقية من النظام القديم ---------------- */

export const SCHEMA_VERSION = 2;

/** خطة الترقية: قائمة عمليات فقط، ولا تلمس سجلاً مكتملاً (آمنة عند التكرار) */
export function migrationPlan({ settings = {}, accounts = [], items = [], transactions = [], payrolls = [], defaultItems = [] }) {
  const ops = [];
  const defId = settings.defaultAccountId || 'cash';
  if (!accounts.some(a => a._id === defId)) ops.push({ op: 'set', col: 'accounts', id: defId, data: { name: 'الخزنة', type: 'cash', openingBalance: round2(settings.openingBalance), active: true, order: 1 } });
  const have = new Set(items.map(i => i._id));
  defaultItems.filter(i => !have.has(i._id)).forEach(({ _id, ...data }) => ops.push({ op: 'set', col: 'items', id: _id, data }));
  let tx = 0;
  transactions.forEach(t => {
    const data = {};
    if (!t.period) data.period = t.source && t.source.kind === 'payroll' ? t.source.id : String(t.date).slice(0, 7);
    if (!t.accountId) data.accountId = defId;
    if (!t.offsets && t.type === 'expense' && t.source) {
      if (t.source.kind === 'advance') data.offsets = [{ kind: 'advance', amount: -round2(t.amount) }];
      const p = t.source.kind === 'payroll' && payrolls.find(x => x.month === t.source.id);
      if (p) { const off = payrollPosting(p, [], null).offsets; if (off.length) data.offsets = off; }
    }
    if (Object.keys(data).length) { tx++; ops.push({ op: 'update', col: 'transactions', id: t._id, data }); }
  });
  ops.push({ op: 'set', col: 'meta', id: 'finance', merge: true, data: { schemaVersion: SCHEMA_VERSION, defaultAccountId: defId } });
  return { ops, counts: { transactions: tx, items: defaultItems.filter(i => !have.has(i._id)).length, accounts: accounts.some(a => a._id === defId) ? 0 : 1 } };
}

/** تطبيق الخطة على نسخة في الذاكرة لمقارنة الأرصدة قبل الحفظ */
export function applyPlan(data, ops) {
  const cols = { accounts: [...(data.accounts || [])], items: [...(data.items || [])], transactions: [...(data.transactions || [])] };
  let settings = Object.assign({}, data.settings);
  ops.forEach(o => {
    if (o.col === 'meta') { settings = Object.assign(settings, o.data); return; }
    const list = cols[o.col], i = list.findIndex(x => x._id === o.id);
    if (i < 0) list.push(Object.assign({ _id: o.id }, o.data)); else list[i] = Object.assign({}, list[i], o.data);
  });
  return Object.assign(cols, { settings });
}

/* ---------------- أرقام مكتوبة باليد ---------------- */

/** ١٢٣٫٥ أو 1,234.50 أو 12،5 ← رقم. نص غير مفهوم يرجع NaN، والفارغ '' */
/** السجلات التي تمنع حذف موظف نهائياً. فارغة = لا أثر له ويمكن حذفه */
export function employeeRecords(id, D) {
  const has = (list) => (list || []).some(x => x.employeeId === id);
  return [
    [(D.payrolls || []).some(p => has(p.lines)) || has(D.payslips), 'كشوف مرتبات معتمدة'], [has(D.advances), 'سلف'], [has(D.adjustments), 'خصومات أو مكافآت'], [has(D.tripSheets), 'كشوف حضور سائقين'], [(D.brooke || []).some(b => has(b.rows)), 'كشوف بروك'],
    [has(D.assets) || (D.accounts || []).some(a => a.holderEmployeeId === id), 'عهد']
  ].filter(([found]) => found).map(([, name]) => name);
}

/** قائمة مدرسين ملصوقة: «الاسم  الأجر التأميني  إجمالي الاستحقاق» في كل سطر. الأجر التأميني صفر = غير مؤمن عليه */
export function parseTeacherList(text, minWage = 0) {
  const rows = [], errors = [], seen = new Set();
  String(text || '').split('\n').map(s => s.trim()).filter(Boolean).forEach((line) => {
    const m = line.match(/^(.*?\D)[\s]+([\d٠-٩][\d٠-٩.,٬٫]*)\s+([\d٠-٩][\d٠-٩.,٬٫]*)$/), wage = m && parseNum(m[2]), total = m && parseNum(m[3]), name = m && m[1].replace(/\s+/g, ' ').trim();
    if (!m || !name || !Number.isFinite(wage) || !Number.isFinite(total) || !total) return errors.push(`سطر غير مفهوم: ${line}`);
    if (seen.has(norm(name))) return errors.push(`اسم مكرر: ${name}`);
    seen.add(norm(name));
    rows.push({ name, insured: wage > 0, insuranceWage: wage > 0 ? Math.max(wage, +minWage || 0) : 0, total: round2(total) });
  });
  return { rows, errors };
}

export function parseNum(text) {
  let s = String(text ?? '').replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace(/[\s\u00a0\u066C]/g, '').replace(/\u066B/g, '.').replace(/،/g, ',');
  if (!s) return '';
  if (s.includes(',') && (s.includes('.') || /^-?\d{1,3}(,\d{3})+$/.test(s))) s = s.replace(/,/g, ''); else s = s.replace(',', '.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}
