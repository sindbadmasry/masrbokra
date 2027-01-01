/* =========================================================
   النماذج والمستندات — قسم داخل "الإدارية"
   - مكتبة النماذج (بتصنيفات وصور مصغرة)، و"نماذجي" (مستندات محفوظة كنماذج)،
     والمستندات المحفوظة (بطاقات)
   - محرر بشكل الورقة الحقيقية: حفظ تلقائي يعمل بدون إنترنت، تراجع وإعادة،
     معاينة قبل الطباعة، لصق من Excel، والتنقل بـ Enter
   - تخصيص كامل لكل مستند: أعمدة الجداول (إظهار، تسمية، عرض، ترتيب، أعمدة جديدة)،
     أقسام وحقول إضافية، العناوين والنصوص التلقائية، الألوان والاتجاه والترويسة وحجم الخط
   - طباعة / PDF وتصدير إلى Word و Excel بهوية الجمعية
   ========================================================= */
import * as DB from './data.js';
import { isCadre } from './logic.js';
import {
  TEMPLATES, CATEGORIES, THEMES, FREE_TYPES, WIDTHS, templateById, tableDefOf, newDocument, orderedColumns, columnsOf,
  paramsOf, titleOf, subtitleOf, computeTable, tableKeysOf, isFreeTable, styleOf, labelKey, autoKey, isAutoOverridden,
  optionsOf, listItems, templateFromDoc, docFromTemplate, documentModel, modelHTML, certHTML, letterheadHTML,
  doclineHTML, themeVars, fileNameOf, dayDate, shortDate, figureOf, footerLines, footerTextOf, thumbSVG, isBlankRow, ORG
} from './doctemplates.js';
import { buildDocx, buildXlsx } from './ooxml.js';
import { deliverXlsx, deliverDocx } from './xlsxpreview.js';
import { lessonSections, aggregatePerformance, issuesOverall, rankedText } from './perflogic.js';
import { count } from './reportlogic.js';
import { editorsText } from './sharedlogic.js';

let api = null;          // أدوات من office.js
let rows = [];           // المستندات المحفوظة والنماذج الخاصة (لحظياً)
const UI = {
  mode: 'list',          // list | edit
  view: 'edit',          // edit | preview (داخل المحرر)
  q: '', cat: '', sort: 'recent',
  doc: null, id: null, dirty: false, saving: false, local: false,
  undo: [], redo: [], lastBind: null, lastAt: 0,
  open: {},              // حالة صناديق اللوحة الجانبية (مفتوح / مطوي)
  cols: {},              // لوحات تخصيص الأعمدة المفتوحة (لكل جدول)
  focus: readFocus(),    // وضع التركيز: إخفاء اللوحة الجانبية لتوسيع الورقة (الشاشات الكبيرة)
  shared: null,          // نسخة مشتركة للتعديل مع المدرسين: { id, docId, rev, base, by, at }
  finishing: false
};
let sharedList = [];     // النسخ المفتوحة للتعديل (لحظياً)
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
const isTpl = (r) => !!(r && r.isTemplate);
const tplName = (r) => String((r.tpl && r.tpl.name) || '').trim() || 'نموذج بدون اسم';
const tplCat = (r) => (r.tpl && r.tpl.category) || tplOf(r).category;
const xbById = (d, id) => (d.extraBlocks || []).find(b => b.id === id) || null;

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

/** سجل من الملفات المحفوظة (للتقرير الشامل: القسم المالي الخاص) */
export const documentById = (id) => rows.find(r => r._id === id) || null;

const toDate = (ts) => (ts && ts.toDate ? ts.toDate() : null);
const sharedPayload = (d) => {
  const out = payload(d);
  delete out.sharing; delete out.sharedId; delete out.sharedEditors; delete out.updatedByName;
  return out;
};

/** النسخ المشتركة المفتوحة: تطبيق تعديلات الآخرين على المستند المفتوح، أو إغلاقه إن أنهاه المدير */
export function setSharedDocs(list) {
  sharedList = list;
  const sh = UI.shared;
  if (sh) {
    const rec = sharedList.find(r => r._id === sh.id);
    if (!rec) { if (!UI.finishing) sharedClosed(); }
    else if ((rec.rev || 0) > sh.rev && !UI.saving) {
      if (UI.dirty) save();
      else {
        Object.assign(sh, { rev: rec.rev, base: rec.content, by: rec.updatedByName, at: toDate(rec.updatedAt) });
        UI.doc = clone(rec.content);
        if (mounted() && UI.mode === 'edit') renderEditorKeepScroll();
      }
    } else if (JSON.stringify(rec.audience || null) !== JSON.stringify(sh.audience || null)) {
      // المدير غيّر من يظهر لهم المستند: تحديث الملاحظة أعلى المحرر
      sh.audience = rec.audience;
      if (mounted() && UI.mode === 'edit') { if (api.isAdmin()) renderEditorKeepScroll(); else syncBar(); }
    } else if (mounted() && UI.mode === 'edit') syncBar();
  }
  if (mounted() && UI.mode === 'list') renderList();
}

function sharedClosed() {
  const sh = UI.shared;
  if (!sh) return;
  UI.shared = null;
  UI.dirty = false;
  api.toast('أنهى المدير التعديل على هذا المستند', 'warning');
  if (api.isFinance()) { UI.id = sh.docId; if (mounted() && UI.mode === 'edit') renderEditorKeepScroll(); }
  else { leaveDocuments(); api.goHome(); }
}

/** فتح نسخة مشتركة في المحرر (المدرسون من الشاشة الرئيسية، والمدير من الملفات المحفوظة) */
function openShared(rec) {
  flushSave();
  const doc = clone(rec.content);
  Object.assign(UI, { doc, id: rec.docId, mode: 'edit', view: 'edit', dirty: false, saving: false, local: false, undo: [], redo: [], lastBind: null, open: {}, cols: {} });
  UI.shared = { id: rec._id, docId: rec.docId, rev: rec.rev || 0, base: rec.content, by: rec.updatedByName, at: toDate(rec.updatedAt), audience: rec.audience };
  renderEditor();
  window.scrollTo({ top: 0 });
}

/** يُستدعى من office.js: قسم «مستند مشترك للتعديل» */
export function mountShared(el, id) {
  host = el;
  const rec = sharedList.find(r => r._id === id);
  if (UI.shared && UI.shared.id === id && UI.doc) { renderEditor(); return; }
  if (!rec) { host.innerHTML = '<div class="dc-empty"><i class="fas fa-circle-check"></i><b>انتهى التعديل على هذا المستند</b>أنهاه المدير وحُفظت النسخة النهائية.</div>'; return; }
  openShared(rec);
}

/** المدير: تثبيت المستند على الشاشة الرئيسية للمدرسين */
async function pinDocument() {
  if (!api.isAdmin() || !UI.doc || UI.shared) return;
  if (isTpl(UI.doc)) return api.toast('هذا نموذج من «نماذجي». أنشئ منه مستنداً ثم ثبّته للمدرسين.', 'warning');
  const audience = await api.chooseAudience({
    title: 'تثبيت للمدرسين',
    note: `يظهر «${titleOf(tplOf(UI.doc), UI.doc)}» في الشاشة الرئيسية للمدرسين الذين تختارهم ليعدّلوه. يبقى في «الملفات المحفوظة»، وتُحفظ فيه كل تعديلاتهم عند «إنهاء التعديل».`
  });
  if (!audience) return;
  UI.dirty = true;
  await save();
  if (UI.dirty || !UI.id) return api.toast('تعذر حفظ المستند قبل تثبيته', 'error');
  const t = tplOf(UI.doc);
  const content = sharedPayload(UI.doc);
  try {
    const res = await DB.pinShared(api.me(), { kind: 'document', title: titleOf(t, UI.doc), subtitle: t.name, content, docId: UI.id, audience });
    UI.shared = { id: res.id, docId: res.docId, rev: 1, base: content, by: api.me().name, at: new Date(), audience };
    renderEditorKeepScroll();
    api.toast(res.result === 'local' ? 'ثُبّت المستند على الجهاز ويظهر للمدرسين عند الاتصال' : 'ثُبّت المستند على الشاشة الرئيسية للمدرسين', 'success');
  } catch (e) { api.toast('تعذر التثبيت: ' + (e.message || e), 'error'); }
}

/** المدير: تغيير المدرسين الذين يظهر لهم المستند المثبت */
async function changeDocAudience() {
  const sh = UI.shared;
  if (!sh || !api.isAdmin()) return;
  const rec = sharedList.find(r => r._id === sh.id) || {};
  const audience = await api.chooseAudience({ title: 'المدرسون الذين يظهر لهم المستند', note: 'المستند مثبت للتعديل. اختر من يظهر في شاشته الرئيسية.', current: rec.audience, confirm: 'حفظ' });
  if (!audience) return;
  try {
    const res = await DB.setSharedAudience(sh.id, audience);
    if (mounted() && UI.mode === 'edit') renderEditorKeepScroll();
    api.toast(res === 'local' ? 'حُفظ الاختيار على الجهاز ويُطبّق عند الاتصال' : `يظهر المستند الآن لـ: ${api.audienceText(audience)}`, 'success');
  } catch (e) { api.toast('تعذر الحفظ: ' + (e.code ? DB.translateError(e) : (e.message || e)), 'error'); }
}

/** المدير: إنهاء التعديل وحفظ النسخة بكل التعديلات في الملفات المحفوظة */
async function finishDocument() {
  const sh = UI.shared;
  if (!sh || !api.isAdmin()) return;
  if (!confirm('إنهاء التعديل؟\nتُحفظ النسخة بكل تعديلات المدرسين في «الملفات المحفوظة» وتختفي من شاشاتهم.')) return;
  if (UI.dirty) await save();
  if (UI.dirty) return api.toast('تعذر حفظ آخر التعديلات. تحقق من الاتصال ثم أعد المحاولة.', 'warning');
  UI.finishing = true;
  try {
    const res = await DB.finishShared(api.me(), sh.id, (content) => clone(content));
    UI.shared = null;
    UI.doc = Object.assign(clone(res.content), { sharing: 'closed', sharedEditors: res.editors });
    UI.id = res.docId;
    renderEditorKeepScroll();
    api.toast(`انتهى التعديل وحُفظت النسخة النهائية${res.editors.length ? ` — عدّلها: ${editorsText(res.editors)}` : ''}`, 'success');
  } catch (e) {
    const m = String((e && e.message) || e);
    api.toast(m === 'offline' ? 'إنهاء التعديل يحتاج اتصالاً بالإنترنت' : 'تعذر إنهاء التعديل: ' + (e.code ? DB.translateError(e) : m), 'error');
  } finally { UI.finishing = false; }
}

