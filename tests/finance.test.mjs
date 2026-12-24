import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  round2, monthRange, addMonths, monthDiff, advanceSchedule, advanceInstallmentFor, advanceRemaining,
  computePayroll, treasuryStatement, summarizeByCategory, monthlySummary, nextSerial, amountInWords
} from '../js/finance.js';

test('حدود الشهر وإضافة الشهور', () => {
  assert.deepEqual(monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
  assert.deepEqual(monthRange('2028-02'), { start: '2028-02-01', end: '2028-02-29' });
  assert.equal(addMonths('2026-11', 3), '2027-02');
  assert.equal(monthDiff('2026-11', '2027-02'), 3);
});

test('أقساط السلفة متساوية والأخير يستوعب الكسر', () => {
  const adv = { amount: 1000, installments: 3, startMonth: '2026-11' };
  const s = advanceSchedule(adv);
  assert.deepEqual(s.map(r => r.month), ['2026-11', '2026-12', '2027-01']);
  assert.deepEqual(s.map(r => r.amount), [333.33, 333.33, 333.34]);
  assert.equal(round2(s.reduce((t, r) => t + r.amount, 0)), 1000);
  assert.equal(advanceInstallmentFor(adv, '2026-12'), 333.33);
  assert.equal(advanceInstallmentFor(adv, '2027-02'), 0);
  assert.equal(advanceInstallmentFor({ ...adv, status: 'Cancelled' }, '2026-11'), 0);
  assert.equal(advanceRemaining(adv, ['2026-11', '2026-12']), 333.34);
});

test('كشف المرتبات: بدلات، مكافآت، خصومات، غياب، إجازة بدون أجر، سلفة، تأمينات', () => {
  const employees = [
    { _id: 'e1', uid: 'u1', name: 'محمد', baseSalary: 3000, allowances: 200, insurance: 110, deductAbsence: true },
    { _id: 'e2', uid: 'u2', name: 'سهيلة', baseSalary: 4500, deductAbsence: false },
    { _id: 'e3', name: 'عامل', baseSalary: 2000, active: false },
    { _id: 'e4', name: 'جديد', baseSalary: 2000, hireDate: '2027-01-05' }
  ];
  const adjustments = [
    { employeeId: 'e1', month: '2026-12', kind: 'bonus', category: 'حافز', amount: 150 },
    { employeeId: 'e1', month: '2026-12', kind: 'deduction', category: 'تأخير', amount: 50, reason: '3 مرات' },
    { employeeId: 'e1', month: '2026-11', kind: 'deduction', category: 'جزاء إداري', amount: 999 }
  ];
  const advances = [{ employeeId: 'e1', amount: 600, installments: 2, startMonth: '2026-12' }];
  const absences = new Map([['u1', { absentDays: 2, unpaidLeaveDays: 1 }], ['u2', { absentDays: 5, unpaidLeaveDays: 0 }]]);
  const p = computePayroll({ month: '2026-12', employees, adjustments, advances, absences, settings: { workDaysPerMonth: 30 } });

  assert.equal(p.lines.length, 2, 'يستبعد غير النشط ومن لم يُعيَّن بعد');
  const m = p.lines.find(l => l.employeeId === 'e1');
  assert.equal(m.dailyRate, 100);
  assert.equal(m.gross, 3350);                       // 3000 + 200 + 150
  assert.equal(m.deductions, 100 * 2 + 100 + 50 + 300 + 110);
  assert.equal(m.net, 3350 - 760);
  assert.ok(m.items.some(i => i.label === 'قسط سلفة' && i.amount === 300));
  assert.ok(!m.items.some(i => i.amount === 999), 'خصومات الشهور الأخرى لا تدخل');

  const s = p.lines.find(l => l.employeeId === 'e2');
  assert.equal(s.absentDays, 0, 'الغياب لا يُخصم إلا إذا فُعّل للموظف');
  assert.equal(s.net, 4500);
  // تنبيه الغياب يظهر حتى لو لم يُفعّل الخصم
  assert.deepEqual([s.absence.days, s.absence.amount, s.absence.applied], [5, 750, '']);
  assert.deepEqual([m.absence.days, m.absence.amount, m.absence.applied], [2, 200, 'auto']);
  assert.equal(p.totals.net, 2590 + 4500);
});

test('كشف حساب الخزينة: رصيد افتتاحي وجاري وختامي', () => {
  const tx = [
    { date: '2026-11-20', type: 'income', amount: 500, category: 'تبرعات' },
    { date: '2026-12-01', type: 'income', amount: 10000, category: 'منح' },
    { date: '2026-12-05', type: 'expense', amount: 2500.5, category: 'مرتبات' },
    { date: '2027-01-01', type: 'expense', amount: 100, category: 'إيجار' }
  ];
  const st = treasuryStatement({ transactions: tx, openingBalance: 1000, start: '2026-12-01', end: '2026-12-31' });
  assert.equal(st.opening, 1500);
  assert.deepEqual(st.rows.map(r => r.balance), [11500, 8999.5]);
  assert.equal(st.income, 10000);
  assert.equal(st.expense, 2500.5);
  assert.equal(st.closing, 8999.5);
});

test('حركات اليوم الواحد تُرتب بوقت الإنشاء، وغير المرفوعة في الآخر', () => {
  const tx = [
    { date: '2026-12-05', type: 'expense', amount: 300, createdAt: null },
    { date: '2026-12-05', type: 'expense', amount: 200, createdAt: { seconds: 200 } },
    { date: '2026-12-05', type: 'income', amount: 1000, createdAt: { toMillis: () => 100000 } },
    { date: '2026-12-05', type: 'income', amount: 50, createdAt: '2026-12-05T10:00:00Z' }
  ];
  const st = treasuryStatement({ transactions: tx });
  assert.deepEqual(st.rows.map(r => r.amount), [1000, 200, 50, 300]);
  assert.deepEqual(st.rows.map(r => r.balance), [1000, 800, 850, 550]);
});

test('ملخص البنود والشهور', () => {
  const tx = [
    { date: '2026-03-01', type: 'income', amount: 100, category: 'تبرعات' },
    { date: '2026-03-02', type: 'income', amount: 50, category: 'تبرعات' },
    { date: '2026-03-03', type: 'expense', amount: 70, category: 'مرتبات' }
  ];
  const cats = summarizeByCategory(tx);
  assert.deepEqual(cats[0], { type: 'income', category: 'تبرعات', total: 150, count: 2 });
  const months = monthlySummary(tx, 2026);
  assert.equal(months.length, 12);
  assert.deepEqual(months[2], { month: '2026-03', income: 150, expense: 70, payroll: 70, net: 80 });
});

test('أرقام قيد الصادر والوارد مستقلة لكل سنة واتجاه', () => {
  const recs = [
    { direction: 'in', date: '2026-01-02', serial: '2026/0007' },
    { direction: 'out', date: '2026-01-02', serial: '2026/0002' },
    { direction: 'in', date: '2025-05-01', serial: '2025/0040' }
  ];
  assert.equal(nextSerial(recs, 'in', 2026), '2026/0008');
  assert.equal(nextSerial(recs, 'out', 2026), '2026/0003');
  assert.equal(nextSerial(recs, 'in', 2027), '2027/0001');
});

test('تفقيط المبالغ', () => {
  assert.equal(amountInWords(1250), 'ألف ومائتان وخمسون جنيهاً فقط لا غير');
  assert.equal(amountInWords(3), 'ثلاثة جنيهات فقط لا غير');
  assert.equal(amountInWords(1), 'جنيه واحد فقط لا غير');
  assert.equal(amountInWords(21), 'واحد وعشرون جنيهاً فقط لا غير');
  assert.equal(amountInWords(100), 'مائة جنيه فقط لا غير');
  assert.equal(amountInWords(1000), 'ألف جنيه فقط لا غير');
  assert.equal(amountInWords(5000.5), 'خمسة آلاف جنيه وخمسون قرشاً فقط لا غير');
  assert.equal(amountInWords(0.05), 'خمسة قروش فقط لا غير');
  assert.equal(amountInWords(52787.75), 'اثنان وخمسون ألفاً وسبعمائة وسبعة وثمانون جنيهاً وخمسة وسبعون قرشاً فقط لا غير');
  assert.equal(amountInWords(1074631.8), 'مليون وأربعة وسبعون ألفاً وستمائة وواحد وثلاثون جنيهاً وثمانون قرشاً فقط لا غير');
  assert.equal(amountInWords(2000000), 'مليونان جنيه فقط لا غير');
});

test('تنبيه الغياب: أيام وتواريخ ومبلغ، ويُعتبر مطبقاً ببند «غياب» يدوي', () => {
  const employees = [{ _id: 'e2', uid: 'u2', name: 'سهيلة', baseSalary: 3000 }];
  const absences = new Map([['u2', { absentDays: 3, absentDates: ['2026-12-01', '2026-12-08', '2026-12-15'], unpaidLeaveDays: 0 }]]);
  const base = { month: '2026-12', employees, advances: [], absences, settings: { workDaysPerMonth: 30 } };
  const a = computePayroll(Object.assign({ adjustments: [] }, base)).lines[0];
  assert.deepEqual(a.absence, { days: 3, dates: ['2026-12-01', '2026-12-08', '2026-12-15'], amount: 300, applied: '', manualAmount: 0 });
  assert.equal(a.net, 3000, 'التنبيه وحده لا يخصم');
  const b = computePayroll(Object.assign({ adjustments: [{ employeeId: 'e2', month: '2026-12', kind: 'deduction', category: 'غياب', amount: 300 }] }, base)).lines[0];
  assert.equal(b.absence.applied, 'manual');
  assert.equal(b.net, 2700);
});
