// مطالبة الممول (بيانات وهمية): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './finance-fixture.mjs';
import { claimData, claimLetter, claimModel, claimDocx } from '../js/finance/funderclaim.js';
import { settlementOf, collectedFor } from '../js/finance/ledger.js';
import { buildWorkbook } from '../js/finance/workbook.js';
import { buildDocx } from '../js/ooxml.js';

const D = fixture(), P = D.projects[0];
test('المطالبة = مستحق التسويات ناقص الشيكات الموزعة، والبنود تساوي المصروفات', () => {
  const c = claimData(D, { funderId: 'F1', projectId: P._id, from: '2025-03', to: '2025-05' });
  assert.deepEqual(c.rows.map(r => r.period), ['2025-03', '2025-04', '2025-05']);
  for (const r of c.rows) {
    const s = settlementOf({ project: P, period: r.period, transactions: D.transactions, items: D.items, parties: D.parties });
    assert.equal(r.due, s.totals.F1.due); assert.equal(r.collected, collectedFor(D.cheques, { projectId: P._id, period: r.period, funderId: 'F1' }));
  }
  const sum = (l, k) => Math.round(l.reduce((s, r) => s + r[k], 0) * 100) / 100;
  assert.equal(sum(c.items, 'amount'), c.totals.subtotal);
  assert.equal(c.totals.remaining, Math.round((c.totals.due - c.totals.collected) * 100) / 100);
});
test('شهر مسدد بالكامل لا يدخل المطالبة', () => {
  assert.equal(claimData(D, { funderId: 'F1', projectId: P._id, from: '2025-01', to: '2025-02' }).rows.length, 0);
});
test('نص الخطاب: الممول والفترة والمبلغ بالأرقام والحروف', () => {
  const c = claimData(D, { funderId: 'F1', projectId: P._id, from: '2025-04', to: '2025-06' }), t = claimLetter(c);
  for (const x of [c.funder, P.name, 'الفترة من أبريل 2025 إلى يونيو 2025', c.totals.remaining.toLocaleString('en-US', { minimumFractionDigits: 2 }), 'بنسبة 10%', 'جنيه', 'بشيك باسم']) assert.ok(t.includes(x), x);
  assert.ok(!/undefined|NaN/.test(t));
  const one = claimLetter(claimData(D, { funderId: 'F1', projectId: P._id, from: '2025-04', to: '2025-04' }), { name: 'بنك', bankName: 'بنك تجريبي', accountNumber: '123' });
  assert.match(one, /خلال شهر أبريل 2025/); assert.match(one, /بنك تجريبي رقم 123/);
});
test('ملفا Excel وWord يُبنيان، وكل مشروعات الممول معاً', () => {
  const c = claimData(D, { funderId: 'F1', from: '2025-01', to: '2025-12' });
  assert.ok(c.projects.length > 1);
  const back = JSON.parse(JSON.stringify(c));
  for (const b of [buildWorkbook({ sheets: [claimModel(back, {})] }), buildDocx(claimDocx(back, claimLetter(back), {}))]) { const x = new TextDecoder().decode(b); assert.ok(x.startsWith('PK') && !/undefined|NaN/.test(x)); }
});
