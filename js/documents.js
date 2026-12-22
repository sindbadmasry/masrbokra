/* =========================================================
   النماذج والمستندات — قسم داخل "الإدارية"
   - مكتبة النماذج (بتصنيفات وصور مصغرة) والمستندات المحفوظة (بطاقات)
   - محرر بشكل الورقة الحقيقية: حفظ تلقائي يعمل بدون إنترنت، تراجع وإعادة،
     معاينة قبل الطباعة، لصق من Excel، والتنقل بـ Enter
   - طباعة / PDF وتصدير إلى Word و Excel بهوية الجمعية
   ========================================================= */
import * as DB from './data.js';
import {
  TEMPLATES, CATEGORIES, templateById, newDocument, columnsOf, paramsOf, labelOf, titleOf, subtitleOf,
  computeTable, documentModel, modelHTML, letterheadHTML, doclineHTML, fileNameOf, dayDate, shortDate,
  figureOf, footerLines, footerTextOf, thumbSVG, isBlankRow, ORG
} from './doctemplates.js';
import { buildDocx, buildXlsx } from './ooxml.js';

let api = null;          // أدوات من office.js
let rows = [];           // المستندات المحفوظة (لحظياً)
const UI = {
  mode: 'list',          // list | edit
  view: 'edit',          // edit | preview (داخل المحرر)
  q: '', cat: '', sort: 'recent',
  doc: null, id: null, dirty: false, saving: false, local: false,
  undo: [], redo: [], lastBind: null, lastAt: 0,
  open: {},              // حالة صناديق اللوحة الجانبية (مفتوح / مطوي)
  focus: readFocus()     // وضع التركيز: إخفاء اللوحة الجانبية لتوسيع الورقة (الشاشات الكبيرة)
};
let saveTimer = null;
let previewTimer = null;
let host = null;
let narrow = false;      // شاشة الهاتف: صفوف الجداول تظهر كبطاقات

function readFocus() { try { return localStorage.getItem('dc-focus') === '1'; } catch (e) { return false; } }
function writeFocus(v) { try { localStorage.setItem('dc-focus', v ? '1' : '0'); } catch (e) { /* التخزين غير متاح */ } }

const esc = (v) => api.esc(v);
const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));
const mounted = () => !!(host && host.isConnected);
const tplOf = (d) => templateById(d.type);

export function initDocuments(a) {
  api = a;
  api.registerActions(ACTIONS);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('paste', onPaste);
  document.addEventListener('toggle', onToggle, true);
  document.addEventListener('click', closeMenus);
  window.addEventListener('resize', () => { if (UI.mode === 'edit' && UI.view === 'preview') fitPreview(); });
  window.addEventListener('beforeunload', (e) => { if (UI.dirty) { flushSave(); e.preventDefault(); } });
  const mq = window.matchMedia('(max-width: 759px)');
  narrow = mq.matches;
  const onMq = () => { narrow = mq.matches; if (UI.mode === 'edit' && mounted()) renderEditorKeepScroll(); };
  if (mq.addEventListener) mq.addEventListener('change', onMq); else mq.addListener(onMq);
}

export function setDocuments(list) {
  rows = list;
  if (!mounted()) return;
  if (UI.mode === 'list') renderList(); else syncBar();
}

/** يُستدعى من office.js عند فتح القسم */
export function mountDocuments(el) {
  host = el;
  if (UI.mode === 'edit' && UI.doc) renderEditor(); else { UI.mode = 'list'; renderList(); }
}
export function refreshDocuments() { if (UI.mode === 'list' && mounted()) renderList(); }

/** مغادرة القسم: حفظ أي تعديل معلق */
export function leaveDocuments() { flushSave(); UI.mode = 'list'; UI.doc = null; UI.id = null; UI.undo = []; UI.redo = []; }

/* =========================================================
   المكتبة: النماذج والمستندات المحفوظة
   ========================================================= */

function updatedMillis(r) {
  const u = r.updatedAt || r.createdAt;
  if (!u) return Date.now();
  if (typeof u.toMillis === 'function') return u.toMillis();
  if (u.seconds) return u.seconds * 1000;
  return Date.parse(u) || 0;
}

/** توحيد الحروف العربية للبحث (الهمزات، التاء المربوطة، التشكيل) */
const norm = (s) => String(s || '').toLowerCase()
  .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
  .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();

function searchText(r) {
  const t = tplOf(r);
  return [titleOf(t, r), subtitleOf(t, r), t.name, r.ref, r.updatedByName, r.createdByName].filter(Boolean).join(' ');
}

const SORTS = {
  recent: (a, b) => updatedMillis(b) - updatedMillis(a),
  old: (a, b) => updatedMillis(a) - updatedMillis(b),
  title: (a, b) => titleOf(tplOf(a), a).localeCompare(titleOf(tplOf(b), b), 'ar'),
  type: (a, b) => TEMPLATES.indexOf(tplOf(a)) - TEMPLATES.indexOf(tplOf(b)) || updatedMillis(b) - updatedMillis(a)
};

function relTime(d) {
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(d)) / 86400000);
  const hm = d.toLocaleTimeString('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
  if (days <= 0) return `اليوم ${hm}`;
  if (days === 1) return `أمس ${hm}`;
  if (days === 2) return 'منذ يومين';
  if (days < 7) return `منذ ${days} أيام`;
  return d.toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short', year: 'numeric' });
}

