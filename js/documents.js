/* =========================================================
   النماذج والمستندات: إنشاء وتعديل وحفظ (بدون إنترنت) وطباعة
   وتصدير إلى Word و Excel — قسم داخل "الإدارية"
   ========================================================= */
import * as DB from './data.js';
import {
  TEMPLATES, templateById, newDocument, columnsOf, paramsOf, labelOf, titleOf, subtitleOf,
  computeTable, documentModel, modelHTML, fileNameOf, dayDate, ORG
} from './doctemplates.js';
import { buildDocx, buildXlsx } from './ooxml.js';

let api = null;          // أدوات من office.js
let rows = [];           // المستندات المحفوظة (لحظياً)
const UI = { mode: 'list', q: '', type: '', doc: null, id: null, dirty: false, saving: false, lastSaved: null };
let saveTimer = null;
let host = null;

const esc = (v) => api.esc(v);
const $ = (id) => document.getElementById(id);
const clone = (o) => JSON.parse(JSON.stringify(o));

export function initDocuments(a) {
  api = a;
  api.registerActions(ACTIONS);
  document.addEventListener('input', onInput);
  document.addEventListener('change', onChange);
  window.addEventListener('beforeunload', (e) => { if (UI.dirty) { flushSave(); e.preventDefault(); } });
}

export function setDocuments(list) { rows = list; if (UI.mode === 'list' && host && host.isConnected) renderList(); }

/** يُستدعى من office.js عند فتح القسم */
export function mountDocuments(el) {
  host = el;
  if (UI.mode === 'edit' && UI.doc) renderEditor(); else { UI.mode = 'list'; renderList(); }
}
export function refreshDocuments() { if (UI.mode === 'list' && host && host.isConnected) renderList(); }

/** مغادرة القسم: حفظ أي تعديل معلق */
export function leaveDocuments() { flushSave(); UI.mode = 'list'; UI.doc = null; UI.id = null; }

/* ---------------- القائمة ---------------- */

function updatedMillis(r) {
  const u = r.updatedAt || r.createdAt;
  if (!u) return Date.now();
  if (typeof u.toMillis === 'function') return u.toMillis();
  if (u.seconds) return u.seconds * 1000;
  return Date.parse(u) || 0;
}

