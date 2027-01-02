/* =========================================================
   الحسابات المالية والإدارية (دوال خالصة قابلة للاختبار)
   المرتبات، السلف، الخزينة، الملخصات
   ========================================================= */

import { COST_REDUCING } from './finance/defaults.js';

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const sum = (arr, fn = (x) => x) => round2(arr.reduce((t, x) => t + (Number(fn(x)) || 0), 0));

/** أنواع الطلبات الإدارية */
export const REQUEST_TYPES = ['سلفة', 'طلب شراء', 'إذن', 'شهادة / خطاب', 'عهدة', 'صيانة', 'أخرى'];
/** بنود المطالبات المالية */
export const CLAIM_CATEGORIES = ['مواصلات', 'أدوات ومستلزمات', 'ضيافة', 'أنشطة وفعاليات', 'صيانة', 'اتصالات', 'طباعة', 'أخرى'];
/** بنود الخزينة */
export const INCOME_CATEGORIES = ['تبرعات', 'منح', 'اشتراكات', 'رسوم أنشطة', 'دعم حكومي', 'إيرادات أخرى'];
export const EXPENSE_CATEGORIES = ['مرتبات', 'سلف', 'مطالبات', 'إيجار', 'كهرباء ومياه', 'مستلزمات', 'أنشطة', 'صيانة', 'مصروفات أخرى'];
export const PAYMENT_METHODS = ['نقدي', 'تحويل بنكي', 'محفظة إلكترونية', 'شيك'];
/** الخصومات والمكافآت */
export const DEDUCTION_CATEGORIES = ['تأخير', 'غياب', 'جزاء إداري', 'تأمينات', 'ضرائب', 'خصم آخر'];
export const BONUS_CATEGORIES = ['حافز', 'مكافأة', 'بدل', 'ساعات إضافية', 'إضافة أخرى'];

export const STATUS_LABELS = {
  Pending: 'قيد المراجعة', Approved: 'معتمد', Rejected: 'مرفوض', Paid: 'تم الصرف',
  Done: 'منفذ', Cancelled: 'ملغي', draft: 'مسودة', approved: 'معتمد', paid: 'مصروف'
};

/* ---------------- الشهور ---------------- */

export function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function monthDiff(from, to) {
  const [y1, m1] = from.split('-').map(Number);
  const [y2, m2] = to.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export function monthLabel(month) {
  if (!month) return '';
  const [y, m] = month.split('-').map(Number);
  return `${AR_MONTHS[m - 1]} ${y}`;
}

/* ---------------- السلف ---------------- */

/** جدول أقساط السلفة: أقساط متساوية والقسط الأخير يستوعب فرق التقريب */
export function advanceSchedule(adv) {
  const n = Math.max(1, parseInt(adv.installments, 10) || 1);
  const amount = round2(adv.amount);
  const each = Math.floor((amount / n) * 100) / 100;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const value = i === n - 1 ? round2(amount - each * (n - 1)) : each;
    rows.push({ month: addMonths(adv.startMonth, i), amount: value });
  }
  return rows;
}

export function advanceInstallmentFor(adv, month) {
  if (!adv || adv.status === 'Cancelled' || !adv.startMonth) return 0;
  const row = advanceSchedule(adv).find(r => r.month === month);
  return row ? row.amount : 0;
}

/** المتبقي من السلفة بعد الأقساط المخصومة في كشوف مرتبات معتمدة */
export function advanceRemaining(adv, approvedMonths) {
  const set = new Set(approvedMonths || []);
  const paid = sum(advanceSchedule(adv).filter(r => set.has(r.month)), r => r.amount);
  return round2(round2(adv.amount) - paid);
}

/* ---------------- السائقون ---------------- */

export const tripSheetId = (employeeId, period) => `${employeeId}_${period}`;
export function tripTotals(sheet) {
  const routes = (sheet && sheet.routes) || [];
  const counts = routes.map((_, i) => Object.values((sheet && sheet.days) || {}).reduce((t, d) => t + (+(d || [])[i] || 0), 0));
  const amounts = routes.map((r, i) => round2(counts[i] * (+r.rate || 0)));
  return { counts, amounts, count: counts.reduce((a, b) => a + b, 0), amount: sum(amounts), days: Object.values((sheet && sheet.days) || {}).filter(d => (d || []).some(x => +x)).length };
}

