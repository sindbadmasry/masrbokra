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
    tax: M.taxInsurance(D, y), trips: M.tripsModel(D, '2025-02'), advances: M.advancesModel(D), assets: M.assetsModel(D), voided: M.voidedModel(D, y), unallocated: M.unallocatedModel(D, y), noDoc: M.noDocModel(D, y), comprehensive: M.comprehensive(D, y)
  };
}

test('كل نموذج يُبنى ملفاً سليماً بلا قيم ناقصة', () => {
  for (const [name, m] of Object.entries(allModels())) {
    const out = text(buildWorkbook({ title: m.title, sheets: M.sheetsOf(m), footer: 'تجربة' }));
    assert.ok(out.startsWith('PK'), name);
    assert.ok(!/undefined|NaN|\[object/.test(out), `${name}: قيمة ناقصة`);
  }
});

test('تسوية الممول: النسبة في خلية تشير إليها المعادلة، والأرقام المرجعية نصوص', () => {
  const { funder, cheques } = allModels();
  const out = text(buildWorkbook({ sheets: [funder] }));
  assert.match(out, /<f>ROUND\(D\d+\*\$[A-Z]\$\d+,2\)<\/f>/);
  assert.ok(text(buildWorkbook({ sheets: [cheques] })).includes('>001234<'));
});

test('أسماء الأوراق المتكررة تُميَّز', () => {
  const s = { title: 'أ', name: 'ورقة', tables: [] };
  const out = text(buildWorkbook({ sheets: [s, s] }));
  assert.ok(out.includes('name="ورقة"') && out.includes('name="ورقة 2"'));
});
