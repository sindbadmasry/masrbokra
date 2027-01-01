import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboard, isCadre } from '../js/logic.js';
import {
  arDate, addDays, dayCount, weekdayOf, previousPeriod, pct, compare, countAr, N, count,
  perDayCounts, trendSeries, weekdayProfile, regularWeekdays, withinTrend, segmentStudents, followUpList,
  executedActivities, programStats, teamStats, buildReportAnalytics, executiveSummary, reportInsights, reportRecommendations,
  programRecords, programChoices, buildProgramAnalytics, programSummary, programInsights, programRecommendations
} from '../js/reportlogic.js';
import { adjustableRates, adjustReport, spread } from '../js/reportadjust.js';

test('التواريخ العربية والفترات', () => {
  assert.equal(arDate('2026-11-01'), '1 نوفمبر 2026');
  assert.equal(arDate('2026-02-28'), '28 فبراير 2026');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(addDays('2024-12-31', 1), '2025-01-01');
  assert.equal(dayCount('2026-11-01', '2026-11-30'), 30);
  assert.equal(dayCount('2026-11-05', '2026-11-05'), 1);
  assert.equal(dayCount('', '2026-11-05'), 0);
  assert.equal(weekdayOf('2026-11-01'), 0); // الأحد
  assert.equal(weekdayOf('2026-11-07'), 6); // السبت
  assert.deepEqual(previousPeriod('2026-11-01', '2026-11-30'), { start: '2026-10-02', end: '2026-10-31' });
  assert.deepEqual(previousPeriod('2026-12-01', '2026-12-01'), { start: '2026-11-30', end: '2026-11-30' });
  assert.equal(previousPeriod('', ''), null);
});

test('العدد والمعدود بقواعد العربية', () => {
  assert.equal(count(1, 'student'), 'طالب واحد');
  assert.equal(count(2, 'student'), 'طالبان');
  assert.equal(count(7, 'student'), '7 طلاب');
  assert.equal(count(11, 'student'), '11 طالباً');
  assert.equal(count(100, 'student'), '100 طالب');
  assert.equal(count(103, 'student'), '103 طلاب');
  assert.equal(count(155, 'student'), '155 طالباً');
  assert.equal(count(28, 'workday'), '28 يوم عمل');
  assert.equal(count(5, 'workday'), '5 أيام عمل');
  assert.equal(countAr(3, N.program), '3 برامج');
  assert.equal(count(653, 'time'), '653 مرة');
  assert.equal(count(2, 'member', 'gen'), 'عضوين');
  assert.equal(count(2, 'program', 'acc'), 'برنامجين');
  assert.equal(count(1, 'program', 'acc'), 'برنامجاً واحداً');
  assert.equal(count(1, 'program', 'gen'), 'برنامج واحد');
});

test('النسب والمقارنة', () => {
  assert.equal(pct(1, 3), 33);
  assert.equal(pct(5, 0), 0);
  assert.deepEqual(compare(120, 100), { cur: 120, prev: 100, diff: 20, pct: 20, dir: 'up' });
  assert.equal(compare(80, 100).dir, 'down');
  assert.equal(compare(80, 100).pct, -20);
  assert.equal(compare(5, 5).dir, 'flat');
  assert.equal(compare(5, 0).pct, null);
  assert.equal(compare(5, null), null);
});

