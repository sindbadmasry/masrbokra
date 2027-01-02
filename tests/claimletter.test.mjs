// المطالبات المالية العامة (بيانات وهمية): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './finance-fixture.mjs';
import { sourceRows, buildClaim, letterParts, letterText, retarget, claimTable, claimWord } from '../js/finance/claimletter.js';
import { expenseLines } from '../js/finance/ledger.js';
import { buildWorkbook } from '../js/finance/workbook.js';
import { buildDocx } from '../js/ooxml.js';

const D = fixture(), f = { start: '2025-01-01', end: '2025-03-31' };
const sum = (l) => Math.round(l.reduce((s, r) => s + r.amount, 0) * 100) / 100;
test('البنود = مصروفات الفترة، والتجميع لا يغير الإجمالي، والمعرفات لا تتكرر', () => {
  const P1 = { ...f, projectId: 'P1' }, a = sourceRows(D, P1).rows, g = sourceRows(D, { ...P1, group: true }).rows;
  assert.equal(sum(a), sum(expenseLines(D.transactions, P1)));
  assert.equal(sum(g), sum(a)); assert.ok(g.length < a.length);
  assert.equal(new Set(a.map(r => r.id)).size, a.length);
});
test('مصروف غير موزع يظهر في الكل، ويُنبه عنه عند اختيار مشروع', () => {
  const X = { ...D, transactions: [{ _id: 'u', type: 'expense', date: '2025-02-01', amount: 70, category: 'صيانة', description: 'سباكة' }, { _id: 'v', type: 'expense', date: '2025-02-01', amount: 9, void: true }] };
  assert.deepEqual(sourceRows(X, f).rows.map(r => [r.item, r.text, r.amount]), [['صيانة', 'سباكة', 70]]);
  assert.deepEqual(sourceRows(X, { ...f, projectId: 'P1' }), { rows: [], hidden: 1 });
});
test('تغيير المبلغ والجهة والفترة يحدّث النص المعدل دون ضياع تعديل المستخدم', () => {
  const a = letterParts(buildClaim({ ...f, rows: [{ amount: 100 }] })), b = letterParts(buildClaim({ start: '2025-02-01', end: '2025-02-28', party: 'جهة', totalOnly: true, rows: [{ amount: 250.5 }] }));
  const mine = letterText(a) + '\nملاحظة 1,100.00 جنيه';
  assert.equal(retarget(mine, a, b), letterText(b) + '\nملاحظة 1,100.00 جنيه');
  assert.match(letterText(a), /^إلى من يهمه الأمر/); assert.match(letterText(b), /السادة \/ جهة[^]*خلال شهر فبراير 2025/);
});
test('Word وExcel بجدول أو بالإجمالي فقط', () => {
  const rows = sourceRows(D, f).rows;
  for (const totalOnly of [false, true]) {
    const c = JSON.parse(JSON.stringify(buildClaim({ ...f, rows, totalOnly }))), w = claimWord(c, letterText(letterParts(c)));
    assert.equal(w.blocks.some(b => b.kind === 'table'), !totalOnly); assert.equal(sum(claimTable(c).tables[0].rows), c.total);
    const letter = letterText(letterParts(c)) + '\nسطر أضافه المستخدم', book = new TextDecoder().decode(buildWorkbook({ sheets: [claimTable(c, {}, letter)] }));
    for (const line of letter.split('\n')) assert.ok(book.includes(line), line);
    for (const b of [buildWorkbook({ sheets: [claimTable(c)] }), buildDocx(w)]) { const x = new TextDecoder().decode(b); assert.ok(x.startsWith('PK') && !/undefined|NaN/.test(x)); }
  }
});