/** حفظ تعديل على النسخة المشتركة مع دمجه بتعديلات الآخرين */
async function saveSharedDoc() {
  const sh = UI.shared;
  const local = sharedPayload(UI.doc);
  UI.dirty = false; UI.saving = true; syncBar();
  try {
    const res = await DB.saveShared(api.me(), sh.id, sh.base, local);
    if (UI.shared !== sh) return;
    Object.assign(sh, { rev: res.rev, base: res.content, by: api.me().name, at: new Date() });
    UI.local = false;
    // تعديلات الآخرين المدمجة تظهر فوراً (إن لم يبدأ المستخدم تعديلاً جديداً أثناء الحفظ)
    if (!UI.dirty && JSON.stringify(res.content) !== JSON.stringify(local)) {
      UI.doc = clone(res.content);
      renderEditorKeepScroll();
    }
  } catch (e) {
    if (UI.shared !== sh) return;
    const m = String((e && e.message) || e);
    if (m === 'closed') { sharedClosed(); return; }
    UI.dirty = true;
    if (m !== 'offline') api.toast('تعذر الحفظ: ' + (e.code ? DB.translateError(e) : m), 'error');
  } finally {
    UI.saving = false; syncBar();
  }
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
export function leaveDocuments() { flushSave(); UI.mode = 'list'; UI.doc = null; UI.id = null; UI.undo = []; UI.redo = []; UI.shared = null; }

/* =========================================================
   المكتبة: النماذج، نماذجي، والمستندات المحفوظة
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
  return [titleOf(t, r), subtitleOf(t, r), t.name, r.ref, r.updatedByName, r.createdByName, r.fromTemplateName].filter(Boolean).join(' ');
}
const tplSearchText = (r) => [tplName(r), r.tpl && r.tpl.desc, tplOf(r).name].filter(Boolean).join(' ');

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
  const docs = valid.filter(r => !isTpl(r));
  const mine = valid.filter(isTpl);
  if (UI.cat === 'mine' && !mine.length) UI.cat = '';
  const catOf = (r) => tplOf(r).category;
  const counts = { '': docs.length, mine: mine.length };
  const typeCounts = {};
  const fromCounts = {};
  docs.forEach(r => {
    counts[catOf(r)] = (counts[catOf(r)] || 0) + 1;
    typeCounts[r.type] = (typeCounts[r.type] || 0) + 1;
    if (r.fromTemplate) fromCounts[r.fromTemplate] = (fromCounts[r.fromTemplate] || 0) + 1;
  });
  const q = norm(UI.q);
  const inCat = (cat) => !UI.cat || UI.cat === cat;
  const list = docs
    .filter(r => UI.cat === 'mine' ? !!r.fromTemplate : inCat(catOf(r)))
    .filter(r => !q || norm(searchText(r)).includes(q))
    .sort(SORTS[UI.sort] || SORTS.recent);
  const myList = mine
    .filter(r => (UI.cat === 'mine' || inCat(tplCat(r))) && (!q || norm(tplSearchText(r)).includes(q)))
    .sort((a, b) => tplName(a).localeCompare(tplName(b), 'ar'));
  const reports = UI.cat ? [] : rows.filter(r => r.type === 'smart-report' && (!q || norm(`${r.title} ${r.subtitle}`).includes(q))).sort(SORTS.recent);
  const tpls = UI.cat === 'mine' ? [] : TEMPLATES.filter(t => inCat(t.category) && (!q || norm(`${t.name} ${t.desc}`).includes(q)));
  const month = api.today().slice(0, 7);
  const monthCount = docs.filter(r => { const d = new Date(updatedMillis(r)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` === month; }).length;
  const sortOpt = (v, l) => `<option value="${v}" ${UI.sort === v ? 'selected' : ''}>${l}</option>`;
  const cats = [{ id: '', name: 'الكل', icon: 'fa-border-all' }, ...(mine.length ? [{ id: 'mine', name: 'نماذجي', icon: 'fa-bookmark' }] : []), ...CATEGORIES];
  // بدون بحث أو تصنيف: النماذج مجمّعة حسب التصنيف
  const grouped = !UI.cat && !q;
  const gallery = grouped
    ? CATEGORIES.map(c => {
      const g = tpls.filter(t => t.category === c.id);
      return g.length ? `<div class="dc-group"><h5 class="dc-group-title"><i class="fas ${c.icon}"></i> ${esc(c.name)} <em>${g.length}</em></h5>
        <div class="dc-gallery">${g.map(t => tplCard(t, typeCounts[t.id])).join('')}</div></div>` : '';
    }).join('')
    : (tpls.length ? `<div class="dc-gallery">${tpls.map(t => tplCard(t, typeCounts[t.id])).join('')}</div>` : '');
  host.innerHTML = `
    <div class="dc-lib">
      <div class="dc-hero">
        <img src="images/doc-logo.png" alt="" class="dc-hero-logo" onerror="this.remove()">
        <div class="dc-hero-text">
          <h4>مكتبة النماذج والمستندات</h4>
          <p>نماذج جاهزة بهوية الجمعية تعدّلها كأنك تكتب على الورقة نفسها: أضف أو أخفِ أعمدة وأقساماً، وغيّر العناوين والألوان والاتجاه، ثم اطبع أو صدّر إلى Word و Excel. احفظ أي مستند «نموذجاً» لتعيد استخدامه — وكل شيء يُحفظ تلقائياً ويعمل بدون إنترنت.</p>
        </div>
        <div class="dc-hero-stats">
          <div><b>${docs.length}</b><span>مستند محفوظ</span></div>
          <div><b>${monthCount}</b><span>عُدِّل هذا الشهر</span></div>
          <div><b>${TEMPLATES.length + mine.length}</b><span>نموذج متاح</span></div>
        </div>
      </div>
      <div class="dc-nav">
        <div class="dc-cats" role="tablist" aria-label="تصنيفات النماذج">
          ${cats.map(c => `
            <button class="dc-cat ${UI.cat === c.id ? 'active' : ''}" role="tab" aria-selected="${UI.cat === c.id}" data-action="dc-cat" data-cat="${c.id}">
              <i class="fas ${c.icon}"></i> ${esc(c.name)}${counts[c.id] ? ` <em>${counts[c.id]}</em>` : ''}</button>`).join('')}
        </div>
        <label class="dc-search"><i class="fas fa-magnifying-glass"></i><input type="search" placeholder="ابحث في النماذج والمستندات..." data-dc-filter="q" value="${esc(UI.q)}" aria-label="بحث في النماذج والمستندات"></label>
      </div>
      ${myList.length ? `<section>
        <h4 class="dc-sec-title"><i class="fas fa-bookmark"></i> نماذجي <em>${myList.length}</em><small>مستندات حفظتها كنماذج — اضغط لإنشاء مستند منها</small></h4>
        <div class="dc-mytpls">${myList.map(r => myTplCard(r, fromCounts[r._id])).join('')}</div>
      </section>` : ''}
      ${UI.cat === 'mine' ? '' : `<section>
        <h4 class="dc-sec-title"><i class="fas fa-circle-plus"></i> إنشاء مستند جديد${q ? ` <em>${tpls.length}</em>` : ''}</h4>
        ${gallery || '<p class="dc-noresult"><i class="fas fa-magnifying-glass"></i> لا توجد نماذج مطابقة للبحث</p>'}
      </section>`}
      <section>
        <div class="dc-docs-head">
          <h4 class="dc-sec-title"><i class="fas fa-folder-open"></i> ${UI.cat === 'mine' ? 'مستندات أُنشئت من نماذجي' : 'المستندات المحفوظة'} <em>${list.length}</em></h4>
          <div class="dc-filters">
            <select class="input-field" data-dc-filter="sort" aria-label="ترتيب المستندات">${sortOpt('recent', 'الأحدث تعديلاً')}${sortOpt('old', 'الأقدم')}${sortOpt('title', 'بالعنوان')}${sortOpt('type', 'بالنوع')}</select>
          </div>
        </div>
        ${list.length ? `<div class="dc-cards">${list.map(docCard).join('')}</div>` : emptyHTML(docs.length)}
      </section>
      ${reports.length ? `<section>
        <h4 class="dc-sec-title"><i class="fas fa-file-contract"></i> التقارير الشاملة المحفوظة <em>${reports.length}</em><small>نسخ ثُبّتت للمدرسين — افتحها للطباعة أو التصدير إلى Word</small></h4>
        <div class="dc-cards">${reports.map(reportCard).join('')}</div>
      </section>` : ''}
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

/** بطاقة نموذج خاص (من نماذجي) */
function myTplCard(r, used) {
  const t = tplOf(r);
  const st = styleOf(t, r);
  const th = THEMES[st.theme];
  return `<article class="dc-mytpl" style="--c:${t.color}">
    <button class="dc-mytpl-main" data-action="dc-from-tpl" data-id="${esc(r._id)}" aria-label="إنشاء مستند من نموذج ${esc(tplName(r))}">
      <span class="dc-mytpl-icon" style="--t:#${th.primary}"><i class="fas ${t.icon}"></i></span>
      <span class="dc-mytpl-text"><b>${esc(tplName(r))}</b><small>${esc((r.tpl && r.tpl.desc) || 'مبني على: ' + t.name)}</small></span>
      <span class="dc-tpl-go">إنشاء <i class="fas fa-arrow-left"></i></span>
    </button>
    <div class="dc-mytpl-foot">
      <span class="dc-chip"><i class="fas ${t.icon}"></i> ${esc(t.name)}</span>
      ${used ? `<span class="dc-chip">${used} مستند</span>` : ''}
      <span class="dc-card-actions">
        ${iconBtn('dc-open', 'fa-pen-ruler', 'تعديل النموذج', r._id)}
        ${iconBtn('dc-print', 'fa-print', 'طباعة النموذج فارغاً', r._id)}
        ${iconBtn('dc-duplicate', 'fa-copy', 'نسخة من النموذج', r._id)}
        ${iconBtn('dc-delete', 'fa-trash-can', 'حذف النموذج', r._id, 'danger')}
      </span>
    </div>
  </article>`;
}

function docCard(r) {
  const t = tplOf(r);
  const fig = figureOf(r);
  const sub = subtitleOf(t, r);
  const when = new Date(updatedMillis(r));
  return `<article class="dc-card" style="--c:${t.color}">
    <div class="dc-card-top">
      <span class="dc-card-type"><i class="fas ${t.icon}"></i> ${esc(r.fromTemplateName || t.name)}</span>
      <span class="dc-card-date" title="${esc(when.toLocaleString('ar-EG-u-nu-latn'))}">${esc(relTime(when))}</span>
    </div>
    <a href="#" class="dc-card-title" data-action="dc-open" data-id="${esc(r._id)}">${esc(titleOf(t, r))}</a>
    ${sharedBadge(r)}
    ${sub ? `<div class="dc-card-sub">${esc(sub)}</div>` : ''}
    ${fig ? `<div class="dc-card-fig"><span>${esc(fig.label)}</span><b>${esc(fig.value)}</b></div>` : ''}
    <div class="dc-card-foot">
      <span class="dc-card-by" title="آخر تعديل"><i class="fas fa-user-pen"></i> ${esc(r.updatedByName || r.createdByName || '—')}</span>
      <span class="dc-card-actions">
        ${iconBtn('dc-open', 'fa-pen', 'فتح وتعديل', r._id)}
        ${iconBtn('dc-print', 'fa-print', 'طباعة / PDF', r._id)}
        ${iconBtn('dc-word', 'fa-file-word', 'تصدير Word', r._id, 'word')}
        ${iconBtn('dc-excel', 'fa-file-excel', 'تصدير Excel', r._id, 'excel')}
        ${iconBtn('dc-excel', 'fa-eye', 'معاينة Excel', r._id, '').replace('data-action', 'data-preview data-action')}
        ${iconBtn('dc-word', 'fa-paper-plane', 'إرسال', r._id, '').replace('data-action', 'data-send data-action')}
        <details class="dc-more dc-card-more">
          <summary class="dc-iconbtn" title="المزيد" aria-label="المزيد"><i class="fas fa-ellipsis-vertical"></i></summary>
          <div class="dc-menu">
            ${r.type === 'payroll-sheet' ? `<button data-action="dc-next-month" data-id="${esc(r._id)}"><i class="fas fa-calendar-plus"></i> كشف الشهر التالي</button>` : ''}
            <button data-action="dc-duplicate" data-id="${esc(r._id)}"><i class="fas fa-copy"></i> نسخة جديدة</button>
            <button data-action="dc-save-tpl" data-id="${esc(r._id)}"><i class="fas fa-bookmark"></i> حفظ كنموذج</button>
            <button data-action="dc-delete" data-id="${esc(r._id)}" class="danger"><i class="fas fa-trash-can"></i> حذف</button>
          </div>
        </details>
      </span>
    </div>
  </article>`;
}

function sharedBadge(r) {
  if (r.sharing === 'open' && sharedList.some(x => x._id === r.sharedId)) return '<span class="dc-shared-badge"><i class="fas fa-users"></i> مثبّت للمدرسين — قيد التعديل</span>';
  if (r.sharedEditors && r.sharedEditors.length) return `<span class="dc-shared-badge done"><i class="fas fa-user-pen"></i> عدّله: ${esc(editorsText(r.sharedEditors))}</span>`;
  return '';
}

/** بطاقة تقرير شامل محفوظ */
function reportCard(r) {
  const when = new Date(updatedMillis(r));
  return `<article class="dc-card" style="--c:#0f4a96">
    <div class="dc-card-top">
      <span class="dc-card-type"><i class="fas ${r.reportType === 'program' ? 'fa-layer-group' : 'fa-file-contract'}"></i> ${r.reportType === 'program' ? 'تقرير برنامج' : 'التقرير الشامل'}</span>
      <span class="dc-card-date">${esc(relTime(when))}</span>
    </div>
    <a href="#" class="dc-card-title" data-action="dc-open" data-id="${esc(r._id)}">${esc(r.title || 'التقرير الشامل')}</a>
    ${r.subtitle ? `<div class="dc-card-sub">${esc(r.subtitle)}</div>` : ''}
    ${sharedBadge(r)}
    <div class="dc-card-foot">
      <span class="dc-card-by" title="آخر تعديل"><i class="fas fa-user-pen"></i> ${esc(r.updatedByName || r.createdByName || '—')}</span>
      <span class="dc-card-actions">
        ${iconBtn('dc-open', 'fa-eye', 'فتح (طباعة و Word)', r._id)}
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
  const b = rows.filter(r => r.type === 'board-list' && !isTpl(r)).sort(SORTS.recent)[0];
  if (!b) return [];
  return ((b.tables.main || {}).sections || []).flatMap(s => s.rows || []).filter(r => r.name);
}

function openEditor(doc, id) {
  flushSave();
  Object.assign(UI, { doc, id, mode: 'edit', view: 'edit', dirty: false, saving: false, local: false, undo: [], redo: [], lastBind: null, open: {}, cols: {} });
  renderEditor();
  window.scrollTo({ top: 0 });
}

function statusHTML() {
  if (UI.shared && UI.dirty && !navigator.onLine) return '<i class="fas fa-wifi"></i> غير متصل — يُحفظ عند عودة الإنترنت';
  if (UI.saving) return '<i class="fas fa-circle-notch fa-spin"></i> جارٍ الحفظ...';
  if (UI.shared && !UI.dirty) return `<i class="fas fa-users"></i> نسخة مشتركة — محفوظة${UI.shared.by ? ` · آخر حفظ: ${esc(UI.shared.by)}` : ''}`;
  if (UI.dirty) return '<i class="fas fa-pen"></i> تعديلات غير محفوظة';
  if (UI.id && UI.local) return '<i class="fas fa-cloud-arrow-up"></i> محفوظ على الجهاز (يُرفع عند الاتصال)';
  if (UI.id) return '<i class="fas fa-circle-check"></i> محفوظ';
  return '<i class="far fa-file"></i> مستند جديد — يُحفظ تلقائياً';
}

const barTitle = (t, d) => isTpl(d) ? `نموذج: ${tplName(d)}` : titleOf(t, d);

function renderEditor() {
  if (!mounted()) return;
  const d = UI.doc;
  const t = tplOf(d);
  host.innerHTML = `
    <div class="dc-editor">
      ${barHTML(t, d)}
      ${UI.shared ? `<div class="dc-tplbar shared"><i class="fas fa-users"></i><div><b>نسخة مشتركة للتعديل</b><span>${api.isAdmin()
    ? `مثبتة على الشاشة الرئيسية لـ: ${esc(api.audienceText((sharedList.find(r => r._id === UI.shared.id) || {}).audience))}. تُدمج تعديلات الجميع تلقائياً، واضغط «إنهاء التعديل» لحفظ النسخة النهائية.`
    : 'ثبّتها المدير لتعدّلها. تُحفظ تعديلاتك تلقائياً وتُدمج مع تعديلات زملائك.'}</span></div>${api.isAdmin() ? '<button class="dc-btn" data-action="dc-audience" title="اختيار المدرسين الذين يظهر لهم المستند"><i class="fas fa-user-check"></i><span>المدرسون</span></button>' : ''}</div>` : ''}
      ${isTpl(d) ? `<div class="dc-tplbar"><i class="fas fa-bookmark"></i><div><b>أنت تعدّل نموذجاً من «نماذجي»</b><span>ما تكتبه وتخصصه هنا يظهر في كل مستند جديد يُنشأ منه، ولا تتأثر المستندات السابقة.</span></div><button class="dc-btn primary" data-action="dc-tpl-use"><i class="fas fa-file-circle-plus"></i><span>إنشاء مستند منه</span></button></div>` : ''}
      <div class="dc-work${UI.view === 'preview' ? ' is-preview' : ''}${UI.focus ? ' is-focus' : ''}">
        <aside class="dc-side" aria-label="خصائص المستند">${sideHTML(t, d)}</aside>
        <div class="dc-stage">${UI.view === 'preview' ? previewHTML(d) : paperHTML(t, d)}</div>
      </div>
    </div>`;
  if (UI.view === 'preview') fitPreview(); else autoGrowAll();
}

function barHTML(t, d) {
  const seg = (v, icon, label) => `<button class="${UI.view === v ? 'active' : ''}" data-action="dc-view" data-view="${v}" aria-pressed="${UI.view === v}" title="${label}"><i class="fas ${icon}"></i><span>${label}</span></button>`;
  const tpl = isTpl(d);
  return `<div class="dc-bar">
    <div class="dc-bar-start">
      <button class="dc-ib" data-action="dc-back" title="رجوع إلى المستندات" aria-label="رجوع إلى المستندات"><i class="fas fa-arrow-right"></i></button>
      <span class="dc-bar-icon" style="--c:${t.color}"><i class="fas ${tpl ? 'fa-bookmark' : t.icon}"></i></span>
      <div class="dc-bar-title"><b id="dc-bar-title">${esc(barTitle(t, d))}</b><span class="dc-status" id="dc-status" role="status">${statusHTML()}</span></div>
    </div>
    <div class="dc-bar-tools">
      <div class="dc-seg" role="group" aria-label="طريقة العرض">${seg('edit', 'fa-pen', 'تحرير')}${seg('preview', 'fa-eye', 'معاينة')}</div>
      <button class="dc-ib dc-focus-btn${UI.focus ? ' on' : ''}" data-action="dc-focus" aria-pressed="${UI.focus}" title="${UI.focus ? 'إظهار اللوحة الجانبية' : 'توسيع الورقة (إخفاء اللوحة الجانبية)'}" aria-label="توسيع الورقة"><i class="fas ${UI.focus ? 'fa-compress' : 'fa-expand'}"></i></button>
      <button class="dc-ib" data-action="dc-undo" title="تراجع (Ctrl+Z)" aria-label="تراجع" ${UI.undo.length ? '' : 'disabled'}><i class="fas fa-rotate-right"></i></button>
      <button class="dc-ib" data-action="dc-redo" title="إعادة (Ctrl+Y)" aria-label="إعادة" ${UI.redo.length ? '' : 'disabled'}><i class="fas fa-rotate-left"></i></button>
      <button class="dc-btn primary" data-action="dc-save" title="حفظ (Ctrl+S)"><i class="fas fa-floppy-disk"></i><span>حفظ</span></button>
      ${api.isAdmin() && !tpl ? (UI.shared
    ? '<button class="dc-btn share on" data-action="dc-share" title="حفظ النسخة بكل تعديلات المدرسين في الملفات المحفوظة وإنهاء التعديل"><i class="fas fa-flag-checkered"></i><span>إنهاء التعديل</span></button>'
    : '<button class="dc-btn share" data-action="dc-share" title="تثبيت المستند على الشاشة الرئيسية للمدرسين لتعديله"><i class="fas fa-thumbtack"></i><span>تثبيت للمدرسين</span></button>') : ''}
      <button class="dc-btn" data-action="dc-print" title="طباعة أو حفظ PDF (Ctrl+P)"><i class="fas fa-print"></i><span>طباعة</span></button>
      <button class="dc-btn word" data-action="dc-word" title="تصدير إلى Word"><i class="fas fa-file-word"></i><span>Word</span></button>
      <button class="dc-btn excel" data-action="dc-excel" title="تصدير إلى Excel"><i class="fas fa-file-excel"></i><span>Excel</span></button>
      <button class="dc-btn" data-action="dc-excel" data-preview title="معاينة ملف Excel"><i class="fas fa-eye"></i><span>معاينة Excel</span></button>
      <button class="dc-btn" data-action="dc-word" data-send title="إرسال المستند"><i class="fas fa-paper-plane"></i><span>إرسال</span></button>
      <details class="dc-more" ${UI.shared ? 'hidden' : ''}>
        <summary class="dc-ib" title="المزيد" aria-label="المزيد"><i class="fas fa-ellipsis-vertical"></i></summary>
        <div class="dc-menu">
          ${d.type === 'payroll-sheet' && !tpl ? '<button data-action="dc-next-month"><i class="fas fa-calendar-plus"></i> كشف الشهر التالي</button>' : ''}
          ${tpl ? '<button data-action="dc-tpl-use"><i class="fas fa-file-circle-plus"></i> إنشاء مستند من النموذج</button>'
    : '<button data-action="dc-save-tpl"><i class="fas fa-bookmark"></i> حفظ كنموذج لإعادة الاستخدام</button>'}
          <button data-action="dc-duplicate"><i class="fas fa-copy"></i> ${tpl ? 'نسخة من النموذج' : 'نسخة من المستند'}</button>
          <button data-action="dc-delete" class="danger" ${UI.id ? '' : 'hidden'}><i class="fas fa-trash-can"></i> ${tpl ? 'حذف النموذج' : 'حذف المستند'}</button>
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
  if (isTpl(d)) {
    const tp = d.tpl || {};
    out.push(box('tpl', 'fa-bookmark', 'بيانات النموذج', `
      <div class="dc-fields">
        <label class="wide"><span>اسم النموذج</span><input class="input-field" data-bind="tpl.name" value="${esc(tp.name || '')}" placeholder="مثال: كشف حضور ورشة الحاسب"></label>
        <label class="wide"><span>وصف قصير <small>(يظهر في بطاقة النموذج)</small></span><input class="input-field" data-bind="tpl.desc" value="${esc(tp.desc || '')}"></label>
        <label class="wide"><span>التصنيف</span><select class="input-field" data-bind="tpl.category">${CATEGORIES.map(c => `<option value="${c.id}" ${tplCat(d) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      </div>`, true));
  }
  out.push(box('data', 'fa-file-pen', 'بيانات المستند', `
    <div class="dc-fields">
      ${(t.meta || []).map(f => metaFieldHTML(f, d.meta[f.key])).join('')}
      <label><span>تاريخ المستند</span><input class="input-field" type="date" data-bind="date" value="${esc(d.date || '')}"></label>
      <label><span>الرقم / الإشارة <small>(اختياري)</small></span><input class="input-field" data-bind="ref" value="${esc(d.ref || '')}" placeholder="مثال: 15 / 2026"></label>
    </div>
    ${t.certificate ? '' : extraMetaHTML(d)}
    <p class="dc-hint"><i class="fas fa-circle-info"></i> العنوان والفقرات الثابتة تُكتب تلقائياً من هذه البيانات.</p>`, !UI.id && !isTpl(d)));
  out.push(box('style', 'fa-palette', 'شكل المستند', styleBoxHTML(t, d), false));
  if (t.params && t.params.length) {
    out.push(box('params', 'fa-sliders', 'إعدادات الحساب', `
      <div class="dc-fields">${t.params.map(x => `<label><span>${esc(x.label)}</span><input type="number" step="any" class="input-field" data-bind="params.${x.key}" value="${esc(p[x.key])}"></label>`).join('')}</div>
      <p class="dc-hint"><i class="fas fa-circle-info"></i> تُطبَّق على كل صفوف الجدول، وتُكتب كمعادلات حقيقية في ملف Excel.</p>`, false));
  }
  const tools = toolsHTML(t);
  if (tools) out.push(box('tools', 'fa-wand-magic-sparkles', 'تعبئة تلقائية', tools, false));
  out.push(box('summary', 'fa-chart-pie', 'ملخص المستند', `<div data-summary>${summaryHTML(t, d)}</div>`, false));
  out.push(box('info', 'fa-circle-info', 'معلومات واختصارات', `<div data-info>${infoHTML()}</div>
    <ul class="dc-keys"><li><kbd>Ctrl</kbd>+<kbd>S</kbd> حفظ</li><li><kbd>Ctrl</kbd>+<kbd>Z</kbd> تراجع</li><li><kbd>Ctrl</kbd>+<kbd>P</kbd> طباعة</li><li><kbd>Enter</kbd> الخلية التالية لأسفل، أو بند جديد في القوائم</li><li>الصق خلايا من Excel مباشرة في الجدول</li></ul>`, false));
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

/** حقول بيانات يضيفها المستخدم (تظهر كسطر بيانات أعلى المستند) */
function extraMetaHTML(d) {
  const list = d.extraMeta || [];
  return `<div class="dc-xmeta">
    ${list.length ? '<div class="dc-xmeta-title">حقول إضافية <small>(تظهر أعلى المستند)</small></div>' : ''}
    ${list.map((x, i) => `<div class="dc-xmeta-row">
      <input class="input-field" data-bind="xm.${i}.label" value="${esc(x.label || '')}" placeholder="اسم الحقل" aria-label="اسم الحقل الإضافي ${i + 1}">
      <input class="input-field" data-bind="xm.${i}.value" value="${esc(x.value || '')}" placeholder="القيمة" aria-label="قيمة الحقل الإضافي ${i + 1}">
      <button class="dc-tool danger" data-action="dc-xm-del" data-i="${i}" title="حذف الحقل" aria-label="حذف الحقل"><i class="fas fa-xmark"></i></button>
    </div>`).join('')}
    <button class="dc-link" data-action="dc-xm-add"><i class="fas fa-plus"></i> إضافة حقل بيانات</button>
  </div>`;
}

function styleBoxHTML(t, d) {
  const st = styleOf(t, d);
  const seg = (k, v, label, icon) => `<button class="${st[k] === v ? 'active' : ''}" data-action="dc-style" data-k="${k}" data-v="${v}" aria-pressed="${st[k] === v}">${icon ? `<i class="fas ${icon}"></i>` : ''}<span>${label}</span></button>`;
  return `
    <div class="dc-stylerow"><span>اتجاه الصفحة</span><div class="dc-seg" role="group" aria-label="اتجاه الصفحة">${seg('orientation', 'portrait', 'رأسي', 'fa-file')}${seg('orientation', 'landscape', 'أفقي', 'fa-file fa-rotate-270')}</div></div>
    <div class="dc-stylerow"><span>الألوان</span><div class="dc-swatches" role="group" aria-label="ألوان المستند">${Object.entries(THEMES).map(([k, th]) => `<button class="dc-swatch${st.theme === k ? ' active' : ''}" style="--sw:#${th.primary};--sw2:#${th.accent}" data-action="dc-style" data-k="theme" data-v="${k}" title="${esc(th.name)}" aria-label="${esc(th.name)}" aria-pressed="${st.theme === k}"></button>`).join('')}</div></div>
    <div class="dc-stylerow"><span>حجم الخط</span><div class="dc-seg" role="group" aria-label="حجم الخط">${seg('font', 'sm', 'صغير')}${seg('font', 'md', 'متوسط')}${seg('font', 'lg', 'كبير')}</div></div>
    <label class="dc-check-line"><input type="checkbox" data-dc-style="letterhead" ${st.letterhead ? 'checked' : ''}><span>ترويسة الجمعية أعلى المستند <small>ألغِها للطباعة على ورق مطبوع الترويسة</small></span></label>
    <p class="dc-hint"><i class="fas fa-table-columns"></i> لإخفاء أعمدة أو إضافتها أو تغيير أسمائها وعرضها اضغط «تخصيص الأعمدة» فوق أي جدول، ولإضافة فقرة أو جدول أو قائمة استخدم «إضافة إلى المستند» أسفل الورقة.</p>`;
}

function toolsHTML(t) {
  const tool = (action, icon, title, desc) => `<button class="dc-toolcard" data-action="${action}"><i class="fas ${icon}"></i><span><b>${title}</b><small>${desc}</small></span></button>`;
  const list = [];
  if (t.id === 'payroll-sheet') list.push(tool('dc-fill-employees', 'fa-users', 'إضافة الموظفين', 'من شؤون الموظفين: الاسم وإجمالي الاستحقاقات'));
  if (t.id === 'minutes') list.push(tool('dc-fill-board', 'fa-user-tie', 'إضافة أعضاء المجلس', 'من آخر كشف أعضاء محفوظ'));
  if (t.id === 'program-report') {
    list.push(tool('dc-fill-performance', 'fa-clipboard-check', 'الدروس من الأداء اليومي', 'كل درس بتاريخه وفترته وعدد الأولاد والإنجازات والأساليب، مقسمة حسب الوحدة'));
    list.push(tool('dc-fill-attendance', 'fa-user-check', 'أيام النشاط من الحضور', 'تاريخ كل يوم والفترة وعدد الأولاد'));
  }
  if (t.id === 'activities-report') list.push(tool('dc-fill-activities', 'fa-chart-line', 'تجميع الأنشطة من الحضور والأداء', 'أيام التنفيذ والمستفيدون والمسؤولون، والأنشطة والإنجازات والمعوقات المسجلة في الأداء اليومي'));
  if (['certificate', 'attendance-sheet', 'aid-distribution'].includes(t.id)) list.push(tool('dc-fill-students', 'fa-children', 'إضافة أسماء الطلاب', 'من بيانات الطلاب: كل الطلاب أو فترة واحدة'));
  if (t.id === 'student-registration') list.push(tool('dc-fill-student', 'fa-id-card', 'بيانات طالب مسجل', 'اختر طالباً لتعبئة الاستمارة من بياناته'));
  if (['experience-certificate', 'custody-receipt'].includes(t.id)) list.push(tool('dc-fill-employee', 'fa-id-badge', 'بيانات موظف', 'الاسم والوظيفة وتاريخ التعيين من شؤون الموظفين'));
  return list.join('');
}

function summaryHTML(t, d) {
  const fig = figureOf(d);
  const words = footerLines(d).map(l => l.split(' — ').slice(1).join(' — ') || l);
  const keys = tableKeysOf(t, d);
  const n = keys.reduce((s, k) => s + ((d.tables[k] || {}).sections || []).reduce((a, x) => a + (x.rows || []).filter(r => !isBlankRow(r)).length, 0), 0);
  const st = styleOf(t, d);
  return `${fig ? `<div class="dc-fig"><span>${esc(fig.label)}</span><b>${esc(fig.value)}</b></div>` : ''}
    ${words.length ? `<div class="dc-words">${words.map(esc).join('<br>')}</div>` : ''}
    <div class="dc-facts">${keys.length ? `<span><i class="fas fa-list-ol"></i> ${n} صف مكتوب</span>` : ''}<span><i class="far fa-file"></i> ${st.orientation === 'portrait' ? 'A4 رأسي' : 'A4 أفقي'}</span>${d.fromTemplateName ? `<span><i class="fas fa-bookmark"></i> من نموذج: ${esc(d.fromTemplateName)}</span>` : ''}</div>`;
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
  const st = styleOf(t, d);
  const lines = footerLines(d);
  const head = t.certificate ? ''
    : st.letterhead ? letterheadHTML({ header: ORG })
      : `<div class="dc-nohead"><span><i class="fas fa-eye-slash"></i> الترويسة مخفية — تُترك مساحة فارغة أعلى الصفحة لورق الجمعية المطبوع</span><button class="dc-link" data-action="dc-style" data-k="letterhead" data-v="1">إظهار الترويسة</button></div>`;
  return `<div class="dc-paper ${st.orientation}" style="${themeVars(st.theme)}">
    ${head}
    <div data-docline>${t.certificate ? '' : doclineHTML({ ref: d.ref, date: shortDate(d.date || '') })}</div>
    ${t.hideTitle ? '' : `
      <input class="dc-title" data-bind="title" value="${esc(d.title)}" placeholder="${esc(t.autoTitle(d))}" aria-label="عنوان المستند" title="يُكتب العنوان تلقائياً من بيانات المستند — اكتب هنا لتغييره">
      <input class="dc-subtitle" data-bind="subtitle" value="${esc(d.subtitle)}" placeholder="${esc((t.autoSubtitle && t.autoSubtitle(d)) || 'عنوان فرعي (اختياري)')}" aria-label="العنوان الفرعي">`}
    <div data-extrameta>${extraMetaLineHTML(d)}</div>
    ${t.certificate ? certPreviewHTML(d) : ''}
    ${t.layout.map((item, i) => blockHTML(t, d, item, i)).join('')}
    <div data-footlines>${lines.map(l => `<p class="dc-foot">${esc(l)}</p>`).join('')}</div>
    ${(d.extraBlocks || []).map((xb, i, all) => xbHTML(t, d, xb, i, all.length)).join('')}
    ${t.certificate ? '' : addBarHTML()}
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
  if (s.from && s.from.startsWith('form.')) { const [, k, f] = s.from.split('.'); return (((d.forms || {})[k]) || {})[f] || 'الاسم'; }
  return 'الاسم (اختياري)';
}

function extraMetaLineHTML(d) {
  const items = (d.extraMeta || []).filter(x => x && String(x.label || '').trim() && String(x.value || '').trim());
  return items.length ? `<div class="dc-meta">${items.map(x => `<span><b>${esc(x.label)}:</b> ${esc(x.value)}</span>`).join('')}</div>` : '';
}

/** الشهادات: معاينة أول شهادة فوق جدول الأسماء */
function certPreviewHTML(d) {
  const { html, text } = certPreview(d);
  return `<div class="dc-certprev" data-certprev>${html}</div><p class="dc-hint dc-center" data-certcount><i class="fas fa-circle-info"></i> ${esc(text)}</p>`;
}
function certPreview(d) {
  const m = documentModel(d, api.settings());
  const pages = m.blocks.filter(x => x.kind === 'cert');
  const named = pages.filter(x => x.name).length;
  return {
    html: pages[0] ? certHTML(pages[0], m) : '',
    text: named > 1 ? `عدد الشهادات: ${named} — شهادة مستقلة لكل اسم في الجدول (المعروضة هي الأولى)`
      : named === 1 ? 'شهادة واحدة — أضف أسماء أخرى في الجدول لطباعة شهادة لكل اسم'
        : 'اكتب الأسماء في الجدول التالي لتُطبع شهادة مستقلة لكل اسم، أو اتركه فارغاً لطباعة شهادة تُكتب باليد'
  };
}

const autoClass = (item) => ['dc-auto', item.bold ? 'b' : '', item.underline ? 'u' : '', item.size === 'lg' ? 'lg' : '', `a-${item.align || 'justify'}`].filter(Boolean).join(' ');
const nl2br = (s) => esc(s).replace(/\n/g, '<br>');

/** عنوان قسم قابل للتعديل (فارغ = العنوان الأصلي) */
function headingInput(item, d, ghost = '+ عنوان للقسم (اختياري)') {
  const own = ((d.labels || {})[labelKey(item)]) || '';
  const def = item.label || item.heading || '';
  return `<input class="dc-hinput${def || own ? '' : ' ghost'}" data-bind="label.${item.kind}.${item.key}" value="${esc(own)}" placeholder="${esc(def || ghost)}" aria-label="عنوان القسم" title="اكتب لتغيير العنوان — امسحه للعودة إلى العنوان الأصلي">`;
}
const optNote = (item) => item.optional ? '<small class="dc-opt">اختياري — لا يظهر إذا تُرك فارغاً</small>' : '';
const colsBtn = (key) => `<button class="dc-colsbtn${UI.cols[key] ? ' on' : ''}" data-action="dc-cols" data-key="${key}" aria-expanded="${!!UI.cols[key]}"><i class="fas fa-table-columns"></i> تخصيص الأعمدة</button>`;

function blockHTML(t, d, item, i) {
  if (item.kind === 'auto') return autoHTML(d, item, i);
  if (item.kind === 'text') {
    const v = (d.texts || {})[item.key] || '';
    if (item.plain) return `<textarea class="autogrow dc-textarea plain" rows="${item.rows || 6}" data-bind="texts.${item.key}" aria-label="${esc(item.label)}" placeholder="اكتب ${esc(item.label)} هنا...">${esc(v)}</textarea>`;
    const head = item.noHeading
      ? `<label class="dc-texthint" for="dc-t-${item.key}">${esc(item.label)}${item.optional ? ' <small>(اختياري)</small>' : ''}</label>`
      : `<div class="dc-headrow">${headingInput(item, d)}${optNote(item)}</div>`;
    return `<div class="dc-textblock">${head}
      <textarea id="dc-t-${item.key}" class="autogrow dc-textarea" rows="${item.rows || 2}" data-bind="texts.${item.key}" aria-label="${esc(item.label)}" placeholder="اكتب ${esc(item.label)} هنا...">${esc(v)}</textarea>
    </div>`;
  }
  if (item.kind === 'table') {
    const head = t.certificate ? `<h4 class="dc-heading">${esc(item.heading || '')}</h4>` : headingInput(item, d, '+ عنوان للجدول (اختياري)');
    return `<div class="dc-tblblock">
      <div class="dc-tblhead">${head}${optNote(item)}${colsBtn(item.key)}</div>
      ${UI.cols[item.key] ? colPanelHTML(t, d, item.key) : ''}
      ${narrow ? tableCardsHTML(t, d, item.key) : tableEditorHTML(t, d, item.key)}
    </div>`;
  }
  if (item.kind === 'form') return formHTML(d, item);
  if (item.kind === 'list') {
    const items = listItems(d, item.key);
    return `<div class="dc-listblock">
      ${item.noHeading ? '' : `<div class="dc-headrow">${headingInput(item, d)}</div>`}
      ${listEditorHTML(items.length ? items : [''], { bind: `list.${item.key}`, data: `data-list="${item.key}"`, lead: item.lead, ordered: item.ordered !== false, add: item.lead ? `إضافة ${item.lead}` : 'إضافة بند' })}
    </div>`;
  }
  return '';
}

/** فقرة تلقائية: تُكتب من البيانات، ويمكن تعديل نصها يدوياً أو حذفها من المستند */
function autoHTML(d, item, i) {
  const k = autoKey(item, i);
  if (isAutoOverridden(item, i, d)) {
    const v = d.autoTexts[k];
    if (v === '') {
      const preview = String(item.text(d) || '').replace(/\s+/g, ' ').slice(0, 70);
      return `<div class="dc-hidden-block"><span><i class="fas fa-eye-slash"></i> فقرة محذوفة من المستند: «${esc(preview)}…»</span><button class="dc-link" data-action="dc-auto-reset" data-k="${k}"><i class="fas fa-rotate-left"></i> استعادتها</button></div>`;
    }
    return `<div class="dc-autoedit">
      <textarea class="autogrow dc-textarea ${autoClass(item).replace('dc-auto', '')}" rows="2" data-bind="auto.${k}" aria-label="نص الفقرة">${esc(v)}</textarea>
      <div class="dc-autoedit-bar"><small><i class="fas fa-pen"></i> نص معدَّل يدوياً — لم يعد يتغير مع بيانات المستند</small><button class="dc-link" data-action="dc-auto-reset" data-k="${k}"><i class="fas fa-rotate-left"></i> استعادة النص التلقائي</button></div>
    </div>`;
  }
  return `<div class="dc-autowrap"><p class="${autoClass(item)}" data-auto="${i}" title="يُكتب تلقائياً من بيانات المستند">${nl2br(item.text(d))}</p>
    <span class="dc-tools dc-auto-tools">
      <button class="dc-tool" data-action="dc-auto-edit" data-i="${i}" title="تعديل نص الفقرة" aria-label="تعديل نص الفقرة"><i class="fas fa-pen"></i></button>
      <button class="dc-tool danger" data-action="dc-auto-hide" data-i="${i}" title="حذف الفقرة من المستند" aria-label="حذف الفقرة من المستند"><i class="fas fa-eye-slash"></i></button>
    </span></div>`;
}

/** استمارة: حقول بعنوان وقيمة (نص، تاريخ، اختيار واحد، اختيارات متعددة...) */
function formHTML(d, item) {
  const vals = ((d.forms || {})[item.key]) || {};
  const fields = item.fields.map(f => {
    const bind = `form.${item.key}.${f.key}`;
    const v = vals[f.key] ?? '';
    const id = `dcf-${item.key}-${f.key}`;
    const opts = optionsOf(f, d);
    let input;
    if (f.type === 'choice') input = `<span class="dc-choices" role="radiogroup" aria-label="${esc(f.label)}">${opts.map(o => `<label><input type="radio" name="${id}" data-bind="${bind}" value="${esc(o)}" ${o === v ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</span>`;
    else if (f.type === 'checks') {
      const set = Array.isArray(v) ? v : [];
      input = `<span class="dc-choices" role="group" aria-label="${esc(f.label)}">${opts.map(o => `<label><input type="checkbox" data-dc-check="${bind}" value="${esc(o)}" ${set.includes(o) ? 'checked' : ''}> ${esc(o)}</label>`).join('')}</span>`;
    } else if (f.type === 'select') input = `<select id="${id}" class="dc-fi" data-bind="${bind}"><option value=""></option>${opts.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    else if (f.type === 'textarea') input = `<textarea id="${id}" class="autogrow dc-fi" rows="2" data-bind="${bind}">${esc(v)}</textarea>`;
    else input = `<input id="${id}" class="dc-fi" type="${f.type === 'date' ? 'date' : f.type === 'time' ? 'time' : 'text'}"${f.type === 'number' ? ' inputmode="decimal"' : ''} data-bind="${bind}" value="${esc(v)}"${f.ltr ? ' dir="ltr"' : ''}>`;
    const wide = f.wide || f.type === 'textarea' || f.type === 'checks' || item.cols === 1;
    const label = f.type === 'choice' || f.type === 'checks' ? `<span class="dc-fl">${esc(f.label)}</span>` : `<label class="dc-fl" for="${id}">${esc(f.label)}</label>`;
    return `<div class="dc-ff${wide ? ' wide' : ''}">${label}${input}</div>`;
  }).join('');
  return `<div class="dc-formblock"><div class="dc-headrow">${headingInput(item, d)}</div><div class="dc-form">${fields}</div></div>`;
}

/** محرر قائمة بنود (بنود القرار، جدول الأعمال، بنود الاتفاق...) */
function listEditorHTML(items, { bind, data, lead, ordered, add }) {
  const btn = (action, icon, title, i, cls = '') => `<button class="dc-tool ${cls}" data-action="${action}" ${data} data-i="${i}" title="${title}" aria-label="${title}"><i class="fas ${icon}"></i></button>`;
  return `<div class="dc-listed">
    ${items.map((v, i) => `<div class="dc-li">
      <span class="dc-li-n">${lead ? `${esc(lead)} (${i + 1}):` : ordered ? `${i + 1}.` : '•'}</span>
      <textarea class="autogrow" rows="1" data-bind="${bind}.${i}" aria-label="البند ${i + 1}" placeholder="اكتب البند هنا...">${esc(v)}</textarea>
      <span class="dc-tools">${btn('dc-li-up', 'fa-arrow-up', 'تحريك لأعلى', i)}${btn('dc-li-down', 'fa-arrow-down', 'تحريك لأسفل', i)}${btn('dc-li-del', 'fa-xmark', 'حذف البند', i, 'danger')}</span>
    </div>`).join('')}
    <button class="dc-link" data-action="dc-li-add" ${data}><i class="fas fa-plus"></i> ${esc(add)}</button>
  </div>`;
}

const XB_KINDS = { text: ['fa-paragraph', 'فقرة'], table: ['fa-table', 'جدول'], list: ['fa-list-ol', 'قائمة بنود'], pagebreak: ['fa-file-circle-plus', 'صفحة جديدة'] };
const XB_ADDED = {
  text: 'أُضيفت فقرة في آخر المستند', table: 'أُضيف جدول في آخر المستند — خصّص أعمدته من «تخصيص الأعمدة»',
  list: 'أُضيفت قائمة بنود في آخر المستند', pagebreak: 'أُضيف فاصل صفحة — ما بعده يبدأ في صفحة جديدة'
};

/** قسم أضافه المستخدم */
function xbHTML(t, d, xb, i, n) {
  const [icon, name] = XB_KINDS[xb.kind] || XB_KINDS.text;
  const b = (action, ic, title, extra = '', cls = '', disabled = false) => `<button class="dc-tool ${cls}" data-action="${action}" data-xb="${xb.id}" ${extra} title="${title}" aria-label="${title}" ${disabled ? 'disabled' : ''}><i class="fas ${ic}"></i></button>`;
  const tools = `<span class="dc-tools on">${b('dc-xb-move', 'fa-arrow-up', 'تحريك لأعلى', 'data-dir="-1"', '', i === 0)}${b('dc-xb-move', 'fa-arrow-down', 'تحريك لأسفل', 'data-dir="1"', '', i === n - 1)}${b('dc-xb-del', 'fa-trash-can', 'حذف القسم', '', 'danger')}</span>`;
  if (xb.kind === 'pagebreak') return `<div class="dc-xb dc-xb-break"><span><i class="fas ${icon}"></i> فاصل صفحة — ما بعده يبدأ في صفحة جديدة عند الطباعة وفي Word</span>${tools}</div>`;
  let body = '';
  if (xb.kind === 'text') body = `<textarea class="autogrow dc-textarea" rows="3" data-bind="xb.${xb.id}.text" placeholder="اكتب النص هنا..." aria-label="نص القسم">${esc(xb.text || '')}</textarea>`;
  if (xb.kind === 'list') {
    body = listEditorHTML(xb.items && xb.items.length ? xb.items : [''], { bind: `xbl.${xb.id}`, data: `data-xb="${xb.id}"`, ordered: !!xb.ordered, add: 'إضافة بند' })
      + `<label class="dc-check-line sm"><input type="checkbox" data-dc-xbopt="${xb.id}|ordered" ${xb.ordered ? 'checked' : ''}><span>ترقيم البنود (1، 2، 3...)</span></label>`;
  }
  if (xb.kind === 'table') {
    const key = 'x' + xb.id;
    if (d.tables[key]) body = (UI.cols[key] ? colPanelHTML(t, d, key) : '') + (narrow ? tableCardsHTML(t, d, key) : tableEditorHTML(t, d, key));
  }
  return `<section class="dc-xb">
    <div class="dc-xb-bar"><span class="dc-xb-kind"><i class="fas ${icon}"></i> قسم مضاف — ${name}</span>${xb.kind === 'table' ? colsBtn('x' + xb.id) : ''}${tools}</div>
    <input class="dc-hinput" data-bind="xb.${xb.id}.title" value="${esc(xb.title || '')}" placeholder="عنوان القسم (اختياري)" aria-label="عنوان القسم">
    ${body}
  </section>`;
}

const addBarHTML = () => `<div class="dc-addbar" role="group" aria-label="إضافة قسم إلى المستند">
    <span class="dc-addbar-title"><i class="fas fa-circle-plus"></i> إضافة إلى المستند</span>
    <button class="dc-addbtn" data-action="dc-xb-add" data-kind="text"><i class="fas fa-paragraph"></i> فقرة</button>
    <button class="dc-addbtn" data-action="dc-xb-add" data-kind="table"><i class="fas fa-table"></i> جدول</button>
    <button class="dc-addbtn" data-action="dc-xb-add" data-kind="list"><i class="fas fa-list-ol"></i> قائمة بنود</button>
    <button class="dc-addbtn" data-action="dc-xb-add" data-kind="pagebreak"><i class="fas fa-file-circle-plus"></i> صفحة جديدة</button>
  </div>`;

/* ---------- الجداول ---------- */

const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fmt = (v, money) => (v === null || v === undefined || v === '') ? '' : (money ? nf2.format(v) : nf.format(v));

const toolBtn = (action, icon, title, key, si = '', ri = '', cls = '', extra = '') =>
  `<button class="dc-tool ${cls}" data-action="${action}" data-key="${key}" data-si="${si}" data-ri="${ri}" ${extra} title="${title}" aria-label="${title}"><i class="fas ${icon}"></i></button>`;

const rowTools = (key, si, ri) => `<span class="dc-tools">${toolBtn('dc-row-add', 'fa-plus', 'إضافة صف بعده', key, si, ri)}${toolBtn('dc-row-up', 'fa-arrow-up', 'تحريك لأعلى', key, si, ri)}${toolBtn('dc-row-down', 'fa-arrow-down', 'تحريك لأسفل', key, si, ri)}${toolBtn('dc-row-del', 'fa-xmark', 'حذف الصف', key, si, ri, 'danger')}</span>`;
const secTools = (def, key, si) => `<span class="dc-tools">${toolBtn('dc-sec-up', 'fa-arrow-up', 'تحريك لأعلى', key, si)}${toolBtn('dc-sec-down', 'fa-arrow-down', 'تحريك لأسفل', key, si)}${toolBtn('dc-sec-del', 'fa-trash-can', `حذف ${def.sectionLabel}`, key, si, '', 'danger')}</span>`;

const TYPE_NAMES = { text: 'نص', textarea: 'نص طويل', number: 'رقم', date: 'تاريخ', select: 'اختيار من قائمة', check: 'خانة ☐', sign: 'توقيع' };

function cellInput(key, si, ri, col, src, computed, aria) {
  const bind = `cell.${key}.${si}.${ri}.${col.key}`;
  if (col.calc) return `<span class="dc-out" data-out="${key}|${si}|${ri}|${col.key}">${fmt(computed[col.key], col.money)}</span>`;
  if (col.type === 'sign') return '<span class="dc-signcell" aria-hidden="true"></span>';
  const v = src[col.key] ?? '';
  const a = `aria-label="${esc(aria)}"`;
  if (col.type === 'check') return `<label class="dc-checkcell"><input type="checkbox" data-dc-cellcheck="${key}.${si}.${ri}.${col.key}" ${v ? 'checked' : ''} ${a}></label>`;
  if (col.type === 'select') {
    const opts = col.options || [];
    const list = v && !opts.includes(v) ? [v, ...opts] : opts;
    return `<select data-bind="${bind}" ${a}><option value=""></option>${list.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  }
  if (col.type === 'textarea') return `<textarea class="autogrow" rows="1" data-bind="${bind}" ${a}>${esc(v)}</textarea>`;
  if (col.type === 'number') return `<input type="text" inputmode="decimal" class="num" data-bind="${bind}" value="${esc(v)}" ${a}>`;
  if (col.type === 'date') return `<input type="date" data-bind="${bind}" value="${esc(v)}" title="${esc(dayDate(v))}" ${a}>`;
  return `<input type="text" data-bind="${bind}" value="${esc(v)}"${col.ltr ? ' dir="ltr" class="ltr"' : ''} ${a}>`;
}

const typeSelect = (key, col, cls = '') => `<select class="${cls}" data-dc-coltype="${key}|${col.key}" aria-label="نوع العمود ${esc(col.title || '')}">${FREE_TYPES.map(([v, l]) => `<option value="${v}" ${col.ftype === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;

function customHeadHTML(key, col) {
  return `<th class="dc-colhead"><input data-bind="colname.${key}.${col.key}" value="${esc(col.label)}" placeholder="عنوان العمود" aria-label="عنوان العمود">
    <div>${typeSelect(key, col)}${toolBtn('dc-col-del', 'fa-xmark', 'حذف العمود', key, '', '', 'danger', `data-col="${col.key}"`)}</div></th>`;
}

/** لوحة تخصيص أعمدة جدول: إظهار/إخفاء، الاسم، النوع، العرض، الترتيب، أعمدة جديدة */
function colPanelHTML(t, d, key) {
  const data = d.tables[key] || {};
  const c = computeTable(t, d, key);
  const cols = c.ordered;
  const hasTotals = c.all.some(x => x.total);
  const widthSel = (col) => `<select class="input-field dc-colw" data-dc-colwidth="${key}|${col.key}" aria-label="عرض العمود ${esc(col.title)}" title="عرض العمود">${WIDTHS.map(([v, l]) => `<option value="${v}" ${col.widthKey === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const list = cols.map((col, i) => {
    const own = col.free || col.extra;
    const value = own ? col.label : (((data.cfg || {})[col.key] || {}).label || '');
    const placeholder = own ? 'عنوان العمود' : (typeof col.baseLabel === 'function' ? col.title : col.baseLabel);
    const mv = (dir, ic, title, dis) => `<button class="dc-tool" data-action="dc-col-move" data-key="${key}" data-col="${col.key}" data-dir="${dir}" title="${title}" aria-label="${title}" ${dis ? 'disabled' : ''}><i class="fas ${ic}"></i></button>`;
    return `<div class="dc-colrow${col.hidden ? ' off' : ''}">
      <label class="dc-eye" title="${col.hidden ? 'العمود مخفي — اضغط لإظهاره' : 'العمود ظاهر — اضغط لإخفائه'}"><input type="checkbox" data-dc-colshow="${key}|${col.key}" ${col.hidden ? '' : 'checked'} aria-label="إظهار العمود ${esc(col.title)}"><i class="fas ${col.hidden ? 'fa-eye-slash' : 'fa-eye'}"></i></label>
      <input class="input-field dc-coln" data-bind="colname.${key}.${col.key}" value="${esc(value)}" placeholder="${esc(placeholder)}" aria-label="اسم العمود">
      ${own ? typeSelect(key, col, 'input-field dc-colt') : `<span class="dc-colkind">${col.calc ? '<i class="fas fa-calculator"></i> محسوب' : TYPE_NAMES[col.type] || 'نص'}</span>`}
      ${widthSel(col)}
      <span class="dc-colbtns">${mv(-1, 'fa-arrow-up', 'تقديم العمود', i === 0)}${mv(1, 'fa-arrow-down', 'تأخير العمود', i === cols.length - 1)}${own ? `<button class="dc-tool danger" data-action="dc-col-del" data-key="${key}" data-col="${col.key}" title="حذف العمود" aria-label="حذف العمود"><i class="fas fa-trash-can"></i></button>` : ''}</span>
    </div>`;
  }).join('');
  return `<div class="dc-colpanel">
    <div class="dc-colpanel-head"><b><i class="fas fa-table-columns"></i> أعمدة الجدول</b><span>الترتيب من اليمين إلى اليسار</span><button class="dc-tool" data-action="dc-cols" data-key="${key}" title="إغلاق" aria-label="إغلاق لوحة الأعمدة"><i class="fas fa-xmark"></i></button></div>
    <div class="dc-colrows">${list || '<p class="dc-hint">لا توجد أعمدة بعد.</p>'}</div>
    <div class="dc-colpanel-foot">
      <button class="dc-link" data-action="dc-col-add" data-key="${key}"><i class="fas fa-plus"></i> عمود جديد</button>
      <span class="dc-colopts">
        <label><input type="checkbox" data-dc-tblopt="${key}|numbered" ${c.numbered ? 'checked' : ''}> ترقيم الصفوف (م)</label>
        ${hasTotals ? `<label><input type="checkbox" data-dc-tblopt="${key}|totals" ${c.totals ? 'checked' : ''}> صفوف الإجمالي</label>` : ''}
        <label><input type="checkbox" data-dc-tblopt="${key}|keepBlank" ${c.keepBlank ? 'checked' : ''}> طباعة الصفوف الفارغة <small>(للكتابة باليد)</small></label>
      </span>
    </div>
    <p class="dc-hint"><i class="fas fa-circle-info"></i> العمود المخفي لا يظهر في المستند ولا في Word و Excel، وتبقى بياناته محفوظة. الأعمدة الجديدة من نوع «مبلغ» أو «عدد» لها إجمالي تلقائي.</p>
  </div>`;
}

const colWidthPx = (col) => col.widthKey ? Math.round(col.width * 112)
  : col.type === 'textarea' ? 230 : col.type === 'date' ? 150 : col.type === 'sign' ? 90 : col.type === 'check' ? 76 : col.type === 'select' ? 124 : Math.round((col.width || 1) * 112);

function tableEditorHTML(t, d, key) {
  const def = tableDefOf(t, key);
  const data = d.tables[key];
  const free = isFreeTable(t, key);
  const c = computeTable(t, d, key);
  const cols = c.cols;
  if (!cols.length) {
    return `<div class="dc-empty-tbl"><i class="fas fa-table-columns"></i> ${free ? 'لا توجد أعمدة في الجدول بعد' : 'كل أعمدة الجدول مخفية'} —
      <button class="dc-link" data-action="${free ? 'dc-col-add' : 'dc-cols'}" data-key="${key}">${free ? 'إضافة عمود' : 'تخصيص الأعمدة'}</button></div>`;
  }
  const numbered = c.numbered;
  const span = cols.length + (numbered ? 1 : 0) + 1;
  const hasTotal = cols.some(x => x.total);
  const head = cols.map(col => free ? customHeadHTML(key, col)
    : `<th${col.calc ? ' class="calc" title="يُحسب تلقائياً"' : ''}><span data-colhead="${key}|${col.key}">${esc(col.title)}</span>${col.calc ? ' <i class="fas fa-calculator" aria-hidden="true"></i>' : ''}</th>`).join('');
  let n = 0;
  const body = c.sections.map((s, si) => {
    const secRow = def.sectioned ? `<tr class="dc-secrow"><td colspan="${span}"><div class="dc-secbar">
        <span class="dc-secno">${esc(def.sectionLabel)} ${si + 1}</span>
        <input data-bind="sec.${key}.${si}" value="${esc(data.sections[si].title)}" placeholder="${esc(def.sectionPlaceholder || def.sectionLabel)}" aria-label="عنوان ${esc(def.sectionLabel)} ${si + 1}">
        ${secTools(def, key, si)}</div></td></tr>` : '';
    const rowsHTML = s.rows.map((r, ri) => {
      n += 1;
      const src = data.sections[si].rows[ri] || {};
      return `<tr class="dc-row${ri % 2 ? ' odd' : ''}">${numbered ? `<td class="dc-n">${n}</td>` : ''}${cols.map(col => `<td class="${[col.calc ? 'calc' : '', col.strong ? 'strong' : '', col.type === 'check' ? 'chk' : ''].join(' ').trim()}">${cellInput(key, si, ri, col, src, r, `${col.title} — صف ${n}`)}</td>`).join('')}
        <td class="dc-rowtools">${rowTools(key, si, ri)}</td></tr>`;
    }).join('');
    const addRow = `<tr class="dc-addrow"><td colspan="${span}"><button class="dc-link" data-action="dc-row-add" data-key="${key}" data-si="${si}" data-ri="${s.rows.length - 1}"><i class="fas fa-plus"></i> إضافة صف${def.sectioned && s.title ? ' في «' + esc(s.title) + '»' : ''}</button></td></tr>`;
    const sub = def.sectionTotals && data.totals !== false && hasTotal ? totalsRowHTML(cols, numbered, `الإجمالي (${si + 1})${s.title ? ' — ' + s.title : ''}`, (k) => `data-sub="${key}|${si}|${k}"`, s.sub, 'sub') : '';
    return secRow + rowsHTML + addRow + sub;
  }).join('');
  const grand = c.totals && hasTotal ? totalsRowHTML(cols, numbered, def.totalLabel || 'الإجمالي', (k) => `data-grand="${key}|${k}"`, c.grand, 'grand') : '';
  const vi = cols.findIndex(x => x.total && !x.extra);
  const summary = c.totals && vi >= 0 ? (def.summary || []).map((sm, i) => {
    const lead = vi + (numbered ? 1 : 0);
    return `<tr class="dc-total grand">${lead ? `<td colspan="${lead}" data-sumlabel="${key}|${i}">${esc(sm.label(c.p))}</td>` : ''}<td data-sum="${key}|${i}">${fmt(c.summary[i], true)}</td>${cols.length - vi - 1 > 0 ? `<td colspan="${cols.length - vi - 1}"></td>` : ''}<td class="dc-rowtools"></td></tr>`;
  }).join('') : '';
  return `<div class="dc-tablewrap"><table class="dc-table${numbered ? ' pin' : ''}">
      <colgroup>${numbered ? '<col style="width:40px">' : ''}${cols.map(col => `<col style="width:${colWidthPx(col)}px">`).join('')}<col style="width:${free ? 96 : 120}px"></colgroup>
      <thead><tr>${numbered ? '<th>م</th>' : ''}${head}<th class="dc-th-tools">${free ? `<button class="dc-addcol" data-action="dc-col-add" data-key="${key}"><i class="fas fa-plus"></i> عمود</button>` : ''}</th></tr></thead>
      <tbody>${body}${grand}${summary}</tbody></table></div>
    ${def.sectioned ? `<button class="dc-addsec" data-action="dc-sec-add" data-key="${key}"><i class="fas fa-layer-group"></i> إضافة ${esc(def.sectionLabel)}</button>` : ''}`;
}

function totalsRowHTML(cols, numbered, label, attr, values, cls) {
  const first = cols.findIndex(c => c.total);
  const lead = first + (numbered ? 1 : 0);
  return `<tr class="dc-total ${cls}">${lead ? `<td colspan="${lead}">${esc(label)}</td>` : ''}${cols.slice(first).map(c => c.total ? `<td ${attr(c.key)}>${fmt(values[c.key], c.money)}</td>` : '<td></td>').join('')}<td class="dc-rowtools"></td></tr>`;
}

/** الجداول على الهاتف: كل صف بطاقة */
function tableCardsHTML(t, d, key) {
  const def = tableDefOf(t, key);
  const data = d.tables[key];
  const c = computeTable(t, d, key);
  const cols = c.cols;
  if (!cols.length) return tableEditorHTML(t, d, key);
  const inputs = cols.filter(col => !col.calc && col.type !== 'sign');
  const calcs = cols.filter(col => col.calc);
  const totals = cols.filter(col => col.total);
  const totalsHTML = (label, values, attr, cls) => `<div class="dc-mtotal ${cls}"><b>${esc(label)}</b>${totals.map(col => `<span><small>${esc(col.title)}</small><b ${attr(col.key)}>${fmt(values[col.key], col.money)}</b></span>`).join('')}</div>`;
  let n = 0;
  const body = c.sections.map((s, si) => {
    const sec = def.sectioned ? `<div class="dc-msec"><span class="dc-secno">${esc(def.sectionLabel)} ${si + 1}</span>
        <input data-bind="sec.${key}.${si}" value="${esc(data.sections[si].title)}" placeholder="${esc(def.sectionPlaceholder || def.sectionLabel)}" aria-label="عنوان ${esc(def.sectionLabel)} ${si + 1}">${secTools(def, key, si)}</div>` : '';
    const cards = s.rows.map((r, ri) => {
      n += 1;
      const src = data.sections[si].rows[ri] || {};
      return `<div class="dc-mcard">
        <div class="dc-mcard-head"><span class="dc-mcard-n">${c.numbered ? n : `صف ${n}`}</span>${rowTools(key, si, ri)}</div>
        <div class="dc-mfields">${inputs.map(col => `<label class="dc-mf${col.type === 'textarea' || (col.width || 1) >= 2 ? ' full' : ''}${col.type === 'check' ? ' chk' : ''}"><span data-colhead="${key}|${col.key}">${esc(col.title)}</span>${cellInput(key, si, ri, col, src, r, `${col.title} — صف ${n}`)}</label>`).join('')}</div>
        ${calcs.length ? `<div class="dc-mcalc">${calcs.map(col => `<span class="${col.strong ? 'strong' : ''}"><small data-colhead="${key}|${col.key}">${esc(col.title)}</small><b data-out="${key}|${si}|${ri}|${col.key}">${fmt(r[col.key], col.money)}</b></span>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    const add = `<button class="dc-link dc-madd" data-action="dc-row-add" data-key="${key}" data-si="${si}" data-ri="${s.rows.length - 1}"><i class="fas fa-plus"></i> إضافة صف${def.sectioned && s.title ? ' في «' + esc(s.title) + '»' : ''}</button>`;
    const sub = def.sectionTotals && data.totals !== false && totals.length ? totalsHTML(`الإجمالي (${si + 1})${s.title ? ' — ' + s.title : ''}`, s.sub, (k) => `data-sub="${key}|${si}|${k}"`, 'sub') : '';
    return sec + cards + add + sub;
  }).join('');
  const grand = c.totals && totals.length ? totalsHTML(def.totalLabel || 'الإجمالي', c.grand, (k) => `data-grand="${key}|${k}"`, 'grand') : '';
  const summary = c.totals && cols.some(x => x.total && !x.extra) ? (def.summary || []).map((sm, i) => `<div class="dc-mtotal grand"><b data-sumlabel="${key}|${i}">${esc(sm.label(c.p))}</b><span><b data-sum="${key}|${i}">${fmt(c.summary[i], true)}</b></span></div>`).join('') : '';
  return `<div class="dc-mlist">${body}${grand}${summary}</div>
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
  const box = host.querySelector('.dc-preview');
  const sheet = host.querySelector('.dc-sheet');
  if (!sheet || !box) return;
  sheet.style.zoom = '';
  const avail = box.clientWidth - 24;
  const w = sheet.offsetWidth;
  if (w > avail) sheet.style.zoom = (avail / w).toFixed(3);
}

/* =========================================================
   الكتابة في المستند
   ========================================================= */

const obj = (d, k) => (d[k] = d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? d[k] : {});

/** الكائن الذي يحمل إعدادات عمود (الإخفاء، العرض، النوع) */
function colSpec(d, key, colKey) {
  const tb = d.tables[key];
  if (!tb) return null;
  if (isFreeTable(tplOf(d), key)) return (tb.columns || []).find(x => x.key === colKey) || null;
  const x = (tb.extra || []).find(c => c.key === colKey);
  if (x) return x;
  tb.cfg = tb.cfg || {};
  return (tb.cfg[colKey] = tb.cfg[colKey] || {});
}

function setByBind(d, bind, value) {
  const parts = bind.split('.');
  const kind = parts[0];
  if (kind === 'title' || kind === 'subtitle' || kind === 'date' || kind === 'ref') d[kind] = value;
  else if (kind === 'meta') obj(d, 'meta')[parts[1]] = value;
  else if (kind === 'params') obj(d, 'params')[parts[1]] = value;
  else if (kind === 'texts') obj(d, 'texts')[parts[1]] = value;
  else if (kind === 'tpl') obj(d, 'tpl')[parts[1]] = value;
  else if (kind === 'label') {
    const k = parts.slice(1).join('.');
    if (String(value).trim()) obj(d, 'labels')[k] = value; else if (d.labels) delete d.labels[k];
  } else if (kind === 'auto') obj(d, 'autoTexts')[parts[1]] = value;
  else if (kind === 'form') { const f = obj(d, 'forms'); f[parts[1]] = f[parts[1]] || {}; f[parts[1]][parts[2]] = value; }
  else if (kind === 'list') { const l = obj(d, 'lists'); l[parts[1]] = Array.isArray(l[parts[1]]) ? l[parts[1]] : []; l[parts[1]][+parts[2]] = value; }
  else if (kind === 'xb') { const xb = xbById(d, parts[1]); if (xb) xb[parts[2]] = value; }
  else if (kind === 'xbl') { const xb = xbById(d, parts[1]); if (xb) { xb.items = xb.items || []; xb.items[+parts[2]] = value; } }
  else if (kind === 'xm') { const x = (d.extraMeta || [])[+parts[1]]; if (x) x[parts[2]] = value; }
  else if (kind === 'sig') d.signatures[+parts[1]][parts[2]] = value;
  else if (kind === 'sec') d.tables[parts[1]].sections[+parts[2]].title = value;
  else if (kind === 'colname') {
    const [, key, colKey] = parts;
    const own = isFreeTable(tplOf(d), key) || ((d.tables[key] || {}).extra || []).some(c => c.key === colKey);
    const s = colSpec(d, key, colKey);
    if (!s) return;
    if (own || String(value).trim()) s.label = value; else delete s.label;
  } else if (kind === 'cell') {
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

/** تحديث عناوين الأعمدة وعناوين الإجماليات لحظياً (بعد تغيير اسم عمود أو بيانات تظهر في العناوين) */
function refreshHeads() {
  const d = UI.doc;
  const t = tplOf(d);
  const cache = {};
  const tableOf = (key) => (cache[key] = cache[key] || computeTable(t, d, key));
  const colOf = (key, colKey) => d.tables[key] ? tableOf(key).all.find(c => c.key === colKey) : null;
  host.querySelectorAll('[data-colhead]').forEach(el => {
    const col = colOf(...el.dataset.colhead.split('|'));
    if (col) el.textContent = col.title;
  });
  host.querySelectorAll('[data-sumlabel]').forEach(el => {
    const [key, i] = el.dataset.sumlabel.split('|');
    const sm = d.tables[key] ? (tableOf(key).def.summary || [])[+i] : null;
    if (sm) el.textContent = sm.label(tableOf(key).p);
  });
  // أسماء الأعمدة التي تُكتب من بيانات المستند (مثل أسماء الموردين) في لوحة الأعمدة
  host.querySelectorAll('.dc-coln[data-bind^="colname."]').forEach(el => {
    const [, key, colKey] = el.dataset.bind.split('.');
    const col = colOf(key, colKey);
    if (col && typeof col.baseLabel === 'function') el.placeholder = col.title;
  });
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
  if (el.type === 'radio' && !el.checked) return;
  const bind = el.dataset.bind;
  // كل دفعة كتابة في حقل واحد = خطوة تراجع واحدة
  const now = Date.now();
  if (bind !== UI.lastBind || now - UI.lastAt > 1500) pushUndo();
  UI.lastBind = bind; UI.lastAt = now;
  setByBind(UI.doc, bind, el.value);
  if (el.tagName === 'TEXTAREA') autoGrow(el);
  if (el.type === 'date' && bind.startsWith('cell.')) el.title = dayDate(el.value);
  if (bind.startsWith('colname.')) host.querySelectorAll(`[data-bind="${CSS.escape(bind)}"]`).forEach(x => { if (x !== el) x.value = el.value; });
  if (bind.startsWith('colname.') || bind.startsWith('meta.') || bind.startsWith('params.')) refreshHeads();
  touched();
  refreshOutputs();
}

function onChange(e) {
  const el = e.target;
  if (el.dataset && el.dataset.dcFilter && el.tagName === 'SELECT') { UI[el.dataset.dcFilter] = el.value; renderList(); return; }
  if (UI.mode !== 'edit' || !mounted() || !host.contains(el) || !el.dataset) return;
  const ds = el.dataset;
  const t = tplOf(UI.doc);
  if (ds.dcCellcheck) {
    const [key, si, ri, col] = ds.dcCellcheck.split('.');
    pushUndo();
    const row = UI.doc.tables[key].sections[+si].rows[+ri];
    if (el.checked) row[col] = true; else delete row[col];
    touched(); refreshOutputs(); return;
  }
  if (ds.dcCheck) {
    const [, key, f] = ds.dcCheck.split('.');
    pushUndo();
    const forms = obj(UI.doc, 'forms');
    forms[key] = forms[key] || {};
    const set = new Set(Array.isArray(forms[key][f]) ? forms[key][f] : []);
    if (el.checked) set.add(el.value); else set.delete(el.value);
    forms[key][f] = [...set];
    touched(); refreshOutputs(); return;
  }
  if (ds.dcColshow) {
    const [key, colKey] = ds.dcColshow.split('|');
    if (!el.checked && columnsOf(t, UI.doc, key).length <= 1) {
      el.checked = true;
      api.toast('يجب أن يبقى عمود واحد ظاهر على الأقل', 'warning');
      return;
    }
    structural((d) => { const s = colSpec(d, key, colKey); if (!s) return; if (el.checked) delete s.hidden; else s.hidden = true; });
    return;
  }
  if (ds.dcColwidth) {
    const [key, colKey] = ds.dcColwidth.split('|');
    structural((d) => { const s = colSpec(d, key, colKey); if (!s) return; if (el.value) s.width = el.value; else delete s.width; });
    return;
  }
  if (ds.dcColtype) {
    const [key, colKey] = ds.dcColtype.split('|');
    structural((d) => { const s = colSpec(d, key, colKey); if (s) s.type = el.value; });
    return;
  }
  if (ds.dcTblopt) {
    const [key, opt] = ds.dcTblopt.split('|');
    structural((d) => { d.tables[key][opt] = el.checked; });
    return;
  }
  if (ds.dcXbopt) {
    const [id, opt] = ds.dcXbopt.split('|');
    structural((d) => { const xb = xbById(d, id); if (xb) xb[opt] = el.checked; });
    return;
  }
  if (ds.dcStyle === 'letterhead') setStyle('letterhead', el.checked ? '1' : '0');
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
  if (e.key !== 'Enter' || e.isComposing || !el.dataset || !el.dataset.bind) return;
  const bind = el.dataset.bind;
  if (el.tagName === 'INPUT' && bind.startsWith('cell.')) {
    e.preventDefault();
    moveVertical(bind, e.shiftKey ? -1 : 1);
    return;
  }
  // في القوائم: Enter بند جديد بعد الحالي (و Shift+Enter سطر جديد داخل البند)
  if (el.tagName === 'TEXTAREA' && !e.shiftKey && (bind.startsWith('list.') || bind.startsWith('xbl.'))) {
    e.preventDefault();
    const [kind, ref, i] = bind.split('.');
    const at = +i + 1;
    structural((d) => {
      const arr = kind === 'list' ? listRef(d, { list: ref }) : listRef(d, { xb: ref });
      if (arr) arr.splice(at, 0, '');
    });
    focusEnd(`${kind}.${ref}.${at}`);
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
  if (el.select && el.type !== 'date' && el.tagName !== 'SELECT') el.select();
  el.scrollIntoView({ block: 'nearest' });
}

/** التركيز في حقل مع وضع المؤشر في آخره (للنصوص الطويلة) */
function focusEnd(bind) {
  const el = host && host.querySelector(`[data-bind="${CSS.escape(bind)}"]`);
  if (!el) return;
  el.focus();
  try { el.setSelectionRange(el.value.length, el.value.length); } catch (er) { /* */ }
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
  if (col.type === 'check') return /^(1|true|نعم|✓|✔|☑|x)$/i.test(s) ? true : '';
  return s;
}

/** تحديث القيم المحسوبة والنصوص التلقائية دون إعادة رسم (حتى لا يفقد المستخدم مكان الكتابة) */
function refreshOutputs() {
  const d = UI.doc;
  const t = tplOf(d);
  tableKeysOf(t, d).forEach(key => {
    if (!d.tables[key]) return;
    const c = computeTable(t, d, key);
    const moneyOf = Object.fromEntries(c.all.map(col => [col.key, !!col.money]));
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
  t.layout.forEach((item, i) => {
    if (item.kind !== 'auto' || isAutoOverridden(item, i, d)) return;
    const el = host.querySelector(`[data-auto="${i}"]`);
    if (el) el.innerHTML = nl2br(item.text(d));
  });
  const ti = host.querySelector('[data-bind="title"]'); if (ti) ti.placeholder = t.autoTitle(d);
  const st = host.querySelector('[data-bind="subtitle"]'); if (st) st.placeholder = (t.autoSubtitle && t.autoSubtitle(d)) || 'عنوان فرعي (اختياري)';
  const bt = $('dc-bar-title'); if (bt) bt.textContent = barTitle(t, d);
  const dl = host.querySelector('[data-docline]'); if (dl && !t.certificate) dl.innerHTML = doclineHTML({ ref: d.ref, date: shortDate(d.date || '') });
  const fl = host.querySelector('[data-footlines]'); if (fl) fl.innerHTML = footerLines(d).map(l => `<p class="dc-foot">${esc(l)}</p>`).join('');
  const xm = host.querySelector('[data-extrameta]'); if (xm) xm.innerHTML = extraMetaLineHTML(d);
  const sm = host.querySelector('[data-summary]'); if (sm) sm.innerHTML = summaryHTML(t, d);
  host.querySelectorAll('.dc-sign-name').forEach((el, i) => { const s = (d.signatures || [])[i]; if (s) el.placeholder = signPlaceholder(s, d); });
  if (t.certificate) {
    const cp = host.querySelector('[data-certprev]');
    if (cp) {
      const { html, text } = certPreview(d);
      cp.innerHTML = html;
      const cc = host.querySelector('[data-certcount]'); if (cc) cc.innerHTML = `<i class="fas fa-circle-info"></i> ${esc(text)}`;
    }
  }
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
  if (UI.shared) return saveSharedDoc();
  const data = payload(UI.doc);
  const isNew = !UI.id;
  const id = UI.id || DB.newId('documents');
  UI.id = id;
  UI.dirty = false; UI.saving = true; syncBar();
  try {
    const res = await DB.officeBatch(api.me(), [isNew ? { op: 'add', col: 'documents', id, data } : { op: 'update', col: 'documents', id, data }], isTpl(data) ? 'saveTemplate' : 'saveDocument');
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
  const size = `A4 ${m.orientation === 'portrait' ? 'portrait' : 'landscape'}`;
  // ترقيم الصفحات وسطر الجمعية في هامش كل صفحة (المتصفحات الحديثة)، والشهادات بلا تذييل
  style.textContent = m.noFooter ? `@page { size: ${size}; margin: 8mm; }` : `@page { size: ${size}; margin: 10mm 10mm 14mm;
    @bottom-right { content: ${cssString(footerTextOf(settings))}; font: 8.5pt Tajawal, Arial, sans-serif; color: #64748b; }
    @bottom-left { content: "صفحة " counter(page) " من " counter(pages); font: 8.5pt Tajawal, Arial, sans-serif; color: #64748b; } }`;
  document.body.classList.add('printing-area');
  const done = () => { document.body.classList.remove('printing-area'); style.textContent = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  // انتظار تحميل الشعار قبل الطباعة
  const imgs = [...area.querySelectorAll('img')].filter(img => !img.complete);
  const go = () => { window.print(); setTimeout(done, 1500); };
  if (!imgs.length) go();
  else {
    let left = imgs.length;
    const one = () => { left -= 1; if (!left) go(); };
    imgs.forEach(img => { img.onload = one; img.onerror = one; });
  }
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
  const name = fileNameOf(d) + '.docx';
  return deliverDocx(bytes, name, () => download(bytes, name, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'), [{ label: 'Excel', name: fileNameOf(d) + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', make: async () => buildXlsx(documentModel(d, api.settings()), { logo: await getLogo() }) }]);
}
async function exportExcel(d) {
  const bytes = buildXlsx(documentModel(d, api.settings()), { logo: await getLogo() });
  const name = fileNameOf(d) + '.xlsx';
  deliverXlsx(bytes, name, () => download(bytes, name, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'));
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

const move = (arr, i, dir) => { const j = i + dir; if (!arr || i < 0 || j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
const secOf = (el) => UI.doc.tables[el.dataset.key].sections[+el.dataset.si];

/** مصفوفة بنود قائمة (من النموذج أو من قسم مضاف) */
function listRef(d, ref) {
  if (ref.xb) {
    const xb = xbById(d, ref.xb);
    if (!xb) return null;
    xb.items = xb.items && xb.items.length ? xb.items : [''];
    return xb.items;
  }
  const lists = obj(d, 'lists');
  lists[ref.list] = Array.isArray(lists[ref.list]) && lists[ref.list].length ? lists[ref.list] : [''];
  return lists[ref.list];
}
const listBind = (ref, i) => ref.xb ? `xbl.${ref.xb}.${i}` : `list.${ref.list}.${i}`;

function setStyle(k, v) {
  structural((d) => {
    d.style = { ...(d.style || {}) };
    if (k === 'letterhead') { if (v === '1') delete d.style.letterhead; else d.style.letterhead = false; } else d.style[k] = v;
  });
}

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
        resolve({ message: `أُضيف ${dates.length} يوم نشاط` });
      });
    })
  });
}

/** تقرير الأنشطة: تجميع كل برنامج في الفترة (أيام التنفيذ، المستفيدون، المسؤولون)
    مع ما سُجّل في «الأداء اليومي»: الأنشطة المنفذة والإنجازات وقصص النجاح والمعوقات */
function fillActivities() {
  const d = UI.doc;
  const { from, to } = d.meta;
  if (!from || !to || from > to) { api.toast('حدد الفترة (من تاريخ — إلى تاريخ) في بيانات المستند أولاً', 'warning'); return; }
  const perfP = DB.fetchPerformance(from, to).catch(() => ({ rows: [] }));
  attendanceOnce(from, to, async (recs) => {
    if (!recs || UI.doc !== d) return;
    const perfRows = (await perfP).rows || [];
    if (UI.doc !== d) return;
    const perf = new Map(aggregatePerformance(perfRows).map(g => [g.program, g]));
    const byProg = new Map();
    const group = (p) => {
      if (!byProg.has(p)) byProg.set(p, { dates: new Set(), kids: new Set(), teachers: new Set() });
      return byProg.get(p);
    };
    recs.forEach(r => listOf(r.programs).forEach(p => {
      const g = group(p);
      g.dates.add(r.date);
      (r.studentIds || []).forEach(id => g.kids.add(String(id)));
      listOf(r.teacherNames).forEach(n => g.teachers.add(n));
    }));
    // برامج سُجّل لها أداء بلا كشف حضور (مثل منتسوري)
    perf.forEach((pg, p) => {
      if (byProg.has(p)) return;
      const g = group(p);
      perfRows.forEach(r => { if (r.program === p && r.date) g.dates.add(r.date); });
      g.kidsMax = pg.maxKids;
      pg.teachers.forEach(n => g.teachers.add(n));
    });
    if (!byProg.size) { api.toast('لا توجد سجلات حضور أو أداء في هذه الفترة', 'warning'); return; }
    structural(() => {
      const tbl = d.tables.main;
      tbl.sections = tbl.sections.filter(s => s.title || s.rows.some(r => !isBlankRow(r)));
      [...byProg.entries()].sort((a, b) => b[1].dates.size - a[1].dates.size).forEach(([p, g]) => {
        const dates = [...g.dates].sort();
        const pg = perf.get(p);
        const results = pg ? [
          pg.outcomes.length ? rankedText(pg.outcomes, { max: 4, counts: false, maxChars: 140 }) : '',
          pg.achievements.slice(-2).map(a => a.text.length > 160 ? a.text.slice(0, 160).replace(/\s+\S*$/, '') + '…' : a.text).join('. '),
          pg.stories.length ? `قصص النجاح: ${pg.stories.slice(0, 4).map(x => x.progress ? `${x.name} (${x.progress})` : x.name).join('، ')}` : ''
        ].filter(Boolean).join('. ') : '';
        const row = {
          activity: pg && pg.activities.length ? `أنشطة ${p}: ${rankedText(pg.activities, { max: 6, counts: false, maxChars: 160 })}` : `أنشطة ${p}`,
          when: dates.length > 1 ? `${shortDate(dates[0])} - ${shortDate(dates[dates.length - 1])}` : shortDate(dates[0]),
          days: String(dates.length), beneficiaries: String(g.kids.size || g.kidsMax || ''),
          owner: [...g.teachers].slice(0, 3).join('، '), results
        };
        const sec = tbl.sections.find(s => s.title === p);
        if (sec) { sec.rows = sec.rows.filter(r => !isBlankRow(r)); sec.rows.push(row); } else tbl.sections.push({ title: p, rows: [row] });
      });
      // المعوقات المسجلة في الأداء اليومي ← «التحديات والصعوبات» إن كانت فارغة
      const issues = issuesOverall(perfRows);
      const texts = obj(d, 'texts');
      if (issues.length && !String(texts.challenges || '').trim()) {
        texts.challenges = issues.slice(0, 6).map(x => `${x.label}${x.programs.length ? ` (${x.programs.join('، ')})` : ''}`).join('، ') + '.';
      }
    });
    api.toast(`أُضيفت أنشطة ${count(byProg.size, 'program', 'gen')} من سجلات الحضور${perf.size ? ' والأداء اليومي' : ''}`, 'success');
  });
}

/** تقرير برنامج / مشروع (نمط تقرير بروك): الدروس من «الأداء اليومي» مقسمة حسب الوحدة */
function fillPerformance() {
  const d = UI.doc;
  const programs = api.programs();
  const guess = programs.find(p => String(d.meta.project || '').includes(p)) || programs[0] || '';
  api.openForm({
    title: '<i class="fas fa-clipboard-check"></i> الدروس من الأداء اليومي',
    fields: [
      { id: 'program', label: 'البرنامج', type: 'select', options: programs.map(p => [p, p]), value: guess },
      { id: 'from', label: 'من تاريخ', type: 'date', value: api.today().slice(0, 8) + '01', required: true },
      { id: 'to', label: 'إلى تاريخ', type: 'date', value: api.today(), required: true },
      { id: 'about', type: 'info', html: 'يُضاف صف لكل درس سُجّل في «تسجيل الأداء اليومي»: أول تاريخ في الفترة الصباحية والمسائية، وعدد الأولاد، والإنجازات، والأساليب (عمود «النشاط»)، مقسمة حسب الوحدة كما في قائمة الاختيارات.' }
    ],
    submitLabel: 'إضافة الدروس',
    onSubmit: async (v) => {
      if (v.from > v.to) { api.toast('تاريخ البداية بعد تاريخ النهاية', 'warning'); return false; }
      const { rows } = await DB.fetchPerformance(v.from, v.to);
      if (UI.doc !== d) return false;
      const secs = lessonSections(rows, v.program, api.activities());
      if (!secs.length) { api.toast(`لا توجد دروس مسجلة لبرنامج ${v.program} في هذه الفترة`, 'warning'); return false; }
      const g = aggregatePerformance(rows).find(x => x.program === v.program);
      let n = 0;
      structural(() => {
        const tbl = d.tables.main;
        tbl.sections = tbl.sections.filter(s => s.rows.some(r => !isBlankRow(r)));
        secs.forEach(sec => {
          n += sec.rows.length;
          const same = tbl.sections.find(s => String(s.title || '').trim() === sec.title);
          if (same) same.rows.push(...sec.rows); else tbl.sections.push({ title: sec.title, rows: sec.rows });
        });
        if (!String(d.meta.project || '').trim()) d.meta.project = v.program;
        if (!String(d.meta.period || '').trim()) d.meta.period = `الفترة من ${shortDate(v.from)} إلى ${shortDate(v.to)}`;
        const texts = obj(d, 'texts');
        if (g && !String(texts.notes || '').trim()) {
          const parts = [];
          if (g.issues.length) parts.push(`المعوقات والاحتياجات: ${rankedText(g.issues, { max: 5, counts: false })}.`);
          if (g.stories.length) parts.push(`قصص النجاح: ${g.stories.slice(0, 5).map(x => x.progress ? `${x.name} (${x.progress})` : x.name).join('، ')}.`);
          if (g.notes.length) parts.push(g.notes.slice(-2).map(x => x.text || x).join(' '));
          if (parts.length) texts.notes = parts.join(' ');
        }
      });
      return { message: `أُضيف ${n} ${n === 1 ? 'درس' : n === 2 ? 'درسان' : n <= 10 ? 'دروس' : 'درساً'} في ${secs.length} ${secs.length === 1 ? 'قسم' : secs.length === 2 ? 'قسمان' : secs.length <= 10 ? 'أقسام' : 'قسماً'}` };
    }
  });
}

/** أسماء الطلاب: للشهادات وكشوف الحضور والتوزيع */
function fillStudents() {
  const all = api.students().filter(s => s.active !== false && String(s.name || '').trim());
  if (!all.length) { api.toast('لا يوجد طلاب مسجلون', 'warning'); return; }
  const type = UI.doc.type;
  api.openForm({
    title: 'إضافة أسماء من بيانات الطلاب',
    fields: [
      { id: 'shift', label: 'الفترة', type: 'select', options: [['', 'كل الطلاب'], ['صباحي', 'الفترة الصباحية'], ['مسائي', 'الفترة المسائية']], value: '' },
      { id: 'cadre', label: 'تضمين الكوادر', type: 'checkbox', value: false }
    ],
    submitLabel: 'إضافة',
    onSubmit: (v) => {
      const pick = all.filter(s => (!v.shift || s.shift === v.shift) && (v.cadre || !isCadre(s)));
      const existing = new Set(UI.doc.tables.main.sections.flatMap(s => s.rows).map(r => String(r.name || '').trim()));
      const add = pick.filter(s => !existing.has(String(s.name).trim())).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
      if (!add.length) { api.toast(pick.length ? 'كل الأسماء موجودة بالفعل' : 'لا يوجد طلاب في هذه الفترة', 'info'); return false; }
      const row = (s) => type === 'aid-distribution' ? { name: s.name, phone: s.parentPhone || s.guardianPhone || s.phone || '' }
        : type === 'attendance-sheet' ? { name: s.name, role: isCadre(s) ? 'كادر' : 'طالب' } : { name: s.name };
      structural(() => appendRows('main', add.map(row)));
      return { message: `أُضيف ${add.length} اسم` };
    }
  });
}

/** استمارة التسجيل من بيانات طالب مسجل */
function fillStudent() {
  const all = api.students().filter(s => String(s.name || '').trim()).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  if (!all.length) { api.toast('لا يوجد طلاب مسجلون', 'warning'); return; }
  api.openForm({
    title: 'تعبئة الاستمارة من بيانات طالب',
    fields: [{ id: 'id', label: 'الطالب', type: 'select', options: all.map(s => [String(s.id), `${s.name}${s.shift ? ' — ' + s.shift : ''}`]) }],
    submitLabel: 'تعبئة',
    onSubmit: (v) => {
      const s = all.find(x => String(x.id) === v.id);
      if (!s) return false;
      const phone = s.parentPhone || s.guardianPhone || s.phone || '';
      structural((d) => {
        const forms = obj(d, 'forms');
        forms.student = { ...(forms.student || {}), name: s.name, code: String(s.id), ...(s.shift ? { shift: s.shift } : {}) };
        forms.guardian = { ...(forms.guardian || {}), ...(s.guardianName ? { name: s.guardianName } : {}), ...(phone ? { phone } : {}) };
      });
      return { message: `عُبئت الاستمارة ببيانات ${s.name}` };
    }
  });
}

/** شهادة الخبرة وإقرار العهدة من بيانات موظف */
function fillEmployee() {
  const emps = api.employees().filter(e => String(e.name || '').trim());
  if (!emps.length) { api.toast('لا يوجد موظفون في شؤون الموظفين', 'warning'); return; }
  api.openForm({
    title: 'تعبئة من بيانات موظف',
    fields: [{ id: 'i', label: 'الموظف', type: 'select', options: emps.map((e, i) => [String(i), `${e.name}${e.jobTitle ? ' — ' + e.jobTitle : ''}${e.active === false ? ' (سابق)' : ''}`]) }],
    submitLabel: 'تعبئة',
    onSubmit: (v) => {
      const e = emps[+v.i];
      if (!e) return false;
      structural((d) => {
        d.meta = { ...d.meta, name: e.name, ...(e.jobTitle ? { job: e.jobTitle } : {}) };
        if (d.type === 'experience-certificate') Object.assign(d.meta, e.hireDate ? { from: e.hireDate } : {}, e.nationalId ? { nid: e.nationalId } : {});
      });
      return { message: `عُبئ المستند ببيانات ${e.name}` };
    }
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

/** حفظ مستند كنموذج في «نماذجي» */
function saveAsTemplate(src) {
  const t = tplOf(src);
  if (!t) return;
  flushSave();
  api.openForm({
    title: '<i class="fas fa-bookmark"></i> حفظ كنموذج',
    fields: [
      { id: 'about', type: 'info', html: 'يُحفظ شكل المستند وأعمدته وأقسامه وعناوينه وألوانه وتوقيعاته في «نماذجي» أعلى المكتبة، لتنشئ منه مستندات جديدة بضغطة واحدة.' },
      { id: 'name', label: 'اسم النموذج', type: 'text', value: titleOf(t, src), required: true },
      { id: 'desc', label: 'وصف قصير (اختياري)', type: 'text', value: '' },
      { id: 'category', label: 'التصنيف', type: 'select', options: CATEGORIES.map(c => [c.id, c.name]), value: t.category },
      { id: 'clearTables', label: 'تفريغ بيانات الجداول (تبقى الأعمدة وعناوين الأقسام وعدد الصفوف)', type: 'checkbox', value: true },
      { id: 'clearTexts', label: 'تفريغ الفقرات والقوائم المكتوبة', type: 'checkbox', value: false },
      { id: 'clearFields', label: 'تفريغ بيانات المستند (حقول اللوحة الجانبية والاستمارات)', type: 'checkbox', value: false }
    ],
    submitLabel: 'حفظ النموذج',
    onSubmit: async (v) => {
      const data = payload(templateFromDoc(src, { name: v.name, desc: v.desc, category: v.category, clearTables: v.clearTables, clearTexts: v.clearTexts, clearFields: v.clearFields }));
      const id = DB.newId('documents');
      const res = await DB.officeBatch(api.me(), [{ op: 'add', col: 'documents', id, data }], 'saveTemplate');
      return Object.assign({}, res, { message: `حُفظ النموذج «${data.tpl.name}» — تجده في «نماذجي» أعلى مكتبة النماذج` });
    }
  });
}

/* =========================================================
   الإجراءات
   ========================================================= */

const ACTIONS = {
  'dc-new': (el) => openEditor(newDocument(el.dataset.type, env()), null),
  'dc-open': (el, e) => {
    if (e) e.preventDefault();
    const r = rows.find(x => x._id === el.dataset.id);
    if (r && r.type === 'smart-report') { api.openSavedReport(r); return; }
    const live = r && r.sharing === 'open' && sharedList.find(x => x._id === r.sharedId);
    if (live) openShared(live);
    else if (r) openEditor(clone(r), r._id);
  },
  'dc-from-tpl': (el) => {
    const r = rows.find(x => x._id === el.dataset.id);
    if (!r || !tplOf(r)) return;
    openEditor(docFromTemplate(r, { today: api.today() }), null);
  },
  'dc-tpl-use': () => {
    if (!UI.doc || !isTpl(UI.doc)) return;
    flushSave();
    const src = { ...clone(UI.doc), _id: UI.id || undefined };
    openEditor(docFromTemplate(src, { today: api.today() }), null);
    api.toast(`مستند جديد من نموذج «${tplName(src)}»`, 'success');
  },
  'dc-save-tpl': (el) => { const src = docFor(el); if (src) saveAsTemplate(src); },
  'dc-share': () => (UI.shared ? finishDocument() : pinDocument()),
  'dc-audience': changeDocAudience,
  'dc-back': () => {
    if (UI.shared || !api.isFinance()) {
      leaveDocuments();
      if (!api.isFinance()) return api.goHome();
      renderList(); window.scrollTo({ top: 0 }); return;
    }
    flushSave(); UI.mode = 'list'; UI.doc = null; UI.id = null; UI.undo = []; UI.redo = []; renderList(); window.scrollTo({ top: 0 });
  },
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
  'dc-word': async (el) => { const d = docFor(el); if (d && await exportWord(d)) { api.toast('تم تنزيل ملف Word', 'success'); } },
  'dc-excel': async (el) => { const d = docFor(el); if (d) { await exportExcel(d); api.toast('تم تنزيل ملف Excel', 'success'); } },
  'dc-duplicate': (el) => {
    const src = docFor(el);
    if (!src) return;
    flushSave();
    const copy = payload(src);
    if (isTpl(copy)) copy.tpl = { ...copy.tpl, name: tplName(copy) + ' (نسخة)' };
    else copy.title = copy.title ? copy.title + ' (نسخة)' : '';
    copy.date = api.today();
    openCopy(copy, isTpl(copy) ? 'أُنشئت نسخة من النموذج' : 'أُنشئت نسخة جديدة — عدّل فيها ما تريد');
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
    if (r.sharing === 'open' && sharedList.some(x => x._id === r.sharedId)) return api.toast('هذا المستند مثبّت للمدرسين. اضغط «إنهاء التعديل» أولاً ثم احذفه.', 'warning');
    const msg = r.type === 'smart-report' ? `حذف "${r.title || 'التقرير الشامل'}" من الملفات المحفوظة نهائياً؟` : isTpl(r) ? `حذف النموذج "${tplName(r)}" من «نماذجي»؟\nالمستندات التي أُنشئت منه لن تتأثر.` : `حذف المستند "${titleOf(tplOf(r), r)}" نهائياً؟`;
    if (!confirm(msg)) return;
    clearTimeout(saveTimer);
    await DB.officeBatch(api.me(), [{ op: 'delete', col: 'documents', id }], 'deleteDocument');
    if (UI.id === id) Object.assign(UI, { mode: 'list', doc: null, id: null, dirty: false, undo: [], redo: [] });
    renderList();
    api.toast('تم الحذف', 'success');
  },

  /* الصفوف والأقسام */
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

  /* الأعمدة */
  'dc-cols': (el) => { const k = el.dataset.key; UI.cols[k] = !UI.cols[k]; renderEditorKeepScroll(); },
  'dc-col-add': (el) => {
    const key = el.dataset.key;
    const t = tplOf(UI.doc);
    const free = isFreeTable(t, key);
    const tb = UI.doc.tables[key];
    const used = new Set([...(tb.columns || []), ...(tb.extra || []), ...((tableDefOf(t, key) || {}).columns || [])].map(c => c.key));
    const prefix = free ? 'c' : 'x';
    let n = 1;
    while (used.has(prefix + n)) n++;
    const col = { key: prefix + n, label: '', type: 'text' };
    structural((d) => {
      const tbl = d.tables[key];
      if (free) (tbl.columns = tbl.columns || []).push(col);
      else { (tbl.extra = tbl.extra || []).push(col); if (Array.isArray(tbl.order)) tbl.order.push(col.key); }
      UI.cols[key] = true;
    });
    focusBind(`colname.${key}.${col.key}`);
  },
  'dc-col-del': (el) => {
    const key = el.dataset.key, colKey = el.dataset.col;
    const tb = UI.doc.tables[key];
    const list = isFreeTable(tplOf(UI.doc), key) ? tb.columns : tb.extra;
    const col = (list || []).find(c => c.key === colKey);
    if (!col) return;
    const hasData = tb.sections.some(s => s.rows.some(r => r[colKey] === true || (typeof r[colKey] !== 'boolean' && String(r[colKey] ?? '').trim() !== '')));
    if (hasData && !confirm(`حذف العمود "${col.label || 'بدون عنوان'}" وبياناته؟`)) return;
    structural((d) => {
      const tbl = d.tables[key];
      const arr = list === tb.columns ? tbl.columns : tbl.extra;
      const i = arr.findIndex(c => c.key === colKey);
      if (i >= 0) arr.splice(i, 1);
      if (Array.isArray(tbl.order)) tbl.order = tbl.order.filter(k => k !== colKey);
      tbl.sections.forEach(s => s.rows.forEach(r => { delete r[colKey]; }));
    });
  },
  'dc-col-move': (el) => structural((d) => {
    const key = el.dataset.key, colKey = el.dataset.col, dir = +el.dataset.dir;
    const t = tplOf(d);
    const tb = d.tables[key];
    if (isFreeTable(t, key)) { move(tb.columns, tb.columns.findIndex(c => c.key === colKey), dir); return; }
    const order = orderedColumns(t, d, key).map(c => c.key);
    move(order, order.indexOf(colKey), dir);
    tb.order = order;
  }),

  /* الشكل */
  'dc-style': (el) => setStyle(el.dataset.k, el.dataset.v),

  /* الفقرات التلقائية */
  'dc-auto-edit': (el) => {
    const i = +el.dataset.i;
    const item = tplOf(UI.doc).layout[i];
    if (!item) return;
    const k = autoKey(item, i);
    structural((d) => { obj(d, 'autoTexts')[k] = item.text(d); });
    focusEnd(`auto.${k}`);
  },
  'dc-auto-hide': (el) => {
    const i = +el.dataset.i;
    const item = tplOf(UI.doc).layout[i];
    if (!item) return;
    structural((d) => { obj(d, 'autoTexts')[autoKey(item, i)] = ''; });
  },
  'dc-auto-reset': (el) => structural((d) => { if (d.autoTexts) delete d.autoTexts[el.dataset.k]; }),

  /* القوائم */
  'dc-li-add': (el) => {
    const ref = { list: el.dataset.list, xb: el.dataset.xb };
    let at = 0;
    structural((d) => {
      const arr = listRef(d, ref);
      if (!arr) return;
      at = el.dataset.i === undefined ? arr.length : +el.dataset.i + 1;
      // بند فارغ وحيد: نكتب فيه بدلاً من إضافة بند آخر
      if (arr.length === 1 && !String(arr[0] || '').trim() && el.dataset.i === undefined) at = 0;
      else arr.splice(at, 0, '');
    });
    focusEnd(listBind(ref, at));
  },
  'dc-li-del': (el) => structural((d) => { const arr = listRef(d, { list: el.dataset.list, xb: el.dataset.xb }); if (!arr) return; arr.splice(+el.dataset.i, 1); if (!arr.length) arr.push(''); }),
  'dc-li-up': (el) => structural((d) => move(listRef(d, { list: el.dataset.list, xb: el.dataset.xb }), +el.dataset.i, -1)),
  'dc-li-down': (el) => structural((d) => move(listRef(d, { list: el.dataset.list, xb: el.dataset.xb }), +el.dataset.i, 1)),

  /* الأقسام المضافة */
  'dc-xb-add': (el) => {
    const kind = XB_KINDS[el.dataset.kind] ? el.dataset.kind : 'text';
    const ids = new Set((UI.doc.extraBlocks || []).map(b => b.id));
    let id;
    do { id = Math.random().toString(36).slice(2, 8); } while (!id || ids.has(id));
    structural((d) => {
      const xb = { id, kind, title: '' };
      if (kind === 'text') xb.text = '';
      if (kind === 'list') { xb.items = ['']; xb.ordered = true; }
      if (kind === 'table') {
        d.tables['x' + id] = {
          columns: [{ key: 'c1', label: 'البيان', type: 'text' }, { key: 'c2', label: 'العدد', type: 'count' }, { key: 'c3', label: 'ملاحظات', type: 'text' }],
          sections: [{ title: '', rows: [{}, {}, {}] }]
        };
      }
      d.extraBlocks = [...(d.extraBlocks || []), xb];
    });
    if (kind === 'text') focusEnd(`xb.${id}.text`);
    else if (kind === 'list') focusEnd(`xbl.${id}.0`);
    else if (kind === 'table') focusEnd(`xb.${id}.title`);
    api.toast(XB_ADDED[kind], 'success');
  },
  'dc-xb-del': (el) => {
    const xb = xbById(UI.doc, el.dataset.xb);
    if (!xb) return;
    const tb = UI.doc.tables['x' + xb.id];
    const has = String(xb.title || '').trim() || String(xb.text || '').trim() || (xb.items || []).some(x => String(x || '').trim())
      || (tb && tb.sections.some(s => s.rows.some(r => !isBlankRow(r))));
    if (has && !confirm('حذف هذا القسم بمحتواه؟')) return;
    structural((d) => {
      d.extraBlocks = (d.extraBlocks || []).filter(b => b.id !== xb.id);
      delete d.tables['x' + xb.id];
    });
  },
  'dc-xb-move': (el) => structural((d) => {
    const arr = d.extraBlocks || [];
    move(arr, arr.findIndex(b => b.id === el.dataset.xb), +el.dataset.dir);
  }),

  /* الحقول الإضافية */
  'dc-xm-add': () => {
    const n = (UI.doc.extraMeta || []).length;
    structural((d) => { d.extraMeta = [...(d.extraMeta || []), { label: '', value: '' }]; });
    focusBind(`xm.${n}.label`);
  },
  'dc-xm-del': (el) => structural((d) => { (d.extraMeta || []).splice(+el.dataset.i, 1); }),

  'dc-sig-add': () => structural((d) => d.signatures.push({ label: '', name: '', from: null })),
  'dc-sig-del': (el) => structural((d) => d.signatures.splice(+el.dataset.i, 1)),

  /* التعبئة التلقائية */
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
  'dc-fill-performance': () => fillPerformance(),
  'dc-fill-activities': () => fillActivities(),
  'dc-fill-students': () => fillStudents(),
  'dc-fill-student': () => fillStudent(),
  'dc-fill-employee': () => fillEmployee()
};
