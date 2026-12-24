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
