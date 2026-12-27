/**
 * تسجيل حضور المدرسين بالموقع (بديل البصمة): حسابات بحتة بلا Firebase.
 * المسافة بنفس المعادلة التقريبية التي تتحقق بها قواعد الأمان على الخادم
 * (دقيقة لمسافات مئات الأمتار)، حتى لا يختلف قرار التطبيق عن قرار الخادم.
 */

export const M_PER_DEG = 111320;
export const DEFAULT_RADIUS = 150;
export const MIN_RADIUS = 30;
export const MAX_RADIUS = 2000;

export const STATUS_LABELS = { Approved: 'مسجل', Pending: 'بانتظار المدير', Rejected: 'مرفوض' };

export const cosLat = (lat) => Math.cos((Number(lat) * Math.PI) / 180);

/** المسافة بالمتر بين نقطتين {lat, lng} */
export function distanceMeters(a, b) {
  const dy = (a.lat - b.lat) * M_PER_DEG;
  const dx = (a.lng - b.lng) * M_PER_DEG * cosLat(b.lat);
  return Math.sqrt(dx * dx + dy * dy);
}

/** هل مكان العمل مضبوط بقيم صحيحة؟ */
export function validWorkplace(w) {
  return !!w && Number.isFinite(w.lat) && Number.isFinite(w.lng) && Math.abs(w.lat) <= 90 && Math.abs(w.lng) <= 180
    && Number.isFinite(w.radius) && w.radius >= MIN_RADIUS && w.radius <= MAX_RADIUS;
}

/** بيانات مكان العمل كما تُحفظ (مع cosLat الذي تحتاجه قواعد الأمان) */
export function workplaceData({ lat, lng, radius, name = '' }) {
  const w = { lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6), radius: Math.round(+radius || DEFAULT_RADIUS), name: String(name || '').trim() };
  w.cosLat = cosLat(w.lat);
  return w;
}

/** قرار الموقع: داخل نطاق العمل أم خارجه، والمسافة */
export function locate(pos, w) {
  if (!validWorkplace(w) || !pos || !Number.isFinite(pos.lat) || !Number.isFinite(pos.lng)) return { known: false, inside: false, distance: null };
  const distance = Math.round(distanceMeters(pos, w));
  // هامش متر واحد للتقريب حتى لا يرفض الخادم ما قبله التطبيق
  return { known: true, inside: distance <= w.radius - 1, distance };
}

/** قراءة إحداثيات من نص: "30.0444, 31.2357" أو رابط خرائط جوجل */
export function parseLatLng(text) {
  const s = String(text || '');
  const m = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) || s.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
    || s.match(/(-?\d{1,2}\.\d+)\s*[,،\s]\s*(-?\d{1,3}\.\d+)/);
  if (!m) return null;
  const lat = +m[1], lng = +m[2];
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export const checkinId = (uid, date) => `${uid}_${date}`;

export const mapLink = (lat, lng) => `https://www.google.com/maps?q=${lat},${lng}`;

/** وصف المسافة: «120 م» أو «2.4 كم» */
export function distanceText(m) {
  if (m == null || !Number.isFinite(m)) return 'غير معروف';
  return m < 1000 ? `${Math.round(m)} م` : `${(m / 1000).toFixed(1)} كم`;
}

/** أيام الحضور المعتمدة بالموقع لكل مستخدم: Map(uid → Set(dates)) */
export function approvedDatesByUser(checkins = [], start, end) {
  const out = new Map();
  checkins.forEach(c => {
    if (!c || c.status !== 'Approved' || !c.uid || !c.date) return;
    if ((start && c.date < start) || (end && c.date > end)) return;
    if (!out.has(c.uid)) out.set(c.uid, new Set());
    out.get(c.uid).add(c.date);
  });
  return out;
}

/** ترتيب السجلات: المعلق أولاً ثم الأحدث */
export function sortCheckins(list = []) {
  return [...list].sort((a, b) => (a.status !== 'Pending') - (b.status !== 'Pending')
    || String(b.date).localeCompare(String(a.date)) || String(b.time || '').localeCompare(String(a.time || '')));
}

/* ================= نظام العمل: الجدول والتقويم والغياب والتأخير ================= */

