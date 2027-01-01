// ملفات Excel المالية: كل نموذج يُبنى، ومعادلاته تشير لخلايا موجودة (بيانات وهمية)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './finance-fixture.mjs';
import * as M from '../js/finance/models.js';
import { buildWorkbook } from '../js/finance/workbook.js';

const text = (bytes) => new TextDecoder().decode(bytes);
export function allModels(D = fixture()) {
  const y = { start: '2025-01-01', end: '2025-12-31' };
  const P = D.projects[0];
  return {
    funder: M.funderSettlement(D, { project: P, period: '2025-02', funderId: 'F1' }), full: M.fullSettlement(D, { project: P, period: '2025-02' }),
    annualAll: M.annualSettlement(D, { projects: D.projects, year: 2025 }), annual: M.annualSettlement(D, { projects: [P], year: 2025, funderId: 'F1' }),
    budget: M.budgetPlan(D, D.budgets[0]), budgetActual: M.budgetActual(D, D.budgets[0], '2025-06'), receipts: M.receiptRegister(D, y), inkind: M.receiptRegister(D, { ...y, book: 'inkind' }),
    missing: M.missingReceipts(D), donors: M.topDonors(D, y), cheques: M.chequeRegister(D, y), matching: M.matching(D, y), account: M.accountModel(D, { ...y, accountId: 'cash' }), accounts: M.accountModel(D, y), balances: M.balances(D, y),
    expenses: M.expenseDetail(D, y), income: M.incomeDetail(D, y), projects: M.projectsSummary(D, y), months: M.monthsCompare(D, y), payroll: M.payrollModel(D, D.payrolls[1]), employees: M.employeesReport(D, y), employee: M.employeeMonths(D, { ...y, employeeId: 'e1' }),
    tax: M.taxInsurance(D, y), trips: M.tripsModel(D, '2025-02'), claims: M.claimsModel(D, y), advances: M.advancesModel(D), assets: M.assetsModel(D), voided: M.voidedModel(D, y), unallocated: M.unallocatedModel(D, y), noDoc: M.noDocModel(D, y), comprehensive: M.comprehensive(D, y)
  };
}

test('كل نموذج يُبنى ملفاً سليماً بلا قيم ناقصة', () => {
  for (const [name, m] of Object.entries(allModels())) {
    const out = text(buildWorkbook({ title: m.title, sheets: M.sheetsOf(m), footer: 'تجربة' }));
    assert.ok(out.startsWith('PK'), name);
    assert.ok(!/undefined|NaN|\[object/.test(out), `${name}: قيمة ناقصة`);
  }
});

test('تسوية الممول: النسبة بجوار البند وداخل المعادلة، والأرقام المرجعية نصوص', () => {
  const { funder, cheques } = allModels();
  const out = text(buildWorkbook({ sheets: [funder] }));
  assert.match(out, /<f>ROUND\(D\d+\*10\/100,2\)<\/f>/);
  assert.ok(out.includes('>المصاريف الإدارية (10%)<'));
  for (const [k, m] of Object.entries(allModels())) assert.ok(!/حالة التسوية|نسبة المصاريف الإدارية|تحقق: مجموع/.test(text(buildWorkbook({ sheets: M.sheetsOf(m) }))), k);
  assert.ok(text(buildWorkbook({ sheets: [cheques] })).includes('>001234<'));
});

test('الميزانية بلا حالة، وكشف المرتب بلا عمود المرات', () => {
  const m = allModels(), has = (x, w) => text(buildWorkbook({ sheets: M.sheetsOf(x) })).includes(`>${w}<`);
  assert.ok(!has(m.budget, 'الحالة')); assert.ok(!has(m.payroll, 'المرات') && !has(m.employee, 'المرات')); assert.ok(has(m.trips, 'المرات'));
});

test('المطالبات: كل مبلغ في حالته، والمرفوض خارج الإجماليات', () => {
  const { claims } = allModels();
  assert.deepEqual(claims.kpis.map(k => k.v), [4, 350, 480.5, 220]);
  assert.deepEqual(claims.tables[1].rows.map(r => [r.name, r.n2, r.paid, r.due, r.wait]), [['سائق تجريبي', 2, 0, 480.5, 0], ['معلمة تجريبية', 2, 350, 0, 220]]);
  assert.deepEqual(M.claimsModel(fixture(), { status: 'Approved' }).kpis.map(k => k.v), [1, 0, 480.5, 0]);
});

test('أسماء الأوراق المتكررة تُميَّز', () => {
  const s = { title: 'أ', name: 'ورقة', tables: [] };
  const out = text(buildWorkbook({ sheets: [s, s] }));
  assert.ok(out.includes('name="ورقة"') && out.includes('name="ورقة 2"'));
});

test('إيقاف المصاريف الإدارية: تختفي من كل الشيتات والمستحق = المصروفات، والمعتمد لا يتغير', async () => {
  const on = fixture(), D = fixture(); D.projects.forEach(p => { p.adminOff = true; }); D.settlements = []; const m = allModels(D);
  for (const k of ['funder', 'annual', 'budget']) { const out = text(buildWorkbook({ sheets: M.sheetsOf(m[k]) })); assert.ok(!/المصاريف الإدارية/.test(out), k); assert.ok(!/undefined|NaN/.test(out), k); }
  assert.equal(m.funder.kpis[0].v, allModels(on).funder.kpis[0].v); assert.equal(D.projects[0].funders[0].adminPct, 10);
  const L = await import('../js/finance/ledger.js'), C = await import('../js/finance/funderclaim.js'), P = D.projects[0], a = { period: '2025-04', transactions: on.transactions, items: on.items, parties: on.parties };
  const c = C.claimData(D, { funderId: 'F1', projectId: P._id, from: '2025-04', to: '2025-06' }); assert.equal(c.totals.due, c.totals.subtotal); assert.ok(!/إدارية/.test(C.claimLetter(c))); assert.ok(!C.claimModel(c).tables[0].columns.some(x => x.key === 'admin'));
  const live = L.settlementOf({ ...a, project: on.projects[0] }), saved = { status: 'approved', revision: 1, snapshot: L.snapshotOf(live) };
  assert.equal(L.settlementOf({ ...a, project: P, settlement: saved }).totals.F1.admin, live.totals.F1.admin); assert.equal(L.settlementOf({ ...a, project: P }).totals.F1.admin, 0);
});
