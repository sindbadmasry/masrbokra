/* =========================================================
   نماذج المستندات (تقارير البرامج والأنشطة، كشوف المرتبات، الميزانيات،
   المحاضر، الشهادات، الاستمارات، الخطابات، جداول مخصصة...)
   - وحدة نقية بدون DOM: البيانات ← الحسابات ← "نموذج مستند" موحد
     يُطبع ويُصدَّر إلى Word و Excel (انظر ooxml.js)
   - كل مستند قابل للتخصيص: أعمدة الجداول (إظهار، تسمية، عرض، ترتيب، أعمدة جديدة)،
     أقسام وحقول إضافية، عناوين الأقسام والنصوص التلقائية، الألوان والاتجاه والترويسة وحجم الخط
   - أي مستند محفوظ يمكن حفظه "نموذجاً" تُنشأ منه مستندات جديدة
   ========================================================= */
import { monthLabel, amountInWords } from './finance.js';
import {
  ORG, BRAND, THEMES, FONT_SCALES, dayDate, shortDate, timeText, r2, num, blankRows, moneyStr, nextYear,
  isBlankRow, rowsCount, clone
} from './docutil.js';
import { fieldRows } from './ooxml.js';
import { LIBRARY } from './doclibrary.js';

export {
  ORG, BRAND, THEMES, FONT_SCALES, dayDate, shortDate, longDate, timeText, num, moneyStr, isBlankRow, clone
} from './docutil.js';

export const CATEGORIES = [
  { id: 'programs', name: 'البرامج والأنشطة', icon: 'fa-shapes' },
  { id: 'students', name: 'الطلاب والأسر', icon: 'fa-children' },
  { id: 'finance', name: 'الشؤون المالية', icon: 'fa-coins' },
  { id: 'hr', name: 'العاملون والمتطوعون', icon: 'fa-id-badge' },
  { id: 'board', name: 'مجلس الإدارة', icon: 'fa-landmark' },
  { id: 'general', name: 'مراسلات وعام', icon: 'fa-envelope' }
];

/* ---------------- النماذج الأساسية ---------------- */

const BASE = [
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
        kind: 'auto', key: 'preamble', text: (d) => `إنه في يوم ${d.meta.date ? dayDate(d.meta.date) : '..........'}، وفي تمام الساعة ${timeText(d.meta.time) || '......'}، انعقد اجتماع ${d.meta.kind || 'مجلس الإدارة'} لـ${ORG.org} ${ORG.reg}، وذلك ب${d.meta.place || 'مقر الجمعية'}، برئاسة السيد/ ${d.meta.chair || '..........'}، وبحضور كل من:`
      },
      { kind: 'table', key: 'attendees' },
      { kind: 'text', key: 'absent', label: 'المعتذرون عن الحضور', rows: 1, optional: true },
      { kind: 'text', key: 'opening', label: 'الافتتاح', rows: 2, optional: true },
      { kind: 'table', key: 'items', heading: 'جدول الأعمال والقرارات' },
      { kind: 'text', key: 'other', label: 'ما يستجد من أعمال', rows: 2, optional: true },
      { kind: 'auto', key: 'closing', text: (d) => `وقد انتهى الاجتماع في تمام الساعة ${timeText(d.meta.endTime) || '......'} من نفس اليوم.` }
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
      { kind: 'auto', key: 'to', bold: true, size: 'lg', align: 'right', text: (d) => `السيد/ ${d.meta.to || '........................'}${d.meta.toTitle ? '\n' + d.meta.toTitle : ''}` },
      { kind: 'auto', key: 'greeting', bold: true, align: 'center', text: () => 'تحية طيبة وبعد،،،' },
      { kind: 'auto', key: 'subject', bold: true, align: 'center', underline: true, text: (d) => `الموضوع: ${d.meta.subject || '........................'}` },
      { kind: 'text', key: 'body', label: 'نص الخطاب', rows: 8, plain: true },
      { kind: 'auto', key: 'regards', bold: true, align: 'center', text: () => 'وتفضلوا بقبول فائق الاحترام والتقدير،،،' }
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
    tables: { main: { free: true, numbered: true, totals: true, keepBlankRows: true, columns: [] } },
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

/** كل النماذج، مرتبة حسب التصنيف */
export const TEMPLATES = CATEGORIES.flatMap(c => [...BASE, ...LIBRARY].filter(t => t.category === c.id));

export const templateById = (id) => TEMPLATES.find(t => t.id === id);

/* =========================================================
   أعمدة الجداول وتخصيصها
   ========================================================= */

/** أنواع الأعمدة الحرة (الجدول المخصص، والأعمدة والجداول التي يضيفها المستخدم) */
export const FREE_TYPES = [
  ['text', 'نص'], ['long', 'نص طويل'], ['number', 'مبلغ + إجمالي'], ['count', 'عدد + إجمالي'],
  ['date', 'تاريخ'], ['check', 'خانة اختيار ☐'], ['sign', 'توقيع']
];
const FREE = {
  text: { type: 'text', width: 1.5 },
  long: { type: 'textarea', width: 2.6 },
  number: { type: 'number', money: true, total: true, width: 1.1 },
  count: { type: 'number', total: true, width: 0.8 },
  date: { type: 'date', width: 1.2 },
  check: { type: 'check', width: 0.6 },
  sign: { type: 'sign', width: 1.1 }
};

