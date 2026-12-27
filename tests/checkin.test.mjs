import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distanceMeters, locate, workplaceData, validWorkplace, parseLatLng, approvedDatesByUser, distanceText, sortCheckins, checkinId } from '../js/checkinlogic.js';
import { buildDashboard } from '../js/logic.js';

const W = workplaceData({ lat: 29.95, lng: 31.25, radius: 150 });

test('المسافة: 0.001 درجة عرض ≈ 111 متر', () => {
  assert.equal(Math.round(distanceMeters({ lat: 29.951, lng: 31.25 }, W)), 111);
  const d = distanceMeters({ lat: 29.95, lng: 31.251 }, W);
  assert.ok(d > 95 && d < 98, String(d)); // طول درجة الطول أقصر بـ cos(30)
});

test('داخل النطاق وخارجه', () => {
  assert.deepEqual(locate({ lat: 29.9505, lng: 31.2502 }, W).inside, true);
  const out = locate({ lat: 29.96, lng: 31.25 }, W);
  assert.equal(out.inside, false);
  assert.equal(out.distance, 1113);
  assert.equal(locate(null, W).known, false);
  assert.equal(locate({ lat: 1, lng: 1 }, {}).known, false, 'مكان عمل غير مضبوط');
});

test('بيانات مكان العمل وصحتها', () => {
  assert.ok(validWorkplace(W));
  assert.ok(Math.abs(W.cosLat - Math.cos(29.95 * Math.PI / 180)) < 1e-9);
  assert.equal(validWorkplace(workplaceData({ lat: 30, lng: 31, radius: 5 })), false, 'نطاق أصغر من المسموح');
});

test('قراءة الإحداثيات من نص أو رابط خرائط', () => {
  assert.deepEqual(parseLatLng('29.95123, 31.25456'), { lat: 29.95123, lng: 31.25456 });
  assert.deepEqual(parseLatLng('https://www.google.com/maps/place/x/@29.9512,31.2545,17z'), { lat: 29.9512, lng: 31.2545 });
  assert.deepEqual(parseLatLng('https://maps.google.com/?q=29.9,31.2'), { lat: 29.9, lng: 31.2 });
  assert.equal(parseLatLng('بدون أرقام'), null);
});

test('أيام الحضور المعتمدة فقط وفي الفترة', () => {
  const m = approvedDatesByUser([
    { uid: 'u1', date: '2026-12-01', status: 'Approved' },
    { uid: 'u1', date: '2026-12-02', status: 'Pending' },
    { uid: 'u1', date: '2026-11-30', status: 'Approved' },
    { uid: 'u2', date: '2026-12-03', status: 'Rejected' }
  ], '2026-12-01', '2026-12-31');
  assert.deepEqual([...m.get('u1')], ['2026-12-01']);
  assert.equal(m.has('u2'), false);
});

test('نصوص وترتيب ومعرّف السجل', () => {
  assert.equal(distanceText(120.4), '120 م');
  assert.equal(distanceText(2400), '2.4 كم');
  assert.equal(checkinId('u1', '2026-12-01'), 'u1_2026-12-01');
  assert.deepEqual(sortCheckins([{ date: '2026-12-02', status: 'Approved' }, { date: '2026-12-01', status: 'Pending' }, { date: '2026-12-03', status: 'Approved' }]).map(c => c.date), ['2026-12-01', '2026-12-03', '2026-12-02']);
});

test('الحضور بالموقع المعتمد يُحسب حضوراً للمدرس في التقارير', () => {
  const users = [{ uid: 't1', name: 'أ', role: 'Teacher' }];
  const attendance = [{ date: '2026-12-01', studentIds: ['1'], programs: ['تعليم'], teacherNames: ['ب'], teacherUids: ['t2'] },
    { date: '2026-12-02', studentIds: ['1'], programs: ['تعليم'], teacherNames: ['ب'], teacherUids: ['t2'] }];
  const checkins = [{ uid: 't1', date: '2026-12-01', status: 'Approved' }, { uid: 't1', date: '2026-12-02', status: 'Pending' }];
  const d = buildDashboard({ users, students: [], attendance, performance: [], leaves: [], activities: [], checkins, start: '2026-12-01', end: '2026-12-31', me: users[0], today: '2026-12-24' });
  const t = d.teachersReport[0];
  assert.equal(t.presentDays, 1);
  assert.equal(t.absentDays, 1, 'الطلب المعلق لا يُحسب حضوراً');
  assert.deepEqual(t.dayLog.map(r => r.status), ['present', 'absent']);
});

