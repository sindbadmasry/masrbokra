/* =========================================================
   منطق "الخادم" داخل التطبيق
   كل الحسابات التي كانت في Google Apps Script تتم هنا على الجهاز،
   من البيانات المحفوظة محلياً في Firestore، لذلك تعمل بدون إنترنت.
   دوال خالصة (بدون اتصال أو واجهة) لتسهيل اختبارها.
   ========================================================= */
import { approvedDatesByUser, teacherWorkDays, lateMinutes, shiftOf, scheduleOn, DEFAULT_SHIFTS } from './checkinlogic.js';

/** أنواع الإجازات التي تُخصم من الرصيد السنوي */
export const DEDUCTIBLE_LEAVES = ['اعتيادي', 'عارضة'];
export const DEFAULT_ANNUAL_BALANCE = 21;

export function inRange(date, start, end) {
  if (!date) return false;
  return (!start || date >= start) && (!end || date <= end);
}

export function isCadre(s) {
  if (typeof s.isCadre === 'boolean') return s.isCadre;
  if (s.type) return String(s.type).includes('كادر');
  return Boolean((s.name && s.name.includes('كادر')) || (s.shift && String(s.shift).includes('كادر')));
}

/** تحويل نص الأكواد (مسافات/فواصل/أسطر) إلى قائمة أكواد فريدة */
export function parseIds(text) {
  return [...new Set(String(text || '').split(/[\s,،]+/).map(s => s.trim()).filter(Boolean))];
}

/** أسماء المدرسين في السجل (يدعم الصيغة الجديدة والقديمة) */
function recordTeachers(rec) {
  const names = Array.isArray(rec.teacherNames) ? rec.teacherNames : String(rec.teachers || '').split(' - ').filter(Boolean);
  const uids = Array.isArray(rec.teacherUids) ? rec.teacherUids : [];
  return { names, uids };
}

function recordPrograms(rec) {
  return Array.isArray(rec.programs) ? rec.programs : String(rec.programs || '').split(' - ').filter(Boolean);
}

/**
 * بناء بيانات لوحة التحكم (نفس الشكل الذي كان يرجعه getDashboard من السكربت).
 * @param {object} p
 * @param {Array} p.students    كل الطلاب المسجلين
 * @param {Array} p.users       المستخدمون (مدرسون ومديرون)
 * @param {Array} p.attendance  سجلات الحضور داخل الفترة
 * @param {Array} p.performance سجلات الأداء داخل الفترة
 * @param {Array} p.leaves      الإجازات (كلها للمدير، أو إجازات المدرس فقط)
 * @param {Array} p.activities  قائمة الأنشطة المعرّفة
 * @param {string} p.start, p.end  الفترة YYYY-MM-DD
 * @param {object} p.me         المستخدم الحالي { uid, name, role }
 * @param {string} p.today      تاريخ اليوم YYYY-MM-DD (لحساب الرصيد السنوي)
 */
