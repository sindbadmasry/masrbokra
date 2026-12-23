/* =========================================================
   منطق «اختيارات الأداء اليومي» (بدون واجهة — قابل للاختبار)
   الاختيارات محفوظة في مجموعة activities نفسها:
   { program, kind, level, keyword, order, hidden, source }
   kind غير موجود في السجلات القديمة = نشاط، و program فارغ = عام لكل البرامج.
   ========================================================= */
import { KINDS, libraryItems } from './perflibrary.js';

export const KIND_IDS = KINDS.map(k => k.id);
export const kindOf = (c) => (c && KIND_IDS.includes(c.kind) ? c.kind : 'activity');
export const kindInfo = (id) => KINDS.find(k => k.id === id) || KINDS[0];
export const isActivity = (c) => kindOf(c) === 'activity';
export const GENERAL_LEVEL = 'عام';

/** تطبيع النص العربي للمقارنة: الهمزات والياء والتاء المربوطة والتشكيل وعلامات الترقيم والمسافات */
export function normText(s) {
  return String(s ?? '')
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[«»"'()[\]،,.:؛;–—\-_/\\]/g, ' ')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

/** مفتاح الاختيار: النوع + البرنامج + الاسم (بغض النظر عن المجموعة حتى لا يتكرر نفس الاختيار) */
export const choiceKey = (c) => `${kindOf(c)}|${(c && c.program) || ''}|${normText(c && c.keyword)}`;

export const orderOf = (c) => (c && typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : Infinity);
const createdOf = (c) => {
  const t = c && c.createdAt;
  if (t && typeof t.seconds === 'number') return t.seconds;
  if (typeof t === 'number') return t;
  return Infinity;
};
const levelOf = (c) => String((c && c.level) || '').trim() || GENERAL_LEVEL;

/** الترتيب: الخاص بالبرنامج قبل العام، ثم رقم الترتيب، ثم الأقدم، ثم أبجدياً */
export function sortChoices(list) {
  return [...(list || [])].sort((a, b) =>
    ((a.program ? 0 : 1) - (b.program ? 0 : 1))
    || (orderOf(a) - orderOf(b))
    || (createdOf(a) - createdOf(b))
    || String(a.keyword || '').localeCompare(String(b.keyword || ''), 'ar'));
}

/** اختيارات نوع معيّن لبرنامج: الخاصة به ثم العامة لكل البرامج */
export function choicesFor(all, kind, program, { includeHidden = false, general = true } = {}) {
  return sortChoices((all || []).filter(c => c && c.keyword && kindOf(c) === kind
    && ((c.program || '') === (program || '') || (general && !c.program))
    && (includeHidden || !c.hidden)));
}

/** تجميع قائمة مرتبة حسب المجموعة (المستوى/الوحدة) مع الحفاظ على ترتيب الظهور */
export function groupChoices(list) {
  const groups = new Map();
  (list || []).forEach(c => {
    const g = levelOf(c);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  });
  return [...groups.entries()].map(([level, items]) => ({ level, items }));
}

/** أسماء المجموعات الموجودة لنوع وبرنامج (للاقتراح عند الإضافة) */
export function groupNames(all, kind, program) {
  return groupChoices(choicesFor(all, kind, program, { includeHidden: true, general: false })).map(g => g.level);
}

/** البرامج التي لها اختيارات من نوع معين */
export function programsWith(all, kind) {
  const set = new Set();
  (all || []).forEach(c => { if (c && c.keyword && kindOf(c) === kind && c.program) set.add(c.program); });
  return [...set];
}

/** رقم ترتيب لاختيار جديد: آخر مجموعته، أو آخر القائمة إذا كانت مجموعة جديدة */
export function nextOrder(all, kind, program, level) {
  const scope = (all || []).filter(c => kindOf(c) === kind && (c.program || '') === (program || ''));
  const inGroup = scope.filter(c => levelOf(c) === (String(level || '').trim() || GENERAL_LEVEL)).map(orderOf).filter(Number.isFinite);
  if (inGroup.length) return Math.max(...inGroup) + 1;
  const any = scope.map(orderOf).filter(Number.isFinite);
  return (any.length ? Math.max(...any) : 0) + 10;
}

/**
 * نقل اختيار لأعلى (-1) أو لأسفل (+1) داخل مجموعته المرتبة.
 * يعيد التحديثات المطلوبة [{ id, order }]: تبديل رقمين إن أمكن، وإلا إعادة ترقيم المجموعة.
 */
export function moveOps(sortedGroup, id, dir, scope = []) {
  const i = sortedGroup.findIndex(c => c._id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= sortedGroup.length) return [];
  const a = sortedGroup[i], b = sortedGroup[j];
  const oa = orderOf(a), ob = orderOf(b);
  if (Number.isFinite(oa) && Number.isFinite(ob) && oa !== ob) return [{ id: a._id, order: ob }, { id: b._id, order: oa }];
  const list = [...sortedGroup];
  [list[i], list[j]] = [list[j], list[i]];
  const finite = sortedGroup.map(orderOf).filter(Number.isFinite);
  const base = finite.length ? Math.min(...finite) : Math.max(0, ...scope.map(orderOf).filter(Number.isFinite)) + 10;
  return list.map((c, k) => ({ id: c._id, order: base + k })).filter((u, k) => orderOf(list[k]) !== u.order);
}

/* ---------------- مكتبة التقارير ---------------- */

/**
 * خطة الاستيراد من المكتبة لكل قسم (نوع + برنامج):
 * add = الاختيارات غير الموجودة، reorder = موجودة بنفس مجموعتها بلا ترتيب فتأخذ ترتيب المكتبة.
 */
export function librarySections(existing = []) {
  const have = new Map();
  existing.forEach(c => { if (c && c.keyword) { const k = choiceKey(c); if (!have.has(k)) have.set(k, c); } });
  const sections = new Map();
  libraryItems().forEach(it => {
    const id = `${it.kind}|${it.program}`;
    if (!sections.has(id)) sections.set(id, { id, kind: it.kind, program: it.program, source: it.source, total: 0, groups: new Set(), add: [], reorder: [] });
    const s = sections.get(id);
    s.total++;
    s.groups.add(it.level);
    const found = have.get(choiceKey(it));
    if (!found) s.add.push(it);
    else if (found._id && !Number.isFinite(orderOf(found)) && normText(levelOf(found)) === normText(it.level)) s.reorder.push({ id: found._id, order: it.order });
  });
  return [...sections.values()].map(s => Object.assign(s, { groups: [...s.groups] }));
}

/** عدد ما ينقص من المكتبة إجمالاً */
export function libraryMissing(existing = []) {
  return librarySections(existing).reduce((n, s) => n + s.add.length, 0);
}

/* ---------------- سجلات الأداء ---------------- */

const strList = (v) => (Array.isArray(v) ? v.map(x => String(x ?? '').trim()).filter(Boolean) : []);

/** سجل أداء بصيغة موحدة (السجلات القديمة فيها items أو keywords فقط) */
export function normalizeRecord(r = {}) {
  const items = Array.isArray(r.items)
    ? r.items.filter(i => i && i.keyword).map(i => ({ keyword: String(i.keyword), level: String(i.level || '') }))
    : strList(r.keywords).map(k => ({ keyword: k, level: '' }));
  const kids = Number(r.kids);
  return {
    date: r.date || '', program: r.program || '', session: r.session || '',
    items,
    methods: strList(r.methods), outcomes: strList(r.outcomes), issues: strList(r.issues),
    stories: (Array.isArray(r.stories) ? r.stories : []).filter(s => s && (s.name || s.studentId)).map(s => ({
      studentId: String(s.studentId || ''), name: String(s.name || ''), progress: String(s.progress || ''), text: String(s.text || '')
    })),
    kids: Number.isFinite(kids) && kids > 0 ? Math.round(kids) : null,
    achievements: String(r.achievements || '').trim(),
    notes: String(r.notes || '').trim(),
    teacher: r.teacher || '', teacherUid: r.teacherUid || ''
  };
}

const ranked = (m) => [...m.entries()]
  .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ar'))
  .map(([label, count]) => ({ label, count }));

/**
 * تجميع سجلات الأداء لكل برنامج: الجلسات وأيامها، متوسط عدد الأولاد، الأنشطة والأساليب
 * والإنجازات والمعوقات بعدد مرات ذكرها، وقصص النجاح والإنجازات المكتوبة والتوصيات.
 */
export function aggregatePerformance(records = []) {
  const map = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  records.forEach(raw => {
    const r = normalizeRecord(raw);
    if (!r.program) return;
    if (!map.has(r.program)) {
      map.set(r.program, { program: r.program, sessions: 0, dates: new Set(), kidsSum: 0, kidsN: 0, kidsMax: 0,
        activities: new Map(), levels: new Map(), methods: new Map(), outcomes: new Map(), issues: new Map(),
        stories: [], achievements: [], notes: [], teachers: new Set(), sessionsBy: new Map() });
    }
    const g = map.get(r.program);
    g.sessions++;
    if (r.date) g.dates.add(r.date);
    if (r.session) bump(g.sessionsBy, r.session);
    if (r.kids) { g.kidsSum += r.kids; g.kidsN++; g.kidsMax = Math.max(g.kidsMax, r.kids); }
    r.items.forEach(i => { bump(g.activities, i.keyword); if (i.level) bump(g.levels, i.level); });
    r.methods.forEach(x => bump(g.methods, x));
    r.outcomes.forEach(x => bump(g.outcomes, x));
    r.issues.forEach(x => bump(g.issues, x));
    r.stories.forEach(s => g.stories.push(Object.assign({ date: r.date }, s)));
    if (r.achievements) g.achievements.push({ date: r.date, text: r.achievements });
    if (r.notes) g.notes.push({ date: r.date, text: r.notes });
    if (r.teacher) g.teachers.add(r.teacher);
  });
  const byDate = (a, b) => String(a.date).localeCompare(String(b.date));
  return [...map.values()].map(g => ({
    program: g.program,
    sessions: g.sessions,
    days: g.dates.size,
    kidsSessions: g.kidsN,
    avgKids: g.kidsN ? Math.round(g.kidsSum / g.kidsN) : null,
    maxKids: g.kidsMax || null,
    sessionsBy: ranked(g.sessionsBy),
    activities: ranked(g.activities),
    levels: ranked(g.levels),
    methods: ranked(g.methods),
    outcomes: ranked(g.outcomes),
    issues: ranked(g.issues),
    stories: g.stories.sort(byDate),
    achievements: g.achievements.sort(byDate),
    notes: g.notes.sort(byDate),
    teachers: [...g.teachers]
  })).sort((a, b) => b.sessions - a.sessions || a.program.localeCompare(b.program, 'ar'));
}

/** المعوقات عبر كل البرامج: عدد مرات الذكر والبرامج التي ذكرتها (للتوصيات) */
export function issuesOverall(records = []) {
  const map = new Map();
  records.forEach(raw => {
    const r = normalizeRecord(raw);
    r.issues.forEach(x => {
      if (!map.has(x)) map.set(x, { label: x, count: 0, programs: new Set() });
      const g = map.get(x);
      g.count++;
      if (r.program) g.programs.add(r.program);
    });
  });
  return [...map.values()].map(g => Object.assign(g, { programs: [...g.programs] }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ar'));
}

/** عدد مرات استخدام كل اختيار في السجلات (للإدارة): مفتاح البرنامج، ومفتاح «*» لكل البرامج */
export function usageCounts(records = []) {
  const m = new Map();
  const bump = (kind, program, kw) => {
    const n = normText(kw);
    if (!n) return;
    [`${kind}|${program}|${n}`, `${kind}|*|${n}`].forEach(k => m.set(k, (m.get(k) || 0) + 1));
  };
  records.forEach(raw => {
    const r = normalizeRecord(raw);
    r.items.forEach(i => bump('activity', r.program, i.keyword));
    r.methods.forEach(x => bump('method', r.program, x));
    r.outcomes.forEach(x => bump('outcome', r.program, x));
    r.issues.forEach(x => bump('issue', r.program, x));
    r.stories.forEach(s => bump('progress', r.program, s.progress));
  });
  return m;
}

export function usageOf(counts, c) {
  return counts.get(`${kindOf(c)}|${c.program ? c.program : '*'}|${normText(c.keyword)}`) || 0;
}

/** عدد الأولاد الحاضرين في برنامج يوم معين من كشوف الحضور */
export function attendanceCount(records = [], date, program) {
  const ids = new Set();
  records.forEach(r => {
    if (r && r.date === date && Array.isArray(r.programs) && r.programs.includes(program)) (r.studentIds || []).forEach(id => ids.add(String(id)));
  });
  return ids.size;
}

/** نص قائمة مختصرة: «أ (3)، ب (2) و 4 أخرى» */
export function rankedText(list, { max = 6, counts = true, maxChars = 0 } = {}) {
  const clip = (t) => (maxChars && t.length > maxChars * 0.6 ? t.slice(0, Math.round(maxChars * 0.6)).replace(/\s+\S*$/, '') + '…' : t);
  const shown = [];
  let len = 0;
  for (const x of list.slice(0, max)) {
    const t = clip(counts && x.count > 1 ? `${x.label} (${x.count})` : x.label);
    // حد أقصى لطول النص (لخلايا الجداول): عنصر واحد على الأقل
    if (maxChars && shown.length && len + t.length > maxChars) break;
    shown.push(t);
    len += t.length + 2;
  }
  const rest = list.length - shown.length;
  return shown.join('، ') + (rest > 0 ? ` و${rest} أخرى` : '');
}

const INTRO_LEVEL = /^(تمهيد|عام)?$/;
const addUnique = (arr, items) => items.forEach(x => { if (x && !arr.includes(x)) arr.push(x); });

/**
 * صفوف «تقرير برنامج / مشروع» (على نمط تقرير مشروع بروك) من سجلات الأداء لبرنامج واحد:
 * صف لكل درس فيه أول تاريخ تنفيذ صباحي ومسائي، وعدد الأولاد (أعلى عدد في كل فترة مجموعاً)،
 * والإنجازات (المختارة والمكتوبة) والأساليب، مقسمة حسب المستوى / الوحدة.
 * الدروس التمهيدية والعامة في قسم بلا عنوان. choices (اختياري): لترتيب الدروس بترتيب قائمة الاختيارات.
 */
export function lessonSections(records = [], program, choices = []) {
  const rank = new Map();
  sortChoices(choices.filter(c => isActivity(c) && c.program === program))
    .forEach((c, i) => { const k = normText(c.keyword); if (!rank.has(k)) rank.set(k, i); });
  const recs = records.map(normalizeRecord).filter(r => r.program === program && r.items.length)
    .sort((a, b) => a.date.localeCompare(b.date));
  const sections = new Map();
  let seq = 0;
  for (const r of recs) {
    const pm = /مسائ/.test(r.session);
    for (const it of r.items) {
      const level = it.level.trim();
      const title = INTRO_LEVEL.test(level) ? '' : level;
      if (!sections.has(title)) sections.set(title, { title, rows: new Map() });
      const rows = sections.get(title).rows;
      const key = normText(it.keyword);
      if (!rows.has(key)) {
        rows.set(key, { lesson: it.keyword, am: '', pm: '', kidsAm: 0, kidsPm: 0, outcomes: [], texts: [], methods: [],
          seq: seq++, rank: rank.has(key) ? rank.get(key) : Infinity });
      }
      const row = rows.get(key);
      if (!row[pm ? 'pm' : 'am']) row[pm ? 'pm' : 'am'] = r.date;
      if (r.kids) row[pm ? 'kidsPm' : 'kidsAm'] = Math.max(row[pm ? 'kidsPm' : 'kidsAm'], r.kids);
      addUnique(row.outcomes, r.outcomes);
      addUnique(row.texts, [r.achievements]);
      addUnique(row.methods, r.methods);
    }
  }
  const byRank = (a, b) => (a.rank - b.rank) || (a.seq - b.seq);
  return [...sections.values()].map(sec => {
    const rows = [...sec.rows.values()].sort(byRank);
    return { title: sec.title, first: rows[0], rows };
  }).sort((a, b) => (a.title === '' ? -1 : 0) - (b.title === '' ? -1 : 0) || byRank(a.first, b.first))
    .map(sec => ({
      title: sec.title,
      rows: sec.rows.map(x => ({
        lesson: x.lesson, am: x.am, pm: x.pm,
        count: x.kidsAm + x.kidsPm ? String(x.kidsAm + x.kidsPm) : '',
        achievements: [x.outcomes.join('، '), ...x.texts].filter(Boolean).join('. '),
        activity: x.methods.join('، ')
      }))
    }));
}

