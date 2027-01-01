// ملف Excel لبيانات التقرير (بيانات وهمية): npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDataWorkbook, planImport, fileRange, applyOps, SHEETS } from '../js/reportdata.js';
import { readXlsx } from '../js/finance/importer.js';

export const users = [{ uid: 'u1', name: 'منى' }, { uid: 'u2', name: 'سارة' }], programs = ['تعليم', 'فن'];
export const db = () => ({
  students: [{ _id: '1', id: '1', name: 'أحمد', shift: 'صباحي', type: 'طالب', parentPhone: '01000000001' }, { _id: '2', id: '2', name: 'نور', shift: 'مسائي' }, { _id: '10', id: '10', name: 'كريم', type: 'كادر', active: false }],
  attendance: [{ _id: 'a1', date: '2026-03-01', studentIds: ['10', '2', '1'], programs: ['تعليم', 'فن'], teacherNames: ['منى', 'مدرس قديم'], teacherUids: ['u1'] }, { _id: 'a2', date: '2026-03-02', ids: '1,2', programs: 'تعليم - فن', teachers: 'منى' }],
  performance: [{ _id: 'p1', date: '2026-03-01', program: 'تعليم', items: [{ keyword: 'حرف الألف', level: 'أول' }, { keyword: 'عد & جمع <5', level: '' }], kids: 12, methods: ['حوار، ونقاش'], stories: [{ studentId: '1', name: 'أحمد', progress: 'قرأ', text: 'قصة\nمن سطرين' }], teacher: 'منى', teacherUid: 'u1' }],
  activities: [{ _id: 'c1', kind: 'activity', program: 'تعليم', level: 'أول', keyword: 'حرف الألف', order: 10 }],
  leaves: [{ _id: 'l1', teacher: 'منى', teacherUid: 'u1', date: '2026-04-01', type: 'عارضة', status: 'Approved' }]
});
const ctx = { users, programs, today: '2026-12-31' }, opt = { start: '2026-01-01', end: '2026-12-31', users, programs, exportedAt: 'x' };
const open = async (d = db()) => readXlsx(buildDataWorkbook(d, opt));
const edit = (sheets, name, row, col, v) => { const r = sheets.find(s => s.name === name).rows, i = r[0].indexOf(col); while (r.length < row) r.push([]); r[row - 1][i] = v; };

test('تصدير ثم استيراد بلا تعديل لا يغير شيئاً، حتى مع السجلات بالشكل القديم', async () => {
  const s = await open(), p = planImport(s, db(), ctx);
  assert.deepEqual([p.ops, p.errors, p.conflicts], [[], [], []]);
  assert.deepEqual(p.sheets.map(x => x.same), [3, 2, 1, 1, 1]);
  assert.deepEqual(fileRange(s), { start: '2026-01-01', end: '2026-12-31' });
});
test('التعديل يكتب الحقل المعدّل فقط، والإضافة تربط المدرس والأكواد', async () => {
  const s = await open();
  edit(s, 'الحضور', 2, 'أكواد الطلاب', '١، 2');
  edit(s, 'الطلاب', 5, 'الكود', 11); edit(s, 'الطلاب', 5, 'الاسم', 'طالب جديد');
  for (const [c, v] of [['التاريخ', '5/3/2026'], ['البرامج', 'فن'], ['المدرسون', 'سارة\nمنى'], ['أكواد الطلاب', '11 1']]) edit(s, 'الحضور', 4, c, v);
  edit(s, 'الأداء اليومي', 2, 'الأنشطة المنفذة', '[ثان] حرف الباء\nرسم');
  const p = planImport(s, db(), ctx), by = (col, op) => p.ops.find(o => o.col === col && o.op === op);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(by('attendance', 'update').data, { studentIds: ['1', '2'] });
  assert.deepEqual(by('attendance', 'add').data, { date: '2026-03-05', programs: ['فن'], teacherNames: ['سارة', 'منى'], teacherUids: ['u2', 'u1'], studentIds: ['1', '11'] });
  assert.deepEqual(by('performance', 'update').data, { items: [{ keyword: 'حرف الباء', level: 'ثان' }, { keyword: 'رسم', level: '' }] });
  assert.equal(by('students', 'add').id, '11');
  const after = applyOps(db(), planImport(s, db(), ctx).ops.map(o => ({ ...o })));
  assert.equal(after.attendance.length, 3);
});
test('إعادة استيراد نفس الملف بعد الحفظ لا تكرر السجل الجديد', async () => {
  const s = await open(), d = db();
  for (const [c, v] of [['التاريخ', 46086], ['البرامج', 'فن'], ['المدرسون', 'سارة'], ['أكواد الطلاب', 1]]) edit(s, 'الحضور', 4, c, v);
  const p = planImport(s, d, ctx); assert.equal(p.ops.length, 1);
  assert.equal(planImport(s, applyOps(d, p.ops), ctx).ops.length, 0);
});
test('الأخطاء تُذكر بسطرها ولا تُحفظ', async () => {
  const s = await open();
  edit(s, 'الحضور', 2, 'أكواد الطلاب', '1 99'); edit(s, 'الحضور', 3, 'التاريخ', '2027-02-01');
  edit(s, 'الأداء اليومي', 2, 'المدرس', 'مجهول'); edit(s, 'الطلاب', 2, 'حذف', 'نعم'); edit(s, 'إجازات الفريق', 2, 'المعرف', 'غير موجود');
  const p = planImport(s, db(), ctx);
  assert.equal(p.ops.length, 0); assert.equal(p.errors.length, 5);
  assert.match(p.errors.find(e => e.sheet === 'الحضور' && e.row === 2).text, /99/);
});
test('الحذف صريح فقط، والسطر الناقص يبقى في البرنامج', async () => {
  const s = await open();
  s.find(x => x.name === 'المنهج والاختيارات').rows.splice(1, 1);
  edit(s, 'الحضور', 2, 'حذف', 'نعم');
  const p = planImport(s, db(), ctx);
  assert.deepEqual(p.ops.map(o => [o.op, o.id]), [['delete', 'a1']]);
});
test('تعديل شخص آخر بعد التصدير لا يُستبدل', async () => {
  const s = await open(), d = db(); d.attendance[0].studentIds = ['1']; d.attendance[1].programs = ['فن'];
  edit(s, 'الحضور', 2, 'أكواد الطلاب', '1 2');
  const p = planImport(s, d, ctx);
  assert.equal(p.ops.length, 0); assert.equal(p.conflicts.length, 1);
});
test('ملف آخر أو عمود محذوف يُرفض بوضوح', async () => {
  assert.throws(() => fileRange([{ name: 'ورقة1', rows: [['أ']] }]), /صدّر الملف/);
  const s = await open(); s.find(x => x.name === SHEETS[1].name).rows[0][1] = 'تاريخ اليوم';
  assert.match(planImport(s, db(), ctx).errors[0].text, /التاريخ/);
});
