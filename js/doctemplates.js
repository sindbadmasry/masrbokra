/* =========================================================
   نماذج المستندات (تقارير البرامج والأنشطة، كشوف المرتبات، الميزانيات،
   محاضر الجلسات، كشوف أعضاء المجلس، خطط العمل، الخطابات، جداول مخصصة)
   - وحدة نقية بدون DOM: البيانات ← الحسابات ← "نموذج مستند" موحد
     يُطبع ويُصدَّر إلى Word و Excel (انظر ooxml.js)
   ========================================================= */
import { monthLabel, amountInWords } from './finance.js';

export const ORG = {
  org: 'جمعية مصر بكرة للتنمية',
  reg: 'المشهرة برقم 5198 لسنة 2013',
  ministry: 'وزارة التضامن الاجتماعي',
  en: 'Masr Bokra for Development'
};

/** ألوان هوية المستندات (مأخوذة من شعار الجمعية) */
export const BRAND = { maroon: '7A1F1F', navy: '1E3A5F', navyTint: 'E8EEF6', zebra: 'F7F9FC', sub: 'EEF2F7', grand: 'DCE4EF', border: '94A3B8' };

export const CATEGORIES = [
  { id: 'programs', name: 'البرامج والأنشطة', icon: 'fa-shapes' },
  { id: 'finance', name: 'الشؤون المالية', icon: 'fa-coins' },
  { id: 'board', name: 'مجلس الإدارة', icon: 'fa-landmark' },
  { id: 'general', name: 'مراسلات وعام', icon: 'fa-envelope' }
];

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

