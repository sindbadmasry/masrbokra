/* =========================================================
   التقرير الشامل وتقرير البرنامج: الإعداد، العرض، الرسوم، الصور، الطباعة،
   والتصدير إلى Word و Excel (يعمل بالكامل بدون إنترنت).
   ورقة واحدة تعرض تقريراً واحداً في كل مرة (state.kind: general أو program).
   التحليلات نفسها في reportlogic.js (دوال نقية مختبرة).
   ========================================================= */
import { buildDashboard, isCadre } from './logic.js';
import * as R from './reportlogic.js';
import { rankedText, sortChoices, isActivity, normText } from './perflogic.js';
import { buildDocx, buildXlsx } from './ooxml.js';
import { deliverXlsx, deliverDocx } from './xlsxpreview.js';
import { ORG, footerTextOf, letterheadHTML } from './doctemplates.js';
import { financeSnapshot, officeSettings, moneyText, canSeeFinance, openForm } from './office.js';
import { documentById } from './documents.js';
import { adjustableRates, adjustReport, adjustPreview } from './reportadjust.js';
import { parseNum } from './finance/ledger.js';
import * as DB from './data.js';
import { splitReport, joinReport, editorsText, contentBytes, MAX_SHARED_BYTES } from './sharedlogic.js';

let ctx = null;
const $ = (id) => document.getElementById(id);
const esc = (v) => ctx.esc(v);
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const fmt = (n) => nf.format(n);

const SECTIONS = [
  { key: 'summary', title: 'الملخص التنفيذي', icon: 'fa-clipboard-list' },
  { key: 'trends', title: 'اتجاهات الحضور', icon: 'fa-chart-line' },
  { key: 'programs', title: 'البرامج والأنشطة', icon: 'fa-layer-group' },
  { key: 'students', title: 'الطلاب والمستفيدون', icon: 'fa-user-graduate' },
  { key: 'followup', title: 'طلاب يحتاجون متابعة', icon: 'fa-user-clock' },
  { key: 'cadres', title: 'الكوادر (قادة المستقبل)', icon: 'fa-star' },
  { key: 'team', title: 'فريق العمل', icon: 'fa-chalkboard-user' },
  { key: 'finance', title: 'الملخص المالي', icon: 'fa-coins', finance: true },
  { key: 'recs', title: 'التوصيات والملاحظات', icon: 'fa-lightbulb' }
];

/** أقسام تقرير البرنامج الواحد */
const PSECTIONS = [
  { key: 'summary', title: 'الملخص التنفيذي', icon: 'fa-clipboard-list' },
  { key: 'trends', title: 'اتجاهات الحضور', icon: 'fa-chart-line' },
  { key: 'activities', title: 'المنهج والأنشطة المنفذة', icon: 'fa-list-check' },
  { key: 'students', title: 'الطلاب المستفيدون', icon: 'fa-user-graduate' },
  { key: 'followup', title: 'طلاب يحتاجون متابعة', icon: 'fa-user-clock' },
  { key: 'cadres', title: 'الكوادر (قادة المستقبل)', icon: 'fa-star' },
  { key: 'team', title: 'فريق العمل', icon: 'fa-chalkboard-user' },
  { key: 'recs', title: 'التوصيات والملاحظات', icon: 'fa-lightbulb' }
];

/* ألوان الرسوم (لوحة معتمدة ومفحوصة لعمى الألوان؛ الورقة بيضاء دائماً) */
const VIZ = {
  series: '#257de0', grid: '#e2e8f0', axis: '#64748b', text: '#0f172a', surface: '#ffffff',
  commitment: [
    { key: 'regular', name: 'منتظم', hint: 'نصف أيام العمل فأكثر', bg: '#0f4a96', fg: '#ffffff' },
    { key: 'moderate', name: 'متوسط', hint: 'من الربع إلى أقل من النصف', bg: '#257de0', fg: '#ffffff' },
    { key: 'irregular', name: 'متقطع', hint: 'أقل من ربع أيام العمل', bg: '#84b9f3', fg: '#0f172a' }
  ],
  shifts: { 'صباحي': ['#257de0', '#ffffff'], 'مسائي': ['#f47230', '#191919'], 'كوادر': ['#00b894', '#191919'], 'غير محدد': ['#cbd5e1', '#191919'] }
};

const PREFS_KEYS = { general: 'mb_report_prefs', program: 'mb_program_report_prefs' };
const state = {
  kind: 'general',       // نوع التقرير المعروض على الورقة
  A: null, data: null, fin: null, generatedAt: null, dirty: false, prevNote: '', prevCache: new Map(), photoTarget: null,
  // تقرير محمّل من الملفات المحفوظة أو نسخة مشتركة للتعديل (بدل تقرير مُنشأ من البيانات)
  loaded: null,          // { title, subtitle, docId }
  shared: null,          // { id, docId, rev, base, by, at }
  dirtyParts: new Set(), orderDirty: false, saving: false, saveTimer: null, finishing: false
};

/* ---------------- التفضيلات ---------------- */

function prefs(kind = state.kind) {
  let p = {};
  try { p = JSON.parse(localStorage.getItem(PREFS_KEYS[kind]) || '{}') || {}; } catch (e) { p = {}; }
  return {
    // فريق العمل في تقرير البرنامج غير مختار مبدئياً (أسماء المدرسين لا تُنسب للبرامج إلا باختيار المدير)
    off: Array.isArray(p.off) ? p.off : (kind === 'program' ? ['team'] : []),
    progOff: Array.isArray(p.progOff) ? p.progOff : [],
    compare: p.compare !== false,
    narrative: !!p.narrative,
    program: p.program || ''
  };
}
function savePrefs(patch, kind = state.kind) {
  const p = Object.assign(prefs(kind), patch);
  try { localStorage.setItem(PREFS_KEYS[kind], JSON.stringify(p)); } catch (e) { /* وضع التصفح الخاص */ }
  return p;
}

/** خصائص كل نوع: أقسامه، والتبويب الذي تظهر فيه ورقته، وأسماؤه */
const KINDS = {
  general: { sections: () => SECTIONS, bodies: () => BODIES, tab: 'general', name: 'التقرير الشامل', sheet: 'التقرير الشامل', chip: 'rb' },
  program: { sections: () => PSECTIONS, bodies: () => PBODIES, tab: 'programs', name: 'تقرير البرنامج', sheet: 'تقرير البرنامج', chip: 'prb' }
};
const K = (kind = state.kind) => KINDS[kind] || KINDS.general;
const kindOf = (rec) => (rec && rec.reportType === 'program' ? 'program' : 'general');

/* ---------------- التهيئة ---------------- */

export function initReport(context) {
  ctx = context;
  ctx.registerActions({
    'generate-report': (el) => generate((el && el.dataset.kind) || state.kind),
    'report-audience': changeAudience,
    'print-report': printReport,
    'toggle-edit': toggleEdit,
    'report-adjust': adjustForm,
    'report-word': exportWord,
    'report-excel': exportExcel,
    // من لوحة الإعداد مباشرة: يُنشأ التقرير أولاً إن لم يكن معروضاً بنفس الفترة والبرنامج
    'report-build-excel': async (el) => {
      const kind = el.dataset.kind, { start, end } = ctx.getRange(), A = state.A;
      const ready = A && state.kind === kind && isShown() && A.period.start === start && A.period.end === end && (kind !== 'program' || A.program === $('prb-program').value);
      if (!ready) await generate(kind);
      if (state.A && state.kind === kind) await exportExcel();
    },
    'report-share': () => (state.shared ? finishShare() : pinReport()),
    'report-shared-save': () => saveShared(true),
    'remove-section': (el) => {
      if (!state.loaded) return setSection(el.dataset.sec, false);
      if (!confirm('حذف هذا القسم من التقرير؟')) return;
      const sec = $(`sec-${el.dataset.sec}`);
      if (sec) { sec.remove(); state.orderDirty = true; afterLocalEdit(); applySections(); }
    },
    'report-add-photos': (el) => { state.photoTarget = el.dataset.target; $('report-image-input').click(); },
    'report-del-photo': (el) => { const f = el.closest('.rd-photo'); if (f) { markPart(f); f.remove(); state.dirty = true; afterLocalEdit(); } },
    'rb-progs': (el) => {
      const all = el.dataset.mode === 'all';
      const names = [...document.querySelectorAll('.report-prog-checkbox')].map(cb => { cb.checked = all; return cb.value; });
      savePrefs({ progOff: all ? [] : names }, 'general');
      if (state.kind === 'general') refreshSection('programs');
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-rb-sec]')) setSection(t.dataset.rbSec, t.checked, 'general');
    else if (t.matches('[data-prb-sec]')) setSection(t.dataset.prbSec, t.checked, 'program');
    else if (t.matches('.report-prog-checkbox')) {
      const off = new Set(prefs('general').progOff);
      if (t.checked) off.delete(t.value); else off.add(t.value);
      savePrefs({ progOff: [...off] }, 'general');
      if (state.kind === 'general') refreshSection('programs');
    } else if (t.id === 'narrative-toggle') { savePrefs({ narrative: t.checked }, 'general'); if (state.kind === 'general') refreshSection('programs'); }
    else if (t.id === 'prb-narrative') { savePrefs({ narrative: t.checked }, 'program'); if (state.kind === 'program') refreshSection('activities'); }
    else if (t.id === 'rb-compare' || t.id === 'prb-compare') {
      const kind = t.id === 'rb-compare' ? 'general' : 'program';
      savePrefs({ compare: t.checked }, kind);
      if (isShown() && state.A && state.kind === kind) generate(kind);
    } else if (t.id === 'prb-program') {
      savePrefs({ program: t.value }, 'program');
      if (isShown() && state.A && state.kind === 'program' && state.A.program !== t.value) markStale('تغيّر البرنامج — اضغط «تحديث» لإنشاء تقرير البرنامج المختار');
    } else if (t.id === 'report-image-input') onPhotosChosen(t);
  });

  document.addEventListener('input', (e) => {
    if (!e.target.closest || !e.target.closest('#smart-report-container')) return;
    state.dirty = true;
    markPart(e.target);
    afterLocalEdit();
  });
  window.addEventListener('online', () => { if (state.shared && (state.dirtyParts.size || state.orderDirty)) saveShared(); });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (isShown()) drawCharts(); }, 200);
  });
  renderReportBuilder();
}

const isShown = () => !$('smart-report-container').classList.contains('hidden') && !!(state.A || state.loaded);

/** لوحة إعداد التقرير (الأقسام والخيارات) */
export function renderReportBuilder() {
  const fin = canSeeFinance();
  const chips = (list, kind) => {
    const p = prefs(kind);
    return list.filter(s => !s.finance || fin).map(s => `
    <label class="rb-chip"><input type="checkbox" data-${K(kind).chip}-sec="${s.key}" ${p.off.includes(s.key) ? '' : 'checked'}>
      <span><i class="fas ${s.icon}"></i>${s.title}</span></label>`).join('');
  };
  $('rb-sections').innerHTML = chips(SECTIONS, 'general');
  $('prb-sections').innerHTML = chips(PSECTIONS, 'program');
  const g = prefs('general'), pr = prefs('program');
  $('rb-compare').checked = g.compare;
  $('narrative-toggle').checked = g.narrative;
  $('prb-compare').checked = pr.compare;
  $('prb-narrative').checked = pr.narrative;
}

/** أزرار البرامج: البرامج التي نُفذت في الفترة الحالية */
export function renderProgramFilters() {
  const data = ctx && ctx.getData();
  renderProgramSelect(data);
  const names = ((data && data.programs) || []).map(p => p.name);
  const p = prefs('general');
  $('report-program-filters').innerHTML = names.length
    ? names.map(n => `<label class="rb-chip sm"><input type="checkbox" class="report-prog-checkbox" value="${esc(n)}" ${p.progOff.includes(n) ? '' : 'checked'}><span>${esc(n)}</span></label>`).join('')
    : '<span class="muted-note">لا توجد برامج مسجلة في هذه الفترة.</span>';
}

/** قائمة البرامج المنسدلة: ما نُفّذ في الفترة أولاً (مع أيامه)، ثم بقية البرامج */
function renderProgramSelect(data) {
  const sel = $('prb-program');
  if (!sel || !ctx) return;
  const raw = ctx.getRaw() || {};
  const { active, idle } = R.programChoices({ names: ctx.programNames ? ctx.programNames() : [], data, performance: raw.performance || [] });
  const want = sel.value || prefs('program').program;
  const opt = (p) => `<option value="${esc(p.name)}">${esc(R.programLabel(p.name))}${p.days ? ` — ${esc(R.count(p.days, 'day'))}` : ''}${p.perfOnly ? `${p.days ? ' (أداء يومي فقط)' : ' — أداء يومي فقط'}` : ''}</option>`;
  const html = '<option value="">اختر البرنامج...</option>'
    + (active.length ? `<optgroup label="نُفّذت في الفترة">${active.map(opt).join('')}</optgroup>` : '')
    + (idle.length ? `<optgroup label="لم تُسجل في الفترة">${idle.map(opt).join('')}</optgroup>` : '');
  if (sel.dataset.sig !== html) { sel.innerHTML = html; sel.dataset.sig = html; }
  const names = [...active, ...idle].map(p => p.name);
  sel.value = names.includes(want) ? want : (active[0] ? active[0].name : '');
}

function markStale(text) {
  $('report-stamp').innerHTML = `<i class="fas fa-triangle-exclamation"></i> ${esc(text)}`;
  $('report-stamp').className = 'rt-status';
  $('report-controls').classList.add('stale');
}

export function setReportPeriod(start, end) {
  const text = start === end ? R.arDate(start) : `${R.arDate(start)} — ${R.arDate(end)}`;
  ['rb-period', 'prb-period'].forEach(id => { const el = $(id); if (el) el.textContent = text; });
  if (isShown() && state.A && (state.A.period.start !== start || state.A.period.end !== end)) {
    markStale('تغيّرت الفترة — اضغط «تحديث» لإعادة إنشاء التقرير');
  }
}