function renderList() {
  if (!mounted()) return;
  const valid = rows.filter(r => tplOf(r));
  const catOf = (r) => tplOf(r).category;
  const counts = { '': valid.length };
  const typeCounts = {};
  valid.forEach(r => { counts[catOf(r)] = (counts[catOf(r)] || 0) + 1; typeCounts[r.type] = (typeCounts[r.type] || 0) + 1; });
  const q = norm(UI.q);
  const list = valid
    .filter(r => !UI.cat || catOf(r) === UI.cat)
    .filter(r => !q || norm(searchText(r)).includes(q))
    .sort(SORTS[UI.sort] || SORTS.recent);
  const tpls = TEMPLATES.filter(t => !UI.cat || t.category === UI.cat);
  const month = api.today().slice(0, 7);
  const monthCount = valid.filter(r => { const d = new Date(updatedMillis(r)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === month; }).length;
  const sortOpt = (v, l) => `<option value="${v}" ${UI.sort === v ? 'selected' : ''}>${l}</option>`;
  host.innerHTML = `
    <div class="dc-lib">
      <div class="dc-hero">
        <img src="images/doc-logo.png" alt="" class="dc-hero-logo" onerror="this.remove()">
        <div class="dc-hero-text">
          <h4>مكتبة النماذج والمستندات</h4>
          <p>نماذج جاهزة بهوية الجمعية: اختر نموذجاً، عدّله كأنك تكتب على الورقة نفسها، ثم اطبعه أو صدّره إلى Word و Excel. كل مستند يُحفظ تلقائياً ويعمل بدون إنترنت.</p>
        </div>
        <div class="dc-hero-stats">
          <div><b>${valid.length}</b><span>مستند محفوظ</span></div>
          <div><b>${monthCount}</b><span>عُدِّل هذا الشهر</span></div>
          <div><b>${TEMPLATES.length}</b><span>نموذج جاهز</span></div>
        </div>
      </div>
      <div class="dc-cats" role="tablist" aria-label="تصنيفات النماذج">
        ${[{ id: '', name: 'الكل', icon: 'fa-border-all' }, ...CATEGORIES].map(c => `
          <button class="dc-cat ${UI.cat === c.id ? 'active' : ''}" role="tab" aria-selected="${UI.cat === c.id}" data-action="dc-cat" data-cat="${c.id}">
            <i class="fas ${c.icon}"></i> ${esc(c.name)}${counts[c.id] ? ` <em>${counts[c.id]}</em>` : ''}</button>`).join('')}
      </div>
      <section>
        <h4 class="dc-sec-title"><i class="fas fa-circle-plus"></i> إنشاء مستند جديد</h4>
        <div class="dc-gallery">${tpls.map(t => tplCard(t, typeCounts[t.id])).join('')}</div>
      </section>
      <section>
        <div class="dc-docs-head">
          <h4 class="dc-sec-title"><i class="fas fa-folder-open"></i> المستندات المحفوظة <em>${list.length}</em></h4>
          <div class="dc-filters">
            <label class="dc-search"><i class="fas fa-magnifying-glass"></i><input type="search" placeholder="بحث بالعنوان أو النوع أو الكاتب..." data-dc-filter="q" value="${esc(UI.q)}" aria-label="بحث في المستندات"></label>
            <select class="input-field" data-dc-filter="sort" aria-label="ترتيب المستندات">${sortOpt('recent', 'الأحدث تعديلاً')}${sortOpt('old', 'الأقدم')}${sortOpt('title', 'بالعنوان')}${sortOpt('type', 'بالنوع')}</select>
          </div>
        </div>
        ${list.length ? `<div class="dc-cards">${list.map(docCard).join('')}</div>` : emptyHTML(valid.length)}
      </section>
    </div>`;
}

function tplCard(t, n) {
  return `<button class="dc-tpl" data-action="dc-new" data-type="${t.id}" style="--c:${t.color}" aria-label="إنشاء ${esc(t.name)}">
    <span class="dc-tpl-thumb">${thumbSVG(t)}</span>
    <span class="dc-tpl-body">
      <b><i class="fas ${t.icon}"></i> ${esc(t.name)}</b>
      <small>${esc(t.desc)}</small>
      <span class="dc-tpl-foot"><span class="dc-chip">${t.orientation === 'portrait' ? 'A4 رأسي' : 'A4 أفقي'}</span>${n ? `<span class="dc-chip">${n} محفوظ</span>` : ''}<span class="dc-tpl-go">إنشاء <i class="fas fa-arrow-left"></i></span></span>
    </span>
  </button>`;
}

const iconBtn = (action, icon, title, id, cls = '') =>
  `<button class="dc-iconbtn ${cls}" data-action="${action}" data-id="${esc(id)}" title="${title}" aria-label="${title}"><i class="fas ${icon}"></i></button>`;

function docCard(r) {
  const t = tplOf(r);
  const fig = figureOf(r);
  const sub = subtitleOf(t, r);
  const when = new Date(updatedMillis(r));
  return `<article class="dc-card" style="--c:${t.color}">
    <div class="dc-card-top">
      <span class="dc-card-type"><i class="fas ${t.icon}"></i> ${esc(t.name)}</span>
      <span class="dc-card-date" title="${esc(when.toLocaleString('ar-EG-u-nu-latn'))}">${esc(relTime(when))}</span>
    </div>
    <a href="#" class="dc-card-title" data-action="dc-open" data-id="${esc(r._id)}">${esc(titleOf(t, r))}</a>
    ${sub ? `<div class="dc-card-sub">${esc(sub)}</div>` : ''}
    ${fig ? `<div class="dc-card-fig"><span>${esc(fig.label)}</span><b>${esc(fig.value)}</b></div>` : ''}
    <div class="dc-card-foot">
      <span class="dc-card-by" title="آخر تعديل"><i class="fas fa-user-pen"></i> ${esc(r.updatedByName || r.createdByName || '—')}</span>
      <span class="dc-card-actions">
        ${iconBtn('dc-open', 'fa-pen', 'فتح وتعديل', r._id)}
        ${iconBtn('dc-print', 'fa-print', 'طباعة / PDF', r._id)}
        ${iconBtn('dc-word', 'fa-file-word', 'تصدير Word', r._id, 'word')}
        ${iconBtn('dc-excel', 'fa-file-excel', 'تصدير Excel', r._id, 'excel')}
        ${r.type === 'payroll-sheet' ? iconBtn('dc-next-month', 'fa-calendar-plus', 'كشف الشهر التالي', r._id) : ''}
        ${iconBtn('dc-duplicate', 'fa-copy', 'نسخة جديدة', r._id)}
        ${iconBtn('dc-delete', 'fa-trash-can', 'حذف', r._id, 'danger')}
      </span>
    </div>
  </article>`;
}

function emptyHTML(total) {
  if (!total) {
    return `<div class="dc-empty"><i class="fas fa-file-circle-plus"></i><b>لا توجد مستندات بعد</b>اختر نموذجاً من الأعلى لإنشاء أول مستند — يُحفظ تلقائياً ويظهر هنا.</div>`;
  }
  return `<div class="dc-empty"><i class="fas fa-magnifying-glass"></i><b>لا توجد نتائج مطابقة</b>جرّب كلمة بحث أخرى أو تصنيفاً آخر.
    <div><button class="dc-link" data-action="dc-clear"><i class="fas fa-xmark"></i> مسح البحث والتصنيف</button></div></div>`;
}

/* =========================================================
   المحرر
   ========================================================= */

function env() {
  return {
    today: api.today(), settings: api.settings(),
    employees: api.employees().filter(e => e.active !== false),
    programs: api.programs(), board: latestBoard()
  };
}

function latestBoard() {
  const b = rows.filter(r => r.type === 'board-list').sort(SORTS.recent)[0];
  if (!b) return [];
  return ((b.tables.main || {}).sections || []).flatMap(s => s.rows || []).filter(r => r.name);
}

function openEditor(doc, id) {
  flushSave();
  Object.assign(UI, { doc, id, mode: 'edit', view: 'edit', dirty: false, saving: false, local: false, undo: [], redo: [], lastBind: null, open: {} });
  renderEditor();
  window.scrollTo({ top: 0 });
}

function statusHTML() {
  if (UI.saving) return '<i class="fas fa-circle-notch fa-spin"></i> جارٍ الحفظ...';
  if (UI.dirty) return '<i class="fas fa-pen"></i> تعديلات غير محفوظة';
  if (UI.id && UI.local) return '<i class="fas fa-cloud-arrow-up"></i> محفوظ على الجهاز (يُرفع عند الاتصال)';
  if (UI.id) return '<i class="fas fa-circle-check"></i> محفوظ';
  return '<i class="far fa-file"></i> مستند جديد — يُحفظ تلقائياً';
}

function renderEditor() {
  if (!mounted()) return;
  const d = UI.doc;
  const t = tplOf(d);
  host.innerHTML = `
    <div class="dc-editor">
      ${barHTML(t, d)}
      <div class="dc-work${UI.view === 'preview' ? ' is-preview' : ''}${UI.focus ? ' is-focus' : ''}">
        <aside class="dc-side" aria-label="خصائص المستند">${sideHTML(t, d)}</aside>
        <div class="dc-stage">${UI.view === 'preview' ? previewHTML(d) : paperHTML(t, d)}</div>
      </div>
    </div>`;
  if (UI.view === 'preview') fitPreview(); else autoGrowAll();
}

function barHTML(t, d) {
  const seg = (v, icon, label) => `<button class="${UI.view === v ? 'active' : ''}" data-action="dc-view" data-view="${v}" aria-pressed="${UI.view === v}" title="${label}"><i class="fas ${icon}"></i><span>${label}</span></button>`;
  return `<div class="dc-bar">
    <div class="dc-bar-start">
      <button class="dc-ib" data-action="dc-back" title="رجوع إلى المستندات" aria-label="رجوع إلى المستندات"><i class="fas fa-arrow-right"></i></button>
      <span class="dc-bar-icon" style="--c:${t.color}"><i class="fas ${t.icon}"></i></span>
      <div class="dc-bar-title"><b id="dc-bar-title">${esc(titleOf(t, d))}</b><span class="dc-status" id="dc-status" role="status">${statusHTML()}</span></div>
    </div>
    <div class="dc-bar-tools">
      <div class="dc-seg" role="group" aria-label="طريقة العرض">${seg('edit', 'fa-pen', 'تحرير')}${seg('preview', 'fa-eye', 'معاينة')}</div>
      <button class="dc-ib dc-focus-btn${UI.focus ? ' on' : ''}" data-action="dc-focus" aria-pressed="${UI.focus}" title="${UI.focus ? 'إظهار اللوحة الجانبية' : 'توسيع الورقة (إخفاء اللوحة الجانبية)'}" aria-label="توسيع الورقة"><i class="fas ${UI.focus ? 'fa-compress' : 'fa-expand'}"></i></button>
      <button class="dc-ib" data-action="dc-undo" title="تراجع (Ctrl+Z)" aria-label="تراجع" ${UI.undo.length ? '' : 'disabled'}><i class="fas fa-rotate-right"></i></button>
      <button class="dc-ib" data-action="dc-redo" title="إعادة (Ctrl+Y)" aria-label="إعادة" ${UI.redo.length ? '' : 'disabled'}><i class="fas fa-rotate-left"></i></button>
      <button class="dc-btn primary" data-action="dc-save" title="حفظ (Ctrl+S)"><i class="fas fa-floppy-disk"></i><span>حفظ</span></button>
      <button class="dc-btn" data-action="dc-print" title="طباعة أو حفظ PDF (Ctrl+P)"><i class="fas fa-print"></i><span>طباعة</span></button>
      <button class="dc-btn word" data-action="dc-word" title="تصدير إلى Word"><i class="fas fa-file-word"></i><span>Word</span></button>
      <button class="dc-btn excel" data-action="dc-excel" title="تصدير إلى Excel"><i class="fas fa-file-excel"></i><span>Excel</span></button>
      <details class="dc-more">
        <summary class="dc-ib" title="المزيد" aria-label="المزيد"><i class="fas fa-ellipsis-vertical"></i></summary>
        <div class="dc-menu">
          ${d.type === 'payroll-sheet' ? '<button data-action="dc-next-month"><i class="fas fa-calendar-plus"></i> كشف الشهر التالي</button>' : ''}
          <button data-action="dc-duplicate"><i class="fas fa-copy"></i> نسخة من المستند</button>
          <button data-action="dc-delete" class="danger" ${UI.id ? '' : 'hidden'}><i class="fas fa-trash-can"></i> حذف المستند</button>
        </div>
      </details>
    </div>
  </div>`;
}

/** تحديث شريط الأدوات واللوحة بدون إعادة رسم المحرر */
function syncBar() {
  if (!mounted() || UI.mode !== 'edit') return;
  const st = $('dc-status'); if (st) st.innerHTML = statusHTML();
  const u = host.querySelector('[data-action="dc-undo"]'); if (u) u.disabled = !UI.undo.length;
  const r = host.querySelector('[data-action="dc-redo"]'); if (r) r.disabled = !UI.redo.length;
  const del = host.querySelector('.dc-menu [data-action="dc-delete"]'); if (del) del.hidden = !UI.id;
  const info = host.querySelector('[data-info]'); if (info) info.innerHTML = infoHTML();
}

/* ---------- اللوحة الجانبية ---------- */

function sideHTML(t, d) {
  const wide = window.matchMedia('(min-width: 1200px)').matches;
  const box = (id, icon, title, body, defOpen) => {
    const open = UI.open[id] ?? (wide || defOpen);
    return `<details class="dc-box" data-box="${id}" ${open ? 'open' : ''}><summary><i class="fas ${icon}"></i> ${title}</summary><div class="dc-box-body">${body}</div></details>`;
  };
  const p = paramsOf(t, d);
  const out = [];
  out.push(box('data', 'fa-file-pen', 'بيانات المستند', `
    <div class="dc-fields">
      ${(t.meta || []).map(f => metaFieldHTML(f, d.meta[f.key])).join('')}
      <label><span>تاريخ المستند</span><input class="input-field" type="date" data-bind="date" value="${esc(d.date || '')}"></label>
      <label><span>الرقم / الإشارة <small>(اختياري)</small></span><input class="input-field" data-bind="ref" value="${esc(d.ref || '')}" placeholder="مثال: 15 / 2026"></label>
    </div>
    <p class="dc-hint"><i class="fas fa-circle-info"></i> العنوان والفقرات الثابتة تُكتب تلقائياً من هذه البيانات.</p>`, !UI.id));
  if (t.params && t.params.length) {
    out.push(box('params', 'fa-sliders', 'إعدادات الحساب', `
      <div class="dc-fields">${t.params.map(x => `<label><span>${esc(x.label)}</span><input type="number" step="any" class="input-field" data-bind="params.${x.key}" value="${esc(p[x.key])}"></label>`).join('')}</div>
      <p class="dc-hint"><i class="fas fa-circle-info"></i> تُطبَّق على كل صفوف الجدول، وتُكتب كمعادلات حقيقية في ملف Excel.</p>`, false));
  }
  const tools = toolsHTML(t);
  if (tools) out.push(box('tools', 'fa-wand-magic-sparkles', 'تعبئة تلقائية', tools, false));
  out.push(box('summary', 'fa-chart-pie', 'ملخص المستند', `<div data-summary>${summaryHTML(t, d)}</div>`, false));
  out.push(box('info', 'fa-circle-info', 'معلومات واختصارات', `<div data-info>${infoHTML()}</div>
    <ul class="dc-keys"><li><kbd>Ctrl</kbd>+<kbd>S</kbd> حفظ</li><li><kbd>Ctrl</kbd>+<kbd>Z</kbd> تراجع</li><li><kbd>Ctrl</kbd>+<kbd>P</kbd> طباعة</li><li><kbd>Enter</kbd> الخلية التالية لأسفل</li><li>الصق خلايا من Excel مباشرة في الجدول</li></ul>`, false));
  return out.join('');
}

function metaFieldHTML(f, v) {
  const val = v ?? '';
  let input;
  if (f.type === 'select') {
    const opts = !val || f.options.includes(val) ? f.options : [val, ...f.options];
    input = `<select class="input-field" data-bind="meta.${f.key}">${opts.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  } else input = `<input class="input-field" type="${f.type === 'number' ? 'number' : f.type}" data-bind="meta.${f.key}" value="${esc(val)}" placeholder="${esc(f.placeholder || '')}">`;
  return `<label class="${f.wide ? 'wide' : ''}"><span>${esc(f.label)}</span>${input}</label>`;
}

function toolsHTML(t) {
  const tool = (action, icon, title, desc) => `<button class="dc-toolcard" data-action="${action}"><i class="fas ${icon}"></i><span><b>${title}</b><small>${desc}</small></span></button>`;
  const list = [];
  if (t.id === 'payroll-sheet') list.push(tool('dc-fill-employees', 'fa-users', 'إضافة الموظفين', 'من شؤون الموظفين: الاسم وإجمالي الاستحقاقات'));
  if (t.id === 'minutes') list.push(tool('dc-fill-board', 'fa-user-tie', 'إضافة أعضاء المجلس', 'من آخر كشف أعضاء محفوظ'));
  if (t.id === 'program-report') list.push(tool('dc-fill-attendance', 'fa-user-check', 'أيام النشاط من الحضور', 'تاريخ كل يوم والفترة وعدد الأولاد'));
  if (t.id === 'activities-report') list.push(tool('dc-fill-activities', 'fa-chart-line', 'تجميع الأنشطة من الحضور', 'أيام التنفيذ والمستفيدون والمسؤولون لكل برنامج في الفترة'));
  return list.join('');
}

function summaryHTML(t, d) {
  const fig = figureOf(d);
  const words = footerLines(d).map(l => l.split(' — ').slice(1).join(' — ') || l);
  const n = Object.keys(t.tables).reduce((s, k) => s + ((d.tables[k] || {}).sections || []).reduce((a, x) => a + (x.rows || []).filter(r => !isBlankRow(r)).length, 0), 0);
  return `${fig ? `<div class="dc-fig"><span>${esc(fig.label)}</span><b>${esc(fig.value)}</b></div>` : ''}
    ${words.length ? `<div class="dc-words">${words.map(esc).join('<br>')}</div>` : ''}
    <div class="dc-facts">${Object.keys(t.tables).length ? `<span><i class="fas fa-list-ol"></i> ${n} صف مكتوب</span>` : ''}<span><i class="far fa-file"></i> ${t.orientation === 'portrait' ? 'A4 رأسي' : 'A4 أفقي'}</span></div>`;
}

function infoHTML() {
  const r = UI.id ? rows.find(x => x._id === UI.id) : null;
  if (!r) return '<p class="dc-hint" style="margin:0;">لم يُحفظ بعد — يُحفظ تلقائياً مع أول تعديل.</p>';
  return `<div class="dc-facts col">
    <span><i class="fas fa-user-plus"></i> أنشأه: ${esc(r.createdByName || '—')}</span>
    <span><i class="fas fa-clock-rotate-left"></i> آخر تعديل: ${esc(relTime(new Date(updatedMillis(r))))}${r.updatedByName ? ' — ' + esc(r.updatedByName) : ''}</span>
  </div>`;
}

/* ---------- الورقة ---------- */

function paperHTML(t, d) {
  const lines = footerLines(d);
  return `<div class="dc-paper ${t.orientation}">
    ${letterheadHTML({ header: ORG })}
    <div data-docline>${doclineHTML({ ref: d.ref, date: shortDate(d.date || '') })}</div>
    ${t.hideTitle ? '' : `
      <input class="dc-title" data-bind="title" value="${esc(d.title)}" placeholder="${esc(t.autoTitle(d))}" aria-label="عنوان المستند" title="يُكتب العنوان تلقائياً من بيانات المستند — اكتب هنا لتغييره">
      <input class="dc-subtitle" data-bind="subtitle" value="${esc(d.subtitle)}" placeholder="${esc((t.autoSubtitle && t.autoSubtitle(d)) || 'عنوان فرعي (اختياري)')}" aria-label="العنوان الفرعي">`}
    ${t.layout.map((item, i) => blockHTML(t, d, item, i)).join('')}
    <div data-footlines>${lines.map(l => `<p class="dc-foot">${esc(l)}</p>`).join('')}</div>
    <div class="dc-signs">
      ${(d.signatures || []).map((s, i) => `<div class="dc-sign">
        <input class="dc-sign-label" data-bind="sig.${i}.label" value="${esc(s.label)}" placeholder="الصفة" aria-label="صفة الموقّع ${i + 1}">
        <i class="dc-sign-line"></i>
        <input class="dc-sign-name" data-bind="sig.${i}.name" value="${esc(s.name)}" placeholder="${esc(signPlaceholder(s, d))}" aria-label="اسم الموقّع ${i + 1}">
        <button class="dc-x" data-action="dc-sig-del" data-i="${i}" title="حذف التوقيع" aria-label="حذف التوقيع"><i class="fas fa-xmark"></i></button>
      </div>`).join('')}
      <button class="dc-add-sign" data-action="dc-sig-add"><i class="fas fa-signature"></i> إضافة توقيع</button>
    </div>
  </div>`;
}

function signPlaceholder(s, d) {
  if (s.from === 'chairman') return api.settings().chairman || 'الاسم (من الإعدادات المالية)';
  if (s.from && s.from.startsWith('meta.')) return d.meta[s.from.slice(5)] || 'الاسم';
  return 'الاسم (اختياري)';
}

const autoClass = (item) => ['dc-auto', item.bold ? 'b' : '', item.underline ? 'u' : '', item.size === 'lg' ? 'lg' : '', `a-${item.align || 'justify'}`].filter(Boolean).join(' ');
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

function blockHTML(t, d, item, i) {
  if (item.kind === 'auto') return `<p class="${autoClass(item)}" data-auto="${i}" title="يُكتب تلقائياً من بيانات المستند">${nl2br(item.text(d))}</p>`;
  if (item.kind === 'text') {
    const v = (d.texts || {})[item.key] || '';
    if (item.plain) return `<textarea class="autogrow dc-textarea plain" rows="${item.rows || 6}" data-bind="texts.${item.key}" aria-label="${esc(item.label)}" placeholder="اكتب ${esc(item.label)} هنا...">${esc(v)}</textarea>`;
    return `<div class="dc-textblock">
      <label class="dc-texthead" for="dc-t-${item.key}">${esc(item.label)}${item.optional ? '<small>اختياري — لا يظهر في المستند إذا تُرك فارغاً</small>' : ''}</label>
      <textarea id="dc-t-${item.key}" class="autogrow dc-textarea" rows="${item.rows || 2}" data-bind="texts.${item.key}" placeholder="اكتب ${esc(item.label)} هنا...">${esc(v)}</textarea>
    </div>`;
  }
  if (item.kind === 'table') {
    return (item.heading ? `<h4 class="dc-heading">${esc(item.heading)}</h4>` : '') + (narrow ? tableCardsHTML(t, d, item.key) : tableEditorHTML(t, d, item.key));
  }
  return '';
}

const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fmt = (v, money) => (v === null || v === undefined || v === '') ? '' : (money ? nf2.format(v) : nf.format(v));

const toolBtn = (action, icon, title, key, si = '', ri = '', cls = '', extra = '') =>
  `<button class="dc-tool ${cls}" data-action="${action}" data-key="${key}" data-si="${si}" data-ri="${ri}" ${extra} title="${title}" aria-label="${title}"><i class="fas ${icon}"></i></button>`;

const rowTools = (key, si, ri) => `<span class="dc-tools">${toolBtn('dc-row-add', 'fa-plus', 'إضافة صف بعده', key, si, ri)}${toolBtn('dc-row-up', 'fa-arrow-up', 'تحريك لأعلى', key, si, ri)}${toolBtn('dc-row-down', 'fa-arrow-down', 'تحريك لأسفل', key, si, ri)}${toolBtn('dc-row-del', 'fa-xmark', 'حذف الصف', key, si, ri, 'danger')}</span>`;
const secTools = (def, key, si) => `<span class="dc-tools">${toolBtn('dc-sec-up', 'fa-arrow-up', 'تحريك لأعلى', key, si)}${toolBtn('dc-sec-down', 'fa-arrow-down', 'تحريك لأسفل', key, si)}${toolBtn('dc-sec-del', 'fa-trash-can', `حذف ${def.sectionLabel}`, key, si, '', 'danger')}</span>`;

function cellInput(key, si, ri, col, src, computed, aria) {
  const bind = `cell.${key}.${si}.${ri}.${col.key}`;
  if (col.calc) return `<span class="dc-out" data-out="${key}|${si}|${ri}|${col.key}">${fmt(computed[col.key], col.money)}</span>`;
  if (col.type === 'sign') return '<span class="dc-signcell" aria-hidden="true"></span>';
  const v = src[col.key] ?? '';
  const a = `aria-label="${esc(aria)}"`;
  if (col.type === 'textarea') return `<textarea class="autogrow" rows="1" data-bind="${bind}" ${a}>${esc(v)}</textarea>`;
  if (col.type === 'number') return `<input type="text" inputmode="decimal" class="num" data-bind="${bind}" value="${esc(v)}" ${a}>`;
  if (col.type === 'date') return `<input type="date" data-bind="${bind}" value="${esc(v)}" title="${esc(dayDate(v))}" ${a}>`;
  return `<input type="text" data-bind="${bind}" value="${esc(v)}"${col.ltr ? ' dir="ltr" class="ltr"' : ''} ${a}>`;
}

function customHeadHTML(key, col, ci) {
  return `<th class="dc-colhead"><input data-bind="col.${key}.${ci}.label" value="${esc(col.label)}" placeholder="عنوان العمود" aria-label="عنوان العمود ${ci + 1}">
    <div><select data-dc-coltype="${key}.${ci}" aria-label="نوع العمود ${ci + 1}">${[['text', 'نص'], ['number', 'رقم + إجمالي'], ['sign', 'توقيع']].map(([v, l]) => `<option value="${v}" ${col.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
    ${toolBtn('dc-col-del', 'fa-xmark', 'حذف العمود', key, '', '', 'danger', `data-ci="${ci}"`)}</div></th>`;
}

function tableEditorHTML(t, d, key) {
  const def = t.tables[key];
  const data = d.tables[key];
  const c = computeTable(t, d, key);
  const cols = c.cols;
  const numbered = !!def.numbered;
  const span = cols.length + (numbered ? 1 : 0) + 1;
  const head = cols.map((col, ci) => t.custom ? customHeadHTML(key, col, ci)
    : `<th${col.calc ? ' class="calc" title="يُحسب تلقائياً"' : ''}>${esc(labelOf(col, c.p))}${col.calc ? ' <i class="fas fa-calculator" aria-hidden="true"></i>' : ''}</th>`).join('');
  let n = 0;
  const body = c.sections.map((s, si) => {
    const secRow = def.sectioned ? `<tr class="dc-secrow"><td colspan="${span}"><div class="dc-secbar">
        <span class="dc-secno">${esc(def.sectionLabel)} ${si + 1}</span>
        <input data-bind="sec.${key}.${si}" value="${esc(data.sections[si].title)}" placeholder="${esc(def.sectionPlaceholder || def.sectionLabel)}" aria-label="عنوان ${esc(def.sectionLabel)} ${si + 1}">
        ${secTools(def, key, si)}</div></td></tr>` : '';
    const rowsHTML = s.rows.map((r, ri) => {
      n += 1;
      const src = data.sections[si].rows[ri] || {};
      return `<tr class="dc-row${ri % 2 ? ' odd' : ''}">${numbered ? `<td class="dc-n">${n}</td>` : ''}${cols.map(col => `<td class="${[col.calc ? 'calc' : '', col.strong ? 'strong' : ''].join(' ').trim()}">${cellInput(key, si, ri, col, src, r, `${labelOf(col, c.p)} — صف ${n}`)}</td>`).join('')}
        <td class="dc-rowtools">${rowTools(key, si, ri)}</td></tr>`;
    }).join('');
    const addRow = `<tr class="dc-addrow"><td colspan="${span}"><button class="dc-link" data-action="dc-row-add" data-key="${key}" data-si="${si}" data-ri="${s.rows.length - 1}"><i class="fas fa-plus"></i> إضافة صف${def.sectioned && s.title ? ' في «' + esc(s.title) + '»' : ''}</button></td></tr>`;
    const sub = def.sectionTotals && cols.some(x => x.total) ? totalsRowHTML(cols, numbered, `الإجمالي (${si + 1})${s.title ? ' — ' + s.title : ''}`, (k) => `data-sub="${key}|${si}|${k}"`, s.sub, 'sub') : '';
    return secRow + rowsHTML + addRow + sub;
  }).join('');
  const grand = def.totals && cols.some(x => x.total) ? totalsRowHTML(cols, numbered, def.totalLabel || 'الإجمالي', (k) => `data-grand="${key}|${k}"`, c.grand, 'grand') : '';
  const summary = (def.summary || []).map((sm, i) => {
    const vi = cols.findIndex(x => x.total);
    return `<tr class="dc-total grand"><td colspan="${vi + (numbered ? 1 : 0)}" data-sumlabel="${key}|${i}">${esc(sm.label(c.p))}</td><td data-sum="${key}|${i}">${fmt(c.summary[i], true)}</td>${cols.length - vi - 1 > 0 ? `<td colspan="${cols.length - vi - 1}"></td>` : ''}<td class="dc-rowtools"></td></tr>`;
  }).join('');
  const width = (col) => col.type === 'textarea' ? 230 : col.type === 'date' ? 150 : col.type === 'sign' ? 90 : Math.round((col.width || 1) * 112);
  return `<div class="dc-tablewrap"><table class="dc-table${numbered ? ' pin' : ''}">
      <colgroup>${numbered ? '<col style="width:40px">' : ''}${cols.map(col => `<col style="width:${width(col)}px">`).join('')}<col style="width:${t.custom ? 96 : 120}px"></colgroup>
      <thead><tr>${numbered ? '<th>م</th>' : ''}${head}<th class="dc-th-tools">${t.custom ? `<button class="dc-addcol" data-action="dc-col-add" data-key="${key}"><i class="fas fa-plus"></i> عمود</button>` : ''}</th></tr></thead>
      <tbody>${body}${grand}${summary}</tbody></table></div>
    ${def.sectioned ? `<button class="dc-addsec" data-action="dc-sec-add" data-key="${key}"><i class="fas fa-layer-group"></i> إضافة ${esc(def.sectionLabel)}</button>` : ''}`;
}

function totalsRowHTML(cols, numbered, label, attr, values, cls) {
  const first = cols.findIndex(c => c.total);
  return `<tr class="dc-total ${cls}"><td colspan="${first + (numbered ? 1 : 0)}">${esc(label)}</td>${cols.slice(first).map(c => c.total ? `<td ${attr(c.key)}>${fmt(values[c.key], c.money)}</td>` : '<td></td>').join('')}<td class="dc-rowtools"></td></tr>`;
}

/** الجداول على الهاتف: كل صف بطاقة */
function tableCardsHTML(t, d, key) {
  const def = t.tables[key];
  const data = d.tables[key];
  const c = computeTable(t, d, key);
  const cols = c.cols;
  const inputs = cols.filter(col => !col.calc && col.type !== 'sign');
  const calcs = cols.filter(col => col.calc);
  const totals = cols.filter(col => col.total);
  const totalsHTML = (label, values, attr, cls) => `<div class="dc-mtotal ${cls}"><b>${esc(label)}</b>${totals.map(col => `<span><small>${esc(labelOf(col, c.p))}</small><b ${attr(col.key)}>${fmt(values[col.key], col.money)}</b></span>`).join('')}</div>`;
  let n = 0;
  const colman = t.custom ? `<div class="dc-colman"><b><i class="fas fa-table-columns"></i> أعمدة الجدول</b>
      ${cols.map((col, ci) => `<div class="dc-colman-row"><input class="input-field" data-bind="col.${key}.${ci}.label" value="${esc(col.label)}" placeholder="عنوان العمود" aria-label="عنوان العمود ${ci + 1}">
        <select class="input-field" data-dc-coltype="${key}.${ci}" aria-label="نوع العمود ${ci + 1}">${[['text', 'نص'], ['number', 'رقم'], ['sign', 'توقيع']].map(([v, l]) => `<option value="${v}" ${col.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        ${toolBtn('dc-col-del', 'fa-xmark', 'حذف العمود', key, '', '', 'danger', `data-ci="${ci}"`)}</div>`).join('')}
      <button class="dc-link" data-action="dc-col-add" data-key="${key}"><i class="fas fa-plus"></i> إضافة عمود</button></div>` : '';
  const body = c.sections.map((s, si) => {
    const sec = def.sectioned ? `<div class="dc-msec"><span class="dc-secno">${esc(def.sectionLabel)} ${si + 1}</span>
        <input data-bind="sec.${key}.${si}" value="${esc(data.sections[si].title)}" placeholder="${esc(def.sectionPlaceholder || def.sectionLabel)}" aria-label="عنوان ${esc(def.sectionLabel)} ${si + 1}">${secTools(def, key, si)}</div>` : '';
    const cards = s.rows.map((r, ri) => {
      n += 1;
      const src = data.sections[si].rows[ri] || {};
      return `<div class="dc-mcard">
        <div class="dc-mcard-head"><span class="dc-mcard-n">${def.numbered ? n : `صف ${n}`}</span>${rowTools(key, si, ri)}</div>
        <div class="dc-mfields">${inputs.map(col => `<label class="dc-mf${col.type === 'textarea' || (col.width || 1) >= 2 ? ' full' : ''}"><span>${esc(labelOf(col, c.p))}</span>${cellInput(key, si, ri, col, src, r, `${labelOf(col, c.p)} — صف ${n}`)}</label>`).join('')}</div>
        ${calcs.length ? `<div class="dc-mcalc">${calcs.map(col => `<span class="${col.strong ? 'strong' : ''}"><small>${esc(labelOf(col, c.p))}</small><b data-out="${key}|${si}|${ri}|${col.key}">${fmt(r[col.key], col.money)}</b></span>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    const add = `<button class="dc-link dc-madd" data-action="dc-row-add" data-key="${key}" data-si="${si}" data-ri="${s.rows.length - 1}"><i class="fas fa-plus"></i> إضافة صف${def.sectioned && s.title ? ' في «' + esc(s.title) + '»' : ''}</button>`;
    const sub = def.sectionTotals && totals.length ? totalsHTML(`الإجمالي (${si + 1})${s.title ? ' — ' + s.title : ''}`, s.sub, (k) => `data-sub="${key}|${si}|${k}"`, 'sub') : '';
    return sec + cards + add + sub;
  }).join('');
  const grand = def.totals && totals.length ? totalsHTML(def.totalLabel || 'الإجمالي', c.grand, (k) => `data-grand="${key}|${k}"`, 'grand') : '';
  const summary = (def.summary || []).map((sm, i) => `<div class="dc-mtotal grand"><b data-sumlabel="${key}|${i}">${esc(sm.label(c.p))}</b><span><b data-sum="${key}|${i}">${fmt(c.summary[i], true)}</b></span></div>`).join('');
  return `${colman}<div class="dc-mlist">${body}${grand}${summary}</div>
    ${def.sectioned ? `<button class="dc-addsec" data-action="dc-sec-add" data-key="${key}"><i class="fas fa-layer-group"></i> إضافة ${esc(def.sectionLabel)}</button>` : ''}`;
}

/* ---------- المعاينة ---------- */

function previewHTML(d) {
  const m = documentModel(d, api.settings());
  return `<div class="dc-preview"><div class="dc-sheet ${m.orientation}">${modelHTML(m)}</div></div>
    <p class="dc-hint dc-center"><i class="fas fa-circle-info"></i> هذا شكل المستند عند الطباعة أو الحفظ PDF، وبنفس التنسيق في Word و Excel. ارجع إلى «تحرير» لتعديله.</p>`;
}

/** تصغير الورقة لتناسب عرض الشاشة */
function fitPreview() {
  if (!mounted()) return;
  const sheet = host.querySelector('.dc-sheet');
  const box = host.querySelector('.dc-preview');
  if (!sheet || !box) return;
  sheet.style.zoom = '';
  const avail = box.clientWidth - 24;
  const w = sheet.offsetWidth;
  if (w > avail) sheet.style.zoom = (avail / w).toFixed(3);
}

/* =========================================================
   الكتابة في المستند
   ========================================================= */

function setByBind(d, bind, value) {
  const parts = bind.split('.');
  const kind = parts[0];
  if (kind === 'title' || kind === 'subtitle' || kind === 'date' || kind === 'ref') d[kind] = value;
  else if (kind === 'meta') d.meta[parts[1]] = value;
  else if (kind === 'params') d.params[parts[1]] = value;
  else if (kind === 'texts') { d.texts = d.texts || {}; d.texts[parts[1]] = value; }
  else if (kind === 'sig') d.signatures[+parts[1]][parts[2]] = value;
  else if (kind === 'sec') d.tables[parts[1]].sections[+parts[2]].title = value;
  else if (kind === 'col') d.tables[parts[1]].columns[+parts[2]].label = value;
  else if (kind === 'cell') {
    const [, key, si, ri, col] = parts;
    d.tables[key].sections[+si].rows[+ri][col] = value;
  }
}

function pushUndo() {
  UI.undo.push(clone(UI.doc));
  if (UI.undo.length > 120) UI.undo.shift();
  UI.redo = [];
  syncBar();
}

function undo() {
  if (!UI.undo.length) return;
  UI.redo.push(clone(UI.doc));
  UI.doc = UI.undo.pop();
  UI.lastBind = null;
  touched();
  renderEditorKeepScroll();
}

function redo() {
  if (!UI.redo.length) return;
  UI.undo.push(clone(UI.doc));
  UI.doc = UI.redo.pop();
  UI.lastBind = null;
  touched();
  renderEditorKeepScroll();
}

function onInput(e) {
  const el = e.target;
  if (!el.dataset) return;
  if (el.dataset.dcFilter && el.type === 'search') {
    UI[el.dataset.dcFilter] = el.value;
    const pos = el.selectionStart;
    renderList();
    const again = host && host.querySelector(`[data-dc-filter="${el.dataset.dcFilter}"]`);
    if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (er) { /* */ } }
    return;
  }
  if (UI.mode !== 'edit' || !mounted() || !host.contains(el) || !el.dataset.bind) return;
  const bind = el.dataset.bind;
  // كل دفعة كتابة في حقل واحد = خطوة تراجع واحدة
  const now = Date.now();
  if (bind !== UI.lastBind || now - UI.lastAt > 1500) pushUndo();
  UI.lastBind = bind; UI.lastAt = now;
  setByBind(UI.doc, bind, el.value);
  if (el.tagName === 'TEXTAREA') autoGrow(el);
  if (el.type === 'date' && bind.startsWith('cell.')) el.title = dayDate(el.value);
  touched();
  refreshOutputs();
}

function onChange(e) {
  const el = e.target;
  if (el.dataset && el.dataset.dcFilter && el.tagName === 'SELECT') { UI[el.dataset.dcFilter] = el.value; renderList(); return; }
  if (UI.mode !== 'edit' || !mounted() || !host.contains(el)) return;
  if (el.dataset.dcColtype) {
    const [key, ci] = el.dataset.dcColtype.split('.');
    pushUndo();
    UI.doc.tables[key].columns[+ci].type = el.value;
    touched(); renderEditorKeepScroll(); return;
  }
  // الإعدادات تغيّر عناوين الأعمدة (مثل نسبة التأمينات) فيُعاد الرسم
  if (el.dataset.bind && el.dataset.bind.startsWith('params.')) renderEditorKeepScroll();
}

function onToggle(e) {
  const el = e.target;
  if (el.matches && el.matches('details.dc-box') && mounted() && host.contains(el)) UI.open[el.dataset.box] = el.open;
}

function closeMenus(e) {
  document.querySelectorAll('details.dc-more[open]').forEach(m => {
    if (!m.contains(e.target) || e.target.closest('.dc-menu button')) m.open = false;
  });
}

function onKeyDown(e) {
  if (UI.mode !== 'edit' || !mounted()) return;
  const el = e.target;
  // لا نتدخل في النوافذ المنبثقة (مثل نافذة التعبئة من الحضور)
  if (el !== document.body && !host.contains(el)) return;
  const k = (e.key || '').toLowerCase();
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey) {
    if (k === 's') { e.preventDefault(); ACTIONS['dc-save'](); return; }
    if (k === 'p') { e.preventDefault(); printDocument(UI.doc); return; }
    if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); return; }
  }
  if (e.key === 'Enter' && !e.isComposing && el.tagName === 'INPUT' && el.dataset.bind && el.dataset.bind.startsWith('cell.')) {
    e.preventDefault();
    moveVertical(el.dataset.bind, e.shiftKey ? -1 : 1);
  }
}

