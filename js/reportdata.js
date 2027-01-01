/* =========================================================
   بيانات التقرير الفني في Excel: تصدير، تعديل، ثم استيراد (دوال خالصة مغطاة بالاختبارات)
   - كل سجل سطر، ومعه «بصمة» شكله وقت التصدير في عمود مخفي.
   - ما لم يتغير في الملف لا يُكتب. وما غيّره شخص آخر في البرنامج بعد التصدير يُعرض كتعارض ولا يُستبدل.
   - السطر الناقص من الملف لا يُحذف من البرنامج. الحذف صريح: «نعم» في عمود «حذف».
   ========================================================= */
import { zip, xml, colLetter, styleRegistry } from './ooxml.js';
import { parseIds, isCadre } from './logic.js';
import { KINDS } from './perflibrary.js';
import { cellDate } from './finance/importer.js';
import { norm } from './finance/ledger.js';

const S = (v) => String(v ?? '').replace(/\r\n?/g, '\n').trim();
const lines = (v) => S(v).split('\n').map(x => x.trim()).filter(Boolean);
const list = (v) => Array.isArray(v) ? v.map(S).filter(Boolean) : S(v) ? S(v).split(' - ').map(S).filter(Boolean) : [];
const byCode = (a, b) => (Number(a) - Number(b)) || String(a).localeCompare(String(b));
const YES = 'نعم', NO = 'لا';
const LEAVE_STATUS = { Approved: 'مقبول', Pending: 'قيد المراجعة', Rejected: 'مرفوض' };
const LEAVE_TYPES = ['اعتيادي', 'عارضة', 'مأمورية', 'مرضي', 'بدون أجر'];
const phone = (s) => S(s.parentPhone || s.phone);
/** الأنشطة: سطر لكل نشاط، والمستوى بين قوسين مربعين في أوله */
const itemsText = (r) => (Array.isArray(r.items) ? r.items : list(r.keywords).map(keyword => ({ keyword }))).filter(i => i && i.keyword).map(i => (i.level ? `[${S(i.level)}] ` : '') + S(i.keyword)).join('\n');
const parseItems = (v) => lines(v).map(l => { const m = l.match(/^\[([^\]]*)\]\s*(.+)$/); return m ? { keyword: m[2].trim(), level: m[1].trim() } : { keyword: l, level: '' }; });

const need = (v, label) => { if (!S(v)) throw new Error(`${label} فارغ`); return S(v); };
const day = (v) => { const d = cellDate(v); if (!d.date) throw new Error(d.warn === 'بلا تاريخ' ? 'التاريخ فارغ' : d.warn); return d.date; };
const oneOf = (v, allowed, label) => { const x = allowed.find(a => norm(a) === norm(v)); if (x === undefined) throw new Error(`${label} «${S(v)}» غير معروف`); return x; };
const int = (v, label) => { if (S(v) === '') return null; const n = Number(norm(v)); if (!Number.isInteger(n) || n < 0) throw new Error(`${label} يجب أن يكون عدداً صحيحاً`); return n; };
const teacher = (v, L) => { const t = L.users.filter(u => norm(u.name) === norm(v)); if (!t.length) throw new Error(`المدرس «${S(v)}» غير موجود في المستخدمين`); if (t.length > 1) throw new Error(`الاسم «${S(v)}» لأكثر من مستخدم`); return t[0]; };
const program = (v, L) => oneOf(need(v, 'البرنامج'), L.programs, 'البرنامج');

/**
 * تعريف كل ورقة. الأعمدة: key, label, width, type (date|text|int), choices, get(سجل) ← نص الخلية
 * read(قيمة، مراجع) ← حقول السجل التي يكتبها هذا العمود (ويرمي خطأً مفهوماً)
 */
