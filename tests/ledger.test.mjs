// دفتر الحسابات: التوزيع، التسويات، الشيكات، المرتبات، الترقية (بيانات وهمية)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/finance/ledger.js';
import { DEFAULT_ITEMS } from '../js/finance/defaults.js';
import { computePayroll, round2, treasuryStatement, tripTotals } from '../js/finance.js';

const items = [{ _id: 'food', code: '1', name: 'طعام', order: 1 }, { _id: 'pay', code: '5', name: 'أجور', order: 5 }, { _id: 'ins', code: '6', name: 'تأمين', order: 6 }];
const parties = [{ _id: 'F1', name: 'ممول أ' }, { _id: 'F2', name: 'ممول ب' }];
const project = { _id: 'P', name: 'مشروع', funders: [{ partyId: 'F1', adminPct: 10 }] };
const ln = (itemId, funderId, amount, projectId = 'P') => ({ projectId, itemId, funderId, amount });
const ex = (_id, date, amount, lines, o = {}) => ({ _id, date, period: date.slice(0, 7), type: 'expense', amount, lines, ...o });

test('الحركة موزعة بالكامل عندما: السطور = المبلغ + المستقطعات', () => {
  assert.equal(L.allocationGap(ex('a', '2025-01-01', 100, [ln('food', 'F1', 60), ln('food', 'org', 40)])), 0);
  assert.equal(L.isUnallocated(ex('a', '2025-01-01', 100, [ln('food', 'F1', 60)])), true);
  assert.equal(L.isUnallocated(ex('a', '2025-01-01', 100, [], { offsets: [{ kind: 'advance', amount: -100 }] })), false, 'السلفة ليست تكلفة مشروع');
  assert.equal(L.isUnallocated(ex('a', '2025-01-01', 100, [], { void: true })), false);
});

test('التسوية: نسختان من نفس البيانات، والإداري على الممول وحده', () => {
  const tx = [
    ex('1', '2025-03-05', 1000.45, [ln('food', 'F1', 1000.45)]),
    ex('2', '2025-03-09', 300, [ln('food', 'F1', 200), ln('food', 'org', 100)]),
    ex('3', '2025-04-02', 500, [ln('pay', 'F1', 500)], { period: '2025-03' }),
    ex('4', '2025-03-09', 999, [ln('food', 'F1', 999)], { void: true }),
    ex('5', '2025-03-09', 50, [ln('food', 'F1', 50, 'OTHER')])
  ];
  const s = L.settlementOf({ project, period: '2025-03', transactions: tx, items, parties });
  assert.deepEqual(s.rows.map(r => [r.itemId, r.cells.F1 || 0, r.cells.org || 0, r.total]), [['food', 1200.45, 100, 1300.45], ['pay', 500, 0, 500]], 'المرتب المدفوع في أبريل يخص مارس');
  assert.deepEqual(s.totals.F1, { subtotal: 1700.45, adminPct: 10, admin: 170.05, due: 1870.5 });
  assert.deepEqual(s.totals.org, { subtotal: 100, adminPct: 0, admin: 0, due: 100 });
  assert.equal(s.total, 1800.45);
});

test('تعديل يدوي لا يغير الحركات، والمعتمدة ثابتة ويظهر الفرق', () => {
  const tx = [ex('1', '2025-03-05', 1000, [ln('food', 'F1', 1000)])];
  const p = { project, period: '2025-03', items, parties };
  const o = L.settlementOf({ ...p, transactions: tx, settlement: { status: 'draft', overrides: [{ itemId: 'food', funderId: 'F1', amount: 900, reason: 'فاتورة مؤجلة' }] } });
  assert.equal(o.totals.F1.subtotal, 900);
  assert.equal(o.rows[0].computed.F1, 1000);
  const base = L.settlementOf({ ...p, transactions: tx });
  const st = { status: 'approved', overrides: [], snapshot: L.snapshotOf(base) };
  const later = L.settlementOf({ ...p, transactions: [...tx, ex('2', '2025-03-06', 70, [ln('food', 'org', 70)])], settlement: st });
  assert.equal(later.total, 1000);
  assert.equal(later.drift, 70);
});