/** عرض العمود في الطباعة و Word و Excel */
export const WIDTHS = [['', 'تلقائي'], ['xs', 'ضيق جداً'], ['sm', 'ضيق'], ['md', 'متوسط'], ['lg', 'عريض'], ['xl', 'عريض جداً']];
const WIDTH_VAL = { xs: 0.5, sm: 0.8, md: 1.2, lg: 2, xl: 3 };

/** جدول يضيفه المستخدم كقسم إضافي في أي مستند */
const EXTRA_TABLE = { free: true, numbered: true, totals: true, keepBlankRows: true, columns: [] };

export function tableDefOf(t, key) {
  if (t.tables[key]) return t.tables[key];
  return /^x/.test(key) ? EXTRA_TABLE : null;
}
export const isFreeTable = (t, key) => !!(tableDefOf(t, key) || {}).free;

/** مفاتيح كل جداول المستند: جداول النموذج ثم الجداول المضافة */
export function tableKeysOf(t, d) {
  return [...Object.keys(t.tables), ...(((d && d.extraBlocks) || []).filter(b => b.kind === 'table').map(b => 'x' + b.id))];
}

function freeCol(c, extra) {
  const f = FREE[c.type] || FREE.text;
  return {
    key: c.key, label: c.label || '', type: f.type, money: !!f.money, total: !!f.total,
    width: WIDTH_VAL[c.width] || f.width, widthKey: c.width || '', hidden: !!c.hidden,
    center: f.type === 'check' || f.type === 'date', free: true, extra: !!extra, ftype: FREE[c.type] ? c.type : 'text'
  };
}

/** كل أعمدة الجدول بترتيب الحساب (تشمل المخفية) بعد تطبيق التخصيص */
export function allColumnsOf(t, d, key) {
  const def = tableDefOf(t, key);
  if (!def) return [];
  const data = ((d && d.tables) || {})[key] || {};
  if (def.free) return (data.columns || []).map(c => freeCol(c, false));
  const cfg = data.cfg || {};
  return [
    ...def.columns.map(c => {
      const o = cfg[c.key] || {};
      return { ...c, baseLabel: c.label, label: o.label ? o.label : c.label, hidden: !!o.hidden, width: WIDTH_VAL[o.width] || c.width || 1, widthKey: o.width || '' };
    }),
    ...(data.extra || []).map(c => freeCol(c, true))
  ];
}

