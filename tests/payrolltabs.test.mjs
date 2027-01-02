// كشوف المرتبات الأربعة والزيادة السنوية (بيانات وهمية)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './finance-fixture.mjs';
import * as F from '../js/finance.js';
import * as L from '../js/finance/ledger.js';
import * as M from '../js/finance/models.js';
import { buildWorkbook } from '../js/finance/workbook.js';

const text = (m) => new TextDecoder().decode(buildWorkbook({ title: m.title, sheets: M.sheetsOf(m) }));
const T = (o) => Object.assign({ _id: 't', name: 'مدرس', jobTitle: 'مدرس', baseSalary: 3000 }, o);

test('تصنيف الموظفين', () => {
  const g = (jobTitle, payType) => F.staffGroup({ jobTitle, payType });
  assert.deepEqual([g('مُدرّسة رسم'), g('معلم'), g('سائق'), g('السائق'), g('عاملة مدرسة'), g('محاسب'), g(''), g('', 'trip'), g('عامل', 'day')],
    ['teachers', 'teachers', 'drivers', 'drivers', 'workers', 'workers', 'workers', 'drivers', 'workers']);
});

test('كشف السائق: سطر لكل خط ويوم والصافي بعد الخصم، والبنك اسم ومبلغ فقط', () => {
  const D = fixture(); D.employees[0].paymentMethod = 'تحويل بنكي'; D.employees.push({ _id: 'e3', name: 'عامل تجريبي', jobTitle: 'عامل', baseSalary: 1000 });
  const p = F.computePayroll({ month: '2025-02', employees: D.employees, tripSheets: D.tripSheets, adjustments: [{ employeeId: 'e2', month: '2025-02', kind: 'deduction', category: 'تأخير', amount: 20 }], settings: D.settings });
  const d = M.payrollTabModel(D, p, 'drivers'), t = d.tables[0], line = p.lines.find(l => l.employeeId === 'e2');
  assert.deepEqual(t.columns.map(c => c.label), ['خط السير', 'اليوم', 'عدد المرات', 'السعر', 'الإجمالي']);
  assert.equal(t.rows.length, 5); assert.equal(F.sum(t.rows, r => r.amount), 315); assert.equal(line.net, 295);
  assert.equal(t.footer.at(-1).cells.amount.v, 295); assert.equal(d.signatures[0].label, 'توقيع السائق');
  const b = M.payrollTabModel(D, p, 'bank').tables[0];
  assert.deepEqual(b.columns.map(c => c.label), ['الاسم', 'مبلغ التحويل']);
  assert.deepEqual(b.rows, [{ name: 'معلمة تجريبية', net: p.lines.find(l => l.employeeId === 'e1').net }]);
  const book = M.payrollBook(D, p); assert.deepEqual(book.sheets.map(s => s.name), ['المدرسين', 'سائق تجريبي', 'العمال', 'التحويل البنكي']);
  assert.ok(!/undefined|NaN|\[object/.test(text(book)));
  assert.equal(F.sum(['teachers', 'drivers', 'workers'], g => F.payrollPart(p, l => F.staffGroup(l) === g).totals.net), p.totals.net);
});

test('كشف سائق معتمد لا يتغير بتعديل الحضور بعده', () => {
  const D = fixture(), p = D.payrolls[1], l = p.lines.find(x => x.employeeId === 'e2');
  D.tripSheets.find(t => t.period === '2025-02').days['20'] = [5, 5];
  assert.equal(F.sum(M.driverPayModel(D, p, l).tables[0].rows, r => r.amount), 315);
  const { tripSheet, ...old } = l;
  assert.equal(F.sum(M.driverPayModel(D, p, old).tables[0].rows, r => r.amount), 315);
});

const apply = (e, p) => { const r = p.rows.find(x => x.employeeId === e._id); return Object.assign({}, e, { baseSalary: r.newBase, raises: [...(e.raises || []), { ...r, id: 'R', pct: p.pct, from: p.from, effective: p.effective, reportMonth: p.reportMonth }] }); };
const pay = (e, month, adjustments = []) => F.computePayroll({ month, employees: [e], adjustments, settings: {} }).lines[0].net;

test('زيادة بأثر رجعي: الفارق شامل شهر الكشف ولا يُصرف مرتين', () => {
  const p = F.raisePlan({ employees: [T(), T({ _id: 'n', name: 'جديد', hireDate: '2026-09-10' }), { _id: 'w', name: 'عامل', jobTitle: 'عامل', baseSalary: 900 }], payrolls: [{ month: '2026-09' }], pct: 10, from: '2026-07', retro: true, reportMonth: '2026-10' });
  assert.equal(p.error, ''); assert.equal(p.effective, '2026-11');
  assert.deepEqual(p.rows.map(r => [r.employeeId, r.months, r.due]).sort(), [['n', 2, 600], ['t', 4, 1200]]);
  const e = apply(T(), p), adj = [{ employeeId: 't', month: '2026-10', kind: 'bonus', category: 'فارق', amount: 1200 }];
  const total = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].reduce((t, m) => t + pay(e, m, adj), 0);
  assert.equal(total, 3300 * 5);
  const h = F.raiseHistory([e]); assert.equal(h[0].total, 1200);
  assert.ok(!/undefined|NaN/.test(text(M.raiseModel({ settings: {} }, h[0]))));
});

