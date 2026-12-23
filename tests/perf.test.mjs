import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, LIBRARY, libraryItems } from '../js/perflibrary.js';
import {
  kindOf, normText, choiceKey, sortChoices, choicesFor, groupChoices, groupNames, nextOrder, moveOps,
  librarySections, libraryMissing, normalizeRecord, aggregatePerformance, issuesOverall, usageCounts, usageOf,
  attendanceCount, rankedText, programsWith
} from '../js/perflogic.js';

const PROGRAMS = ['تعليم', 'كمبيوتر', 'رياضة', 'فن', 'صحة', 'تدريب', 'بروك', 'رحلة', 'حفلة', 'نشاط', 'معسكر', 'إجتماع'];

test('المكتبة: كل البرامج والأنواع، بلا تكرار، وبترتيب متزايد', () => {
  const items = libraryItems();
  assert.ok(items.length > 300, `عدد الاختيارات ${items.length}`);
  // كل برامج التطبيق لها أنشطة في المكتبة، ومعها منتسوري
  const progs = new Set(items.filter(i => i.kind === 'activity').map(i => i.program));
  PROGRAMS.forEach(p => assert.ok(progs.has(p), `البرنامج ${p} بلا أنشطة`));
  assert.ok(progs.has('تعليم (منتسوري)'));
  // كل نوع موجود، والأنواع غير الأنشطة فيها قسم عام
  KINDS.forEach(k => assert.ok(items.some(i => i.kind === k.id), k.id));
  ['method', 'outcome', 'issue', 'progress'].forEach(k => assert.ok(items.some(i => i.kind === k && i.program === ''), k));
  // لا تكرار داخل نفس النوع والبرنامج (بعد التطبيع)
  const keys = new Set();
  items.forEach(i => { const k = choiceKey(i); assert.ok(!keys.has(k), 'مكرر: ' + k); keys.add(k); });
  // الترتيب متزايد داخل كل قسم، ولا نصوص فارغة أو طويلة جداً
  const last = new Map();
  items.forEach(i => {
    const s = `${i.kind}|${i.program}`;
    assert.ok(i.order > (last.get(s) || 0));
    last.set(s, i.order);
    assert.ok(i.keyword.trim() && i.keyword.length <= 70, i.keyword);
    assert.ok(i.level.trim());
  });
  // وحدات بروك ودروسها بالترتيب كما في التقرير
  const brooke = items.filter(i => i.program === 'بروك' && i.kind === 'activity');
  assert.deepEqual([...new Set(brooke.map(i => i.level))], ['تمهيد', 'الوحدة الأولى: العيش بدون جوع أو عطش', 'الوحدة الثانية: العيش بدون ألم', 'الوحدة الثالثة: العيش بدون مرض']);
  assert.equal(brooke.find(i => i.keyword.includes('التيتانوس')).level, 'الوحدة الثالثة: العيش بدون مرض');
  // فقرات المعسكر
  assert.ok(items.some(i => i.program === 'معسكر' && i.keyword === 'السمر'));
  assert.ok(LIBRARY.every(b => Object.keys(b.groups).length > 0));
});

test('المكتبة لا تذكر أشخاصاً (طالب أو مدرس أو مدرب بالاسم)', () => {
  // التقارير الأصلية فيها أسماء أولاد ومدرسين؛ المكتبة تحتفظ بالأنشطة فقط.
  // عبارات مثل «بواسطة الطالب ...» أو «أ/ ...» تدل على اسم شخص
  const person = /(^|[\s(،])(بواسطة|بقيادة|الطالب|الطالبة|الطفل|الطفلة|الأستاذ|الاستاذ|الأستاذة|الاستاذة|أستاذ|استاذ|مستر|ميس|كابتن|المدرب|المدربة|أ\/|م\/|د\/)(?=[\s:،)]|$)/;
  const offenders = libraryItems().filter(i => person.test(`${i.level} ${i.keyword}`)).map(i => i.keyword);
  assert.deepEqual(offenders, []);
});

