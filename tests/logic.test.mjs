import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard, parseIds, studentsFromCSV, isCadre } from '../js/logic.js';

const users = [
  { uid: 'a1', name: 'المدير', username: 'admin', role: 'Admin', annualBalance: 21 },
  { uid: 't1', name: 'محمد', username: 'mohamed', role: 'Teacher', annualBalance: 15 },
  { uid: 't2', name: 'سهيلة', username: 'sohaila', role: 'Teacher' }
];
const students = [
  { id: '1', name: 'أحمد', shift: 'صباحي', currentLevel: 'أول', newLevel: 'ثاني' },
  { id: '2', name: 'سارة', shift: 'مسائي', type: 'كادر' },
  { id: '3', name: 'علي', shift: 'مسائي' },
  { id: '4', name: 'قديم', active: false }
];
const attendance = [
  { date: '2026-12-01', studentIds: ['1', '2'], programs: ['تعليم'], teacherNames: ['محمد'], teacherUids: ['t1'] },
  { date: '2026-12-01', studentIds: ['1'], programs: ['رياضة'], teacherNames: ['سهيلة'], teacherUids: ['t2'] },
  { date: '2026-12-02', studentIds: ['1', '99'], programs: ['تعليم', 'فن'], teacherNames: ['محمد'], teacherUids: ['t1'] },
  { date: '2026-11-15', studentIds: ['3'], programs: ['تعليم'], teacherNames: ['محمد'], teacherUids: ['t1'] }
];
const leaves = [
  { id: 'L1', teacherUid: 't2', teacher: 'سهيلة', date: '2026-12-02', type: 'عارضة', status: 'Approved' },
  { id: 'L2', teacherUid: 't1', teacher: 'محمد', date: '2026-12-10', type: 'اعتيادي', status: 'Pending' },
  { id: 'L3', teacherUid: 't1', teacher: 'محمد', date: '2026-03-01', type: 'اعتيادي', status: 'Approved' },
  { id: 'L4', teacherUid: 't1', teacher: 'محمد', date: '2026-04-01', type: 'مرضي', status: 'Approved' }
];
const performance = [
  { date: '2026-12-01', program: 'تعليم', items: [{ keyword: 'قراءة', level: 'أول' }], notes: 'ملاحظة 1', teacherUid: 't1', teacher: 'محمد' },
  { date: '2026-12-02', program: 'تعليم', items: [{ keyword: 'قراءة', level: 'أول' }, { keyword: 'كتابة', level: '' }], notes: '', teacherUid: 't1', teacher: 'محمد' }
];
const activities = [{ program: 'تعليم', keyword: 'قراءة', level: 'أول' }, { program: 'فن', keyword: 'رسم', level: '' }];

const build = () => buildDashboard({
  users, students, attendance, leaves, performance, activities,
  start: '2026-12-01', end: '2026-12-31', me: users[0], today: '2026-12-08'
});

test('حساب أيام وحصص وبرامج الطلاب داخل الفترة فقط', () => {
  const d = build();
  const ahmed = d.students.find(s => s.id === '1');
  assert.equal(ahmed.days, 2);
  assert.equal(ahmed.lectures, 4); // تعليم + رياضة + (تعليم وفن)
  assert.deepEqual(ahmed.programs.sort(), ['تعليم', 'تعليم', 'رياضة', 'فن'].sort());
  assert.deepEqual(ahmed.dates, ['2026-12-01', '2026-12-02']);
  assert.equal(ahmed.lastDate, '2026-12-02');
  assert.equal(d.students.find(s => s.id === '3'), undefined, 'حضور نوفمبر خارج الفترة');
});

test('الكود غير المسجل يظهر كطالب غير مسجل', () => {
  const d = build();
  const u = d.students.find(s => s.id === '99');
  assert.ok(u.unregistered);
  assert.equal(u.days, 1);
});

test('allStudents يستبعد الطلاب غير النشطين', () => {
  assert.equal(build().allStudents.length, 3);
});

test('أيام البرامج بعدد الأيام المختلفة', () => {
  const p = Object.fromEntries(build().programs.map(x => [x.name, x.days]));
  assert.deepEqual(p, { 'تعليم': 2, 'رياضة': 1, 'فن': 1 });
});

test('حضور وغياب وإجازات ورصيد المدرسين', () => {
  const d = build();
  const m = d.teachersReport.find(t => t.uid === 't1');
  const s = d.teachersReport.find(t => t.uid === 't2');
  assert.equal(m.presentDays, 2);
  assert.equal(m.absentDays, 0);
  assert.equal(m.balance, 14, '15 - إجازة اعتيادي واحدة معتمدة هذا العام (المرضي لا يُخصم)');
  assert.equal(s.presentDays, 1);
  assert.equal(s.leaveDays, 1);
  assert.deepEqual(s.leaveDates, ['2026-12-02']);
  assert.equal(s.absentDays, 0, 'يوم الإجازة لا يُحسب غياباً');
  assert.equal(s.balance, 20, 'الرصيد الافتراضي 21');
  assert.equal(d.teachersReport.find(t => t.uid === 'a1') !== undefined, true, 'المدير الحالي يظهر');
});

