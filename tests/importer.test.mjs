// قراءة ملفات Excel القديمة (بيانات وهمية): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { detect, cellDate, guessItem, costOps, readXlsx } from '../js/finance/importer.js';
import { DEFAULT_ITEMS } from '../js/finance/defaults.js';
import { buildWorkbook } from '../js/finance/workbook.js';

test('التواريخ: رقم Excel ونص بترتيب يوم/شهر، والمستحيل يُعلَّم', () => {
  assert.equal(cellDate(45000).date, '2023-03-15');
  assert.equal(cellDate('15/3/2024').date, '2024-03-15');
  assert.equal(cellDate('٥-٦-٢٠٢٤').date, '2024-06-05');
  for (const v of ['31/2/2024', '1/2/3/2024', '', undefined]) { const r = cellDate(v); assert.equal(r.date, ''); assert.ok(r.warn); }
});
test('سجل التبرعات: المكرر لا يُستورد، والملغي بلا مبلغ، والتاريخ المعكوس يُقترح تصحيحه', () => {
  const H = ['م', 'رقم الايصال', 'المتبرع', 'المبلغ', 'نقدا / رقم الشيك', 'التاريخ'], d = (m, day) => 45292 + (Date.UTC(2024, m - 1, day) - Date.UTC(2024, 0, 1)) / 864e5;
  const rows = [H, [1, 1, 'أ', 10, 'نقدا', d(9, 1)], [2, 2, 'ب', 20, '123456', d(9, 3)], [3, 3, 'لاغي', 0], [4, 4, 'ج', 30, 'نقدا', d(5, 9)], [5, 6, 'د', 40, 'نقدا', d(9, 8)], [6, 6, 'هـ', 50, 'نقدا', d(9, 10)]];
  const [r] = detect([{ name: 'س', rows }]);
  assert.equal(r.kind, 'donations');
  assert.equal(r.rows[1].method, 'شيك');
  assert.ok(r.rows[2].void);
  assert.equal(r.rows[3].swap, '2024-09-05');
  assert.equal(r.rows[5].ok, false);
  assert.deepEqual(r.missing, [5]);
});
test('التسوية: عمود الجمعية ليس إجمالياً، والفرق المكتوب باليد يظهر', () => {
  const [r] = detect([{ name: 'س', rows: [['جمعية'], ['تسوية شهر مايو 2024'], ['البند', 'ممول', 'الجمعىة', 'الاجمالى'], ['وجبات', 100, null, 130], ['كهرباء', null, 40, 40], ['الاجمالى', 100, 40, 170]] }]);
  assert.equal(r.period, '2024-05');
  assert.equal(r.total, 140);
  assert.deepEqual(r.rows.map(x => x.cells), [[100, 0], [0, 40]]);
  assert.equal(r.notes.length, 1);
});
test('تقدير البند من الاسم القديم', () => {
  const g = (t) => guessItem(t, DEFAULT_ITEMS);
  assert.equal(g('النت '), 'i222'); assert.equal(g('ايجار ملعب'), 'i232'); assert.equal(g('ايجار الفصل'), 'i601'); assert.equal(g('شيء غريب'), '');
});
test('استيراد التكلفة: بلا نقدية، ومعرف ثابت يمنع التكرار، ونفس البند يُجمع', () => {
  const ops = costOps([{ period: '2024-02', itemId: 'i101', funderId: 'f', amount: 10 }, { period: '2024-02', itemId: 'i101', funderId: 'f', amount: 5.5 }, { period: '2024-03', itemId: 'i101', funderId: 'f', amount: 0 }], { projectId: 'p', note: '' });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].id, 'imp_p_f_2024-02_i101');
  assert.equal(ops[0].data.amount, 15.5); assert.equal(ops[0].data.noCash, true); assert.equal(ops[0].data.date, '2024-02-29');
});
test('قراءة ملف xlsx حقيقي', async () => {
  const bytes = buildWorkbook({ title: 'ت', sheets: [{ title: 'ورقة', tables: [{ columns: [{ key: 'a', label: 'البيان' }, { key: 'b', label: 'المبلغ', type: 'money', total: true }], rows: [{ a: 'اختبار & <رموز>', b: 12.5 }] }] }] }, {});
  const [s] = await readXlsx(bytes);
  const flat = s.rows.flat();
  assert.ok(flat.includes('اختبار & <رموز>')); assert.ok(flat.includes(12.5));
});