test('شيك واحد يغطي عدة شهور، والمرتد لا يُحسب', () => {
  const tx = ['01', '02', '03'].map(m => ex(m, `2025-${m}-05`, 1000, [ln('food', 'F1', 1000)]));
  const base = { funderId: 'F1', projects: [project], transactions: tx, items, parties, settlements: [] };
  const dues = L.openDues({ ...base, cheques: [] });
  assert.deepEqual(dues.map(d => [d.period, d.remaining]), [['2025-01', 1100], ['2025-02', 1100], ['2025-03', 1100]]);
  const allocations = L.suggestAllocations(2500, dues);
  assert.deepEqual(allocations.map(a => a.amount), [1100, 1100, 300]);
  const cheque = { _id: 'c', direction: 'in', status: 'deposited', amount: 2500, date: '2025-04-01', allocations };
  assert.deepEqual(L.openDues({ ...base, cheques: [cheque] }).map(d => [d.period, d.remaining]), [['2025-03', 800]]);
  assert.equal(L.openDues({ ...base, cheques: [{ ...cheque, status: 'bounced' }] }).length, 3);
  const a = L.annualOf({ project, year: 2025, funderId: 'F1', transactions: tx, items, parties, settlements: [], cheques: [cheque] });
  assert.deepEqual(a.paid.slice(0, 4), [1100, 1100, 300, 0]);
  assert.deepEqual(a.totals, { subtotal: 3000, admin: 300, due: 3300, claim: 3300, paid: 2500, net: -800 });
  assert.equal(a.cumulative[11], -800, 'السالب مستحق للجمعية');
});

test('السنوية لكل الجهات: الشيكات تُقارن بمستحق الممولين لا بمصروف الجمعية', () => {
  const tx = [ex('1', '2025-01-05', 1500, [ln('food', 'F1', 1000), ln('food', 'org', 500)])];
  const c = { _id: 'c', direction: 'in', status: 'cleared', amount: 1100, date: '2025-02-01', allocations: [{ projectId: 'P', period: '2025-01', funderId: 'F1', amount: 1100 }] };
  const a = L.annualOf({ project, year: 2025, transactions: tx, items, parties, cheques: [c] });
  assert.equal(a.totals.subtotal, 1500);
  assert.equal(a.totals.due, 1600);
  assert.equal(a.totals.net, 0);
});

test('المرتب على الممول كاملاً شاملاً الضرائب والتأمينات، والجزاء لا يُنقصه', () => {
  const employees = [{ _id: 'e1', uid: 'u1', name: 'أ', baseSalary: 3000, insured: true, insuranceWage: 2000, taxable: true, taxFixed: 40, deductAbsence: true, allocation: [{ projectId: 'P', itemId: 'pay', funderId: 'F1', pct: 75 }, { projectId: 'P', itemId: 'pay', funderId: 'org', pct: 25 }] }];
  const settings = { rates: [{ from: '2025-01-01', employeeInsPct: 10, employerInsPct: 20 }] };
  const adjustments = [{ employeeId: 'e1', month: '2025-03', kind: 'deduction', category: 'جزاء إداري', amount: 60 }];
  const advances = [{ employeeId: 'e1', amount: 100, installments: 1, startMonth: '2025-03' }];
  const p = computePayroll({ month: '2025-03', employees, adjustments, advances, absences: { u1: { absentDays: 1, unpaidLeaveDays: 0 } }, settings });
  const l = p.lines[0];
  assert.equal(l.net, 3000 - 100 - 60 - 100 - 200 - 40);
  assert.equal(l.employerInsurance, 400);
  assert.deepEqual(L.payrollCost(l), { cost: 2900, net: 2500, unearned: 100, held: { tax: 40, insurance: 200, advance: 100, penalty: 60 } });
  const post = L.payrollPosting(p, employees);
  assert.deepEqual(post.lines, [ln('pay', 'F1', 2175), ln('pay', 'org', 725)]);
  const t = ex('p', '2025-04-01', post.amount, post.lines, { offsets: post.offsets, period: '2025-03' });
  assert.equal(L.allocationGap(t), 0);

  // سداد التأمينات: حصة الموظف لا تُحمّل مرة ثانية، وحصة الجمعية تكلفة
  const pay = L.settleLiability({ kind: 'insurance', amount: 600, withheldLeft: L.offsetBalance([t], 'insurance'), line: { projectId: 'P', itemId: 'ins', funderId: 'org' } });
  const ti = ex('i', '2025-04-10', 600, pay.lines, { offsets: pay.offsets, period: '2025-03', settles: { kind: 'insurance', period: '2025-03' } });
  assert.deepEqual(pay, { offsets: [{ kind: 'insurance', amount: -200 }], lines: [ln('ins', 'org', 400)] });
  assert.equal(L.allocationGap(ti), 0);
  const s = L.settlementOf({ project, period: '2025-03', transactions: [t, ti], items, parties });
  assert.equal(s.totals.F1.subtotal, 2175);
  assert.equal(s.totals.org.subtotal, 1125);
  assert.equal(L.offsetBalance([t, ti], 'insurance'), 0);
  assert.equal(L.offsetBalance([t, ti], 'tax'), 40);
  assert.deepEqual(L.liabilitiesOf([p], [t, ti]).map(r => [r.insurance, r.insLeft, r.tax, r.taxLeft]), [[600, 0, 40, 40]]);
});