function sortByOrder(all, order) {
  if (!Array.isArray(order) || !order.length) return all;
  const pos = new Map(order.map((k, i) => [k, i]));
  return all.map((c, i) => [c, pos.has(c.key) ? pos.get(c.key) : order.length + i]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
}

/** أعمدة الجدول بترتيب العرض (تشمل المخفية) */
export function orderedColumns(t, d, key) {
  const all = allColumnsOf(t, d, key);
  return isFreeTable(t, key) ? all : sortByOrder(all, ((((d && d.tables) || {})[key]) || {}).order);
}

/** الأعمدة الظاهرة بترتيب العرض */
export const columnsOf = (t, d, key) => orderedColumns(t, d, key).filter(c => !c.hidden);

export const paramsOf = (t, d) => {
  const p = {};
  (t.params || []).forEach(x => { p[x.key] = d.params && d.params[x.key] !== undefined && d.params[x.key] !== '' ? num(d.params[x.key]) : x.def; });
  return p;
};

/** عنوان العمود: نص ثابت، أو دالة في الإعدادات وبيانات المستند (مثل أسماء الموردين) */
export const labelOf = (c, p, meta = {}) => typeof c.label === 'function' ? c.label(p, meta) : c.label;
export const titleOf = (t, d) => (d.title && d.title.trim()) || t.autoTitle(d);
export const subtitleOf = (t, d) => (d.subtitle && d.subtitle.trim()) || (t.autoSubtitle ? t.autoSubtitle(d) : '');

/** قيم صف بعد الحسابات (الأعمدة بترتيب الحساب) */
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
 * حسابات جدول كامل: الصفوف المحسوبة، إجمالي كل قسم، الإجمالي العام، والملخص.
 * cols: الأعمدة الظاهرة بترتيب العرض (لكل منها title)، all: كل الأعمدة بترتيب الحساب
 */
export function computeTable(t, d, key) {
  const def = tableDefOf(t, key) || EXTRA_TABLE;
  const data = ((d.tables || {})[key]) || { sections: [] };
  const p = paramsOf(t, d);
  const all = allColumnsOf(t, d, key);
  all.forEach(c => { c.title = labelOf(c, p, d.meta || {}); });
  const ordered = def.free ? all : sortByOrder(all, data.order);
  const cols = ordered.filter(c => !c.hidden);
  const totalCols = all.filter(c => c.total);
  const zero = () => Object.fromEntries(totalCols.map(c => [c.key, 0]));
  const grand = zero();
  const sections = (data.sections || []).map(s => {
    const rows = (s.rows || []).map(r => computeRow(all, r || {}, p));
    const sub = zero();
    rows.forEach(r => totalCols.forEach(c => { sub[c.key] = r2(sub[c.key] + r[c.key]); }));
    totalCols.forEach(c => { grand[c.key] = r2(grand[c.key] + sub[c.key]); });
    return { title: s.title || '', rows, sub };
  });
  const summary = [];
  (def.summary || []).forEach(sm => summary.push(r2(sm.calc(grand, p, summary))));
  return {
    cols, all, ordered, p, sections, grand, summary, def,
    numbered: data.numbered ?? !!def.numbered,
    totals: data.totals ?? !!def.totals,
    keepBlank: data.keepBlank ?? !!def.keepBlankRows
  };
}

/** حسابات كل جداول المستند */
export function computeAll(t, d) {
  const out = {};
  tableKeysOf(t, d).forEach(k => { out[k] = computeTable(t, d, k); });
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

/* =========================================================
   عناصر النموذج: العناوين، النصوص التلقائية، الاستمارات، القوائم
   ========================================================= */

/** شكل المستند بعد التخصيص */
export function styleOf(t, d) {
  const s = (d && d.style) || {};
  return {
    orientation: s.orientation === 'portrait' || s.orientation === 'landscape' ? s.orientation : t.orientation,
    letterhead: s.letterhead !== false,
    theme: THEMES[s.theme] ? s.theme : 'navy',
    font: FONT_SCALES[s.font] ? s.font : 'md'
  };
}

/** مفتاح تسمية عنصر (لتغيير عنوان قسم أو جدول) */
export const labelKey = (item) => `${item.kind}.${item.key}`;
/** عنوان العنصر بعد تعديل المستخدم */
export function itemLabel(item, d) {
  const o = ((d && d.labels) || {})[labelKey(item)];
  return typeof o === 'string' && o.trim() ? o : (item.label || item.heading || '');
}

/** النص التلقائي: يُكتب من بيانات المستند، ويمكن للمستخدم استبداله بنص خاص أو حذفه */
export const autoKey = (item, i) => item.key || `a${i}`;
export const isAutoOverridden = (item, i, d) => typeof ((d && d.autoTexts) || {})[autoKey(item, i)] === 'string';
export function autoTextOf(item, i, d) {
  return isAutoOverridden(item, i, d) ? d.autoTexts[autoKey(item, i)] : item.text(d);
}

/** خيارات حقل استمارة (ثابتة في النموذج، أو محفوظة مع المستند مثل أسماء البرامج) */
export const optionsOf = (f, d) => f.optionsFrom ? ((((d && d.opts) || {})[f.optionsFrom]) || f.options || []) : (f.options || []);

const box = (on) => on ? '☑' : '☐';
/** قيمة حقل استمارة كما تُطبع */
export function formValue(f, v, d) {
  if (f.type === 'choice') return optionsOf(f, d).map(o => `${box(o === v)} ${o}`).join('      ');
  if (f.type === 'checks') { const set = Array.isArray(v) ? v : []; return optionsOf(f, d).map(o => `${box(set.includes(o))} ${o}`).join('      '); }
  if (v === undefined || v === null) return '';
  if (f.type === 'date') return shortDate(v);
  if (f.type === 'time') return timeText(v);
  return String(v);
}

export const listItems = (d, key) => (((d && d.lists) || {})[key]) || [];

/* =========================================================
   إنشاء مستند جديد
   ========================================================= */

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
    if (t.tables[k].free) tables[k].columns = src.columns || [];
  });
  const lists = {};
  const forms = {};
  t.layout.forEach(x => {
    if (x.kind === 'list') lists[x.key] = ((base.lists || {})[x.key]) || (x.defaults ? [...x.defaults] : ['']);
    if (x.kind === 'form') forms[x.key] = { ...(((base.forms || {})[x.key]) || {}) };
  });
  return {
    type, title: '', subtitle: '', ref: '', date: today, meta: base.meta || {}, params, tables,
    texts: base.texts || {}, forms, lists, opts: base.opts || {}, signatures
  };
}

/* =========================================================
   المستندات المحفوظة كنماذج
   ========================================================= */

