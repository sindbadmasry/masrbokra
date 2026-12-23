/* =========================================================
   الأداء اليومي
   - نافذة «تسجيل الأداء اليومي»: الأنشطة والدروس مجمعة حسب المستوى/الوحدة،
     وتفاصيل الجلسة (الفترة، عدد الأولاد، الأساليب، الإنجازات، المعوقات، قصص النجاح).
   - شاشة «اختيارات الأداء» في الإعدادات: إضافة وتعديل وترتيب وإخفاء،
     واستيراد الاختيارات المستخلصة من تقارير الجمعية.
   ========================================================= */
import * as DB from './data.js';
import { KINDS, SOURCES } from './perflibrary.js';
import {
  kindOf, kindInfo, normText, choiceKey, choicesFor, groupChoices, groupNames, nextOrder, moveOps,
  librarySections, libraryMissing, usageCounts, usageOf, attendanceCount, GENERAL_LEVEL
} from './perflogic.js';
import { addDays, count } from './reportlogic.js';

let api = null;
const $ = (id) => document.getElementById(id);
const esc = (v) => api.esc(v);
const raw = () => api.getRaw() || {};
const allChoices = () => raw().activities || [];

const STORE = { program: 'mb_pf_program', session: 'mb_pf_session', open: 'mb_pf_open' };
const SESSIONS = [['صباحي', 'صباحي', 'fa-sun'], ['مسائي', 'مسائي', 'fa-moon']];
const PICK_KINDS = ['method', 'outcome', 'issue'];

/* ---------------- حالة نافذة التسجيل ---------------- */
const F = {
  program: '', date: '', openedOn: '', session: localStorage.getItem(STORE.session) || '',
  acts: new Map(),              // مفتاح النشاط ← { keyword, level }
  picks: { method: new Set(), outcome: new Set(), issue: new Set() },
  added: [],                    // أنشطة جديدة كتبها المدرس
  stories: [],                  // { student, progress, text }
  search: '',
  kidsTouched: false, kidsToken: 0,
  view: [],                     // الأنشطة المعروضة (تُشير إليها الأزرار برقمها)
  open: new Map(),              // البرنامج ← المجموعات المفتوحة
  history: null, historyAt: 0,  // آخر تنفيذ لكل نشاط خلال عام
  showAll: new Set()            // أنواع عُرضت كل اختياراتها
};

/* ---------------- حالة شاشة الإدارة ---------------- */
const M = { kind: 'activity', program: '', q: '', open: new Set() };

const actKey = (c) => `${normText(c.keyword)}|${normText(c.level || '')}`;
const dm = (iso) => { const [, m, d] = String(iso || '').split('-'); return d ? `${+d}/${+m}` : ''; };
const programInfo = (name) => {
  const list = api.programList();
  return list.find(p => p.name === name) || list.find(p => name && name.startsWith(p.name)) || { name, icon: 'fa-layer-group', color: '#64748b' };
};
const programNames = () => {
  const names = api.programNames();
  allChoices().forEach(c => { if (c.program && !names.includes(c.program)) names.push(c.program); });
  return names;
};
const progIcon = (name) => { const p = programInfo(name); return `<i class="fas ${p.icon}" style="color:${p.color}"></i>`; };

export function initPerf(a) {
  api = a;
  a.registerActions({
    'open-performance': () => openPerformance(),
    'pf-toggle': (el) => toggleChip(el),
    'pf-session': (el) => setSession(el.dataset.val),
    'pf-add-activity': () => addTyped(),
    'pf-added-del': (el) => { F.added.splice(+el.dataset.i, 1); renderAdded(); updateCounts(); },
    'pf-kids-fill': (el) => { const k = $('pf-kids'); if (k) { k.value = el.dataset.n; F.kidsTouched = true; } },
    'pf-story-add': () => { F.stories.push({ student: '', progress: '', text: '' }); renderStories(true); },
    'pf-story-del': (el) => { F.stories.splice(+el.dataset.i, 1); renderStories(); },
    'pf-showall': (el) => { F.showAll.add(el.dataset.kind); renderPicks(); },
    'pf-search-clear': () => { F.search = ''; const s = $('pf-act-search'); if (s) s.value = ''; filterActs(); },
    'submit-performance': () => submit(),
    'ch-kind': (el) => { M.kind = el.dataset.kind; M.program = ''; M.q = ''; const s = $('ch-search'); if (s) s.value = ''; renderChoicesAdmin(); },
    'ch-edit': (el) => editChoice(el.dataset.id),
    'ch-move': (el) => moveChoice(el.dataset.id, +el.dataset.dir),
    'ch-hide': (el) => toggleHidden(el.dataset.id),
    'ch-add': (el) => addChoicesForm(el.dataset),
    'ch-group': (el) => editGroup(el.dataset),
    'ch-import': () => importLibrary(),
    'ch-delete': (el) => deleteChoice(el.dataset.id)
  });

  $('perf-program').addEventListener('change', () => setProgram($('perf-program').value));
  $('perf-date').addEventListener('change', () => { F.date = $('perf-date').value; F.kidsTouched = false; refreshKids(); renderTodayNote(); });
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'pf-act-search') { F.search = t.value; filterActs(); }
    else if (t.id === 'pf-kids') F.kidsTouched = true;
    else if (t.dataset && t.dataset.story != null) { const s = F.stories[+t.dataset.story]; if (s) s[t.dataset.f] = t.value; }
    else if (t.id === 'ch-search') { M.q = t.value; renderChoiceList(); }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.story != null) { const s = F.stories[+t.dataset.story]; if (s) s[t.dataset.f] = t.value; }
    else if (t.id === 'ch-program') { M.program = t.value; renderChoiceList(); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target.id === 'pf-new-activity' || e.target.id === 'pf-new-level')) { e.preventDefault(); addTyped(); }
  });
  // حفظ حالة المجموعات المفتوحة بين إعادة الرسم
  document.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches) return;
    if (d.matches('.pf-group')) { const s = F.open.get(F.program); if (s) { if (d.open) s.add(d.dataset.level); else s.delete(d.dataset.level); } }
    else if (d.matches('.ch-prog')) { if (d.open) M.open.add(d.dataset.key); else M.open.delete(d.dataset.key); }
  }, true);
}