test('الكشوف القديمة بلا cat تُفهم من أسماء البنود', () => {
  const line = { gross: 1000, net: 700, items: [{ kind: 'deduction', label: 'قسط سلفة', amount: 100 }, { kind: 'deduction', label: 'تأمينات اجتماعية', amount: 50 }, { kind: 'deduction', label: 'غياب 2 يوم', amount: 100 }, { kind: 'deduction', label: 'تأخير — 3 مرات', amount: 50 }] };
  assert.deepEqual(L.payrollCost(line), { cost: 900, net: 700, unearned: 100, held: { tax: 0, insurance: 50, advance: 100, penalty: 50 } });
});

test('السائق: مرات × سعر الخط، وموظف بلا توزيع يُنبه عنه', () => {
  const sheet = { employeeId: 'd', period: '2025-03', routes: [{ name: 'أ', rate: 50 }, { name: 'ب', rate: 20 }], days: { '01': [2, 1], '05': [0, 3], '06': [0, 0] } };
  assert.deepEqual(tripTotals(sheet), { counts: [2, 4], amounts: [100, 80], count: 6, amount: 180, days: 2 });
  const p = computePayroll({ month: '2025-03', employees: [{ _id: 'd', name: 'سائق', payType: 'trip', baseSalary: 9999 }], tripSheets: [sheet] });
  assert.equal(p.lines[0].net, 180);
  assert.deepEqual(L.payrollPosting(p, [], null).missing, ['سائق']);
  assert.equal(L.payrollPosting(p, [{ _id: 'd', payType: 'trip' }], { projectId: 'P', itemId: 'pay', funderId: 'F1', tripItemId: 'food' }).lines[0].itemId, 'food');
});

test('النسب حسب تاريخ السريان، والضريبة بالشرائح', () => {
  const rates = [{ from: '2025-01-01', employeeInsPct: 10, insMin: 1000, insMax: 5000 }, { from: '2026-01-01', employeeInsPct: 12 }];
  assert.equal(L.ratesFor(rates, '2025-12').employeeInsPct, 10);
  assert.equal(L.ratesFor(rates, '2026-01').employeeInsPct, 12);
  assert.equal(L.ratesFor(rates, '2024-12'), null);
  assert.equal(L.insuranceOf({ insured: true, insuranceWage: 500 }, rates[0]).employee, 100);
  assert.equal(L.insuranceOf({ insured: true, insuranceWage: 9000 }, rates[0]).employee, 500);
  const r = { personalExemption: 12000, taxBrackets: [{ upTo: 12000, pct: 0 }, { upTo: 24000, pct: 10 }, { pct: 20 }] };
  assert.equal(L.taxOf(1000, r), 0);
  assert.equal(L.taxOf(4000, r), round2((12000 * 0.1 + 12000 * 0.2) / 12));
});

test('كشف حساب: التحويل ينقل بين الحسابات ولا يغير الإجمالي', () => {
  const accounts = [{ _id: 'cash', openingBalance: 100 }, { _id: 'bank', openingBalance: 1000 }];
  const settings = { defaultAccountId: 'cash' };
  const transactions = [
    { _id: '1', date: '2025-01-01', type: 'transfer', amount: 300, accountId: 'bank', toAccountId: 'cash' },
    { _id: '2', date: '2025-01-02', type: 'expense', amount: 50 },
    { _id: '3', date: '2025-01-03', type: 'income', amount: 500, accountId: 'bank' },
    { _id: '4', date: '2025-01-03', type: 'expense', amount: 9999, noCash: true },
    { _id: '5', date: '2025-01-03', type: 'income', amount: 9999, void: true }
  ];
  const c = { accounts, settings, transactions };
  assert.equal(L.balanceOf('cash', c), 350);
  assert.equal(L.balanceOf('bank', c), 1200);
  assert.equal(L.balanceOf('', c), 1550);
  const st = L.accountStatement({ ...c, accountId: 'cash', start: '2025-01-02' });
  assert.deepEqual([st.opening, st.expense, st.closing], [400, 50, 350]);
  assert.equal(treasuryStatement({ transactions, openingBalance: 1100 }).closing, 1550);
});