test('من بدء الحضور بالموقع يُعتد بـ«سجّل حضوري» وحده، وقبله بكشوف الحضور', () => {
  const users = [{ uid: 't1', name: 'أ', role: 'Teacher' }];
  const rec = (date) => ({ date, studentIds: ['1'], programs: ['تعليم'], teacherNames: ['أ'], teacherUids: ['t1'] });
  const attendance = [rec('2026-12-01'), rec('2026-12-10'), rec('2026-12-11')];
  const checkins = [{ uid: 't1', date: '2026-12-11', status: 'Approved' }, { uid: 't1', date: '2026-12-12', status: 'Approved' }];
  const base = { users, students: [], attendance, performance: [], leaves: [], activities: [], checkins, start: '2026-12-01', end: '2026-12-31', me: users[0], today: '2026-12-24' };
  const t = buildDashboard(Object.assign({ checkinStart: '2026-12-10' }, base)).teachersReport[0];
  assert.deepEqual(t.presentDates, ['2026-12-01', '2026-12-11', '2026-12-12'], 'قبل البدء من الكشف، وبعده من الحضور بالموقع (حتى يوم بلا كشف)');
  assert.deepEqual(t.absentDates, ['2026-12-10'], 'مذكور في كشف الحضور لكن لم يسجّل حضوره');
  const old = buildDashboard(base).teachersReport[0];
  assert.deepEqual(old.absentDates, [], 'بدون مكان عمل: الطريقة القديمة');
});

import { teacherWorkDays, scheduleOn, withSchedule, shiftOf, lateMinutes, weekday } from '../js/checkinlogic.js';

test('الجدول الساري في تاريخ', () => {
  const s = withSchedule(withSchedule([], '2026-12-01', [6, 0, 1]), '2027-01-01', [0, 1, 2]);
  assert.deepEqual(scheduleOn(s, '2026-12-15'), [0, 1, 6]);
  assert.deepEqual(scheduleOn(s, '2027-01-05'), [0, 1, 2]);
  assert.equal(scheduleOn(s, '2026-11-30'), null);
  assert.equal(weekday('2026-12-26'), 6, '26 ديسمبر 2026 سبت');
});

test('الغياب من الجدول: إجازة أسبوعية، عطلة، يوم إضافي مطلوب، تعويض وحضور زائد', () => {
  // أسبوع 26 ديسمبر (سبت) .. 1 يناير؛ جدوله سبت وأحد واثنين، وإجازته الثلاثاء
  const calendar = [
    { date: '2026-12-28', type: 'holiday', title: 'عطلة' },
    { date: '2026-12-30', type: 'extra', title: 'اجتماع', audience: ['all'] },
    { date: '2026-12-31', type: 'extra', title: 'حفل', audience: ['t2'] }
  ];
  const r = teacherWorkDays({
    uid: 't1', schedules: [{ from: '2026-12-01', days: [6, 0, 1] }], from: '2026-12-26', to: '2027-01-01', today: '2027-01-10',
    approved: new Set(['2026-12-26', '2026-12-29', '2026-12-31']), leaves: new Map(), calendar
  });
  const st = Object.fromEntries(r.log.map(x => [x.date, x.status]));
  assert.deepEqual(st, { '2026-12-26': 'present', '2026-12-27': 'absent', '2026-12-29': 'extra', '2026-12-30': 'absent', '2026-12-31': 'extra' });
  assert.equal(r.log.find(x => x.date === '2026-12-30').note, 'اجتماع');
  assert.deepEqual([r.present, r.absent, r.compensated, r.surplus], [3, 0, 2, 0], 'يوما الحضور الإضافيان عوّضا غيابين');
  const r2 = teacherWorkDays({ uid: 't1', schedules: [{ from: '2026-12-01', days: [6] }], from: '2026-12-26', to: '2026-12-29', today: '2027-01-10', approved: new Set(['2026-12-26', '2026-12-27', '2026-12-29']) });
  assert.deepEqual([r2.absent, r2.surplus, r2.extra], [0, 2, 2], 'حضور زائد عن جدوله');
});

