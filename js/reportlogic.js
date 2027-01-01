/* =========================================================
   تحليلات التقرير الشامل (دوال نقية بدون DOM، مغطاة بالاختبارات)
   المدخل: ناتج buildDashboard للفترة الحالية (والسابقة للمقارنة)
   المخرج: أرقام ومؤشرات ونصوص عربية جاهزة للتقرير.
   ========================================================= */
import { aggregatePerformance, issuesOverall } from './perflogic.js';

export const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
export const AR_WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
/** ترتيب أيام الأسبوع في مصر: يبدأ بالسبت */
const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];

/** حدود الانتظام: نسبة أيام الحضور من أيام العمل */
export const COMMITMENT = { regular: 0.5, moderate: 0.25 };
/** المنقطع: حضر أياماً كافية ثم غاب هذا العدد من أيام العمل المتتالية حتى نهاية الفترة */
export const FOLLOW_UP = { minDays: 3, missed: 6 };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const toUTC = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
const fromUTC = (t) => new Date(t).toISOString().slice(0, 10);
const round1 = (n) => Math.round(n * 10) / 10;

/** '2026-11-01' ← '1 نوفمبر 2026' */
export function arDate(iso) {
  if (!iso || !ISO.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${AR_MONTHS[m - 1]} ${y}`;
}

export function addDays(iso, n) { return fromUTC(toUTC(iso) + n * 86400000); }

/** عدد الأيام بين تاريخين شاملاً الطرفين */
export function dayCount(start, end) {
  if (!ISO.test(start || '') || !ISO.test(end || '')) return 0;
  return Math.max(0, Math.round((toUTC(end) - toUTC(start)) / 86400000) + 1);
}

export function weekdayOf(iso) { return new Date(toUTC(iso)).getUTCDay(); }

/** الفترة السابقة بنفس الطول مباشرة قبل البداية */
export function previousPeriod(start, end) {
  const n = dayCount(start, end);
  if (!n) return null;
  return { start: addDays(start, -n), end: addDays(start, -1) };
}

export function pct(part, whole) { return whole ? Math.round((part / whole) * 100) : 0; }

/** مقارنة رقمين: الفرق والنسبة والاتجاه */
export function compare(cur, prev) {
  if (prev == null) return null;
  const diff = round1(cur - prev);
  const p = prev ? Math.round(((cur - prev) / prev) * 100) : null;
  return { cur, prev, diff, pct: p, dir: diff > 0 ? 'up' : diff < 0 ? 'down' : 'flat' };
}

/**
 * العدد مع المعدود بقواعد العربية.
 * forms: { one: 'طالب واحد', two: 'طالبان', few: 'طلاب', many: 'طالباً', single: 'طالب' }
 * grammaticalCase: 'nom' فاعل/مبتدأ، 'acc' مفعول به، 'gen' بعد حرف جر أو مضاف (يختلف المثنى والمفرد المنصوب)
 */
export function countAr(n, forms, grammaticalCase = 'nom') {
  n = Math.round(n);
  const m = n % 100;
  const oblique = grammaticalCase !== 'nom';
  if (n === 1) return grammaticalCase === 'acc' && forms.oneAcc ? forms.oneAcc : forms.one;
  if (n === 2) return oblique ? forms.two2 : forms.two;
  if (m >= 3 && m <= 10) return `${n} ${forms.few}`;
  if (m >= 11 && m <= 99) return `${n} ${forms.many}`;
  return `${n} ${forms.single}`;
}
export const N = {
  student: { one: 'طالب واحد', oneAcc: 'طالباً واحداً', two: 'طالبان', two2: 'طالبين', few: 'طلاب', many: 'طالباً', single: 'طالب' },
  beneficiary: { one: 'مستفيد واحد', oneAcc: 'مستفيداً واحداً', two: 'مستفيدان', two2: 'مستفيدَين', few: 'مستفيدين', many: 'مستفيداً', single: 'مستفيد' },
  day: { one: 'يوم واحد', oneAcc: 'يوماً واحداً', two: 'يومان', two2: 'يومين', few: 'أيام', many: 'يوماً', single: 'يوم' },
  workday: { one: 'يوم عمل واحد', two: 'يوما عمل', two2: 'يومي عمل', few: 'أيام عمل', many: 'يوم عمل', single: 'يوم عمل' },
  program: { one: 'برنامج واحد', oneAcc: 'برنامجاً واحداً', two: 'برنامجان', two2: 'برنامجين', few: 'برامج', many: 'برنامجاً', single: 'برنامج' },
  activity: { one: 'نشاط واحد', oneAcc: 'نشاطاً واحداً', two: 'نشاطان', two2: 'نشاطين', few: 'أنشطة', many: 'نشاطاً', single: 'نشاط' },
  time: { one: 'مرة واحدة', two: 'مرتان', two2: 'مرتين', few: 'مرات', many: 'مرة', single: 'مرة' },
  member: { one: 'عضو واحد', oneAcc: 'عضواً واحداً', two: 'عضوان', two2: 'عضوين', few: 'أعضاء', many: 'عضواً', single: 'عضو' },
  cadre: { one: 'كادر واحد', oneAcc: 'كادراً واحداً', two: 'كادران', two2: 'كادرين', few: 'كوادر', many: 'كادراً', single: 'كادر' },
  choice: { one: 'اختيار واحد', oneAcc: 'اختياراً واحداً', two: 'اختياران', two2: 'اختيارين', few: 'اختيارات', many: 'اختياراً', single: 'اختيار' },
  group: { one: 'مجموعة واحدة', two: 'مجموعتان', two2: 'مجموعتين', few: 'مجموعات', many: 'مجموعة', single: 'مجموعة' },
  session: { one: 'جلسة واحدة', two: 'جلستان', two2: 'جلستين', few: 'جلسات', many: 'جلسة', single: 'جلسة' },
  story: { one: 'قصة نجاح واحدة', two: 'قصتا نجاح', two2: 'قصتي نجاح', few: 'قصص نجاح', many: 'قصة نجاح', single: 'قصة نجاح' },
  child: { one: 'ولد واحد', oneAcc: 'ولداً واحداً', two: 'ولدان', two2: 'ولدين', few: 'أولاد', many: 'ولداً', single: 'ولد' }
};
export const count = (n, kind, grammaticalCase) => countAr(n, N[kind], grammaticalCase);

/* ---------------- الحضور عبر الزمن ---------------- */

/** عدد الطلاب في كل يوم عمل (من تواريخ حضور الطلاب) */
export function perDayCounts(students) {
  const map = new Map();
  for (const s of students || []) for (const d of s.dates || []) map.set(d, (map.get(d) || 0) + 1);
  return [...map.entries()].map(([date, n]) => ({ date, count: n })).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * سلسلة الاتجاه: يومية للفترات القصيرة، أسبوعية للمتوسطة، شهرية للطويلة.
 * القيمة = متوسط الحضور اليومي داخل كل فترة جزئية.
 */
export function trendSeries(perDay) {
  if (!perDay.length) return { unit: 'day', points: [] };
  // الوحدة تُختار من مدى البيانات الفعلي (الفترة "منذ البداية" قد تبدأ قبل أول تسجيل بسنوات)
  const span = dayCount(perDay[0].date, perDay[perDay.length - 1].date);
  const unit = span <= 31 ? 'day' : span <= 120 ? 'week' : 'month';
  if (unit === 'day') {
    return { unit, points: perDay.map(p => ({ key: p.date, label: `${+p.date.slice(8)}/${+p.date.slice(5, 7)}`, value: p.count, days: 1 })) };
  }
  const buckets = new Map();
  for (const p of perDay) {
    let key, label;
    if (unit === 'week') {
      // الأسبوع يبدأ يوم السبت
      const back = (weekdayOf(p.date) + 1) % 7;
      key = addDays(p.date, -back);
      label = `${+key.slice(8)}/${+key.slice(5, 7)}`;
    } else {
      key = p.date.slice(0, 7);
      label = AR_MONTHS[+key.slice(5) - 1];
    }
    if (!buckets.has(key)) buckets.set(key, { key, label, first: p.date, total: 0, days: 0 });
    const b = buckets.get(key);
    b.total += p.count; b.days += 1;
  }
  // الأسبوع يُسمّى بأول يوم عمل فيه (لا بتاريخ سبت قد يقع قبل بداية الفترة)
  if (unit === 'week') buckets.forEach(b => { b.label = `${+b.first.slice(8)}/${+b.first.slice(5, 7)}`; });
  const points = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key))
    .map(b => ({ key: b.key, first: b.first, label: b.label, value: round1(b.total / b.days), days: b.days }));
  // سنة واحدة؟ أسماء الشهور تكفي، وإلا نضيف السنة
  if (unit === 'month' && new Set(points.map(p => p.key.slice(0, 4))).size > 1) points.forEach(p => { p.label += ' ' + p.key.slice(2, 4); });
  return { unit, points };
}

/** متوسط الحضور لكل يوم من أيام الأسبوع (الأيام التي فيها عمل فقط) */
export function weekdayProfile(perDay) {
  const acc = new Map();
  for (const p of perDay) {
    const w = weekdayOf(p.date);
    if (!acc.has(w)) acc.set(w, { total: 0, days: 0 });
    const a = acc.get(w); a.total += p.count; a.days += 1;
  }
  return WEEK_ORDER.filter(w => acc.has(w)).map(w => ({ idx: w, name: AR_WEEKDAYS[w], days: acc.get(w).days, avg: round1(acc.get(w).total / acc.get(w).days) }));
}

/** أيام الأسبوع المعتادة فقط (نستبعد يوماً نادراً عُمل فيه مرة أو مرتين) */
export function regularWeekdays(weekdays) {
  const max = Math.max(0, ...weekdays.map(w => w.days));
  return weekdays.filter(w => w.days >= Math.max(2, Math.ceil(max * 0.25)));
}

/** مقارنة متوسط النصف الأول بالنصف الثاني من أيام العمل */
export function withinTrend(perDay) {
  if (perDay.length < 6) return null;
  const mid = Math.floor(perDay.length / 2);
  const avg = (arr) => arr.reduce((s, p) => s + p.count, 0) / arr.length;
  const a = round1(avg(perDay.slice(0, mid))), b = round1(avg(perDay.slice(perDay.length - mid)));
  const change = a ? Math.round(((b - a) / a) * 100) : 0;
  return { first: a, second: b, change, dir: change >= 10 ? 'up' : change <= -10 ? 'down' : 'flat' };
}

/* ---------------- الطلاب ---------------- */

export function segmentStudents(students, workingDays) {
  const out = { regular: [], moderate: [], irregular: [] };
  if (!workingDays) return out;
  for (const s of students || []) {
    const r = (s.days || 0) / workingDays;
    (r >= COMMITMENT.regular ? out.regular : r >= COMMITMENT.moderate ? out.moderate : out.irregular).push(s);
  }
  return out;
}

/** الطلاب المنقطعون: حضروا minDays أو أكثر ثم غابوا آخر missed أيام عمل متتالية */
export function followUpList(students, workingDates, opts = {}) {
  const { minDays, missed } = Object.assign({}, FOLLOW_UP, opts);
  const dates = [...workingDates].sort();
  const out = [];
  for (const s of students || []) {
    if (s.unregistered || (s.days || 0) < minDays || !s.lastDate) continue;
    let gap = 0;
    for (let i = dates.length - 1; i >= 0 && dates[i] > s.lastDate; i--) gap++;
    if (gap >= missed) out.push(Object.assign({}, s, { missed: gap }));
  }
  return out.sort((a, b) => b.days - a.days || b.missed - a.missed);
}

/* ---------------- البرامج وفريق العمل ---------------- */

/** أنشطة المناهج المعرّفة التي نُفذت فعلاً في الفترة (بدون الأنشطة الحرة غير المعرّفة) */
const onlyActivities = (list) => (list || []).filter(a => a && (!a.kind || a.kind === 'activity'));

export function executedActivities(settings = [], activities = []) {
  const known = new Set(onlyActivities(activities).map(a => `${a.program}|${a.keyword}`));
  const seen = new Set();
  return settings.filter(a => {
    const key = `${a.program}|${a.keyword}`;
    if (!(a.count > 0) || !known.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** المنهج المعرّف: الأنشطة الظاهرة بدون تكرار، ومعها ما نُفّذ فعلاً حتى لو أُخفي لاحقاً */
export function definedActivities(activities = [], executed = []) {
  const seen = new Map();
  onlyActivities(activities).forEach(a => { const k = `${a.program}|${a.keyword}`; if (!a.hidden && !seen.has(k)) seen.set(k, a); });
  executed.forEach(a => { const k = `${a.program}|${a.keyword}`; if (!seen.has(k)) seen.set(k, a); });
  return [...seen.values()];
}

/** تواريخ «الأداء اليومي» لكل برنامج داخل الفترة: Map(البرنامج ← Set(التواريخ)) */
export function perfDatesByProgram(performance = [], start = '', end = '') {
  const map = new Map();
  (performance || []).forEach(r => {
    if (!r || !r.program || !r.date || (start && r.date < start) || (end && r.date > end)) return;
    if (!map.has(r.program)) map.set(r.program, new Set());
    map.get(r.program).add(r.date);
  });
  return map;
}

/**
 * أيام تنفيذ البرنامج: أيام كشف الحضور مع أيام «الأداء اليومي» (جلسة سُجّل أداؤها بدون كشف حضور تُحسب يوم تنفيذ).
 * attDates: تواريخ الحضور (أو عددها فقط في البيانات القديمة)
 */
export function execDays(attDates, perfDates) {
  if (!Array.isArray(attDates)) return (attDates || 0) + 0;
  const all = new Set(attDates);
  (perfDates || []).forEach(d => all.add(d));
  return all.size;
}

export function programStats({ programs = [], students = [], teachersReport = [], settings = [], activities = [], perfDates = new Map() }) {
  const benef = new Map(), teachers = new Map();
  students.forEach(s => (s.programs || []).forEach(p => { if (!benef.has(p)) benef.set(p, new Set()); benef.get(p).add(String(s.id)); }));
  teachersReport.forEach(t => Object.keys(t.programs || {}).forEach(p => { if (!teachers.has(p)) teachers.set(p, []); teachers.get(p).push(t.name); }));
  const done = new Map(), defined = new Map();
  const executed = executedActivities(settings, activities);
  executed.forEach(a => done.set(a.program, (done.get(a.program) || 0) + 1));
  definedActivities(activities, executed).forEach(a => defined.set(a.program, (defined.get(a.program) || 0) + 1));
  return programs.map(p => {
    const d = done.get(p.name) || 0, def = defined.get(p.name) || 0;
    const pd = perfDates.get(p.name);
    return {
      name: p.name, days: Array.isArray(p.dates) && pd ? execDays(p.dates, pd) : p.days, attendanceDays: p.days,
      beneficiaries: benef.has(p.name) ? benef.get(p.name).size : 0,
      teachers: teachers.get(p.name) || [],
      done: d, defined: def, coverage: def ? Math.min(100, pct(d, def)) : null
    };
  });
}

export function teamStats(teachersReport, workingDays) {
  return (teachersReport || []).map(t => ({
    uid: t.uid, name: t.name, role: t.role,
    presentDays: t.presentDays || 0, leaveDays: t.leaveDays || 0, absentDays: t.absentDays || 0,
    participation: pct(t.presentDays || 0, workingDays),
    programs: Object.entries(t.programs || {}).sort((a, b) => b[1] - a[1]).map(([p]) => p)
  })).sort((a, b) => b.presentDays - a.presentDays || a.leaveDays - b.leaveDays || String(a.name).localeCompare(String(b.name), 'ar'));
}

/* ---------------- التجميع ---------------- */

const SHIFT_ORDER = ['صباحي', 'مسائي', 'كوادر', 'غير محدد'];

/**
 * @param {object} p
 * @param {object} p.data       buildDashboard للفترة
 * @param {object} [p.prevData] buildDashboard للفترة السابقة (للمقارنة)
 * @param {object} [p.prev]     { start, end } الفترة السابقة
 * @param {Array}  p.activities الأنشطة المعرّفة (المناهج)
 * @param {function} p.isCadre
 */
export function buildReportAnalytics({ data, prevData, prev, start, end, activities = [], performance = [], isCadre = () => false }) {
  const students = data.students || [];
  const registered = data.allStudents || [];
  const perDay = perDayCounts(students);
  const workingDates = perDay.map(p => p.date);
  const workingDays = workingDates.length;
  const attendances = students.reduce((s, x) => s + (x.days || 0), 0);
  const regIds = new Set(registered.map(s => String(s.id)));
  const attendedRegistered = students.filter(s => !s.unregistered && regIds.has(String(s.id)));
  const attendedIds = new Set(students.map(s => String(s.id)));
  const absentRegistered = registered.filter(s => !attendedIds.has(String(s.id)));

  const kpis = {
    beneficiaries: students.length,
    registered: registered.length,
    reach: pct(attendedRegistered.length, registered.length),
    attendances,
    workingDays,
    avgDaily: workingDays ? round1(attendances / workingDays) : 0,
    avgDays: students.length ? round1(attendances / students.length) : 0,
    programs: (data.programs || []).length,
    activeTeam: (data.teachersReport || []).filter(t => t.presentDays > 0).length
  };

  let comparison = null;
  if (prevData && (prevData.students || []).length) {
    const ps = prevData.students;
    const pAtt = ps.reduce((s, x) => s + (x.days || 0), 0);
    const pDays = perDayCounts(ps).length;
    const prevIds = new Set(ps.map(s => String(s.id)));
    const stayed = students.filter(s => prevIds.has(String(s.id))).length;
    comparison = {
      period: prev || null,
      beneficiaries: compare(kpis.beneficiaries, ps.length),
      attendances: compare(attendances, pAtt),
      avgDaily: compare(kpis.avgDaily, pDays ? round1(pAtt / pDays) : 0),
      workingDays: compare(workingDays, pDays),
      programs: compare(kpis.programs, (prevData.programs || []).length),
      retained: stayed,
      retention: pct(stayed, ps.length),
      newcomers: students.length - stayed,
      lost: ps.length - stayed
    };
  }

  const shifts = new Map(SHIFT_ORDER.map(k => [k, 0]));
  students.forEach(s => {
    const k = isCadre(s) ? 'كوادر' : (s.shift === 'صباحي' || s.shift === 'مسائي') ? s.shift : 'غير محدد';
    shifts.set(k, shifts.get(k) + 1);
  });

  const segments = segmentStudents(students, workingDays);
  const perfRecords = (performance || []).filter(r => r && r.date && (!start || r.date >= start) && (!end || r.date <= end));
  const programs = programStats({ programs: data.programs, students, teachersReport: data.teachersReport, settings: data.settings, activities, perfDates: perfDatesByProgram(perfRecords) });
  const curriculum = {
    done: executedActivities(data.settings, activities).length,
    defined: definedActivities(activities, executedActivities(data.settings, activities)).length,
    free: (data.settings || []).filter(a => a.count > 0).length - executedActivities(data.settings, activities).length
  };
  curriculum.coverage = curriculum.defined ? Math.min(100, pct(curriculum.done, curriculum.defined)) : null;

  const perfInRange = aggregatePerformance(perfRecords);

  // إذا بدأت الفترة قبل أول تسجيل (حضور أو أداء يومي) بأكثر من شهر (مثل "منذ البداية") نعرض بداية البيانات الفعلية
  const firstDate = [workingDates[0], ...perfRecords.map(r => r.date)].filter(Boolean).sort()[0];
  const shownStart = firstDate && start && dayCount(start, firstDate) > 31 ? firstDate : start;
  return {
    period: { start, end, days: dayCount(start, end), shownStart, label: `من ${arDate(shownStart)} إلى ${arDate(end)}` },
    kpis, comparison,
    perDay, workingDates,
    trend: trendSeries(perDay),
    weekdays: weekdayProfile(perDay),
    within: withinTrend(perDay),
    segments,
    shifts: [...shifts.entries()].filter(([, n]) => n > 0).map(([name, n]) => ({ name, count: n, share: pct(n, students.length) })),
    top: [...students].filter(s => !s.unregistered).sort((a, b) => (b.days || 0) - (a.days || 0) || String(a.name).localeCompare(String(b.name), 'ar')).slice(0, 10),
    followUp: followUpList(students, workingDates),
    absentRegistered,
    unregistered: students.filter(s => s.unregistered).length,
    upgrades: students.filter(s => s.currentLevel && s.newLevel && s.currentLevel !== s.newLevel),
    cadres: students.filter(isCadre).sort((a, b) => (b.days || 0) - (a.days || 0)),
    programs, curriculum,
    team: teamStats(data.teachersReport, workingDays),
    notes: (data.notes || []).filter(n => n && String(n).trim()),
    // تفاصيل «الأداء اليومي»: الجلسات والأساليب والإنجازات والمعوقات وقصص النجاح لكل برنامج
    perf: perfInRange,
    issues: issuesOverall(perfRecords),
    stories: perfInRange.flatMap(g => g.stories.map(s => Object.assign({ program: g.program }, s)))
  };
}

/* ---------------- النصوص ---------------- */

/** صفة "جديد" بحسب العدد: مستفيد جديد، مستفيدان جديدان، 5 مستفيدين جدد، 17 مستفيداً جديداً */
function newAdj(n) {
  const m = n % 100;
  return n === 1 ? 'جديد' : n === 2 ? 'جديدان' : m >= 3 && m <= 10 ? 'جدد' : m >= 11 ? 'جديداً' : 'جديد';
}

const changeWord = (c, up = 'ارتفع', down = 'انخفض') => c.dir === 'up' ? up : down;

/** فقرة الملخص التنفيذي */
export function executiveSummary(A, org = 'الجمعية') {
  const k = A.kpis;
  if (!k.workingDays) return `لم تُسجل أي أيام عمل خلال الفترة ${A.period.label}.`;
  const top = [...A.programs].sort((a, b) => b.days - a.days)[0];
  let s = `خلال الفترة ${A.period.label} نفّذت ${org} أنشطتها على مدار ${count(k.workingDays, 'workday', 'gen')}، `
    + `استفاد منها ${count(k.beneficiaries, 'student')} بإجمالي ${count(k.attendances, 'time', 'gen')} حضور، وبمتوسط حضور يومي ${k.avgDaily} طالباً`;
  if (k.registered) s += `، وبلغت نسبة الوصول ${k.reach}% من الطلاب المسجلين`;
  s += '.';
  if (k.programs) {
    s += ` وشملت الأنشطة ${count(k.programs, 'program', 'acc')}`;
    if (top) s += ` أبرزها برنامج ${top.name} (${count(top.days, 'day')})`;
    if (k.activeTeam) s += `، بمشاركة ${count(k.activeTeam, 'member', 'gen')} من فريق العمل`;
    s += '.';
  }
  const c = A.comparison;
  if (c) {
    const parts = [];
    if (c.beneficiaries.dir !== 'flat' && c.beneficiaries.pct != null) parts.push(`${changeWord(c.beneficiaries)} عدد المستفيدين بنسبة ${Math.abs(c.beneficiaries.pct)}%`);
    if (c.avgDaily.dir !== 'flat' && c.avgDaily.pct != null) parts.push(`${changeWord(c.avgDaily)} متوسط الحضور اليومي بنسبة ${Math.abs(c.avgDaily.pct)}%`);
    if (parts.length) s += ` وبالمقارنة بالفترة السابقة ${parts.join('، و')}.`;
    else s += ' وجاءت المؤشرات مستقرة مقارنة بالفترة السابقة.';
  }
  return s;
}

/** أبرز النتائج (جمل قصيرة مبنية على البيانات) */
export function reportInsights(A) {
  const k = A.kpis, out = [];
  if (!k.workingDays) return out;
  if (k.registered) out.push(`بلغت نسبة الوصول ${k.reach}% من الطلاب المسجلين، إذ حضر ${count(k.registered - A.absentRegistered.length, 'student')} من أصل ${k.registered}.`);
  const seg = A.segments, n = k.beneficiaries;
  if (n) out.push(`${count(seg.regular.length, 'student')} (${pct(seg.regular.length, n)}%) حضروا نصف أيام العمل أو أكثر، و${count(seg.irregular.length, 'student')} (${pct(seg.irregular.length, n)}%) حضروا أقل من ربعها.`);
  const wds = regularWeekdays(A.weekdays);
  if (wds.length > 1) {
    const sorted = [...wds].sort((a, b) => b.avg - a.avg);
    const hi = sorted[0], lo = sorted[sorted.length - 1];
    if (hi.avg !== lo.avg) out.push(`يوم ${hi.name} الأعلى حضوراً بمتوسط ${hi.avg} طالباً، ويوم ${lo.name} الأقل بمتوسط ${lo.avg}.`);
  }
  if (A.within && A.within.dir !== 'flat') {
    out.push(`اتجاه الحضور خلال الفترة ${A.within.dir === 'up' ? 'تصاعدي' : 'تنازلي'}: ${A.within.dir === 'up' ? 'ارتفع' : 'انخفض'} متوسط الحضور اليومي من ${A.within.first} في النصف الأول إلى ${A.within.second} في النصف الثاني.`);
  }
  const top = [...A.programs].sort((a, b) => b.days - a.days || b.beneficiaries - a.beneficiaries)[0];
  if (top) out.push(`برنامج ${top.name} الأكثر تنفيذاً (${count(top.days, 'day')}) ويخدم ${count(top.beneficiaries, 'beneficiary', 'acc')}.`);
  const c = A.comparison;
  if (c) out.push(`واصل ${count(c.retained, 'student')} (${c.retention}%) من مستفيدي الفترة السابقة الحضور${c.newcomers ? `، وانضم ${count(c.newcomers, 'beneficiary')} ${newAdj(c.newcomers)}` : ''}.`);
  if (A.followUp.length) out.push(`${count(A.followUp.length, 'student')} انقطعوا عن الحضور بعد انتظامهم (غابوا ${FOLLOW_UP.missed} أيام عمل متتالية أو أكثر) ويحتاجون متابعة.`);
  if (A.upgrades.length) out.push(`انتقل ${count(A.upgrades.length, 'student')} إلى مستوى أعلى خلال الفترة.`);
  if (A.curriculum.defined && A.curriculum.done) out.push(`نُفّذ ${count(A.curriculum.done, 'activity')} من أنشطة المناهج المعرّفة (${A.curriculum.coverage}% من ${A.curriculum.defined}).`);
  if (A.cadres.length) out.push(`شارك ${count(A.cadres.length, 'cadre')} (قادة المستقبل) في الأنشطة.`);
  const stories = A.stories || [];
  if (stories.length) {
    const progs = [...new Set(stories.map(s => s.program))];
    out.push(`سُجّلت ${count(stories.length, 'story')} في الأداء اليومي ${progs.length > 1 ? `لبرامج ${progs.join(' و')}` : `لبرنامج ${progs[0]}`}.`);
  }
  return out;
}

const EVENT_PROGRAMS = /حفلة|رحلة|معسكر|إجتماع|اجتماع|إفطار/;

/** توصيات مقترحة (قابلة للتعديل قبل الطباعة) */
export function reportRecommendations(A) {
  const k = A.kpis, out = [];
  if (!k.workingDays) return ['انتظام تسجيل الحضور اليومي في النظام حتى تعكس التقارير القادمة أداء البرامج.'];
  // المعوقات التي تكرر ذكرها في الأداء اليومي (يسجلها المدرسون بأنفسهم) أولى بالمعالجة
  (A.issues || []).filter(x => x.count >= 2).slice(0, 2).forEach(x => {
    out.push(`وضع خطة لمعالجة «${x.label}»؛ إذ سُجّل في الأداء اليومي ${count(x.count, 'time', 'acc')}${x.programs.length ? ` (${x.programs.join('، ')})` : ''}.`);
  });
  if (A.followUp.length) out.push(`التواصل مع أسر الطلاب المنقطعين (${count(A.followUp.length, 'student')}) خلال أسبوع لمعرفة أسباب الانقطاع ومعالجتها.`);
  if (k.registered && k.reach < 60) out.push(`مراجعة كشف الطلاب المسجلين (${count(A.absentRegistered.length, 'student')} لم يحضروا خلال الفترة): تحديث حالة من ترك الجمعية ودعوة الباقين للعودة.`);
  const irr = pct(A.segments.irregular.length, k.beneficiaries);
  if (k.beneficiaries && irr >= 40) out.push(`خطة لتحفيز الانتظام (لوحة شرف شهرية وشهادات تقدير للأكثر التزاماً) لخفض نسبة الحضور المتقطع البالغة ${irr}%.`);
  if (A.within && A.within.dir === 'down') out.push('دراسة أسباب تراجع الحضور في النصف الثاني من الفترة ومعالجتها مبكراً.');
  const c = A.comparison;
  if (c && c.beneficiaries.pct != null && c.beneficiaries.pct <= -10) out.push(`تحليل أسباب تراجع عدد المستفيدين بنسبة ${Math.abs(c.beneficiaries.pct)}% مقارنة بالفترة السابقة.`);
  const wds = regularWeekdays(A.weekdays);
  if (wds.length > 1) {
    const sorted = [...wds].sort((a, b) => b.avg - a.avg);
    const hi = sorted[0], lo = sorted[sorted.length - 1];
    if (lo.avg < hi.avg * 0.8) out.push(`تعزيز الحضور يوم ${lo.name} بأنشطة جاذبة، فمتوسطه أقل بنسبة ${Math.round((1 - lo.avg / hi.avg) * 100)}% من يوم ${hi.name}.`);
  }
  const weak = A.programs.filter(p => p.defined > 0 && p.days <= 2 && k.workingDays >= 8 && !EVENT_PROGRAMS.test(p.name)).map(p => p.name);
  if (weak.length) out.push(`تفعيل ${weak.length > 1 ? 'برامج' : 'برنامج'} ${weak.map(n => `«${n}»`).join(' و')} ${weak.length > 1 ? 'التي نُفذت' : 'الذي نُفذ'} بشكل محدود خلال الفترة.`);
  if (A.curriculum.defined && A.curriculum.coverage != null && A.curriculum.coverage < 50) out.push(`رفع نسبة تنفيذ أنشطة المناهج (${A.curriculum.coverage}%)، وتسجيل كل نشاط منفذ في سجل المتابعة أولاً بأول.`);
  if (!A.upgrades.length) out.push('تقييم دوري لمستويات الطلاب وتسجيل الترقيات في النظام لقياس أثر البرامج.');
  if (!A.notes.length) out.push('تدوين الملاحظات الفنية عند تسجيل الأنشطة لتغذية التقارير القادمة.');
  out.push('الاستمرار في توثيق الأنشطة بالصور وإرفاقها بالتقارير الدورية.');
  return out.slice(0, 8);
}

/* ---------------- تقرير برنامج واحد ---------------- */

const recordPrograms = (rec) => (Array.isArray(rec.programs) ? rec.programs : String(rec.programs || '').split(' - ').filter(Boolean));

/**
 * برامج تُعامل في تقرير البرنامج كتقرير واحد: التعليم ومحو الأمية والمنتسوري.
 * السجلات تُنسب لاسم المجموعة (تعليم) فتُجمع أيامها ومستفيدوها وأنشطتها وأداؤها معاً.
 */
export const PROGRAM_GROUPS = [
  { name: 'تعليم', label: 'تعليم (محو الأمية والمنتسوري)', match: (n) => /^تعليم|محو\s*(ال)?أمية|منتسوري|مونتسوري/.test(n) }
];
export function programGroupOf(name) {
  const n = String(name || '').trim();
  const g = PROGRAM_GROUPS.find(x => x.match(n));
  return g ? g.name : n;
}
export const programLabel = (name) => (PROGRAM_GROUPS.find(g => g.name === name) || {}).label || name;

/** سجلات برنامج واحد (أو مجموعته): أيام الحضور التي نُفّذ فيها، والأداء اليومي ومنهجه، منسوبة لاسم المجموعة */
export function programRecords({ attendance = [], performance = [], activities = [] }, program) {
  const inProg = (n) => programGroupOf(n) === program;
  return {
    attendance: (attendance || []).filter(r => r && recordPrograms(r).some(inProg))
      .map(r => Object.assign({}, r, { programs: [...new Set(recordPrograms(r).map(programGroupOf))] })),
    performance: (performance || []).filter(r => r && inProg(r.program))
      .map(r => (r.program === program ? r : Object.assign({}, r, { program, subProgram: r.program }))),
    activities: (activities || []).filter(a => a && inProg(a.program))
      .map(a => (a.program === program ? a : Object.assign({}, a, { program })))
      .concat((activities || []).filter(a => a && !inProg(a.program)))
  };
}

/** البرامج المتاحة للتقرير: المسجلة في الفترة أولاً (الأكثر أياماً)، ثم بقية البرامج المعرّفة */
export function programChoices({ names = [], data = null, performance = [], start = '', end = '' }) {
  // برامج المجموعة الواحدة (تعليم / محو الأمية / منتسوري) خيار واحد بأيامها مجمّعة
  const att = new Map();
  ((data && data.programs) || []).forEach(p => {
    const k = programGroupOf(p.name), cur = att.get(k);
    if (!cur) att.set(k, { name: k, days: p.days, dates: Array.isArray(p.dates) ? [...p.dates] : null });
    else {
      cur.dates = cur.dates && Array.isArray(p.dates) ? [...new Set([...cur.dates, ...p.dates])] : null;
      cur.days = cur.dates ? cur.dates.length : Math.max(cur.days, p.days);
    }
  });
  const perf = new Map();
  perfDatesByProgram(performance, start, end).forEach((set, n) => {
    const k = programGroupOf(n);
    perf.set(k, new Set([...(perf.get(k) || []), ...set]));
  });
  const all = [...new Set([...att.keys(), ...perf.keys(), ...names.map(programGroupOf)].filter(Boolean))];
  const rows = all.map(name => {
    const a = att.get(name), pd = perf.get(name);
    const days = a ? (pd && Array.isArray(a.dates) ? execDays(a.dates, pd) : a.days) : (pd ? pd.size : 0);
    return { name, days, perfOnly: !a && !!pd };
  });
  const active = rows.filter(r => r.days || r.perfOnly).sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, 'ar'));
  const idle = rows.filter(r => !r.days && !r.perfOnly);
  return { active, idle };
}

/**
 * تحليلات تقرير برنامج واحد: مؤشرات التقرير الشامل نفسها محسوبة على سجلات البرنامج وحده،
 * ومعها ما يخص البرنامج: نصيبه من أيام عمل الجمعية ومستفيديها، والمنهج المنفذ والمتبقي، وفريقه.
 * @param {object} p.data     buildDashboard لسجلات البرنامج في الفترة
 * @param {object} p.orgData  buildDashboard للجمعية كلها في الفترة (للنسب)
 * @param {object} [p.prevData] buildDashboard لسجلات البرنامج في الفترة السابقة
 */
export function buildProgramAnalytics({ program, data, orgData = null, prevData = null, prev = null, start, end, activities = [], performance = [], orgPerformance = null, isCadre = () => false }) {
  const perfRecords = (performance || []).filter(r => r && r.program === program);
  const A = buildReportAnalytics({ data, prevData, prev, start, end, activities, performance: perfRecords, isCadre });
  const g = A.perf.find(x => x.program === program) || null;

  // أيام التنفيذ: أيام كشف الحضور مع أيام «الأداء اليومي» للبرنامج
  const perfDates = [...(perfDatesByProgram(perfRecords, start, end).get(program) || [])];
  const execDates = [...new Set([...A.workingDates, ...perfDates])].sort();
  const exec = { days: execDates.length, attendanceDays: A.kpis.workingDays, perfDays: perfDates.length, first: execDates[0] || null, last: execDates[execDates.length - 1] || null };
  // أيام عمل الجمعية بنفس المعنى: أيام الحضور مع أيام الأداء اليومي لكل البرامج
  const orgDates = new Set((orgData && orgData.workingDates) || []);
  perfDatesByProgram(orgPerformance || perfRecords, start, end).forEach(set => set.forEach(d => orgDates.add(d)));
  const orgExecDays = Math.max(orgDates.size, (orgData && orgData.workingDays) || 0, exec.days);

  // الأنشطة المنفذة (مع الأنشطة الحرة غير المعرّفة) وعدد مرات تنفيذ كل منها
  const executedAll = (data.settings || []).filter(s => s.program === program && s.count > 0);
  const executed = executedActivities(data.settings, activities).filter(a => a.program === program);
  const defined = definedActivities(activities, executedActivities(data.settings, activities)).filter(a => a.program === program);
  const done = new Set(executed.map(a => a.keyword));
  const remaining = defined.filter(a => !done.has(a.keyword));

  const orgDays = orgData ? orgExecDays : 0;
  const orgBenef = ((orgData && orgData.students) || []).length;
  const k = A.kpis;
  const team = (data.teachersReport || [])
    .filter(t => t.presentDays > 0 || Object.prototype.hasOwnProperty.call(t.programs || {}, program))
    .map(t => ({ uid: t.uid, name: t.name, days: t.presentDays || 0, share: pct(t.presentDays || 0, k.workingDays) }))
    .sort((a, b) => b.days - a.days || String(a.name).localeCompare(String(b.name), 'ar'));

  return Object.assign(A, {
    program,
    exec,
    org: { workingDays: orgDays, beneficiaries: orgBenef },
    share: { days: pct(exec.days, orgDays), beneficiaries: pct(k.beneficiaries, orgBenef) },
    programPerf: g,
    executed: executedAll,
    remaining,
    curriculum: {
      done: executed.length, defined: defined.length, free: executedAll.length - executed.length,
      coverage: defined.length ? Math.min(100, pct(executed.length, defined.length)) : null
    },
    programTeam: team
  });
}

/** فقرة الملخص التنفيذي لتقرير البرنامج */
export function programSummary(A, org = 'الجمعية') {
  const k = A.kpis, g = A.programPerf, cu = A.curriculum, name = A.program;
  const ex = A.exec || { days: k.workingDays, attendanceDays: k.workingDays };
  if (!ex.days && !g) return `لم تُسجل أي بيانات لبرنامج ${name} خلال الفترة ${A.period.label}.`;
  const ofOrg = A.org.workingDays > ex.days ? ` من أصل ${count(A.org.workingDays, 'workday', 'gen')} في ${org}` : '';
  let s;
  if (k.workingDays) {
    s = `خلال الفترة ${A.period.label} نُفّذ برنامج ${name} على مدار ${count(ex.days, 'day', 'gen')}`;
    if (ex.days > k.workingDays) s += ` (سُجّل كشف الحضور في ${count(k.workingDays, 'day', 'gen')} منها)`;
    s += ofOrg;
    s += `، واستفاد منه ${count(k.beneficiaries, 'student')} بإجمالي ${count(k.attendances, 'time', 'gen')} حضور، وبمتوسط حضور ${k.avgDaily} طالباً في ${ex.days > k.workingDays ? 'يوم الحضور' : 'اليوم'}`;
    if (A.org.beneficiaries && A.share.beneficiaries < 100) s += `، أي ${A.share.beneficiaries}% من مستفيدي الجمعية خلال الفترة`;
    s += '.';
  } else if (ex.days) {
    s = `خلال الفترة ${A.period.label} نُفّذ برنامج ${name} على مدار ${count(ex.days, 'day', 'gen')}${ofOrg} حسب سجلات «الأداء اليومي»`;
    if (g && g.avgKids) s += `، وبلغ عدد الأولاد ${g.maxKids > g.avgKids ? `${g.avgKids} في المتوسط (أعلاه ${g.maxKids})` : g.avgKids}`;
    s += '.';
  } else {
    s = `خلال الفترة ${A.period.label} سُجّل أداء برنامج ${name} في «الأداء اليومي»`;
    if (g.avgKids) s += `، وبلغ عدد الأولاد ${g.maxKids > g.avgKids ? `${g.avgKids} في المتوسط (أعلاه ${g.maxKids})` : g.avgKids}`;
    s += '.';
  }
  if (cu.done) s += ` ونُفّذ ${count(cu.done, 'activity')} من منهج البرنامج${cu.defined ? `، بنسبة ${cu.coverage}% من أنشطته المعرّفة (${cu.defined})` : ''}.`;
  const c = A.comparison;
  if (c) {
    const parts = [];
    if (c.beneficiaries.dir !== 'flat' && c.beneficiaries.pct != null) parts.push(`${changeWord(c.beneficiaries)} عدد المستفيدين بنسبة ${Math.abs(c.beneficiaries.pct)}%`);
    if (c.avgDaily.dir !== 'flat' && c.avgDaily.pct != null) parts.push(`${changeWord(c.avgDaily)} متوسط الحضور اليومي بنسبة ${Math.abs(c.avgDaily.pct)}%`);
    s += parts.length ? ` وبالمقارنة بالفترة السابقة ${parts.join('، و')}.` : ' وجاءت مؤشرات البرنامج مستقرة مقارنة بالفترة السابقة.';
  }
  return s;
}

/** أبرز النتائج في تقرير البرنامج */
export function programInsights(A) {
  const k = A.kpis, out = [], g = A.programPerf, n = k.beneficiaries;
  const ex = A.exec || { days: k.workingDays }, attUnit = ex.days > k.workingDays ? 'أيام الحضور المسجلة للبرنامج' : 'أيام تنفيذ البرنامج';
  if (ex.days && A.org.workingDays) out.push(`نُفّذ البرنامج في ${count(ex.days, 'day', 'gen')} من أصل ${count(A.org.workingDays, 'workday', 'gen')} (${A.share.days}%)${ex.days > k.workingDays && k.workingDays ? `، منها ${count(k.workingDays, 'day', 'gen')} بكشف حضور` : ''}.`);
  if (k.workingDays) {
    if (A.org.beneficiaries && n) out.push(`يخدم البرنامج ${count(n, 'student', 'acc')}، أي ${A.share.beneficiaries}% من مستفيدي الجمعية خلال الفترة، وبمتوسط ${k.avgDays} يوم حضور للطالب.`);
    const seg = A.segments;
    if (n) out.push(`${count(seg.regular.length, 'student')} (${pct(seg.regular.length, n)}%) حضروا نصف ${attUnit} أو أكثر، و${count(seg.irregular.length, 'student')} (${pct(seg.irregular.length, n)}%) حضروا أقل من ربعها.`);
    const wds = regularWeekdays(A.weekdays);
    if (wds.length > 1) {
      const sorted = [...wds].sort((a, b) => b.avg - a.avg);
      const hi = sorted[0], lo = sorted[sorted.length - 1];
      if (hi.avg !== lo.avg) out.push(`يوم ${hi.name} الأعلى حضوراً للبرنامج بمتوسط ${hi.avg} طالباً، ويوم ${lo.name} الأقل بمتوسط ${lo.avg}.`);
    }
    if (A.within && A.within.dir !== 'flat') {
      out.push(`اتجاه الحضور خلال الفترة ${A.within.dir === 'up' ? 'تصاعدي' : 'تنازلي'}: ${A.within.dir === 'up' ? 'ارتفع' : 'انخفض'} متوسط الحضور من ${A.within.first} في النصف الأول إلى ${A.within.second} في النصف الثاني.`);
    }
    const c = A.comparison;
    if (c) out.push(`واصل ${count(c.retained, 'student')} (${c.retention}%) من مستفيدي الفترة السابقة حضور البرنامج${c.newcomers ? `، وانضم ${count(c.newcomers, 'beneficiary')} ${newAdj(c.newcomers)}` : ''}.`);
    if (A.followUp.length) out.push(`${count(A.followUp.length, 'student')} انقطعوا عن البرنامج بعد انتظامهم (غابوا ${FOLLOW_UP.missed} أيام تنفيذ متتالية أو أكثر) ويحتاجون متابعة.`);
  }
  const cu = A.curriculum;
  if (cu.defined) out.push(`نُفّذ ${count(cu.done, 'activity')} من أنشطة منهج البرنامج (${cu.coverage}% من ${cu.defined})${A.remaining.length ? `، ويتبقى ${count(A.remaining.length, 'activity')}` : ''}.`);
  else if (cu.free) out.push(`سُجّل ${count(cu.free, 'activity')} في الأداء اليومي للبرنامج.`);
  if (g && g.avgKids && !k.workingDays) out.push(`بلغ متوسط عدد الأولاد في الأداء اليومي ${count(g.avgKids, 'child')}${g.maxKids > g.avgKids ? ` (أعلاه ${g.maxKids})` : ''}.`);
  if (g && g.methods.length) out.push(`أكثر الأساليب والوسائل استخداماً: ${g.methods.slice(0, 3).map(m => m.label).join('، ')}.`);
  if (A.stories.length) out.push(`سُجّلت ${count(A.stories.length, 'story')} في الأداء اليومي للبرنامج.`);
  if (A.cadres.length) out.push(`شارك ${count(A.cadres.length, 'cadre')} (قادة المستقبل) في البرنامج.`);
  return out;
}

/** توصيات مقترحة لتقرير البرنامج (قابلة للتعديل قبل الطباعة) */
export function programRecommendations(A) {
  const k = A.kpis, out = [], g = A.programPerf, name = A.program;
  const ex = A.exec || { days: k.workingDays };
  if (!ex.days && !g) return [`انتظام تسجيل حضور برنامج ${name} وأدائه اليومي في النظام حتى تعكس التقارير القادمة أداءه.`];
  (A.issues || []).slice(0, 2).forEach(x => {
    out.push(`وضع خطة لمعالجة «${x.label}»؛ إذ سُجّل في الأداء اليومي للبرنامج ${count(x.count, 'time', 'acc')}.`);
  });
  if (A.followUp.length) out.push(`التواصل مع أسر الطلاب المنقطعين عن البرنامج (${count(A.followUp.length, 'student')}) لمعرفة أسباب الانقطاع ومعالجتها.`);
  const irr = pct(A.segments.irregular.length, k.beneficiaries);
  if (k.beneficiaries && irr >= 40) out.push(`تحفيز الانتظام في البرنامج (لوحة شرف وشهادات تقدير للأكثر التزاماً) لخفض نسبة الحضور المتقطع البالغة ${irr}%.`);
  if (A.within && A.within.dir === 'down') out.push('دراسة أسباب تراجع حضور البرنامج في النصف الثاني من الفترة ومعالجتها مبكراً.');
  const c = A.comparison;
  if (c && c.beneficiaries.pct != null && c.beneficiaries.pct <= -10) out.push(`تحليل أسباب تراجع عدد مستفيدي البرنامج بنسبة ${Math.abs(c.beneficiaries.pct)}% مقارنة بالفترة السابقة.`);
  const cu = A.curriculum;
  if (A.remaining.length && cu.coverage != null && cu.coverage < 100) {
    out.push(`جدولة أنشطة المنهج المتبقية (${count(A.remaining.length, 'activity')}) ${cu.coverage < 50 ? `لرفع نسبة التنفيذ البالغة ${cu.coverage}%` : 'لاستكمال المنهج'}${A.remaining[0].keyword ? `، ومنها: ${A.remaining.slice(0, 3).map(a => a.keyword).filter(Boolean).join('، ')}` : ''}.`);
  }
  if (ex.days && A.org.workingDays >= 8 && A.share.days < 25 && !EVENT_PROGRAMS.test(name)) {
    out.push(`زيادة أيام تنفيذ البرنامج؛ إذ نُفّذ في ${count(ex.days, 'day', 'gen')} فقط من ${count(A.org.workingDays, 'workday', 'gen')}.`);
  }
  if (ex.days > k.workingDays && k.workingDays) out.push(`تسجيل كشف الحضور في كل أيام البرنامج؛ إذ سُجّل في ${count(k.workingDays, 'day', 'gen')} فقط من ${count(ex.days, 'day', 'gen')} نُفّذ فيها.`);
  const wds = regularWeekdays(A.weekdays);
  if (wds.length > 1) {
    const sorted = [...wds].sort((a, b) => b.avg - a.avg);
    const hi = sorted[0], lo = sorted[sorted.length - 1];
    if (lo.avg < hi.avg * 0.8) out.push(`تعزيز حضور البرنامج يوم ${lo.name} بأنشطة جاذبة، فمتوسطه أقل بنسبة ${Math.round((1 - lo.avg / hi.avg) * 100)}% من يوم ${hi.name}.`);
  }
  if (!A.stories.length) out.push('توثيق قصص نجاح الطلاب في الأداء اليومي للبرنامج لإبراز أثره.');
  if (!g || !g.methods.length) out.push('تسجيل الأساليب والوسائل المستخدمة في الأداء اليومي للبرنامج.');
  out.push('الاستمرار في توثيق أنشطة البرنامج بالصور وإرفاقها بالتقارير الدورية.');
  return out.slice(0, 8);
}