/* بيانات تجريبية: نوفمبر 2026، العمل أيام السبت والأحد والاثنين والثلاثاء */
const WORK = [];
for (let d = 1; d <= 30; d++) {
  const iso = `2026-11-${String(d).padStart(2, '0')}`;
  if ([6, 0, 1, 2].includes(weekdayOf(iso))) WORK.push(iso);
}
const students = [
  { id: '1', name: 'منتظم أول', shift: 'صباحي' },
  { id: '2', name: 'منتظم ثان', shift: 'مسائي', currentLevel: 'مبتدئ', newLevel: 'متوسط' },
  { id: '3', name: 'متوسط', shift: 'مسائي' },
  { id: '4', name: 'منقطع', shift: 'صباحي' },
  { id: '5', name: 'كادر', type: 'كادر' },
  { id: '6', name: 'لم يحضر', shift: 'صباحي' }
];
function attendanceFor(dates, ids, programs = ['تعليم'], teacher = 'أحمد') {
  return dates.map(date => ({ date, studentIds: ids, programs, teacherNames: [teacher] }));
}
const nov = [
  ...attendanceFor(WORK, ['1', '2']),                       // الكل: منتظمان
  ...attendanceFor(WORK.filter((_, i) => i % 3 === 0), ['3'], ['كمبيوتر'], 'سارة'), // ثلث الأيام
  ...attendanceFor(WORK.slice(0, 4), ['4']),                // 4 أيام في البداية ثم انقطع
  ...attendanceFor(WORK.slice(0, 2), ['5'], ['نشاط']),
  { date: WORK[3], studentIds: ['99'], programs: ['تعليم'], teacherNames: ['أحمد'] } // كود غير مسجل
];
const oct = [
  ...attendanceFor(['2026-10-10', '2026-10-11'], ['1', '4', '6'])
];
const users = [{ uid: 'u1', name: 'أحمد', role: 'Teacher' }, { uid: 'u2', name: 'سارة', role: 'Teacher' }, { uid: 'u3', name: 'منى', role: 'Teacher' }];
const activities = [
  { program: 'تعليم', level: 'أول', keyword: 'الحروف' },
  { program: 'تعليم', level: 'أول', keyword: 'الأرقام' },
  { program: 'كمبيوتر', level: 'أساسيات', keyword: 'الكتابة' },
  { program: 'كمبيوتر', level: 'أساسيات', keyword: 'الرسم' }
];
const performance = [
  { date: '2026-11-03', program: 'تعليم', items: [{ keyword: 'الحروف', level: 'أول' }, { keyword: 'نشاط حر', level: '' }], notes: 'تحسن ملحوظ', teacher: 'أحمد', teacherUid: 'u1' }
];
const dash = (start, end, attendance, perf = []) => buildDashboard({
  students, users, activities, leaves: [], attendance, performance: perf, start, end, me: { uid: 'u1', role: 'Admin' }, today: '2026-12-01'
});