test('زيادة بلا أثر رجعي، وحالات الرفض', () => {
  const base = { employees: [T()], payrolls: [], pct: 10, from: '2026-07' }, p = F.raisePlan(base), e = apply(T(), p);
  assert.equal(pay(e, '2026-06'), 3000); assert.equal(pay(e, '2026-07'), 3300);
  assert.ok(F.raisePlan({ ...base, employees: [e] }).error, 'تكرار');
  const again = F.raisePlan({ ...base, employees: [e], from: '2027-07' }); assert.equal(again.rows[0].newBase, 3630);
  const e2 = apply(e, again); assert.deepEqual(['2026-06', '2027-06', '2027-07'].map(m => pay(e2, m)), [3000, 3300, 3630]);
  assert.ok(F.raisePlan({ ...base, pct: NaN }).error); assert.ok(F.raisePlan({ ...base, retro: true, reportMonth: '2026-06' }).error);
  assert.ok(F.raisePlan({ ...base, retro: true, reportMonth: '2026-08', payrolls: [{ month: '2026-08' }] }).error);
});

test('لصق قائمة مدرسين: الأجر التأميني يُرفع للحد الأدنى والإجمالي ثابت', () => {
  const r = L.parseTeacherList('مدرسة أولى\t2,300.00\t10,500.50\nمدرس ثانٍ \t0.00\t2,035.00\n', 3200);
  assert.deepEqual(r, { errors: [], rows: [{ name: 'مدرسة أولى', insured: true, insuranceWage: 3200, total: 10500.5 }, { name: 'مدرس ثانٍ', insured: false, insuranceWage: 0, total: 2035 }] });
  assert.equal(L.parseTeacherList('سطر ناقص 100\nأ ب 0 5\nأ ب 0 6').errors.length, 2);
  const line = F.computePayroll({ month: '2027-01', employees: [T({ baseSalary: 10500.5, insured: true, insuranceWage: 3200 })], settings: { rates: [{ from: '2027-01-01', employeeInsPct: 11, insMin: 3200 }] } }).lines[0];
  assert.equal(line.net, 10148.5);
});

test('زيادة بنسبة مختلفة لعامل معين ثم زيادة الباقين', () => {
  const W = (o) => T(Object.assign({ jobTitle: 'عامل', baseSalary: 1000 }, o)), a = W({ _id: 'a', name: 'أ' }), b = W({ _id: 'b', name: 'ب' }), base = { payrolls: [], from: '2027-01' };
  const one = F.raisePlan({ ...base, who: 'a', pct: 20, employees: [a, b, T()] }); assert.deepEqual(one.rows.map(r => [r.employeeId, r.newBase]), [['a', 1200]]);
  const rest = F.raisePlan({ ...base, who: 'workers', pct: 10, employees: [apply(a, one), b, T()] });
  assert.deepEqual(rest.rows.map(r => [r.employeeId, r.newBase]), [['b', 1100]]); assert.deepEqual(rest.skipped, ['أ']);
});

test('حذف موظف: مسموح لمن لا سجلات له فقط', () => {
  const D = fixture();
  assert.deepEqual(L.employeeRecords('new', D), []); assert.deepEqual(L.employeeRecords('e2', D), ['كشوف مرتبات معتمدة', 'كشوف حضور سائقين']);
  assert.deepEqual(L.employeeRecords('x', { accounts: [{ holderEmployeeId: 'x' }], advances: [{ employeeId: 'x' }] }), ['سلف', 'عهد']);
});

test('كشف بروك: أسماء الشهور والتكرار والأعمدة الثلاثة', () => {
  assert.equal(F.monthsText(['2027-01']), 'عن شهر يناير 2027'); assert.equal(F.monthsText(['2027-01', '2026-12']), 'عن شهرين: ديسمبر 2026، يناير 2027');
  assert.equal(F.monthsText(['2027-03', '2027-01', '2027-02']), 'عن 3 أشهر: يناير، فبراير، مارس 2027');
  const old = { _id: 'o', status: 'paid', months: ['2027-01', '2027-02'], rows: [{ employeeId: 'e1', name: 'أ' }] }, b = { _id: 'n', status: 'draft', months: ['2027-02', '2027-03'], rows: [{ employeeId: 'e1', name: 'أ', amount: 2000 }, { employeeId: 'e2', name: 'ب', amount: 1500 }], total: 3500 };
  assert.deepEqual(F.brookeOverlap(b, [old, b]), [{ name: 'أ', months: ['2027-02'] }]); assert.deepEqual(F.brookeOverlap(b, [{ ...old, status: 'draft' }]), []);
  const m = M.brookeModel({ settings: {} }, b); assert.deepEqual(m.tables[0].columns.map(c => c.label), ['الاسم', 'المبلغ', 'التوقيع']); assert.ok(!/undefined|NaN/.test(text(m)));
});