/** Enter: نفس العمود في الصف التالي (وإضافة صف في نهاية القسم) */
function moveVertical(bind, dir) {
  const [, key, si, ri, col] = bind.split('.');
  const secs = UI.doc.tables[key].sections;
  let s = +si, r = +ri + dir;
  if (r < 0) { if (s === 0) return; s -= 1; r = secs[s].rows.length - 1; }
  if (r >= secs[s].rows.length) {
    if (isBlankRow(secs[s].rows[+ri])) return;
    pushUndo();
    secs[s].rows.push({});
    touched();
    renderEditorKeepScroll();
  }
  focusBind(`cell.${key}.${s}.${r}.${col}`);
}

function focusBind(bind) {
  const el = host && host.querySelector(`[data-bind="${CSS.escape(bind)}"]`);
  if (!el) return;
  el.focus();
  if (el.select && el.type !== 'date') el.select();
  el.scrollIntoView({ block: 'nearest' });
}

function focusRow(key, si, ri) {
  const el = host && host.querySelector(`[data-bind^="cell.${key}.${si}.${ri}."]`);
  if (el) { el.focus(); el.scrollIntoView({ block: 'nearest' }); }
}

/** لصق خلايا منسوخة من Excel أو Google Sheets (أعمدة بـ Tab وصفوف بسطر جديد) */
function onPaste(e) {
  if (UI.mode !== 'edit' || !mounted()) return;
  const el = e.target;
  if (!el.dataset || !el.dataset.bind || !el.dataset.bind.startsWith('cell.') || !host.contains(el)) return;
  const text = ((e.clipboardData || window.clipboardData) || { getData: () => '' }).getData('text/plain') || '';
  if (!/[\t\n]/.test(text.replace(/\r?\n$/, ''))) return; // خلية واحدة: لصق عادي
  e.preventDefault();
  const grid = parseTSV(text);
  const [, key, si, ri, colKey] = el.dataset.bind.split('.');
  const cols = columnsOf(tplOf(UI.doc), UI.doc, key).filter(c => !c.calc && c.type !== 'sign');
  const start = cols.findIndex(c => c.key === colKey);
  if (start < 0 || !grid.length) return;
  pushUndo();
  const sec = UI.doc.tables[key].sections[+si];
  grid.forEach((line, i) => {
    const r = +ri + i;
    while (sec.rows.length <= r) sec.rows.push({});
    line.forEach((v, j) => { const col = cols[start + j]; if (col) sec.rows[r][col.key] = pastedValue(v, col); });
  });
  touched();
  renderEditorKeepScroll();
  api.toast(`لُصق ${grid.length} صف من الحافظة`, 'success');
}