/* ---------------- الضرائب والتأمينات ---------------- */

/** النسب السارية في شهر */
export function ratesFor(rates, month) {
  return [...(rates || [])].filter(r => r.from && r.from.slice(0, 7) <= month).sort((a, b) => b.from.localeCompare(a.from))[0] || null;
}
export function insuranceOf(employee, rate) {
  if (!employee.insured || !rate) return { base: 0, employee: round2(employee.insurance), employer: 0 };
  let base = round2(employee.insuranceWage || employee.baseSalary);
  if (+rate.insMin) base = Math.max(base, +rate.insMin);
  if (+rate.insMax) base = Math.min(base, +rate.insMax);
  return { base, employee: round2(base * (+rate.employeeInsPct || 0) / 100), employer: round2(base * (+rate.employerInsPct || 0) / 100) };
}
/** ضريبة الشهر من الشرائح السنوية: [{ upTo, pct }] والأخيرة بلا حد */
export function taxOf(monthlyTaxable, rate) {
  const br = (rate && rate.taxBrackets) || [];
  if (!br.length) return 0;
  const annual = Math.max(0, monthlyTaxable * 12 - (+rate.personalExemption || 0));
  let tax = 0, from = 0;
  for (const b of [...br].sort((x, y) => (+x.upTo || Infinity) - (+y.upTo || Infinity))) {
    const to = +b.upTo || Infinity;
    if (annual > from) tax += (Math.min(annual, to) - from) * (+b.pct || 0) / 100;
    from = to;
  }
  return round2(tax / 12);
}

/** نوع خصم مسجل يدوياً حسب بنده */
export function adjustmentKind(category, reducing = COST_REDUCING) {
  if (category === 'تأمينات') return 'insurance';
  if (category === 'ضرائب') return 'tax';
  return reducing.includes(category) ? 'absence' : 'penalty';
}

/* ---------------- فئات كشوف المرتبات ---------------- */

export const STAFF_GROUPS = { teachers: 'المدرسين', drivers: 'السائقين', workers: 'العمال' };
/** فئة الموظف من وظيفته: مدرس، سائق، وكل من عداهما عامل. يقبل الموظف أو سطره في الكشف */
export function staffGroup(x) {
  const job = String(x.jobTitle || '').replace(/[\u064B-\u0652\u0640]/g, '').trim();
  if (/(^|\s)(ال)?سا[ئي]ق/.test(job)) return 'drivers';
  if (/(^|\s)(ال)?(مدرس|معلم)/.test(job) && !/^(عامل|حارس)/.test(job)) return 'teachers';
  return x.payType === 'trip' ? 'drivers' : 'workers';
}
export const isBankPaid = (line) => /بنك/.test(line.paymentMethod || '');
/** جزء من الكشف بإجمالياته. idx: مكان السطر في الكشف الكامل */
export function payrollPart(payroll, keep) {
  const lines = payroll.lines.map((l, idx) => Object.assign({}, l, { idx })).filter(keep);
  return Object.assign({}, payroll, { lines, totals: { employees: lines.length, gross: sum(lines, l => l.gross), deductions: sum(lines, l => l.deductions), net: sum(lines, l => l.net) } });
}

/* ---------------- كشف بروك ---------------- */

/** «عن 3 أشهر: يناير، فبراير 2027، ...» وتُذكر السنة مرة واحدة لشهورها */
export function monthsText(months) {
  const list = [...months].sort(), n = list.length;
  if (n === 1) return `عن شهر ${monthLabel(list[0])}`;
  const years = [...new Set(list.map(m => m.slice(0, 4)))];
  const names = years.map(y => `${list.filter(m => m.startsWith(y)).map(m => AR_MONTHS[+m.slice(5) - 1]).join('، ')} ${y}`).join('، ');
  return `عن ${n === 2 ? 'شهرين' : `${n} ${n <= 10 ? 'أشهر' : 'شهراً'}`}: ${names}`;
}
/** من صُرف له نفس الشهر في كشف بروك آخر */
export function brookeOverlap(sheet, all) {
  const paid = (all || []).filter(b => b._id !== sheet._id && b.status === 'paid');
  return sheet.rows.map(r => ({ name: r.name, months: sheet.months.filter(m => paid.some(b => b.months.includes(m) && b.rows.some(x => x.employeeId === r.employeeId))) })).filter(o => o.months.length);
}