/** ورقة التقرير تظهر في تبويب نوعها (التقرير الشامل أو تقرير البرنامج) */
function placePaper(kind = state.kind) {
  const area = $('report-paper-area'), host = $(`sub-view-${K(kind).tab}`);
  if (area && host && area.parentElement !== host) host.appendChild(area);
}

/* ---------------- الإنشاء ---------------- */

async function prevAttendance(prev) {
  const key = `${prev.start}|${prev.end}`;
  const hit = state.prevCache.get(key);
  if (hit && Date.now() - hit.at < 3 * 60 * 1000) return hit.res;
  const res = await DB.fetchAttendance(prev.start, prev.end);
  if (!res.fromCache) state.prevCache.set(key, { at: Date.now(), res });
  return res;
}

async function generate(kind = state.kind) {
  const data = ctx.getData();
  if (!data) return ctx.toast('الرجاء الانتظار حتى يتم تحميل البيانات.', 'warning');
  const program = kind === 'program' ? $('prb-program').value : '';
  if (kind === 'program' && !program) {
    ctx.openTab(K(kind).tab);
    $('prb-program').focus();
    return ctx.toast('اختر البرنامج المطلوب تقريره أولاً', 'warning');
  }
  if (state.loaded) {
    if (state.shared && (state.dirtyParts.size || state.orderDirty)) await saveShared();
    if (state.shared && !confirm('سيُنشأ تقرير جديد من البيانات. النسخة المثبتة للمدرسين تبقى مفتوحة ويمكن فتحها من الشاشة الرئيسية أو الملفات المحفوظة. متابعة؟')) return;
    leaveLoaded();
  } else if (isShown() && state.dirty && !confirm('إعادة إنشاء التقرير ستلغي التعديلات اليدوية والصور المضافة. متابعة؟')) return;
  const { start, end } = ctx.getRange();
  stopEditing();
  state.kind = kind;
  const p = prefs();
  const raw = ctx.getRaw();
  // تقرير البرنامج: سجلات البرنامج وحده (حضوره وأداؤه اليومي) بنفس التحليلات
  const only = (att, perf) => (kind === 'program' ? R.programRecords({ attendance: att, performance: perf, activities: raw.activities || [] }, program) : { attendance: att, performance: perf, activities: raw.activities || [] });
  placePaper();
  $('smart-report-container').classList.add('hidden');
  $('report-controls').classList.add('hidden');
  $('ai-loading').style.display = 'block';

  let prev = null, prevData = null;
  state.prevNote = '';
  if (p.compare) {
    prev = R.previousPeriod(start, end);
    if (prev && prev.end >= '2013-01-01') {
      try {
        const res = await prevAttendance(prev);
        const rows = only(res.rows, []).attendance;
        if (rows.length) {
          prevData = buildDashboard({
            students: raw.students, users: raw.users, activities: raw.activities, leaves: [],
            attendance: rows, performance: [], start: prev.start, end: prev.end, me: ctx.me(), today: ctx.getLocalToday()
          });
        }
        if (res.fromCache) state.prevNote = 'cache';
      } catch (e) { console.warn('previous period', e); }
    }
  }

  if (kind === 'program') {
    const recs = only(raw.attendance || [], raw.performance || []);
    const pdata = buildDashboard({
      students: raw.students, users: raw.users, activities: recs.activities, leaves: [],
      attendance: recs.attendance, performance: recs.performance, start, end, me: ctx.me(), today: ctx.getLocalToday()
    });
    state.A = R.buildProgramAnalytics({ program, data: pdata, orgData: data, prevData, prev, start, end, activities: recs.activities, performance: recs.performance, orgPerformance: raw.performance || [], isCadre });
    state.data = pdata;
    state.fin = null;
  } else {
    state.A = R.buildReportAnalytics({ data, prevData, prev, start, end, activities: raw.activities || [], performance: raw.performance || [], isCadre });
    state.data = data;
    state.fin = financeSnapshot(start, end);
  }
  state.generatedAt = new Date();
  renderPaper();
  state.dirty = false;

  $('ai-loading').style.display = 'none';
  $('smart-report-container').classList.remove('hidden');
  $('report-controls').classList.remove('hidden', 'stale');
  applySections();
  updateToolbar();
  const t = state.generatedAt;
  $('report-stamp').innerHTML = `<i class="fas fa-circle-check"></i> أُنشئ الساعة ${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  await drawCharts();
}

/* ---------------- النسخة المعدّلة ---------------- */

/** الأداة مخفية حالياً. true يعيد زر «تعديل النسب». النسخ المحفوظة تبقى مقروءة بتنبيهها */
const SHOW_ADJUST = false;

const noticeText = (A) => `نسخة معدّلة: أرقام هذا التقرير عُدّلت يدوياً ولا تطابق سجلات الحضور والأداء الفعلية. ${A.changes.map(c => `${c.label}: الفعلي ${c.from}%، وفي هذه النسخة ${c.to}%`).join('. ')}. عدّلها ${A.changedBy} بتاريخ ${R.arDate(ctx.getLocalToday())}.`;
/** يقع قبل عنوان التقرير، خارج الأجزاء القابلة للتحرير، فيُحفظ ويُطبع ويُصدَّر مع النسخة دائماً */
const noticeHTML = (A) => A && A.changes ? `
    <div class="rd-modified" role="note"><b><i class="fas fa-triangle-exclamation"></i> نسخة معدّلة</b><span>${esc(noticeText(A).replace(/^نسخة معدّلة: /, ''))}</span></div>` : '';
const noticeOnPaper = () => { const n = document.querySelector('#smart-report-container > .rd-modified'); return n ? clean(n.textContent) : ''; };
/** سطر يوضح أن الجداول بالأسماء لم تُعدَّل */
const actualNote = (A) => A.changes ? '<p class="rd-note">بيانات هذا الجدول فعلية من السجلات ولم تُعدَّل.</p>' : '';

function adjustForm() {
  const A = state.A;
  if (!A || state.loaded) return ctx.toast('أنشئ التقرير أولاً', 'warning');
  const rates = adjustableRates(A);
  if (!rates.length) return ctx.toast('لا توجد نسب قابلة للتعديل في هذا التقرير', 'warning');
  const read = () => Object.fromEntries(rates.map(r => [r.key, parseNum($(`of-f-${r.key}`).value)]));
  const make = () => Object.assign(adjustReport(A, read()), { changedBy: (ctx.me() || {}).name || '' });
  const preview = () => {
    const box = $('adj-preview');
    try {
      const N = make();
      box.innerHTML = `<table class="office-table"><thead><tr><th>الرقم</th><th>الفعلي</th><th>في النسخة</th></tr></thead><tbody>${adjustPreview(A, N).map(r => `<tr><td>${esc(r.label)}</td><td>${fmt(r.from)}</td><td><b>${fmt(r.to)}</b></td></tr>`).join('')}</tbody></table>`;
    } catch (e) { box.innerHTML = `<p class="muted-note">${esc(e.message)}</p>`; }
  };
  openForm({
    title: 'تعديل نسب التقرير', submitLabel: 'حفظ نسخة معدّلة',
    fields: [
      { id: 'i', type: 'info', html: 'تُحفظ نسخة جديدة ثابتة في «الملفات المحفوظة». التقرير الأصلي والسجلات لا تتغير، ويظهر في أول النسخة تنبيه بالنسب التي عُدّلت.' },
      ...rates.map(r => ({ id: r.key, label: `${r.label} %`, type: 'number', value: r.value, help: r.help })),
      { id: 'p', type: 'custom', wide: true, label: 'الأرقام قبل وبعد', html: () => '<div id="adj-preview" class="table-container"></div>', mount: (form) => { form.addEventListener('input', preview); preview(); }, read: () => null }
    ],
    onSubmit: async () => { await saveAdjusted(make()); return false; }
  });
}

async function saveAdjusted(N) {
  const A0 = state.A;
  if (state.dirty && !confirm('التعديلات اليدوية على النصوص لن تنتقل إلى النسخة المعدّلة (الصور تنتقل). متابعة؟')) throw new Error('لم تُحفظ النسخة');
  stopEditing();
  const photos = Object.fromEntries([...document.querySelectorAll('#smart-report-content .rd-photos')].map(x => [x.id, x.innerHTML]));
  const draw = (A) => { state.A = A; renderPaper(); Object.entries(photos).forEach(([id, html]) => { const el = $(id); if (el) el.innerHTML = html; }); applySections(); };
  try {
    draw(N);
    const content = captureContent(), model = excelModel();
    const title = `${fileBase()} (نسخة معدّلة)`, subtitle = clean(($('report-period-text') || {}).textContent);
    if (contentBytes(content) + contentBytes(model) > MAX_SHARED_BYTES) throw new Error('حجم النسخة أكبر من المسموح. قلل الصور ثم أعد المحاولة.');
    const id = DB.newId('documents');
    const data = { type: 'smart-report', title, subtitle, tables: {}, content, privateParts: {}, fullOrder: content.order, reportType: state.kind, program: N.program || '', modified: true, changes: N.changes, excelJson: JSON.stringify(model) };
    const res = await DB.officeBatch(ctx.me(), [{ op: 'add', col: 'documents', id, data }], 'saveDocument');
    state.dirty = false;
    openSavedReport(Object.assign({ _id: id }, data));
    ctx.toast(res.result === 'local' ? 'حُفظت النسخة المعدّلة على الجهاز وتُرفع عند الاتصال' : 'حُفظت النسخة المعدّلة في الملفات المحفوظة', 'success');
  } catch (e) {
    if (!state.loaded) { draw(A0); drawCharts(); }
    throw e;
  }
}

function renderPaper() {
  const A = state.A, st = officeSettings();
  const title = state.kind === 'program' ? `تقرير برنامج ${R.programLabel(A.program)}` : 'التقرير الفني والإداري الشامل';
  $('smart-report-container').innerHTML = `
    ${letterheadHTML({ header: ORG })}${noticeHTML(A)}
    <div class="rd-title">
      <h1>${esc(title)}</h1>
      <p class="rd-period" id="report-period-text">عن الفترة ${esc(A.period.label)}</p>
      <div class="rd-meta">
        <span><i class="far fa-calendar"></i> تاريخ الإصدار: ${esc(R.arDate(ctx.getLocalToday()))}</span>
      </div>
    </div>
    <nav class="rd-toc" id="rd-toc" aria-label="محتويات التقرير"></nav>
    <div id="smart-report-content" class="formatted-content rd-body">
      ${K().sections().filter(s => !s.finance || (state.fin && state.fin.used)).map(s => sectionHTML(s.key)).join('')}
    </div>
    <div class="rd-signs">
      <div><b>مدير الجمعية</b><span class="line"></span><span></span></div>
      <div><b>يعتمد، رئيس مجلس الإدارة</b><span class="line"></span><span>${esc(st.chairman || '')}</span></div>
    </div>
    <div class="rd-foot">${esc(footerTextOf(st))}</div>`;
}

const BODIES = {
  summary: bodySummary, trends: bodyTrends, programs: bodyPrograms, students: bodyStudents,
  followup: bodyFollowup, cadres: bodyCadres, team: bodyTeam, finance: bodyFinance, recs: bodyRecs
};

function sectionHTML(key, photos = '') {
  const s = K().sections().find(x => x.key === key);
  return `<section class="rd-sec" id="sec-${key}" data-sec="${key}">
    <h2 class="section-head"><span class="sec-no"></span><i class="fas ${s.icon}"></i><span class="sec-title">${s.title}</span>
      <button class="btn-remove no-print" data-action="remove-section" data-sec="${key}" title="إخفاء القسم من التقرير" aria-label="إخفاء القسم"><i class="fas fa-eye-slash"></i></button></h2>
    ${K().bodies()[key](state.A)}
    <div class="rd-photos" id="photos-${key}">${photos}</div>
    <button class="rd-add-photo no-print" data-action="report-add-photos" data-target="photos-${key}"><i class="fas fa-camera"></i> إضافة صور</button>
  </section>`;
}

/** إعادة بناء قسم واحد (مع الإبقاء على صوره) */
function refreshSection(key) {
  if (!isShown()) return;
  const el = $(`sec-${key}`);
  if (!el) return;
  const photos = (el.querySelector('.rd-photos') || {}).innerHTML || '';
  el.outerHTML = sectionHTML(key, photos);
  applySections();
  if (key === 'trends') drawCharts();
}

function setSection(key, on, kind = state.kind) {
  const off = new Set(prefs(kind).off);
  if (on) off.delete(key); else off.add(key);
  savePrefs({ off: [...off] }, kind);
  const cb = document.querySelector(`[data-${K(kind).chip}-sec="${key}"]`);
  if (cb) cb.checked = on;
  if (kind !== state.kind) return;
  applySections();
  if (on && key === 'trends') drawCharts();
}

function applySections() {
  const off = state.loaded ? [] : prefs().off;
  document.querySelectorAll('#smart-report-content .rd-sec').forEach(s => s.classList.toggle('rd-off', off.includes(s.dataset.sec)));
  const toc = $('rd-toc');
  if (toc) {
    const secs = [...document.querySelectorAll('#smart-report-content .rd-sec:not(.rd-off)')];
    toc.innerHTML = secs.length ? `<b>محتويات التقرير</b>${secs.map((s, i) => `<span>${i + 1}. ${esc(s.querySelector('.sec-title').textContent)}</span>`).join('')}` : '';
  }
}

/* ---------------- مكونات العرض ---------------- */

const muted = (t) => `<p class="rd-empty">${t}</p>`;

function deltaHTML(c) {
  if (!c) return '';
  const icon = c.dir === 'up' ? 'fa-arrow-up' : c.dir === 'down' ? 'fa-arrow-down' : 'fa-equals';
  const word = c.dir === 'up' ? 'ارتفاع' : c.dir === 'down' ? 'انخفاض' : 'دون تغيير';
  const val = c.dir === 'flat' ? '' : c.pct != null ? `${Math.abs(c.pct)}%` : `${c.diff > 0 ? '+' : ''}${fmt(c.diff)}`;
  return `<span class="k-delta ${c.dir}" title="الفترة السابقة: ${fmt(c.prev)}"><i class="fas ${icon}"></i> ${word} ${val}</span>`;
}

function kpiTile(label, value, delta, note) {
  return `<div class="rd-kpi"><span class="k-label">${label}</span><b class="k-value">${value}</b>${delta ? deltaHTML(delta) : note ? `<span class="k-note">${note}</span>` : ''}</div>`;
}

/** جدول أعمدة أفقية (يُقرأ كجدول ويُطبع بوضوح) */
function barTable(rows, head) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return `<table class="rd-bars"><thead><tr><th>${head[0]}</th><th class="bar-cell" data-docx="skip"></th><th>${head[1]}</th></tr></thead><tbody>
    ${rows.map(r => `<tr><th scope="row">${esc(r.label)}</th><td class="bar-cell" data-docx="skip"><span style="width:${Math.max(2, Math.round(r.value / max * 100))}%"></span></td><td class="num">${fmt(r.value)}${r.extra ? ` <small>${esc(r.extra)}</small>` : ''}</td></tr>`).join('')}
  </tbody></table>`;
}

/** شريط مقسّم (جزء من كل) مع مفتاح بالأسماء والأعداد */
function segBar(parts, label) {
  const total = parts.reduce((s, p) => s + p.count, 0) || 1;
  return `<div class="rd-seg" role="img" aria-label="${esc(label + ': ' + parts.map(p => `${p.name} ${p.count}`).join('، '))}">
    <div class="rd-seg-bar" data-docx="skip">${parts.filter(p => p.count).map(p => {
      const share = Math.round(p.count / total * 100);
      return `<span style="flex:${p.count};background:${p.bg};color:${p.fg}" title="${esc(p.name)}: ${p.count} (${share}%)">${share >= 9 ? share + '%' : ''}</span>`;
    }).join('')}</div>
    <table class="rd-legend"><tbody>${parts.map(p => `<tr><td><i style="background:${p.bg}"></i>${esc(p.name)}${p.hint ? ` <small>(${esc(p.hint)})</small>` : ''}</td><td class="num">${p.count}</td><td class="num muted">${Math.round(p.count / total * 100)}%</td></tr>`).join('')}</tbody></table>
  </div>`;
}

function rankCell(i) {
  return i < 3 ? `<i class="fas fa-medal medal-${i + 1}" aria-hidden="true"></i><span class="sr">${i + 1}</span>` : i + 1;
}

const shortAr = (iso) => { const s = R.arDate(iso); return s.slice(0, s.lastIndexOf(' ')); };
const dayAr = (iso) => R.AR_WEEKDAYS[R.weekdayOf(iso)];

/* ---------------- الأقسام ---------------- */

function bodySummary(A) {
  const k = A.kpis, c = A.comparison;
  const insights = R.reportInsights(A);
  const p = prefs();
  let note = '';
  if (c) note = `<p class="rd-note">المقارنة بالفترة السابقة من ${esc(R.arDate(c.period.start))} إلى ${esc(R.arDate(c.period.end))}${state.prevNote ? ' (من البيانات المحفوظة على هذا الجهاز)' : ''}.</p>`;
  else if (p.compare && k.workingDays) note = '<p class="rd-note">لا توجد بيانات حضور للفترة السابقة للمقارنة بها.</p>';
  return `<p class="rd-lead">${esc(R.executiveSummary(A, ORG.org))}</p>
    <div class="rd-kpis">
      ${kpiTile('المستفيدون الفعليون', fmt(k.beneficiaries), c && c.beneficiaries)}
      ${kpiTile('نسبة الوصول', `${k.reach}%`, null, `${fmt(k.registered - A.absentRegistered.length)} من ${fmt(k.registered)} مسجلاً`)}
      ${kpiTile('إجمالي مرات الحضور', fmt(k.attendances), c && c.attendances)}
      ${kpiTile('متوسط الحضور اليومي', fmt(k.avgDaily), c && c.avgDaily)}
      ${kpiTile('أيام العمل', fmt(k.workingDays), c && c.workingDays)}
      ${kpiTile('البرامج المنفذة', fmt(k.programs), c && c.programs)}
    </div>
    ${note}
    ${insights.length ? `<h3>أبرز النتائج</h3><ul class="rd-list">${insights.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
}

function trendTitle(p, unit) {
  if (unit === 'day') return `${dayAr(p.key)} ${R.arDate(p.key)}`;
  if (unit === 'week') return `أسبوع ${R.arDate(p.first || p.key)}`;
  return `${p.label}${p.key.length === 7 && !/\d/.test(p.label) ? ' ' + p.key.slice(0, 4) : ''}`;
}

function bodyTrends(A) {
  if (!A.trend.points.length) return muted(A.program ? 'لم يُسجل حضور لطلاب البرنامج في هذه الفترة.' : 'لا توجد أيام عمل مسجلة في هذه الفترة.');
  const unit = A.trend.unit;
  const dk = A.program ? 'day' : 'workday';
  const caption = { day: `عدد الطلاب الحاضرين في كل ${A.program ? 'يوم تنفيذ للبرنامج' : 'يوم عمل'}`, week: 'متوسط الحضور اليومي في كل أسبوع', month: 'متوسط الحضور اليومي في كل شهر' }[unit];
  const peak = A.perDay.reduce((m, d) => d.count > m.count ? d : m, A.perDay[0]);
  const low = A.perDay.reduce((m, d) => d.count < m.count ? d : m, A.perDay[0]);
  const w = A.within;
  return `<figure class="rd-figure">
      <figcaption>${caption}</figcaption>
      <div class="rd-chart" data-chart="trend"><canvas role="img" aria-label="${esc(caption)}"></canvas><span class="rd-cross" hidden></span><span class="rd-tip" hidden></span></div>
      <details class="rd-data no-print"><summary>عرض بيانات الرسم</summary>
        <table class="report-table rd-table"><thead><tr><th>${unit === 'day' ? 'اليوم' : unit === 'week' ? 'الأسبوع' : 'الشهر'}</th><th>${unit === 'day' ? 'عدد الطلاب' : 'متوسط الحضور اليومي'}</th>${unit === 'day' ? '' : `<th>${A.program ? 'أيام التنفيذ' : 'أيام العمل'}</th>`}</tr></thead>
        <tbody>${A.trend.points.map(p => `<tr><td>${esc(trendTitle(p, unit))}</td><td>${fmt(p.value)}</td>${unit === 'day' ? '' : `<td>${p.days}</td>`}</tr>`).join('')}</tbody></table>
      </details>
    </figure>
    <div class="rd-two">
      <div>
        <h3>الحضور حسب أيام الأسبوع</h3>
        ${barTable(A.weekdays.map(d => ({ label: d.name, value: d.avg, extra: `(${R.count(d.days, dk)})` })), ['اليوم', 'متوسط الحضور'])}
      </div>
      <div>
        <h3>مؤشرات الحضور</h3>
        <ul class="rd-list compact">
          <li>أعلى حضور في يوم واحد: <b>${R.count(peak.count, 'student')}</b> (${esc(dayAr(peak.date))} ${esc(R.arDate(peak.date))}).</li>
          <li>أقل حضور في يوم واحد: <b>${R.count(low.count, 'student')}</b> (${esc(dayAr(low.date))} ${esc(R.arDate(low.date))}).</li>
          <li>متوسط أيام الحضور للطالب: <b>${fmt(A.kpis.avgDays)}</b> من ${R.count(A.kpis.workingDays, dk, 'gen')}${!A.program ? '' : A.exec && A.exec.days > A.kpis.workingDays ? ' سُجّل فيها حضور البرنامج' : ' للبرنامج'}.</li>
          ${w ? `<li>متوسط الحضور في النصف الأول من الفترة <b>${fmt(w.first)}</b> مقابل <b>${fmt(w.second)}</b> في النصف الثاني (${w.change > 0 ? '+' : ''}${w.change}%).</li>` : ''}
        </ul>
      </div>
    </div>`;
}

function bodyPrograms(A) {
  if (!A.programs.length) return muted('لم تُسجل برامج في هذه الفترة.');
  const p = prefs();
  const progs = A.programs.filter(x => !p.progOff.includes(x.name)).sort((a, b) => b.days - a.days || b.beneficiaries - a.beneficiaries);
  if (!progs.length) return muted('لم يتم اختيار أي برنامج. اختر البرامج من «إعداد التقرير».');
  const maxDays = Math.max(1, ...progs.map(x => x.days));
  return `<div class="table-container"><table class="report-table rd-table">
      <thead><tr><th style="width:28%">البرنامج</th><th style="width:26%">أيام التنفيذ</th><th style="width:16%">المستفيدون</th><th style="width:15%">أنشطة المنهج</th><th style="width:15%">التغطية</th></tr></thead>
      <tbody>${progs.map(x => `<tr>
        <td class="strong">${esc(x.name)}</td>
        <td><span class="cell-bar" data-docx="skip"><span style="width:${Math.round(x.days / maxDays * 100)}%"></span></span><b>${x.days}</b></td>
        <td>${x.beneficiaries}</td>
        <td>${x.defined ? `${x.done} من ${x.defined}` : '—'}</td>
        <td>${x.coverage == null ? '—' : x.coverage + '%'}</td></tr>`).join('')}</tbody>
    </table></div>
    ${programDetails(progs, p.narrative, A)}`;
}

/** تفاصيل كل برنامج: الأنشطة المنفذة حسب المستوى + ما سجله المدرسون في «الأداء اليومي» */
function programDetails(progs, narrative, A) {
  const p = prefs();
  const names = progs.map(x => x.name);
  const settings = ((state.data && state.data.settings) || []).filter(s => s.count > 0);
  const perf = (A.perf || []).filter(g => !p.progOff.includes(g.program));
  // برامج الحضور أولاً، ثم برامج لها سجل أداء فقط (مثل منتسوري)
  const order = [...names, ...perf.map(g => g.program).filter(n => !names.includes(n))];
  const blocks = [];
  for (const prog of order) {
    const acts = byChoiceOrder(settings.filter(s => s.program === prog), prog);
    const g = perf.find(x => x.program === prog);
    if (!acts.length && !g) continue;
    const info = progs.find(x => x.name === prog);
    const levels = levelsOf(acts);
    if (narrative) blocks.push(programNarrative(prog, info, levels, acts.length, g));
    else {
      const meta = acts.length ? R.count(acts.length, 'activity') : '';
      blocks.push(`<div class="rd-prog"><h4>${esc(prog)} <small>${esc(meta)}</small></h4>
        ${activitiesTable(levels)}
        ${g ? perfFacts(g) : ''}</div>`);
    }
  }
  if (!blocks.length) return '<p class="rd-note">لم تُسجل أنشطة تفصيلية في «الأداء اليومي» للبرامج المختارة خلال الفترة.</p>';
  return '<h3>تفاصيل الأنشطة المنفذة</h3>' + blocks.join('');
}

/** الأنشطة مجمعة حسب المستوى / الوحدة (بترتيبها) */
function levelsOf(acts) {
  const levels = new Map();
  acts.forEach(a => {
    const level = a.level || 'عام';
    if (!levels.has(level)) levels.set(level, []);
    levels.get(level).push(a);
  });
  return levels;
}

/** جدول الأنشطة المنفذة حسب المستوى مع مرات التنفيذ */
function activitiesTable(levels) {
  let rows = '';
  for (const [lvl, list] of levels) {
    list.forEach((a, i) => {
      rows += `<tr>${i === 0 ? `<td rowspan="${list.length}" class="strong">${esc(lvl)}</td>` : ''}<td class="txt">${esc(a.keyword)}</td><td>${a.count}</td></tr>`;
    });
  }
  return rows ? `<div class="table-container"><table class="report-table rd-table"><thead><tr><th style="width:26%">المستوى / الوحدة</th><th>النشاط المنفذ</th><th style="width:16%">مرات التنفيذ</th></tr></thead><tbody>${rows}</tbody></table></div>` : '';
}

/** ترتيب الأنشطة المنفذة (ومستوياتها) بترتيب قائمة الاختيارات: الوحدة الأولى قبل الثانية وهكذا */
function byChoiceOrder(acts, prog) {
  const choices = sortChoices(((ctx.getRaw() || {}).activities || []).filter(c => isActivity(c) && c.program === prog));
  const act = new Map(), lvl = new Map();
  choices.forEach((c, i) => {
    const k = normText(c.keyword);
    if (!act.has(k)) act.set(k, i);
    const l = c.level || 'عام';
    if (!lvl.has(l)) lvl.set(l, i);
  });
  const rank = (m, k) => (m.has(k) ? m.get(k) : Infinity);
  return acts.map((a, i) => ({ a, i })).sort((x, y) =>
    (rank(lvl, x.a.level || 'عام') - rank(lvl, y.a.level || 'عام')) || (rank(act, normText(x.a.keyword)) - rank(act, normText(y.a.keyword))) || (x.i - y.i)
  ).map(x => x.a);
}

const kidsText = (g) => !g.avgKids ? '' : g.maxKids > g.avgKids ? `${R.count(g.avgKids, 'child')} في المتوسط (أعلاه ${g.maxKids})` : R.count(g.avgKids, 'child');

/** سجل الإنجازات كاملاً بتواريخه (تقرير البرنامج) */
function achievementsLog(g) {
  if (!g || !g.achievements.length) return '';
  return `<div class="rd-achlog"><h4 class="rd-mini"><i class="fas fa-trophy" data-docx="skip"></i> سجل الإنجازات</h4>
      <ul class="rd-list">${g.achievements.map(a => `<li><b>${esc(R.arDate(a.date))}:</b> ${esc(a.text)}</li>`).join('')}</ul></div>`;
}

/**
 * حقائق الأداء اليومي لبرنامج: الجلسات، الأساليب، الإنجازات، المعوقات، قصص النجاح.
 * التقرير الشامل يقتبس آخر 3 إنجازات، وتقرير البرنامج (fullLog) يعرض سجل الإنجازات كاملاً.
 */
function perfFacts(g, { fullLog = false } = {}) {
  const li = (label, list) => list.length ? `<li><b>${label}:</b> ${esc(rankedText(list, { max: 8 }))}</li>` : '';
  const ach = fullLog ? [] : g.achievements.slice(-3);
  return `<ul class="rd-list rd-pfacts">
      ${kidsText(g) ? `<li><b>عدد الأولاد:</b> ${esc(kidsText(g))}</li>` : ''}
      ${li('الأساليب والوسائل', g.methods)}
      ${li('الإنجازات والنتائج', g.outcomes)}
      ${li('المعوقات والاحتياجات', g.issues)}
    </ul>
    ${ach.length ? `<p class="rd-quote"><b>من سجل الإنجازات:</b> ${ach.map(a => `${esc(a.text)} <small>(${esc(R.arDate(a.date))})</small>`).join(' — ')}</p>` : ''}
    ${fullLog ? achievementsLog(g) : ''}
    ${g.stories.length ? `<div class="rd-stories"><h4 class="rd-mini"><i class="fas fa-arrow-trend-up" data-docx="skip"></i> قصص النجاح</h4>
      <ul class="rd-list">${g.stories.map(s => `<li><b>${esc(s.name)}</b>${s.progress ? `: ${esc(s.progress)}` : ''}${s.text ? `${s.progress ? ' — ' : ': '}${esc(s.text)}` : ''}</li>`).join('')}</ul></div>` : ''}`;
}

function programNarrative(prog, info, levels, total, g) {
  const parts = [...levels.entries()].map(([lvl, acts]) => `في ${lvl}: ${acts.map(a => a.keyword).join('، ')}`);
  let t = `<b>برنامج ${esc(prog)}:</b> `;
  if (info) t += `نُفّذ البرنامج على مدار ${esc(R.count(info.days, 'day', 'gen'))}، واستفاد منه ${esc(R.count(info.beneficiaries, 'beneficiary'))}. `;
  if (total) t += `وتضمنت الأنشطة ${esc(R.count(total, 'activity', 'acc'))}: ${esc(parts.join('؛ '))}. `;
  if (g) {
    if (g.avgKids) t += `وبلغ متوسط عدد الأولاد ${esc(R.count(g.avgKids, 'child'))}. `;
    if (g.methods.length) t += `واعتمد التنفيذ على ${esc(rankedText(g.methods, { max: 4, counts: false }))}. `;
    if (g.outcomes.length) t += `ومن أبرز النتائج: ${esc(rankedText(g.outcomes, { max: 4, counts: false }))}. `;
    if (g.issues.length) t += `وواجه البرنامج: ${esc(rankedText(g.issues, { max: 3, counts: false }))}. `;
    if (g.stories.length) t += `ومن قصص النجاح: ${esc(g.stories.slice(0, 4).map(s => s.progress ? `${s.name} (${s.progress})` : s.name).join('، '))}.`;
  }
  return `<p class="narrative-para">${t.trim()}</p>`;
}

function bodyStudents(A) {
  const n = A.kpis.beneficiaries;
  if (!n) return muted(A.program ? 'لم يُسجل حضور لطلاب البرنامج خلال هذه الفترة.' : 'لم يحضر أي طالب خلال هذه الفترة.');
  const W = A.kpis.workingDays;
  const attOnly = A.program && A.exec && A.exec.days > A.kpis.workingDays;
  const unit = !A.program ? 'أيام العمل' : attOnly ? 'أيام الحضور المسجلة' : 'أيام التنفيذ';
  const seg = VIZ.commitment.map(c => Object.assign({}, c, { hint: c.hint.replace('أيام العمل', unit), count: A.segments[c.key].length }));
  const shifts = A.shifts.map(s => ({ name: s.name, count: s.count, bg: (VIZ.shifts[s.name] || VIZ.shifts['غير محدد'])[0], fg: (VIZ.shifts[s.name] || VIZ.shifts['غير محدد'])[1] }));
  let html = `<div class="rd-two">
      <div><h3>مستوى الانتظام <small>نسبة أيام الحضور من ${!A.program ? 'أيام العمل' : attOnly ? 'أيام الحضور المسجلة للبرنامج' : 'أيام تنفيذ البرنامج'}</small></h3>${segBar(seg, 'مستوى الانتظام')}</div>
      <div><h3>التوزيع حسب الفترة</h3>${segBar(shifts, 'التوزيع حسب الفترة')}</div>
    </div>
    <h3>لوحة الشرف: الأكثر التزاماً</h3>${actualNote(A)}
    <div class="table-container"><table class="report-table rd-table">
      <thead><tr><th style="width:9%">الترتيب</th><th>اسم الطالب</th><th style="width:14%">الفترة</th><th style="width:15%">أيام الحضور</th><th style="width:15%">نسبة الحضور</th></tr></thead>
      <tbody>${A.top.map((s, i) => `<tr class="${i < 3 ? 'honor-row' : ''}"><td>${rankCell(i)}</td><td class="strong">${esc(s.name)}</td><td>${esc(isCadre(s) ? 'كادر' : (s.shift || '—'))}</td><td>${s.days}</td><td>${R.pct(s.days, W)}%</td></tr>`).join('')}</tbody>
    </table></div>`;
  if (A.upgrades.length && !A.program) {
    html += `<h3>ترقيات المستويات</h3>
      <div class="table-container"><table class="report-table rd-table"><thead><tr><th style="width:14%">الكود</th><th>اسم الطالب</th><th style="width:22%">المستوى السابق</th><th style="width:22%">المستوى الجديد</th></tr></thead>
      <tbody>${A.upgrades.map(s => `<tr><td>${esc(s.id)}</td><td class="strong">${esc(s.name)}</td><td>${esc(s.currentLevel)}</td><td class="good"><i class="fas fa-arrow-up" aria-hidden="true"></i> ${esc(s.newLevel)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  if (A.unregistered) html += `<p class="rd-note">سُجّل حضور ${esc(R.count(A.unregistered, 'student'))} بأكواد غير موجودة في كشف الطلاب؛ يُنصح بإضافتهم إلى الكشف.</p>`;
  return html;
}

function bodyFollowup(A) {
  const list = A.followUp;
  let html = A.program
    ? `<p>الطلاب الذين حضروا البرنامج ${R.FOLLOW_UP.minDays} أيام أو أكثر ثم غابوا عن آخر ${R.FOLLOW_UP.missed} أيام تنفيذ متتالية أو أكثر في الفترة. يُقترح التواصل مع أسرهم لمعرفة أسباب الانقطاع.</p>`
    : `<p>الطلاب الذين حضروا ${R.FOLLOW_UP.minDays} أيام أو أكثر ثم غابوا ${R.FOLLOW_UP.missed} أيام عمل متتالية أو أكثر حتى آخر يوم عمل في الفترة. يُقترح التواصل مع أسرهم لمعرفة أسباب الانقطاع.</p>`;
  html += actualNote(A);
  if (list.length) {
    const shown = list.slice(0, 30);
    html += `<div class="table-container"><table class="report-table rd-table">
      <thead><tr><th style="width:7%">م</th><th>اسم الطالب</th><th style="width:11%">الكود</th><th style="width:12%">الفترة</th><th style="width:13%">أيام الحضور</th><th style="width:16%">آخر حضور</th><th style="width:15%">${A.program ? 'أيام تنفيذ فائتة' : 'أيام عمل فائتة'}</th></tr></thead>
      <tbody>${shown.map((s, i) => `<tr><td>${i + 1}</td><td class="strong">${esc(s.name)}</td><td>${esc(s.id)}</td><td>${esc(isCadre(s) ? 'كادر' : (s.shift || '—'))}</td><td>${s.days}</td><td>${esc(shortAr(s.lastDate))}</td><td class="bad">${s.missed}</td></tr>`).join('')}</tbody>
    </table></div>`;
    if (list.length > shown.length) html += `<p class="rd-note">و${esc(R.count(list.length - shown.length, 'student'))} آخرون (القائمة الكاملة في ملف Excel).</p>`;
  } else {
    html += muted('لا يوجد طلاب منقطعون وفق هذا المعيار خلال الفترة.');
  }
  if (A.absentRegistered.length && !A.program) html += `<p class="rd-note">كما لم يحضر ${fmt(A.absentRegistered.length)} من الطلاب المسجلين في الكشف أي يوم خلال الفترة.</p>`;
  return html;
}

function bodyCadres(A) {
  if (A.program) {
    if (!A.cadres.length) return muted('لم يشارك كوادر في البرنامج خلال هذه الفترة.');
    return `<p>شارك ${esc(R.count(A.cadres.length, 'cadre'))} في البرنامج، مرتبين حسب أيام الحضور:</p>${actualNote(A)}
      <div class="table-container"><table class="report-table rd-table">
        <thead><tr><th style="width:10%">الترتيب</th><th>اسم الكادر</th><th style="width:18%">أيام الحضور</th><th style="width:18%">نسبة الحضور</th></tr></thead>
        <tbody>${A.cadres.map((c, i) => `<tr class="${i < 3 ? 'honor-row' : ''}"><td>${rankCell(i)}</td><td class="strong">${esc(c.name)}</td><td>${c.days || 0}</td><td>${R.pct(c.days || 0, A.kpis.workingDays)}%</td></tr>`).join('')}</tbody>
      </table></div>`;
  }
  if (!A.cadres.length) return muted('لم يشارك كوادر في الأنشطة خلال هذه الفترة.');
  return `<p>شارك ${esc(R.count(A.cadres.length, 'cadre'))} في أنشطة الفترة، مرتبين حسب أيام الحضور:</p>${actualNote(A)}
    <div class="table-container"><table class="report-table rd-table">
      <thead><tr><th style="width:10%">الترتيب</th><th>اسم الكادر</th><th style="width:16%">أيام الحضور</th><th style="width:36%">البرامج</th></tr></thead>
      <tbody>${A.cadres.map((c, i) => `<tr class="${i < 3 ? 'honor-row' : ''}"><td>${rankCell(i)}</td><td class="strong">${esc(c.name)}</td><td>${c.days || 0}</td><td class="small">${esc([...new Set(c.programs || [])].join('، ') || '—')}</td></tr>`).join('')}</tbody>
    </table></div>`;
}

function bodyTeam(A) {
  const team = A.team.filter(t => t.presentDays || t.leaveDays);
  const idle = A.team.filter(t => !t.presentDays && !t.leaveDays && t.role !== 'Admin');
  if (!team.length) return muted('لم يُسجَّل حضور لفريق العمل في هذه الفترة.');
  const W = A.kpis.workingDays;
  return `<div class="table-container"><table class="report-table rd-table">
      <thead><tr><th style="width:20%">الاسم</th><th style="width:12%">أيام الحضور</th><th style="width:11%">الإجازات</th><th style="width:22%">المشاركة في أيام العمل</th><th>البرامج</th></tr></thead>
      <tbody>${team.map(t => `<tr>
        <td class="strong">${esc(t.name)}</td><td>${t.presentDays}</td><td>${t.leaveDays}</td>
        <td><span class="cell-bar" data-docx="skip"><span style="width:${t.participation}%"></span></span><b>${t.participation}%</b></td>
        <td class="small">${esc(t.programs.join('، ') || '—')}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="rd-note">المشاركة = أيام حضور العضو ÷ أيام عمل الجمعية في الفترة (${esc(R.count(W, 'workday'))}).${idle.length ? ` لم يُسجَّل حضور خلال الفترة لـ: ${esc(idle.map(t => t.name).join('، '))}.` : ''}</p>`;
}

function bodyFinance() {
  const f = state.fin;
  if (!f) return '';
  const tiles = `<div class="rd-kpis five">
      ${kpiTile('رصيد أول الفترة', moneyText(f.opening))}
      ${kpiTile('الإيرادات', moneyText(f.income))}
      ${kpiTile('المصروفات', moneyText(f.expense))}
      ${kpiTile('صافي الفترة', moneyText(f.net))}
      ${kpiTile('رصيد آخر الفترة', moneyText(f.closing))}
    </div>`;
  if (!f.count) return tiles + '<p class="rd-note">لم تُسجل حركات خزينة خلال هذه الفترة.</p>';
  return tiles + `<h3>الإيرادات والمصروفات حسب البند</h3>
    <div class="table-container"><table class="report-table rd-table">
      <thead><tr><th style="width:16%">النوع</th><th>البند</th><th style="width:16%">عدد الحركات</th><th style="width:24%">الإجمالي</th></tr></thead>
      <tbody>${f.categories.map(c => `<tr><td class="${c.type === 'income' ? 'good' : 'bad'}">${c.type === 'income' ? 'إيراد' : 'مصروف'}</td><td class="strong">${esc(c.category)}</td><td>${c.count}</td><td>${esc(moneyText(c.total))}</td></tr>`).join('')}</tbody>
    </table></div>
    <p class="rd-note">من سجل الخزينة في النظام (${esc(R.count(f.count, 'time'))} حركة خلال الفترة).</p>`;
}

function bodyRecs(A) {
  const recs = R.reportRecommendations(A);
  return `<h3>التوصيات المقترحة</h3>
    <ol class="rd-recs">${recs.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
    <p class="rd-note no-print">التوصيات مقترحة تلقائياً من البيانات؛ يمكن تعديلها أو حذفها من «تعديل يدوي» قبل الطباعة.</p>
    <h3>ملاحظات فريق العمل</h3>
    ${A.notes.length ? `<ul class="rd-list">${A.notes.slice(0, 20).map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : muted('لم تُدوّن ملاحظات في سجل المتابعة خلال الفترة.')}`;
}

/* ---------------- أقسام تقرير البرنامج ---------------- */

function pSummary(A) {
  const k = A.kpis, c = A.comparison, g = A.programPerf, cu = A.curriculum;
  const tiles = [];
  const ex = A.exec || { days: k.workingDays, attendanceDays: k.workingDays };
  const daysSub = [A.org.workingDays ? `من ${R.count(A.org.workingDays, 'workday', 'gen')}` : '', ex.days > k.workingDays && k.workingDays ? `الحضور مسجل في ${R.count(k.workingDays, 'day', 'gen')}` : ''].filter(Boolean).join(' · ');
  if (k.workingDays) {
    tiles.push(kpiTile('المستفيدون', fmt(k.beneficiaries), c && c.beneficiaries, A.org.beneficiaries ? `${A.share.beneficiaries}% من مستفيدي الجمعية` : ''));
    tiles.push(kpiTile('أيام التنفيذ', fmt(ex.days), ex.days > k.workingDays ? null : c && c.workingDays, daysSub));
    tiles.push(kpiTile('إجمالي مرات الحضور', fmt(k.attendances), c && c.attendances));
    tiles.push(kpiTile('متوسط الحضور اليومي', fmt(k.avgDaily), c && c.avgDaily));
  } else {
    if (ex.days) tiles.push(kpiTile('أيام التنفيذ', fmt(ex.days), null, daysSub || 'من «الأداء اليومي»'));
    if (g && g.avgKids) tiles.push(kpiTile('عدد الأولاد', fmt(g.avgKids), null, g.maxKids > g.avgKids ? `في المتوسط · أعلاه ${g.maxKids}` : ''));
  }
  if (cu.defined) tiles.push(kpiTile('أنشطة المنهج المنفذة', `${fmt(cu.done)} من ${fmt(cu.defined)}`, null, `نسبة التنفيذ ${cu.coverage}%`));
  else if (cu.free) tiles.push(kpiTile('الأنشطة المسجلة', fmt(cu.free)));
  if (A.stories.length) tiles.push(kpiTile('قصص النجاح', fmt(A.stories.length)));
  let note = '';
  if (c) note = `<p class="rd-note">المقارنة بحضور البرنامج في الفترة السابقة من ${esc(R.arDate(c.period.start))} إلى ${esc(R.arDate(c.period.end))}${state.prevNote ? ' (من البيانات المحفوظة على هذا الجهاز)' : ''}.</p>`;
  else if (prefs().compare && k.workingDays) note = '<p class="rd-note">لا توجد بيانات حضور للبرنامج في الفترة السابقة للمقارنة بها.</p>';
  const insights = R.programInsights(A);
  return `<p class="rd-lead">${esc(R.programSummary(A, ORG.org))}</p>
    ${tiles.length ? `<div class="rd-kpis">${tiles.join('')}</div>` : ''}
    ${note}
    ${insights.length ? `<h3>أبرز النتائج</h3><ul class="rd-list">${insights.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}`;
}

/** الأنشطة المنفذة حسب المستوى + حقائق الأداء اليومي + ما تبقى من المنهج */
function pActivities(A) {
  const prog = A.program, g = A.programPerf, k = A.kpis;
  const acts = byChoiceOrder(A.executed, prog);
  const levels = levelsOf(acts);
  let html;
  if (!acts.length && !g) html = muted('لم تُسجل أنشطة للبرنامج في «الأداء اليومي» خلال الفترة.');
  else if (prefs().narrative) html = programNarrative(prog, k.workingDays ? { days: (A.exec || {}).days || k.workingDays, beneficiaries: k.beneficiaries } : null, levels, acts.length, g) + achievementsLog(g);
  else {
    const cu = A.curriculum;
    const intro = `نُفّذ خلال الفترة ${R.count(acts.length, 'activity')}${cu.done && cu.free && !A.changes ? ` (منها ${cu.done} من المنهج المعرّف)` : ''}، حسب المستوى / الوحدة:`;
    html = `${acts.length ? `<p>${esc(intro)}</p>${actualNote(A)}${activitiesTable(levels)}` : ''}${g ? perfFacts(g, { fullLog: true }) : ''}`;
  }
  if (A.remaining.length && !(A.changedKeys || []).includes('coverage')) {
    const MAX = 60;
    const rem = byChoiceOrder(A.remaining, prog);
    html += `<h3>أنشطة من المنهج لم تُنفذ خلال الفترة <small>${esc(R.count(rem.length, 'activity'))}</small></h3>
      <ul class="rd-list compact">${[...levelsOf(rem.slice(0, MAX))].map(([lvl, list]) => `<li><b>${esc(lvl)}:</b> ${esc(list.map(a => a.keyword).join('، '))}</li>`).join('')}</ul>
      ${rem.length > MAX ? `<p class="rd-note">و${esc(R.count(rem.length - MAX, 'activity'))} أخرى (القائمة الكاملة في ملف Excel).</p>` : ''}`;
  }
  return html;
}

function pTeam(A) {
  const team = A.programTeam;
  if (!team.length) return muted('لم يُسجَّل مدرسون لهذا البرنامج في هذه الفترة.');
  return `<div class="table-container"><table class="report-table rd-table">
      <thead><tr><th>الاسم</th><th style="width:20%">أيام التنفيذ</th><th style="width:34%">المشاركة في أيام البرنامج</th></tr></thead>
      <tbody>${team.map(t => `<tr><td class="strong">${esc(t.name)}</td><td>${t.days}</td>
        <td><span class="cell-bar" data-docx="skip"><span style="width:${t.share}%"></span></span><b>${t.share}%</b></td></tr>`).join('')}</tbody>
    </table></div>`;
}

function pRecs(A) {
  const recs = R.programRecommendations(A);
  return `<h3>التوصيات المقترحة</h3>
    <ol class="rd-recs">${recs.map(r => `<li>${esc(r)}</li>`).join('')}</ol>
    <p class="rd-note no-print">التوصيات مقترحة تلقائياً من بيانات البرنامج؛ يمكن تعديلها أو حذفها من «تعديل يدوي» قبل الطباعة.</p>
    <h3>ملاحظات المدرسين على البرنامج</h3>
    ${A.notes.length ? `<ul class="rd-list">${A.notes.slice(0, 20).map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : muted('لم تُدوّن ملاحظات في الأداء اليومي للبرنامج خلال الفترة.')}`;
}

const PBODIES = {
  summary: pSummary, trends: bodyTrends, activities: pActivities, students: bodyStudents,
  followup: bodyFollowup, cadres: bodyCadres, team: pTeam, recs: pRecs
};

/* ---------------- الرسم البياني للاتجاه (Canvas بدون مكتبات) ---------------- */

function niceStep(max, ticks = 4) {
  const raw = max / ticks;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

/** يرسم خط الاتجاه. الزمن من اليمين لليسار (اتجاه القراءة العربية) */
export function drawTrend(canvas, trend, width) {
  const pts = trend.points;
  const W = Math.max(280, Math.round(width || canvas.parentElement.clientWidth || 640));
  const H = Math.round(Math.max(200, Math.min(290, W * 0.36)));
  const dpr = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  canvas.width = W * dpr; canvas.height = H * dpr;
  canvas.style.aspectRatio = `${W} / ${H}`;
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = VIZ.surface; g.fillRect(0, 0, W, H);
  const font = (w, s) => `${w} ${s}px Tajawal, "Segoe UI", Tahoma, Arial, sans-serif`;
  const pad = { top: 26, right: 42, bottom: 32, left: 18 };
  const pw = W - pad.left - pad.right, ph = H - pad.top - pad.bottom;
  const n = pts.length;
  const maxV = Math.max(1, ...pts.map(p => p.value));
  const step = niceStep(maxV);
  const top = Math.max(step, Math.ceil((maxV * 1.08) / step) * step);
  const y = (v) => pad.top + ph - (v / top) * ph;
  const x = (i) => n === 1 ? pad.left + pw / 2 : pad.left + pw - (i / (n - 1)) * pw;

  // الشبكة وقيم المحور (يمين الرسم)
  g.lineWidth = 1; g.strokeStyle = VIZ.grid; g.fillStyle = VIZ.axis;
  g.font = font(500, 11); g.textBaseline = 'middle'; g.textAlign = 'left';
  for (let v = 0; v <= top + 1e-9; v += step) {
    const yy = Math.round(y(v)) + 0.5;
    g.beginPath(); g.moveTo(pad.left, yy); g.lineTo(pad.left + pw, yy); g.stroke();
    g.fillText(fmt(v), pad.left + pw + 8, yy);
  }
  // عناوين المحور الأفقي (مخففة حتى لا تتزاحم)
  g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = VIZ.axis;
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(pw / 62))));
  pts.forEach((p, i) => {
    if (i % every !== 0 && i !== n - 1) return;
    if (i === n - 1 && i % every !== 0 && (n - 1) % every < every * 0.6) return;
    const cx = Math.min(W - 16, Math.max(16, x(i)));
    g.fillText(p.label, cx, pad.top + ph + 9);
  });
  if (!n) return;
  // المساحة تحت الخط
  const grad = g.createLinearGradient(0, pad.top, 0, pad.top + ph);
  grad.addColorStop(0, 'rgba(37,125,224,0.16)'); grad.addColorStop(1, 'rgba(37,125,224,0.02)');
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(x(i), y(p.value)) : g.moveTo(x(i), y(p.value))));
  g.lineTo(x(n - 1), y(0)); g.lineTo(x(0), y(0)); g.closePath();
  g.fillStyle = grad; g.fill();
  // الخط
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(x(i), y(p.value)) : g.moveTo(x(i), y(p.value))));
  g.strokeStyle = VIZ.series; g.lineWidth = 2; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke();
  // النقاط (بحلقة بلون الخلفية)
  if (n <= 45) {
    pts.forEach((p, i) => {
      g.beginPath(); g.arc(x(i), y(p.value), 4, 0, Math.PI * 2);
      g.fillStyle = VIZ.series; g.fill(); g.lineWidth = 2; g.strokeStyle = VIZ.surface; g.stroke();
    });
  }
  // تسميات مباشرة: الأعلى والأخير فقط
  const iMax = pts.reduce((m, p, i) => p.value > pts[m].value ? i : m, 0);
  g.font = font(800, 12); g.fillStyle = VIZ.text; g.textBaseline = 'bottom'; g.textAlign = 'center';
  [...new Set([iMax, n - 1])].forEach(i => {
    const cx = Math.min(W - 18, Math.max(18, x(i)));
    g.fillText(fmt(pts[i].value), cx, y(pts[i].value) - 9);
  });
  canvas._geom = pts.map((p, i) => ({ x: x(i), y: y(p.value), title: trendTitle(p, trend.unit), value: p.value }));
  canvas._W = W;
}

function bindHover(wrap) {
  if (wrap._hover) return;
  wrap._hover = true;
  const canvas = wrap.querySelector('canvas'), tip = wrap.querySelector('.rd-tip'), cross = wrap.querySelector('.rd-cross');
  const hide = () => { tip.hidden = true; cross.hidden = true; };
  wrap.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (!canvas._geom || !r.width) return hide();
    const k = r.width / canvas._W, mx = (e.clientX - r.left) / k;
    const best = canvas._geom.reduce((b, p) => (!b || Math.abs(p.x - mx) < Math.abs(b.x - mx) ? p : b), null);
    if (!best || Math.abs(best.x - mx) > 40) return hide();
    tip.hidden = false; cross.hidden = false;
    tip.innerHTML = `${esc(best.title)}<b>${fmt(best.value)} طالب</b>`;
    cross.style.left = `${best.x * k}px`;
    const tw = tip.offsetWidth;
    tip.style.left = `${Math.min(r.width - tw - 4, Math.max(4, best.x * k - tw / 2))}px`;
    tip.style.top = `${Math.max(0, best.y * k - tip.offsetHeight - 14)}px`;
  });
  wrap.addEventListener('pointerleave', hide);
}

async function drawCharts() {
  try { await Promise.all([document.fonts.load('500 11px Tajawal'), document.fonts.load('800 12px Tajawal')]); } catch (e) { /* خط بديل */ }
  document.querySelectorAll('#smart-report-content .rd-chart[data-chart="trend"]').forEach(wrap => {
    if (!state.A || wrap.closest('.rd-off')) return;
    drawTrend(wrap.querySelector('canvas'), state.A.trend, wrap.clientWidth);
    bindHover(wrap);
  });
}

/* ---------------- الصور ---------------- */

/** ضغط الصورة قبل وضعها في التقرير لتخفيف حجم الصفحة والطباعة والملف */
function compressImage(file, maxSide = 1400, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      const g = canvas.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

async function onPhotosChosen(input) {
  const files = [...input.files];
  const box = $(state.photoTarget);
  input.value = '';
  if (!files.length || !box) return;
  for (const file of files.slice(0, 12)) {
    try {
      const src = state.loaded ? await compressImage(file, 1000, 0.7) : await compressImage(file);
      const fig = document.createElement('figure');
      fig.className = 'rd-photo';
      fig.innerHTML = `<img src="${src}" alt=""><figcaption contenteditable="true" data-ph="تعليق على الصورة (اختياري)"></figcaption>
        <button class="rd-photo-del no-print" data-action="report-del-photo" aria-label="حذف الصورة"><i class="fas fa-xmark"></i></button>`;
      box.appendChild(fig);
      state.dirty = true;
      markPart(box); afterLocalEdit();
    } catch (e) { ctx.toast('تعذر قراءة الصورة', 'error'); }
  }
}

/* ---------------- التعديل والطباعة ---------------- */

function stopEditing() {
  const body = $('smart-report-content');
  if (body && body.getAttribute('contenteditable') === 'true') toggleEdit();
}

function toggleEdit() {
  const body = $('smart-report-content');
  if (!body || !isShown()) return ctx.toast('أنشئ التقرير أولاً', 'warning');
  if (state.shared) return;
  const editing = body.getAttribute('contenteditable') === 'true';
  body.setAttribute('contenteditable', editing ? 'false' : 'true');
  $('smart-report-container').classList.toggle('editing', !editing);
  $('edit-mode-btn').classList.toggle('on', !editing);
  $('edit-mode-btn').innerHTML = editing ? '<i class="fas fa-pen"></i> تعديل يدوي' : '<i class="fas fa-check"></i> إنهاء التعديل';
  ctx.toast(editing ? 'تم حفظ التعديلات في التقرير الحالي.' : 'وضع التعديل مفعل: اضغط على أي نص لتعديله.', editing ? 'success' : 'warning');
}

function printReport() {
  if (!isShown()) return ctx.toast('أنشئ التقرير أولاً', 'warning');
  stopEditing();
  document.body.classList.add('printing-report');
  const done = () => { document.body.classList.remove('printing-report'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1500);
}

export const reportBusy = () => {
  const body = $('smart-report-content');
  if (state.shared) return state.dirtyParts.size > 0 || state.orderDirty || state.saving;
  return !!(body && body.getAttribute('contenteditable') === 'true') || (isShown() && state.dirty);
};

/* ---------------- النسخة المشتركة للتعديل (تثبيت للمدرسين) ---------------- */

let sharedList = [];
const toDate = (ts) => (ts && ts.toDate ? ts.toDate() : (ts instanceof Date ? ts : null));
const hhmm = (d) => d ? `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` : '';

/** HTML جزء من التقرير للحفظ: بدون أدوات التمرير وخاصية التحرير، والرسم صورة */
function cleanHTML(el) {
  if (!el) return '';
  const c = el.cloneNode(true);
  c.querySelectorAll('.rd-cross, .rd-tip').forEach(x => x.remove());
  [c, ...c.querySelectorAll('[contenteditable]')].forEach(x => x.removeAttribute('contenteditable'));
  c.querySelectorAll('.rd-chart canvas').forEach(cv => {
    const url = chartDataURL();
    if (!url) { cv.remove(); return; }
    const img = document.createElement('img');
    img.src = url; img.alt = cv.getAttribute('aria-label') || '';
    cv.replaceWith(img);
  });
  return c.outerHTML;
}

let chartCache = null;
function chartDataURL() {
  if (!state.A) return null;
  if (chartCache && chartCache.A === state.A) return chartCache.url;
  const off = document.createElement('canvas');
  document.body.appendChild(off);
  off.style.position = 'fixed'; off.style.left = '-9999px';
  drawTrend(off, state.A.trend, 760);
  const url = off.toDataURL('image/png');
  off.remove();
  chartCache = { A: state.A, url };
  return url;
}

const partEl = (k) => k === 'head' ? document.querySelector('#smart-report-container .rd-title')
  : k === 'signs' ? document.querySelector('#smart-report-container .rd-signs') : $(k);
const currentOrder = () => [...document.querySelectorAll('#smart-report-content > .rd-sec')].filter(x => !x.classList.contains('rd-off')).map(x => x.id);

/** محتوى التقرير المعروض كأجزاء قابلة للدمج */
function captureContent() {
  const box = $('smart-report-container');
  const parts = {};
  const top = [];
  for (const ch of box.children) { if (ch.classList.contains('rd-title')) break; top.push(ch.outerHTML); }
  parts.top = top.join('');
  parts.head = cleanHTML(box.querySelector('.rd-title'));
  const order = currentOrder();
  order.forEach(id => { parts[id] = cleanHTML($(id)); });
  parts.signs = cleanHTML(box.querySelector('.rd-signs'));
  parts.foot = (box.querySelector('.rd-foot') || {}).outerHTML || '';
  return { parts, order };
}

function renderContent(content) {
  const p = (content && content.parts) || {};
  $('smart-report-container').innerHTML = `${p.top || ''}${p.head || ''}<nav class="rd-toc" id="rd-toc" aria-label="محتويات التقرير"></nav>
    <div id="smart-report-content" class="formatted-content rd-body">${((content && content.order) || []).map(k => p[k] || '').join('')}</div>${p.signs || ''}${p.foot || ''}`;
  applySections();
  setEditable(!!state.shared);
}

function setEditable(on) {
  const box = $('smart-report-container');
  [$('smart-report-content'), box.querySelector('.rd-title'), box.querySelector('.rd-signs')].forEach(el => {
    if (el) { if (on) el.setAttribute('contenteditable', 'true'); else el.removeAttribute('contenteditable'); }
  });
  box.classList.toggle('editing', on);
}

function partKeyOf(el) {
  if (!el || !el.closest) return null;
  const sec = el.closest('.rd-sec');
  if (sec && sec.id) return sec.id;
  if (el.closest('.rd-title')) return 'head';
  if (el.closest('.rd-signs')) return 'signs';
  return null;
}
function markPart(el) {
  if (!state.shared) return;
  // حدث الكتابة يأتي من العنصر القابل للتحرير كله: الجزء المعدّل هو موضع المؤشر
  const sel = window.getSelection && window.getSelection();
  const at = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
  const k = partKeyOf(el) || (at && $('smart-report-container').contains(at) && partKeyOf(at));
  if (k) state.dirtyParts.add(k);
}
function afterLocalEdit() {
  if (!state.shared) return;
  setStamp();
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => saveShared(), 2500);
}

/** يطبّق نسخة الخادم على الأجزاء التي لم يعدّلها المستخدم الآن */
function applyRemote(content) {
  const order = currentOrder();
  if (!state.orderDirty && !state.dirtyParts.size && JSON.stringify(order) !== JSON.stringify(content.order || [])) {
    const y = window.scrollY;
    renderContent(content);
    window.scrollTo({ top: y });
    return;
  }
  Object.entries(content.parts || {}).forEach(([k, html]) => {
    if (k === 'top' || k === 'foot' || state.dirtyParts.has(k)) return;
    const el = partEl(k);
    if (el && cleanHTML(el) !== html) el.outerHTML = html;
  });
  setEditable(!!state.shared);
  applySections();
}

function setStamp() {
  const st = $('report-stamp');
  if (!st) return;
  const sh = state.shared;
  if (sh) {
    const pending = state.dirtyParts.size || state.orderDirty;
    st.innerHTML = state.saving ? '<i class="fas fa-circle-notch fa-spin"></i> جارٍ حفظ التعديلات ودمجها...'
      : pending ? '<i class="fas fa-pen"></i> تعديلات لم تُحفظ بعد'
        : `<i class="fas fa-users"></i> نسخة مشتركة للتعديل — يعدّلها ${ctx.isAdmin() && ctx.audienceText ? esc(ctx.audienceText(sh.audience)) : 'المدرسون'}${sh.by ? ` · آخر حفظ: ${esc(sh.by)} ${hhmm(sh.at)}` : ''}`;
    st.className = 'rt-status shared';
  } else if (state.loaded) {
    st.innerHTML = `<i class="fas fa-folder-open"></i> نسخة محفوظة: ${esc(state.loaded.title || '')}`;
    st.className = 'rt-status';
  } else st.className = 'rt-status';
}

function updateToolbar() {
  const admin = !!(ctx.isAdmin && ctx.isAdmin());
  const show = (id, on) => { const el = $(id); if (el) el.classList.toggle('hidden', !on); };
  const share = $('rpt-share-btn');
  if (share) {
    share.innerHTML = state.shared ? '<i class="fas fa-flag-checkered"></i> إنهاء التعديل' : '<i class="fas fa-thumbtack"></i> تثبيت للمدرسين';
    share.classList.toggle('btn-primary', !!state.shared);
    share.classList.toggle('btn-outline', !state.shared);
    share.title = state.shared ? 'حفظ النسخة بكل تعديلات المدرسين في الملفات المحفوظة وإنهاء التعديل' : 'تثبيت نسخة من هذا التقرير على الشاشة الرئيسية للمدرسين لتعديلها';
  }
  show('rpt-share-btn', admin && isShown());
  show('rpt-audience-btn', admin && !!state.shared);
  // حذف الأقسام من النسخة المشتركة للمدير فقط
  $('smart-report-container').classList.toggle('no-remove', !!state.loaded && !admin);
  show('rpt-save-btn', !!state.shared);
  show('edit-mode-btn', !state.shared);
  show('rpt-adjust-btn', SHOW_ADJUST && !!state.A && !state.loaded && canSeeFinance());
  const regen = $('rpt-regen-btn');
  if (regen) regen.innerHTML = state.loaded ? '<i class="fas fa-wand-magic-sparkles"></i> تقرير جديد' : '<i class="fas fa-rotate"></i> تحديث';
  const canBuild = !ctx.canViewReport || ctx.canViewReport();
  show('rpt-regen-btn', canBuild);
  // من لا يملك صلاحية إنشاء التقارير يرى النسخة المفتوحة فقط
  document.querySelectorAll('#view-reports .report-builder').forEach(b => b.classList.toggle('hidden', !canBuild));
  const excel = document.querySelector('#report-controls [data-action="report-excel"]');
  if (excel) excel.classList.toggle('hidden', !state.A && !(state.loaded && state.loaded.excelJson));
}

function showLoaded() {
  placePaper();
  ctx.openTab(K().tab);
  $('ai-loading').style.display = 'none';
  $('smart-report-container').classList.remove('hidden');
  $('report-controls').classList.remove('hidden', 'stale');
}

function leaveLoaded() {
  clearTimeout(state.saveTimer);
  state.loaded = null; state.shared = null;
  state.dirtyParts.clear(); state.orderDirty = false;
  $('smart-report-container').classList.remove('editing');
  $('report-stamp').className = 'rt-status';
}

/** فتح نسخة مشتركة (من الشاشة الرئيسية أو الملفات المحفوظة) */
export function openSharedReport(rec) {
  if (state.shared && state.shared.id === rec._id) { showLoaded(); return; }
  if (state.shared && (state.dirtyParts.size || state.orderDirty)) saveShared();
  stopEditing();
  state.A = null; state.dirty = false;
  state.kind = kindOf(rec);
  state.loaded = { title: rec.title, subtitle: rec.subtitle, docId: rec.docId, program: rec.program || '' };
  state.shared = { id: rec._id, docId: rec.docId, rev: rec.rev || 0, base: rec.content, by: rec.updatedByName, at: toDate(rec.updatedAt), audience: rec.audience };
  state.dirtyParts.clear(); state.orderDirty = false;
  showLoaded();
  renderContent(rec.content);
  updateToolbar(); setStamp();
  $('smart-report-container').scrollIntoView({ block: 'start' });
}

/** فتح تقرير من الملفات المحفوظة */
export function openSavedReport(row) {
  const live = row.sharing === 'open' && sharedList.find(r => r._id === row.sharedId);
  if (live) return openSharedReport(live);
  if (state.shared && (state.dirtyParts.size || state.orderDirty)) saveShared();
  stopEditing();
  state.A = null; state.dirty = false;
  state.kind = kindOf(row);
  state.loaded = { title: row.title, subtitle: row.subtitle, docId: row._id, program: row.program || '', excelJson: row.excelJson || '', privateParts: {}, fullOrder: (row.content && row.content.order) || [] };
  state.shared = null;
  state.dirtyParts.clear(); state.orderDirty = false;
  showLoaded();
  renderContent(row.content);
  updateToolbar(); setStamp();
  window.scrollTo({ top: 0 });
}

/** قائمة النسخ المفتوحة (لحظياً): تطبيق تعديلات الآخرين، أو إغلاق النسخة إن أنهاها المدير */
export function setSharedList(list) {
  sharedList = list;
  const sh = state.shared;
  if (!sh) return;
  const rec = list.find(r => r._id === sh.id);
  if (!rec) { if (!state.finishing) onClosed(); return; }
  if (JSON.stringify(rec.audience || null) !== JSON.stringify(sh.audience || null)) { sh.audience = rec.audience; setStamp(); }
  if ((rec.rev || 0) > sh.rev && !state.saving) {
    if (state.dirtyParts.size || state.orderDirty) { saveShared(); return; }
    sh.base = rec.content; sh.rev = rec.rev; sh.by = rec.updatedByName; sh.at = toDate(rec.updatedAt);
    applyRemote(rec.content);
    setStamp();
  }
}

function onClosed() {
  if (!state.shared) return;
  state.shared = null;
  setEditable(false);
  updateToolbar(); setStamp();
  ctx.toast('أنهى المدير التعديل على هذا التقرير', 'warning');
}

async function saveShared(explicit = false) {
  clearTimeout(state.saveTimer);
  const sh = state.shared;
  if (!sh) return;
  if (state.saving) { state.saveTimer = setTimeout(() => saveShared(explicit), 700); return; }
  if (!state.dirtyParts.size && !state.orderDirty) { if (explicit) ctx.toast('لا توجد تعديلات جديدة — النسخة محفوظة', 'success'); return; }
  const keys = [...state.dirtyParts], orderDirty = state.orderDirty;
  state.dirtyParts.clear(); state.orderDirty = false;
  const local = JSON.parse(JSON.stringify(sh.base || {}));
  local.parts = local.parts || {};
  keys.forEach(k => { const el = partEl(k); if (el) local.parts[k] = cleanHTML(el); });
  if (orderDirty) local.order = currentOrder();
  state.saving = true; setStamp();
  try {
    const res = await DB.saveShared(ctx.me(), sh.id, sh.base, local);
    if (state.shared !== sh) return;
    sh.base = res.content; sh.rev = res.rev; sh.by = (ctx.me() || {}).name; sh.at = new Date();
    applyRemote(res.content);
    if (explicit) ctx.toast(res.conflicts.length ? 'تم الحفظ. عُدّل نفس الجزء من شخص آخر في الوقت نفسه فاعتُمد تعديلك' : 'تم حفظ تعديلاتك ودمجها مع تعديلات الآخرين', 'success');
  } catch (e) {
    if (state.shared !== sh) return;
    keys.forEach(k => state.dirtyParts.add(k));
    if (orderDirty) state.orderDirty = true;
    const m = String((e && e.message) || e);
    if (m === 'closed') { state.dirtyParts.clear(); state.orderDirty = false; onClosed(); return; }
    if (m === 'offline') { if (explicit) ctx.toast('لا يوجد اتصال: تعديلاتك باقية على الشاشة وتُحفظ تلقائياً عند عودة الإنترنت', 'warning'); }
    else ctx.toast('تعذر الحفظ: ' + (e.code ? DB.translateError(e) : m), 'error');
  } finally {
    state.saving = false; setStamp();
  }
}

/** المدير: تثبيت نسخة من التقرير المعروض على الشاشة الرئيسية للمدرسين */
async function pinReport() {
  if (!isShown()) return ctx.toast('أنشئ التقرير أولاً', 'warning');
  if (!ctx.isAdmin()) return;
  stopEditing();
  const content = captureContent();
  const { shared, privateParts, fullOrder } = splitReport(content);
  const title = paperTitle() + (noticeOnPaper() ? ' (نسخة معدّلة)' : '');
  const subtitle = clean(($('report-period-text') || {}).textContent);
  const fin = Object.keys(privateParts).length ? ' القسم المالي لا يظهر للمدرسين ويُعاد إلى التقرير عند إنهاء التعديل.' : '';
  const audience = await ctx.chooseAudience({
    title: 'تثبيت للمدرسين',
    note: `تظهر نسخة من «${title}» في الشاشة الرئيسية للمدرسين الذين تختارهم ليعدّلوها، وتُحفظ الآن في «الملفات المحفوظة».${fin}`
  });
  if (!audience) return;
  const btn = $('rpt-share-btn'); if (btn) btn.disabled = true;
  try {
    const existing = state.loaded && state.loaded.docId;
    const program = (state.A && state.A.program) || (state.loaded && state.loaded.program) || '';
    const meta = { reportType: state.kind, program };
    const docData = Object.assign({ type: 'smart-report', title, subtitle, tables: {}, content: shared, privateParts, fullOrder }, meta);
    const res = await DB.pinShared(ctx.me(), { kind: 'report', title, subtitle, content: shared, docId: existing || null, docData, isNewDoc: !existing, audience, extra: meta });
    state.A = null; state.dirty = false;
    state.loaded = { title, subtitle, docId: res.docId, program, privateParts, fullOrder };
    state.shared = { id: res.id, docId: res.docId, rev: 1, base: shared, by: (ctx.me() || {}).name, at: new Date(), audience };
    state.dirtyParts.clear(); state.orderDirty = false;
    renderContent(shared);
    updateToolbar(); setStamp();
    ctx.toast(res.result === 'local' ? 'ثُبّتت النسخة على الجهاز وتظهر للمدرسين عند الاتصال' : 'ثُبّتت النسخة على الشاشة الرئيسية للمدرسين وحُفظت في الملفات المحفوظة', 'success');
  } catch (e) {
    ctx.toast('تعذر التثبيت: ' + (e.message || e), 'error');
  } finally { if (btn) btn.disabled = false; }
}

/** المدير: تغيير المدرسين الذين تظهر لهم النسخة المثبتة */
async function changeAudience() {
  const sh = state.shared;
  if (!sh || !ctx.isAdmin()) return;
  const audience = await ctx.chooseAudience({ title: 'المدرسون الذين تظهر لهم النسخة', note: `«${paperTitle()}» مثبتة للتعديل. اختر من تظهر في شاشته الرئيسية.`, current: sh.audience, confirm: 'حفظ' });
  if (!audience) return;
  try {
    const res = await DB.setSharedAudience(sh.id, audience);
    sh.audience = audience; setStamp();
    ctx.toast(res === 'local' ? 'حُفظ الاختيار على الجهاز ويُطبّق عند الاتصال' : `تظهر النسخة الآن لـ: ${ctx.audienceText(audience)}`, 'success');
  } catch (e) { ctx.toast('تعذر الحفظ: ' + (e.code ? DB.translateError(e) : (e.message || e)), 'error'); }
}

/** المدير: إنهاء التعديل وحفظ النسخة النهائية في الملفات المحفوظة */
async function finishShare() {
  const sh = state.shared;
  if (!sh || !ctx.isAdmin()) return;
  if (!confirm('إنهاء التعديل؟\nتُحفظ النسخة بكل تعديلات المدرسين في «الملفات المحفوظة» وتختفي من شاشاتهم.')) return;
  await saveShared();
  if (state.dirtyParts.size || state.orderDirty) return ctx.toast('تعذر حفظ آخر التعديلات. تحقق من الاتصال ثم أعد المحاولة.', 'warning');
  const saved = documentById(sh.docId) || {};
  const priv = Object.keys(saved.privateParts || {}).length ? saved.privateParts : ((state.loaded && state.loaded.privateParts) || {});
  const fullOrder = (saved.fullOrder && saved.fullOrder.length ? saved.fullOrder : (state.loaded && state.loaded.fullOrder)) || [];
  state.finishing = true;
  try {
    const res = await DB.finishShared(ctx.me(), sh.id, (content) => {
      const j = joinReport(content, priv, fullOrder);
      return { content: j, privateParts: {}, fullOrder: j.order };
    });
    const final = joinReport(res.content, priv, fullOrder);
    state.shared = null;
    state.loaded = Object.assign({}, state.loaded, { privateParts: {}, fullOrder: final.order });
    renderContent(final);
    updateToolbar(); setStamp();
    ctx.toast(`انتهى التعديل وحُفظت النسخة النهائية في الملفات المحفوظة${res.editors.length ? ` — عدّلها: ${editorsText(res.editors)}` : ''}`, 'success');
  } catch (e) {
    const m = String((e && e.message) || e);
    ctx.toast(m === 'offline' ? 'إنهاء التعديل يحتاج اتصالاً بالإنترنت' : m === 'closed' ? 'هذه النسخة أُغلقت بالفعل' : 'تعذر إنهاء التعديل: ' + (e.code ? DB.translateError(e) : m), 'error');
  } finally { state.finishing = false; }
}

/* ---------------- التصدير ---------------- */

let logoBytes = null;
async function getLogo() {
  if (logoBytes) return logoBytes;
  try {
    const res = await fetch('images/doc-logo.png');
    if (res.ok) logoBytes = new Uint8Array(await res.arrayBuffer());
  } catch (e) { /* بدون شعار */ }
  return logoBytes;
}

function download(bytes, name, mime) {
  const blob = new Blob([bytes], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

const paperTitle = () => clean((document.querySelector('#smart-report-container .rd-title h1') || {}).textContent) || (state.loaded && state.loaded.title) || K().name;
const fileBase = () => (state.loaded ? String(state.loaded.title || K().name)
  : `${state.kind === 'program' ? `تقرير برنامج ${R.programLabel(state.A.program)}` : 'التقرير الشامل'} ${state.A.period.start === state.A.period.end ? state.A.period.start : `${state.A.period.shownStart} إلى ${state.A.period.end}`}`).replace(/[\\/:*?"<>|]+/g, '-');

function dataURLBytes(url) {
  const [head, b64] = url.split(',');
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { bytes: out, type: /png/.test(head) ? 'png' : 'jpeg' };
}

const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
const visible = (el) => !el.closest('.rd-off') && !el.closest('.no-print') && !el.hidden && el.dataset.docx !== 'skip';

/** نص الخلية بدون العناصر المخفية في الطباعة */
function cellText(td) {
  const c = td.cloneNode(true);
  c.querySelectorAll('.no-print, [data-docx="skip"], .sr').forEach(x => x.remove());
  const sr = td.querySelector('.sr');
  return clean(c.textContent) || (sr ? sr.textContent : '');
}

/** جدول HTML (مع rowspan و colspan) ← جدول Word */
function tableBlock(table) {
  const headRow = table.tHead && table.tHead.rows[0];
  const keep = [];
  const columns = [];
  if (headRow) {
    [...headRow.cells].forEach((th, i) => {
      if (th.dataset.docx === 'skip') return;
      keep.push(i);
      const w = parseFloat(th.style.width) || 0;
      columns.push({ label: cellText(th), width: w || null, center: true });
    });
  }
  const rest = 100 - columns.reduce((s, c) => s + (c.width || 0), 0);
  const auto = columns.filter(c => !c.width).length;
  columns.forEach(c => { if (!c.width) c.width = Math.max(8, rest / Math.max(1, auto)); });
  // شبكة كاملة لفك الدمج الرأسي
  const grid = [];
  let rowCount = 0;
  [...table.tBodies].forEach(tb => [...tb.rows].forEach(tr => {
    const r = rowCount++;
    grid[r] = grid[r] || [];
    let c = 0;
    [...tr.cells].forEach(td => {
      while (grid[r][c]) c++;
      const rs = td.rowSpan || 1, cs = td.colSpan || 1;
      for (let k = 0; k < rs; k++) {
        grid[r + k] = grid[r + k] || [];
        for (let j = 0; j < cs; j++) grid[r + k][c + j] = k === 0 ? (j === 0 ? { td, cs } : { skip: true }) : { merge: true, first: k === 0 };
      }
      c += cs;
    });
  }));
  const rows = grid.slice(0, rowCount).map((cells, ri) => ({
    type: 'data',
    stripe: ri % 2 === 1,
    cells: keep.map(ci => {
      const cell = cells[ci];
      if (!cell) return { v: '' };
      if (cell.merge) return { v: '', vMerge: 'continue' };
      if (cell.skip) return null;
      const text = cellText(cell.td);
      const isRow = cell.td.rowSpan > 1;
      return { v: text, span: cell.cs > 1 ? cell.cs : undefined, vMerge: isRow ? 'restart' : undefined, bold: cell.td.classList.contains('strong') || cell.td.tagName === 'TH' };
    }).filter(Boolean)
  }));
  // الأعمدة القصيرة (أرقام وتواريخ) في المنتصف، والنصوص الطويلة من اليمين
  columns.forEach((col, i) => {
    const longest = Math.max(0, ...rows.map(r => String((r.cells[i] || {}).v || '').length));
    col.center = longest <= 16;
  });
  return { kind: 'table', columns, rows };
}

async function chartImage(wrap) {
  const img = wrap.querySelector('img');
  if (img && img.src.startsWith('data:')) return Object.assign(dataURLBytes(img.src), { w: img.naturalWidth || 760, h: img.naturalHeight || 300 });
  const canvas = wrap.querySelector('canvas');
  if (!canvas || !state.A) return null;
  // نرسم نسخة بعرض ثابت حتى يكون شكلها واحداً في كل الأجهزة
  const off = document.createElement('canvas');
  document.body.appendChild(off);
  off.style.position = 'fixed'; off.style.left = '-9999px';
  drawTrend(off, state.A.trend, 760);
  const url = off.toDataURL('image/png');
  const w = off.width, h = off.height;
  off.remove();
  return Object.assign(dataURLBytes(url), { w, h });
}

/** يحوّل التقرير المعروض (بتعديلاته وأقسامه الظاهرة) إلى نموذج مستند */
async function reportModel() {
  const A = state.A;
  const blocks = [];
  const secs = [...document.querySelectorAll('#smart-report-content .rd-sec')].filter(s => !s.classList.contains('rd-off'));
  const notice = noticeOnPaper();
  if (notice) blocks.push({ kind: 'para', text: notice, bold: true, box: true });
  const tocItems = secs.map((s, i) => `${i + 1}. ${clean(s.querySelector('.sec-title').textContent)}`);
  if (tocItems.length) blocks.push({ kind: 'para', text: 'محتويات التقرير: ' + tocItems.join('   '), align: 'center', size: 'sm' });
  for (const [i, sec] of secs.entries()) {
    blocks.push({ kind: 'heading', text: `${i + 1}. ${clean(sec.querySelector('.sec-title').textContent)}` });
    await walk(sec, blocks);
  }
  const st = officeSettings();
  return {
    orientation: 'portrait',
    header: ORG,
    docLine: { ref: '', date: R.arDate(ctx.getLocalToday()) },
    title: paperTitle(),
    subtitle: A ? `عن الفترة ${A.period.label}` : clean(($('report-period-text') || {}).textContent || (state.loaded && state.loaded.subtitle) || ''),
    sheetName: K().sheet,
    blocks,
    signatures: [
      { label: 'مدير الجمعية', name: '' },
      { label: 'يعتمد، رئيس مجلس الإدارة', name: st.chairman || '' }
    ],
    footer: footerTextOf(st)
  };
}

async function walk(root, blocks) {
  for (const el of root.children) {
    if (!visible(el)) continue;
    const tag = el.tagName;
    if (tag === 'H2') continue;
    if (tag === 'H3') blocks.push({ kind: 'subheading', text: clean(el.textContent) });
    else if (tag === 'H4') blocks.push({ kind: 'subheading', text: clean(el.textContent), minor: true });
    else if (tag === 'P') {
      const t = clean(el.textContent);
      if (t) blocks.push({ kind: 'para', text: t, align: 'justify', box: el.classList.contains('rd-lead') || el.classList.contains('narrative-para'), size: el.classList.contains('rd-note') ? 'sm' : undefined });
    } else if (tag === 'UL' || tag === 'OL') {
      const items = [...el.children].filter(li => li.tagName === 'LI' && visible(li)).map(li => clean(li.textContent)).filter(Boolean);
      if (items.length) blocks.push({ kind: 'bullets', items, ordered: tag === 'OL' });
    } else if (tag === 'TABLE') {
      if (el.classList.contains('rd-legend')) {
        blocks.push(tableBlock(legendAsTable(el)));
      } else blocks.push(tableBlock(el));
    } else if (el.classList.contains('rd-kpis')) {
      blocks.push({
        kind: 'kpis',
        items: [...el.querySelectorAll('.rd-kpi')].map(k => ({
          label: clean(k.querySelector('.k-label').textContent),
          value: clean(k.querySelector('.k-value').textContent),
          note: clean((k.querySelector('.k-delta, .k-note') || {}).textContent || '')
        }))
      });
    } else if (el.classList.contains('rd-chart')) {
      const img = await chartImage(el);
      if (img) blocks.push({ kind: 'images', items: [img] });
    } else if (el.classList.contains('rd-photos')) {
      const items = [];
      for (const fig of el.querySelectorAll('.rd-photo')) {
        const im = fig.querySelector('img');
        if (!im || !im.src.startsWith('data:')) continue;
        items.push(Object.assign(dataURLBytes(im.src), { w: im.naturalWidth || 800, h: im.naturalHeight || 600, caption: clean(fig.querySelector('figcaption') && fig.querySelector('figcaption').textContent) }));
      }
      for (let k = 0; k < items.length; k += 2) blocks.push({ kind: 'images', items: items.slice(k, k + 2), captions: true });
    } else if (tag === 'FIGURE' || tag === 'DIV' || tag === 'SECTION') {
      if (tag === 'FIGURE' && el.querySelector('figcaption') && !el.classList.contains('rd-photo')) {
        const cap = el.querySelector(':scope > figcaption');
        if (cap) blocks.push({ kind: 'subheading', text: clean(cap.textContent), minor: true });
      }
      await walk(el, blocks);
    }
  }
}

/** مفتاح الشريط المقسّم: الاسم | العدد | النسبة */
function legendAsTable(legend) {
  const t = document.createElement('table');
  t.innerHTML = `<thead><tr><th style="width:56%">الفئة</th><th style="width:22%">العدد</th><th style="width:22%">النسبة</th></tr></thead><tbody>${legend.tBodies[0].innerHTML}</tbody>`;
  return t;
}

async function exportWord() {
  if (!isShown()) return ctx.toast('أنشئ التقرير أولاً', 'warning');
  try {
    stopEditing();
    const model = await reportModel();
    const bytes = buildDocx(model, { logo: await getLogo() });
    const name = fileBase() + '.docx', xl = state.loaded && state.loaded.excelJson ? JSON.parse(state.loaded.excelJson) : state.A ? excelModel() : null;
    if (deliverDocx(bytes, name, () => download(bytes, name, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), xl ? [{ label: 'Excel', name: fileBase() + ' - بيانات.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', make: async () => buildXlsx(xl, { logo: await getLogo() }) }] : [])) ctx.toast('تم تنزيل التقرير بصيغة Word', 'success');
  } catch (e) {
    console.error(e);
    ctx.toast('تعذر إنشاء ملف Word', 'error');
  }
}

/** ملف Excel بكل بيانات التقرير التفصيلية (للمتابعة والتحليل) */
async function exportExcel() {
  if (!isShown()) return ctx.toast('أنشئ التقرير أولاً', 'warning');
  const saved = state.loaded && state.loaded.excelJson;
  if (!state.A && !saved) return ctx.toast('ملف Excel يُنشأ من البيانات مباشرة: اضغط «تقرير جديد» لإنشائه', 'warning');
  try {
    const model = saved ? JSON.parse(saved) : excelModel();
    const bytes = buildXlsx(model, { logo: await getLogo() }), name = fileBase() + ' - بيانات.xlsx';
    if (deliverXlsx(bytes, name, () => download(bytes, name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))) ctx.toast('تم تنزيل بيانات التقرير بصيغة Excel', 'success');
  } catch (e) {
    console.error(e);
    ctx.toast('تعذر إنشاء ملف Excel', 'error');
  }
}

/** بيانات النسخة المعدّلة: الأرقام المجمعة فقط، بلا سجلات أفراد */
function adjustedExcelBlocks(A, T) {
  const k = A.kpis, c = A.curriculum;
  return [
    { kind: 'para', text: noticeText(A), bold: true, box: true },
    { kind: 'heading', text: 'النسب المعدّلة' },
    T([{ label: 'النسبة', width: 2.4 }, { label: 'الفعلي %', width: 1, num: true }, { label: 'في هذه النسخة %', width: 1.2, num: true }], A.changes.map(x => [x.label, x.from, x.to])),
    { kind: 'heading', text: 'المؤشرات (نسخة معدّلة)' },
    T([{ label: 'المؤشر', width: 2.4 }, { label: 'القيمة', width: 1, num: true }], [['المستفيدون', k.beneficiaries], ['إجمالي مرات الحضور', k.attendances], ['متوسط الحضور اليومي', k.avgDaily], ['متوسط أيام حضور الطالب', k.avgDays], ['أيام الحضور المسجلة', k.workingDays], ...(c.defined ? [['أنشطة المنهج المنفذة', c.done], ['أنشطة المنهج المعرّفة', c.defined]] : []), ...VIZ.commitment.map(x => [`انتظام: ${x.name}`, A.segments[x.key].length]), ...A.shifts.map(s => [`الفترة: ${s.name}`, s.count])]),
    ...(A.program ? [] : [{ kind: 'heading', text: 'البرامج (نسخة معدّلة)' }, T([{ label: 'البرنامج', width: 1.6 }, { label: 'أيام التنفيذ', width: 1, num: true }, { label: 'المستفيدون', width: 1, num: true }, { label: 'أنشطة المنهج المنفذة', width: 1.2, num: true }, { label: 'أنشطة المنهج', width: 1.2, num: true }], A.programs.map(p => [p.name, p.days, p.beneficiaries, p.done, p.defined]))]),
    { kind: 'heading', text: 'الحضور اليومي (نسخة معدّلة)' },
    T([{ label: 'التاريخ', width: 1.2, center: true }, { label: 'اليوم', width: 1, center: true }, { label: 'عدد الطلاب', width: 1, num: true }], A.perDay.map(d => [d.date, dayAr(d.date), d.count]))
  ];
}

function excelModel() {
  const A = state.A, W = A.kpis.workingDays;
  const T = (columns, rows) => ({ kind: 'table', columns, rows: rows.map((cells, i) => ({ type: 'data', stripe: i % 2 === 1, cells: cells.map(v => ({ v })) })) });
  const students = [...state.data.students].sort((a, b) => b.days - a.days || String(a.name).localeCompare(String(b.name), 'ar'));
  const blocks = A.changes ? adjustedExcelBlocks(A, T) : state.kind === 'program' ? programExcelBlocks(A, students, T) : [
    { kind: 'meta', items: [['الفترة', A.period.label], ['أيام العمل', W], ['المستفيدون', A.kpis.beneficiaries], ['متوسط الحضور اليومي', A.kpis.avgDaily]] },
    { kind: 'heading', text: 'سجل حضور الطلاب' },
    T([{ label: 'م', width: 0.5, num: true }, { label: 'الكود', width: 0.8, center: true }, { label: 'الاسم', width: 2.6 }, { label: 'الفترة', width: 1, center: true },
      { label: 'أيام الحضور', width: 1, num: true }, { label: 'نسبة الحضور %', width: 1.1, num: true }, { label: 'مستوى الانتظام', width: 1.1, center: true },
      { label: 'آخر حضور', width: 1.2, center: true }, { label: 'البرامج', width: 2.2 }],
    students.map((s, i) => {
      const r = W ? s.days / W : 0;
      return [i + 1, String(s.id), s.name, isCadre(s) ? 'كادر' : (s.shift || ''), s.days, R.pct(s.days, W), r >= R.COMMITMENT.regular ? 'منتظم' : r >= R.COMMITMENT.moderate ? 'متوسط' : 'متقطع', s.lastDate || '', [...new Set(s.programs || [])].join('، ')];
    })),
    { kind: 'heading', text: 'طلاب يحتاجون متابعة (انقطعوا بعد انتظام)' },
    T([{ label: 'م', width: 0.5, num: true }, { label: 'الكود', width: 0.8, center: true }, { label: 'الاسم', width: 2.6 }, { label: 'أيام الحضور', width: 1, num: true }, { label: 'آخر حضور', width: 1.2, center: true }, { label: 'أيام عمل فائتة', width: 1.1, num: true }],
      A.followUp.map((s, i) => [i + 1, String(s.id), s.name, s.days, s.lastDate, s.missed])),
    { kind: 'heading', text: 'طلاب مسجلون لم يحضروا خلال الفترة' },
    T([{ label: 'م', width: 0.5, num: true }, { label: 'الكود', width: 0.8, center: true }, { label: 'الاسم', width: 2.6 }, { label: 'الفترة', width: 1, center: true }],
      A.absentRegistered.map((s, i) => [i + 1, String(s.id), s.name, isCadre(s) ? 'كادر' : (s.shift || '')])),
    { kind: 'heading', text: 'البرامج' },
    T([{ label: 'البرنامج', width: 1.6 }, { label: 'أيام التنفيذ', width: 1, num: true }, { label: 'المستفيدون', width: 1, num: true }, { label: 'أنشطة المنهج المنفذة', width: 1.2, num: true }, { label: 'أنشطة المنهج المعرّفة', width: 1.2, num: true }],
      A.programs.map(p => [p.name, p.days, p.beneficiaries, p.done, p.defined])),
    { kind: 'heading', text: 'فريق العمل' },
    T([{ label: 'الاسم', width: 1.6 }, { label: 'أيام الحضور', width: 1, num: true }, { label: 'الإجازات', width: 1, num: true }, { label: 'المشاركة %', width: 1, num: true }, { label: 'البرامج', width: 2.6 }],
      A.team.map(t => [t.name, t.presentDays, t.leaveDays, t.participation, t.programs.join('، ')])),
    { kind: 'heading', text: 'الحضور اليومي' },
    T([{ label: 'التاريخ', width: 1.2, center: true }, { label: 'اليوم', width: 1, center: true }, { label: 'عدد الطلاب', width: 1, num: true }],
      A.perDay.map(d => [d.date, dayAr(d.date), d.count]))
  ];
  return {
      orientation: 'portrait', header: ORG, docLine: { ref: '', date: R.arDate(ctx.getLocalToday()) },
      title: (state.kind === 'program' ? `بيانات تقرير برنامج ${R.programLabel(A.program)}` : 'بيانات التقرير الشامل') + (A.changes ? ' (نسخة معدّلة)' : ''), subtitle: `عن الفترة ${A.period.label}`, sheetName: 'بيانات التقرير',
      blocks, signatures: [], footer: footerTextOf(officeSettings())
  };
}

/** بيانات تقرير البرنامج في Excel: الطلاب، المنقطعون، الأنشطة المنفذة والمتبقية، الفريق، الحضور اليومي */
function programExcelBlocks(A, students, T) {
  const W = A.kpis.workingDays, cu = A.curriculum;
  return [
    { kind: 'meta', items: [['البرنامج', A.program], ['الفترة', A.period.label], ['أيام التنفيذ', (A.exec && A.exec.days) || W], ...(A.exec && A.exec.days > W ? [['أيام تسجيل الحضور', W]] : []), ['المستفيدون', A.kpis.beneficiaries], ['متوسط الحضور اليومي', A.kpis.avgDaily], ['أنشطة المنهج المنفذة', cu.defined ? `${cu.done} من ${cu.defined}` : cu.done]] },
    { kind: 'heading', text: 'سجل حضور طلاب البرنامج' },
    T([{ label: 'م', width: 0.5, num: true }, { label: 'الكود', width: 0.8, center: true }, { label: 'الاسم', width: 2.6 }, { label: 'الفترة', width: 1, center: true },
      { label: 'أيام الحضور', width: 1, num: true }, { label: 'نسبة الحضور %', width: 1.1, num: true }, { label: 'مستوى الانتظام', width: 1.1, center: true }, { label: 'آخر حضور', width: 1.2, center: true }],
    students.map((s, i) => {
      const r = W ? s.days / W : 0;
      return [i + 1, String(s.id), s.name, isCadre(s) ? 'كادر' : (s.shift || ''), s.days, R.pct(s.days, W), r >= R.COMMITMENT.regular ? 'منتظم' : r >= R.COMMITMENT.moderate ? 'متوسط' : 'متقطع', s.lastDate || ''];
    })),
    { kind: 'heading', text: 'طلاب يحتاجون متابعة (انقطعوا عن البرنامج بعد انتظام)' },
    T([{ label: 'م', width: 0.5, num: true }, { label: 'الكود', width: 0.8, center: true }, { label: 'الاسم', width: 2.6 }, { label: 'أيام الحضور', width: 1, num: true }, { label: 'آخر حضور', width: 1.2, center: true }, { label: 'أيام تنفيذ فائتة', width: 1.1, num: true }],
      A.followUp.map((s, i) => [i + 1, String(s.id), s.name, s.days, s.lastDate, s.missed])),
    { kind: 'heading', text: 'الأنشطة المنفذة' },
    T([{ label: 'المستوى / الوحدة', width: 1.4 }, { label: 'النشاط', width: 3 }, { label: 'مرات التنفيذ', width: 1, num: true }],
      byChoiceOrder(A.executed, A.program).map(a => [a.level || 'عام', a.keyword, a.count])),
    { kind: 'heading', text: 'أنشطة المنهج التي لم تُنفذ خلال الفترة' },
    T([{ label: 'المستوى / الوحدة', width: 1.4 }, { label: 'النشاط', width: 3 }],
      byChoiceOrder(A.remaining, A.program).map(a => [a.level || 'عام', a.keyword])),
    { kind: 'heading', text: 'فريق العمل' },
    T([{ label: 'الاسم', width: 1.8 }, { label: 'أيام التنفيذ', width: 1, num: true }, { label: 'المشاركة %', width: 1, num: true }],
      A.programTeam.map(t => [t.name, t.days, t.share])),
    { kind: 'heading', text: 'الحضور اليومي' },
    T([{ label: 'التاريخ', width: 1.2, center: true }, { label: 'اليوم', width: 1, center: true }, { label: 'عدد الطلاب', width: 1, num: true }],
      A.perDay.map(d => [d.date, dayAr(d.date), d.count]))
  ];
}