function parseTSV(text) {
  const out = [];
  let row = [], cell = '', quoted = false;
  const s = text.replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out;
}

function pastedValue(v, col) {
  const s = String(v).trim();
  if (col.type === 'date') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const m = s.match(/(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})/);
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : '';
  }
  if (col.type === 'number') return s.replace(/[^\d.,٠-٩٫٬-]/g, '');
  return s;
}

/** تحديث القيم المحسوبة والنصوص التلقائية دون إعادة رسم (حتى لا يفقد المستخدم مكان الكتابة) */
function refreshOutputs() {
  const d = UI.doc;
  const t = tplOf(d);
  Object.keys(t.tables).forEach(key => {
    const c = computeTable(t, d, key);
    const moneyOf = Object.fromEntries(c.cols.map(col => [col.key, !!col.money]));
    c.sections.forEach((s, si) => {
      s.rows.forEach((r, ri) => c.cols.filter(col => col.calc).forEach(col => {
        const el = host.querySelector(`[data-out="${key}|${si}|${ri}|${col.key}"]`);
        if (el) el.textContent = fmt(r[col.key], col.money);
      }));
      Object.keys(s.sub).forEach(k => { const el = host.querySelector(`[data-sub="${key}|${si}|${k}"]`); if (el) el.textContent = fmt(s.sub[k], moneyOf[k]); });
    });
    Object.keys(c.grand).forEach(k => { const el = host.querySelector(`[data-grand="${key}|${k}"]`); if (el) el.textContent = fmt(c.grand[k], moneyOf[k]); });
    c.summary.forEach((v, i) => { const el = host.querySelector(`[data-sum="${key}|${i}"]`); if (el) el.textContent = fmt(v, true); });
  });
  t.layout.forEach((item, i) => { if (item.kind === 'auto') { const el = host.querySelector(`[data-auto="${i}"]`); if (el) el.innerHTML = nl2br(item.text(d)); } });
  const ti = host.querySelector('[data-bind="title"]'); if (ti) ti.placeholder = t.autoTitle(d);
  const st = host.querySelector('[data-bind="subtitle"]'); if (st) st.placeholder = (t.autoSubtitle && t.autoSubtitle(d)) || 'عنوان فرعي (اختياري)';
  const bt = $('dc-bar-title'); if (bt) bt.textContent = titleOf(t, d);
  const dl = host.querySelector('[data-docline]'); if (dl) dl.innerHTML = doclineHTML({ ref: d.ref, date: shortDate(d.date || '') });
  const fl = host.querySelector('[data-footlines]'); if (fl) fl.innerHTML = footerLines(d).map(l => `<p class="dc-foot">${esc(l)}</p>`).join('');
  const sm = host.querySelector('[data-summary]'); if (sm) sm.innerHTML = summaryHTML(t, d);
  if (UI.view === 'preview') {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => { const stage = host && host.querySelector('.dc-stage'); if (stage && UI.view === 'preview') { stage.innerHTML = previewHTML(UI.doc); fitPreview(); } }, 250);
  }
}