/* ---------------- الزيادة السنوية ---------------- */

/** الأساسي الساري في شهر: baseSalary هو الأحدث، وما قبل سريان زيادة يُحسب بالأساسي القديم */
export function salaryFor(employee, month) {
  const next = (employee.raises || []).filter(r => r.effective > month).sort((a, b) => a.effective.localeCompare(b.effective))[0];
  return round2(next ? next.oldBase : employee.baseSalary);
}

/**
 * خطة زيادة بنسبة من شهر. who: teachers أو workers أو معرّف موظف واحد.
 * من له زيادة تغطي الشهر (كنسبة خاصة به) يُستثنى من الزيادة الجماعية.
 * بأثر رجعي: فرق الشهور من from حتى reportMonth يُصرف مكافأة واحدة في كشف reportMonth،
 * والأساسي الجديد يسري من الشهر التالي له حتى لا يُصرف فرق شهر الكشف مرتين.
 */
export const canRaise = (e) => e.active !== false && (e.payType || 'monthly') === 'monthly' && +e.baseSalary > 0;
export function raisePlan({ who = 'teachers', employees = [], payrolls = [], pct, from, retro = false, reportMonth = '' }) {
  const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || ''), fail = (error) => ({ error, rows: [], skipped: [], total: 0, approved: [] });
  if (!(pct > 0 && pct <= 100)) return fail('اكتب نسبة الزيادة (من 0 إلى 100)');
  if (!isMonth(from)) return fail('اختر شهر بداية الزيادة');
  if (retro) {
    if (!isMonth(reportMonth) || reportMonth < from) return fail('شهر إنشاء الكشف يجب ألا يسبق شهر بداية الزيادة');
    const last = payrolls.map(p => p.month).filter(m => m >= reportMonth).sort().pop();
    if (last) return fail(`كشف مرتبات ${monthLabel(last)} معتمد. اختر شهراً بعده لصرف الفارق، أو أعد فتح الكشف أولاً`);
  }
  const effective = retro ? addMonths(reportMonth, 1) : from;
  const all = employees.filter(e => canRaise(e) && (STAFF_GROUPS[who] ? staffGroup(e) === who : e._id === who));
  if (!all.length) return fail('لا يوجد موظف له راتب أساسي شهري في هذا الاختيار. راجع الوظيفة والراتب في بيانات الموظفين');
  const covered = (e) => (e.raises || []).some(r => r.effective >= from), list = all.filter(e => !covered(e)), skipped = all.filter(covered).map(e => e.name);
  if (!list.length) return fail(`توجد زيادة مطبقة بالفعل على ${all.length === 1 ? all[0].name : 'كل المختارين'} تغطي هذا الشهر. اختر شهراً بعدها أو ألغِ الزيادة السابقة`);
  const rows = list.map(e => {
    const oldBase = round2(e.baseSalary), newBase = round2(oldBase * (1 + pct / 100)), monthly = round2(newBase - oldBase);
    const hired = (e.hireDate || '').slice(0, 7), start = hired > from ? hired : from;
    const months = retro ? Math.max(0, monthDiff(start, reportMonth) + 1) : 0;
    return { employeeId: e._id, name: e.name, jobTitle: e.jobTitle || '', oldBase, newBase, monthly, months, due: round2(monthly * months) };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  return { error: '', pct, from, retro, reportMonth: retro ? reportMonth : '', effective, rows, skipped, total: sum(rows, r => r.due), approved: payrolls.map(p => p.month).filter(m => m >= from).sort() };
}

/** الزيادات المطبقة مجمعة من سجلات الموظفين، الأحدث أولاً */
export function raiseHistory(employees) {
  const m = new Map();
  (employees || []).forEach(e => (e.raises || []).forEach(r => {
    if (!m.has(r.id)) m.set(r.id, { id: r.id, pct: r.pct, from: r.from, effective: r.effective, reportMonth: r.reportMonth || '', retro: !!r.reportMonth, date: r.date, rows: [] });
    m.get(r.id).rows.push(Object.assign({}, r, { employeeId: e._id, name: e.name, jobTitle: e.jobTitle || '' }));
  }));
  return [...m.values()].map(x => Object.assign(x, { rows: x.rows.sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')), total: sum(x.rows, r => r.due) })).sort((a, b) => b.effective.localeCompare(a.effective));
}

/* ---------------- المرتبات ---------------- */

/**
 * حساب كشف مرتبات شهر.
 * @param {object} p
 * @param {string} p.month           YYYY-MM
 * @param {Array}  p.employees       الموظفون النشطون
 * @param {Array}  p.adjustments     خصومات ومكافآت (kind: deduction|bonus, month)
 * @param {Array}  p.advances        السلف
 * @param {Map|object} p.absences    uid -> { absentDays, unpaidLeaveDays, absentDates? }
 * @param {object} p.settings        { workDaysPerMonth, rates, costReducing }
 * @param {Array}  p.tripSheets      كشوف حضور السائقين
 */
export function computePayroll(p) {
  const { month } = p;
  const workDays = Math.max(1, Number(p.settings && p.settings.workDaysPerMonth) || 30);
  const rate = ratesFor(p.settings && p.settings.rates, month);
  const reducing = (p.settings && p.settings.costReducing) || COST_REDUCING;
  const absences = p.absences instanceof Map ? p.absences : new Map(Object.entries(p.absences || {}));

  const lines = (p.employees || [])
    .filter(e => e.active !== false && (!e.hireDate || e.hireDate.slice(0, 7) <= month))
    .map(e => (e.raises ? Object.assign({}, e, { baseSalary: salaryFor(e, month) }) : e))
    .map(e => {
      const sheet = (p.tripSheets || []).find(t => t.employeeId === e._id && t.period === month);
      const trips = e.payType === 'trip' || e.payType === 'day' ? tripTotals(sheet) : null;
      const base = trips ? trips.amount : round2(e.baseSalary);
      const allowances = round2(e.allowances);
      const daily = trips ? 0 : round2(base / workDays);
      const items = [];
      const earn = (label, amount) => { if (round2(amount)) items.push({ kind: 'earning', label, amount: round2(amount) }); };
      const deduct = (label, amount, cat) => { if (round2(amount)) items.push({ kind: 'deduction', label, amount: round2(amount), cat }); };

      earn(trips ? `أجر ${trips.count} ${e.payType === 'day' ? 'يوم' : 'مرة'}` : 'الراتب الأساسي', base);
      earn('بدلات ثابتة', allowances);

      const myAdj = (p.adjustments || []).filter(a => a.employeeId === e._id && a.month === month);
      myAdj.filter(a => a.kind === 'bonus').forEach(a => earn(`${a.category}${a.reason ? ' — ' + a.reason : ''}`, a.amount));

      const abs = (e.uid && absences.get(e.uid)) || { absentDays: 0, unpaidLeaveDays: 0 };
      const absentDays = e.deductAbsence ? (abs.absentDays || 0) : 0;
      // الغياب المسجل في الحضور حتى لو لم يُفعّل الخصم التلقائي (للتنبيه عند إعداد الكشف)
      const foundDays = abs.absentDays || 0;
      const absenceAdj = myAdj.filter(a => a.kind === 'deduction' && a.category === 'غياب');
      const absence = {
        days: foundDays, dates: abs.absentDates || [], amount: round2(daily * foundDays),
        applied: !!e.deductAbsence ? 'auto' : absenceAdj.length ? 'manual' : '',
        manualAmount: sum(absenceAdj, a => round2(a.amount))
      };
      const unpaidDays = abs.unpaidLeaveDays || 0;
      if (absentDays) deduct(`غياب ${absentDays} يوم`, daily * absentDays, 'absence');
      if (unpaidDays) deduct(`إجازة بدون أجر ${unpaidDays} يوم`, daily * unpaidDays, 'absence');

      myAdj.filter(a => a.kind === 'deduction').forEach(a => deduct(`${a.category}${a.reason ? ' — ' + a.reason : ''}`, a.amount, adjustmentKind(a.category, reducing)));

      (p.advances || []).filter(a => a.employeeId === e._id).forEach(a => {
        const inst = advanceInstallmentFor(a, month);
        if (inst) deduct('قسط سلفة', inst, 'advance');
      });

      const gross = sum(items.filter(i => i.kind === 'earning'), i => i.amount);
      const ins = insuranceOf(e, rate);
      deduct('تأمينات اجتماعية', ins.employee, 'insurance');
      const unearned = sum(items.filter(i => i.cat === 'absence'), i => i.amount);
      const tax = !e.taxable ? 0 : +e.taxFixed ? round2(e.taxFixed) : taxOf(round2(gross - unearned - ins.employee), rate);
      deduct('ضريبة كسب العمل', tax, 'tax');

      const deductions = sum(items.filter(i => i.kind === 'deduction'), i => i.amount);
      return {
        employeeId: e._id, employeeUid: e.uid || '', name: e.name, jobTitle: e.jobTitle || '',
        paymentMethod: e.paymentMethod || 'نقدي',
        payType: e.payType || 'monthly', trips: trips ? trips.count : 0, insured: !!e.insured, insuranceBase: ins.base, employerInsurance: ins.employer, tax,
        ...(trips && sheet ? { tripSheet: { routes: sheet.routes || [], days: sheet.days || {} } } : {}),
        baseSalary: base, dailyRate: daily, absentDays, unpaidLeaveDays: unpaidDays, absence,
        items, gross, deductions, net: round2(gross - deductions)
      };
    })
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));

  return {
    month,
    lines,
    totals: {
      employees: lines.length,
      gross: sum(lines, l => l.gross),
      deductions: sum(lines, l => l.deductions),
      net: sum(lines, l => l.net)
    }
  };
}

/* ---------------- الخزينة ---------------- */

/** الحركات التي تدخل ملخصات الخزينة: لا ملغاة ولا تحويل بين الحسابات ولا بيانات تاريخية مستوردة */
export const inTotals = (t) => !t.void && !t.noCash && t.type !== 'transfer';
const signed = (t) => (t.type === 'income' ? 1 : -1) * round2(t.amount);
/** وقت إنشاء السجل لترتيب حركات اليوم الواحد (السجل الذي لم يُرفع بعد يُعتبر الأحدث) */
export function createdMillis(r) {
  const c = r && r.createdAt;
  if (c == null) return Number.MAX_SAFE_INTEGER;
  if (typeof c.toMillis === 'function') return c.toMillis();
  if (typeof c.seconds === 'number') return c.seconds * 1000 + Math.floor((c.nanoseconds || 0) / 1e6);
  const t = Date.parse(c);
  return Number.isFinite(t) ? t : Number.MAX_SAFE_INTEGER;
}
const byDate = (a, b) => String(a.date).localeCompare(String(b.date)) || createdMillis(a) - createdMillis(b);

/** كشف حساب الخزينة لفترة مع الرصيد الجاري */
export function treasuryStatement({ transactions, openingBalance = 0, start, end }) {
  const all = (transactions || []).filter(inTotals).sort(byDate);
  const opening = round2((Number(openingBalance) || 0) + sum(all.filter(t => start && t.date < start), signed));
  let balance = opening;
  const rows = all.filter(t => (!start || t.date >= start) && (!end || t.date <= end)).map(t => {
    balance = round2(balance + signed(t));
    return Object.assign({}, t, { balance });
  });
  const income = sum(rows.filter(r => r.type === 'income'), r => r.amount);
  const expense = sum(rows.filter(r => r.type === 'expense'), r => r.amount);
  return { opening, rows, income, expense, net: round2(income - expense), closing: round2(opening + income - expense) };
}

export function summarizeByCategory(transactions) {
  const map = new Map();
  for (const t of (transactions || []).filter(inTotals)) {
    const key = `${t.type}|${t.category || 'غير مصنف'}`;
    if (!map.has(key)) map.set(key, { type: t.type, category: t.category || 'غير مصنف', total: 0, count: 0 });
    const r = map.get(key);
    r.total = round2(r.total + round2(t.amount));
    r.count++;
  }
  return [...map.values()].sort((a, b) => (a.type === b.type ? b.total - a.total : a.type === 'income' ? -1 : 1));
}

export function monthlySummary(transactions, year) {
  const rows = [];
  for (let m = 1; m <= 12; m++) {
    const month = `${year}-${String(m).padStart(2, '0')}`;
    const list = (transactions || []).filter(t => inTotals(t) && String(t.date).startsWith(month));
    const income = sum(list.filter(t => t.type === 'income'), t => t.amount);
    const expense = sum(list.filter(t => t.type === 'expense'), t => t.amount);
    const payroll = sum(list.filter(t => t.type === 'expense' && t.category === 'مرتبات'), t => t.amount);
    rows.push({ month, income, expense, payroll, net: round2(income - expense) });
  }
  return rows;
}

export function countByStatus(items) {
  const out = {};
  (items || []).forEach(i => { out[i.status] = (out[i.status] || 0) + 1; });
  return out;
}

/* ---------------- الصادر والوارد ---------------- */

/** رقم القيد التالي في سجل الصادر أو الوارد للسنة */
export function nextSerial(records, direction, year) {
  const nums = (records || [])
    .filter(r => r.direction === direction && String(r.date).startsWith(String(year)))
    .map(r => parseInt(String(r.serial || '').split('/').pop(), 10))
    .filter(n => Number.isFinite(n));
  const next = (nums.length ? Math.max(...nums) : 0) + 1;
  return `${year}/${String(next).padStart(4, '0')}`;
}

/** تفقيط المبلغ بالعربية (للإيصالات وكشوف المرتبات) */
export function amountInWords(value) {
  const n = Math.floor(round2(value));
  const piastres = Math.round((round2(value) - n) * 100);
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const tens = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  const below1000 = (x) => {
    const parts = [];
    if (x >= 100) { parts.push(hundreds[Math.floor(x / 100)]); x %= 100; }
    if (x >= 20) { const o = x % 10; parts.push(o ? `${ones[o]} و${tens[Math.floor(x / 10)]}` : tens[Math.floor(x / 10)]); }
    else if (x > 0) parts.push(ones[x]);
    return parts.join(' و');
  };
  // تمييز العدد: 3-10 جمع، 11-99 مفرد منصوب، وما عدا ذلك مفرد
  const unit = (x, w) => {
    const r = x % 100;
    if (r >= 3 && r <= 10) return w.few;
    if (r >= 11) return w.many;
    return w.one;
  };
  const counted = (x, w) => {
    if (x === 1) return w.single || w.one;
    if (x === 2) return w.dual;
    return `${below1000(x)} ${unit(x, w)}`;
  };
  const MILLION = { one: 'مليون', dual: 'مليونان', few: 'ملايين', many: 'مليوناً' };
  const THOUSAND = { one: 'ألف', dual: 'ألفان', few: 'آلاف', many: 'ألفاً' };
  const POUND = { one: 'جنيه', single: 'جنيه واحد', dual: 'جنيهان', few: 'جنيهات', many: 'جنيهاً' };
  const PIASTRE = { one: 'قرش', single: 'قرش واحد', dual: 'قرشان', few: 'قروش', many: 'قرشاً' };
  if (n === 0 && !piastres) return 'صفر جنيه';
  const parts = [];
  const millions = Math.floor(n / 1e6), thousands = Math.floor((n % 1e6) / 1000), rest = n % 1000;
  if (millions) parts.push(counted(millions, MILLION));
  if (thousands) parts.push(counted(thousands, THOUSAND));
  let text = '';
  if (n) {
    // "جنيه واحد" و"جنيهان" فقط إذا كان المبلغ كله 1 أو 2
    if (n === 1 || n === 2) text = counted(n, POUND);
    else {
      if (rest) parts.push(below1000(rest));
      text = parts.join(' و') + ' ' + (rest ? unit(rest, POUND) : POUND.one);
    }
  }
  if (piastres) text += `${text ? ' و' : ''}${counted(piastres, PIASTRE)}`;
  return text + ' فقط لا غير';
}
