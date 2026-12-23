/* =========================================================
   مكتبة النماذج الإضافية: كشوف الحضور، خطط الفعاليات، الزيارات، التقييم،
   الاستمارات، الشهادات، الإيصالات، عروض الأسعار، الجرد، الدعوات،
   القرارات، شؤون العاملين والمتطوعين، المذكرات والمحاضر
   (تعريفات فقط — المحرك في doctemplates.js)
   ========================================================= */
import { amountInWords } from './finance.js';
import { ORG, dayDate, shortDate, longDate, timeText, num, blankRows, moneyStr, rowsCount } from './docutil.js';

const dots = (v, n = 24) => (v && String(v).trim()) || '.'.repeat(n);
/** صيغة المذكر أو المؤنث حسب حقل "النوع" */
const G = (d, male, female) => (d.meta && d.meta.gender === 'أنثى') ? female : male;
const form = (d, key) => ((d.forms || {})[key]) || {};
const when = (iso) => iso ? dayDate(iso) : '..........';

export const LIBRARY = [
  /* ---------------- البرامج والأنشطة ---------------- */
  {
    id: 'attendance-sheet', category: 'programs',
    name: 'كشف حضور وتوقيع',
    desc: 'لنشاط أو تدريب أو اجتماع: الاسم والصفة والتليفون والتوقيع، ويُطبع بصفوف فارغة للتوقيع باليد',
    icon: 'fa-clipboard-user', color: '#0891b2', orientation: 'portrait',
    meta: [
      { key: 'kind', label: 'نوع الكشف', type: 'select', options: ['كشف حضور نشاط', 'كشف حضور تدريب / ورشة عمل', 'كشف حضور اجتماع', 'كشف حضور الجمعية العمومية'] },
      { key: 'topic', label: 'النشاط / الموضوع', type: 'text', wide: true, placeholder: 'مثال: ورشة عمل مهارات التواصل' },
      { key: 'date', label: 'التاريخ', type: 'date' },
      { key: 'place', label: 'المكان', type: 'text' },
      { key: 'lead', label: 'المدرب / المسؤول', type: 'text' }
    ],
    autoTitle: (d) => `${d.meta.kind || 'كشف حضور'}${d.meta.topic ? ': ' + d.meta.topic : ''}`,
    autoSubtitle: (d) => [d.meta.date ? dayDate(d.meta.date) : '', d.meta.place, d.meta.lead ? 'المسؤول: ' + d.meta.lead : ''].filter(Boolean).join(' — '),
    layout: [{ kind: 'table', key: 'main' }],
    tables: {
      main: {
        numbered: true, keepBlankRows: true,
        columns: [
          { key: 'name', label: 'الاسم', type: 'text', width: 2.4 },
          { key: 'role', label: 'الصفة / الجهة', type: 'text', width: 1.5 },
          { key: 'phone', label: 'التليفون', type: 'text', width: 1.3, center: true, ltr: true },
          { key: 'sign', label: 'التوقيع', type: 'sign', width: 1.4 }
        ]
      }
    },
    figure: (d) => ({ label: 'الأسماء', value: String(rowsCount(d)) }),
    signatures: [{ label: 'المسؤول عن النشاط', from: 'meta.lead' }, { label: 'مدير الجمعية' }],
    blank: ({ today }) => ({ meta: { kind: 'كشف حضور نشاط', date: today, place: 'مقر الجمعية' }, tables: { main: { sections: [{ title: '', rows: blankRows(20) }] } } })
  },

  {
    id: 'event-plan', category: 'programs',
    name: 'خطة فعالية / نشاط',
    desc: 'يوم ترفيهي أو احتفال أو رحلة: الأهداف، البرنامج الزمني بالفقرات والمسؤولين، والميزانية التقديرية',
    icon: 'fa-calendar-day', color: '#ea580c', orientation: 'portrait',
    meta: [
      { key: 'event', label: 'اسم الفعالية', type: 'text', wide: true, placeholder: 'مثال: الاحتفال بيوم اليتيم' },
      { key: 'date', label: 'التاريخ', type: 'date' },
      { key: 'place', label: 'المكان', type: 'text' },
      { key: 'target', label: 'الفئة المستهدفة', type: 'text' },
      { key: 'count', label: 'العدد المتوقع', type: 'number' },
      { key: 'lead', label: 'منسق الفعالية', type: 'text' }
    ],
    autoTitle: (d) => `خطة ${d.meta.event || 'فعالية'}`,
    autoSubtitle: (d) => [d.meta.date ? dayDate(d.meta.date) : '', d.meta.place].filter(Boolean).join(' — '),
    layout: [
      { kind: 'auto', key: 'facts', text: (d) => `الفئة المستهدفة: ${dots(d.meta.target, 12)}     العدد المتوقع: ${dots(d.meta.count, 5)}     منسق الفعالية: ${dots(d.meta.lead, 12)}` },
      { kind: 'text', key: 'goals', label: 'أهداف الفعالية', rows: 3 },
      { kind: 'table', key: 'schedule', heading: 'البرنامج الزمني' },
      { kind: 'table', key: 'budget', heading: 'الميزانية التقديرية' },
      { kind: 'text', key: 'notes', label: 'ملاحظات وتعليمات', rows: 2, optional: true }
    ],
    tables: {
      schedule: {
        columns: [
          { key: 'time', label: 'الوقت', type: 'text', width: 0.9, center: true },
          { key: 'item', label: 'الفقرة', type: 'textarea', width: 2.6 },
          { key: 'owner', label: 'المسؤول', type: 'text', width: 1.3 },
          { key: 'tools', label: 'الأدوات والمستلزمات', type: 'textarea', width: 2 }
        ]
      },
      budget: {
        numbered: true, totals: true, totalLabel: 'إجمالي التكلفة',
        columns: [
          { key: 'item', label: 'البند', type: 'textarea', width: 3 },
          { key: 'count', label: 'العدد', type: 'number', width: 0.8 },
          { key: 'price', label: 'السعر', type: 'number', money: true, width: 1.1 },
          { key: 'amount', label: 'المبلغ', calc: (r) => r.count * r.price, xf: 'count*price', money: true, total: true, width: 1.3, strong: true }
        ]
      }
    },
    figure: (d, c) => ({ label: 'التكلفة التقديرية', value: moneyStr(c.budget.grand.amount), money: true }),
    footer: (d, c) => c.budget.grand.amount ? [`إجمالي التكلفة التقديرية: ${moneyStr(c.budget.grand.amount)} — ${amountInWords(c.budget.grand.amount)}`] : [],
    signatures: [{ label: 'منسق الفعالية', from: 'meta.lead' }, { label: 'مدير الجمعية' }],
    blank: ({ today }) => ({
      meta: { date: today, place: 'مقر الجمعية', target: 'أطفال الجمعية' },
      tables: {
        schedule: { sections: [{ title: '', rows: [{ time: '10:00', item: 'الاستقبال وتسجيل الحضور' }, { time: '10:30', item: 'الافتتاح والكلمة الترحيبية' }, {}, {}] }] },
        budget: { sections: [{ title: '', rows: [{ item: 'وجبات وضيافة' }, { item: 'هدايا وجوائز' }, { item: 'انتقالات' }] }] }
      }
    })
  },

  {
    id: 'visit-report', category: 'programs',
    name: 'تقرير زيارة ميدانية',
    desc: 'متابعة مكان نشاط أو أسرة أو جهة شريكة: الملاحظات ونقاط القوة والتحديات والإجراءات المطلوبة',
    icon: 'fa-map-location-dot', color: '#65a30d', orientation: 'portrait',
    meta: [
      { key: 'place', label: 'مكان / جهة الزيارة', type: 'text', wide: true },
      { key: 'date', label: 'تاريخ الزيارة', type: 'date' },
      { key: 'visitor', label: 'القائم بالزيارة', type: 'text' },
      { key: 'purpose', label: 'الغرض من الزيارة', type: 'select', options: ['متابعة دورية', 'تقييم نشاط', 'زيارة أسرة', 'زيارة جهة شريكة', 'أخرى'] }
    ],
    autoTitle: (d) => `تقرير زيارة${d.meta.place ? ' — ' + d.meta.place : ''}`,
    autoSubtitle: (d) => [d.meta.date ? dayDate(d.meta.date) : '', d.meta.purpose].filter(Boolean).join(' — '),
    layout: [
      { kind: 'text', key: 'observations', label: 'ما تم ملاحظته', rows: 4 },
      { kind: 'text', key: 'strengths', label: 'نقاط القوة', rows: 2, optional: true },
      { kind: 'text', key: 'challenges', label: 'التحديات والصعوبات', rows: 2, optional: true },
      { kind: 'table', key: 'actions', heading: 'الإجراءات المطلوبة', optional: true },
      { kind: 'text', key: 'recommendations', label: 'التوصيات', rows: 2, optional: true }
    ],
    tables: {
      actions: {
        numbered: true,
        columns: [
          { key: 'action', label: 'الإجراء', type: 'textarea', width: 3 },
          { key: 'owner', label: 'المسؤول', type: 'text', width: 1.3 },
          { key: 'due', label: 'الموعد', type: 'date', width: 1.3 },
          { key: 'status', label: 'الحالة', type: 'select', options: ['لم يبدأ', 'جارٍ', 'تم'], width: 0.9, center: true }
        ]
      }
    },
    figure: (d) => ({ label: 'الإجراءات المطلوبة', value: String(rowsCount(d, 'actions')) }),
    signatures: [{ label: 'القائم بالزيارة', from: 'meta.visitor' }, { label: 'مدير الجمعية' }],
    blank: ({ today }) => ({ meta: { date: today, purpose: 'متابعة دورية' }, tables: { actions: { sections: [{ title: '', rows: blankRows(2) }] } } })
  },

  {
    id: 'evaluation-form', category: 'programs',
    name: 'استمارة تقييم نشاط / تدريب',
    desc: 'يملؤها المشاركون: تقييم كل بند من ممتاز إلى ضعيف بخانات اختيار، وما أعجبهم ومقترحاتهم',
    icon: 'fa-star-half-stroke', color: '#ca8a04', orientation: 'portrait',
    meta: [
      { key: 'activity', label: 'النشاط / التدريب', type: 'text', wide: true },
      { key: 'date', label: 'التاريخ', type: 'date' },
      { key: 'lead', label: 'المدرب / الميسر', type: 'text' }
    ],
    autoTitle: (d) => `استمارة تقييم${d.meta.activity ? ': ' + d.meta.activity : ''}`,
    autoSubtitle: (d) => [d.meta.date ? dayDate(d.meta.date) : '', d.meta.lead ? 'المدرب: ' + d.meta.lead : ''].filter(Boolean).join(' — '),
    layout: [
      { kind: 'auto', key: 'intro', text: () => 'رأيك يهمنا لتحسين أنشطتنا. ضع علامة (✓) في الخانة المناسبة أمام كل بند:' },
      { kind: 'table', key: 'main' },
      {
        kind: 'form', key: 'open', heading: 'رأيك بكلماتك', cols: 1,
        fields: [
          { key: 'liked', label: 'أكثر ما أعجبك', type: 'textarea' },
          { key: 'improve', label: 'مقترحات للتحسين', type: 'textarea' },
          { key: 'name', label: 'الاسم (اختياري)' }
        ]
      }
    ],
    tables: {
      main: {
        numbered: true, keepBlankRows: true,
        columns: [
          { key: 'item', label: 'البند', type: 'textarea', width: 3.4 },
          { key: 'r5', label: 'ممتاز', type: 'check', width: 0.75 },
          { key: 'r4', label: 'جيد جداً', type: 'check', width: 0.75 },
          { key: 'r3', label: 'جيد', type: 'check', width: 0.75 },
          { key: 'r2', label: 'مقبول', type: 'check', width: 0.75 },
          { key: 'r1', label: 'ضعيف', type: 'check', width: 0.75 }
        ]
      }
    },
    figure: (d) => ({ label: 'بنود التقييم', value: String(rowsCount(d)) }),
    signatures: [],
    blank: ({ today }) => ({
      meta: { date: today },
      tables: { main: { sections: [{ title: '', rows: ['تحقيق النشاط لأهدافه', 'مناسبة المحتوى للمشاركين', 'أسلوب المدرب / الميسر', 'الأدوات والوسائل المستخدمة', 'التنظيم وإدارة الوقت', 'مناسبة المكان والتوقيت', 'مدى استفادتك الشخصية'].map(item => ({ item })) }] } }
    })
  },

  /* ---------------- الطلاب والأسر ---------------- */
  {
    id: 'student-registration', category: 'students',
    name: 'استمارة تسجيل طالب',
    desc: 'بيانات الطالب وولي الأمر والبرامج المطلوبة والحالة الصحية مع إقرار ولي الأمر — تُملأ من كشف الطلاب أو تُطبع فارغة',
    icon: 'fa-user-plus', color: '#0d9488', orientation: 'portrait',
    meta: [{ key: 'year', label: 'العام', type: 'number' }],
    autoTitle: (d) => `استمارة تسجيل طالب${d.meta.year ? ' — ' + d.meta.year : ''}`,
    autoSubtitle: (d) => form(d, 'student').name || '',
    layout: [
      {
        kind: 'form', key: 'student', heading: 'بيانات الطالب',
        fields: [
          { key: 'name', label: 'اسم الطالب (رباعي)', wide: true },
          { key: 'code', label: 'كود الطالب', ltr: true },
          { key: 'birth', label: 'تاريخ الميلاد', type: 'date' },
          { key: 'gender', label: 'النوع', type: 'choice', options: ['ذكر', 'أنثى'] },
          { key: 'shift', label: 'الفترة', type: 'choice', options: ['صباحي', 'مسائي'] },
          { key: 'school', label: 'المدرسة' },
          { key: 'grade', label: 'الصف الدراسي' },
          { key: 'address', label: 'العنوان', wide: true }
        ]
      },
      {
        kind: 'form', key: 'guardian', heading: 'بيانات ولي الأمر',
        fields: [
          { key: 'name', label: 'اسم ولي الأمر', wide: true },
          { key: 'relation', label: 'صلة القرابة' },
          { key: 'job', label: 'المهنة' },
          { key: 'phone', label: 'التليفون', ltr: true },
          { key: 'phone2', label: 'تليفون آخر', ltr: true },
          { key: 'nid', label: 'الرقم القومي', ltr: true, wide: true }
        ]
      },
      {
        kind: 'form', key: 'programs', heading: 'البرامج المطلوبة', cols: 1,
        fields: [{ key: 'list', label: 'البرامج', type: 'checks', optionsFrom: 'programs', options: ['تعليم', 'كمبيوتر', 'نشاط', 'رياضة', 'فن'] }]
      },
      {
        kind: 'form', key: 'health', heading: 'الحالة الصحية', cols: 1,
        fields: [
          { key: 'conditions', label: 'أمراض مزمنة / حساسية' },
          { key: 'notes', label: 'ملاحظات يجب أن تعرفها الجمعية', type: 'textarea' }
        ]
      },
      { kind: 'auto', key: 'pledge', text: () => 'أقر أنا ولي أمر الطالب المذكور بصحة البيانات السابقة، وأوافق على اشتراكه في أنشطة الجمعية، وأتعهد بالالتزام بمواعيدها ولوائحها.' }
    ],
    tables: {},
    figure: (d) => ({ label: 'الطالب', value: form(d, 'student').name || '—' }),
    signatures: [{ label: 'توقيع ولي الأمر', from: 'form.guardian.name' }, { label: 'مسؤول التسجيل' }],
    blank: ({ today, programs = [] }) => ({
      meta: { year: Number(today.slice(0, 4)) },
      opts: { programs: programs.length ? programs : ['تعليم', 'كمبيوتر', 'نشاط', 'رياضة', 'فن'] }
    })
  },

  {
    id: 'parent-consent', category: 'students',
    name: 'موافقة ولي الأمر على رحلة / نشاط',
    desc: 'إقرار موافقة على اشتراك الطالب في رحلة أو نشاط خارجي، بالموعد والمكان وتليفون الطوارئ',
    icon: 'fa-file-signature', color: '#db2777', orientation: 'portrait',
    meta: [
      { key: 'activity', label: 'الرحلة / النشاط', type: 'text', wide: true, placeholder: 'مثال: رحلة إلى حديقة الحيوان' },
      { key: 'date', label: 'التاريخ', type: 'date' },
      { key: 'place', label: 'المكان', type: 'text' },
      { key: 'go', label: 'موعد التحرك', type: 'time' },
      { key: 'back', label: 'موعد العودة', type: 'time' },
      { key: 'cost', label: 'قيمة الاشتراك (ج.م)', type: 'number' }
    ],
    autoTitle: (d) => `موافقة ولي الأمر${d.meta.activity ? ' — ' + d.meta.activity : ''}`,
    autoSubtitle: (d) => form(d, 'info').student || '',
    layout: [
      {
        kind: 'form', key: 'info', heading: 'البيانات',
        fields: [
          { key: 'student', label: 'اسم الطالب', wide: true },
          { key: 'shift', label: 'الفترة / الفصل' },
          { key: 'guardian', label: 'اسم ولي الأمر' },
          { key: 'relation', label: 'صلة القرابة' },
          { key: 'phone', label: 'تليفون للطوارئ', ltr: true }
        ]
      },
      {
        kind: 'auto', key: 'consent', size: 'lg',
        text: (d) => {
          const f = form(d, 'info');
          return `أوافق أنا/ ${dots(f.guardian)} على اشتراك ابني / ابنتي/ ${dots(f.student)} في ${dots(d.meta.activity)} يوم ${when(d.meta.date)}${d.meta.place ? ' (' + d.meta.place + ')' : ''}، على أن يكون التحرك الساعة ${timeText(d.meta.go) || '......'} والعودة الساعة ${timeText(d.meta.back) || '......'}${num(d.meta.cost) ? `، وقيمة الاشتراك ${moneyStr(d.meta.cost)}` : ''}.`;
        }
      },
      { kind: 'auto', key: 'pledge', text: () => 'وأتعهد بالتزام ابني / ابنتي بتعليمات المشرفين طوال مدة النشاط، وأقر بأن التليفون المذكور متاح للتواصل في أي وقت.' },
      { kind: 'text', key: 'notes', label: 'ملاحظات صحية أو تعليمات خاصة', rows: 2, optional: true }
    ],
    tables: {},
    figure: (d) => ({ label: 'الطالب', value: form(d, 'info').student || '—' }),
    signatures: [{ label: 'توقيع ولي الأمر', from: 'form.info.guardian' }, { label: 'مشرف النشاط' }],
    blank: ({ today }) => ({ meta: { date: today, go: '09:00', back: '15:00' } })
  },

  {
    id: 'certificate', category: 'students',
    name: 'شهادات تقدير ومشاركة',
    desc: 'شهادة بتصميم رسمي وإطار لكل اسم في القائمة: تقدير أو تفوق أو مشاركة أو إتمام برنامج — تُطبع كلها مرة واحدة',
    icon: 'fa-award', color: '#b45309', orientation: 'landscape',
    certificate: true, hideTitle: true,
    meta: [
      { key: 'kind', label: 'نوع الشهادة', type: 'select', options: ['شهادة تقدير', 'شهادة شكر وتقدير', 'شهادة تفوق', 'شهادة مشاركة', 'شهادة إتمام برنامج'] },
      { key: 'intro', label: 'العبارة قبل الاسم', type: 'text', wide: true },
      { key: 'reason', label: 'نص الشهادة (لكل الأسماء)', type: 'text', wide: true, placeholder: 'مثال: تقديراً لتميزه والتزامه في برنامج التعليم خلال عام 2026' },
      { key: 'certDate', label: 'تاريخ الشهادة', type: 'date' }
    ],
    autoTitle: (d) => d.meta.kind || 'شهادة تقدير',
    autoSubtitle: (d) => d.meta.reason || '',
    layout: [{ kind: 'table', key: 'main', heading: 'أسماء الحاصلين على الشهادة' }],
    tables: {
      main: {
        numbered: true,
        columns: [
          { key: 'name', label: 'الاسم', type: 'text', width: 2.2 },
          { key: 'reason', label: 'نص خاص بهذا الاسم (اختياري)', type: 'text', width: 3.6 }
        ]
      }
    },
    certPages: (d, c) => {
      const m = d.meta || {};
      const rows = c.main.sections.flatMap(s => s.rows).filter(r => String(r.name || '').trim());
      const date = m.certDate ? `تحريراً في ${longDate(m.certDate)}` : '';
      return (rows.length ? rows : [{}]).map(r => ({
        title: m.kind || 'شهادة تقدير', intro: m.intro || '', name: String(r.name || '').trim(),
        text: String(r.reason || '').trim() || m.reason || '', date
      }));
    },
    figure: (d) => ({ label: 'عدد الشهادات', value: String(Math.max(1, rowsCount(d))) }),
    signatures: [{ label: 'مدير الجمعية' }, { label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: ({ today }) => ({
      meta: { kind: 'شهادة تقدير', intro: `تتشرف ${ORG.org} بأن تمنح هذه الشهادة إلى`, reason: '', certDate: today },
      tables: { main: { sections: [{ title: '', rows: blankRows(3) }] } }
    })
  },

  {
    id: 'aid-distribution', category: 'students',
    name: 'كشف توزيع مساعدات / مستلزمات',
    desc: 'كشف استلام لكل مستفيد: الاسم والرقم القومي والتليفون والبيان والتوقيع أو البصمة',
    icon: 'fa-hand-holding-heart', color: '#e11d48', orientation: 'portrait',
    meta: [
      { key: 'kind', label: 'نوع المساعدة', type: 'text', wide: true, placeholder: 'مثال: شنط مدرسية' },
      { key: 'date', label: 'تاريخ التوزيع', type: 'date' },
      { key: 'place', label: 'المكان', type: 'text' },
      { key: 'donor', label: 'الجهة المانحة / الممول', type: 'text' }
    ],
    autoTitle: (d) => `كشف توزيع ${d.meta.kind || 'مساعدات'}`,
    autoSubtitle: (d) => [d.meta.date ? dayDate(d.meta.date) : '', d.meta.place, d.meta.donor ? 'بتمويل من ' + d.meta.donor : ''].filter(Boolean).join(' — '),
    layout: [{ kind: 'table', key: 'main' }],
    tables: {
      main: {
        numbered: true, keepBlankRows: true,
        columns: [
          { key: 'name', label: 'اسم المستفيد', type: 'text', width: 2.3 },
          { key: 'nid', label: 'الرقم القومي', type: 'text', width: 1.7, center: true, ltr: true },
          { key: 'phone', label: 'التليفون', type: 'text', width: 1.3, center: true, ltr: true },
          { key: 'item', label: 'البيان / الكمية', type: 'text', width: 1.5 },
          { key: 'sign', label: 'التوقيع / البصمة', type: 'sign', width: 1.3 }
        ]
      }
    },
    figure: (d) => ({ label: 'المستفيدون', value: String(rowsCount(d)) }),
    signatures: [{ label: 'عضو لجنة التوزيع' }, { label: 'عضو لجنة التوزيع' }, { label: 'مدير الجمعية' }],
    blank: ({ today }) => ({ meta: { date: today, place: 'مقر الجمعية' }, tables: { main: { sections: [{ title: '', rows: blankRows(15) }] } } })
  },

  /* ---------------- الشؤون المالية ---------------- */
  {
    id: 'donation-receipt', category: 'finance',
    name: 'إيصال استلام تبرع',
    desc: 'تبرع نقدي أو عيني: المتبرع والمبلغ بالحروف والغرض، وجدول للأصناف العينية بقيمتها التقديرية',
    icon: 'fa-receipt', color: '#16a34a', orientation: 'portrait',
    meta: [
      { key: 'donor', label: 'اسم المتبرع', type: 'text', wide: true },
      { key: 'kind', label: 'نوع التبرع', type: 'select', options: ['نقدي', 'شيك', 'تحويل بنكي', 'عيني'] },
      { key: 'amount', label: 'المبلغ (ج.م)', type: 'number' },
      { key: 'purpose', label: 'الغرض من التبرع', type: 'text', wide: true, placeholder: 'مثال: دعم برنامج التعليم' }
    ],
    autoTitle: (d) => `إيصال استلام تبرع${d.meta.donor ? ' — ' + d.meta.donor : ''}`,
    layout: [
      {
        kind: 'auto', key: 'body', size: 'lg',
        text: (d) => {
          const m = d.meta;
          const purpose = m.purpose ? `، وذلك بغرض ${m.purpose}` : '';
          if (m.kind === 'عيني') return `استلمت ${ORG.org} من السيد/ ${dots(m.donor)} تبرعاً عينياً عبارة عن الأصناف الموضحة بالجدول التالي${purpose}.`;
          const a = num(m.amount);
          const how = m.kind === 'شيك' ? 'بموجب شيك' : m.kind === 'تحويل بنكي' ? 'بتحويل بنكي' : 'نقداً';
          return `استلمت ${ORG.org} من السيد/ ${dots(m.donor)} مبلغاً وقدره ${a ? `${moneyStr(a)} (${amountInWords(a)})` : '................'} ${how}${purpose}.`;
        }
      },
      { kind: 'table', key: 'items', heading: 'الأصناف المستلمة', optional: true },
      { kind: 'auto', key: 'thanks', align: 'center', bold: true, text: () => 'والجمعية إذ تشكركم على هذه المساهمة الكريمة، تسأل الله أن يجعلها في ميزان حسناتكم.' }
    ],
    tables: {
      items: {
        numbered: true, totals: true, totalLabel: 'إجمالي القيمة التقديرية',
        columns: [
          { key: 'item', label: 'الصنف', type: 'text', width: 2.6 },
          { key: 'qty', label: 'العدد', type: 'number', width: 0.8 },
          { key: 'unit', label: 'الوحدة', type: 'text', width: 1, center: true },
          { key: 'value', label: 'القيمة التقديرية', type: 'number', money: true, total: true, width: 1.3 }
        ]
      }
    },
    figure: (d, c) => d.meta.kind === 'عيني'
      ? { label: 'القيمة التقديرية', value: moneyStr(c.items.grand.value), money: true }
      : { label: 'المبلغ', value: moneyStr(num(d.meta.amount)), money: true },
    signatures: [{ label: 'المستلم (أمين الصندوق)' }, { label: 'مدير الجمعية' }],
    blank: () => ({ meta: { kind: 'نقدي' }, tables: { items: { sections: [{ title: '', rows: blankRows(3) }] } } })
  },

  {
    id: 'price-comparison', category: 'finance',
    name: 'مقارنة عروض أسعار',
    desc: 'محضر لجنة المشتريات: أسعار حتى 3 موردين لكل بند، وإجمالي كل عرض تلقائياً، وأقل العروض، وقرار اللجنة',
    icon: 'fa-scale-balanced', color: '#4f46e5', orientation: 'landscape',
    meta: [
      { key: 'subject', label: 'موضوع الشراء', type: 'text', wide: true, placeholder: 'مثال: شراء أدوات مكتبية وكتب' },
      { key: 's1', label: 'المورد الأول', type: 'text' },
      { key: 's2', label: 'المورد الثاني', type: 'text' },
      { key: 's3', label: 'المورد الثالث', type: 'text' }
    ],
    autoTitle: (d) => `مقارنة عروض أسعار${d.meta.subject ? ' — ' + d.meta.subject : ''}`,
    layout: [
      { kind: 'auto', key: 'intro', text: (d) => `اجتمعت لجنة المشتريات لفحص عروض الأسعار المقدمة بخصوص ${dots(d.meta.subject)}، وجاءت المقارنة كما يلي:` },
      { kind: 'table', key: 'main' },
      { kind: 'text', key: 'decision', label: 'قرار اللجنة', rows: 2 }
    ],
    tables: {
      main: {
        numbered: true, totals: true, totalLabel: 'إجمالي العرض',
        columns: [
          { key: 'item', label: 'البيان', type: 'textarea', width: 2.6 },
          { key: 'qty', label: 'العدد', type: 'number', width: 0.7 },
          ...[1, 2, 3].flatMap(i => [
            { key: `p${i}`, label: (p, m) => `سعر ${m['s' + i] || supplier(i)}`, type: 'number', money: true, width: 1 },
            { key: `t${i}`, label: (p, m) => `إجمالي ${m['s' + i] || supplier(i)}`, calc: (r) => r.qty * r[`p${i}`], xf: `qty*p${i}`, money: true, total: true, width: 1.1, strong: true }
          ])
        ]
      }
    },
    figure: (d, c) => {
      const best = lowestOffer(d, c);
      return best ? { label: `أقل عرض${best.name ? ': ' + best.name : ''}`, value: moneyStr(best.total), money: true } : { label: 'أقل عرض', value: '—' };
    },
    footer: (d, c) => {
      const best = lowestOffer(d, c);
      return best ? [`أقل العروض إجمالاً: ${best.name || supplier(best.i)} بمبلغ ${moneyStr(best.total)} — ${amountInWords(best.total)}`] : [];
    },
    signatures: [{ label: 'عضو اللجنة' }, { label: 'عضو اللجنة' }, { label: 'رئيس اللجنة' }, { label: 'يعتمد، مدير الجمعية' }],
    blank: () => ({
      texts: { decision: 'توصي اللجنة بالتعامل مع صاحب أقل عرض مطابق للمواصفات المطلوبة.' },
      tables: { main: { sections: [{ title: '', rows: blankRows(3) }] } }
    })
  },

  {
    id: 'inventory', category: 'finance',
    name: 'محضر جرد',
    desc: 'جرد المخزن أو الأصول أو العهد: الرصيد الدفتري والفعلي والفرق تلقائياً وحالة كل صنف، مقسماً حسب المكان',
    icon: 'fa-boxes-stacked', color: '#57534e', orientation: 'landscape',
    meta: [
      { key: 'kind', label: 'نوع الجرد', type: 'select', options: ['جرد المخزن', 'جرد الأصول والأثاث', 'جرد العهد', 'جرد مكتبة الجمعية'] },
      { key: 'date', label: 'تاريخ الجرد', type: 'date' },
      { key: 'committee', label: 'لجنة الجرد', type: 'text', wide: true, placeholder: 'أسماء أعضاء اللجنة' }
    ],
    autoTitle: (d) => `محضر ${d.meta.kind || 'جرد'}${d.meta.date ? ' بتاريخ ' + shortDate(d.meta.date) : ''}`,
    layout: [
      { kind: 'auto', key: 'intro', text: (d) => `إنه في يوم ${when(d.meta.date)}، قامت لجنة الجرد المكونة من: ${dots(d.meta.committee)}، بجرد ${String(d.meta.kind || 'جرد المخزن').replace(/^جرد\s*/, '')}، وجاءت النتيجة كما يلي:` },
      { kind: 'table', key: 'main' },
      { kind: 'text', key: 'notes', label: 'ملاحظات وتوصيات اللجنة', rows: 2, optional: true }
    ],
    tables: {
      main: {
        sectioned: true, numbered: true, sectionLabel: 'مكان', sectionPlaceholder: 'مثال: الفصل الأول، أو أجهزة الكمبيوتر',
        columns: [
          { key: 'item', label: 'الصنف', type: 'text', width: 2.2 },
          { key: 'unit', label: 'الوحدة', type: 'text', width: 0.8, center: true },
          { key: 'book', label: 'الرصيد الدفتري', type: 'number', width: 0.9 },
          { key: 'actual', label: 'الرصيد الفعلي', type: 'number', width: 0.9 },
          { key: 'diff', label: 'الفرق', calc: (r) => r.actual - r.book, xf: 'actual-book', width: 0.8 },
          { key: 'status', label: 'الحالة', type: 'select', options: ['جيد', 'يحتاج صيانة', 'تالف'], width: 1, center: true },
          { key: 'notes', label: 'ملاحظات', type: 'text', width: 1.6 }
        ]
      }
    },
    figure: (d) => ({ label: 'الأصناف', value: String(rowsCount(d)) }),
    signatures: [{ label: 'عضو لجنة الجرد' }, { label: 'عضو لجنة الجرد' }, { label: 'أمين المخزن' }, { label: 'يعتمد، مدير الجمعية' }],
    blank: ({ today }) => ({ meta: { kind: 'جرد المخزن', date: today }, tables: { main: { sections: [{ title: '', rows: blankRows(4) }] } } })
  },

  /* ---------------- العاملون والمتطوعون ---------------- */
  {
    id: 'experience-certificate', category: 'hr',
    name: 'شهادة خبرة / لمن يهمه الأمر',
    desc: 'إفادة بعمل موظف أو متطوع بالجمعية: الوظيفة والمدة والجهة المقدَّمة إليها، بصيغة المذكر أو المؤنث تلقائياً',
    icon: 'fa-certificate', color: '#0369a1', orientation: 'portrait', hideTitle: true,
    meta: [
      { key: 'gender', label: 'النوع', type: 'select', options: ['ذكر', 'أنثى'] },
      { key: 'name', label: 'الاسم', type: 'text', wide: true },
      { key: 'nid', label: 'الرقم القومي', type: 'text' },
      { key: 'job', label: 'الوظيفة / العمل', type: 'text' },
      { key: 'from', label: 'من تاريخ', type: 'date' },
      { key: 'to', label: 'إلى تاريخ (فارغ = حتى الآن)', type: 'date' },
      { key: 'purpose', label: 'الجهة المقدَّمة إليها', type: 'text', wide: true, placeholder: 'اتركه فارغاً لعبارة "لمن يهمه الأمر"' }
    ],
    autoTitle: (d) => `شهادة خبرة${d.meta.name ? ' — ' + d.meta.name : ''}`,
    layout: [
      { kind: 'auto', key: 'to', bold: true, align: 'center', size: 'lg', text: (d) => d.meta.purpose ? `السادة/ ${d.meta.purpose}` : 'إلى من يهمه الأمر' },
      { kind: 'auto', key: 'heading', bold: true, align: 'center', size: 'lg', underline: true, text: () => 'شهادة خبرة' },
      {
        kind: 'auto', key: 'body', size: 'lg',
        text: (d) => {
          const m = d.meta;
          const who = `${G(d, 'السيد', 'السيدة')}/ ${dots(m.name)}${m.nid ? ` (الرقم القومي: ${m.nid})` : ''}`;
          const period = m.to
            ? `${G(d, 'عمل', 'عملت')} لديها بوظيفة ${dots(m.job, 12)} في الفترة من ${longDate(m.from) || '..........'} إلى ${longDate(m.to)}`
            : `${G(d, 'يعمل', 'تعمل')} لديها بوظيفة ${dots(m.job, 12)} اعتباراً من ${longDate(m.from) || '..........'} وحتى تاريخه`;
          return `تشهد ${ORG.org} ${ORG.reg} بأن ${who} ${period}، وقد عُرف ${G(d, 'عنه', 'عنها')} حسن الخلق والالتزام والأمانة في العمل.`;
        }
      },
      { kind: 'auto', key: 'end', size: 'lg', text: (d) => `وقد أُعطيت ${G(d, 'له', 'لها')} هذه الشهادة بناءً على ${G(d, 'طلبه', 'طلبها')} لتقديمها إلى ${d.meta.purpose || 'من يهمه الأمر'}، دون أدنى مسؤولية على الجمعية.` },
      { kind: 'text', key: 'extra', label: 'فقرة إضافية (اختياري)', rows: 2, optional: true, noHeading: true }
    ],
    tables: {},
    figure: (d) => ({ label: 'الاسم', value: d.meta.name || '—' }),
    signatures: [{ label: 'مدير الجمعية' }, { label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: () => ({ meta: { gender: 'ذكر' } })
  },

  {
    id: 'volunteer-agreement', category: 'hr',
    name: 'اتفاقية تطوع',
    desc: 'بيانات المتطوع ومجال التطوع ومواعيده، وبنود الالتزام وحماية الطفل (قابلة للتعديل)، وتوقيع الطرفين',
    icon: 'fa-handshake-angle', color: '#059669', orientation: 'portrait',
    meta: [
      { key: 'program', label: 'مجال / برنامج التطوع', type: 'text', wide: true },
      { key: 'from', label: 'تبدأ من', type: 'date' },
      { key: 'to', label: 'تنتهي في (اختياري)', type: 'date' }
    ],
    autoTitle: (d) => `اتفاقية تطوع${form(d, 'vol').name ? ' — ' + form(d, 'vol').name : ''}`,
    layout: [
      {
        kind: 'auto', key: 'intro',
        text: (d) => `إنه في يوم ${when(d.date)}، تم الاتفاق بين ${ORG.org} ${ORG.reg} (طرف أول)، والمتطوع المذكورة بياناته أدناه (طرف ثانٍ)، على أن يتطوع الطرف الثاني في ${d.meta.program || 'أنشطة الجمعية'}${d.meta.from ? ` اعتباراً من ${longDate(d.meta.from)}` : ''}${d.meta.to ? ` وحتى ${longDate(d.meta.to)}` : ''}، وفقاً للبنود التالية:`
      },
      {
        kind: 'form', key: 'vol', heading: 'بيانات المتطوع',
        fields: [
          { key: 'name', label: 'الاسم', wide: true },
          { key: 'nid', label: 'الرقم القومي', ltr: true },
          { key: 'birth', label: 'تاريخ الميلاد', type: 'date' },
          { key: 'phone', label: 'التليفون', ltr: true },
          { key: 'qual', label: 'المؤهل' },
          { key: 'address', label: 'العنوان', wide: true },
          { key: 'days', label: 'أيام التطوع' },
          { key: 'hours', label: 'المواعيد' }
        ]
      },
      {
        kind: 'list', key: 'terms', label: 'بنود الاتفاق',
        defaults: [
          'يلتزم المتطوع بالمواعيد المتفق عليها، ويُخطر الجمعية مسبقاً في حالة الاعتذار.',
          'يلتزم المتطوع بسياسة حماية الطفل ولوائح الجمعية وتعليمات المشرفين.',
          'يحافظ المتطوع على سرية بيانات الأطفال والأسر، ولا ينشر صورهم أو بياناتهم إلا بإذن كتابي من الجمعية.',
          'العمل تطوعي بدون أجر، ولا ينشئ هذا الاتفاق علاقة عمل بين الطرفين.',
          'تلتزم الجمعية بتوفير بيئة آمنة للتطوع، وإصدار إفادة بمدة التطوع عند طلبها.',
          'يحق لأي من الطرفين إنهاء هذا الاتفاق بعد إخطار الطرف الآخر.'
        ]
      }
    ],
    tables: {},
    figure: (d) => ({ label: 'المتطوع', value: form(d, 'vol').name || '—' }),
    signatures: [{ label: 'الطرف الثاني (المتطوع)', from: 'form.vol.name' }, { label: 'الطرف الأول (مدير الجمعية)' }],
    blank: ({ today }) => ({ meta: { from: today } })
  },

  {
    id: 'custody-receipt', category: 'hr',
    name: 'إقرار استلام عهدة',
    desc: 'إقرار موظف أو متطوع باستلام أجهزة أو أدوات بحالتها وقيمتها، والتعهد بالمحافظة عليها وردها',
    icon: 'fa-laptop', color: '#475569', orientation: 'portrait',
    meta: [
      { key: 'name', label: 'اسم المستلم', type: 'text', wide: true },
      { key: 'job', label: 'الوظيفة', type: 'text' },
      { key: 'date', label: 'تاريخ الاستلام', type: 'date' }
    ],
    autoTitle: (d) => `إقرار استلام عهدة${d.meta.name ? ' — ' + d.meta.name : ''}`,
    layout: [
      { kind: 'auto', key: 'pledge', text: (d) => `أقر أنا/ ${dots(d.meta.name)}${d.meta.job ? ' — ' + d.meta.job : ''}، بأنني استلمت من ${ORG.org} يوم ${when(d.meta.date)} العهدة الموضحة بالجدول التالي بحالتها المذكورة، وأتعهد بالمحافظة عليها واستخدامها في أعمال الجمعية فقط، وردها عند الطلب أو عند انتهاء عملي بالجمعية، وأتحمل قيمة ما يُفقد أو يتلف منها بسبب الإهمال.` },
      { kind: 'table', key: 'main' }
    ],
    tables: {
      main: {
        numbered: true, totals: true, totalLabel: 'إجمالي القيمة',
        columns: [
          { key: 'item', label: 'الصنف', type: 'text', width: 2.4 },
          { key: 'serial', label: 'الرقم المسلسل / المواصفات', type: 'text', width: 1.7 },
          { key: 'qty', label: 'العدد', type: 'number', width: 0.7 },
          { key: 'status', label: 'الحالة', type: 'select', options: ['جديد', 'جيد', 'مستعمل'], width: 0.9, center: true },
          { key: 'value', label: 'القيمة', type: 'number', money: true, total: true, width: 1.1 }
        ]
      }
    },
    figure: (d) => ({ label: 'الأصناف', value: String(rowsCount(d)) }),
    signatures: [{ label: 'المستلم', from: 'meta.name' }, { label: 'المسؤول عن المخزن' }, { label: 'مدير الجمعية' }],
    blank: ({ today }) => ({ meta: { date: today }, tables: { main: { sections: [{ title: '', rows: blankRows(3) }] } } })
  },

  /* ---------------- مجلس الإدارة ---------------- */
  {
    id: 'assembly-invitation', category: 'board',
    name: 'دعوة اجتماع الجمعية العمومية',
    desc: 'دعوة الأعضاء لاجتماع الجمعية العمومية العادية أو غير العادية بالموعد والمكان وجدول الأعمال',
    icon: 'fa-envelope-open', color: '#7c3aed', orientation: 'portrait',
    meta: [
      { key: 'kind', label: 'نوع الاجتماع', type: 'select', options: ['العادية', 'غير العادية'] },
      { key: 'date', label: 'تاريخ الاجتماع', type: 'date' },
      { key: 'time', label: 'الساعة', type: 'time' },
      { key: 'place', label: 'المكان', type: 'text' },
      { key: 'to', label: 'المرسل إليه', type: 'text', wide: true, placeholder: 'اتركه فارغاً لعبارة "عضو الجمعية العمومية"' }
    ],
    autoTitle: (d) => `دعوة لحضور اجتماع الجمعية العمومية ${d.meta.kind || 'العادية'}`,
    autoSubtitle: (d) => d.meta.date ? `يوم ${dayDate(d.meta.date)}` : '',
    layout: [
      { kind: 'auto', key: 'to', bold: true, align: 'right', text: (d) => `السيد/ ${d.meta.to || 'عضو الجمعية العمومية'} المحترم` },
      { kind: 'auto', key: 'greeting', bold: true, align: 'center', text: () => 'تحية طيبة وبعد،،،' },
      { kind: 'auto', key: 'body', text: (d) => `يتشرف مجلس إدارة ${ORG.org} بدعوة سيادتكم لحضور اجتماع الجمعية العمومية ${d.meta.kind || 'العادية'}، المقرر عقده يوم ${when(d.meta.date)} في تمام الساعة ${timeText(d.meta.time) || '......'} في ${d.meta.place || 'مقر الجمعية'}، وذلك للنظر في جدول الأعمال التالي:` },
      {
        kind: 'list', key: 'agenda', label: 'جدول الأعمال', noHeading: true,
        defaults: [
          'التصديق على محضر الاجتماع السابق.',
          'مناقشة تقرير مجلس الإدارة عن نشاط الجمعية خلال العام المنقضي.',
          'التصديق على الحساب الختامي والميزانية العمومية بعد سماع تقرير مراقب الحسابات.',
          'إقرار الموازنة التقديرية وخطة العمل للعام الجديد.',
          'ما يستجد من أعمال.'
        ]
      },
      { kind: 'auto', key: 'note', text: () => 'نأمل التكرم بالحضور في الموعد المحدد، علماً بأن حضوركم ضروري لاكتمال النصاب القانوني للاجتماع.' },
      { kind: 'auto', key: 'regards', bold: true, align: 'center', text: () => 'وتفضلوا بقبول فائق الاحترام والتقدير،،،' }
    ],
    tables: {},
    figure: (d) => ({ label: 'موعد الاجتماع', value: d.meta.date ? shortDate(d.meta.date) : '—' }),
    signatures: [{ label: 'رئيس مجلس الإدارة', from: 'chairman' }],
    blank: ({ today }) => ({ meta: { kind: 'العادية', date: today, time: '18:00', place: 'مقر الجمعية' } })
  },

  {
    id: 'decision', category: 'board',
    name: 'قرار إداري',
    desc: 'قرار مدير الجمعية أو مجلس الإدارة: الرقم والديباجة ومواد القرار مرقمة تلقائياً',
    icon: 'fa-stamp', color: '#9f1239', orientation: 'portrait',
    meta: [
      { key: 'kind', label: 'نوع القرار', type: 'select', options: ['قرار إداري', 'قرار مجلس الإدارة', 'قرار رئيس مجلس الإدارة'] },
      { key: 'no', label: 'رقم القرار', type: 'text' },
      { key: 'year', label: 'السنة', type: 'number' },
      { key: 'subject', label: 'بشأن', type: 'text', wide: true, placeholder: 'مثال: تشكيل لجنة المشتريات' }
    ],
    autoTitle: (d) => `${d.meta.kind || 'قرار إداري'} رقم (${d.meta.no || '...'}) لسنة ${d.meta.year || ''}`.trim(),
    autoSubtitle: (d) => d.meta.subject ? `بشأن ${d.meta.subject}` : '',
    layout: [
      {
        kind: 'auto', key: 'issuer', bold: true, align: 'right',
        text: (d) => ({ 'قرار مجلس الإدارة': `مجلس إدارة ${ORG.org}`, 'قرار رئيس مجلس الإدارة': `رئيس مجلس إدارة ${ORG.org}` }[d.meta.kind] || `مدير ${ORG.org}`) + '،'
      },
      { kind: 'text', key: 'preamble', label: 'الديباجة (بعد الاطلاع على...)', rows: 3, noHeading: true },
      { kind: 'auto', key: 'decided', bold: true, align: 'center', size: 'lg', text: () => 'قـــرر' },
      { kind: 'list', key: 'articles', label: 'مواد القرار', lead: 'مادة', noHeading: true, defaults: ['', 'يُعمل بهذا القرار من تاريخ صدوره، وعلى الجهات المختصة تنفيذه.'] }
    ],
    tables: {},
    figure: (d) => ({ label: 'رقم القرار', value: d.meta.no || '—' }),
    signatures: [{ label: 'مدير الجمعية' }],
    blank: ({ today }) => ({
      meta: { kind: 'قرار إداري', year: Number(today.slice(0, 4)) },
      texts: { preamble: 'بعد الاطلاع على النظام الأساسي للجمعية،\nوعلى لائحة العاملين بالجمعية،\nوبناءً على ما تقتضيه مصلحة العمل،' }
    })
  },

  /* ---------------- مراسلات وعام ---------------- */
  {
    id: 'memo', category: 'general',
    name: 'مذكرة داخلية',
    desc: 'مذكرة بين الإدارات أو للعاملين: إلى، من، الموضوع، الأهمية ونص المذكرة',
    icon: 'fa-note-sticky', color: '#0ea5e9', orientation: 'portrait',
    meta: [],
    autoTitle: () => 'مذكرة داخلية',
    autoSubtitle: (d) => form(d, 'head').subject ? `بشأن ${form(d, 'head').subject}` : '',
    layout: [
      {
        kind: 'form', key: 'head',
        fields: [
          { key: 'to', label: 'إلى' },
          { key: 'from', label: 'من' },
          { key: 'subject', label: 'الموضوع', wide: true },
          { key: 'cc', label: 'صورة إلى' },
          { key: 'priority', label: 'الأهمية', type: 'choice', options: ['عادية', 'عاجلة'] }
        ]
      },
      { kind: 'text', key: 'body', label: 'نص المذكرة', rows: 8, plain: true }
    ],
    tables: {},
    figure: (d) => ({ label: 'إلى', value: form(d, 'head').to || '—' }),
    signatures: [{ label: 'المرسل', from: 'form.head.from' }],
    blank: () => ({ forms: { head: { priority: 'عادية' } } })
  },

  {
    id: 'general-minutes', category: 'general',
    name: 'محضر تسليم وتسلم / إثبات حالة',
    desc: 'محضر رسمي بالحاضرين وتوقيعاتهم وموضوع المحضر، وجدول اختياري بالأصناف أو المستندات',
    icon: 'fa-file-contract', color: '#92400e', orientation: 'portrait',
    meta: [
      { key: 'kind', label: 'نوع المحضر', type: 'select', options: ['محضر تسليم وتسلم', 'محضر استلام', 'محضر إثبات حالة', 'محضر معاينة'] },
      { key: 'date', label: 'التاريخ', type: 'date' },
      { key: 'time', label: 'الساعة', type: 'time' },
      { key: 'place', label: 'المكان', type: 'text' }
    ],
    autoTitle: (d) => d.meta.kind || 'محضر',
    autoSubtitle: (d) => d.meta.date ? `بتاريخ ${dayDate(d.meta.date)}` : '',
    layout: [
      { kind: 'auto', key: 'preamble', text: (d) => `إنه في يوم ${when(d.meta.date)}، وفي تمام الساعة ${timeText(d.meta.time) || '......'}، وفي ${d.meta.place || 'مقر الجمعية'}، تم تحرير هذا المحضر بحضور كل من:` },
      { kind: 'table', key: 'parties' },
      { kind: 'text', key: 'body', label: 'موضوع المحضر', rows: 5 },
      { kind: 'table', key: 'items', heading: 'البيان', optional: true },
      { kind: 'auto', key: 'closing', text: () => 'وأُغلق المحضر في حينه بعد تلاوته على الحاضرين، ووقّعوا عليه بما يفيد ذلك.' }
    ],
    tables: {
      parties: {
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
          { key: 'item', label: 'البيان', type: 'textarea', width: 2.8 },
          { key: 'qty', label: 'العدد', type: 'number', width: 0.7 },
          { key: 'status', label: 'الحالة', type: 'select', options: ['جيد', 'مستعمل', 'تالف'], width: 0.9, center: true },
          { key: 'notes', label: 'ملاحظات', type: 'text', width: 1.6 }
        ]
      }
    },
    figure: (d) => ({ label: 'الحاضرون', value: String(rowsCount(d, 'parties')) }),
    signatures: [],
    blank: ({ today }) => ({
      meta: { kind: 'محضر تسليم وتسلم', date: today, place: 'مقر الجمعية' },
      tables: { parties: { sections: [{ title: '', rows: blankRows(3) }] }, items: { sections: [{ title: '', rows: blankRows(2) }] } }
    })
  }
];

function supplier(i) { return ['المورد الأول', 'المورد الثاني', 'المورد الثالث'][i - 1]; }

/** أقل عرض إجمالي بين الموردين الذين لهم أسعار */
function lowestOffer(d, c) {
  const g = c.main.grand;
  const offers = [1, 2, 3].map(i => ({ i, name: (d.meta || {})['s' + i] || '', total: g['t' + i] || 0 })).filter(o => o.total > 0);
  if (!offers.length) return null;
  return offers.reduce((a, b) => b.total < a.total ? b : a);
}