const SYSTEM_FIELDS = ['_id', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy', 'createdByName', 'updatedByName', 'fromTemplate', 'fromTemplateName'];

/**
 * مستند محفوظ ← نموذج خاص يُنشأ منه مستندات جديدة.
 * يبقى الهيكل والتخصيص (الأعمدة، الأقسام، العناوين، الشكل، التوقيعات)،
 * ويمكن تفريغ بيانات الجداول والنصوص والحقول.
 */
export function templateFromDoc(src, { name, desc = '', category, clearTables = true, clearTexts = false, clearFields = false } = {}) {
  const t = templateById(src.type);
  if (!t) throw new Error('نموذج غير معروف');
  const out = clone(src);
  SYSTEM_FIELDS.forEach(k => { delete out[k]; });
  out.isTemplate = true;
  out.tpl = { name: String(name || titleOf(t, src)).trim(), desc: String(desc || '').trim(), category: category || t.category };
  out.ref = '';
  if (clearTables) {
    tableKeysOf(t, out).forEach(k => {
      const tb = out.tables[k];
      if (!tb) return;
      const keep = computeTable(t, out, k).keepBlank;
      tb.sections = (tb.sections || []).map(s => {
        const n = (s.rows || []).length;
        return { title: s.title || '', rows: blankRows(Math.max(1, Math.min(n, keep ? 40 : 3))) };
      });
      if (!tb.sections.length) tb.sections = [{ title: '', rows: blankRows(3) }];
    });
  }
  if (clearTexts) {
    out.texts = {};
    Object.keys(out.lists || {}).forEach(k => { out.lists[k] = ['']; });
    (out.extraBlocks || []).forEach(b => { if (b.kind === 'text') b.text = ''; if (b.kind === 'list') b.items = ['']; });
  }
  if (clearFields) {
    out.meta = newDocument(src.type).meta;
    out.forms = {};
    (out.extraMeta || []).forEach(x => { x.value = ''; });
  }
  return out;
}

/** نموذج خاص ← مستند جديد بتاريخ اليوم */
export function docFromTemplate(tplDoc, { today } = {}) {
  const out = clone(tplDoc);
  SYSTEM_FIELDS.forEach(k => { delete out[k]; });
  delete out.isTemplate;
  delete out.tpl;
  out.date = today || new Date().toISOString().slice(0, 10);
  out.ref = '';
  if (tplDoc._id) out.fromTemplate = tplDoc._id;
  if (tplDoc.tpl && tplDoc.tpl.name) out.fromTemplateName = tplDoc.tpl.name;
  return out;
}

/* =========================================================
   تحويل المستند إلى نموذج للطباعة والتصدير
   ========================================================= */

function signaturesOf(d, settings = {}) {
  return (d.signatures || []).map(s => {
    let name = s.name || '';
    if (!name && s.from === 'chairman') name = settings.chairman || '';
    if (!name && s.from && s.from.startsWith('meta.')) name = (d.meta || {})[s.from.slice(5)] || '';
    if (!name && s.from && s.from.startsWith('form.')) { const [, k, f] = s.from.split('.'); name = (((d.forms || {})[k]) || {})[f] || ''; }
    return { label: s.label, name };
  });
}

function metaItems(t, d) {
  return (t.meta || []).map(f => {
    let v = (d.meta || {})[f.key];
    if (f.type === 'date') v = dayDate(v);
    else if (f.type === 'month') v = monthLabel(v);
    else if (f.type === 'time') v = timeText(v);
    return [f.label, v ?? ''];
  });
}

const hasValue = (v) => Array.isArray(v) ? v.length > 0 : typeof v === 'boolean' ? v : String(v ?? '').trim() !== '';

function tableModel(t, d, key) {
  const { cols, all, p, sections, grand, summary, def, numbered, totals, keepBlank } = computeTable(t, d, key);
  const columns = [
    ...(numbered ? [{ label: 'م', width: 0.4, num: true }] : []),
    ...cols.map(c => ({
      label: c.title, width: c.width || 1, num: c.type === 'number' || !!c.calc, money: !!c.money,
      center: !!c.center || c.type === 'date' || c.type === 'sign' || c.type === 'check', strong: !!c.strong, ltr: !!c.ltr
    }))
  ];
  const off = numbered ? 1 : 0;
  const idx = Object.fromEntries(cols.map((c, i) => [c.key, i + off]));
  const firstTotal = cols.findIndex(c => c.total);
  const labelSpan = firstTotal < 0 ? columns.length : firstTotal + off;
  const inputCols = all.filter(c => !c.calc && c.type !== 'sign');
  const ids = (expr) => String(expr).match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
  // معادلة Excel فقط إذا كانت كل الأعمدة التي تعتمد عليها ظاهرة
  const canFormula = (expr) => ids(expr).every(id => id in idx || id in p);
  const toExcel = (expr, X) => expr.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (id) => {
    if (id in idx) return X.c(idx[id]);
    if (id in p) return String(p[id]);
    return id;
  });
  const data = (d.tables || {})[key] || { sections: [] };

  const rows = [];
  let n = 0;
  const subIds = [];
  sections.forEach((s, si) => {
    const srcRows = ((data.sections || [])[si] || {}).rows || [];
    // الصفوف الفارغة لا تُطبع (إلا في الكشوف التي تُملأ باليد مثل كشف الحضور)
    const kept = s.rows.map((r, ri) => ({ r, ri, src: srcRows[ri] || {} }))
      .filter(x => keepBlank || inputCols.some(c => hasValue(x.src[c.key])));
    if (def.sectioned && s.title) rows.push({ type: 'section', cells: [{ v: s.title, span: columns.length }] });
    const sids = [];
    kept.forEach(({ r, ri, src }, k) => {
      const id = `s${si}r${ri}`;
      sids.push(id);
      n += 1;
      const cells = numbered ? [{ v: n }] : [];
      cols.forEach(c => {
        if (c.calc) cells.push({ v: r[c.key], f: c.xf && canFormula(c.xf) ? (X) => toExcel(c.xf, X) : undefined });
        else if (c.type === 'number') {
          const raw = src[c.key];
          cells.push({ v: raw === '' || raw === undefined || raw === null ? null : r[c.key] });
        } else if (c.type === 'date') cells.push({ v: dayDate(r[c.key]) });
        else if (c.type === 'sign') cells.push({ v: '' });
        else if (c.type === 'check') cells.push({ v: box(!!r[c.key]) });
        else cells.push({ v: r[c.key] });
      });
      rows.push({ type: 'data', id, stripe: k % 2 === 1, cells });
    });
    if (def.sectionTotals && data.totals !== false && firstTotal >= 0) {
      const id = `sub${si}`;
      subIds.push(id);
      const label = `الإجمالي (${si + 1})${s.title ? ' — ' + s.title : ''}`;
      rows.push({ type: 'subtotal', id, cells: totalsCells(cols, off, labelSpan, label, s.sub, (ci) => sids.length ? (X) => `SUM(${X.range(ci, sids[0], sids[sids.length - 1])})` : () => '0') });
    }
  });
  const allIds = rows.filter(r => r.type === 'data').map(r => r.id);
  if (totals && firstTotal >= 0) {
    rows.push({
      type: 'total', id: 'grand',
      cells: totalsCells(cols, off, labelSpan, def.totalLabel || 'الإجمالي', grand, (ci) => def.sectionTotals
        ? (subIds.length ? (X) => subIds.map(id => X.c(ci, id)).join('+') : () => '0')
        : (allIds.length ? (X) => `SUM(${X.range(ci, allIds[0], allIds[allIds.length - 1])})` : () => '0'))
    });
    // الملخص (مثل المصاريف الإدارية) تحت أول عمود إجمالي من أعمدة النموذج
    const vc = cols.findIndex(c => c.total && !c.extra);
    if (vc >= 0) {
      const valueCol = vc + off;
      (def.summary || []).forEach((sm, i) => {
        rows.push({
          type: 'total', id: `sum${i}`,
          cells: [...(valueCol > 0 ? [{ v: sm.label(p), span: valueCol }] : []), { v: summary[i], money: true, f: (X) => sm.xf(X, valueCol, p) },
            ...Array(columns.length - valueCol - 1).fill(0).map(() => ({ v: '' }))]
        });
      });
    }
  }
  return { kind: 'table', columns, rows };
}