/* =========================================================
   نافذة تسجيل الأداء اليومي
   ========================================================= */

export function openPerformance() {
  const today = api.getLocalToday();
  if (!F.date || F.openedOn !== today) F.date = today;
  F.openedOn = today;
  $('perf-date').value = F.date;
  const sel = $('perf-program');
  const options = [...sel.options].map(o => o.value).filter(Boolean);
  if (!F.program || !options.includes(F.program)) {
    const last = localStorage.getItem(STORE.program);
    F.program = last && options.includes(last) ? last : '';
  }
  sel.value = F.program;
  renderForm();
  api.openModal('performance-modal');
  loadHistory();
}

/** يُستدعى عند وصول بيانات جديدة (اختيارات أو سجلات) والنافذة مفتوحة */
export function refreshPerformance() {
  if ($('performance-modal').style.display !== 'flex' || !F.program) return;
  renderActs();
  renderPicks();
  renderTodayNote();
}

function setProgram(p) {
  if (p === F.program) return;
  F.program = p;
  F.acts.clear();
  F.added = [];
  F.search = '';
  F.kidsTouched = false;
  // الأساليب والإنجازات العامة تبقى، والخاصة بالبرنامج السابق تُحذف
  PICK_KINDS.forEach(k => {
    const ok = new Set(choicesFor(allChoices(), k, p).map(c => c.keyword));
    [...F.picks[k]].forEach(v => { if (!ok.has(v)) F.picks[k].delete(v); });
  });
  F.stories.forEach(s => { s.progress = ''; });
  renderForm();
}