/** أيام العمل الطبيعية للجمعية: السبت إلى الثلاثاء (getUTCDay: السبت 6، الأحد 0، الاثنين 1، الثلاثاء 2) */
export const WORK_WEEKDAYS = [6, 0, 1, 2];
/** كل أيام الأسبوع بترتيب العرض (من السبت)؛ يمكن أن يعمل المدرس أي يوم */
export const ALL_WEEKDAYS = [6, 0, 1, 2, 3, 4, 5];
export const WEEKDAY_NAMES = { 6: 'السبت', 0: 'الأحد', 1: 'الاثنين', 2: 'الثلاثاء', 3: 'الأربعاء', 4: 'الخميس', 5: 'الجمعة' };
export const DEFAULT_SHIFTS = { morning: { start: '09:00', end: '14:00' }, evening: { start: '15:00', end: '20:00' } };
export const SHIFT_LABELS = { morning: 'صباحي', evening: 'مسائي' };

export const weekday = (date) => new Date(date + 'T00:00:00Z').getUTCDay();

export function addDays(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dateRange(from, to) {
  const out = [];
  for (let d = from; d <= to && out.length < 1200; d = addDays(d, 1)) out.push(d);
  return out;
}

/** أيام جدول المدرس السارية في تاريخ: آخر جدول يبدأ في هذا التاريخ أو قبله، أو null */
export function scheduleOn(schedules, date) {
  let best = null;
  (schedules || []).forEach(s => { if (s && Array.isArray(s.days) && s.from <= date && (!best || s.from >= best.from)) best = s; });
  return best ? best.days : null;
}

/** إضافة جدول جديد يسري من تاريخ (ويحل محل جدول بنفس التاريخ) */
export function withSchedule(schedules, from, days) {
  return (schedules || []).filter(s => s.from !== from).concat([{ from, days: [...new Set(days)].sort() }]).sort((a, b) => (a.from < b.from ? -1 : 1));
}

export const scheduleText = (days) => (days && days.length ? ALL_WEEKDAYS.filter(d => days.includes(d)).map(d => WEEKDAY_NAMES[d]).join('، ') : 'غير محدد');

/** تقويم الجمعية في يوم: عطلة؟ ومن المطلوب في يوم إضافي؟ */
export function calendarOn(calendar, date) {
  const rows = (calendar || []).filter(c => c.date === date);
  return {
    holiday: rows.find(c => c.type === 'holiday') || null,
    extra: rows.filter(c => c.type === 'extra')
  };
}
const requiredInExtra = (extra, uid) => extra.some(c => !Array.isArray(c.audience) || !c.audience.length || c.audience.includes('all') || c.audience.includes(uid));

/** الفترة (صباحي / مسائي) لوقت حضور، ودقائق التأخير عن بدايتها */
const mins = (t) => { const m = String(t || '').match(/^(\d{1,2}):(\d{2})/); return m ? +m[1] * 60 + +m[2] : null; };
export function shiftOf(time, shifts = DEFAULT_SHIFTS) {
  const t = mins(time);
  const ev = mins((shifts.evening || DEFAULT_SHIFTS.evening).start);
  const mEnd = mins((shifts.morning || DEFAULT_SHIFTS.morning).end);
  if (t == null) return 'morning';
  // بعد نهاية الصباحي أو قرب بداية المسائي يُحسب على المسائي
  return t >= Math.min(ev, mEnd ?? ev) ? 'evening' : 'morning';
}
export function lateMinutes(time, shifts = DEFAULT_SHIFTS) {
  const t = mins(time);
  if (t == null) return 0;
  const s = shifts[shiftOf(time, shifts)] || DEFAULT_SHIFTS[shiftOf(time, shifts)];
  return Math.max(0, t - mins(s.start));
}

/**
 * أيام مدرس من بدء الحضور بالموقع:
 * المطلوب = أيام جدوله + الأيام الإضافية المطلوب فيها − العطلات (بدون جدول: أيام عمل الجمعية fallbackDays).
 * الحالة: حضور (معتمد) / إجازة / معلّق / غياب، والحضور في غير المطلوب «يوم إضافي» يعوّض غياباً بالترتيب،
 * وما زاد عن الغياب «حضور زائد» يظهر للإدارة. اليوم الحالي لا يُحسب غياباً قبل انتهائه.
 */
export function teacherWorkDays({ uid, schedules, from, to, today, approved = new Set(), pending = new Set(), leaves = new Map(), calendar = [], fallbackDays = new Set() }) {
  const log = [];
  if (!from || !to || from > to) return { log, present: 0, absent: 0, extra: 0, compensated: 0, surplus: 0, pending: 0, required: 0 };
  for (const date of dateRange(from, to)) {
    const cal = calendarOn(calendar, date);
    const sched = scheduleOn(schedules, date);
    const required = !cal.holiday && (sched ? sched.includes(weekday(date)) : fallbackDays.has(date)) || (!cal.holiday && requiredInExtra(cal.extra, uid));
    const why = cal.extra.length && requiredInExtra(cal.extra, uid) ? cal.extra.map(c => c.title).filter(Boolean).join('، ') : '';
    if (approved.has(date)) log.push({ date, status: required ? 'present' : 'extra', note: why });
    else if (!required) { if (leaves.has(date) && !cal.holiday) log.push({ date, status: 'leave', type: leaves.get(date) }); }
    else if (leaves.has(date)) log.push({ date, status: 'leave', type: leaves.get(date), note: why });
    else if (pending.has(date)) log.push({ date, status: 'pending', note: why });
    else if (date < today) log.push({ date, status: 'absent', note: why });
  }
  // تعويض الغياب بأيام الحضور الإضافية بالترتيب
  const absents = log.filter(r => r.status === 'absent');
  const extras = log.filter(r => r.status === 'extra');
  absents.slice(0, extras.length).forEach((a, i) => { a.compensatedBy = extras[i].date; extras[i].compensates = a.date; });
  const compensated = Math.min(absents.length, extras.length);
  return {
    log,
    present: log.filter(r => r.status === 'present' || r.status === 'extra').length,
    absent: absents.length - compensated,
    extra: extras.length,
    compensated,
    surplus: Math.max(0, extras.length - absents.length),
    pending: log.filter(r => r.status === 'pending').length,
    required: log.filter(r => r.status !== 'extra').length
  };
}

/* ---------------- العمل بدون إنترنت ---------------- */

/** أيام مسموح بعدها رفع تسجيل حُفظ على الهاتف بدون إنترنت (نفس قواعد الأمان) */
export const OFFLINE_DAYS = 3;

/** التسجيل بدون إنترنت مفعّل افتراضياً، ويغلقه المدير من الإعدادات ← نظام العمل */
export const offlineEnabled = (w) => !!w && w.offlineCheckin !== false;

const millis = (t) => (t == null ? null : typeof t === 'number' ? t : typeof t.toMillis === 'function' ? t.toMillis() : t.seconds != null ? t.seconds * 1000 : null);

/**
 * تسجيل حُفظ على الهاتف ثم رُفع متأخراً: الفرق بين وقت الجهاز ووقت وصوله للخادم.
 * يرجع وقت الرفع (ms) إذا تأخر أكثر من 10 دقائق، وإلا null.
 */
export function uploadedLate(r) {
  const dev = millis(r && r.deviceAt), at = millis(r && r.createdAt);
  return dev != null && at != null && at - dev > 10 * 60000 ? at : null;
}

/**
 * مدرسون اختيروا منفذين في كشف حضور أُخذ بدون إنترنت (unverifiedUids)
 * ولا يوجد لهم حضور معتمد بالبصمة في نفس اليوم.
 * status: none (لم يسجل) | Pending (طلب معلّق) | Rejected (مرفوض)
 */
export function unverifiedTeachers(attendance, checkins, users = []) {
  const byId = new Map((checkins || []).map(c => [`${c.uid}_${c.date}`, c]));
  const names = new Map((users || []).map(u => [u.uid, u.name]));
  const seen = new Set(), out = [];
  (attendance || []).forEach(a => {
    (a.unverifiedUids || []).forEach(uid => {
      const key = `${uid}_${a.date}`;
      if (seen.has(key)) return;
      const c = byId.get(key);
      if (c && c.status === 'Approved') return;
      seen.add(key);
      const i = (a.teacherUids || []).indexOf(uid);
      out.push({ uid, date: a.date, name: names.get(uid) || (a.teacherNames || [])[i] || '', by: a.createdByName || '', status: c ? c.status : 'none' });
    });
  });
  return out.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : String(x.name).localeCompare(String(y.name), 'ar')));
}