test('تطبيع النص ومفتاح الاختيار', () => {
  assert.equal(normText('  حفر علي   الزجاج '), normText('حفر على الزجاج'));
  assert.equal(normText('إملاء «حر»'), normText('املاء حر'));
  assert.equal(normText('القراءة'), normText('القراءه'));
  assert.equal(kindOf({}), 'activity');
  assert.equal(kindOf({ kind: 'method' }), 'method');
  assert.equal(kindOf({ kind: 'غريب' }), 'activity');
  assert.equal(choiceKey({ program: 'فن', keyword: 'حفر علي الزجاج' }), choiceKey({ kind: 'activity', program: 'فن', keyword: 'حفر على الزجاج', level: 'أخرى' }));
  assert.notEqual(choiceKey({ program: 'فن', keyword: 'رسم' }), choiceKey({ program: 'تعليم', keyword: 'رسم' }));
});

test('الترتيب والتجميع: الخاص قبل العام، والقديم بلا ترتيب في آخر مجموعته', () => {
  const all = [
    { _id: 'a', program: 'تعليم', level: 'المستوى الأول', keyword: 'قديم بلا ترتيب' },
    { _id: 'b', program: 'تعليم', level: 'المستوى الأول', keyword: 'الحروف', order: 20 },
    { _id: 'c', program: 'تعليم', level: 'المستوى الثاني', keyword: 'الجمل', order: 30 },
    { _id: 'd', program: 'تعليم', level: 'المستوى الأول', keyword: 'الاسم', order: 10 },
    { _id: 'e', program: 'تعليم', level: '', keyword: 'نشاط حر' },
    { _id: 'f', program: 'تعليم', level: 'المستوى الأول', keyword: 'مخفي', order: 15, hidden: true },
    { _id: 'g', program: 'فن', level: 'رسم', keyword: 'رسم حر', order: 10 },
    { _id: 'h', kind: 'method', program: '', level: 'عرض', keyword: 'عرض صور', order: 10 },
    { _id: 'i', kind: 'method', program: 'تعليم', level: 'خاص', keyword: 'كروت', order: 50 }
  ];
  const acts = choicesFor(all, 'activity', 'تعليم');
  assert.deepEqual(acts.map(c => c._id), ['d', 'b', 'c', 'a', 'e']);
  const groups = groupChoices(acts);
  assert.deepEqual(groups.map(g => g.level), ['المستوى الأول', 'المستوى الثاني', 'عام']);
  assert.deepEqual(groups[0].items.map(c => c._id), ['d', 'b', 'a']);
  assert.ok(choicesFor(all, 'activity', 'تعليم', { includeHidden: true }).some(c => c._id === 'f'));
  // الأساليب: الخاصة بالبرنامج أولاً ثم العامة
  assert.deepEqual(choicesFor(all, 'method', 'تعليم').map(c => c._id), ['i', 'h']);
  assert.deepEqual(choicesFor(all, 'method', 'فن').map(c => c._id), ['h']);
  assert.deepEqual(groupNames(all, 'activity', 'تعليم'), ['المستوى الأول', 'المستوى الثاني', 'عام']);
  assert.deepEqual(programsWith(all, 'activity').sort(), ['تعليم', 'فن']);
  assert.deepEqual(sortChoices([{ keyword: 'ب' }, { keyword: 'أ' }]).map(c => c.keyword), ['أ', 'ب']);
});