function totalsCells(cols, off, labelSpan, label, values, formula) {
  const cells = labelSpan > 0 ? [{ v: label, span: labelSpan }] : [];
  for (let i = Math.max(0, labelSpan - off); i < cols.length; i++) {
    const c = cols[i];
    if (c.total) cells.push({ v: values[c.key], money: !!c.money, f: formula(i + off) });
    else cells.push({ v: '' });
  }
  return cells;
}

/** كتل عنصر من عناصر النموذج */
function itemBlocks(t, d, item, i) {
  if (item.kind === 'auto') {
    const text = autoTextOf(item, i, d);
    if (!String(text || '').trim()) return [];
    return [{ kind: 'para', text, bold: !!item.bold, align: item.align || 'justify', size: item.size, underline: !!item.underline }];
  }
  if (item.kind === 'text') {
    const text = (d.texts || {})[item.key] || '';
    if (!text.trim()) return [];
    const head = item.plain || item.noHeading ? '' : itemLabel(item, d);
    return [...(head ? [{ kind: 'heading', text: head }] : []), { kind: 'para', text, align: 'justify', size: item.plain ? 'lg' : undefined }];
  }
  if (item.kind === 'table') {
    const tm = tableModel(t, d, item.key);
    if (!tm.columns.length || (item.optional && !tm.rows.some(r => r.type === 'data'))) return [];
    const head = itemLabel(item, d);
    return [...(head ? [{ kind: 'heading', text: head }] : []), tm];
  }
  if (item.kind === 'form') {
    const vals = ((d.forms || {})[item.key]) || {};
    const head = itemLabel(item, d);
    return [...(head ? [{ kind: 'heading', text: head }] : []), {
      kind: 'fields', cols: item.cols || 2,
      items: item.fields.map(f => ({ label: f.label, value: formValue(f, vals[f.key], d), wide: !!f.wide || f.type === 'textarea' || f.type === 'checks', ltr: !!f.ltr, tall: f.type === 'textarea' }))
    }];
  }
  if (item.kind === 'list') {
    const items = listItems(d, item.key).map(x => String(x || '').trim()).filter(Boolean);
    if (!items.length) return [];
    const head = item.noHeading ? '' : itemLabel(item, d);
    return [...(head ? [{ kind: 'heading', text: head }] : []), { kind: 'bullets', items, ordered: item.ordered !== false, leads: item.lead ? items.map((_, k) => `${item.lead} (${k + 1}):`) : null }];
  }
  return [];
}

/** كتل قسم أضافه المستخدم */
function extraBlockModel(t, d, xb) {
  const head = String(xb.title || '').trim();
  const H = head ? [{ kind: 'heading', text: head }] : [];
  if (xb.kind === 'text') { const text = String(xb.text || ''); return text.trim() ? [...H, { kind: 'para', text, align: 'justify' }] : H; }
  if (xb.kind === 'table') { const tm = tableModel(t, d, 'x' + xb.id); return tm.columns.length ? [...H, tm] : H; }
  if (xb.kind === 'list') {
    const items = (xb.items || []).map(x => String(x || '').trim()).filter(Boolean);
    return items.length ? [...H, { kind: 'bullets', items, ordered: !!xb.ordered }] : H;
  }
  if (xb.kind === 'pagebreak') return [{ kind: 'pagebreak' }];
  return [];
}