test('كشف أيام المدرس: تواريخ الحضور والغياب والإجازات بنوعها', () => {
  const d = build();
  const m = d.teachersReport.find(t => t.uid === 't1');
  const s = d.teachersReport.find(t => t.uid === 't2');
  assert.deepEqual(m.presentDates, ['2026-12-01', '2026-12-02']);
  assert.deepEqual(m.absentDates, []);
  assert.deepEqual(s.dayLog.map(r => r.status), s.dayLog.map(r => (s.presentDates.includes(r.date) ? 'present' : s.leaveDates.includes(r.date) ? 'leave' : 'absent')));
  const leave = s.dayLog.find(r => r.status === 'leave');
  assert.equal(leave.date, '2026-12-02');
  assert.ok(leave.type, 'نوع الإجازة في الكشف');
  assert.equal(s.dayLog.filter(r => r.status === 'present').length, s.presentDays);
  assert.equal(s.dayLog.filter(r => r.status === 'absent').length, s.absentDays);
});

test('الإجازات المعلقة تُحسب بالكامل بغض النظر عن الفترة', () => {
  const d = buildDashboard({ users, students, attendance, leaves, performance, activities, start: '2026-01-01', end: '2026-01-31', me: users[0], today: '2026-12-08' });
  assert.equal(d.pendingLeavesCount, 1);
});

test('عدّ الأنشطة من سجلات الأداء والملاحظات', () => {
  const d = build();
  const read = d.settings.find(x => x.keyword === 'قراءة');
  assert.equal(read.count, 2);
  assert.equal(read.level, 'أول');
  assert.equal(d.settings.find(x => x.keyword === 'كتابة').count, 1);
  assert.equal(d.settings.find(x => x.keyword === 'رسم').count, 0);
  assert.deepEqual(d.notes, ['ملاحظة 1']);
});

test('parseIds يقبل مسافات وفواصل عربية ويزيل التكرار', () => {
  assert.deepEqual(parseIds(' 1  2,3،2\n4 '), ['1', '2', '3', '4']);
});

test('تحديد الكادر', () => {
  assert.equal(isCadre({ type: 'كادر' }), true);
  assert.equal(isCadre({ isCadre: false, name: 'كادر' }), false);
  assert.equal(isCadre({ name: 'كادر سارة' }), true);
  assert.equal(isCadre({ name: 'علي' }), false);
});

test('استيراد CSV بعناوين عربية مع علامات تنصيص وتجاهل الأخطاء', () => {
  const csv = '﻿الكود,الاسم,الفترة,الهاتف\r\n1,"أحمد, محمد",صباحي,0100\r\n2,سارة,مسائي,\r\n1,مكرر,,\r\n,بدون كود,,\r\n';
  const { students, errors } = studentsFromCSV(csv);
  assert.equal(students.length, 2);
  assert.equal(students[0].name, 'أحمد, محمد');
  assert.equal(students[0].parentPhone, '0100');
  assert.equal(errors.length, 2);
});

test('CSV بدون عمود الكود يُرفض', () => {
  assert.equal(studentsFromCSV('الاسم\nأحمد').students.length, 0);
});

import { linkLegacyImport, tempPassword } from '../js/logic.js';

test('ربط سجلات النظام القديم بالحسابات', () => {
  const users = [{ uid: 'u1', username: 'mohamed', name: 'محمد' }, { uid: 'u2', username: 'alaa', name: 'ألاء' }];
  const me = { uid: 'adm', name: 'المدير' };
  const { collections: c, unlinked } = linkLegacyImport({
    users: [{ username: 'mohamed' }],
    attendance: [{ _id: 'a', date: '2026-03-01', studentIds: ['1'], teacherNames: ['محمد', 'ألاء', 'زائر'] }],
    performance: [{ _id: 'p', teacher: 'mohamed', teacherUsername: 'mohamed' }, { _id: 'p2', teacher: 'ألاء', teacherUsername: '' }],
    leaves: [{ _id: 'l', teacher: 'كريم', teacherUsername: 'karim' }],
    activities: [{ _id: 'x', program: 'فن', keyword: 'رسم' }]
  }, users, me);
  assert.equal(c.users, undefined, 'الحسابات لا تُكتب كسجلات');
  assert.deepEqual(c.attendance[0].teacherUids, ['u1', 'u2']);
  assert.equal(c.attendance[0].createdBy, 'adm');
  assert.equal(c.performance[0].teacherUid, 'u1');
  assert.equal(c.performance[0].teacher, 'محمد', 'الاسم الظاهر بدلاً من اسم المستخدم');
  assert.equal(c.performance[0].createdBy, 'u1');
  assert.equal(c.performance[1].teacherUid, 'u2');
  assert.equal(c.performance[0].teacherUsername, undefined);
  assert.equal(c.leaves[0].teacherUid, '');
  assert.equal(c.activities[0].createdBy, 'adm');
  assert.deepEqual(unlinked.sort(), ['زائر', 'كريم'].sort());
});

test('كلمة المرور المؤقتة 8 أرقام', () => {
  assert.match(tempPassword(), /^\d{8}$/);
});