test('ترتيب الإضافة والنقل لأعلى ولأسفل', () => {
  const all = [
    { _id: 'd', program: 'تعليم', level: 'أ', keyword: '1', order: 10 },
    { _id: 'b', program: 'تعليم', level: 'أ', keyword: '2', order: 20 },
    { _id: 'a', program: 'تعليم', level: 'أ', keyword: '3' },
    { _id: 'c', program: 'تعليم', level: 'ب', keyword: '4', order: 30 }
  ];
  assert.equal(nextOrder(all, 'activity', 'تعليم', 'أ'), 21);
  assert.equal(nextOrder(all, 'activity', 'تعليم', 'جديدة'), 40);
  assert.equal(nextOrder(all, 'method', '', 'عرض'), 10);
  const group = groupChoices(choicesFor(all, 'activity', 'تعليم'))[0].items;
  // تبديل رقمين
  assert.deepEqual(moveOps(group, 'b', -1), [{ id: 'b', order: 10 }, { id: 'd', order: 20 }]);
  // عنصر بلا ترتيب: إعادة ترقيم المجموعة
  assert.deepEqual(moveOps(group, 'a', -1), [{ id: 'd', order: 10 }, { id: 'a', order: 11 }, { id: 'b', order: 12 }].filter(u => u.id !== 'd'));
  // خارج الحدود
  assert.deepEqual(moveOps(group, 'd', -1), []);
  assert.deepEqual(moveOps(group, 'a', 1), []);
});

test('خطة الاستيراد من المكتبة: لا تكرار، وترتيب الموجود في نفس مجموعته', () => {
  const total = libraryItems().length;
  assert.equal(libraryMissing([]), total);
  const existing = [
    { _id: 'x1', program: 'كمبيوتر', level: 'أساسيات (IT)', keyword: 'التعامل مع نظام التشغيل' },
    { _id: 'x2', program: 'فن', level: 'عام', keyword: 'حفر علي الزجاج' },
    { _id: 'x3', program: 'تعليم', level: 'المستوى الأول (تأسيس)', keyword: 'تمييز الحروف الهجائية', order: 5 },
    { _id: 'x4', kind: 'method', program: '', level: 'أي', keyword: 'عرض صور' }
  ];
  const sections = librarySections(existing);
  assert.equal(libraryMissing(existing), total - 4);
  const comp = sections.find(s => s.id === 'activity|كمبيوتر');
  assert.ok(!comp.add.some(i => i.keyword === 'التعامل مع نظام التشغيل'));
  assert.deepEqual(comp.reorder, [{ id: 'x1', order: 80 }]);
  const art = sections.find(s => s.id === 'activity|فن');
  assert.ok(!art.add.some(i => normText(i.keyword) === normText('حفر على الزجاج')));
  assert.deepEqual(art.reorder, []); // في مجموعة أخرى: لا نغير ترتيبه
  assert.deepEqual(sections.find(s => s.id === 'activity|تعليم').reorder, []); // له ترتيب بالفعل
  assert.ok(sections.find(s => s.id === 'method|').groups.includes('العرض والمشاهدة'));
});

test('توحيد سجل الأداء القديم والجديد', () => {
  const old = normalizeRecord({ date: '2026-03-01', program: 'تعليم', keywords: ['قراءة', ''], notes: ' ملاحظة ' });
  assert.deepEqual(old.items, [{ keyword: 'قراءة', level: '' }]);
  assert.equal(old.notes, 'ملاحظة');
  assert.deepEqual(old.methods, []);
  assert.equal(old.kids, null);
  const r = normalizeRecord({ date: '2026-06-14', program: 'بروك', items: [{ keyword: 'درس 1', level: 'الوحدة الأولى' }, null],
    kids: '28', methods: ['عرض صور', ' '], stories: [{ studentId: 7, name: 'طالب', progress: 'أتقن مهارة جديدة' }, { text: 'بلا اسم' }], session: 'صباحي' });
  assert.equal(r.kids, 28);
  assert.deepEqual(r.methods, ['عرض صور']);
  assert.equal(r.stories.length, 1);
  assert.equal(r.stories[0].studentId, '7');
  assert.equal(normalizeRecord({ kids: -3 }).kids, null);
});