/** "2026-06-01" ← "الاثنين 1-6-2026" */
export function dayDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAYS[wd]} ${d}-${m}-${y}`;
}
export function shortDate(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d}/${m}/${y}`;
}
export function timeText(t) {
  if (!t || !/^\d{2}:\d{2}/.test(t)) return t || '';
  let [h, m] = t.split(':').map(Number);
  const pm = h >= 12;
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${pm ? 'مساءً' : 'صباحاً'}`;
}

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const num = (v) => {
  if (v === null || v === undefined || v === '') return 0;
  const n = Number(String(v).replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[,٬\s]/g, '').replace('٫', '.'));
  return Number.isFinite(n) ? n : 0;
};
const blankRows = (n) => Array.from({ length: n }, () => ({}));
const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export const moneyStr = (v) => `${nf2.format(r2(v))} ج.م`;
const rowsCount = (d, key = 'main') => (((d.tables || {})[key] || {}).sections || []).reduce((s, x) => s + (x.rows || []).filter(r => !isBlankRow(r)).length, 0);
const nextYear = (today) => Number(today.slice(0, 4)) + (Number(today.slice(5, 7)) >= 10 ? 1 : 0);

/** صف فارغ: لا توجد فيه أي قيمة مُدخلة */
export function isBlankRow(row) {
  return !row || !Object.values(row).some(v => String(v ?? '').trim() !== '');
}

/* ---------------- النماذج ---------------- */

export const TEMPLATES = [
  {
    id: 'program-report', category: 'programs',
    name: 'تقرير برنامج / مشروع',
    desc: 'تقرير شهري أو ربع سنوي أو سنوي: الدروس، المواعيد، عدد الأولاد، الإنجازات والأنشطة',
    icon: 'fa-chalkboard-teacher', color: '#2563eb', orientation: 'landscape',
    meta: [
      { key: 'project', label: 'اسم البرنامج / المشروع', type: 'text', wide: true, placeholder: 'مثال: مشروع تفعيل منهج الرفق بالحيوان (مشروع بروك)' },
      { key: 'period', label: 'الفترة', type: 'text', placeholder: 'مثال: أشهر يونيه – يوليو – أغسطس 2026' }
    ],
    autoTitle: (d) => `تقرير ${d.meta.project || 'البرنامج'}`,
    autoSubtitle: (d) => d.meta.period ? `عن ${d.meta.period}` : '',
    layout: [
      { kind: 'text', key: 'intro', label: 'مقدمة', rows: 2, optional: true },
      { kind: 'table', key: 'main' },
      { kind: 'text', key: 'notes', label: 'ملاحظات وتوصيات', rows: 3, optional: true }
    ],
    tables: {
      main: {
        sectioned: true, sectionLabel: 'وحدة', sectionPlaceholder: 'عنوان الوحدة (اتركه فارغاً للدروس التمهيدية)',
        columns: [
          { key: 'lesson', label: 'اسم الدرس', type: 'textarea', width: 2 },
          { key: 'am', label: 'اليوم - صباحي', type: 'date', width: 1.25 },
          { key: 'pm', label: 'اليوم - مسائي', type: 'date', width: 1.25 },
          { key: 'count', label: 'عدد الأولاد', type: 'number', width: 0.75 },
          { key: 'achievements', label: 'الإنجازات', type: 'textarea', width: 2.6 },
          { key: 'activity', label: 'النشاط', type: 'textarea', width: 2.6 }
        ]
      }
    },
    figure: (d) => ({ label: 'عدد الدروس', value: String(rowsCount(d)) }),
    signatures: [{ label: 'مدير الجمعية' }],
    blank: () => ({
      meta: {}, tables: { main: { sections: [{ title: '', rows: blankRows(1) }, { title: 'الوحدة الأولى', rows: blankRows(2) }] } }
    })
  },

  {
    id: 'activities-report', category: 'programs',
    name: 'تقرير الأنشطة الشهري / السنوي',
    desc: 'أنشطة كل برنامج: أيام التنفيذ وعدد المستفيدين والنتائج — يُملأ تلقائياً من سجلات الحضور',
    icon: 'fa-chart-bar', color: '#9333ea', orientation: 'landscape',
    meta: [
      { key: 'period', label: 'الفترة', type: 'text', wide: true, placeholder: 'مثال: شهر ديسمبر 2026 أو عام 2026' },
      { key: 'from', label: 'من تاريخ (للتعبئة التلقائية)', type: 'date' },
      { key: 'to', label: 'إلى تاريخ', type: 'date' }
    ],
    autoTitle: (d) => `تقرير الأنشطة ${d.meta.period ? 'عن ' + d.meta.period : ''}`.trim(),
    layout: [
      { kind: 'text', key: 'intro', label: 'ملخص الفترة', rows: 2, optional: true },
      { kind: 'table', key: 'main' },
      { kind: 'text', key: 'challenges', label: 'التحديات والصعوبات', rows: 2, optional: true },
      { kind: 'text', key: 'next', label: 'التوصيات والخطوات القادمة', rows: 2, optional: true }
    ],
    tables: {
      main: {
        sectioned: true, totals: true, sectionLabel: 'برنامج', sectionPlaceholder: 'اسم البرنامج',
        totalLabel: 'إجمالي أيام التنفيذ',
        columns: [
          { key: 'activity', label: 'النشاط', type: 'textarea', width: 2.2 },
          { key: 'when', label: 'التاريخ / الفترة', type: 'text', width: 1.2, center: true },
          { key: 'days', label: 'أيام التنفيذ', type: 'number', width: 0.8, total: true },
          { key: 'beneficiaries', label: 'عدد المستفيدين', type: 'number', width: 0.9 },
          { key: 'owner', label: 'المسؤول', type: 'text', width: 1.3 },
          { key: 'results', label: 'النتائج والإنجازات', type: 'textarea', width: 2.6 }
        ]
      }
    },
    figure: (d, c) => ({ label: 'أيام التنفيذ', value: String((c.main && c.main.grand.days) || 0) }),
    signatures: [{ label: 'مدير الجمعية' }, { label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: ({ today }) => ({
      meta: { period: 'شهر ' + monthLabel(today.slice(0, 7)), from: today.slice(0, 8) + '01', to: today },
      tables: { main: { sections: [{ title: '', rows: blankRows(2) }] } }
    })
  },

  {
    id: 'annual-plan', category: 'programs',
    name: 'خطة العمل السنوية',
    desc: 'الأنشطة لكل برنامج: الهدف، الفئة المستهدفة، التوقيت، المسؤول والتكلفة التقديرية',
    icon: 'fa-calendar-check', color: '#16a34a', orientation: 'landscape',
    meta: [{ key: 'year', label: 'السنة', type: 'number' }],
    autoTitle: (d) => `خطة العمل السنوية لعام ${d.meta.year || ''}`.trim(),
    layout: [{ kind: 'text', key: 'intro', label: 'الأهداف العامة', rows: 2, optional: true }, { kind: 'table', key: 'main' }],
    tables: {
      main: {
        sectioned: true, sectionTotals: true, totals: true, sectionLabel: 'برنامج', sectionPlaceholder: 'اسم البرنامج',
        totalLabel: 'إجمالي التكلفة التقديرية',
        columns: [
          { key: 'activity', label: 'النشاط', type: 'textarea', width: 2 },
          { key: 'goal', label: 'الهدف', type: 'textarea', width: 2 },
          { key: 'target', label: 'الفئة المستهدفة', type: 'text', width: 1.3 },
          { key: 'count', label: 'العدد', type: 'number', width: 0.7 },
          { key: 'when', label: 'التوقيت', type: 'text', width: 1.1, center: true },
          { key: 'owner', label: 'المسؤول', type: 'text', width: 1.1 },
          { key: 'cost', label: 'التكلفة التقديرية', type: 'number', money: true, total: true, width: 1.1 }
        ]
      }
    },
    figure: (d, c) => ({ label: 'التكلفة التقديرية', value: moneyStr((c.main && c.main.grand.cost) || 0), money: true }),
    signatures: [{ label: 'مدير الجمعية' }, { label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: ({ today, programs = [] }) => ({
      meta: { year: nextYear(today) },
      tables: { main: { sections: (programs.length ? programs : ['التعليم', 'الأنشطة']).map(title => ({ title, rows: blankRows(1) })) } }
    })
  },

  {
    id: 'payroll-sheet', category: 'finance',
    name: 'كشف مرتبات العاملين',
    desc: 'الأجر التأميني، الاستحقاقات، التأمينات، الوعاء والضريبة، الفروق بأثر رجعي والصافي',
    icon: 'fa-money-check-alt', color: '#7c3aed', orientation: 'landscape',
    meta: [{ key: 'month', label: 'الشهر', type: 'month' }],
    params: [
      { key: 'raise', label: 'نسبة الزيادة على الاستحقاقات القديمة %', def: 0 },
      { key: 'retroMonths', label: 'عدد شهور الفرق بأثر رجعي', def: 0 },
      { key: 'empIns', label: 'تأمينات الموظف %', def: 11 },
      { key: 'erIns', label: 'تأمينات صاحب العمل %', def: 18.75 }
    ],
    autoTitle: (d) => `كشف مرتبات العاملين لشهر ${monthLabel(d.meta.month) || '...'}`,
    layout: [{ kind: 'table', key: 'main' }],
    tables: {
      main: {
        numbered: true, totals: true,
        columns: [
          { key: 'name', label: 'الاسم', type: 'text', width: 1.8 },
          { key: 'insWage', label: 'الأجر التأميني', type: 'number', money: true, total: true },
          { key: 'old', label: 'إجمالي الاستحقاقات القديم', type: 'number', money: true, total: true },
          { key: 'total', label: 'إجمالي الاستحقاقات', calc: (r, p) => r.old * (1 + p.raise / 100), xf: 'old*(1+raise/100)', money: true, total: true },
          { key: 'ins', label: 'تأمينات', calc: (r, p) => r.insWage * p.empIns / 100, xf: 'insWage*empIns/100', money: true, total: true },
          { key: 'taxM', label: 'الوعاء الضريبي الشهري', calc: (r) => r.total - r.ins, xf: 'total-ins', money: true, total: true },
          { key: 'taxY', label: 'الوعاء الضريبي السنوي', calc: (r) => r.taxM * 12, xf: 'taxM*12', money: true, total: true },
          { key: 'tax', label: 'ضريبة كسب العمل', type: 'number', money: true, total: true },
          { key: 'retro', label: 'فرق المرتب بأثر رجعي', calc: (r, p) => (r.total - r.old) * p.retroMonths, xf: '(total-old)*retroMonths', money: true, total: true },
          { key: 'net', label: 'صافي المرتب النهائي', calc: (r) => r.total - r.ins - r.tax + r.retro, xf: 'total-ins-tax+retro', money: true, total: true, strong: true },
          { key: 'sign', label: 'التوقيع', type: 'sign', width: 1 },
          { key: 'er', label: (p) => `تأمينات (صاحب العمل ${p.erIns}%)`, calc: (r, p) => r.insWage * p.erIns / 100, xf: 'insWage*erIns/100', money: true, total: true },
          { key: 'insAll', label: 'إجمالي التأمينات', calc: (r) => r.ins + r.er, xf: 'ins+er', money: true, total: true }
        ]
      }
    },
    figure: (d, c) => ({ label: 'صافي المرتبات', value: moneyStr(c.main.grand.net), money: true }),
    footer: (d, c) => [`إجمالي صافي المرتبات: ${moneyStr(c.main.grand.net)} — ${amountInWords(c.main.grand.net)}`],
    signatures: [{ label: 'المحاسب' }, { label: 'مدير الجمعية' }, { label: 'يعتمد، رئيس مجلس الإدارة', from: 'chairman' }],
    blank: ({ today, employees = [] }) => ({
      meta: { month: today.slice(0, 7) },
      tables: {
        main: {
          sections: [{
            title: '',
            rows: employees.length
              ? employees.map(e => ({ name: e.name, old: r2(num(e.baseSalary) + num(e.allowances)) || '' }))
              : blankRows(3)
          }]
        }
      }
    })
  },

  {
    id: 'budget', category: 'finance',
    name: 'ميزانية تقديرية',
    desc: 'بنود الميزانية بالعدد والسعر، إجمالي كل باب، المصاريف الإدارية والإجمالي العام',
    icon: 'fa-calculator', color: '#0d9488', orientation: 'portrait',
    meta: [
      { key: 'project', label: 'المشروع', type: 'text', wide: true, placeholder: 'مثال: مشروع التعليم بعرب أبو ساعد' },
      { key: 'year', label: 'السنة', type: 'number' }
    ],
    params: [{ key: 'adminPct', label: 'المصاريف الإدارية %', def: 10 }],
    autoTitle: (d) => `ميزانية تقديرية${d.meta.project ? ' ل' + d.meta.project : ''} لعام ${d.meta.year || ''}`.trim(),
    layout: [{ kind: 'table', key: 'main' }, { kind: 'text', key: 'notes', label: 'ملاحظات', rows: 2, optional: true }],
    tables: {
      main: {
        sectioned: true, sectionTotals: true, totals: true, sectionLabel: 'باب', sectionPlaceholder: 'اسم الباب (مثال: وجبات، برنامج الفن، انتقالات، مرتبات)',
        totalLabel: 'إجمالي الموازنة',
        columns: [
          { key: 'item', label: 'البيان', type: 'textarea', width: 4 },
          { key: 'count', label: 'العدد', type: 'number', width: 0.8 },
          { key: 'price', label: 'السعر', type: 'number', money: true, width: 1.1 },
          { key: 'amount', label: 'المبلغ', calc: (r) => r.count * r.price, xf: 'count*price', money: true, total: true, width: 1.3, strong: true }
        ],
        summary: [
          { label: (p) => `مصاريف إدارية ${p.adminPct}%`, calc: (T, p) => T.amount * p.adminPct / 100, xf: (X, col, p) => `${X.c(col, 'grand')}*${p.adminPct}/100` },
          { label: () => 'إجمالي الموازنة بالمصاريف الإدارية', calc: (T, p, S) => T.amount + S[0], xf: (X, col) => `${X.c(col, 'grand')}+${X.c(col, 'sum0')}` }
        ]
      }
    },
    figure: (d, c) => ({ label: 'إجمالي الموازنة', value: moneyStr(c.main.summary[1] || 0), money: true }),
    footer: (d, c) => [`إجمالي الموازنة بالمصاريف الإدارية: ${moneyStr(c.main.summary[1] || 0)} — ${amountInWords(c.main.summary[1] || 0)}`],
    signatures: [{ label: 'المحاسب' }, { label: 'مدير الجمعية' }, { label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: ({ today }) => ({
      meta: { year: nextYear(today) },
      tables: { main: { sections: ['وجبات', 'برنامج التعليم', 'الأنشطة', 'انتقالات', 'مرتبات', 'الإيجار'].map(title => ({ title, rows: blankRows(1) })) } }
    })
  },

  {
    id: 'minutes', category: 'board',
    name: 'محضر اجتماع',
    desc: 'محضر جلسة مجلس الإدارة أو الجمعية العمومية: الحضور، جدول الأعمال، المناقشات والقرارات',
    icon: 'fa-gavel', color: '#b45309', orientation: 'portrait',
    meta: [
      { key: 'kind', label: 'نوع الاجتماع', type: 'select', options: ['مجلس الإدارة', 'الجمعية العمومية العادية', 'الجمعية العمومية غير العادية'] },
      { key: 'sessionNo', label: 'رقم الجلسة', type: 'text' },
      { key: 'date', label: 'تاريخ الاجتماع', type: 'date' },
      { key: 'time', label: 'ساعة البدء', type: 'time' },
      { key: 'endTime', label: 'ساعة الانتهاء', type: 'time' },
      { key: 'place', label: 'المكان', type: 'text' },
      { key: 'chair', label: 'رئيس الجلسة', type: 'text' },
      { key: 'secretary', label: 'أمين السر', type: 'text' }
    ],
    autoTitle: (d) => `محضر اجتماع ${d.meta.kind || 'مجلس الإدارة'}${d.meta.sessionNo ? ` رقم (${d.meta.sessionNo})` : ''}`,
    autoSubtitle: (d) => d.meta.date ? `المنعقد يوم ${dayDate(d.meta.date)}` : '',
    layout: [
      {
        kind: 'auto', text: (d) => `إنه في يوم ${d.meta.date ? dayDate(d.meta.date) : '..........'}، وفي تمام الساعة ${timeText(d.meta.time) || '......'}، انعقد اجتماع ${d.meta.kind || 'مجلس الإدارة'} لـ${ORG.org} ${ORG.reg}، وذلك ب${d.meta.place || 'مقر الجمعية'}، برئاسة السيد/ ${d.meta.chair || '..........'}، وبحضور كل من:`
      },
      { kind: 'table', key: 'attendees' },
      { kind: 'text', key: 'absent', label: 'المعتذرون عن الحضور', rows: 1, optional: true },
      { kind: 'text', key: 'opening', label: 'الافتتاح', rows: 2, optional: true },
      { kind: 'table', key: 'items', heading: 'جدول الأعمال والقرارات' },
      { kind: 'text', key: 'other', label: 'ما يستجد من أعمال', rows: 2, optional: true },
      { kind: 'auto', text: (d) => `وقد انتهى الاجتماع في تمام الساعة ${timeText(d.meta.endTime) || '......'} من نفس اليوم.` }
    ],
    tables: {
      attendees: {
        numbered: true, keepBlankRows: true,
        columns: [
          { key: 'name', label: 'الاسم', type: 'text', width: 2.4 },
          { key: 'role', label: 'الصفة', type: 'text', width: 1.6 },
          { key: 'sign', label: 'التوقيع', type: 'sign', width: 1.4 }
        ]
      },
      items: {
        numbered: true,
        columns: [
          { key: 'topic', label: 'الموضوع', type: 'textarea', width: 2 },
          { key: 'discussion', label: 'المناقشة', type: 'textarea', width: 2.6 },
          { key: 'decision', label: 'القرار', type: 'textarea', width: 2.6 }
        ]
      }
    },
    figure: (d) => ({ label: 'الحضور', value: String(rowsCount(d, 'attendees')) }),
    signatures: [{ label: 'أمين السر', from: 'meta.secretary' }, { label: 'رئيس الجلسة', from: 'meta.chair' }],
    blank: ({ today, settings = {}, board = [] }) => ({
      meta: { kind: 'مجلس الإدارة', date: today, place: 'مقر الجمعية', chair: settings.chairman || '' },
      tables: {
        attendees: { sections: [{ title: '', rows: board.length ? board.map(b => ({ name: b.name, role: b.boardRole || 'عضو' })) : blankRows(3) }] },
        items: { sections: [{ title: '', rows: [{ topic: 'التصديق على محضر الجلسة السابقة' }, {}] }] }
      }
    })
  },

  {
    id: 'board-list', category: 'board',
    name: 'كشف أعضاء / مرشحي مجلس الإدارة',
    desc: 'الاسم، الوظيفة، المؤهل، الصفة داخل المجلس، الرقم القومي والتليفون',
    icon: 'fa-users', color: '#db2777', orientation: 'landscape',
    meta: [{ key: 'kind', label: 'نوع الكشف', type: 'select', options: ['كشف المرشحين لعضوية مجلس الإدارة', 'كشف أعضاء مجلس الإدارة', 'كشف أعضاء الجمعية العمومية'] }],
    autoTitle: (d) => `${d.meta.kind || 'كشف أعضاء مجلس الإدارة'} - ${ORG.org}`,
    layout: [{ kind: 'table', key: 'main' }],
    tables: {
      main: {
        numbered: true,
        columns: [
          { key: 'name', label: 'الاسم', type: 'text', width: 2.4 },
          { key: 'job', label: 'الوظيفة', type: 'text', width: 1.6 },
          { key: 'qual', label: 'المؤهل', type: 'text', width: 1.5 },
          { key: 'boardRole', label: 'الصفة داخل المجلس', type: 'text', width: 1.3, center: true },
          { key: 'nid', label: 'الرقم القومي', type: 'text', width: 1.6, center: true, ltr: true },
          { key: 'phone', label: 'التليفون', type: 'text', width: 1.3, center: true, ltr: true }
        ]
      }
    },
    figure: (d) => ({ label: 'الأعضاء', value: String(rowsCount(d)) }),
    signatures: [{ label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: () => ({ meta: { kind: 'كشف أعضاء مجلس الإدارة' }, tables: { main: { sections: [{ title: '', rows: blankRows(5) }] } } })
  },

  {
    id: 'letter', category: 'general',
    name: 'خطاب رسمي',
    desc: 'خطاب صادر على ورق الجمعية: المرسل إليه، الموضوع، نص الخطاب والتوقيع',
    icon: 'fa-envelope-open-text', color: '#0284c7', orientation: 'portrait',
    hideTitle: true,
    meta: [
      { key: 'to', label: 'إلى السيد / السادة', type: 'text', wide: true, placeholder: 'مثال: مدير مديرية التضامن الاجتماعي' },
      { key: 'toTitle', label: 'الجهة / العنوان', type: 'text', wide: true },
      { key: 'subject', label: 'الموضوع', type: 'text', wide: true }
    ],
    autoTitle: (d) => `خطاب: ${d.meta.subject || d.meta.to || 'بدون موضوع'}`,
    layout: [
      { kind: 'auto', bold: true, size: 'lg', align: 'right', text: (d) => `السيد/ ${d.meta.to || '........................'}${d.meta.toTitle ? '\n' + d.meta.toTitle : ''}` },
      { kind: 'auto', bold: true, align: 'center', text: () => 'تحية طيبة وبعد،،،' },
      { kind: 'auto', bold: true, align: 'center', underline: true, text: (d) => `الموضوع: ${d.meta.subject || '........................'}` },
      { kind: 'text', key: 'body', label: 'نص الخطاب', rows: 8, plain: true },
      { kind: 'auto', bold: true, align: 'center', text: () => 'وتفضلوا بقبول فائق الاحترام والتقدير،،،' }
    ],
    tables: {},
    figure: (d) => ({ label: 'إلى', value: d.meta.to || '—' }),
    signatures: [{ label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: () => ({ meta: {} })
  },

  {
    id: 'custom', category: 'general',
    name: 'جدول مخصص',
    desc: 'نموذج حر: أنت تحدد الأعمدة وعناوينها (كشوف استلام، حصر، متابعة، توزيع...)',
    icon: 'fa-table', color: '#475569', orientation: 'landscape',
    custom: true,
    meta: [],
    autoTitle: () => 'كشف',
    layout: [{ kind: 'text', key: 'intro', label: 'مقدمة', rows: 2, optional: true }, { kind: 'table', key: 'main' }],
    tables: { main: { numbered: true, totals: true, keepBlankRows: true, columns: [] } },
    figure: (d) => ({ label: 'عدد الصفوف', value: String(rowsCount(d)) }),
    signatures: [{ label: 'المسؤول' }, { label: 'مدير الجمعية' }],
    blank: () => ({
      tables: {
        main: {
          columns: [
            { key: 'c1', label: 'الاسم', type: 'text' },
            { key: 'c2', label: 'البيان', type: 'text' },
            { key: 'c3', label: 'المبلغ', type: 'number' },
            { key: 'c4', label: 'التوقيع', type: 'sign' }
          ],
          sections: [{ title: '', rows: blankRows(5) }]
        }
      }
    })
  }
];

export const templateById = (id) => TEMPLATES.find(t => t.id === id);

/* ---------------- إنشاء مستند جديد ---------------- */

export function newDocument(type, env = {}) {
  const t = templateById(type);
  if (!t) throw new Error('نموذج غير معروف: ' + type);
  const today = env.today || new Date().toISOString().slice(0, 10);
  const base = t.blank({ ...env, today });
  const params = {};
  (t.params || []).forEach(p => { params[p.key] = p.def; });
  const signatures = (t.signatures || []).map(s => ({ label: s.label, name: '', from: s.from || null }));
  const tables = {};
  Object.keys(t.tables).forEach(k => {
    const src = (base.tables || {})[k] || {};
    tables[k] = { sections: src.sections || [{ title: '', rows: blankRows(3) }] };
    if (t.custom) tables[k].columns = src.columns || [];
  });
  return { type, title: '', subtitle: '', ref: '', date: today, meta: base.meta || {}, params, tables, texts: {}, signatures };
}

/** أعمدة جدول (للجدول المخصص تأتي من البيانات) */
export function columnsOf(t, d, key) {
  const def = t.tables[key];
  if (t.custom) {
    return ((d.tables[key] || {}).columns || []).map(c => ({
      key: c.key, label: c.label || '', type: c.type === 'number' ? 'number' : c.type === 'sign' ? 'sign' : 'text',
      money: c.type === 'number', total: c.type === 'number', width: c.type === 'sign' ? 1 : 1.5
    }));
  }
  return def.columns;
}

export const paramsOf = (t, d) => {
  const p = {};
  (t.params || []).forEach(x => { p[x.key] = d.params && d.params[x.key] !== undefined && d.params[x.key] !== '' ? num(d.params[x.key]) : x.def; });
  return p;
};

export const labelOf = (c, p) => typeof c.label === 'function' ? c.label(p) : c.label;
export const titleOf = (t, d) => (d.title && d.title.trim()) || t.autoTitle(d);
export const subtitleOf = (t, d) => (d.subtitle && d.subtitle.trim()) || (t.autoSubtitle ? t.autoSubtitle(d) : '');

/** قيم صف بعد الحسابات */
export function computeRow(cols, row, p) {
  const v = {};
  for (const c of cols) {
    if (c.calc) v[c.key] = r2(c.calc(v, p));
    else if (c.type === 'number') v[c.key] = num(row[c.key]);
    else v[c.key] = row[c.key] ?? '';
  }
  return v;
}

/**
 * حسابات جدول كامل: الصفوف المحسوبة، إجمالي كل قسم، الإجمالي العام، والملخص
 */
export function computeTable(t, d, key) {
  const def = t.tables[key];
  const cols = columnsOf(t, d, key);
  const p = paramsOf(t, d);
  const totalCols = cols.filter(c => c.total);
  const zero = () => Object.fromEntries(totalCols.map(c => [c.key, 0]));
  const grand = zero();
  const sections = ((d.tables[key] || {}).sections || []).map(s => {
    const rows = (s.rows || []).map(r => computeRow(cols, r, p));
    const sub = zero();
    rows.forEach(r => totalCols.forEach(c => { sub[c.key] = r2(sub[c.key] + r[c.key]); }));
    totalCols.forEach(c => { grand[c.key] = r2(grand[c.key] + sub[c.key]); });
    return { title: s.title || '', rows, sub };
  });
  const summary = [];
  (def.summary || []).forEach(sm => summary.push(r2(sm.calc(grand, p, summary))));
  return { cols, p, sections, grand, summary, def };
}

/** حسابات كل جداول المستند */
export function computeAll(t, d) {
  const out = {};
  Object.keys(t.tables).forEach(k => { out[k] = computeTable(t, d, k); });
  return out;
}

/** الرقم المميز للمستند (يظهر في بطاقته بالقائمة وفي ملخص المحرر) */
export function figureOf(d) {
  const t = templateById(d.type);
  if (!t || !t.figure) return null;
  try { return t.figure(d, computeAll(t, d)); } catch (e) { return null; }
}

/** فقرات ما بعد الجداول (مثل المبلغ بالحروف) */
export function footerLines(d) {
  const t = templateById(d.type);
  if (!t || !t.footer) return [];
  return t.footer(d, computeAll(t, d));
}

/* ---------------- تحويل المستند إلى نموذج للطباعة والتصدير ---------------- */

function signaturesOf(d, settings = {}) {
  return (d.signatures || []).map(s => {
    let name = s.name || '';
    if (!name && s.from === 'chairman') name = settings.chairman || '';
    if (!name && s.from && s.from.startsWith('meta.')) name = d.meta[s.from.slice(5)] || '';
    return { label: s.label, name };
  });
}

function metaItems(t, d) {
  return (t.meta || []).map(f => {
    let v = d.meta[f.key];
    if (f.type === 'date') v = dayDate(v);
    else if (f.type === 'month') v = monthLabel(v);
    else if (f.type === 'time') v = timeText(v);
    return [f.label, v ?? ''];
  });
}

function tableModel(t, d, key) {
  const { cols, p, sections, grand, summary, def } = computeTable(t, d, key);
  const numbered = !!def.numbered;
  const columns = [
    ...(numbered ? [{ label: 'م', width: 0.4, num: true }] : []),
    ...cols.map(c => ({ label: labelOf(c, p), width: c.width || 1, num: c.type === 'number' || !!c.calc, money: !!c.money, center: !!c.center || c.type === 'date' || c.type === 'sign', strong: !!c.strong, ltr: !!c.ltr }))
  ];
  const off = numbered ? 1 : 0;
  const idx = Object.fromEntries(cols.map((c, i) => [c.key, i + off]));
  const firstTotal = cols.findIndex(c => c.total);
  const labelSpan = firstTotal < 0 ? columns.length : firstTotal + off;
  const inputCols = cols.filter(c => !c.calc && c.type !== 'sign');

  const toExcel = (expr, X) => expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (id) => {
    if (id in idx) return X.c(idx[id]);
    if (id in p) return String(p[id]);
    return id;
  });

  const rows = [];
  let n = 0;
  const subIds = [];
  sections.forEach((s, si) => {
    const srcRows = d.tables[key].sections[si].rows || [];
    // الصفوف الفارغة لا تُطبع (إلا في الكشوف التي تُملأ باليد مثل كشف الحضور)
    const kept = s.rows.map((r, ri) => ({ r, ri, src: srcRows[ri] || {} }))
      .filter(x => def.keepBlankRows || inputCols.some(c => String(x.src[c.key] ?? '').trim() !== ''));
    if (def.sectioned && s.title) rows.push({ type: 'section', cells: [{ v: s.title, span: columns.length }] });
    const ids = [];
    kept.forEach(({ r, ri, src }, k) => {
      const id = `s${si}r${ri}`;
      ids.push(id);
      n += 1;
      const cells = numbered ? [{ v: n }] : [];
      cols.forEach(c => {
        if (c.calc) cells.push({ v: r[c.key], f: c.xf ? (X) => toExcel(c.xf, X) : undefined });
        else if (c.type === 'number') {
          const raw = src[c.key];
          cells.push({ v: raw === '' || raw === undefined || raw === null ? null : r[c.key] });
        } else if (c.type === 'date') cells.push({ v: dayDate(r[c.key]) });
        else if (c.type === 'sign') cells.push({ v: '' });
        else cells.push({ v: r[c.key] });
      });
      rows.push({ type: 'data', id, stripe: k % 2 === 1, cells });
    });
    if (def.sectionTotals && totalCols(cols).length) {
      const id = `sub${si}`;
      subIds.push(id);
      const label = `الإجمالي (${si + 1})${s.title ? ' — ' + s.title : ''}`;
      rows.push({ type: 'subtotal', id, cells: totalsCells(cols, off, labelSpan, label, s.sub, (ci) => ids.length ? (X) => `SUM(${X.range(ci, ids[0], ids[ids.length - 1])})` : () => '0') });
    }
  });
  const allIds = rows.filter(r => r.type === 'data').map(r => r.id);
  if (def.totals && totalCols(cols).length) {
    rows.push({
      type: 'total', id: 'grand',
      cells: totalsCells(cols, off, labelSpan, def.totalLabel || 'الإجمالي', grand, (ci) => def.sectionTotals
        ? (subIds.length ? (X) => subIds.map(id => X.c(ci, id)).join('+') : () => '0')
        : (allIds.length ? (X) => `SUM(${X.range(ci, allIds[0], allIds[allIds.length - 1])})` : () => '0'))
    });
    (def.summary || []).forEach((sm, i) => {
      const valueCol = cols.findIndex(c => c.total) + off;
      rows.push({
        type: 'total', id: `sum${i}`,
        cells: [{ v: sm.label(p), span: valueCol }, { v: summary[i], money: true, f: (X) => sm.xf(X, valueCol, p) },
          ...Array(columns.length - valueCol - 1).fill(0).map(() => ({ v: '' }))]
      });
    });
  }
  return { kind: 'table', columns, rows };
}

const totalCols = (cols) => cols.filter(c => c.total);

function totalsCells(cols, off, labelSpan, label, values, formula) {
  const cells = [{ v: label, span: labelSpan }];
  for (let i = labelSpan - off; i < cols.length; i++) {
    const c = cols[i];
    if (c.total) cells.push({ v: values[c.key], money: !!c.money, f: formula(i + off) });
    else cells.push({ v: '' });
  }
  return cells;
}

/** سطر التذييل في كل صفحة: اسم الجمعية + العنوان والتليفون من الإعدادات */
export function footerTextOf(settings = {}) {
  return [ORG.org + ' — ' + ORG.reg, settings.orgAddress, settings.orgPhone ? 'ت: ' + settings.orgPhone : ''].filter(Boolean).join('   •   ');
}

/** المستند ← نموذج موحد للطباعة وWord وExcel */
export function documentModel(d, settings = {}) {
  const t = templateById(d.type);
  if (!t) throw new Error('نموذج غير معروف');
  const blocks = [];
  // حقول البيانات تظهر في العنوان عادةً؛ ما عليه showInDoc يُعرض كسطر بيانات
  const shown = metaItems(t, d).filter((_, i) => t.meta[i].showInDoc);
  if (shown.length) blocks.push({ kind: 'meta', items: shown });
  for (const item of t.layout) {
    if (item.kind === 'auto') blocks.push({ kind: 'para', text: item.text(d), bold: !!item.bold, align: item.align || 'justify', size: item.size, underline: !!item.underline });
    else if (item.kind === 'text') {
      const text = (d.texts || {})[item.key] || '';
      if (!text.trim()) continue;
      if (!item.plain) blocks.push({ kind: 'heading', text: item.label });
      blocks.push({ kind: 'para', text, align: 'justify', size: item.plain ? 'lg' : undefined });
    } else if (item.kind === 'table') {
      if (item.heading) blocks.push({ kind: 'heading', text: item.heading });
      const tm = tableModel(t, d, item.key);
      if (tm.columns.length) blocks.push(tm);
    }
  }
  if (t.footer) t.footer(d, computeAll(t, d)).forEach(text => blocks.push({ kind: 'para', text, bold: true, box: true }));
  return {
    orientation: t.orientation,
    header: ORG,
    docLine: { ref: d.ref || '', date: shortDate(d.date || '') },
    title: titleOf(t, d),
    showTitle: !t.hideTitle,
    subtitle: t.hideTitle ? '' : subtitleOf(t, d),
    sheetName: t.name,
    blocks,
    signatures: signaturesOf(d, settings),
    footer: footerTextOf(settings)
  };
}

/** اسم ملف آمن */
export function fileNameOf(d) {
  const t = templateById(d.type);
  const base = t ? titleOf(t, d) : 'مستند';
  return base.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'مستند';
}

/* ---------------- HTML للطباعة والمعاينة ---------------- */

const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** ترويسة الجمعية (مشتركة بين الطباعة والمعاينة والمحرر) */
export function letterheadHTML(m, logo = 'images/doc-logo.png') {
  const h = (m && m.header) || ORG;
  return `<div class="dp-head">
      <div class="dp-head-ar"><div class="dp-org">${escH(h.org)}</div><div class="dp-reg">${escH(h.reg)}</div><div class="dp-reg">${escH(h.ministry || '')}</div></div>
      ${logo ? `<img class="dp-logo" src="${logo}" alt="" onerror="this.remove()">` : ''}
      <div class="dp-head-en" dir="ltr"><div class="dp-org-en">${escH(h.en || '')}</div><div class="dp-reg-en">Reg. No. 5198 / 2013</div></div>
    </div>`;
}

/** سطر الرقم والتاريخ تحت الترويسة */
export function doclineHTML(dl = {}) {
  if (!dl.ref && !dl.date) return '';
  return `<div class="dp-docline"><span>${dl.ref ? `<b>الرقم:</b> ${escH(dl.ref)}` : ''}</span><span>${dl.date ? `<b>التاريخ:</b> ${escH(dl.date)}` : ''}</span></div>`;
}

export function modelHTML(m, { logo = 'images/doc-logo.png' } = {}) {
  const fmt = (cell, col) => {
    const v = cell.v;
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number') return (cell.money ?? col.money) ? nf2.format(v) : nf.format(v);
    return escH(v).replace(/\n/g, '<br>');
  };
  const parts = [letterheadHTML(m, logo), doclineHTML(m.docLine)];
  if (m.showTitle !== false && m.title) parts.push(`<h2 class="dp-title">${escH(m.title)}</h2>`);
  if (m.subtitle) parts.push(`<div class="dp-subtitle">${escH(m.subtitle)}</div>`);
  for (const b of m.blocks) {
    if (b.kind === 'heading') parts.push(`<h4 class="dp-heading">${escH(b.text)}</h4>`);
    else if (b.kind === 'para') {
      const cls = ['dp-para', b.bold ? 'b' : '', b.box ? 'box' : '', b.size === 'lg' ? 'lg' : '', b.underline ? 'u' : '', `a-${b.align || 'justify'}`].filter(Boolean).join(' ');
      parts.push(`<p class="${cls}">${escH(b.text).replace(/\n/g, '<br>')}</p>`);
    } else if (b.kind === 'meta') {
      const items = b.items.filter(([, v]) => String(v ?? '').trim() !== '');
      if (items.length) parts.push(`<div class="dp-meta">${items.map(([l, v]) => `<span><b>${escH(l)}:</b> ${escH(v)}</span>`).join('')}</div>`);
    } else if (b.kind === 'table') {
      const tw = b.columns.reduce((s, c) => s + (c.width || 1), 0);
      const colgroup = b.columns.map(c => `<col style="width:${((c.width || 1) / tw * 100).toFixed(2)}%">`).join('');
      const head = `<tr>${b.columns.map(c => `<th>${escH(c.label)}</th>`).join('')}</tr>`;
      const body = b.rows.map(r => {
        let ci = 0;
        return `<tr class="dp-${r.type}${r.stripe ? ' dp-stripe' : ''}${r.id === 'grand' ? ' dp-grand' : ''}">${r.cells.map(c => {
          const col = b.columns[ci] || {};
          ci += c.span || 1;
          const cls = [typeof c.v === 'number' || col.num || col.center ? 'c' : '', col.strong && r.type === 'data' ? 'strong' : ''].filter(Boolean).join(' ');
          return `<td${c.span > 1 ? ` colspan="${c.span}"` : ''}${cls ? ` class="${cls}"` : ''}${col.ltr ? ' dir="ltr"' : ''}>${fmt(c, col)}</td>`;
        }).join('')}</tr>`;
      }).join('');
      parts.push(`<table class="dp-table"><colgroup>${colgroup}</colgroup><thead>${head}</thead><tbody>${body}</tbody></table>`);
    }
  }
  const signs = (m.signatures || []).filter(s => s.label);
  if (signs.length) parts.push(`<div class="dp-signs">${signs.map(s => `<div><b>${escH(s.label)}</b><i></i><span>${escH(s.name || '')}</span></div>`).join('')}</div>`);
  if (m.footer) parts.push(`<div class="dp-footer">${escH(m.footer)}</div>`);
  return `<div class="doc-print ${m.orientation === 'portrait' ? 'portrait' : 'landscape'}">${parts.join('')}</div>`;
}

/* ---------------- مصغّر النموذج (للمعرض) ---------------- */

/** صورة SVG مصغّرة تمثل شكل النموذج الحقيقي: الاتجاه، الترويسة، الأعمدة */
export function thumbSVG(t) {
  const land = t.orientation !== 'portrait';
  const W = land ? 150 : 106, H = land ? 106 : 150;
  const pad = 9;
  const parts = [];
  parts.push(`<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="4" fill="#fff" stroke="#cbd5e1"/>`);
  // ترويسة: نص يميناً وشعار في المنتصف واسم إنجليزي يساراً
  parts.push(`<rect x="${W - pad - 34}" y="${pad}" width="34" height="4" rx="2" fill="#${BRAND.maroon}"/>`);
  parts.push(`<rect x="${W - pad - 26}" y="${pad + 7}" width="26" height="2.5" rx="1.2" fill="#94a3b8"/>`);
  parts.push(`<circle cx="${W / 2}" cy="${pad + 5}" r="5" fill="#${BRAND.maroon}" opacity=".85"/>`);
  parts.push(`<rect x="${pad}" y="${pad + 2}" width="22" height="3" rx="1.5" fill="#94a3b8"/>`);
  parts.push(`<rect x="${pad}" y="${pad + 14}" width="${W - pad * 2}" height="1.4" fill="#${BRAND.maroon}"/>`);
  let y = pad + 22;
  if (!t.hideTitle) {
    parts.push(`<rect x="${W / 2 - 28}" y="${y}" width="56" height="5" rx="2.5" fill="${t.color}"/>`);
    y += 11;
  }
  const tableKeys = Object.keys(t.tables || {});
  if (!tableKeys.length) {
    // خطاب: أسطر نص
    for (let i = 0; i < 9 && y < H - 22; i++) {
      const w = i === 0 ? 40 : i === 2 ? 50 : (W - pad * 2) * (i % 3 === 2 ? 0.7 : 1);
      const x = i === 2 ? (W - w) / 2 : W - pad - w;
      parts.push(`<rect x="${x}" y="${y}" width="${w}" height="2.6" rx="1.3" fill="${i < 3 ? '#475569' : '#cbd5e1'}"/>`);
      y += i < 3 ? 8 : 6;
    }
  } else {
    const def = t.tables[tableKeys[0]];
    const cols = t.custom ? [0.4, 1.5, 1.5, 1.5, 1] : [...(def.numbered ? [0.4] : []), ...def.columns.map(c => c.width || 1)];
    const tw = cols.reduce((s, c) => s + c, 0);
    const x0 = pad, x1 = W - pad, width = x1 - x0;
    const rowH = land ? 6.5 : 7;
    parts.push(`<rect x="${x0}" y="${y}" width="${width}" height="${rowH + 1}" fill="#${BRAND.navy}"/>`);
    const rowsN = Math.floor((H - y - 26) / rowH);
    for (let i = 0; i < rowsN; i++) {
      const ry = y + rowH + 1 + i * rowH;
      const sec = def.sectioned && (i === 0 || i === 4);
      const tot = (def.sectionTotals && i === 3) || (def.totals && i === rowsN - 1);
      parts.push(`<rect x="${x0}" y="${ry}" width="${width}" height="${rowH}" fill="${sec ? '#' + BRAND.navyTint : tot ? '#' + BRAND.grand : i % 2 ? '#' + BRAND.zebra : '#fff'}" stroke="#cbd5e1" stroke-width=".5"/>`);
    }
    let x = x1;
    cols.forEach((c, i) => {
      x -= c / tw * width;
      if (i < cols.length - 1) parts.push(`<line x1="${x}" y1="${y}" x2="${x}" y2="${y + rowH + 1 + rowsN * rowH}" stroke="#cbd5e1" stroke-width=".5"/>`);
    });
  }
  // التوقيعات
  const signs = Math.min(3, (t.signatures || []).length || 1);
  for (let i = 0; i < signs; i++) {
    const cx = W - pad - (i + 0.5) * ((W - pad * 2) / signs);
    parts.push(`<rect x="${cx - 12}" y="${H - pad - 8}" width="24" height="2.4" rx="1.2" fill="#475569"/><rect x="${cx - 14}" y="${H - pad - 2}" width="28" height="1" fill="#cbd5e1"/>`);
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join('')}</svg>`;
}