export function buildDashboard(p) {
  const { start, end, me } = p;
  const today = p.today || new Date().toISOString().slice(0, 10);
  const year = today.slice(0, 4);
  const users = (p.users || []).filter(u => u.active !== false);
  const attendance = (p.attendance || []).filter(r => inRange(r.date, start, end));
  const performance = (p.performance || []).filter(r => inRange(r.date, start, end));
  const leaves = p.leaves || [];
  // الحضور بالموقع (بديل البصمة) المعتمد يُحسب يوم حضور للمدرس
  const checkinDays = approvedDatesByUser(p.checkins || [], start, end);
  // من بدء الحضور بالموقع (تاريخ تحديد مكان العمل) يُعتد بحضور المدرس من «سجّل حضوري» وحده
  // (من الداخل أو بموافقة الإدارة)، وقبله من كشوف حضور الطلاب كما كان.
  const checkinStart = p.checkinStart || null;
  const byCheckin = (d) => !!checkinStart && d >= checkinStart;

  /* ---------- الطلاب ---------- */
  const studentMap = new Map((p.students || []).map(s => [String(s.id), s]));
  const stats = new Map();
  const workingDays = new Set();
  const programDays = new Map();

  for (const rec of attendance) {
    workingDays.add(rec.date);
    const progs = recordPrograms(rec);
    progs.forEach(pr => {
      if (!programDays.has(pr)) programDays.set(pr, new Set());
      programDays.get(pr).add(rec.date);
    });
    const ids = Array.isArray(rec.studentIds) ? rec.studentIds : parseIds(rec.ids);
    for (const rawId of ids) {
      const id = String(rawId);
      if (!stats.has(id)) stats.set(id, { dates: new Set(), lectures: 0, programs: [] });
      const st = stats.get(id);
      st.dates.add(rec.date);
      st.lectures += Math.max(1, progs.length);
      st.programs.push(...progs);
    }
  }

  const students = [...stats.entries()].map(([id, st]) => {
    const base = studentMap.get(id) || { id, name: `طالب غير مسجل #${id}`, unregistered: true };
    const dates = [...st.dates].sort();
    return Object.assign({}, base, {
      id: base.id ?? id,
      days: st.dates.size,
      lectures: st.lectures,
      programs: st.programs,
      dates,
      lastDate: dates[dates.length - 1] || null
    });
  }).sort((a, b) => b.days - a.days || String(a.name).localeCompare(String(b.name), 'ar'));

  const allStudents = (p.students || []).filter(s => s.active !== false);

  /* ---------- البرامج ---------- */
  const programs = [...programDays.entries()].map(([name, days]) => ({ name, days: days.size, dates: [...days].sort() }))
    .sort((a, b) => b.days - a.days);

  /* ---------- الإجازات ---------- */
  const approvedInRange = leaves.filter(l => l.status === 'Approved' && inRange(l.date, start, end));
  const pendingLeaves = leaves.filter(l => l.status === 'Pending').sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const decided = leaves.filter(l => l.status !== 'Pending').sort((a, b) => String(b.date).localeCompare(String(a.date)));

  /* ---------- المدرسين ---------- */
  // أيام العمل للمدرسين: أيام الحضور بالجمعية، ومن بدء الحضور بالموقع أيضاً أي يوم سجّل فيه مدرس حضوره
  const teacherDays = new Set(workingDays);
  checkinDays.forEach(dates => dates.forEach(d => { if (byCheckin(d)) teacherDays.add(d); }));
  const teachersReport = users.map(u => {
    const matches = (rec) => {
      const t = recordTeachers(rec);
      return (u.uid && t.uids.includes(u.uid)) || t.names.includes(u.name);
    };
    const present = new Set();
    const progCount = {};
    attendance.filter(matches).forEach(rec => {
      if (!byCheckin(rec.date)) present.add(rec.date);
      recordPrograms(rec).forEach(pr => { progCount[pr] = (progCount[pr] || 0) + 1; });
    });
    (checkinDays.get(u.uid) || []).forEach(d => present.add(d));
    performance.filter(r => (u.uid && r.teacherUid === u.uid) || r.teacher === u.name)
      .forEach(r => { progCount[r.program] = progCount[r.program] || 0; });

    const mine = (l) => (u.uid && l.teacherUid === u.uid) || l.teacher === u.name;
    const myApproved = approvedInRange.filter(mine);
    const leaveDates = [...new Set(myApproved.map(l => l.date))].sort();
    const leaveTypes = new Map();
    myApproved.forEach(l => { if (!leaveTypes.has(l.date)) leaveTypes.set(l.date, l.type || ''); });

    // قبل بدء الحضور بالموقع: أيام عمل الجمعية من كشوف الحضور (الطريقة السابقة)
    const oldDays = [...teacherDays].filter(d => !byCheckin(d));
    const oldLog = [...new Set([...oldDays, ...leaveDates.filter(d => !byCheckin(d)), ...[...present].filter(d => !byCheckin(d))])].sort().map(date => (
      present.has(date) ? { date, status: 'present' }
        : leaveTypes.has(date) ? { date, status: 'leave', type: leaveTypes.get(date) }
          : { date, status: 'absent' }));

    // من بدء الحضور بالموقع: من جدول المدرس وتقويم الجمعية (مع التعويض والحضور الزائد)
    let work = { log: [], absent: 0, extra: 0, compensated: 0, surplus: 0, pending: 0 };
    if (checkinStart && (!end || end >= checkinStart)) {
      const mineCi = (p.checkins || []).filter(c => c.uid === u.uid);
      const from = start && start > checkinStart ? start : checkinStart;
      const to = end || today;
      work = teacherWorkDays({
        uid: u.uid, schedules: u.workSchedule, from, to: to > today ? today : to, today,
        approved: checkinDays.get(u.uid) || new Set(),
        pending: new Set(mineCi.filter(c => c.status === 'Pending').map(c => c.date)),
        leaves: new Map([...leaveTypes].filter(([d]) => byCheckin(d))),
        calendar: p.calendar || [],
        fallbackDays: new Set([...teacherDays].filter(byCheckin))
      });
    }
    const dayLog = oldLog.concat(work.log);
    // الغياب المحسوب = الغياب الذي لم يعوّضه حضور في يوم إضافي
    const absentDates = dayLog.filter(r => r.status === 'absent' && !r.compensatedBy).map(r => r.date);
    const absentDays = absentDates.length;
    const presentDates = dayLog.filter(r => r.status === 'present' || r.status === 'extra').map(r => r.date);

    // تقرير التأخير (بلا خصم): وقت «سجّل حضوري» مقارنة ببداية الفترة صباحي / مسائي
    const shifts = p.shifts || DEFAULT_SHIFTS;
    const lateness = (p.checkins || []).filter(c => c.uid === u.uid && c.status === 'Approved' && c.time && inRange(c.date, start, end))
      .map(c => ({ date: c.date, time: c.time, shift: shiftOf(c.time, shifts), minutes: lateMinutes(c.time, shifts), inside: !!c.inside }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));

    const usedThisYear = leaves.filter(l => mine(l) && l.status === 'Approved' && String(l.date).startsWith(year) && DEDUCTIBLE_LEAVES.includes(l.type)).length;
    const annual = Number.isFinite(+u.annualBalance) && u.annualBalance !== '' && u.annualBalance != null ? +u.annualBalance : DEFAULT_ANNUAL_BALANCE;

    return {
      uid: u.uid, username: u.username, name: u.name, role: u.role, photo: u.photo,
      presentDays: presentDates.length,
      absentDays,
      extraDays: work.extra, compensatedDays: work.compensated, surplusDays: work.surplus, pendingDays: work.pending,
      schedule: checkinStart ? scheduleOn(u.workSchedule, today < checkinStart ? checkinStart : today) : null,
      lateness,
      leaveDays: leaveDates.length,
      leaveDates,
      presentDates,
      absentDates,
      dayLog,
      balance: annual - usedThisYear,
      programs: progCount
    };
  }).filter(t => t.role !== 'Admin' || t.presentDays > 0 || t.uid === (me && me.uid));

  /* ---------- الأنشطة (settings) ---------- */
  const counts = new Map();
  // الأنشطة فقط (الأساليب والإنجازات والمعوقات اختيارات من نوع آخر في نفس المجموعة)
  (p.activities || []).filter(a => !a.kind || a.kind === 'activity').forEach(a => {
    const key = `${a.program}|${a.level || ''}|${a.keyword}`;
    if (!counts.has(key)) counts.set(key, { program: a.program, keyword: a.keyword, level: a.level || '', count: 0 });
  });
  for (const r of performance) {
    const items = Array.isArray(r.items) ? r.items : (r.keywords || []).map(k => ({ keyword: k, level: '' }));
    for (const it of items) {
      if (!it || !it.keyword) continue;
      const known = [...counts.values()].find(c => c.program === r.program && c.keyword === it.keyword && (!it.level || c.level === it.level));
      const key = known ? `${known.program}|${known.level}|${known.keyword}` : `${r.program}|${it.level || ''}|${it.keyword}`;
      if (!counts.has(key)) counts.set(key, { program: r.program, keyword: it.keyword, level: it.level || '', count: 0 });
      counts.get(key).count++;
    }
  }
  const settings = [...counts.values()];

  const notes = performance.map(r => r.notes).filter(n => n && String(n).trim());

  return {
    users,
    students,
    allStudents,
    programs,
    teachersReport,
    settings,
    pendingLeaves,
    allLeaves: decided,
    myLeaves: leaves.filter(l => me && ((me.uid && l.teacherUid === me.uid) || l.teacher === me.name)),
    pendingLeavesCount: pendingLeaves.length,
    notes,
    workingDays: workingDays.size,
    workingDates: [...workingDays].sort()
  };
}