test('تجميع الأداء لكل برنامج والمعوقات والاستخدام', () => {
  const recs = [
    { date: '2026-06-14', program: 'بروك', session: 'صباحي', kids: 28, items: [{ keyword: 'درس 1', level: 'الوحدة الأولى' }], methods: ['عرض صور', 'حوار ومناقشة'], outcomes: ['تفاعل الأولاد بحماس'], issues: ['عدم وجود شاشة عرض'], achievements: 'عرف الأولاد أنواع الطعام', teacher: 'أ' },
    { date: '2026-06-15', program: 'بروك', session: 'مسائي', kids: 26, items: [{ keyword: 'درس 1', level: 'الوحدة الأولى' }], methods: ['عرض صور'], stories: [{ studentId: '9', name: 'طالب', progress: 'أتقن مهارة جديدة' }], teacher: 'ب' },
    { date: '2026-06-16', program: 'رياضة', items: [{ keyword: 'دورة كرة قدم داخلية' }], issues: ['عدم وجود شاشة عرض', 'عدد اللقاءات غير كافٍ'], notes: 'زيادة أيام التدريب' },
    { date: '2026-06-16', program: '', items: [{ keyword: 'بلا برنامج' }] }
  ];
  const agg = aggregatePerformance(recs);
  assert.deepEqual(agg.map(g => g.program), ['بروك', 'رياضة']);
  const b = agg[0];
  assert.equal(b.sessions, 2);
  assert.equal(b.days, 2);
  assert.equal(b.avgKids, 27);
  assert.equal(b.maxKids, 28);
  assert.deepEqual(b.methods, [{ label: 'عرض صور', count: 2 }, { label: 'حوار ومناقشة', count: 1 }]);
  assert.deepEqual(b.activities, [{ label: 'درس 1', count: 2 }]);
  assert.deepEqual(b.levels, [{ label: 'الوحدة الأولى', count: 2 }]);
  assert.equal(b.stories[0].date, '2026-06-15');
  assert.deepEqual(b.teachers.sort(), ['أ', 'ب']);
  assert.deepEqual(b.sessionsBy.map(x => x.label).sort(), ['صباحي', 'مسائي']);
  assert.equal(agg[1].avgKids, null);
  assert.equal(agg[1].notes[0].text, 'زيادة أيام التدريب');

  const issues = issuesOverall(recs);
  assert.deepEqual(issues[0], { label: 'عدم وجود شاشة عرض', count: 2, programs: ['بروك', 'رياضة'] });

  const use = usageCounts(recs);
  assert.equal(usageOf(use, { program: 'بروك', keyword: 'درس 1' }), 2);
  assert.equal(usageOf(use, { kind: 'method', program: '', keyword: 'عرض صور' }), 2);
  assert.equal(usageOf(use, { kind: 'issue', program: '', keyword: 'عدم وجود شاشه عرض' }), 2);
  assert.equal(usageOf(use, { kind: 'progress', program: '', keyword: 'أتقن مهارة جديدة' }), 1);
  assert.equal(usageOf(use, { program: 'فن', keyword: 'درس 1' }), 0);
});

test('عدد الأولاد من كشف الحضور ونص القوائم', () => {
  const att = [
    { date: '2026-06-14', programs: ['بروك', 'تعليم'], studentIds: ['1', '2', 3] },
    { date: '2026-06-14', programs: ['بروك'], studentIds: ['3', '4'] },
    { date: '2026-06-15', programs: ['بروك'], studentIds: ['5'] }
  ];
  assert.equal(attendanceCount(att, '2026-06-14', 'بروك'), 4);
  assert.equal(attendanceCount(att, '2026-06-14', 'فن'), 0);
  assert.equal(rankedText([{ label: 'أ', count: 3 }, { label: 'ب', count: 1 }]), 'أ (3)، ب');
  assert.equal(rankedText([{ label: 'أ', count: 1 }, { label: 'ب', count: 1 }, { label: 'ج', count: 1 }], { max: 2 }), 'أ، ب و1 أخرى');
});