function renderList() {
  if (!host) return;
  const q = UI.q.trim();
  const list = rows
    .filter(r => templateById(r.type))
    .filter(r => !UI.type || r.type === UI.type)
    .filter(r => !q || titleOf(templateById(r.type), r).includes(q))
    .sort((a, b) => updatedMillis(b) - updatedMillis(a));
  const counts = {};
  rows.forEach(r => { counts[r.type] = (counts[r.type] || 0) + 1; });
  host.innerHTML = `
    <p class="muted-note" style="margin-top:0;">اختر نموذجاً لإنشاء مستند جديد، ثم عدّله واطبعه أو صدّره إلى Word و Excel. كل مستند يُحفظ تلقائياً ويعمل بدون إنترنت.</p>
    <div class="doc-templates">${TEMPLATES.map(t => `
      <button class="doc-template" data-action="dc-new" data-type="${t.id}">
        <i class="fas ${t.icon}" style="color:${t.color}; background:${t.color}1a;"></i>
        <span><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></span>
        ${counts[t.id] ? `<em>${counts[t.id]}</em>` : ''}
      </button>`).join('')}</div>
    <div class="doc-list-head">
      <h4 class="office-group" style="margin:0;">المستندات المحفوظة (${rows.length})</h4>
      <div class="doc-filters">
        <input type="search" class="input-field" placeholder="بحث بالعنوان..." data-dc-filter="q" value="${esc(UI.q)}">
        <select class="input-field" data-dc-filter="type"><option value="">كل الأنواع</option>${TEMPLATES.map(t => `<option value="${t.id}" ${UI.type === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
      </div>
    </div>
    <div class="table-container"><table class="office-table"><thead><tr><th>العنوان</th><th>النوع</th><th>آخر تعديل</th><th></th></tr></thead><tbody>
      ${list.length ? list.map(r => {
        const t = templateById(r.type);
        return `<tr>
          <td><a href="#" class="doc-link" data-action="dc-open" data-id="${esc(r._id)}">${esc(titleOf(t, r))}</a><div class="muted-note" style="margin:2px 0 0;">${esc(subtitleOf(t, r))}</div></td>
          <td><span class="doc-type" style="color:${t.color}"><i class="fas ${t.icon}"></i> ${esc(t.name)}</span></td>
          <td class="muted-note">${esc(new Date(updatedMillis(r)).toLocaleDateString('ar-EG-u-nu-latn'))}<br><small>${esc(r.updatedByName || r.createdByName || '')}</small></td>
          <td class="doc-row-actions">
            ${mini('dc-open', 'fa-pen', 'فتح وتعديل', 'var(--primary)', r._id)}
            ${mini('dc-print', 'fa-print', 'طباعة / PDF', 'var(--text-muted)', r._id)}
            ${mini('dc-word', 'fa-file-word', 'تصدير Word', '#2b579a', r._id)}
            ${mini('dc-excel', 'fa-file-excel', 'تصدير Excel', '#217346', r._id)}
            ${mini('dc-duplicate', 'fa-copy', 'نسخة جديدة', 'var(--text-muted)', r._id)}
            ${mini('dc-delete', 'fa-trash', 'حذف', 'var(--danger)', r._id)}
          </td></tr>`;
      }).join('') : `<tr><td colspan="4" class="muted-note" style="padding:20px;">${rows.length ? 'لا توجد نتائج' : 'لا توجد مستندات بعد — ابدأ باختيار نموذج من الأعلى'}</td></tr>`}
    </tbody></table></div>`;
}

const mini = (action, icon, title, color, id) => `<button class="icon-btn mini" data-action="${action}" data-id="${esc(id)}" title="${title}" aria-label="${title}" style="color:${color}"><i class="fas ${icon}"></i></button>`;

/* ---------------- المحرر ---------------- */

function env() {
  const board = latestBoard();
  return {
    today: api.today(), settings: api.settings(),
    employees: api.employees().filter(e => e.active !== false),
    programs: api.programs(), board
  };
}

function latestBoard() {
  const b = rows.filter(r => r.type === 'board-list').sort((a, c) => updatedMillis(c) - updatedMillis(a))[0];
  if (!b) return [];
  return ((b.tables.main || {}).sections || []).flatMap(s => s.rows || []).filter(r => r.name);
}

function openEditor(doc, id) {
  flushSave();
  UI.doc = doc; UI.id = id; UI.mode = 'edit'; UI.dirty = false; UI.lastSaved = id ? Date.now() : null;
  renderEditor();
  window.scrollTo({ top: 0 });
}

function statusHTML() {
  if (UI.saving) return '<i class="fas fa-circle-notch fa-spin"></i> جارٍ الحفظ...';
  if (UI.dirty) return '<i class="fas fa-pen"></i> تعديلات غير محفوظة';
  if (UI.id) return '<i class="fas fa-check-circle"></i> محفوظ';
  return '<i class="fas fa-file"></i> مستند جديد';
}

function renderEditor() {
  if (!host) return;
  const d = UI.doc;
  const t = templateById(d.type);
  const p = paramsOf(t, d);
  host.innerHTML = `
    <div class="doc-toolbar">
      <button class="btn btn-outline btn-sm" data-action="dc-back"><i class="fas fa-arrow-right"></i> المستندات</button>
      <span class="doc-status" id="dc-status">${statusHTML()}</span>
      <div class="doc-toolbar-actions">
        <button class="btn btn-primary btn-sm" data-action="dc-save"><i class="fas fa-save"></i> حفظ</button>
        <button class="btn btn-outline btn-sm" data-action="dc-print"><i class="fas fa-print"></i> طباعة / PDF</button>
        <button class="btn btn-outline btn-sm" data-action="dc-word" style="color:#2b579a; border-color:#2b579a;"><i class="fas fa-file-word"></i> Word</button>
        <button class="btn btn-outline btn-sm" data-action="dc-excel" style="color:#217346; border-color:#217346;"><i class="fas fa-file-excel"></i> Excel</button>
        ${UI.id ? `<button class="btn btn-outline btn-sm" data-action="dc-duplicate"><i class="fas fa-copy"></i> نسخة</button>
        <button class="btn btn-outline btn-sm" data-action="dc-delete" style="color:var(--danger); border-color:var(--danger);"><i class="fas fa-trash"></i></button>` : ''}
      </div>
    </div>
    ${toolsHTML(t)}
    <div class="doc-paper ${t.orientation}">
      <div class="dp-head"><div><div class="dp-org">${esc(ORG.org)}</div><div class="dp-reg">${esc(ORG.reg)}</div></div><img src="images/doc-logo.png" alt="" onerror="this.remove()"></div>
      <input class="doc-title-input" data-bind="title" value="${esc(d.title)}" placeholder="${esc(t.autoTitle(d))}" aria-label="العنوان">
      <input class="doc-subtitle-input" data-bind="subtitle" value="${esc(d.subtitle)}" placeholder="${esc((t.autoSubtitle && t.autoSubtitle(d)) || 'عنوان فرعي (اختياري)')}" aria-label="العنوان الفرعي">
      ${t.meta && t.meta.length ? `<div class="doc-meta">${t.meta.map(f => metaFieldHTML(f, d.meta[f.key])).join('')}</div>` : ''}
      ${t.params && t.params.length ? `<div class="doc-params"><span><i class="fas fa-sliders-h"></i> إعدادات الحساب</span>${t.params.map(x => `
        <label>${esc(x.label)}<input type="number" step="any" class="input-field" data-bind="params.${x.key}" value="${esc(p[x.key])}"></label>`).join('')}</div>` : ''}
      ${t.layout.map((item, i) => blockHTML(t, d, item, i)).join('')}
      <div class="doc-signs-edit">
        ${(d.signatures || []).map((s, i) => `<div class="doc-sign">
          <input class="input-field" data-bind="sig.${i}.label" value="${esc(s.label)}" placeholder="الصفة">
          <input class="input-field" data-bind="sig.${i}.name" value="${esc(s.name)}" placeholder="${esc(signPlaceholder(s, d))}">
          <button class="icon-btn mini" data-action="dc-sig-del" data-i="${i}" title="حذف التوقيع" aria-label="حذف التوقيع"><i class="fas fa-times"></i></button></div>`).join('')}
        <button class="btn btn-outline btn-sm doc-add" data-action="dc-sig-add"><i class="fas fa-signature"></i> توقيع</button>
      </div>
    </div>`;
  autoGrowAll();
}

function signPlaceholder(s, d) {
  if (s.from === 'chairman') return api.settings().chairman || 'الاسم (من الإعدادات المالية)';
  if (s.from && s.from.startsWith('meta.')) return d.meta[s.from.slice(5)] || 'الاسم';
  return 'الاسم (اختياري)';
}

function toolsHTML(t) {
  const tools = [];
  if (t.id === 'payroll-sheet') tools.push(`<button class="btn btn-outline btn-sm" data-action="dc-fill-employees"><i class="fas fa-users"></i> إضافة الموظفين من شؤون الموظفين</button>`);
  if (t.id === 'minutes') tools.push(`<button class="btn btn-outline btn-sm" data-action="dc-fill-board"><i class="fas fa-user-tie"></i> إضافة أعضاء المجلس من آخر كشف</button>`);
  if (t.id === 'program-report') tools.push(`<button class="btn btn-outline btn-sm" data-action="dc-fill-attendance"><i class="fas fa-user-check"></i> إضافة أيام النشاط من سجلات الحضور</button>`);
  return tools.length ? `<div class="doc-tools">${tools.join('')}</div>` : '';
}

function metaFieldHTML(f, v) {
  const val = v ?? '';
  let input;
  if (f.type === 'select') input = `<select class="input-field" data-bind="meta.${f.key}">${f.options.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else input = `<input class="input-field" type="${f.type === 'number' ? 'number' : f.type}" data-bind="meta.${f.key}" value="${esc(val)}" placeholder="${esc(f.placeholder || '')}">`;
  return `<label class="${f.wide ? 'wide' : ''}">${esc(f.label)}${input}</label>`;
}

function blockHTML(t, d, item, i) {
  if (item.kind === 'auto') return `<p class="doc-auto" data-auto="${i}">${esc(item.text(d))}</p>`;
  if (item.kind === 'text') {
    return `<label class="doc-text"><span>${esc(item.label)}${item.optional ? ' <small>(اختياري — لا يظهر في المستند إذا تُرك فارغاً)</small>' : ''}</span>
      <textarea class="input-field autogrow" rows="${item.rows || 2}" data-bind="texts.${item.key}">${esc((d.texts || {})[item.key] || '')}</textarea></label>`;
  }
  if (item.kind === 'table') return (item.heading ? `<h4 class="dp-heading">${esc(item.heading)}</h4>` : '') + tableEditorHTML(t, d, item.key);
  return '';
}

function tableEditorHTML(t, d, key) {
  const def = t.tables[key];
  const data = d.tables[key];
  const c = computeTable(t, d, key);
  const cols = c.cols;
  const numbered = !!def.numbered;
  const span = cols.length + (numbered ? 1 : 0) + 1;
  const head = t.custom
    ? cols.map((col, ci) => `<th class="doc-colhead"><input class="input-field" data-bind="col.${key}.${ci}.label" value="${esc(col.label)}" placeholder="عنوان العمود">
        <div><select class="input-field" data-dc-coltype="${key}.${ci}"><option value="text" ${col.type === 'text' ? 'selected' : ''}>نص</option><option value="number" ${col.type === 'number' ? 'selected' : ''}>رقم</option><option value="sign" ${col.type === 'sign' ? 'selected' : ''}>توقيع</option></select>
        <button class="icon-btn mini" data-action="dc-col-del" data-key="${key}" data-ci="${ci}" title="حذف العمود" aria-label="حذف العمود"><i class="fas fa-times"></i></button></div></th>`).join('')
    : cols.map(col => `<th>${esc(labelOf(col, c.p))}</th>`).join('');
  let n = 0;
  const body = c.sections.map((s, si) => {
    const secRow = def.sectioned ? `<tr class="doc-sec"><td colspan="${span}"><div class="doc-sec-row">
        <input class="input-field" data-bind="sec.${key}.${si}" value="${esc(data.sections[si].title)}" placeholder="${esc(def.sectionPlaceholder || def.sectionLabel)}">
        ${rowBtn('dc-sec-up', 'fa-arrow-up', 'تحريك لأعلى', key, si)}${rowBtn('dc-sec-down', 'fa-arrow-down', 'تحريك لأسفل', key, si)}
        ${rowBtn('dc-sec-del', 'fa-trash', `حذف ${def.sectionLabel}`, key, si, 'var(--danger)')}</div></td></tr>` : '';
    const rowsHTML = s.rows.map((r, ri) => {
      n += 1;
      const src = data.sections[si].rows[ri] || {};
      return `<tr>${numbered ? `<td class="doc-n">${n}</td>` : ''}${cols.map(col => `<td class="${col.calc ? 'doc-calc' : ''}">${cellInput(key, si, ri, col, src, r)}</td>`).join('')}
        <td class="doc-row-tools">${rowBtn('dc-row-add', 'fa-plus', 'إضافة صف بعده', key, si, '', ri)}${rowBtn('dc-row-up', 'fa-arrow-up', 'لأعلى', key, si, '', ri)}${rowBtn('dc-row-down', 'fa-arrow-down', 'لأسفل', key, si, '', ri)}${rowBtn('dc-row-del', 'fa-times', 'حذف الصف', key, si, 'var(--danger)', ri)}</td></tr>`;
    }).join('');
    const addRow = `<tr class="doc-addrow"><td colspan="${span}"><button class="btn-link" data-action="dc-row-add" data-key="${key}" data-si="${si}" data-ri="${s.rows.length - 1}"><i class="fas fa-plus"></i> إضافة صف${def.sectioned && s.title ? ' في ' + esc(s.title) : ''}</button></td></tr>`;
    const sub = def.sectionTotals && cols.some(x => x.total) ? totalsRowHTML(cols, numbered, `الإجمالي (${si + 1})`, (k) => `data-sub="${key}|${si}|${k}"`, s.sub) : '';
    return secRow + rowsHTML + addRow + sub;
  }).join('');
  const grand = def.totals && cols.some(x => x.total) ? totalsRowHTML(cols, numbered, def.totalLabel || 'الإجمالي', (k) => `data-grand="${key}|${k}"`, c.grand, 'doc-grand') : '';
  const summary = (def.summary || []).map((sm, i) => {
    const vi = cols.findIndex(x => x.total);
    return `<tr class="doc-total doc-grand"><td colspan="${vi + (numbered ? 1 : 0)}" data-sumlabel="${key}|${i}">${esc(sm.label(c.p))}</td><td data-sum="${key}|${i}">${fmt(c.summary[i], true)}</td><td colspan="${cols.length - vi}"></td></tr>`;
  }).join('');
  return `<div class="table-container doc-table-wrap"><table class="doc-edit-table">
      <colgroup>${numbered ? '<col style="width:42px">' : ''}${cols.map(col => `<col style="width:${col.type === 'textarea' ? 220 : col.type === 'date' ? 150 : col.type === 'sign' ? 90 : (col.width || 1) * 110}px">`).join('')}<col style="width:120px"></colgroup>
      <thead><tr>${numbered ? '<th>م</th>' : ''}${head}<th>${t.custom ? `<button class="btn-link" data-action="dc-col-add" data-key="${key}"><i class="fas fa-plus"></i> عمود</button>` : ''}</th></tr></thead>
      <tbody>${body}${grand}${summary}</tbody></table></div>
    ${def.sectioned ? `<button class="btn btn-outline btn-sm doc-add" data-action="dc-sec-add" data-key="${key}"><i class="fas fa-layer-group"></i> إضافة ${esc(def.sectionLabel)}</button>` : ''}`;
}

const rowBtn = (action, icon, title, key, si, color = '', ri = '') =>
  `<button class="icon-btn mini" data-action="${action}" data-key="${key}" data-si="${si}" data-ri="${ri}" title="${title}" aria-label="${title}" ${color ? `style="color:${color}"` : ''}><i class="fas ${icon}"></i></button>`;

const nf2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fmt = (v, money) => (v === null || v === undefined || v === '') ? '' : (money ? nf2.format(v) : nf.format(v));

function totalsRowHTML(cols, numbered, label, attr, values, cls = '') {
  const first = cols.findIndex(c => c.total);
  return `<tr class="doc-total ${cls}"><td colspan="${first + (numbered ? 1 : 0)}">${esc(label)}</td>${cols.slice(first).map(c => c.total ? `<td ${attr(c.key)}>${fmt(values[c.key], c.money)}</td>` : '<td></td>').join('')}<td></td></tr>`;
}

function cellInput(key, si, ri, col, src, computed) {
  const bind = `cell.${key}.${si}.${ri}.${col.key}`;
  if (col.calc) return `<span data-out="${key}|${si}|${ri}|${col.key}">${fmt(computed[col.key], col.money)}</span>`;
  if (col.type === 'sign') return '<span class="doc-signcell"></span>';
  const v = src[col.key] ?? '';
  if (col.type === 'textarea') return `<textarea class="autogrow" rows="1" data-bind="${bind}">${esc(v)}</textarea>`;
  if (col.type === 'number') return `<input type="text" inputmode="decimal" data-bind="${bind}" value="${esc(v)}" class="num">`;
  if (col.type === 'date') return `<input type="date" data-bind="${bind}" value="${esc(v)}" title="${esc(dayDate(v))}">`;
  return `<input type="text" data-bind="${bind}" value="${esc(v)}"${col.ltr ? ' dir="ltr" class="ltr"' : ''}>`;
}

/* ---------------- الكتابة في المستند ---------------- */

function setByBind(d, bind, value) {
  const parts = bind.split('.');
  const kind = parts[0];
  if (kind === 'title' || kind === 'subtitle') d[kind] = value;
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

function onInput(e) {
  const el = e.target;
  if (el.dataset && el.dataset.dcFilter) {
    UI[el.dataset.dcFilter] = el.value;
    const pos = el.selectionStart;
    renderList();
    const again = host && host.querySelector(`[data-dc-filter="${el.dataset.dcFilter}"]`);
    if (again && again.type === 'search') { again.focus(); try { again.setSelectionRange(pos, pos); } catch (er) { /* */ } }
    return;
  }
  if (UI.mode !== 'edit' || !host || !host.contains(el) || !el.dataset.bind) return;
  setByBind(UI.doc, el.dataset.bind, el.value);
  if (el.tagName === 'TEXTAREA') autoGrow(el);
  if (el.type === 'date') el.title = dayDate(el.value);
  touched();
  refreshOutputs();
}

function onChange(e) {
  const el = e.target;
  if (el.dataset && el.dataset.dcFilter && el.tagName === 'SELECT') { UI[el.dataset.dcFilter] = el.value; renderList(); return; }
  if (UI.mode !== 'edit' || !host || !host.contains(el)) return;
  if (el.dataset.dcColtype) {
    const [key, ci] = el.dataset.dcColtype.split('.');
    UI.doc.tables[key].columns[+ci].type = el.value;
    touched(); renderEditor(); return;
  }
  // تغيّر الإعدادات يغيّر عناوين الأعمدة (مثل نسبة التأمينات)
  if (el.dataset.bind && el.dataset.bind.startsWith('params.')) renderEditor();
}

function refreshOutputs() {
  const d = UI.doc;
  const t = templateById(d.type);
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
  t.layout.forEach((item, i) => { if (item.kind === 'auto') { const el = host.querySelector(`[data-auto="${i}"]`); if (el) el.textContent = item.text(d); } });
  const ti = host.querySelector('[data-bind="title"]'); if (ti) ti.placeholder = t.autoTitle(d);
  const st = host.querySelector('[data-bind="subtitle"]'); if (st) st.placeholder = (t.autoSubtitle && t.autoSubtitle(d)) || 'عنوان فرعي (اختياري)';
}

function autoGrow(el) { el.style.height = 'auto'; el.style.height = Math.min(600, el.scrollHeight + 2) + 'px'; }
function autoGrowAll() { host.querySelectorAll('textarea.autogrow').forEach(autoGrow); }

/* ---------------- الحفظ التلقائي ---------------- */

function touched() {
  UI.dirty = true;
  setStatus();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1200);
}

function setStatus() { const el = $('dc-status'); if (el) el.innerHTML = statusHTML(); }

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
  UI.dirty = false; UI.saving = true; setStatus();
  try {
    const res = await DB.officeBatch(api.me(), [isNew ? { op: 'add', col: 'documents', id, data } : { op: 'update', col: 'documents', id, data }], 'saveDocument');
    UI.lastSaved = Date.now();
    if (res.result === 'local') api.toast('حُفظ على الجهاز وسيُرفع عند توفر الإنترنت', 'warning');
  } catch (err) {
    UI.dirty = true;
    if (isNew) UI.id = null;
    api.toast('تعذر الحفظ: ' + (err.message || err), 'error');
  } finally {
    UI.saving = false; setStatus();
    if (isNew && host && host.isConnected && UI.mode === 'edit') renderEditorKeepScroll();
  }
}

function renderEditorKeepScroll() {
  const y = window.scrollY;
  const active = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.bind : null;
  renderEditor();
  window.scrollTo({ top: y });
  if (active) { const el = host.querySelector(`[data-bind="${CSS.escape(active)}"]`); if (el) el.focus(); }
}

function flushSave() { if (UI.dirty) save(); }

/* ---------------- الطباعة والتصدير ---------------- */

function docFor(el) {
  if (el && el.dataset.id) { const r = rows.find(x => x._id === el.dataset.id); return r || null; }
  return UI.doc;
}

function printDocument(d) {
  const m = documentModel(d, api.settings());
  const area = $('print-area');
  area.innerHTML = modelHTML(m);
  let style = $('doc-page-style');
  if (!style) { style = document.createElement('style'); style.id = 'doc-page-style'; document.head.appendChild(style); }
  style.textContent = `@page { size: A4 ${m.orientation === 'portrait' ? 'portrait' : 'landscape'}; margin: 10mm; }`;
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
function exportExcel(d) {
  const bytes = buildXlsx(documentModel(d, api.settings()));
  download(bytes, fileNameOf(d) + '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

/* ---------------- تعديل الهيكل ---------------- */

function structural(fn) {
  fn(UI.doc);
  touched();
  const y = window.scrollY;
  renderEditor();
  window.scrollTo({ top: y });
}

const move = (arr, i, dir) => { const j = i + dir; if (j < 0 || j >= arr.length) return; [arr[i], arr[j]] = [arr[j], arr[i]]; };
const secOf = (el) => UI.doc.tables[el.dataset.key].sections[+el.dataset.si];

/** إضافة صفوف في آخر قسم (أو قسم جديد بلا عنوان) مع حذف الصفوف الفارغة */
function appendRows(key, newRows) {
  const tbl = UI.doc.tables[key];
  if (!tbl.sections.length) tbl.sections.push({ title: '', rows: [] });
  const sec = tbl.sections[tbl.sections.length - 1];
  sec.rows = sec.rows.filter(r => Object.values(r).some(v => String(v ?? '').trim() !== ''));
  sec.rows.push(...newRows);
}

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
      let unsub = null;
      unsub = DB.watchAttendance(v.from, v.to, (recs) => {
        if (unsub) { unsub(); unsub = null; } else setTimeout(() => unsub && unsub(), 0);
        const byDate = new Map();
        recs.filter(r => (Array.isArray(r.programs) ? r.programs : String(r.programs || '').split(' - ')).includes(v.program))
          .forEach(r => {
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
      }, (m) => { api.toast(m, 'error'); resolve(false); });
    })
  });
}

/* ---------------- الإجراءات ---------------- */

const ACTIONS = {
  'dc-new': (el) => {
    const d = newDocument(el.dataset.type, env());
    openEditor(d, null);
  },
  'dc-open': (el, e) => {
    if (e) e.preventDefault();
    const r = rows.find(x => x._id === el.dataset.id);
    if (r) openEditor(clone(r), r._id);
  },
  'dc-back': () => { flushSave(); UI.mode = 'list'; UI.doc = null; UI.id = null; renderList(); window.scrollTo({ top: 0 }); },
  'dc-save': async () => { UI.dirty = true; await save(); if (!UI.dirty) api.toast('تم الحفظ', 'success'); },
  'dc-print': (el) => { const d = docFor(el); if (d) printDocument(d); },
  'dc-word': async (el) => { const d = docFor(el); if (d) { await exportWord(d); api.toast('تم تنزيل ملف Word', 'success'); } },
  'dc-excel': (el) => { const d = docFor(el); if (d) { exportExcel(d); api.toast('تم تنزيل ملف Excel', 'success'); } },
  'dc-duplicate': (el) => {
    const src = docFor(el);
    if (!src) return;
    flushSave();
    const copy = payload(src);
    copy.title = copy.title ? copy.title + ' (نسخة)' : '';
    if (!copy.title) copy.subtitle = (copy.subtitle || '');
    copy.date = api.today();
    openEditor(copy, null);
    UI.dirty = true; save();
    api.toast('أُنشئت نسخة جديدة — عدّل فيها ما تريد', 'success');
  },
  'dc-delete': async (el) => {
    const id = el.dataset.id || UI.id;
    const r = rows.find(x => x._id === id) || UI.doc;
    if (!id || !r) return;
    if (!confirm(`حذف المستند "${titleOf(templateById(r.type), r)}" نهائياً؟`)) return;
    clearTimeout(saveTimer);
    await DB.officeBatch(api.me(), [{ op: 'delete', col: 'documents', id }], 'deleteDocument');
    if (UI.id === id) { UI.mode = 'list'; UI.doc = null; UI.id = null; UI.dirty = false; }
    renderList();
    api.toast('تم الحذف', 'success');
  },

  'dc-row-add': (el) => structural(() => { const s = secOf(el); s.rows.splice((el.dataset.ri === '' ? s.rows.length - 1 : +el.dataset.ri) + 1, 0, {}); }),
  'dc-row-del': (el) => structural(() => { const s = secOf(el); s.rows.splice(+el.dataset.ri, 1); }),
  'dc-row-up': (el) => structural(() => move(secOf(el).rows, +el.dataset.ri, -1)),
  'dc-row-down': (el) => structural(() => move(secOf(el).rows, +el.dataset.ri, 1)),
  'dc-sec-add': (el) => structural((d) => d.tables[el.dataset.key].sections.push({ title: '', rows: [{}] })),
  'dc-sec-del': (el) => {
    const s = secOf(el);
    if (s.rows.some(r => Object.values(r).some(v => String(v ?? '').trim())) && !confirm(`حذف "${s.title || 'هذا القسم'}" بكل صفوفه؟`)) return;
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
    if (!confirm(`حذف العمود "${col.label || ''}" وبياناته؟`)) return;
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
  },
  'dc-fill-attendance': () => fillAttendance()
};