/** تحويل صفوف CSV إلى طلاب (يقبل عناوين عربية أو إنجليزية) */
const STUDENT_HEADERS = {
  id: ['id', 'code', 'الكود', 'كود', 'رقم'],
  name: ['name', 'الاسم', 'اسم الطالب'],
  shift: ['shift', 'الفترة'],
  type: ['type', 'التصنيف', 'النوع'],
  guardianName: ['guardian', 'guardianname', 'ولي الأمر', 'اسم ولي الأمر'],
  parentPhone: ['phone', 'parentphone', 'الهاتف', 'التليفون', 'رقم الهاتف', 'هاتف ولي الأمر'],
  currentLevel: ['level', 'currentlevel', 'المستوى']
};

export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(v => String(v).trim() !== ''));
}

export function studentsFromCSV(text) {
  const rows = parseCSV(text);
  if (rows.length < 2) return { students: [], errors: ['الملف فارغ أو بدون صف عناوين'] };
  const header = rows[0].map(h => String(h).trim().toLowerCase());
  const col = {};
  for (const [field, names] of Object.entries(STUDENT_HEADERS)) {
    col[field] = header.findIndex(h => names.includes(h));
  }
  if (col.id < 0 || col.name < 0) return { students: [], errors: ['يجب أن يحتوي الملف على عمودي "الكود" و "الاسم"'] };
  const errors = [], seen = new Set(), students = [];
  rows.slice(1).forEach((r, i) => {
    const get = (f) => col[f] >= 0 ? String(r[col[f]] ?? '').trim() : '';
    const id = get('id'), name = get('name');
    if (!id || !name) { errors.push(`السطر ${i + 2}: الكود أو الاسم فارغ`); return; }
    if (/[\/\s]/.test(id)) { errors.push(`السطر ${i + 2}: الكود "${id}" يحتوي على مسافة أو /`); return; }
    if (seen.has(id)) { errors.push(`السطر ${i + 2}: الكود ${id} مكرر`); return; }
    seen.add(id);
    const s = { id, name };
    ['shift', 'type', 'guardianName', 'parentPhone', 'currentLevel'].forEach(f => { const v = get(f); if (v) s[f] = v; });
    students.push(s);
  });
  return { students, errors };
}