/** الشهادات: صفحة لكل اسم (أو شهادة واحدة فارغة) */
function certificateModel(t, d, model) {
  const pages = t.certPages(d, computeAll(t, d));
  const blocks = [];
  pages.forEach((pg, i) => {
    if (i) blocks.push({ kind: 'pagebreak' });
    blocks.push({ kind: 'cert', ...pg, signatures: model.signatures });
  });
  const sub = subtitleOf(t, d);
  return {
    blocks, signatures: [], showTitle: false, subtitle: '', docLine: {}, certificate: true, pageBorder: true, noFooter: true,
    // في Excel: قائمة الأسماء بدلاً من صفحات الشهادات
    xlsxBlocks: [...(sub ? [{ kind: 'para', text: sub, align: 'center' }] : []), tableModel(t, d, 'main')]
  };
}

/** سطر التذييل في كل صفحة: اسم الجمعية + العنوان والتليفون من الإعدادات */
export function footerTextOf(settings = {}) {
  return [ORG.org + ' — ' + ORG.reg, settings.orgAddress, settings.orgPhone ? 'ت: ' + settings.orgPhone : ''].filter(Boolean).join('   •   ');
}

/** المستند ← نموذج موحد للطباعة وWord وExcel */
export function documentModel(d, settings = {}) {
  const t = templateById(d.type);
  if (!t) throw new Error('نموذج غير معروف');
  const st = styleOf(t, d);
  const model = {
    orientation: st.orientation, theme: st.theme, font: st.font, letterhead: st.letterhead,
    palette: THEMES[st.theme], fontScale: FONT_SCALES[st.font],
    header: ORG,
    docLine: { ref: d.ref || '', date: shortDate(d.date || '') },
    title: titleOf(t, d),
    showTitle: !t.hideTitle,
    subtitle: t.hideTitle ? '' : subtitleOf(t, d),
    sheetName: t.name,
    blocks: [],
    signatures: signaturesOf(d, settings),
    footer: footerTextOf(settings)
  };
  if (t.certificate) return Object.assign(model, certificateModel(t, d, model));
  const blocks = model.blocks;
  // حقول البيانات تظهر في العنوان عادةً؛ ما عليه showInDoc والحقول الإضافية تُعرض كسطر بيانات
  const shown = [
    ...metaItems(t, d).filter((_, i) => t.meta[i].showInDoc),
    ...(d.extraMeta || []).filter(x => x && String(x.label || '').trim() && hasValue(x.value)).map(x => [x.label, x.value])
  ];
  if (shown.length) blocks.push({ kind: 'meta', items: shown });
  t.layout.forEach((item, i) => blocks.push(...itemBlocks(t, d, item, i)));
  // سطر الإجمالي بالحروف يتبع جداول النموذج، ثم الأقسام التي أضافها المستخدم
  if (t.footer) t.footer(d, computeAll(t, d)).forEach(text => blocks.push({ kind: 'para', text, bold: true, box: true }));
  (d.extraBlocks || []).forEach(xb => blocks.push(...extraBlockModel(t, d, xb)));
  return model;
}

/** اسم ملف آمن */
export function fileNameOf(d) {
  const t = templateById(d.type);
  const base = t ? titleOf(t, d) : 'مستند';
  return base.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) || 'مستند';
}

/* =========================================================
   HTML للطباعة والمعاينة
   ========================================================= */

/** متغيرات CSS لألوان المستند وحجم خطه (للطباعة والمعاينة والمحرر) */
export function themeVars(theme = 'navy', font = 'md') {
  const p = THEMES[theme] || THEMES.navy;
  return `--dp-primary:#${p.primary};--dp-tint:#${p.tint};--dp-zebra:#${p.zebra};--dp-sub:#${p.sub};--dp-grand:#${p.grand};--dp-accent:#${p.accent};--dp-box:#${p.box};--fs:${FONT_SCALES[font] || 1}`;
}

const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });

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

const signsHTML = (signs) => signs.length ? `<div class="dp-signs">${signs.map(s => `<div><b>${escH(s.label)}</b><i></i><span>${escH(s.name || '')}</span></div>`).join('')}</div>` : '';

/** جدول حقول الاستمارة: عنوان الحقل وقيمته، حقلان في كل صف */
export function fieldsHTML(b) {
  const one = b.cols === 1;
  const cell = (it, span) => `<th>${escH(it.label)}</th><td${span > 1 ? ` colspan="${span}"` : ''}${it.tall ? ' class="tall"' : ''}${it.ltr ? ' dir="ltr"' : ''}>${escH(it.value).replace(/\n/g, '<br>')}</td>`;
  const rows = fieldRows(b.items, one ? 1 : 2).map(r => `<tr>${r.map(x => cell(x.item, one ? 1 : x.span)).join('')}</tr>`).join('');
  const colgroup = one ? '<col style="width:26%"><col>' : '<col style="width:16%"><col style="width:34%"><col style="width:16%"><col style="width:34%">';
  return `<table class="dp-fields"><colgroup>${colgroup}</colgroup><tbody>${rows}</tbody></table>`;
}