test('اليوم الحالي والمعلّق والإجازة وبدون جدول', () => {
  const r = teacherWorkDays({ uid: 't1', schedules: [{ from: '2026-12-01', days: [6, 0, 1, 2] }], from: '2026-12-26', to: '2026-12-29', today: '2026-12-29',
    pending: new Set(['2026-12-26']), leaves: new Map([['2026-12-27', 'عارضة']]) });
  assert.deepEqual(r.log.map(x => x.status), ['pending', 'leave', 'absent'], 'اليوم (29) لا يُحسب غياباً قبل انتهائه');
  const f = teacherWorkDays({ uid: 't1', from: '2026-12-26', to: '2026-12-28', today: '2027-01-01', fallbackDays: new Set(['2026-12-27']) });
  assert.deepEqual(f.log.map(x => x.date + x.status), ['2026-12-27absent'], 'بدون جدول: أيام عمل الجمعية');
});

test('الفترة والتأخير', () => {
  const sh = { morning: { start: '09:00', end: '14:00' }, evening: { start: '16:00', end: '20:00' } };
  assert.equal(shiftOf('08:40', sh), 'morning');
  assert.equal(shiftOf('15:50', sh), 'evening');
  assert.equal(lateMinutes('09:20', sh), 20);
  assert.equal(lateMinutes('08:50', sh), 0);
  assert.equal(lateMinutes('16:45', sh), 45);
});

import { offlineEnabled, uploadedLate, unverifiedTeachers } from '../js/checkinlogic.js';

test('التسجيل بدون إنترنت مفعّل افتراضياً ويُغلق من الإعدادات', () => {
  assert.equal(offlineEnabled(null), false);
  assert.equal(offlineEnabled({ lat: 1 }), true);
  assert.equal(offlineEnabled({ offlineCheckin: true }), true);
  assert.equal(offlineEnabled({ offlineCheckin: false }), false);
});

test('الرفع المتأخر: أكثر من 10 دقائق بين وقت الجهاز ووقت الخادم', () => {
  const dev = Date.UTC(2026, 11, 27, 7, 0);
  assert.equal(uploadedLate({ deviceAt: dev, createdAt: { toMillis: () => dev + 5 * 60000 } }), null);
  assert.equal(uploadedLate({ deviceAt: dev, createdAt: { seconds: (dev + 3 * 3600000) / 1000 } }), dev + 3 * 3600000);
  assert.equal(uploadedLate({ createdAt: { seconds: 1 } }), null);
  assert.equal(uploadedLate({ deviceAt: dev, createdAt: null }), null);
});

test('مطابقة كشوف بدون إنترنت مع البصمة', () => {
  const attendance = [
    { date: '2026-12-27', teacherUids: ['a', 'b', 'c', 'd'], teacherNames: ['أ', 'ب', 'ج', 'د'], unverifiedUids: ['b', 'c', 'd'], createdByName: 'أ' },
    { date: '2026-12-27', teacherUids: ['c'], teacherNames: ['ج'], unverifiedUids: ['c'] },
    { date: '2026-12-26', teacherUids: ['a'], teacherNames: ['أ'] }
  ];
  const checkins = [
    { uid: 'b', date: '2026-12-27', status: 'Approved' },
    { uid: 'c', date: '2026-12-27', status: 'Pending' },
    { uid: 'a', date: '2026-12-26', status: 'Rejected' }
  ];
  const r = unverifiedTeachers(attendance, checkins, [{ uid: 'd', name: 'دينا' }]);
  assert.deepEqual(r.map(x => [x.uid, x.status, x.name]), [['c', 'Pending', 'ج'], ['d', 'none', 'دينا']]);
  assert.equal(r[0].by, 'أ');
  assert.deepEqual(unverifiedTeachers([], checkins), []);
});