test('الميزانية: عدة سطور لنفس البند، والمقارنة بالفعلي', () => {
  const budget = { projectId: 'P', year: '2025', adminPct: 10, funderId: 'F1', sections: [{ title: 'أ', rows: [{ itemId: 'food', qty: 10, price: 100 }, { itemId: 'food', qty: 1, price: 200 }] }, { title: 'ب', rows: [{ itemId: 'pay', qty: 12, price: 50 }] }] };
  assert.deepEqual(L.budgetTotals(budget), { sections: [1200, 600], subtotal: 1800, adminPct: 10, admin: 180, due: 1980 });
  const v = L.budgetVsActual({ budget, year: 2025, items, upTo: '2025-06', transactions: [ex('1', '2025-02-01', 900, [ln('food', 'F1', 800), ln('food', 'org', 100)]), ex('2', '2025-02-01', 30, [ln('ins', 'F1', 30)])] });
  assert.deepEqual(v.rows.map(r => [r.itemId, r.planned, r.actual, r.remaining, r.projected]), [['food', 1200, 800, 400, 1600], ['pay', 600, 0, 600, 0], ['ins', 0, 30, -30, 60]]);
});

test('الإيصالات: الرقم المقترح والأرقام الناقصة', () => {
  const r = (receiptNo, s, book = 'cash') => ({ book, receiptNo: String(receiptNo), createdAt: { seconds: s } });
  const list = [r(206, 1), r(207, 2), r(210, 3), r(461, 4), r(211, 5), r(1, 9, 'inkind')];
  assert.equal(L.nextReceiptNo(list, 'cash'), '212');
  assert.equal(L.nextReceiptNo([], 'cash'), '');
  assert.deepEqual(L.missingReceiptNos(list, 'cash'), [208, 209], 'الفجوة الكبيرة دفتر آخر');
});

test('الفترات الجاهزة', () => {
  assert.deepEqual(L.presetRange('today', '2026-03-01'), ['2026-03-01', '2026-03-01']);
  assert.deepEqual(L.presetRange('yesterday', '2026-03-01'), ['2026-02-28', '2026-02-28']);
  assert.deepEqual(L.presetRange('lastMonth', '2026-01-15'), ['2025-12-01', '2025-12-31']);
  assert.deepEqual(L.presetRange('quarter', '2026-05-15'), ['2026-04-01', '2026-06-30']);
  assert.deepEqual(L.presetRange('week', '2026-01-07'), ['2026-01-03', '2026-01-07'], 'الأسبوع يبدأ السبت');
});

test('البحث يتجاهل الهمزات والتاء المربوطة والأرقام العربية', () => {
  assert.equal(L.norm('  أحمد  فايزة مصطفى ٢٣'), L.norm('احمد فايزه مصطفي 23'));
});

test('الترقية: لا تغير الأرصدة، وتكرارها لا يفعل شيئاً', () => {
  const data = {
    settings: { openingBalance: 500 }, accounts: [], items: [],
    transactions: [
      { _id: '1', date: '2025-01-05', type: 'income', amount: 1000, category: 'تبرعات' },
      { _id: '2', date: '2025-02-02', type: 'expense', amount: 850, category: 'مرتبات', source: { kind: 'payroll', id: '2025-01' } },
      { _id: '3', date: '2025-01-09', type: 'expense', amount: 200, category: 'سلف', source: { kind: 'advance', id: 'a' } }
    ],
    payrolls: [{ month: '2025-01', lines: [{ employeeId: 'e', name: 'أ', gross: 1000, net: 850, items: [{ kind: 'deduction', label: 'قسط سلفة', amount: 100 }, { kind: 'deduction', label: 'تأمينات اجتماعية', amount: 50 }] }] }]
  };
  const before = treasuryStatement({ transactions: data.transactions, openingBalance: 500 }).closing;
  const plan = L.migrationPlan({ ...data, defaultItems: DEFAULT_ITEMS });
  assert.equal(plan.counts.transactions, 3);
  const after = L.applyPlan(data, plan.ops);
  assert.equal(L.balanceOf('', after), before);
  assert.equal(L.balanceOf('cash', after), before);
  const pay = after.transactions.find(t => t._id === '2');
  assert.equal(pay.period, '2025-01');
  assert.equal(L.allocationGap(pay), 1000, 'المطلوب توزيعه هو المرتب الكامل');
  assert.equal(L.isUnallocated(after.transactions.find(t => t._id === '3')), false);
  const again = L.migrationPlan({ ...after, payrolls: data.payrolls, defaultItems: DEFAULT_ITEMS });
  assert.deepEqual(again.counts, { transactions: 0, items: 0, accounts: 0 });
});