function listHTML(b) {
  return `<div class="dp-list">${b.items.map((x, i) => `<p class="dp-li"><span class="dp-li-m${b.leads ? ' lead' : ''}">${b.leads ? escH(b.leads[i]) : b.ordered ? `${i + 1}.` : '•'}</span><span>${escH(x).replace(/\n/g, '<br>')}</span></p>`).join('')}</div>`;
}

/** صفحة شهادة */
export function certHTML(b, m = {}, logo = 'images/doc-logo.png') {
  const h = m.header || ORG;
  const head = m.letterhead !== false ? `<div class="dp-cert-head">${logo ? `<img class="dp-cert-logo" src="${logo}" alt="" onerror="this.remove()">` : ''}<div class="dp-cert-org">${escH(h.org)}</div><div class="dp-cert-reg">${escH(h.reg)} — ${escH(h.ministry || '')}</div></div>` : '';
  return `<section class="dp-cert"><div class="dp-cert-frame">${head}
      <h2 class="dp-cert-title">${escH(b.title)}</h2>
      ${b.intro ? `<p class="dp-cert-intro">${escH(b.intro)}</p>` : ''}
      <p class="dp-cert-name">${b.name ? escH(b.name) : '<span class="dp-cert-blank"></span>'}</p>
      ${b.text ? `<p class="dp-cert-text">${escH(b.text)}</p>` : ''}
      ${b.date ? `<p class="dp-cert-date">${escH(b.date)}</p>` : ''}
      ${signsHTML((b.signatures || []).filter(s => s.label))}
    </div></section>`;
}

export function modelHTML(m, { logo = 'images/doc-logo.png' } = {}) {
  const fmt = (cell, col) => {
    const v = cell.v;
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number') return (cell.money ?? col.money) ? nf2.format(v) : nf.format(v);
    return escH(v).replace(/\n/g, '<br>');
  };
  const parts = [];
  if (m.letterhead !== false && !m.certificate) parts.push(letterheadHTML(m, logo));
  parts.push(doclineHTML(m.docLine));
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
    } else if (b.kind === 'fields') parts.push(fieldsHTML(b));
    else if (b.kind === 'bullets') parts.push(listHTML(b));
    else if (b.kind === 'pagebreak') parts.push('<div class="dp-pagebreak" aria-hidden="true"></div>');
    else if (b.kind === 'cert') parts.push(certHTML(b, m, logo));
    else if (b.kind === 'table') {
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
  parts.push(signsHTML((m.signatures || []).filter(s => s.label)));
  if (m.footer && !m.noFooter) parts.push(`<div class="dp-footer">${escH(m.footer)}</div>`);
  const cls = ['doc-print', m.orientation === 'portrait' ? 'portrait' : 'landscape', m.certificate ? 'is-cert' : '', m.letterhead === false && !m.certificate ? 'no-head' : ''].filter(Boolean).join(' ');
  return `<div class="${cls}" style="${themeVars(m.theme, m.font)}">${parts.join('')}</div>`;
}

/* =========================================================
   مصغّر النموذج (للمعرض)
   ========================================================= */

