// بيانات وهمية بالكامل لاختبار التقارير وملفات Excel
import { computePayroll } from '../js/finance.js';
import * as L from '../js/finance/ledger.js';
import { DEFAULT_ITEMS } from '../js/finance/defaults.js';

export function fixture() {
  const D = {
    settings: { defaultAccountId: 'cash', financeOfficer: 'مسؤول تجريبي', chairman: 'رئيس تجريبي', orgAddress: 'عنوان تجريبي', orgPhone: '0100000000', rates: [{ from: '2025-01-01', employeeInsPct: 10, employerInsPct: 20 }] },
    accounts: [{ _id: 'cash', name: 'الخزنة', type: 'cash', openingBalance: 5000 }, { _id: 'bank', name: 'البنك', type: 'bank', openingBalance: 100000 }],
    items: DEFAULT_ITEMS,
    parties: [{ _id: 'F1', name: 'ممول تجريبي', roles: ['funder'] }, { _id: 'F2', name: 'ممول ثانٍ', roles: ['funder'] }, { _id: 'D1', name: 'متبرع أ', roles: ['donor'] }],
    projects: [{ _id: 'P1', name: 'مشروع الأمل', funders: [{ partyId: 'F1', adminPct: 10 }, { partyId: 'F2', adminPct: 7.5 }] }, { _id: 'P2', name: 'مشروع النور', funders: [{ partyId: 'F1', adminPct: 0 }] }],
    claims: [
      { _id: 'c1', date: '2025-02-03', requesterName: 'معلمة تجريبية', category: 'مواصلات', description: 'رحلة المتحف', amount: 350, status: 'Paid', paidDate: '2025-02-05', decidedByName: 'مدير تجريبي', transactionId: 'none' },
      { _id: 'c2', date: '2025-02-10', requesterName: 'سائق تجريبي', category: 'أخرى', description: 'زيت سيارة', amount: 480.5, status: 'Approved', decidedByName: 'مدير تجريبي' },
      { _id: 'c3', date: '2025-03-01', requesterName: 'معلمة تجريبية', category: 'أدوات ومستلزمات', description: 'ألوان وورق', amount: 220, status: 'Pending' },
      { _id: 'c4', date: '2025-03-04', requesterName: 'سائق تجريبي', category: 'ضيافة', description: '', amount: 90, status: 'Rejected', decidedByName: 'مدير تجريبي', decisionNote: 'بدون فاتورة' }
    ],
    transactions: [], receipts: [], cheques: [], settlements: [], budgets: [], tripSheets: [], assets: [], advances: [], adjustments: [], payrolls: [],
    employees: [
      { _id: 'e1', uid: 'u1', name: 'معلمة تجريبية', jobTitle: 'مدرسة', baseSalary: 3000, allowances: 250, insured: true, insuranceWage: 2500, taxable: true, taxFixed: 35, allocation: [{ projectId: 'P1', itemId: 'i501', funderId: 'F1', pct: 100 }] },
      { _id: 'e2', name: 'سائق تجريبي', jobTitle: 'سائق', payType: 'trip', allocation: [{ projectId: 'P1', itemId: 'i401', funderId: 'F1', pct: 60 }, { projectId: 'P1', itemId: 'i401', funderId: 'org', pct: 40 }] }]
  };
  const items = ['i101', 'i102', 'i202', 'i222', 'i231', 'i402', 'i601', 'i602', 'i901'];
  for (let m = 1; m <= 6; m++) {
    const period = `2025-0${m}`;
    items.forEach((itemId, i) => {
      const a = 400 + i * 137.35 + m * 21.1, b = i % 3 === 0 ? 120.5 : 0, amount = L.linesTotal({ lines: [{ amount: a }, { amount: b }] });
      const lines = [{ projectId: i === 4 ? 'P2' : 'P1', itemId, funderId: i === 6 ? 'F2' : 'F1', amount: Math.round(a * 100) / 100 }];
      if (b) lines.push({ projectId: 'P1', itemId, funderId: 'org', amount: b });
      D.transactions.push({ _id: `t${m}_${i}`, date: `${period}-${String(3 + i * 2).padStart(2, '0')}`, period, type: 'expense', amount: L.linesTotal({ lines }) || amount, category: DEFAULT_ITEMS.find(x => x._id === itemId).name, party: 'مورد تجريبي', accountId: 'cash', voucherNo: String(m * 10 + i), lines });
    });
    D.tripSheets.push({ _id: `e2_${period}`, employeeId: 'e2', period, routes: [{ name: 'خط أ', rate: 45 }, { name: 'خط ب', rate: 30 }], days: { '02': [2, 1], '03': [1, 0], '09': [2, 2] } });
    const p = Object.assign(computePayroll({ month: period, employees: D.employees, adjustments: m === 2 ? [{ employeeId: 'e1', month: period, kind: 'deduction', category: 'جزاء إداري', amount: 50 }] : [], tripSheets: D.tripSheets, settings: D.settings }), { _id: period, status: 'paid' });
    D.payrolls.push(p);
    const post = L.payrollPosting(p, D.employees);
    D.transactions.push({ _id: `pay${m}`, date: `2025-0${m + 1}-01`, period, type: 'expense', category: 'مرتبات', party: 'الموظفون', amount: post.amount, accountId: 'bank', lines: post.lines, offsets: post.offsets, source: { kind: 'payroll', id: period } });
    D.transactions.push({ _id: `tr${m}`, date: `${period}-02`, period, type: 'transfer', amount: 6000, accountId: 'bank', toAccountId: 'cash' });
    D.receipts.push({ _id: `cash_${100 + m}`, book: 'cash', receiptNo: String(100 + m), date: `${period}-10`, partyId: 'D1', partyName: 'متبرع أ', amount: 1000 * m, method: 'نقدي' });
  }
  D.receipts.push({ _id: 'cash_110', book: 'cash', receiptNo: '110', date: '2025-06-12', partyName: 'فاعل خير', amount: 0, void: true, voidReason: 'خطأ كتابة' }, { _id: 'inkind_1', book: 'inkind', receiptNo: '1', date: '2025-03-12', partyName: 'فاعل خير', itemDescription: 'كراسات', quantity: '50 كراسة', estimatedValue: 750 });
  const dues = L.openDues({ funderId: 'F1', projects: D.projects, transactions: D.transactions, items: D.items, parties: D.parties, settlements: [], cheques: [] });
  D.cheques.push({ _id: 'c1', direction: 'in', chequeNo: '001234', bank: 'بنك تجريبي', date: '2025-05-20', amount: 30000, partyId: 'F1', partyName: 'ممول تجريبي', status: 'deposited', allocations: L.suggestAllocations(30000, dues) });
  D.cheques.push({ _id: 'c2', direction: 'in', chequeNo: '001240', bank: 'بنك تجريبي', date: '2025-06-20', amount: 5000, partyId: 'F1', partyName: 'ممول تجريبي', status: 'received', allocations: [] });
  D.budgets.push({ _id: 'P1_2025', projectId: 'P1', year: '2025', adminPct: 10, funderId: 'F1', status: 'draft', sections: [{ title: 'التعليم', rows: [{ itemId: 'i202', description: 'كراسات وأقلام', qty: 12, price: 700 }, { itemId: 'i101', description: 'وجبات الأطفال', qty: 6, price: 500 }] }, { title: 'المرتبات', rows: [{ itemId: 'i501', description: 'مرتب معلمة × 12 شهراً', qty: 12, price: 3300 }] }] });
  D.assets.push({ _id: 'a1', name: 'لاب توب', code: 'A-01', quantity: 1, value: 15000, employeeId: 'e1', date: '2025-01-05', status: 'مستلمة' });
  return D;
}
