import test from 'node:test';
import assert from 'node:assert/strict';
import { merge3, contentBytes, splitReport, joinReport, editorsText, PRIVATE_PARTS } from '../js/sharedlogic.js';

test('merge3: تعديلات شخصين على أجزاء مختلفة تُدمج معاً', () => {
  const base = { parts: { a: 'A', b: 'B', c: 'C' }, order: ['a', 'b', 'c'] };
  const local = { parts: { a: 'A1', b: 'B', c: 'C' }, order: ['a', 'b', 'c'] };
  const remote = { parts: { a: 'A', b: 'B2', c: 'C' }, order: ['a', 'b', 'c'] };
  const { value, conflicts } = merge3(base, local, remote);
  assert.deepEqual(value.parts, { a: 'A1', b: 'B2', c: 'C' });
  assert.deepEqual(conflicts, []);
});

test('merge3: تعارض على الجزء نفسه يعتمد تعديل المستخدم ويُسجَّل', () => {
  const { value, conflicts } = merge3({ x: { t: '1' } }, { x: { t: 'mine' } }, { x: { t: 'theirs' } });
  assert.equal(value.x.t, 'mine');
  assert.deepEqual(conflicts, ['x.t']);
});

test('merge3: بدون تعديل محلي تؤخذ نسخة الخادم، والحذف يُحترم', () => {
  const base = { p: { a: 1, b: 2 } };
  assert.deepEqual(merge3(base, base, { p: { a: 1, b: 3, c: 4 } }).value, { p: { a: 1, b: 3, c: 4 } });
  // حذف المستخدم لقسم لم يغيّره غيره
  assert.deepEqual(merge3(base, { p: { a: 1 } }, base).value, { p: { a: 1 } });
  // قسم أضافه غيره وقسم أضافه المستخدم
  assert.deepEqual(merge3(base, { p: { a: 1, b: 2, m: 'me' } }, { p: { a: 1, b: 2, o: 'other' } }).value, { p: { a: 1, b: 2, m: 'me', o: 'other' } });
});

test('merge3: القوائم قيمة واحدة (صفوف الجدول)', () => {
  const base = { tables: { t: [{ a: 1 }] } };
  const r = merge3(base, { tables: { t: [{ a: 1 }, { a: 2 }] } }, base);
  assert.deepEqual(r.value.tables.t, [{ a: 1 }, { a: 2 }]);
});

test('contentBytes يحسب UTF-8', () => {
  assert.equal(contentBytes({ a: 'ab' }), JSON.stringify({ a: 'ab' }).length);
  assert.equal(contentBytes({ a: 'م' }) - contentBytes({ a: 'a' }), 1);
});

test('splitReport / joinReport: القسم المالي خاص ويعود لمكانه', () => {
  assert.ok(PRIVATE_PARTS.includes('sec-finance'));
  const content = { parts: { head: 'H', 'sec-a': 'A', 'sec-finance': 'F', 'sec-b': 'B' }, order: ['sec-a', 'sec-finance', 'sec-b'] };
  const { shared, privateParts, fullOrder } = splitReport(content);
  assert.deepEqual(shared.order, ['sec-a', 'sec-b']);
  assert.equal(shared.parts['sec-finance'], undefined);
  assert.deepEqual(privateParts, { 'sec-finance': 'F' });
  const edited = { parts: { ...shared.parts, 'sec-a': 'A*' }, order: shared.order };
  const j = joinReport(edited, privateParts, fullOrder);
  assert.deepEqual(j.order, ['sec-a', 'sec-finance', 'sec-b']);
  assert.equal(j.parts['sec-a'], 'A*');
  assert.equal(j.parts['sec-finance'], 'F');
  // إن حُذف القسم التالي يوضع في النهاية
  const j2 = joinReport({ parts: { 'sec-a': 'A' }, order: ['sec-a'] }, privateParts, fullOrder);
  assert.deepEqual(j2.order, ['sec-a', 'sec-finance']);
});

test('editorsText', () => {
  assert.equal(editorsText([]), '');
  assert.equal(editorsText(['أ']), 'أ');
  assert.ok(editorsText(['أ', 'ب', 'ج']).includes('ج'));
});

test('متابعة المدرسين: أنهى / عدّل / لم يبدأ', async () => {
  const { sharedProgress } = await import('../js/sharedlogic.js');
  const T = [{ uid: 'a', name: 'أ' }, { uid: 'b', name: 'ب' }, { uid: 'c', name: 'ج' }];
  const p = sharedProgress({ done: { b: { name: 'ب' }, a: null }, activity: { a: { name: 'أ' }, b: { name: 'ب' } } }, T);
  assert.deepEqual(p.list.map(x => x.uid + x.state), ['bdone', 'aedited', 'cnone']);
  assert.deepEqual([p.total, p.done, p.edited, p.none, p.allDone], [3, 1, 1, 1, false]);
  assert.equal(sharedProgress({ done: { a: {}, b: {}, c: {} } }, T).allDone, true);
});