/** صورة SVG مصغّرة تمثل شكل النموذج الحقيقي: الاتجاه، الترويسة، الجداول والاستمارات */
export function thumbSVG(t, color) {
  const c = color || t.color;
  const land = t.orientation !== 'portrait';
  const W = land ? 150 : 106, H = land ? 106 : 150;
  const pad = 9;
  const parts = [`<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="4" fill="#fff" stroke="#cbd5e1"/>`];
  const bar = (x, y, w, h, fill, rx = h / 2) => parts.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, w).toFixed(1)}" height="${h}" rx="${rx}" fill="${fill}"/>`);

  if (t.certificate) {
    parts.push(`<rect x="5" y="5" width="${W - 10}" height="${H - 10}" fill="none" stroke="${c}" stroke-width="2"/><rect x="8.5" y="8.5" width="${W - 17}" height="${H - 17}" fill="none" stroke="#${BRAND.maroon}" stroke-width=".7"/>`);
    parts.push(`<circle cx="${W / 2}" cy="19" r="5.5" fill="#${BRAND.maroon}" opacity=".85"/>`);
    bar(W / 2 - 18, 28, 36, 2.6, '#94a3b8');
    bar(W / 2 - 30, 36, 60, 7, c);
    bar(W / 2 - 24, 50, 48, 2.4, '#94a3b8');
    bar(W / 2 - 34, 58, 68, 5, `#${BRAND.maroon}`);
    bar(W / 2 - 40, 69, 80, 2.4, '#cbd5e1');
    bar(W / 2 - 30, 75, 60, 2.4, '#cbd5e1');
    [W * 0.72, W * 0.28].forEach(x => { bar(x - 11, H - 21, 22, 2.4, '#475569'); bar(x - 13, H - 15, 26, 1, '#cbd5e1', 0); });
    return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join('')}</svg>`;
  }

  // ترويسة: نص يميناً وشعار في المنتصف واسم إنجليزي يساراً
  bar(W - pad - 34, pad, 34, 4, `#${BRAND.maroon}`, 2);
  bar(W - pad - 26, pad + 7, 26, 2.5, '#94a3b8', 1.2);
  parts.push(`<circle cx="${W / 2}" cy="${pad + 5}" r="5" fill="#${BRAND.maroon}" opacity=".85"/>`);
  bar(pad, pad + 2, 22, 3, '#94a3b8', 1.5);
  bar(pad, pad + 14, W - pad * 2, 1.4, `#${BRAND.maroon}`, 0);
  let y = pad + 22;
  if (!t.hideTitle) { bar(W / 2 - 28, y, 56, 5, c, 2.5); y += 11; }
  const x0 = pad, x1 = W - pad, width = x1 - x0;
  const bottom = H - 22;
  const lastTable = t.layout.map(x => x.kind).lastIndexOf('table');
  t.layout.forEach((it, idx) => {
    if (y > bottom - 6) return;
    if (it.kind === 'auto' || it.kind === 'text') {
      const n = it.kind === 'text' ? (it.plain ? 6 : 2) : 1;
      for (let i = 0; i < n && y < bottom - 3; i++) {
        const w = width * (it.align === 'center' ? 0.5 : (i === n - 1 && n > 1 ? 0.65 : 1));
        bar(it.align === 'center' ? (W - w) / 2 : x1 - w, y, w, 2.6, it.kind === 'auto' ? '#64748b' : '#cbd5e1', 1.3);
        y += 5.5;
      }
      y += 2;
    } else if (it.kind === 'form') {
      const half = width / 2;
      const rowsN = Math.min(Math.ceil(it.fields.length / 2), 4);
      for (let i = 0; i < rowsN && y < bottom - 6; i++) {
        [0, 1].forEach(k => {
          const xr = x1 - k * half;
          parts.push(`<rect x="${(xr - half * 0.34).toFixed(1)}" y="${y.toFixed(1)}" width="${(half * 0.34).toFixed(1)}" height="6" fill="#${BRAND.navyTint}" stroke="#cbd5e1" stroke-width=".5"/><rect x="${(xr - half).toFixed(1)}" y="${y.toFixed(1)}" width="${(half * 0.66).toFixed(1)}" height="6" fill="#fff" stroke="#cbd5e1" stroke-width=".5"/>`);
        });
        y += 6;
      }
      y += 4;
    } else if (it.kind === 'list') {
      for (let i = 0; i < 3 && y < bottom - 3; i++) {
        parts.push(`<circle cx="${x1 - 1.5}" cy="${(y + 1.3).toFixed(1)}" r="1.4" fill="${c}"/>`);
        bar(x0 + width * 0.18, y, width * 0.82 - 5, 2.6, '#cbd5e1', 1.3);
        y += 5.5;
      }
      y += 2;
    } else if (it.kind === 'table') {
      const def = t.tables[it.key];
      const cols = def.free ? [0.4, 1.5, 1.5, 1.5, 1] : [...(def.numbered ? [0.4] : []), ...def.columns.map(cc => cc.width || 1)];
      const tw = cols.reduce((s, x) => s + x, 0);
      const rowH = land ? 6.5 : 7;
      const room = Math.floor((bottom - y - rowH - 1) / rowH);
      const rowsN = Math.max(1, idx === lastTable ? room : Math.min(3, room));
      parts.push(`<rect x="${x0}" y="${y.toFixed(1)}" width="${width}" height="${rowH + 1}" fill="#${BRAND.navy}"/>`);
      for (let i = 0; i < rowsN; i++) {
        const ry = y + rowH + 1 + i * rowH;
        const sec = def.sectioned && (i === 0 || i === 4);
        const tot = (def.sectionTotals && i === 3) || (def.totals && i === rowsN - 1 && rowsN > 2);
        parts.push(`<rect x="${x0}" y="${ry.toFixed(1)}" width="${width}" height="${rowH}" fill="${sec ? '#' + BRAND.navyTint : tot ? '#' + BRAND.grand : i % 2 ? '#' + BRAND.zebra : '#fff'}" stroke="#cbd5e1" stroke-width=".5"/>`);
      }
      let x = x1;
      cols.forEach((cw, i) => {
        x -= cw / tw * width;
        if (i < cols.length - 1) parts.push(`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + rowH + 1 + rowsN * rowH).toFixed(1)}" stroke="#cbd5e1" stroke-width=".5"/>`);
      });
      y += rowH + 1 + rowsN * rowH + 5;
    }
  });
  // التوقيعات
  const signs = Math.min(3, (t.signatures || []).length || 1);
  for (let i = 0; i < signs; i++) {
    const cx = W - pad - (i + 0.5) * ((W - pad * 2) / signs);
    bar(cx - 12, H - pad - 8, 24, 2.4, '#475569', 1.2);
    bar(cx - 14, H - pad - 2, 28, 1, '#cbd5e1', 0);
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join('')}</svg>`;
}