test('تقرير البرنامج من الأداء اليومي: درس لكل صف مقسمة حسب الوحدة', async () => {
  const { lessonSections } = await import('../js/perflogic.js');
  const U1 = 'الوحدة الأولى: العيش بدون جوع أو عطش';
  const choices = [
    { program: 'بروك', level: 'تمهيد', keyword: 'التعريف بجمعية بروك', order: 10 },
    { program: 'بروك', level: U1, keyword: 'درس 1: أهمية الماء', order: 40 },
    { program: 'بروك', level: U1, keyword: 'درس 2: العناية بالأسنان', order: 50 },
    { program: 'بروك', kind: 'method', keyword: 'عرض صور' }
  ];
  const recs = [
    { date: '2026-06-20', program: 'بروك', session: 'مسائي', kids: 12, items: [{ keyword: 'درس 2: العناية بالأسنان', level: U1 }], methods: ['مسرح عرائس'] },
    { date: '2026-06-10', program: 'بروك', session: 'صباحي', kids: 14, items: [{ keyword: 'درس 1: أهمية الماء', level: U1 }], methods: ['عرض صور', 'حوار'], outcomes: ['فهم أغلب الأولاد الدرس'], achievements: 'رسم الأولاد وعاء ماء' },
    { date: '2026-06-11', program: 'بروك', session: 'مسائي', kids: 11, items: [{ keyword: 'درس 1: أهمية الماء', level: U1 }], methods: ['عرض صور'] },
    { date: '2026-06-12', program: 'بروك', session: 'صباحي', kids: 9, items: [{ keyword: 'درس 1: أهمية الماء', level: U1 }] },  // تكرار صباحي: يبقى أول تاريخ وأعلى عدد
    { date: '2026-06-01', program: 'بروك', items: [{ keyword: 'التعريف بجمعية بروك', level: 'تمهيد' }, { keyword: 'نشاط حر', level: '' }] },
    { date: '2026-06-02', program: 'تعليم', items: [{ keyword: 'المد بالألف', level: 'المستوى الأول' }] }
  ];
  const secs = lessonSections(recs, 'بروك', choices);
  assert.deepEqual(secs.map(s => s.title), ['', U1]);
  assert.deepEqual(secs[0].rows.map(r => r.lesson), ['التعريف بجمعية بروك', 'نشاط حر']);
  assert.equal(secs[0].rows[0].am, '2026-06-01');      // بلا فترة ← صباحي
  assert.equal(secs[0].rows[0].count, '');
  const [d1, d2] = secs[1].rows;
  assert.deepEqual([d1.lesson, d2.lesson], ['درس 1: أهمية الماء', 'درس 2: العناية بالأسنان']);  // بترتيب الاختيارات لا التنفيذ
  assert.equal(d1.am, '2026-06-10');
  assert.equal(d1.pm, '2026-06-11');
  assert.equal(d1.count, '25');                          // 14 صباحاً + 11 مساءً
  assert.equal(d1.activity, 'عرض صور، حوار');
  assert.equal(d1.achievements, 'فهم أغلب الأولاد الدرس. رسم الأولاد وعاء ماء');
  assert.equal(d2.am, '');
  assert.equal(d2.pm, '2026-06-20');
  assert.deepEqual(lessonSections(recs, 'كمبيوتر'), []);
  // نص القوائم بحد أقصى للطول (خلايا الجداول): يُقص العنصر الطويل ويُذكر عدد الباقي
  const { rankedText } = await import('../js/perflogic.js');
  const long = [{ label: 'كلمة '.repeat(40).trim(), count: 1 }, { label: 'قصير', count: 1 }, { label: 'آخر', count: 1 }, { label: 'رابع طويل نوعاً ما هنا', count: 1 }];
  const t = rankedText(long, { counts: false, maxChars: 60 });
  assert.ok(t.length <= 80 && t.includes('…') && t.endsWith('أخرى'), t);
  // بدون قائمة اختيارات: بترتيب التنفيذ
  assert.deepEqual(lessonSections(recs, 'بروك')[1].rows.map(r => r.lesson), ['درس 1: أهمية الماء', 'درس 2: العناية بالأسنان']);
});