/* ---------- النقل من النظام القديم (Google Sheets) ---------- */

/** كلمة مرور مؤقتة: 8 أرقام عشوائية */
export function tempPassword(rand = (n) => crypto.getRandomValues(new Uint32Array(n))) {
  return Array.from(rand(8), x => x % 10).join('');
}

/**
 * ربط سجلات ملف النقل بحسابات Firebase.
 * يكمل teacherUid / teacherUids / createdBy من اسم المستخدم أو الاسم الظاهر.
 * @param {object} collections  مجموعات ملف النقل
 * @param {Array}  users        كل المستخدمين بعد إنشاء الحسابات الناقصة ({uid, username, name})
 * @param {object} me           المدير الذي ينفذ النقل
 * @returns {{collections: object, unlinked: string[]}}
 */
export function linkLegacyImport(collections, users, me) {
  const byKey = new Map();
  users.forEach(u => {
    if (u.username) byKey.set(String(u.username).toLowerCase(), u);
    if (u.name && !byKey.has(u.name)) byKey.set(u.name, u);
  });
  const find = (username, name) => (username && byKey.get(String(username).toLowerCase())) || (name && byKey.get(name)) || null;
  const unlinked = new Set();
  const out = {};
  for (const [col, rows] of Object.entries(collections || {})) {
    if (col === 'users') continue;
    out[col] = (rows || []).map(src => {
      const r = Object.assign({}, src);
      if (col === 'attendance') {
        const ts = (r.teacherNames || []).map(n => { const u = find(null, n); if (!u) unlinked.add(n); return u; });
        r.teacherNames = (r.teacherNames || []).map((n, i) => ts[i] ? ts[i].name : n);
        r.teacherUids = ts.filter(Boolean).map(u => u.uid);
        r.createdBy = r.createdBy || me.uid;
        r.createdByName = r.createdByName || me.name;
      } else if (col === 'performance' || col === 'leaves') {
        const u = find(r.teacherUsername, r.teacher);
        if (u) { r.teacherUid = u.uid; r.teacher = u.name; } else { unlinked.add(r.teacher); r.teacherUid = r.teacherUid || ''; }
        r.createdBy = r.createdBy || (col === 'performance' && u ? u.uid : me.uid);
      } else if (col === 'activities') {
        r.createdBy = r.createdBy || me.uid;
      }
      delete r.teacherUsername;
      return r;
    });
  }
  return { collections: out, unlinked: [...unlinked].filter(Boolean) };
}