function setSession(v) {
  F.session = F.session === v ? '' : v;
  localStorage.setItem(STORE.session, F.session);
  document.querySelectorAll('#pf-session [data-val]').forEach(b => {
    const on = b.dataset.val === F.session;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function renderForm() {
  const body = $('perf-body');
  if (!F.program) {
    body.innerHTML = `<div class="pf-empty"><i class="fas fa-hand-pointer"></i><b>اختر البرنامج</b><span>تظهر أنشطته ودروسه مرتبة حسب المستوى أو الوحدة لتختار منها بضغطة</span></div>`;
    $('pf-submit-count').textContent = '';
    return;
  }
  const kind = (id) => kindInfo(id);
  body.innerHTML = `
    <div id="pf-today" class="pf-today hidden"></div>
    <section class="pf-sec">
      <div class="pf-sec-head">
        <span class="pf-sec-title"><i class="fas ${kind('activity').icon}"></i> الأنشطة والدروس المنفذة</span>
        <span class="pf-count" id="pf-act-count"></span>
      </div>
      <div class="pf-search">
        <i class="fas fa-search"></i>
        <input type="search" id="pf-act-search" class="input-field" placeholder="ابحث في أنشطة ${esc(F.program)}..." value="${esc(F.search)}" aria-label="بحث في الأنشطة">
      </div>
      <div id="pf-acts" class="pf-groups"></div>
      <div class="pf-add">
        <div class="pf-add-row">
          <input type="text" id="pf-new-activity" class="input-field" placeholder="نشاط غير موجود؟ اكتبه هنا" aria-label="نشاط جديد">
          <input type="text" id="pf-new-level" class="input-field" list="pf-levels-dl" placeholder="المستوى / الوحدة" aria-label="المستوى أو الوحدة" autocomplete="off">
          <button type="button" class="btn btn-outline primary" data-action="pf-add-activity" aria-label="إضافة النشاط"><i class="fas fa-plus"></i></button>
        </div>
        <datalist id="pf-levels-dl"></datalist>
        <div id="pf-added" class="pf-chips"></div>
      </div>
    </section>

    <section class="pf-sec">
      <div class="pf-sec-head"><span class="pf-sec-title"><i class="fas fa-clipboard-list"></i> تفاصيل الجلسة</span><small class="muted-note">اختياري — يظهر في التقارير</small></div>
      <div class="pf-row2">
        <div class="input-group">
          <label>الفترة</label>
          <div class="pf-seg" id="pf-session" role="group" aria-label="الفترة">
            ${SESSIONS.map(([v, l, i]) => `<button type="button" class="${F.session === v ? 'active' : ''}" aria-pressed="${F.session === v}" data-action="pf-session" data-val="${v}"><i class="fas ${i}"></i> ${l}</button>`).join('')}
          </div>
        </div>
        <div class="input-group">
          <label for="pf-kids">عدد الأولاد</label>
          <input type="number" id="pf-kids" class="input-field" min="0" step="1" inputmode="numeric" placeholder="—">
          <small id="pf-kids-hint" class="pf-hint"></small>
        </div>
      </div>
      ${pickFieldHTML('method')}
      ${pickFieldHTML('outcome', `<textarea id="pf-achievements" class="input-field" rows="2" placeholder="تفاصيل الإنجازات بكلماتك (اختياري): ماذا تعلم الأولاد؟ كيف تفاعلوا؟"></textarea>`)}
      <details class="pf-more" id="pf-issue-wrap">
        <summary><i class="fas ${kind('issue').icon}"></i> ${kind('issue').label} <span class="pf-badge" id="pf-issue-n"></span></summary>
        <div class="pf-chips" id="pf-issue"></div>
      </details>
      <details class="pf-more" id="pf-story-wrap">
        <summary><i class="fas ${kind('progress').icon}"></i> قصص النجاح وتقدم الطلاب <span class="pf-badge" id="pf-story-n"></span></summary>
        <div id="pf-stories"></div>
        <datalist id="pf-students-dl"></datalist>
      </details>
    </section>`;
  renderActs();
  renderPicks();
  renderStories();
  refreshKids();
  renderTodayNote();
  const a = $('pf-achievements');
  if (a) a.value = F.achievements || '';
  if (a) a.addEventListener('input', () => { F.achievements = a.value; });
}

function pickFieldHTML(kind, extra = '') {
  const k = kindInfo(kind);
  return `<div class="pf-field" id="pf-${kind}-wrap">
    <label><i class="fas ${k.icon}" style="color:${k.color}"></i> ${k.label}</label>
    <div class="pf-chips" id="pf-${kind}"></div>
    ${extra}
  </div>`;
}

/* ---------- الأنشطة ---------- */

/** المجموعات المفتوحة لبرنامج: المحفوظة من آخر تسجيل، وإلا كلها إن كانت قليلة، وإلا الأولى فقط */
function ensureOpen(program, groups, total) {
  if (F.open.has(program)) return F.open.get(program);
  let saved = null;
  try { saved = (JSON.parse(localStorage.getItem(STORE.open) || '{}') || {})[program]; } catch (e) { /* */ }
  const levels = saved && saved.length ? saved : (total <= 24 ? groups.map(g => g.level) : groups.slice(0, 1).map(g => g.level));
  F.open.set(program, new Set(levels));
  return F.open.get(program);
}

function lastDone(c) {
  return F.history ? F.history.get(`${F.program}|${normText(c.keyword)}`) || '' : '';
}

function renderActs() {
  const box = $('pf-acts');
  if (!box) return;
  const list = choicesFor(allChoices(), 'activity', F.program);
  F.view = list;
  const groups = groupChoices(list);
  const opened = ensureOpen(F.program, groups, list.length);
  box.innerHTML = groups.length ? groups.map(g => {
    const sel = g.items.filter(c => F.acts.has(actKey(c))).length;
    const done = g.items.filter(c => lastDone(c)).length;
    return `<details class="pf-group" data-level="${esc(g.level)}" ${opened.has(g.level) || sel ? 'open' : ''}>
      <summary>
        <span class="pf-gname">${esc(g.level)}</span>
        <span class="pf-gmeta">${sel ? `<b class="pf-gsel">${sel} ✓</b>` : ''}<small>${done ? `نُفّذ ${done} من ${g.items.length}` : g.items.length}</small></span>
      </summary>
      <div class="pf-chips">${g.items.map(c => actChipHTML(c)).join('')}</div>
    </details>`;
  }).join('')
    : `<div class="pf-noacts"><i class="fas fa-circle-info"></i> لا توجد أنشطة معرّفة لبرنامج ${esc(F.program)} بعد.
        ${api.isAdmin() ? 'أضفها من <b>الإعدادات ← اختيارات الأداء</b> (ومنها استيراد أنشطة التقارير)، أو' : ''} اكتب النشاط في الخانة بالأسفل.</div>`;
  const dl = $('pf-levels-dl');
  if (dl) dl.innerHTML = groupNames(allChoices(), 'activity', F.program).map(l => `<option value="${esc(l)}"></option>`).join('');
  renderAdded();
  updateCounts();
  filterActs();
}

function actChipHTML(c) {
  const i = F.view.indexOf(c);
  const last = lastDone(c);
  const on = F.acts.has(actKey(c));
  return `<button type="button" class="chip pf-chip ${on ? 'selected' : ''} ${last ? 'done' : ''}" aria-pressed="${on}" data-action="pf-toggle" data-kind="activity" data-i="${i}"${last ? ` title="آخر تنفيذ: ${esc(dm(last))}"` : ''}>${last ? '<i class="fas fa-check pf-done" aria-hidden="true"></i>' : ''}${esc(c.keyword)}</button>`;
}

function filterActs() {
  const q = normText(F.search);
  document.querySelectorAll('#pf-acts .pf-group').forEach(g => {
    let hits = 0;
    const inGroup = q && normText(g.dataset.level).includes(q);
    g.querySelectorAll('.pf-chip').forEach(ch => {
      const c = F.view[+ch.dataset.i];
      const hit = !q || inGroup || (c && normText(c.keyword).includes(q));
      ch.hidden = !hit;
      if (hit) hits++;
    });
    g.hidden = !hits;
    if (q && hits) g.open = true;
  });
  const none = $('pf-acts') && q && !document.querySelector('#pf-acts .pf-group:not([hidden])');
  let msg = $('pf-search-none');
  if (none && !msg && $('pf-acts')) {
    $('pf-acts').insertAdjacentHTML('beforeend', `<p id="pf-search-none" class="muted-note">لا نتائج. <button type="button" class="link-btn" data-action="pf-search-clear">مسح البحث</button> أو اكتب النشاط في الخانة بالأسفل.</p>`);
  } else if (!none && msg) msg.remove();
}

function toggleChip(el) {
  const kind = el.dataset.kind;
  let on;
  if (kind === 'activity') {
    const c = F.view[+el.dataset.i];
    if (!c) return;
    const k = actKey(c);
    on = !F.acts.has(k);
    if (on) F.acts.set(k, { keyword: c.keyword, level: c.level || '' }); else F.acts.delete(k);
  } else {
    const set = F.picks[kind];
    const v = el.dataset.val;
    on = !set.has(v);
    if (on) set.add(v); else set.delete(v);
  }
  el.classList.toggle('selected', on);
  el.setAttribute('aria-pressed', on ? 'true' : 'false');
  updateCounts();
}

function addTyped(silent) {
  const inp = $('pf-new-activity'), lv = $('pf-new-level');
  if (!inp) return;
  const keyword = inp.value.trim().replace(/\s+/g, ' ');
  const level = (lv ? lv.value.trim() : '').replace(/\s+/g, ' ');
  if (!keyword) { if (!silent) api.toast('اكتب اسم النشاط أولاً', 'warning'); return; }
  const key = choiceKey({ kind: 'activity', program: F.program, keyword });
  const existing = F.view.find(c => choiceKey(c) === key);
  if (existing) {
    F.acts.set(actKey(existing), { keyword: existing.keyword, level: existing.level || '' });
    renderActs();
    if (!silent) api.toast('هذا النشاط موجود بالقائمة وتم اختياره', 'info');
  } else if (!F.added.some(a => normText(a.keyword) === normText(keyword))) {
    F.added.push({ keyword, level });
    renderAdded();
  }
  inp.value = '';
  updateCounts();
  if (!silent) inp.focus();
}

function renderAdded() {
  const box = $('pf-added');
  if (!box) return;
  box.innerHTML = F.added.map((a, i) => `<span class="chip pf-chip selected pf-new">
      <i class="fas fa-plus-circle" aria-hidden="true"></i> ${esc(a.keyword)}${a.level ? ` <small>(${esc(a.level)})</small>` : ''}
      <button type="button" class="pf-x" data-action="pf-added-del" data-i="${i}" aria-label="إزالة ${esc(a.keyword)}"><i class="fas fa-times"></i></button>
    </span>`).join('');
  if (F.added.length) box.insertAdjacentHTML('afterbegin', '<small class="pf-hint">تُضاف لقائمة أنشطة البرنامج عند الحفظ:</small>');
}

function updateCounts() {
  const n = F.acts.size + F.added.length;
  const c = $('pf-act-count');
  if (c) c.textContent = n ? `${n} مختار` : '';
  $('pf-submit-count').textContent = n ? `(${count(n, 'activity')})` : '';
  document.querySelectorAll('#pf-acts .pf-group').forEach(g => {
    const sel = [...g.querySelectorAll('.pf-chip.selected')].length;
    const meta = g.querySelector('.pf-gsel');
    if (sel && !meta) g.querySelector('.pf-gmeta').insertAdjacentHTML('afterbegin', `<b class="pf-gsel">${sel} ✓</b>`);
    else if (meta) { if (sel) meta.textContent = `${sel} ✓`; else meta.remove(); }
  });
  const iss = $('pf-issue-n');
  if (iss) iss.textContent = F.picks.issue.size || '';
  const st = $('pf-story-n');
  if (st) st.textContent = F.stories.length || '';
}

/* ---------- الأساليب والإنجازات والمعوقات ---------- */

const PICK_LIMIT = 10;

function renderPicks() {
  PICK_KINDS.forEach(kind => {
    const box = $(`pf-${kind}`);
    if (!box) return;
    const list = choicesFor(allChoices(), kind, F.program);
    const wrap = $(`pf-${kind}-wrap`);
    if (wrap && kind !== 'outcome') wrap.classList.toggle('hidden', !list.length);
    // القائمة الطويلة: أول 10 (الخاصة بالبرنامج أولاً) والمختار دائماً، والباقي بزر «أخرى»
    const all = kind === 'issue' || F.showAll.has(kind) || list.length <= PICK_LIMIT + 2;
    const shown = all ? list : list.filter((c, i) => i < PICK_LIMIT || F.picks[kind].has(c.keyword));
    box.innerHTML = shown.map(c => {
      const on = F.picks[kind].has(c.keyword);
      return `<button type="button" class="chip pf-chip sm ${on ? 'selected' : ''}" aria-pressed="${on}" data-action="pf-toggle" data-kind="${kind}" data-val="${esc(c.keyword)}">${esc(c.keyword)}</button>`;
    }).join('') + (all ? '' : `<button type="button" class="chip pf-chip sm pf-showall" data-action="pf-showall" data-kind="${kind}"><i class="fas fa-ellipsis"></i> ${list.length - shown.length} أخرى</button>`);
  });
  if (F.picks.issue.size) { const w = $('pf-issue-wrap'); if (w) w.open = true; }
  updateCounts();
}

/* ---------- قصص النجاح ---------- */

function studentLabel(s) { return `${s.name} (${s.id})`; }

function renderStories(focusLast) {
  const box = $('pf-stories');
  if (!box) return;
  const progress = choicesFor(allChoices(), 'progress', F.program);
  box.innerHTML = F.stories.map((s, i) => `
    <div class="pf-story">
      <input type="text" class="input-field" list="pf-students-dl" data-story="${i}" data-f="student" value="${esc(s.student)}" placeholder="اسم الطالب أو كوده" aria-label="الطالب" autocomplete="off">
      <select class="input-field" data-story="${i}" data-f="progress" aria-label="نوع التقدم">
        <option value="">نوع التقدم...</option>
        ${progress.map(c => `<option value="${esc(c.keyword)}" ${s.progress === c.keyword ? 'selected' : ''}>${esc(c.keyword)}</option>`).join('')}
      </select>
      <input type="text" class="input-field pf-story-text" data-story="${i}" data-f="text" value="${esc(s.text)}" placeholder="تفاصيل (اختياري)" aria-label="تفاصيل">
      <button type="button" class="icon-btn danger" data-action="pf-story-del" data-i="${i}" aria-label="حذف القصة"><i class="fas fa-times"></i></button>
    </div>`).join('')
    + `<button type="button" class="btn btn-outline btn-sm" data-action="pf-story-add"><i class="fas fa-plus"></i> ${F.stories.length ? 'قصة أخرى' : 'إضافة قصة نجاح'}</button>`
    + (F.stories.length ? '' : '<p class="muted-note">طالب تقدّم مستواه أو أتقن مهارة؟ سجّله هنا ليظهر في «قصص النجاح» بالتقارير.</p>');
  const dl = $('pf-students-dl');
  if (dl && !dl.children.length) {
    dl.innerHTML = (raw().students || []).filter(s => s.active !== false && s.name)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'))
      .map(s => `<option value="${esc(studentLabel(s))}"></option>`).join('');
  }
  if (F.stories.length) { const w = $('pf-story-wrap'); if (w) w.open = true; }
  if (focusLast) { const ins = box.querySelectorAll('[data-f="student"]'); if (ins.length) ins[ins.length - 1].focus(); }
  updateCounts();
}

function resolveStory(s) {
  const typed = String(s.student || '').trim();
  if (!typed) return null;
  const students = raw().students || [];
  const m = typed.match(/\(([^()]+)\)\s*$/);
  const byCode = m ? students.find(x => String(x.id) === m[1].trim()) : students.find(x => String(x.id) === typed);
  const st = byCode || students.find(x => normText(x.name) === normText(typed));
  return { studentId: st ? String(st.id) : '', name: st ? st.name : typed, progress: s.progress || '', text: String(s.text || '').trim() };
}

/* ---------- عدد الأولاد من كشف الحضور ---------- */

async function refreshKids() {
  const hint = $('pf-kids-hint');
  if (!hint || !F.program || !F.date) return;
  const token = ++F.kidsToken;
  const { start, end } = api.getRange();
  let n;
  if (start && end && F.date >= start && F.date <= end) n = attendanceCount(raw().attendance || [], F.date, F.program);
  else {
    hint.textContent = '...';
    const res = await DB.fetchAttendance(F.date, F.date, { timeout: 3000 });
    if (token !== F.kidsToken) return;
    n = attendanceCount(res.rows, F.date, F.program);
  }
  const kids = $('pf-kids');
  if (!kids) return;
  if (n > 0) {
    if (!F.kidsTouched && !kids.value) { kids.value = n; }
    hint.innerHTML = `في كشف الحضور: <b>${n}</b>${String(kids.value) !== String(n) ? ` <button type="button" class="link-btn" data-action="pf-kids-fill" data-n="${n}">استخدمه</button>` : ''}`;
  } else hint.textContent = 'لا يوجد كشف حضور للبرنامج في هذا اليوم';
}

/* ---------- تنبيه: سُجل أداء لنفس البرنامج اليوم ---------- */

function renderTodayNote() {
  const box = $('pf-today');
  if (!box) return;
  const { start, end } = api.getRange();
  const inRange = start && end && F.date >= start && F.date <= end;
  const same = inRange ? (raw().performance || []).filter(r => r.date === F.date && r.program === F.program) : [];
  box.classList.toggle('hidden', !same.length);
  if (same.length) {
    const names = [...new Set(same.map(r => r.teacher).filter(Boolean))];
    box.innerHTML = `<i class="fas fa-circle-info"></i> سُجّل أداء ${esc(F.program)} في هذا اليوم ${count(same.length, 'time', 'acc')}${names.length ? ` (${esc(names.join('، '))})` : ''}. سجّل مرة أخرى فقط إذا كانت جلسة مختلفة.`;
  }
}

/* ---------- ما نُفّذ من المنهج خلال عام ---------- */

async function loadHistory(force) {
  if (!force && F.history && Date.now() - F.historyAt < 10 * 60 * 1000) return;
  const end = api.getLocalToday();
  F.historyAt = Date.now();
  const res = await DB.fetchPerformance(addDays(end, -365), end, { timeout: 5000 });
  const map = F.history || new Map();
  res.rows.forEach(r => (Array.isArray(r.items) ? r.items : []).forEach(it => {
    if (!it || !it.keyword) return;
    const k = `${r.program}|${normText(it.keyword)}`;
    if (!map.has(k) || map.get(k) < r.date) map.set(k, r.date);
  }));
  F.history = map;
  refreshPerformance();
}

/* ---------- الحفظ ---------- */

async function submit() {
  const date = $('perf-date').value, program = $('perf-program').value;
  if (!date || !program) return api.toast('يرجى اختيار التاريخ والبرنامج.', 'warning');
  if ($('pf-new-activity') && $('pf-new-activity').value.trim()) addTyped(true);
  const chosen = [...F.acts.values()];
  const items = [...chosen, ...F.added.map(a => ({ keyword: a.keyword, level: a.level || '' }))];
  if (!items.length) return api.toast('اختر نشاطاً واحداً على الأقل من القائمة، أو اكتب نشاطاً جديداً.', 'warning');
  const kidsEl = $('pf-kids');
  const kids = kidsEl && kidsEl.value !== '' ? Number(kidsEl.value) : null;
  if (kids != null && (!(kids >= 0) || kids > 1000)) return api.toast('عدد الأولاد غير صحيح', 'warning');
  const incomplete = F.stories.filter(s => !String(s.student || '').trim() && (s.progress || String(s.text || '').trim()));
  if (incomplete.length) return api.toast('اكتب اسم الطالب في قصة النجاح أو احذفها', 'warning');

  const all = allChoices();
  const newActivities = [];
  F.added.forEach(a => {
    if (all.some(c => choiceKey(c) === choiceKey({ kind: 'activity', program, keyword: a.keyword }))) return;
    const order = nextOrder(all.concat(newActivities.map(n => Object.assign({ kind: 'activity', program }, n))), 'activity', program, a.level);
    newActivities.push({ keyword: a.keyword, level: a.level || '', order });
  });

  api.showLoader(true);
  try {
    const res = await DB.submitPerformance(api.me(), {
      date, program, items,
      notes: $('prog-notes').value.trim(),
      session: F.session,
      kids,
      methods: [...F.picks.method], outcomes: [...F.picks.outcome], issues: [...F.picks.issue],
      stories: F.stories.map(resolveStory).filter(Boolean),
      achievements: (F.achievements || '').trim(),
      newActivities
    });
    api.afterSubmit(res, `تم تسجيل الأداء: ${count(items.length, 'activity')} في ${program}`);
    rememberOpen(program, items);
    if (F.history) items.forEach(i => F.history.set(`${program}|${normText(i.keyword)}`, date));
    localStorage.setItem(STORE.program, program);
    resetForm();
    api.closeModal('performance-modal');
  } catch (e) {
    api.toast(e.message || 'حدث خطأ أثناء الحفظ', 'error');
  }
  api.showLoader(false);
}

function rememberOpen(program, items) {
  try {
    const all = JSON.parse(localStorage.getItem(STORE.open) || '{}') || {};
    const levels = new Set(items.map(i => String(i.level || '').trim() || GENERAL_LEVEL));
    all[program] = [...levels];
    localStorage.setItem(STORE.open, JSON.stringify(all));
    F.open.set(program, new Set(levels));
  } catch (e) { /* */ }
}

function resetForm() {
  F.acts.clear();
  F.added = [];
  PICK_KINDS.forEach(k => F.picks[k].clear());
  F.stories = [];
  F.achievements = '';
  F.search = '';
  F.kidsTouched = false;
  $('prog-notes').value = '';
  renderForm();
}

/* =========================================================
   الإعدادات: إدارة اختيارات الأداء
   ========================================================= */

export function renderChoicesAdmin() {
  const box = $('choices-admin');
  if (!box || !api.isAdmin()) return;
  const all = allChoices().filter(c => c && c.keyword);
  const visible = all.filter(c => !c.hidden).length;
  $('ch-total').textContent = count(all.length, 'choice');
  const missing = libraryMissing(all);
  $('ch-banner').innerHTML = missing ? `
    <div class="ch-banner">
      <i class="fas fa-wand-magic-sparkles"></i>
      <div><b>جاهز للإضافة من تقارير الجمعية: ${count(missing, 'choice')}</b>
      <small>استُخلصت من ${esc(SOURCES.annual)} و${esc(SOURCES.brooke)} و${esc(SOURCES.camp)}: أنشطة كل برنامج بمستوياتها ووحداتها، والأساليب والإنجازات والمعوقات وأنواع التقدم.</small></div>
      <button class="btn btn-primary btn-sm" data-action="ch-import"><i class="fas fa-file-import"></i> استيراد</button>
    </div>` : '';
  $('ch-kinds').innerHTML = KINDS.map(k => {
    const n = all.filter(c => kindOf(c) === k.id).length;
    return `<button type="button" class="ch-kind ${M.kind === k.id ? 'active' : ''}" role="tab" aria-selected="${M.kind === k.id}" data-action="ch-kind" data-kind="${k.id}">
      <i class="fas ${k.icon}" style="color:${k.color}"></i><span>${k.label}</span><b>${n}</b></button>`;
  }).join('');
  const sel = $('ch-program');
  const progs = programNames();
  const opts = M.kind === 'activity'
    ? [['', 'كل البرامج'], ...progs.map(p => [p, p])]
    : [['', 'كل البرامج'], ['*', 'العامة لكل البرامج'], ...progs.map(p => [p, `خاصة ببرنامج ${p}`])];
  if (!opts.some(o => o[0] === M.program)) M.program = '';
  sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}" ${v === M.program ? 'selected' : ''}>${esc(l)}</option>`).join('');
  $('ch-hint').textContent = `${kindInfo(M.kind).hint}. ${visible === all.length ? '' : `المخفي لا يظهر للمدرس لكنه يبقى في السجلات والتقارير.`}`;
  renderChoiceList();
}

function renderChoiceList() {
  const box = $('ch-list');
  if (!box) return;
  const all = allChoices().filter(c => c && c.keyword);
  const usage = usageCounts(raw().performance || []);
  const q = normText(M.q);
  const kind = M.kind;
  const scopes = [];
  if (kind === 'activity') {
    const progs = M.program ? [M.program] : programNames().filter(p => all.some(c => kindOf(c) === 'activity' && c.program === p));
    progs.forEach(p => scopes.push({ key: p, program: p, title: p }));
  } else {
    if (!M.program || M.program === '*') scopes.push({ key: '*', program: '', title: 'عامة لكل البرامج' });
    const progs = M.program && M.program !== '*' ? [M.program] : (M.program ? [] : programNames().filter(p => all.some(c => kindOf(c) === kind && c.program === p)));
    progs.forEach(p => scopes.push({ key: p, program: p, title: `خاصة ببرنامج ${p}` }));
  }
  const single = scopes.length === 1;
  let shown = 0;
  const html = scopes.map(sc => {
    const items = choicesFor(all, kind, sc.program, { includeHidden: true, general: false })
      .filter(c => !q || normText(c.keyword).includes(q) || normText(c.level).includes(q));
    if (!items.length && (q || !single)) return '';
    shown += items.length;
    const groups = groupChoices(items);
    const hidden = items.filter(c => c.hidden).length;
    const body = groups.length ? groups.map(g => groupHTML(g, kind, sc.program, usage)).join('')
      : `<p class="muted-note">لا توجد ${esc(kindInfo(kind).label)} ${sc.program ? `لبرنامج ${esc(sc.program)}` : 'عامة'} بعد.</p>`;
    const add = `<button type="button" class="btn btn-outline btn-sm ch-addgroup" data-action="ch-add" data-kind="${kind}" data-program="${esc(sc.program)}" data-level=""><i class="fas fa-plus"></i> ${kind === 'activity' ? 'نشاط أو مجموعة جديدة' : 'إضافة'}</button>`;
    const open = single || !!q || M.open.has(sc.key);
    return `<details class="ch-prog" data-key="${esc(sc.key)}" ${open ? 'open' : ''}>
      <summary>
        <span class="ch-ptitle">${sc.program ? progIcon(sc.program) : `<i class="fas fa-globe" style="color:#0891b2"></i>`} ${esc(sc.title)}</span>
        <span class="ch-pmeta">${count(items.length, 'choice')} · ${count(groups.length, 'group')}${hidden ? ` · ${hidden} مخفي` : ''}</span>
      </summary>
      <div class="ch-pbody">${body}${add}</div>
    </details>`;
  }).join('');
  box.innerHTML = html || `<div class="ch-empty"><i class="fas fa-inbox"></i><p>${q ? 'لا نتائج للبحث' : `لا توجد ${esc(kindInfo(kind).label)} بعد`}</p>
    ${q ? '' : `<button class="btn btn-primary btn-sm" data-action="ch-import"><i class="fas fa-file-import"></i> استيراد من تقارير الجمعية</button>`}</div>`;
}

function groupHTML(g, kind, program, usage) {
  const dsGroup = `data-kind="${kind}" data-program="${esc(program)}" data-level="${esc(g.level)}"`;
  return `<div class="ch-group">
    <div class="ch-ghead">
      <span class="ch-gname">${esc(g.level)}</span><small>${g.items.length}</small>
      <span class="ch-gbtns">
        <button type="button" class="icon-btn" data-action="ch-add" ${dsGroup} title="إضافة لهذه المجموعة" aria-label="إضافة إلى ${esc(g.level)}"><i class="fas fa-plus"></i></button>
        <button type="button" class="icon-btn" data-action="ch-group" ${dsGroup} title="تعديل المجموعة" aria-label="تعديل مجموعة ${esc(g.level)}"><i class="fas fa-pen"></i></button>
      </span>
    </div>
    <div class="ch-items">${g.items.map((c, i) => {
      const use = usageOf(usage, c);
      return `<div class="ch-item ${c.hidden ? 'is-hidden' : ''}">
        <button type="button" class="ch-name" data-action="ch-edit" data-id="${esc(c._id)}" title="تعديل">${esc(c.keyword)}${c.hidden ? ' <span class="ch-tag">مخفي</span>' : ''}</button>
        ${use ? `<span class="ch-use" title="عدد مرات اختياره في فترة التقارير المحددة">${use}×</span>` : ''}
        <span class="ch-btns">
          <button type="button" class="icon-btn" data-action="ch-move" data-id="${esc(c._id)}" data-dir="-1" aria-label="تحريك لأعلى" ${i === 0 ? 'disabled' : ''}><i class="fas fa-arrow-up"></i></button>
          <button type="button" class="icon-btn" data-action="ch-move" data-id="${esc(c._id)}" data-dir="1" aria-label="تحريك لأسفل" ${i === g.items.length - 1 ? 'disabled' : ''}><i class="fas fa-arrow-down"></i></button>
          <button type="button" class="icon-btn" data-action="ch-hide" data-id="${esc(c._id)}" aria-label="${c.hidden ? 'إظهار' : 'إخفاء'}" title="${c.hidden ? 'إظهار في نافذة الأداء' : 'إخفاء من نافذة الأداء'}"><i class="fas ${c.hidden ? 'fa-eye-slash' : 'fa-eye'}"></i></button>
        </span>
      </div>`;
    }).join('')}</div>
  </div>`;
}

const findChoice = (id) => allChoices().find(c => c._id === id);

async function save(ops, message) {
  const res = await DB.saveChoices(api.me(), ops);
  if (message) api.afterSubmit(res, message);
  return res;
}

async function moveChoice(id, dir) {
  const c = findChoice(id);
  if (!c) return;
  const scope = choicesFor(allChoices(), kindOf(c), c.program || '', { includeHidden: true, general: false });
  const group = groupChoices(scope).find(g => g.items.some(x => x._id === id));
  const ops = group ? moveOps(group.items, id, dir, scope) : [];
  if (!ops.length) return;
  try { await save({ update: ops.map(u => ({ id: u.id, data: { order: u.order } })) }); } catch (e) { api.toast(e.message, 'error'); }
}

async function toggleHidden(id) {
  const c = findChoice(id);
  if (!c) return;
  try { await save({ update: [{ id, data: { hidden: !c.hidden } }] }, c.hidden ? `«${c.keyword}» يظهر الآن في نافذة الأداء` : `أُخفي «${c.keyword}» من نافذة الأداء`); } catch (e) { api.toast(e.message, 'error'); }
}

function programOptions(kind, withGeneral) {
  const list = programNames().map(p => [p, p]);
  return kind === 'activity' || !withGeneral ? list : [['', 'عام لكل البرامج'], ...list];
}

function editChoice(id) {
  const c = findChoice(id);
  if (!c) return;
  const kind = kindOf(c), k = kindInfo(kind);
  const usage = usageOf(usageCounts(raw().performance || []), c);
  api.openForm({
    title: `<i class="fas ${k.icon}" style="color:${k.color}"></i> تعديل ${esc(k.one)}`,
    fields: [
      { id: 'keyword', label: 'الاسم كما يظهر للمدرس', value: c.keyword, required: true },
      { id: 'level', label: kind === 'activity' ? 'المستوى / الوحدة' : 'التصنيف', value: c.level || '', suggest: groupNames(allChoices(), kind, c.program || ''), placeholder: GENERAL_LEVEL },
      { id: 'program', label: 'البرنامج', type: 'select', options: programOptions(kind, true), value: c.program || '' },
      { id: 'hidden', label: 'إخفاء من نافذة الأداء اليومي (يبقى في السجلات والتقارير)', type: 'checkbox', value: !!c.hidden },
      { id: 'about', type: 'info', html: `${usage ? `اختير ${count(usage, 'time', 'acc')} في فترة التقارير المحددة. ` : ''}تعديل الاسم لا يغيّر السجلات السابقة.
        <div style="margin-top:8px;"><button type="button" class="btn btn-sm ch-del" data-action="ch-delete" data-id="${esc(c._id)}"><i class="fas fa-trash"></i> حذف نهائياً</button></div>` }
    ],
    submitLabel: 'حفظ التعديل',
    onSubmit: async (v) => {
      const keyword = v.keyword.replace(/\s+/g, ' ').trim();
      const program = kind === 'activity' ? (v.program || c.program) : v.program;
      const level = v.level.replace(/\s+/g, ' ').trim();
      const dup = allChoices().find(x => x._id !== c._id && choiceKey(x) === choiceKey({ kind, program, keyword }));
      if (dup) throw new Error(`«${dup.keyword}» موجود بالفعل في ${dup.program || 'الاختيارات العامة'}`);
      const data = {};
      if (keyword !== c.keyword) data.keyword = keyword;
      if (level !== (c.level || '')) data.level = level;
      if (program !== (c.program || '')) data.program = program;
      if (!!v.hidden !== !!c.hidden) data.hidden = !!v.hidden;
      if (data.level != null || data.program != null) data.order = nextOrder(allChoices().filter(x => x._id !== c._id), kind, program, level);
      if (!Object.keys(data).length) return { message: 'لا تغييرات' };
      const res = await DB.saveChoices(api.me(), { update: [{ id: c._id, data }] });
      return { result: res, message: 'تم حفظ التعديل' };
    }
  });
}

async function deleteChoice(id) {
  const c = findChoice(id);
  if (!c || !confirm(`حذف «${c.keyword}» من الاختيارات نهائياً؟\nالسجلات السابقة لن تتأثر، ويمكنك إخفاؤه بدلاً من حذفه.`)) return;
  api.closeModal('office-modal');
  try { await save({ remove: [id] }, 'تم الحذف'); } catch (e) { api.toast(e.message, 'error'); }
}

function addChoicesForm(ds = {}) {
  const kind = ds.kind || M.kind;
  const k = kindInfo(kind);
  const program = ds.program != null && ds.program !== '' ? ds.program : (M.program && M.program !== '*' ? M.program : (kind === 'activity' ? (programNames()[0] || '') : ''));
  api.openForm({
    title: `<i class="fas ${k.icon}" style="color:${k.color}"></i> إضافة ${esc(k.label)}`,
    fields: [
      { id: 'program', label: 'البرنامج', type: 'select', options: programOptions(kind, true), value: program },
      { id: 'level', label: kind === 'activity' ? 'المستوى / الوحدة' : 'التصنيف', value: ds.level || '', suggest: groupNames(allChoices(), kind, program), placeholder: kind === 'activity' ? 'مثال: المستوى الأول، الوحدة الثانية...' : GENERAL_LEVEL },
      { id: 'keywords', label: 'الاختيارات (كل اختيار في سطر)', type: 'textarea', rows: 6, required: true, placeholder: kind === 'activity' ? 'درس 1: ...\nدرس 2: ...' : '' }
    ],
    submitLabel: 'إضافة',
    onSubmit: async (v) => {
      const lines = [...new Set(v.keywords.split(/\n+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean))];
      const prog = kind === 'activity' ? v.program : v.program;
      if (kind === 'activity' && !prog) throw new Error('اختر البرنامج');
      const level = v.level.replace(/\s+/g, ' ').trim();
      const existing = new Set(allChoices().map(choiceKey));
      const add = [];
      let skipped = 0;
      let order = nextOrder(allChoices(), kind, prog, level);
      lines.forEach(keyword => {
        const c = { kind, program: prog, level, keyword };
        const key = choiceKey(c);
        if (existing.has(key)) { skipped++; return; }
        existing.add(key);
        add.push(Object.assign(c, { order: order++ }));
      });
      if (!add.length) throw new Error('كل هذه الاختيارات موجودة بالفعل');
      const res = await DB.saveChoices(api.me(), { add });
      return { result: res, message: `أُضيف ${count(add.length, 'choice')}${skipped ? ` (${skipped} مكرر لم يُضف)` : ''}` };
    }
  });
}

function editGroup(ds) {
  const kind = ds.kind, program = ds.program || '', level = ds.level;
  const items = choicesFor(allChoices(), kind, program, { includeHidden: true, general: false }).filter(c => (String(c.level || '').trim() || GENERAL_LEVEL) === level);
  if (!items.length) return;
  const allHidden = items.every(c => c.hidden);
  api.openForm({
    title: `<i class="fas fa-folder-open"></i> مجموعة «${esc(level)}»`,
    fields: [
      { id: 'about', type: 'info', html: `${count(items.length, 'choice')} ${program ? `في برنامج ${esc(program)}` : 'عامة'}. التعديل لا يغيّر السجلات السابقة.` },
      { id: 'name', label: 'اسم المجموعة', value: level, required: true },
      { id: 'hidden', label: 'إخفاء المجموعة كلها من نافذة الأداء', type: 'checkbox', value: allHidden },
      { id: 'remove', label: '<span style="color:var(--danger)">حذف المجموعة وكل اختياراتها نهائياً</span>', type: 'checkbox', value: false }
    ],
    submitLabel: 'حفظ',
    onSubmit: async (v) => {
      if (v.remove) {
        if (!confirm(`حذف ${count(items.length, 'choice')} في مجموعة «${level}» نهائياً؟`)) return false;
        const res = await DB.saveChoices(api.me(), { remove: items.map(c => c._id) });
        return { result: res, message: 'تم حذف المجموعة' };
      }
      const name = v.name.replace(/\s+/g, ' ').trim();
      const update = [];
      items.forEach(c => {
        const data = {};
        if (name !== level) data.level = name;
        if (!!v.hidden !== !!c.hidden) data.hidden = !!v.hidden;
        if (Object.keys(data).length) update.push({ id: c._id, data });
      });
      if (!update.length) return { message: 'لا تغييرات' };
      const res = await DB.saveChoices(api.me(), { update });
      return { result: res, message: 'تم تعديل المجموعة' };
    }
  });
}

function sectionLabel(s) {
  const k = kindInfo(s.kind);
  return s.kind === 'activity' ? `${progIcon(s.program)} أنشطة ${esc(s.program)}` : `<i class="fas ${k.icon}" style="color:${k.color}"></i> ${esc(k.label)} ${s.program ? `— ${esc(s.program)}` : '(عامة)'}`;
}

function importLibrary() {
  const sections = librarySections(allChoices());
  const todo = sections.filter(s => s.add.length);
  if (!todo.length) {
    api.openForm({
      title: '<i class="fas fa-file-import"></i> الاستيراد من تقارير الجمعية',
      fields: [{ id: 'about', type: 'info', html: 'كل اختيارات المكتبة موجودة بالفعل. يمكنك إضافة غيرها يدوياً من زر «إضافة».' }],
      submitLabel: 'حسناً', onSubmit: () => false
    });
    return;
  }
  const total = todo.reduce((n, s) => n + s.add.length, 0);
  api.openForm({
    title: '<i class="fas fa-file-import"></i> الاستيراد من تقارير الجمعية',
    fields: [
      { id: 'about', type: 'info', html: `حُلّل ${esc(SOURCES.annual)} و${esc(SOURCES.brooke)} و${esc(SOURCES.camp)} إلى اختيارات جاهزة.
        الجديد ${count(total, 'choice')}، ولا يتكرر ما هو موجود بالفعل. اختر ما تريد إضافته:` },
      ...todo.map((s, i) => ({
        id: 'sec' + i, type: 'checkbox', value: true,
        label: `<span class="ch-imp"><b>${sectionLabel(s)}</b><small>${s.add.length} جديد${s.add.length === s.total ? '' : ` من ${s.total}`} · ${esc(s.groups.slice(0, 4).join('، '))}${s.groups.length > 4 ? '...' : ''}</small></span>`
      })),
      { id: 'reorder', type: 'checkbox', value: true, label: 'رتّب الاختيارات الموجودة بنفس ترتيب المكتبة' }
    ],
    submitLabel: 'استيراد المختار',
    onSubmit: async (v) => {
      const add = [], update = [];
      todo.forEach((s, i) => { if (v['sec' + i]) add.push(...s.add.map(it => Object.assign({}, it))); });
      if (v.reorder) sections.forEach(s => s.reorder.forEach(u => update.push({ id: u.id, data: { order: u.order } })));
      if (!add.length && !update.length) return { message: 'لم يُختر شيء' };
      const res = await DB.saveChoices(api.me(), { add, update });
      return { result: res, message: `تم استيراد ${count(add.length, 'choice')} من تقارير الجمعية` };
    }
  });
}