test('الحضور عبر الزمن وأيام الأسبوع', () => {
  const d = dash('2026-11-01', '2026-11-30', nov);
  const perDay = perDayCounts(d.students);
  assert.equal(perDay.length, WORK.length);
  assert.equal(perDay[0].date, WORK[0]);
  assert.equal(perDay[0].count, 5); // 1،2،3،4،5
  const t = trendSeries(perDay);
  assert.equal(t.unit, 'day');
  assert.equal(t.points.length, WORK.length);
  assert.equal(t.points[0].label, '1/11');
  const wd = weekdayProfile(perDay);
  assert.deepEqual(wd.map(w => w.name), ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء']);
  assert.equal(wd.reduce((s, w) => s + w.days, 0), WORK.length);
  assert.deepEqual(regularWeekdays([{ days: 10 }, { days: 1 }, { days: 9 }]), [{ days: 10 }, { days: 9 }]);

  // أسبوعي وشهري
  const weekly = trendSeries([{ date: '2026-09-05', count: 10 }, { date: '2026-09-06', count: 20 }, { date: '2026-10-31', count: 8 }]);
  assert.equal(weekly.unit, 'week');
  assert.equal(weekly.points[0].key, '2026-09-05'); // السبت بداية الأسبوع
  const midWeek = trendSeries([{ date: '2026-11-01', count: 4 }, { date: '2026-12-20', count: 2 }]);
  assert.equal(midWeek.points[0].key, '2026-10-31');
  assert.equal(midWeek.points[0].label, '1/11'); // بأول يوم عمل لا بالسبت السابق
  assert.equal(weekly.points[0].value, 15);
  const monthly = trendSeries([{ date: '2026-03-01', count: 10 }, { date: '2026-03-02', count: 30 }, { date: '2026-12-01', count: 5 }]);
  assert.equal(monthly.unit, 'month');
  assert.deepEqual(monthly.points.map(p => p.label), ['مارس', 'ديسمبر']);
  assert.equal(monthly.points[0].value, 20);
  assert.deepEqual(trendSeries([]), { unit: 'day', points: [] });

  assert.equal(withinTrend(perDay.slice(0, 4)), null);
  assert.equal(withinTrend([10, 10, 10, 5, 5, 5].map((c, i) => ({ date: `2026-11-0${i + 1}`, count: c }))).dir, 'down');
});

test('شرائح الانتظام والمنقطعون', () => {
  const d = dash('2026-11-01', '2026-11-30', nov);
  const seg = segmentStudents(d.students, WORK.length);
  assert.deepEqual(seg.regular.map(s => s.id).sort(), ['1', '2']);
  assert.deepEqual(seg.moderate.map(s => s.id), ['3']);
  assert.ok(seg.irregular.some(s => s.id === '4'));
  const fu = followUpList(d.students, WORK);
  assert.deepEqual(fu.map(s => s.id), ['4']);
  assert.equal(fu[0].missed, WORK.length - 4);
  assert.deepEqual(followUpList(d.students, WORK, { missed: 100 }), []);
});

test('البرامج والمناهج وفريق العمل', () => {
  const d = dash('2026-11-01', '2026-11-30', nov, performance);
  const ex = executedActivities(d.settings, activities);
  assert.deepEqual(ex.map(a => a.keyword), ['الحروف']); // "نشاط حر" غير معرّف لا يُحسب
  const ps = programStats({ programs: d.programs, students: d.students, teachersReport: d.teachersReport, settings: d.settings, activities });
  const ta = ps.find(p => p.name === 'تعليم');
  assert.equal(ta.days, WORK.length);
  assert.equal(ta.beneficiaries, 4); // 1،2،4،99
  assert.equal(ta.done, 1); assert.equal(ta.defined, 2); assert.equal(ta.coverage, 50);
  assert.deepEqual(ta.teachers, ['أحمد']);
  assert.equal(ps.find(p => p.name === 'نشاط').coverage, null);
  const team = teamStats(d.teachersReport, WORK.length);
  assert.equal(team[0].name, 'أحمد');
  assert.equal(team[0].participation, 100);
  assert.equal(team[team.length - 1].presentDays, 0);
});

test('تجميع التقرير والمقارنة بالفترة السابقة', () => {
  const prev = previousPeriod('2026-11-01', '2026-11-30');
  const A = buildReportAnalytics({
    data: dash('2026-11-01', '2026-11-30', nov, performance),
    prevData: dash(prev.start, prev.end, oct), prev,
    start: '2026-11-01', end: '2026-11-30', activities, isCadre
  });
  assert.equal(A.kpis.beneficiaries, 6);   // 5 مسجلين + كود غير مسجل
  assert.equal(A.kpis.registered, 6);
  assert.equal(A.kpis.reach, 83);          // 5 من 6
  assert.equal(A.kpis.workingDays, WORK.length);
  assert.equal(A.unregistered, 1);
  assert.deepEqual(A.absentRegistered.map(s => s.id), ['6']);
  assert.equal(A.comparison.beneficiaries.prev, 3);
  assert.equal(A.comparison.retained, 2);   // 1 و4
  assert.equal(A.comparison.retention, 67);
  assert.equal(A.comparison.newcomers, 4);
  assert.equal(A.comparison.lost, 1);       // 6
  assert.deepEqual(A.shifts.map(s => s.name), ['صباحي', 'مسائي', 'كوادر', 'غير محدد']);
  assert.equal(A.upgrades.length, 1);
  assert.equal(A.cadres.length, 1);
  assert.equal(A.top[0].days, WORK.length);
  assert.ok(!A.top.some(s => s.unregistered));
  assert.equal(A.curriculum.done, 1);
  assert.equal(A.curriculum.defined, 4);
  assert.equal(A.notes.length, 1);
  assert.equal(A.period.label, 'من 1 نوفمبر 2026 إلى 30 نوفمبر 2026');

  const summary = executiveSummary(A, 'الجمعية');
  assert.ok(summary.includes(`على مدار ${count(WORK.length, 'workday', 'gen')}`));
  assert.match(summary, /بمشاركة عضوين من فريق العمل/);
  assert.match(summary, /6 طلاب/);
  assert.match(summary, /ارتفع عدد المستفيدين بنسبة 100%/);
  const ins = reportInsights(A);
  assert.ok(ins.some(s => s.includes('انقطعوا') || s.includes('انقطع')));
  assert.ok(ins.some(s => s.includes('واصل طالبان (67%)')));
  const recs = reportRecommendations(A);
  assert.ok(recs.length >= 2 && recs.length <= 8);
  assert.ok(recs.some(s => s.includes('المنقطعين')));
});

test('الأداء اليومي في التقرير: الجلسات والمعوقات وقصص النجاح', () => {
  const perf = [
    ...performance,
    { date: '2026-11-04', program: 'تعليم', items: [{ keyword: 'الأرقام', level: 'أول' }], session: 'صباحي', kids: 12, methods: ['كروت الكلمات'], outcomes: ['فهم أغلب الأولاد الدرس'], issues: ['عدم وجود شاشة عرض'], stories: [{ studentId: '2', name: 'منتظم ثان', progress: 'انتقل من مبتدئ إلى متوسط' }], teacher: 'أحمد', teacherUid: 'u1' },
    { date: '2026-11-05', program: 'كمبيوتر', items: [{ keyword: 'الكتابة', level: 'أساسيات' }], session: 'مسائي', kids: 8, issues: ['عدم وجود شاشة عرض', 'أعطال الأجهزة'], teacher: 'سارة', teacherUid: 'u2' },
    { date: '2026-10-20', program: 'كمبيوتر', items: [{ keyword: 'الرسم', level: 'أساسيات' }], issues: ['أعطال الأجهزة'], teacher: 'سارة', teacherUid: 'u2' } // خارج الفترة
  ];
  const A = buildReportAnalytics({ data: dash('2026-11-01', '2026-11-30', nov, perf), start: '2026-11-01', end: '2026-11-30', activities, performance: perf, isCadre });
  assert.deepEqual(A.perf.map(g => [g.program, g.sessions]), [['تعليم', 2], ['كمبيوتر', 1]]);
  const taleem = A.perf.find(g => g.program === 'تعليم');
  assert.equal(taleem.avgKids, 12);
  assert.deepEqual(taleem.methods.map(m => m.label), ['كروت الكلمات']);
  assert.equal(A.stories.length, 1);
  assert.equal(A.stories[0].program, 'تعليم');
  // سجل أكتوبر خارج الفترة فلا يُحسب «أعطال الأجهزة» مرتين
  assert.deepEqual(A.issues.map(x => [x.label, x.count]), [['عدم وجود شاشة عرض', 2], ['أعطال الأجهزة', 1]]);
  assert.ok(reportInsights(A).some(s => s.includes('قصة نجاح واحدة') && s.includes('لبرنامج تعليم')));
  const recs = reportRecommendations(A);
  assert.ok(recs[0].includes('«عدم وجود شاشة عرض»') && recs[0].includes('مرتين') && recs[0].includes('تعليم، كمبيوتر'), recs[0]);
  assert.ok(!recs.some(s => s.includes('أعطال الأجهزة')));   // ذُكر مرة واحدة فقط
  // بدون سجلات أداء: لا تتغير التوصيات
  const none = buildReportAnalytics({ data: dash('2026-11-01', '2026-11-30', nov), start: '2026-11-01', end: '2026-11-30', activities, isCadre });
  assert.deepEqual(none.perf, []);
  assert.deepEqual(none.issues, []);
});

test('تقرير برنامج واحد: سجلاته ونصيبه من الجمعية ومنهجه المتبقي وفريقه', () => {
  const perf = [
    ...performance,
    { date: '2026-11-05', program: 'كمبيوتر', items: [{ keyword: 'الكتابة', level: 'أساسيات' }], kids: 8, methods: ['التطبيق العملي'], issues: ['أعطال الأجهزة'], teacher: 'سارة', teacherUid: 'u2' },
    { date: '2026-11-06', program: 'بروك', items: [{ keyword: 'أنشطة حسية', level: '' }], kids: 20, teacher: 'منى', teacherUid: 'u3' }
  ];
  const start = '2026-11-01', end = '2026-11-30';
  const org = dash(start, end, nov, perf);
  const build = (program, prevAtt) => {
    const r = programRecords({ attendance: nov, performance: perf }, program);
    const prev = prevAtt ? previousPeriod(start, end) : null;
    const prevData = prevAtt ? dash(prev.start, prev.end, programRecords({ attendance: prevAtt }, program).attendance) : null;
    return buildProgramAnalytics({ program, data: dash(start, end, r.attendance, r.performance), orgData: org, prevData, prev, start, end, activities, performance: perf, orgPerformance: perf, isCadre });
  };

  const compDays = WORK.filter((_, i) => i % 3 === 0).length;
  assert.equal(programRecords({ attendance: nov }, 'كمبيوتر').attendance.length, compDays);
  assert.equal(programRecords({ attendance: [{ date: WORK[0], studentIds: ['1'], programs: 'تعليم - كمبيوتر' }] }, 'كمبيوتر').attendance.length, 1);

  const C = build('كمبيوتر');
  assert.equal(C.program, 'كمبيوتر');
  assert.equal(C.kpis.workingDays, compDays);
  assert.equal(C.kpis.beneficiaries, 1);
  // أيام التنفيذ = أيام كشف الحضور + يوم الخميس 5 نوفمبر المسجل في الأداء اليومي فقط
  assert.deepEqual([C.exec.days, C.exec.attendanceDays, C.exec.perfDays], [compDays + 1, compDays, 1]);
  // أيام عمل الجمعية: أيام الحضور + أيام الأداء اليومي لكل البرامج (5 و6 نوفمبر)
  assert.equal(C.org.workingDays, WORK.length + 2);
  assert.equal(C.share.days, pct(compDays + 1, WORK.length + 2));
  assert.equal(C.share.beneficiaries, pct(1, 6));
  assert.deepEqual([C.curriculum.done, C.curriculum.defined, C.curriculum.coverage], [1, 2, 50]);
  assert.deepEqual(C.remaining.map(a => a.keyword), ['الرسم']);
  assert.deepEqual(C.executed.map(a => [a.keyword, a.count]), [['الكتابة', 1]]);
  assert.deepEqual(C.programTeam.map(t => [t.name, t.days, t.share]), [['سارة', compDays, 100]]);
  assert.deepEqual(C.issues.map(x => x.label), ['أعطال الأجهزة']);   // معوقات البرنامج وحده
  assert.equal(C.programPerf.avgKids, 8);
  const cs = programSummary(C);
  assert.ok(cs.includes(`نُفّذ برنامج كمبيوتر على مدار ${count(compDays + 1, 'day', 'gen')} (سُجّل كشف الحضور في ${count(compDays, 'day', 'gen')} منها) من أصل ${count(WORK.length + 2, 'workday', 'gen')} في الجمعية`), cs);
  assert.match(cs, /طالباً في يوم الحضور/);
  assert.match(cs, /واستفاد منه طالب واحد/);
  assert.match(cs, /ونُفّذ نشاط واحد من منهج البرنامج، بنسبة 50%/);
  assert.ok(!/جلس/.test(cs));
  const ci = programInsights(C);
  assert.ok(ci.some(x => x.includes('ويتبقى نشاط واحد')), ci.join('\n'));
  assert.ok(ci.some(x => x.includes(`منها ${count(compDays, 'day', 'gen')} بكشف حضور`)), ci.join('\n'));
  assert.ok(ci.some(x => x.includes('نصف أيام الحضور المسجلة للبرنامج')), ci.join('\n'));
  assert.ok(ci.some(x => x.includes('التطبيق العملي')));
  const cr = programRecommendations(C);
  assert.ok(cr[0].includes('«أعطال الأجهزة»'), cr[0]);
  assert.ok(cr.some(x => x.includes('جدولة أنشطة المنهج المتبقية') && x.includes('الرسم')));
  assert.ok(cr.some(x => x.includes('تسجيل كشف الحضور في كل أيام البرنامج')), cr.join('\n'));
  assert.ok(cr.length <= 8);

  // تعليم: المنقطع عن البرنامج والمقارنة بسجلات البرنامج في الفترة السابقة فقط
  const T = build('تعليم', oct);
  assert.equal(T.kpis.beneficiaries, 4);                  // 1،2،4،99
  assert.equal(T.exec.days, WORK.length);                  // أداء 3 نوفمبر في يوم حضور فلا يزيد الأيام
  assert.ok(!/كشف الحضور في/.test(programSummary(T)));
  assert.deepEqual(T.followUp.map(s => s.id), ['4']);
  assert.equal(T.comparison.beneficiaries.prev, 3);
  assert.deepEqual(T.programTeam.map(t => t.name), ['أحمد']);
  assert.ok(programInsights(T).some(x => x.includes('انقطعوا عن البرنامج')));

  // برنامج له أداء يومي فقط (بدون حضور)
  const M = build('بروك');
  assert.equal(M.kpis.workingDays, 0);
  assert.equal(M.exec.days, 1);
  assert.equal(M.programPerf.avgKids, 20);
  assert.match(programSummary(M), /نُفّذ برنامج بروك على مدار يوم واحد من أصل 20 يوم عمل في الجمعية حسب سجلات «الأداء اليومي»، وبلغ عدد الأولاد 20\./);
  assert.ok(programInsights(M).some(x => x.includes('20 ولداً')));
  assert.ok(programRecommendations(M).length >= 2);

  // برنامج بلا بيانات في الفترة
  const R0 = build('رياضة');
  assert.match(programSummary(R0), /لم تُسجل أي بيانات لبرنامج رياضة/);
  assert.equal(programRecommendations(R0).length, 1);
  assert.deepEqual(programInsights(R0), []);

  // قائمة البرامج: المسجلة في الفترة أولاً بالأكثر أياماً، ثم الأداء فقط، ثم البقية
  const ch = programChoices({ names: ['تعليم', 'كمبيوتر', 'رياضة', 'بروك', 'منتسوري'], data: org, performance: perf });
  assert.deepEqual(ch.active.map(p => p.name), ['تعليم', 'كمبيوتر', 'نشاط', 'بروك']);
  assert.equal(ch.active.find(p => p.name === 'بروك').perfOnly, true);
  assert.deepEqual(ch.active.map(p => p.days), [WORK.length, compDays + 1, 2, 1]);   // الأيام من الحضور والأداء معاً
  assert.deepEqual(ch.idle.map(p => p.name), ['رياضة']);
});

test('أيام تنفيذ البرامج في التقرير الشامل تشمل أيام الأداء اليومي، وبداية الفترة من أول تسجيل', () => {
  const perf = [
    ...performance,                                                                            // 3 نوفمبر: يوم حضور
    { date: '2026-11-05', program: 'كمبيوتر', items: [{ keyword: 'الكتابة', level: 'أساسيات' }], teacher: 'سارة', teacherUid: 'u2' },
    { date: '2026-11-06', program: 'رياضة', items: [{ keyword: 'تمارين', level: '' }], teacher: 'أحمد', teacherUid: 'u1' }
  ];
  const A = buildReportAnalytics({ data: dash('2026-11-01', '2026-11-30', nov, perf), start: '2026-11-01', end: '2026-11-30', activities, performance: perf, isCadre });
  const days = Object.fromEntries(A.programs.map(p => [p.name, [p.days, p.attendanceDays]]));
  const compDays = WORK.filter((_, i) => i % 3 === 0).length;
  assert.deepEqual(days['تعليم'], [WORK.length, WORK.length]);
  assert.deepEqual(days['كمبيوتر'], [compDays + 1, compDays]);
  assert.equal(A.kpis.workingDays, WORK.length);               // أيام العمل ومتوسط الحضور من كشوف الحضور كما هي
  // فترة تبدأ قبل البيانات بأكثر من شهر: تظهر بداية أول تسجيل، حضوراً كان أو أداءً يومياً
  const wide = (p) => buildReportAnalytics({ data: dash('2026-09-01', '2026-11-30', nov, p), start: '2026-09-01', end: '2026-11-30', activities, performance: p, isCadre });
  assert.equal(wide([]).period.label, 'من 1 نوفمبر 2026 إلى 30 نوفمبر 2026');
  assert.equal(wide([{ date: '2026-10-20', program: 'رياضة', items: [{ keyword: 'تمارين' }] }]).period.label, 'من 20 أكتوبر 2026 إلى 30 نوفمبر 2026');
});

test('فترة بلا بيانات وفترة "منذ البداية"', () => {
  const empty = buildReportAnalytics({ data: dash('2026-01-01', '2026-01-31', []), start: '2026-01-01', end: '2026-01-31', activities, isCadre });
  assert.equal(empty.kpis.workingDays, 0);
  assert.equal(empty.comparison, null);
  assert.match(executiveSummary(empty), /لم تُسجل أي أيام عمل/);
  assert.deepEqual(reportInsights(empty), []);
  assert.equal(reportRecommendations(empty).length, 1);

  const all = buildReportAnalytics({ data: dash('2013-01-01', '2026-11-30', nov), start: '2013-01-01', end: '2026-11-30', activities, isCadre });
  assert.equal(all.period.shownStart, WORK[0]);
  assert.match(executiveSummary(all), /من 1 نوفمبر 2026/);
});

test('Word: كتل التقرير (عناوين فرعية، نقاط، مؤشرات، صور، دمج رأسي)', async () => {
  const { buildDocx, crc32 } = await import('../js/ooxml.js');
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 4, 5]);
  const bytes = buildDocx({
    orientation: 'portrait', header: { org: 'جمعية', reg: 'رقم', ministry: 'وزارة', en: 'Org' }, title: 'تقرير',
    blocks: [
      { kind: 'subheading', text: 'أبرز النتائج' },
      { kind: 'bullets', items: ['أولاً <b>', 'ثانياً'], ordered: true },
      { kind: 'kpis', items: [{ label: 'المستفيدون', value: '77', note: 'انخفاض 11%' }, { label: 'الوصول', value: '48%' }] },
      { kind: 'images', items: [{ bytes: png, type: 'png', w: 760, h: 270 }] },
      { kind: 'images', items: [{ bytes: jpg, type: 'jpeg', w: 800, h: 600, caption: 'نشاط' }, { bytes: jpg, type: 'jpeg', w: 600, h: 800 }], captions: true },
      { kind: 'table', columns: [{ label: 'المستوى' }, { label: 'النشاط' }], rows: [
        { type: 'data', cells: [{ v: 'عام', vMerge: 'restart' }, { v: 'أ' }] },
        { type: 'data', cells: [{ v: '', vMerge: 'continue' }, { v: 'ب' }] }
      ] }
    ],
    signatures: [{ label: 'أعده', name: 'س' }], footer: 'تذييل'
  });
  // قراءة الملف المضغوط (بدون ضغط)
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = {};
  let p = 0;
  while (dv.getUint32(p, true) === 0x04034b50) {
    const size = dv.getUint32(p + 18, true), nlen = dv.getUint16(p + 26, true), xlen = dv.getUint16(p + 28, true);
    const name = new TextDecoder().decode(bytes.slice(p + 30, p + 30 + nlen));
    files[name] = bytes.slice(p + 30 + nlen + xlen, p + 30 + nlen + xlen + size);
    assert.equal(crc32(files[name]), dv.getUint32(p + 14, true));
    p += 30 + nlen + xlen + size;
  }
  const doc = new TextDecoder().decode(files['word/document.xml']);
  const rels = new TextDecoder().decode(files['word/_rels/document.xml.rels']);
  const types = new TextDecoder().decode(files['[Content_Types].xml']);
  assert.deepEqual(files['word/media/img1.png'], png);
  assert.deepEqual(files['word/media/img2.jpg'], jpg);
  assert.ok(files['word/media/img3.jpg']);
  assert.match(rels, /Id="rIdImg1"[^>]+Target="media\/img1\.png"/);
  assert.match(types, /Extension="jpg" ContentType="image\/jpeg"/);
  assert.match(doc, /<w:vMerge w:val="restart"\/>/);
  assert.match(doc, /<w:vMerge\/>/);
  assert.match(doc, /1\. أولاً &lt;b&gt;/);
  assert.match(doc, /انخفاض 11%/);
  assert.match(doc, /wp:docPr id="101" name="img1"/);
  assert.ok(!/docPr id="1" name="img/.test(doc));
  // الصورة الطولية لا تتجاوز ارتفاعها الأقصى
  const ext = [...doc.matchAll(/<wp:extent cx="(\d+)" cy="(\d+)"\/>/g)].map(m => [+m[1], +m[2]]);
  assert.ok(ext.every(([, cy]) => cy <= 9 * 360000));
});