export const SHEETS = [
  {
    key: 'students', name: 'الطلاب', one: 'طالب', idLabel: 'الكود', idWidth: 10, ownId: true, hint: 'كشف أسماء الأولاد. لإضافة طالب اكتب كوداً جديداً. لإيقاف طالب اكتب «لا» في عمود نشط.',
    cols: [
      { key: 'name', label: 'الاسم', width: 30, get: r => S(r.name), read: v => ({ name: need(v, 'الاسم') }) },
      { key: 'shift', label: 'الفترة', width: 11, choices: ['صباحي', 'مسائي', 'كادر'], get: r => S(r.shift), read: v => ({ shift: S(v) ? oneOf(v, ['صباحي', 'مسائي', 'كادر'], 'الفترة') : '' }) },
      { key: 'type', label: 'التصنيف', width: 11, choices: ['طالب', 'كادر'], get: r => isCadre(r) ? 'كادر' : 'طالب', read: v => ({ type: S(v) ? oneOf(v, ['طالب', 'كادر'], 'التصنيف') : 'طالب' }) },
      { key: 'guardianName', label: 'ولي الأمر', width: 24, get: r => S(r.guardianName), read: v => ({ guardianName: S(v) }) },
      { key: 'parentPhone', label: 'هاتف ولي الأمر', width: 16, type: 'text', get: phone, read: v => ({ parentPhone: S(v) }) },
      { key: 'currentLevel', label: 'المستوى السابق', width: 18, get: r => S(r.currentLevel), read: v => ({ currentLevel: S(v) }) },
      { key: 'newLevel', label: 'المستوى الجديد', width: 18, get: r => S(r.newLevel), read: v => ({ newLevel: S(v) }) },
      { key: 'active', label: 'نشط', width: 8, choices: [YES, NO], get: r => r.active === false ? NO : YES, read: v => ({ active: !S(v) || oneOf(v, [YES, NO], 'نشط') === YES }) }
    ]
  },
  {
    key: 'attendance', name: 'الحضور', one: 'كشف حضور', hint: 'كل سطر كشف حضور واحد. أكواد الطلاب بينها مسافة، والبرامج والمدرسون كل واحد في سطر داخل الخلية (Alt+Enter).',
    cols: [
      { key: 'date', label: 'التاريخ', width: 13, type: 'date', get: r => S(r.date), read: v => ({ date: day(v) }) },
      { key: 'programs', label: 'البرامج', width: 20, get: r => list(r.programs).join('\n'), read: (v, L) => { need(v, 'البرنامج'); return { programs: [...new Set(lines(v).map(x => program(x, L)))] }; } },
      { key: 'teachers', label: 'المدرسون', width: 24, get: r => (Array.isArray(r.teacherNames) ? list(r.teacherNames) : list(r.teachers)).join('\n'), read: (v, L) => { need(v, 'المدرس'); const t = lines(v).map(x => teacher(x, L)); return { teacherNames: t.map(x => x.name), teacherUids: t.map(x => x.uid) }; } },
      { key: 'studentIds', label: 'أكواد الطلاب', width: 70, type: 'text', get: r => [...new Set((Array.isArray(r.studentIds) ? r.studentIds : parseIds(r.ids)).map(String))].sort(byCode).join(' '),
        read: (v, L) => { const ids = parseIds(norm(v)).sort(byCode); if (!ids.length) throw new Error('أكواد الطلاب فارغة'); const bad = ids.filter(i => !L.students.has(i)); if (bad.length) throw new Error(`أكواد غير موجودة في كشف الطلاب: ${bad.join('، ')}`); return { studentIds: ids }; } }
    ]
  },
  {
    key: 'performance', name: 'الأداء اليومي', one: 'سجل أداء', hint: 'الأنشطة والأساليب والنتائج والمعوقات: كل واحد في سطر داخل الخلية. المستوى يُكتب بين قوسين قبل النشاط: [مستوى أول] حرف الألف.',
    cols: [
      { key: 'date', label: 'التاريخ', width: 13, type: 'date', get: r => S(r.date), read: v => ({ date: day(v) }) },
      { key: 'program', label: 'البرنامج', width: 16, list: 'programs', get: r => S(r.program), read: (v, L) => ({ program: program(v, L) }) },
      { key: 'session', label: 'الفترة', width: 11, choices: ['صباحي', 'مسائي'], get: r => S(r.session), read: v => ({ session: S(v) ? oneOf(v, ['صباحي', 'مسائي'], 'الفترة') : '' }) },
      { key: 'teacher', label: 'المدرس', width: 20, list: 'teachers', get: r => S(r.teacher), read: (v, L) => { const t = teacher(need(v, 'المدرس'), L); return { teacher: t.name, teacherUid: t.uid }; } },
      { key: 'kids', label: 'عدد الأولاد', width: 11, type: 'int', get: r => Number(r.kids) > 0 ? String(Math.round(r.kids)) : '', read: v => ({ kids: int(v, 'عدد الأولاد') || null }) },
      { key: 'items', label: 'الأنشطة المنفذة', width: 48, get: itemsText, read: v => ({ items: parseItems(v) }) },
      ...[['methods', 'الأساليب والوسائل'], ['outcomes', 'النتائج'], ['issues', 'المعوقات']].map(([key, label]) => ({ key, label, width: 28, get: r => list(r[key]).join('\n'), read: v => ({ [key]: lines(v) }) })),
      { key: 'achievements', label: 'الإنجازات', width: 34, get: r => S(r.achievements), read: v => ({ achievements: S(v) }) },
      { key: 'notes', label: 'الملاحظات', width: 34, get: r => S(r.notes), read: v => ({ notes: S(v) }) },
      { key: 'stories', label: 'قصص النجاح', width: 48, get: r => (Array.isArray(r.stories) ? r.stories : []).filter(x => x && (x.name || x.studentId)).map(x => [x.studentId, x.name, x.progress, x.text].map(y => S(y).replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/')).join(' | ')).join('\n'),
        read: (v, L) => ({ stories: lines(v).map(l => { const [studentId = '', name = '', progress = '', ...t] = l.split('|').map(S), id = norm(studentId); if (id && !L.students.has(id)) throw new Error(`قصة نجاح: كود الطالب ${id} غير موجود`); if (!id && !name) throw new Error('قصة نجاح بلا كود أو اسم. الشكل: الكود | الاسم | التقدم | القصة'); return { studentId: id, name: name || L.students.get(id), progress, text: t.join(' | ') }; }) }) }
    ]
  },
  {
    key: 'activities', name: 'المنهج والاختيارات', one: 'اختيار', hint: 'أنشطة المنهج المعرّفة لكل برنامج (تُحسب منها نسبة التنفيذ)، واختيارات الأداء الأخرى. البرنامج الفارغ يعني كل البرامج.',
    cols: [
      { key: 'kind', label: 'النوع', width: 22, choices: KINDS.map(k => k.label), get: r => (KINDS.find(k => k.id === r.kind) || KINDS[0]).label, read: v => ({ kind: KINDS.find(k => k.label === (S(v) ? oneOf(v, KINDS.map(x => x.label), 'النوع') : KINDS[0].label)).id }) },
      { key: 'program', label: 'البرنامج', width: 16, list: 'programs', get: r => S(r.program), read: (v, L) => ({ program: S(v) ? program(v, L) : '' }) },
      { key: 'level', label: 'المستوى / المجموعة', width: 26, get: r => S(r.level), read: v => ({ level: S(v) }) },
      { key: 'keyword', label: 'النص', width: 56, get: r => S(r.keyword), read: v => ({ keyword: need(v, 'النص') }) },
      { key: 'order', label: 'الترتيب', width: 10, type: 'int', get: r => Number.isFinite(r.order) ? String(r.order) : '', read: v => { const n = S(v) === '' ? null : Number(norm(v)); if (n !== null && !Number.isFinite(n)) throw new Error('الترتيب يجب أن يكون رقماً'); return n === null ? {} : { order: n }; } },
      { key: 'hidden', label: 'مخفي', width: 9, choices: [YES, NO], get: r => r.hidden ? YES : NO, read: v => ({ hidden: S(v) ? oneOf(v, [YES, NO], 'مخفي') === YES : false }) }
    ]
  },
  {
    key: 'leaves', name: 'إجازات الفريق', one: 'إجازة', hint: 'تظهر في قسم فريق العمل. الأنواع: اعتيادي، عارضة، مأمورية، مرضي، بدون أجر.',
    cols: [
      { key: 'teacher', label: 'المدرس', width: 24, list: 'teachers', get: r => S(r.teacher), read: (v, L) => { const t = teacher(need(v, 'المدرس'), L); return { teacher: t.name, teacherUid: t.uid }; } },
      { key: 'date', label: 'التاريخ', width: 13, type: 'date', get: r => S(r.date), read: v => ({ date: day(v) }) },
      { key: 'type', label: 'النوع', width: 14, choices: LEAVE_TYPES, get: r => S(r.type), read: v => ({ type: oneOf(need(v, 'نوع الإجازة'), LEAVE_TYPES, 'نوع الإجازة') }) },
      { key: 'status', label: 'الحالة', width: 14, choices: Object.values(LEAVE_STATUS), get: r => LEAVE_STATUS[r.status] || S(r.status), read: v => ({ status: Object.keys(LEAVE_STATUS).find(k => LEAVE_STATUS[k] === (S(v) ? oneOf(v, Object.values(LEAVE_STATUS), 'الحالة') : 'مقبول')) }) }
    ]
  }
];

const textOf = (sh, r) => sh.cols.map(c => c.get(r));
const mark = (cells) => { let h = 2166136261; for (const ch of cells.join('\u0001')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return h.toString(36); };
const idOf = (sh, r) => String(sh.ownId ? r.id ?? r._id : r._id);

/* ---------------- التصدير ---------------- */

const FMT = [[170, 'yyyy-mm-dd'], [171, '@']];
const serial = (iso) => Date.parse(iso + 'T00:00:00Z') / 864e5 + 25569;

/** data: { students, attendance, performance, activities, leaves }، lookup: { users, programs } → Uint8Array */
export function buildDataWorkbook(data, { start, end, users, programs, exportedAt }) {
  const X = styleRegistry({ numFmts: FMT }), head = X.xf({ font: { bold: true, color: 'FFFFFF' }, fill: '1E3A5F', border: 'thin', h: 'center' }), lock = X.xf({ font: { color: '64748B', size: 9 }, fill: 'F1F5F9', numFmt: 171, h: 'center' });
  const st = { text: X.xf({ v: 'top' }), plain: X.xf({ v: 'top', numFmt: 171 }), date: X.xf({ v: 'top', numFmt: 170, h: 'center' }), int: X.xf({ v: 'top', h: 'center' }), del: X.xf({ v: 'top', h: 'center', font: { color: 'B91C1C', bold: true } }) };
  const big = X.xf({ font: { bold: true, size: 16, color: '1E3A5F' }, wrap: false }), bold = X.xf({ font: { bold: true } }), note = X.xf({});
  const styleOf = (c) => c.type === 'date' ? st.date : c.type === 'int' ? st.int : c.type === 'text' ? st.plain : st.text;
  const str = (ref, s, v) => v === '' ? '' : `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
  const num = (ref, s, v) => `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
  const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const sheet = ({ cols, rows, freeze, filter, validations = [], tab }) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet ${NS}>${tab ? `<sheetPr><tabColor rgb="FF${tab}"/></sheetPr>` : ''}<sheetViews><sheetView rightToLeft="1" workbookViewId="0">${freeze ? '<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews><cols>${cols.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width}" style="${c.style}" customWidth="1"${c.hidden ? ' hidden="1"' : ''}/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData>${filter ? `<autoFilter ref="${filter}"/>` : ''}${validations.length ? `<dataValidations count="${validations.length}">${validations.join('')}</dataValidations>` : ''}</worksheet>`;
  const row = (n, cells) => `<row r="${n}">${cells.join('')}</row>`;
  const lists = { teachers: [...new Set(users.map(u => S(u.name)))].filter(Boolean), programs };
  const parts = [], MAX = 5000;

  const intro = [
    ['بيانات التقرير الفني', big], [`من ${start}`, bold], [`إلى ${end}`, bold], [`تاريخ التصدير ${exportedAt}`, note], ['', note], ['طريقة الاستخدام', bold],
    ['1. عدّل الخلايا مباشرة، أو أضف سطراً جديداً في آخر أي ورقة واترك «المعرف» فارغاً.', note], ['2. لحذف سجل اكتب «نعم» في عمود «حذف». مسح السطر من الملف لا يحذفه من البرنامج.', note], ['3. لا تغيّر المعرفات ولا أسماء الأوراق والأعمدة.', note],
    ['4. احفظ الملف بصيغة xlsx، ثم من البرنامج: التقارير ← التقرير الشامل ← استيراد من Excel.', note], ['5. يعرض البرنامج كل التغييرات والأخطاء قبل الحفظ، وينزّل نسخة احتياطية، ويسجل كل تعديل باسم من قام به.', note], ['', note],
    ['الأوراق', bold], ...SHEETS.map(s => [`${s.name}: ${s.hint}`, note]), ['', note], ['حضور المدرسين بالبصمة من الموقع لا يُعدَّل من الملف.', note]
  ];
  parts.push(['التعليمات', sheet({ cols: [{ width: 120, style: note }], rows: intro.map(([t, s], i) => row(i + 1, [str(`A${i + 1}`, s, t)])), tab: 'D97706' })]);

  for (const sh of SHEETS) {
    const cols = [{ label: sh.idLabel || 'المعرف', width: sh.idWidth || 24, style: sh.ownId ? st.plain : lock }, ...sh.cols.map(c => ({ label: c.label, width: c.width, style: styleOf(c) })), { label: 'حذف', width: 8, style: st.del }, { label: 'أصل', width: 10, style: lock, hidden: true }];
    const sorted = [...(data[sh.key] || [])].sort(sh.ownId ? (a, b) => byCode(idOf(sh, a), idOf(sh, b)) : (a, b) => S(a.date).localeCompare(S(b.date)) || S(a.program).localeCompare(S(b.program), 'ar') || (a.order || 0) - (b.order || 0));
    const rows = [row(1, cols.map((c, i) => str(`${colLetter(i)}1`, head, c.label)))];
    sorted.forEach((r, k) => {
      const n = k + 2, t = textOf(sh, r);
      rows.push(row(n, [str(`A${n}`, cols[0].style, idOf(sh, r)), ...t.map((v, i) => { const c = sh.cols[i], ref = `${colLetter(i + 1)}${n}`; return c.type === 'date' && /^\d{4}-\d\d-\d\d$/.test(v) ? num(ref, st.date, serial(v)) : c.type === 'int' && v !== '' ? num(ref, st.int, v) : str(ref, styleOf(c), v); }), str(`${colLetter(cols.length - 1)}${n}`, lock, mark(t))]));
    });
    const dv = (i, formula, strict = true) => `<dataValidation type="list" allowBlank="1" showErrorMessage="${strict ? 1 : 0}" errorTitle="قيمة غير معروفة" error="اختر من القائمة" sqref="${colLetter(i)}2:${colLetter(i)}${MAX}"><formula1>${xml(formula)}</formula1></dataValidation>`;
    const validations = sh.cols.flatMap((c, i) => c.choices ? [dv(i + 1, `"${c.choices.join(',')}"`)] : c.list ? [dv(i + 1, `'القوائم'!$${c.list === 'programs' ? 'A' : 'B'}$2:$${c.list === 'programs' ? 'A' : 'B'}$${Math.max(2, lists[c.list].length + 1)}`)] : []);
    if (!sh.ownId) validations.push(dv(sh.cols.length + 1, `"${YES}"`));
    parts.push([sh.name, sheet({ cols, rows, freeze: true, filter: `A1:${colLetter(cols.length - 1)}${sorted.length + 1}`, validations, tab: '1E3A5F' })]);
  }
  const L = Math.max(lists.programs.length, lists.teachers.length);
  parts.push(['القوائم', sheet({ cols: [{ width: 26, style: st.text }, { width: 30, style: st.text }], rows: [row(1, [str('A1', head, 'البرامج'), str('B1', head, 'المدرسون')]), ...Array.from({ length: L }, (_, i) => row(i + 2, [str(`A${i + 2}`, st.text, lists.programs[i] || ''), str(`B${i + 2}`, st.text, lists.teachers[i] || '')]))], tab: '94A3B8' })]);

  const O = 'http://schemas.openxmlformats.org', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', rel = (i, t, f) => `<Relationship Id="rId${i}" Type="${O}/officeDocument/2006/relationships/${t}" Target="${f}"/>`;
  return zip([
    ['[Content_Types].xml', `${H}<Types xmlns="${O}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${parts.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${H}<Relationships xmlns="${O}/package/2006/relationships">${rel(1, 'officeDocument', 'xl/workbook.xml')}</Relationships>`],
    ['xl/workbook.xml', `${H}<workbook ${NS} xmlns:r="${O}/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${parts.map(([n], i) => `<sheet name="${xml(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${SHEETS.map((s, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i + 1}" hidden="1">'${xml(s.name)}'!$A$1:$${colLetter(s.cols.length + 2)}$${(data[s.key] || []).length + 1}</definedName>`).join('')}</definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${H}<Relationships xmlns="${O}/package/2006/relationships">${parts.map((_, i) => rel(i + 1, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('')}${rel(parts.length + 1, 'styles', 'styles.xml')}</Relationships>`],
    ['xl/styles.xml', X.toXml()], ...parts.map(([, x], i) => [`xl/worksheets/sheet${i + 1}.xml`, x])
  ]);
}

/* ---------------- الاستيراد ---------------- */

/** نص الخلية كما كان سيُصدَّر، للمقارنة */
const cellText = (c, v) => c.type === 'date' ? (cellDate(v).date || S(v)) : S(v).split('\n').map(x => x.trim()).join('\n');

/** الفترة المكتوبة في الملف وأوسع تواريخ فيه: ما يلزم قراءته من البرنامج للمقارنة */
export function fileRange(sheets) {
  const intro = sheets.find(s => s.name === 'التعليمات'), dates = [];
  if (!intro || !SHEETS.some(h => sheets.some(s => s.name === h.name))) throw new Error('هذا ليس ملف بيانات التقرير. صدّر الملف من البرنامج أولاً ثم عدّل فيه.');
  intro.rows.slice(0, 4).forEach(r => { const m = S(r && r[0]).match(/\d{4}-\d\d-\d\d/); if (m && /^(من|إلى)/.test(S(r[0]))) dates.push(m[0]); });
  for (const key of ['attendance', 'performance', 'leaves']) { const sh = SHEETS.find(x => x.key === key), s = sheets.find(x => x.name === sh.name); if (!s) continue; const i = (s.rows[0] || []).findIndex(h => S(h) === 'التاريخ'); s.rows.slice(1).forEach(r => { const d = i >= 0 && r[i] !== undefined && cellDate(r[i]).date; if (d) dates.push(d); }); }
  dates.sort();
  return { start: dates[0], end: dates[dates.length - 1] };
}

/**
 * مقارنة الملف بالبيانات الحالية.
 * db: { students, attendance, performance, activities, leaves }، ctx: { users, programs, today }
 * → { ops: [{ op, col, id, data, before, label }], sheets: [{ name, add, update, remove, same }], errors, conflicts }
 */
export function planImport(sheets, db, { users, programs, today }) {
  const out = { ops: [], sheets: [], errors: [], conflicts: [] };
  const L = { users, programs: [...programs], students: new Map(db.students.map(s => [idOf(SHEETS[0], s), S(s.name)])) };
  for (const sh of SHEETS) {
    const file = sheets.find(s => s.name === sh.name);
    if (!file) continue;
    const head = (file.rows[0] || []).map(S), at = (l) => head.indexOf(l), idCol = at(sh.idLabel || 'المعرف'), delCol = at('حذف'), markCol = at('أصل');
    const missing = [sh.idLabel || 'المعرف', ...sh.cols.map(c => c.label)].filter(l => at(l) < 0);
    if (missing.length) { out.errors.push({ sheet: sh.name, row: 1, text: `أعمدة ناقصة أو تغير اسمها: ${missing.join('، ')}. لم تُقرأ هذه الورقة.` }); continue; }
    const now = new Map((db[sh.key] || []).map(r => [idOf(sh, r), r])), sameAs = new Map([...now.values()].map(r => [textOf(sh, r).join('\u0001'), 1]));
    const seen = new Map(), stat = { col: sh.key, name: sh.name, one: sh.one, add: 0, update: 0, remove: 0, same: 0 };
    file.rows.slice(1).forEach((r, i) => {
      const row = i + 2, raw = sh.cols.map(c => r[at(c.label)]), del = S(r[delCol]);
      if (!r.length || (raw.every(v => S(v) === '') && !del)) return;
      const fail = (text) => out.errors.push({ sheet: sh.name, row, text });
      const id = sh.ownId ? norm(r[idCol]) : S(r[idCol]), cells = raw.map((v, k) => cellText(sh.cols[k], v)), cur = id && now.get(id);
      if (sh.ownId && !id) return fail('الكود فارغ');
      if (sh.ownId && !/^[\w-]+$/.test(id)) return fail(`كود غير صالح «${id}»`);
      if (id && seen.has(id)) return fail(`${sh.idLabel || 'المعرف'} مكرر مع السطر ${seen.get(id)}${sh.ownId ? '' : '. لإضافة سجل جديد امسح المعرف'}`);
      if (id) seen.set(id, row);
      if (id && !cur && !sh.ownId) return fail('السجل غير موجود في البرنامج (ربما حُذف). لإضافته من جديد امسح المعرف');
      if (del && norm(del) !== norm(YES)) return fail(`عمود حذف: اكتب «${YES}» أو اتركه فارغاً`);
      const before = cur && textOf(sh, cur), label = [id && sh.ownId ? id : '', ...cells.slice(0, 2).map(x => x.replace(/\n/g, '، '))].filter(Boolean).join(' — ').slice(0, 90), base = S(r[markCol]);
      // تغيّر في البرنامج بعد التصدير: لا يُستبدل تعديل شخص آخر
      const moved = cur && base && base !== mark(before);
      if (del) {
        if (sh.ownId) return fail('حذف الطالب من البرنامج يكون من شاشة الطلاب. لإيقافه اكتب «لا» في عمود نشط');
        if (!cur) return;
        if (moved) return out.conflicts.push({ sheet: sh.name, row, label });
        stat.remove++; out.ops.push({ op: 'delete', col: sh.key, id, before: cur, label }); return;
      }
      const changed = sh.cols.filter((c, k) => !cur || cells[k] !== before[k]);
      if (!changed.length) { stat.same++; return; }
      if (moved) { if (mark(cells) !== base) out.conflicts.push({ sheet: sh.name, row, label }); else stat.same++; return; }
      const data = {};
      try { changed.forEach(c => Object.assign(data, c.read(r[at(c.label)], L))); } catch (e) { return fail(e.message); }
      if (data.date && data.date > today) return fail(`التاريخ ${data.date} لم يأتِ بعد`);
      if (!cur) { const key = textOf(sh, sh.ownId ? { id, ...data } : data).join('\u0001'); if (!sh.ownId && sameAs.has(key)) { stat.same++; return; } sameAs.set(key, 1); stat.add++; }
      // ترتيب الأكواد أو المسافات وحده ليس تعديلاً
      else if (textOf(sh, { ...cur, ...data }).join('\u0001') === before.join('\u0001')) { stat.same++; return; }
      else stat.update++;
      if (sh.ownId) L.students.set(id, data.name || L.students.get(id) || '');
      out.ops.push({ op: cur ? 'update' : 'add', col: sh.key, id: id || '', data, before: cur || null, label });
    });
    out.sheets.push(stat);
  }
  return out;
}

/** البيانات كما ستصبح بعد الحفظ (لمعاينة أثرها على التقرير) */
export function applyOps(db, ops) {
  const out = Object.fromEntries(Object.entries(db).map(([k, v]) => [k, [...v]]));
  ops.forEach((o, n) => { const l = out[o.col], i = o.before ? l.indexOf(o.before) : -1; if (o.op === 'delete') l.splice(i, 1); else if (o.op === 'update') l[i] = { ...o.before, ...o.data }; else l.push({ _id: o.id || `new${n}`, ...(o.col === 'students' ? { id: o.id } : {}), ...o.data }); });
  return out;
}