function autoGrow(el) { el.style.height = 'auto'; el.style.height = Math.min(900, el.scrollHeight + 2) + 'px'; }
function autoGrowAll() { host.querySelectorAll('textarea.autogrow').forEach(autoGrow); }

/* =========================================================
   الحفظ التلقائي
   ========================================================= */

function touched() {
  UI.dirty = true;
  syncBar();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1200);
}

function payload(d) {
  const out = clone(d);
  delete out._id; delete out.createdAt; delete out.updatedAt; delete out.createdBy; delete out.updatedBy; delete out.createdByName;
  out.updatedByName = api.me().name;
  return out;
}

async function save() {
  clearTimeout(saveTimer);
  if (!UI.doc || !UI.dirty) return;
  const data = payload(UI.doc);
  const isNew = !UI.id;
  const id = UI.id || DB.newId('documents');
  UI.id = id;
  UI.dirty = false; UI.saving = true; syncBar();
  try {
    const res = await DB.officeBatch(api.me(), [isNew ? { op: 'add', col: 'documents', id, data } : { op: 'update', col: 'documents', id, data }], 'saveDocument');
    UI.local = res.result === 'local';
  } catch (err) {
    UI.dirty = true;
    if (isNew) UI.id = null;
    api.toast('تعذر الحفظ: ' + (err.message || err), 'error');
  } finally {
    UI.saving = false; syncBar();
  }
}