test('تقرير البرنامج: التعليم ومحو الأمية والمنتسوري تقرير واحد', async () => {
  const R = await import('../js/reportlogic.js');
  assert.equal(R.programGroupOf('محو الأمية'), 'تعليم');
  assert.equal(R.programGroupOf('تعليم (منتسوري)'), 'تعليم');
  assert.equal(R.programGroupOf('مونتسوري'), 'تعليم');
  assert.equal(R.programGroupOf('كمبيوتر'), 'كمبيوتر');
  const recs = R.programRecords({
    attendance: [{ date: '2026-12-01', programs: ['تعليم', 'كمبيوتر'] }, { date: '2026-12-02', programs: ['تعليم (منتسوري)'] }, { date: '2026-12-03', programs: ['محو الأمية', 'تعليم'] }, { date: '2026-12-04', programs: ['رياضة'] }],
    performance: [{ program: 'تعليم (منتسوري)', date: '2026-12-02' }, { program: 'فن', date: '2026-12-02' }],
    activities: [{ program: 'محو الأمية', keyword: 'حروف' }, { program: 'فن', keyword: 'رسم' }]
  }, 'تعليم');
  assert.deepEqual(recs.attendance.map(r => r.date), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(recs.attendance[2].programs, ['تعليم']);
  assert.deepEqual(recs.performance.map(r => [r.program, r.subProgram]), [['تعليم', 'تعليم (منتسوري)']]);
  assert.equal(recs.activities[0].program, 'تعليم');
  const ch = R.programChoices({ names: ['تعليم', 'تعليم (منتسوري)', 'فن'], data: { programs: [{ name: 'تعليم', days: 2, dates: ['2026-12-01', '2026-12-03'] }, { name: 'تعليم (منتسوري)', days: 1, dates: ['2026-12-02'] }] }, performance: [] });
  assert.deepEqual(ch.active.map(x => [x.name, x.days]), [['تعليم', 3]]);
  assert.deepEqual(ch.idle.map(x => x.name), ['فن']);
  assert.equal(R.programLabel('تعليم'), 'تعليم (محو الأمية والمنتسوري)');
});

test('النسخة المعدّلة: كل الأرقام متسقة مع النسبة الجديدة، والأصل لا يتغير', () => {
  const start = '2026-11-01', end = '2026-11-30', data = dash(start, end, nov, performance), prev = previousPeriod(start, end);
  const A = buildReportAnalytics({ data, prevData: data, prev, start, end, activities, performance, isCadre });
  const before = JSON.stringify(A), sum = (l, f) => l.reduce((s, x) => s + f(x), 0);
  for (const rates of [{ reach: 100, attend: 90 }, { attend: 30 }, { reach: 50 }, { coverage: 100 }]) {
    const B = adjustReport(A, rates), k = B.kpis;
    assert.equal(sum(B.perDay, d => d.count), k.attendances);
    assert.ok(B.perDay.every(d => d.count <= k.beneficiaries));
    assert.equal(sum(Object.values(B.segments), s => s.length), k.beneficiaries);
    assert.equal(sum(B.shifts, s => s.count), k.beneficiaries);
    assert.ok(B.programs.every(p => p.beneficiaries <= k.beneficiaries && (!p.defined || p.done <= p.defined)));
    assert.equal(k.reach, pct(k.registered - B.absentRegistered.length, k.registered));
    assert.equal(B.comparison.retained + B.comparison.newcomers, k.beneficiaries);
    assert.equal(B.comparison.beneficiaries.cur, k.beneficiaries);
    assert.equal(B.workingDates, A.workingDates);
    assert.equal(B.top, A.top);
    assert.ok(executiveSummary(B).includes(String(k.avgDaily)));
    assert.ok(![executiveSummary(B), ...reportInsights(B), ...reportRecommendations(B)].join().includes('undefined'));
    assert.equal(B.changes.length, Object.keys(rates).filter(r => adjustableRates(A).find(x => x.key === r).value !== rates[r]).length);
    assert.ok(B.changes.every(c => c.from !== undefined && c.to !== undefined));
  }
  assert.equal(JSON.stringify(A), before);
  assert.equal(adjustReport(A, { coverage: 100 }).curriculum.coverage, 100);
  assert.throws(() => adjustReport(A, { attend: 120 }), /100/);
  assert.throws(() => adjustReport(A, {}), /لم تتغير/);
  assert.deepEqual(spread([5, 3, 2], 9, [4, 4, 4]), [4, 3, 2]);
});