function renderEditorKeepScroll() {
  const y = window.scrollY;
  const a = document.activeElement;
  const active = a && a.dataset ? a.dataset.bind : null;
  let sel = null;
  try { sel = active && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null; } catch (er) { sel = null; }
  renderEditor();
  window.scrollTo({ top: y });
  if (active) {
    const el = host.querySelector(`[data-bind="${CSS.escape(active)}"]`);
    if (el) { el.focus({ preventScroll: true }); if (sel) { try { el.setSelectionRange(sel[0], sel[1]); } catch (er) { /* */ } } }
  }
}

function flushSave() { if (UI.dirty) save(); }

/* =========================================================
   الطباعة والتصدير
   ========================================================= */

function docFor(el) {
  if (el && el.dataset && el.dataset.id) return rows.find(x => x._id === el.dataset.id) || null;
  return UI.doc;
}

const cssString = (s) => '"' + String(s).replace(/[\\"]/g, '\\$&').replace(/\n/g, ' ') + '"';

function printDocument(d) {
  const settings = api.settings();
  const m = documentModel(d, settings);
  const area = $('print-area');
  area.innerHTML = modelHTML(m);
  let style = $('doc-page-style');
  if (!style) { style = document.createElement('style'); style.id = 'doc-page-style'; document.head.appendChild(style); }
  // ترقيم الصفحات وسطر الجمعية في هامش كل صفحة (المتصفحات الحديثة)
  style.textContent = `@page { size: A4 ${m.orientation === 'portrait' ? 'portrait' : 'landscape'}; margin: 10mm 10mm 14mm;
    @bottom-right { content: ${cssString(footerTextOf(settings))}; font: 8.5pt Tajawal, Arial, sans-serif; color: #64748b; }
    @bottom-left { content: "صفحة " counter(page) " من " counter(pages); font: 8.5pt Tajawal, Arial, sans-serif; color: #64748b; } }`;
  document.body.classList.add('printing-area');
  const done = () => { document.body.classList.remove('printing-area'); style.textContent = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // انتظار تحميل الشعار قبل الطباعة
  const img = area.querySelector('img');
  const go = () => { window.print(); setTimeout(done, 1500); };
  if (img && !img.complete) { img.onload = go; img.onerror = go; } else go();
}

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

async function exportWord(d) {
  const bytes = buildDocx(documentModel(d, api.settings()), { logo: await getLogo() });
  download(bytes, fileNameOf(d) + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}
async function exportExcel(d) {
  const bytes = buildXlsx(documentModel(d, api.settings()), { logo: await getLogo() });
  download(bytes, fileNameOf(d) + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* =========================================================
   تعديل الهيكل والتعبئة التلقائية
   ========================================================= */

function structural(fn) {
  pushUndo();
  fn(UI.doc);
  touched();
  renderEditorKeepScroll();
}

const move = (arr, i, dir) => { const j = i + dir; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
const secOf = (el) => UI.doc.tables[el.dataset.key].sections[+el.dataset.si];

/** إضافة صفوف في آخر قسم (أو قسم جديد بلا عنوان) مع حذف الصفوف الفارغة */
function appendRows(key, newRows) {
  const tbl = UI.doc.tables[key];
  if (!tbl.sections.length) tbl.sections.push({ title: '', rows: [] });
  const sec = tbl.sections[tbl.sections.length - 1];
  sec.rows = sec.rows.filter(r => !isBlankRow(r));
  sec.rows.push(...newRows);
}

/** قراءة سجلات الحضور لفترة مرة واحدة */
function attendanceOnce(from, to, fn) {
  let unsub = null, done = false;
  unsub = DB.watchAttendance(from, to, (recs) => {
    if (done) return;
    done = true;
    setTimeout(() => { if (unsub) unsub(); }, 0);
    fn(recs);
  }, (m) => { api.toast(m, 'error'); fn(null); });
}

const listOf = (v) => (Array.isArray(v) ? v : String(v || '').split(' - ')).map(x => String(x).trim()).filter(Boolean);

function fillAttendance() {
  const programs = api.programs();
  api.openForm({
    title: 'إضافة أيام النشاط من سجلات الحضور',
    fields: [
      { id: 'program', label: 'البرنامج', type: 'select', options: programs.map(p => [p, p]) },
      { id: 'from', label: 'من تاريخ', type: 'date', value: api.today().slice(0, 8) + '01', required: true },
      { id: 'to', label: 'إلى تاريخ', type: 'date', value: api.today(), required: true }
    ],
    submitLabel: 'إضافة',
    onSubmit: (v) => new Promise((resolve) => {
      const students = new Map(api.students().map(s => [String(s.id), s]));
      attendanceOnce(v.from, v.to, (recs) => {
        if (!recs) return resolve(false);
        const byDate = new Map();
        recs.filter(r => listOf(r.programs).includes(v.program)).forEach(r => {
          if (!byDate.has(r.date)) byDate.set(r.date, new Set());
          (r.studentIds || []).forEach(id => byDate.get(r.date).add(String(id)));
        });
        const dates = [...byDate.keys()].sort();
        if (!dates.length) { api.toast('لا توجد سجلات حضور لهذا البرنامج في الفترة', 'warning'); resolve(false); return; }
        structural(() => appendRows('main', dates.map(date => {
          const ids = [...byDate.get(date)];
          const pm = ids.filter(id => /مسائ/.test((students.get(id) || {}).shift || '')).length;
          return { [pm > ids.length / 2 ? 'pm' : 'am']: date, count: String(ids.length), lesson: '' };
        })));
        api.toast(`أُضيف ${dates.length} يوم نشاط`, 'success');
        resolve(true);
      });
    })
  });
}

/** تقرير الأنشطة: تجميع كل برنامج في الفترة (أيام التنفيذ، المستفيدون، المسؤولون) */
function fillActivities() {
  const d = UI.doc;
  const { from, to } = d.meta;
  if (!from || !to || from > to) { api.toast('حدد الفترة (من تاريخ — إلى تاريخ) في بيانات المستند أولاً', 'warning'); return; }
  attendanceOnce(from, to, (recs) => {
    if (!recs || UI.doc !== d) return;
    const byProg = new Map();
    recs.forEach(r => listOf(r.programs).forEach(p => {
      if (!byProg.has(p)) byProg.set(p, { dates: new Set(), kids: new Set(), teachers: new Set() });
      const g = byProg.get(p);
      g.dates.add(r.date);
      (r.studentIds || []).forEach(id => g.kids.add(String(id)));
      listOf(r.teacherNames).forEach(n => g.teachers.add(n));
    }));
    if (!byProg.size) { api.toast('لا توجد سجلات حضور في هذه الفترة', 'warning'); return; }
    structural(() => {
      const tbl = d.tables.main;
      tbl.sections = tbl.sections.filter(s => s.title || s.rows.some(r => !isBlankRow(r)));
      [...byProg.entries()].sort((a, b) => b[1].dates.size - a[1].dates.size).forEach(([p, g]) => {
        const dates = [...g.dates].sort();
        const row = {
          activity: `أنشطة ${p}`,
          when: dates.length > 1 ? `${shortDate(dates[0])} - ${shortDate(dates[dates.length - 1])}` : shortDate(dates[0]),
          days: String(dates.length), beneficiaries: String(g.kids.size),
          owner: [...g.teachers].slice(0, 3).join('، '), results: ''
        };
        const sec = tbl.sections.find(s => s.title === p);
        if (sec) { sec.rows = sec.rows.filter(r => !isBlankRow(r)); sec.rows.push(row); } else tbl.sections.push({ title: p, rows: [row] });
      });
    });
    api.toast(`أُضيفت أنشطة ${byProg.size} برنامج من سجلات الحضور`, 'success');
  });
}

const nextMonth = (ym) => {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return ym;
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/** نسخة من مستند (مع حفظها فوراً) */
function openCopy(copy, message) {
  openEditor(copy, null);
  UI.dirty = true;
  save();
  api.toast(message, 'success');
}

/* =========================================================
   الإجراءات
   ========================================================= */

const ACTIONS = {
  'dc-new': (el) => openEditor(newDocument(el.dataset.type, env()), null),
  'dc-open': (el, e) => {
    if (e) e.preventDefault();
    const r = rows.find(x => x._id === el.dataset.id);
    if (r) openEditor(clone(r), r._id);
  },
  'dc-back': () => { flushSave(); UI.mode = 'list'; UI.doc = null; UI.id = null; UI.undo = []; UI.redo = []; renderList(); window.scrollTo({ top: 0 }); },
  'dc-cat': (el) => { UI.cat = el.dataset.cat || ''; renderList(); },
  'dc-clear': () => { UI.q = ''; UI.cat = ''; renderList(); },
  'dc-focus': () => {
    UI.focus = !UI.focus; writeFocus(UI.focus);
    const work = host && host.querySelector('.dc-work'); if (work) work.classList.toggle('is-focus', UI.focus);
    const b = host && host.querySelector('[data-action="dc-focus"]');
    if (b) { b.classList.toggle('on', UI.focus); b.setAttribute('aria-pressed', String(UI.focus)); b.title = UI.focus ? 'إظهار اللوحة الجانبية' : 'توسيع الورقة (إخفاء اللوحة الجانبية)'; b.innerHTML = `<i class="fas ${UI.focus ? 'fa-compress' : 'fa-expand'}"></i>`; }
    if (UI.view === 'preview') fitPreview();
  },
  'dc-view': (el) => { UI.view = el.dataset.view === 'preview' ? 'preview' : 'edit'; renderEditor(); window.scrollTo({ top: 0 }); },
  'dc-undo': () => undo(),
  'dc-redo': () => redo(),
  'dc-save': async () => { UI.dirty = true; await save(); if (!UI.dirty) api.toast(UI.local ? 'حُفظ على الجهاز وسيُرفع عند توفر الإنترنت' : 'تم الحفظ', UI.local ? 'warning' : 'success'); },
  'dc-print': (el) => { const d = docFor(el); if (d) printDocument(d); },
  'dc-word': async (el) => { const d = docFor(el); if (d) { await exportWord(d); api.toast('تم تنزيل ملف Word', 'success'); } },
  'dc-excel': async (el) => { const d = docFor(el); if (d) { await exportExcel(d); api.toast('تم تنزيل ملف Excel', 'success'); } },
  'dc-duplicate': (el) => {
    const src = docFor(el);
    if (!src) return;
    flushSave();
    const copy = payload(src);
    copy.title = copy.title ? copy.title + ' (نسخة)' : '';
    copy.date = api.today();
    openCopy(copy, 'أُنشئت نسخة جديدة — عدّل فيها ما تريد');
  },
  /** كشف الشهر التالي: الاستحقاقات بعد الزيادة تصبح الأساس، وتُصفّر الزيادة والفروق */
  'dc-next-month': (el) => {
    const src = docFor(el);
    if (!src || src.type !== 'payroll-sheet') return;
    flushSave();
    const t = tplOf(src);
    const c = computeTable(t, src, 'main');
    const copy = payload(src);
    copy.meta = { ...copy.meta, month: nextMonth((src.meta || {}).month || api.today().slice(0, 7)) };
    copy.title = ''; copy.subtitle = ''; copy.ref = '';
    copy.date = api.today();
    copy.params = { ...copy.params, raise: 0, retroMonths: 0 };
    copy.tables.main.sections.forEach((s, si) => s.rows.forEach((r, ri) => {
      const total = ((c.sections[si] || {}).rows || [])[ri];
      if (total && total.total) r.old = String(total.total);
    }));
    openCopy(copy, `أُنشئ ${titleOf(t, copy)} — الاستحقاقات بعد الزيادة صارت أساس الشهر الجديد`);
  },
  'dc-delete': async (el) => {
    const id = (el.dataset && el.dataset.id) || UI.id;
    const r = rows.find(x => x._id === id) || UI.doc;
    if (!id || !r) return;
    if (!confirm(`حذف المستند "${titleOf(tplOf(r), r)}" نهائياً؟`)) return;
    clearTimeout(saveTimer);
    await DB.officeBatch(api.me(), [{ op: 'delete', col: 'documents', id }], 'deleteDocument');
    if (UI.id === id) Object.assign(UI, { mode: 'list', doc: null, id: null, dirty: false, undo: [], redo: [] });
    renderList();
    api.toast('تم الحذف', 'success');
  },

  'dc-row-add': (el) => {
    const key = el.dataset.key, si = +el.dataset.si;
    const s = UI.doc.tables[key].sections[si];
    const at = (el.dataset.ri === '' ? s.rows.length - 1 : +el.dataset.ri) + 1;
    structural(() => s.rows.splice(at, 0, {}));
    focusRow(key, si, at);
  },
  'dc-row-del': (el) => {
    const s = secOf(el);
    const had = !isBlankRow(s.rows[+el.dataset.ri]);
    structural(() => s.rows.splice(+el.dataset.ri, 1));
    if (had) api.toast('حُذف الصف — للتراجع اضغط Ctrl+Z أو زر التراجع', 'info');
  },
  'dc-row-up': (el) => structural(() => move(secOf(el).rows, +el.dataset.ri, -1)),
  'dc-row-down': (el) => structural(() => move(secOf(el).rows, +el.dataset.ri, 1)),
  'dc-sec-add': (el) => {
    const key = el.dataset.key;
    structural((d) => d.tables[key].sections.push({ title: '', rows: [{}] }));
    const si = UI.doc.tables[key].sections.length - 1;
    const input = host.querySelector(`[data-bind="sec.${key}.${si}"]`);
    if (input) { input.focus(); input.scrollIntoView({ block: 'center' }); }
  },
  'dc-sec-del': (el) => {
    const s = secOf(el);
    if (s.rows.some(r => !isBlankRow(r)) && !confirm(`حذف "${s.title || 'هذا القسم'}" بكل صفوفه؟`)) return;
    structural((d) => d.tables[el.dataset.key].sections.splice(+el.dataset.si, 1));
  },
  'dc-sec-up': (el) => structural((d) => move(d.tables[el.dataset.key].sections, +el.dataset.si, -1)),
  'dc-sec-down': (el) => structural((d) => move(d.tables[el.dataset.key].sections, +el.dataset.si, 1)),
  'dc-col-add': (el) => structural((d) => {
    const tbl = d.tables[el.dataset.key];
    let k = tbl.columns.length + 1;
    while (tbl.columns.some(c => c.key === 'c' + k)) k++;
    tbl.columns.push({ key: 'c' + k, label: '', type: 'text' });
  }),
  'dc-col-del': (el) => {
    const tbl = UI.doc.tables[el.dataset.key];
    const col = tbl.columns[+el.dataset.ci];
    if (!col || !confirm(`حذف العمود "${col.label || ''}" وبياناته؟`)) return;
    structural(() => {
      tbl.columns.splice(+el.dataset.ci, 1);
      tbl.sections.forEach(s => s.rows.forEach(r => { delete r[col.key]; }));
    });
  },
  'dc-sig-add': () => structural((d) => d.signatures.push({ label: '', name: '', from: null })),
  'dc-sig-del': (el) => structural((d) => d.signatures.splice(+el.dataset.i, 1)),

  'dc-fill-employees': () => {
    const emps = api.employees().filter(e => e.active !== false);
    if (!emps.length) return api.toast('لا يوجد موظفون في شؤون الموظفين', 'warning');
    const existing = new Set(UI.doc.tables.main.sections.flatMap(s => s.rows).map(r => String(r.name || '').trim()));
    const add = emps.filter(e => !existing.has(String(e.name).trim()));
    if (!add.length) return api.toast('كل الموظفين موجودون في الكشف', 'info');
    structural(() => appendRows('main', add.map(e => ({ name: e.name, old: String(Math.round(((+e.baseSalary || 0) + (+e.allowances || 0)) * 100) / 100 || '') }))));
    api.toast(`أُضيف ${add.length} موظف`, 'success');
  },
  'dc-fill-board': () => {
    const board = latestBoard();
    if (!board.length) return api.toast('أنشئ "كشف أعضاء مجلس الإدارة" أولاً', 'warning');
    const existing = new Set(UI.doc.tables.attendees.sections.flatMap(s => s.rows).map(r => String(r.name || '').trim()));
    const add = board.filter(b => !existing.has(String(b.name).trim()));
    if (!add.length) return api.toast('كل الأعضاء موجودون', 'info');
    structural(() => appendRows('attendees', add.map(b => ({ name: b.name, role: b.boardRole || 'عضو' }))));
    api.toast(`أُضيف ${add.length} عضو`, 'success');
  },
  'dc-fill-attendance': () => fillAttendance(),
  'dc-fill-activities': () => fillActivities()
};
