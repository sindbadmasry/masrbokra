/* =========================================================
   أدوات الواجهة المشتركة للأقسام المالية:
   قائمة بحث، توزيع المبلغ، المرفقات، عرض النماذج وطباعتها وتصديرها، فلتر الفترة
   ========================================================= */
import * as DB from '../data.js';
import { ORG_NAME, ORG, norm, parseNum, presetRange, linesTotal, isLive } from './ledger.js';
import { round2, sum, STATUS_LABELS } from '../finance.js';
import { DEFAULT_ITEMS } from './defaults.js';
import { sheetsOf } from './models.js';
import { buildWorkbook } from './workbook.js';
import { deliverXlsx } from '../xlsxpreview.js';
import { footerTextOf } from '../doctemplates.js';

const LAST = 'masrbokra-finance-last';
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function createUI(core) {
  const { S, UI, esc, money, today, thisMonth } = core;
  const ui = {};

  /* ---------------- البيانات مع قيم بديلة قبل الترقية ---------------- */
  ui.items = (kind, all) => (S.items.length ? S.items : DEFAULT_ITEMS).filter(i => (!kind || i.kind === kind) && (all || i.active !== false)).sort((a, b) => (+a.order || 0) - (+b.order || 0));
  ui.accounts = (all) => { const list = S.accounts.length ? S.accounts : [{ _id: 'cash', name: 'الخزنة', type: 'cash', openingBalance: +S.settings.openingBalance || 0, active: true }]; return list.filter(a => all || a.active !== false).sort((a, b) => (+a.order || 0) - (+b.order || 0)); };
  ui.projects = (all) => S.projects.filter(p => all || p.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  ui.parties = (role) => S.parties.filter(p => p.active !== false && (!role || (p.roles || []).includes(role))).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar'));
  ui.defaultAccount = () => { const id = S.settings.defaultAccountId; const list = ui.accounts(); return list.some(a => a._id === id) ? id : (list[0] || {})._id || 'cash'; };
  ui.data = () => Object.assign({}, S, { items: ui.items('', true), accounts: ui.accounts(true), settings: Object.assign({}, S.settings, { defaultAccountId: ui.defaultAccount() }) });
  ui.item = (id) => ui.items('', true).find(i => i._id === id);
  ui.funders = (projectId) => { const p = S.projects.find(x => x._id === projectId); return [...((p && p.funders) || []).map(f => [f.partyId, (S.parties.find(x => x._id === f.partyId) || { name: 'ممول محذوف' }).name]), [ORG, ORG_NAME]]; };
  ui.accountOptions = () => ui.accounts().map(a => [a._id, a.name]);
  ui.list = (name, fallback) => { const l = (S.lists || {})[name]; return Array.isArray(l) && l.length ? l : fallback; };
  ui.isClosed = (m) => S.periods.some(p => p._id === m && p.status === 'closed');

  /* ---------------- آخر اختيارات المستخدم على هذا الجهاز ---------------- */
  ui.last = () => { try { return JSON.parse(localStorage.getItem(LAST)) || {}; } catch (e) { return {}; } };
  ui.remember = (o) => { try { localStorage.setItem(LAST, JSON.stringify(Object.assign(ui.last(), o))); } catch (e) { /* */ } };
  ui.year = () => ui.last().year || today().slice(0, 4);
  /** الشهر المختار لشاشة: الشهر الحالي، أو آخر شهر من سنة العمل إذا كانت سنة سابقة */
  ui.month = (key) => UI[key] || (ui.year() === today().slice(0, 4) ? thisMonth() : `${ui.year()}-12`);

  /* ---------------- قائمة بحث أثناء الكتابة ---------------- */
  const combos = new Map();
  const comboRows = (c, q) => { const n = norm(q); return c.options().filter(([, l, s]) => !n || norm(l).includes(n) || norm(s).includes(n)).slice(0, 60); };
  /** options: () => [[id, label, sub]] */
  ui.combo = ({ id, options, value = '', text, placeholder = 'اكتب للبحث...', allowNew = false, onPick, label }) => {
    combos.set(id, { options, allowNew, onPick });
    const cur = options().find(([v]) => v && v === value);
    return `<div class="fin-combo"><input id="${id}" class="input-field" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="${id}-list" ${label ? `aria-label="${esc(label)}"` : ''} data-combo="${esc(cur ? cur[0] : '')}" value="${esc(cur ? cur[1] : text || '')}" placeholder="${esc(placeholder)}"><div class="fin-combo-list hidden" id="${id}-list" role="listbox"></div><small class="muted-note hidden" id="${id}-hint"></small></div>`;
  };
  ui.readCombo = (id) => { const el = document.getElementById(id); if (!el) return { id: '', text: '' }; return { id: el.dataset.combo || '', text: el.value.trim() }; };
  const showCombo = (el, all) => {
    const c = combos.get(el.id), box = document.getElementById(`${el.id}-list`);
    if (!c || !box) return;
    const rows = comboRows(c, all ? '' : el.value);
    box.innerHTML = rows.map(([v, l, s], i) => `<button type="button" role="option" tabindex="-1" data-v="${esc(v)}" class="${v === el.dataset.combo || (!all && !i) ? 'on' : ''}">${esc(l)}${s ? `<small>${esc(s)}</small>` : ''}</button>`).join('') || `<span class="muted-note">${c.allowNew ? 'اسم جديد: سيُضاف للدليل عند الحفظ' : 'لا توجد نتيجة'}</span>`;
    box.classList.remove('hidden');
    el.setAttribute('aria-expanded', 'true');
  };
  const hideCombo = (el) => { const box = document.getElementById(`${el.id}-list`); if (box) box.classList.add('hidden'); el.setAttribute('aria-expanded', 'false'); };
  const pick = (el, v) => {
    const c = combos.get(el.id), o = c && c.options().find(x => x[0] === v);
    if (!o) return;
    el.dataset.combo = v; el.value = o[1]; hideCombo(el); hint(el);
    if (c.onPick) c.onPick(v);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const hint = (el) => {
    const c = combos.get(el.id), h = document.getElementById(`${el.id}-hint`), q = norm(el.value);
    if (!h || !c) return;
    let t = '';
    // يظهر أثناء الكتابة لا عند الخروج، حتى لا يتحرك زر الحفظ لحظة الضغط عليه
    if (el.value.trim() && !el.dataset.combo && !c.options().some(([, l]) => norm(l) === q)) {
      const near = c.allowNew && q.length > 3 && c.options().find(([, l]) => { const n = norm(l); return n.includes(q) || q.includes(n) || n.split(' ').slice(0, 2).join(' ') === q.split(' ').slice(0, 2).join(' '); });
      t = !c.allowNew ? 'اختر من القائمة' : near ? `اسم جديد. يوجد اسم مشابه: ${near[1]}` : 'اسم جديد: سيُضاف للدليل عند الحفظ';
    }
    h.textContent = t; h.classList.toggle('hidden', !t);
  };
  document.addEventListener('focusin', (e) => { if (e.target.matches && e.target.matches('.fin-combo input')) { e.target.select(); showCombo(e.target, true); } });
  document.addEventListener('focusout', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('.fin-combo input')) return;
    const c = combos.get(el.id);
    if (c && !el.dataset.combo && el.value.trim()) { const m = c.options().find(([, l]) => norm(l) === norm(el.value)); if (m) pick(el, m[0]); }
    hideCombo(el); hint(el);
  });
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('.fin-combo input')) { e.target.dataset.combo = ''; showCombo(e.target); hint(e.target); } });
  // mousedown قبل فقدان التركيز، حتى يُحتسب الاختيار باللمس والماوس
  document.addEventListener('mousedown', (e) => { const b = e.target.closest && e.target.closest('.fin-combo-list button'); if (b) { e.preventDefault(); pick(b.closest('.fin-combo').querySelector('input'), b.dataset.v); } });
  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('.fin-combo input')) return;
    const box = document.getElementById(`${el.id}-list`), open = box && !box.classList.contains('hidden');
    if (e.key === 'Escape' && open) { hideCombo(el); e.stopPropagation(); return; }
    if (e.key === 'Enter') { const on = open && box.querySelector('.on'); if (on && el.value.trim()) { e.preventDefault(); pick(el, on.dataset.v); } return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!open) return showCombo(el, true);
    const all = [...box.querySelectorAll('button')], i = all.findIndex(b => b.classList.contains('on')), n = all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length];
    all.forEach(b => b.classList.toggle('on', b === n));
    if (n) n.scrollIntoView({ block: 'nearest' });
  }, true);

  /** حقل جهة داخل openForm: يختار من الدليل أو يضيف اسماً جديداً */
  ui.partyField = ({ id = 'party', label, value, text, roles, required, more }) => ({
    id, label, type: 'custom', required, more,
    html: () => ui.combo({ id: `of-f-${id}`, value, text, allowNew: true, placeholder: 'اكتب الاسم...', options: () => ui.parties().filter(p => !roles || (p.roles || []).some(r => roles.includes(r)) || p._id === value).map(p => [p._id, p.name, p.phone || '']) }),
    read: () => ui.readCombo(`of-f-${id}`), empty: (v) => !v.text
  });
  /** الجهة كما ستُحفظ. الاسم الجديد يُضاف للدليل في نفس الدفعة */
  ui.partyOps = (v, role) => {
    if (!v || !v.text) return { ops: [], partyId: '', party: '' };
    const found = v.id ? S.parties.find(p => p._id === v.id) : S.parties.find(p => norm(p.name) === norm(v.text));
    if (found) { const add = role && !(found.roles || []).includes(role); return { ops: add ? [{ op: 'update', col: 'parties', id: found._id, data: { roles: [...(found.roles || []), role] } }] : [], partyId: found._id, party: found.name }; }
    const id = DB.newId('parties');
    return { ops: [{ op: 'add', col: 'parties', id, data: { name: v.text, roles: role ? [role] : [], active: true } }], partyId: id, party: v.text };
  };

  /* ---------------- توزيع المبلغ: مشروع × بند × ممول ---------------- */
  /**
   * الحالة العادية سطر واحد بالمبلغ كله. «تقسيم» يفتح سطوراً، وأول سطر فارغ يأخذ الباقي.
   * total: () => المبلغ المطلوب توزيعه
   */
  ui.linesField = ({ id = 'lines', label = 'يُحمَّل على', value = [], total, kind = 'expense', suggestItem, optional, more }) => {
    const last = ui.last(), projects = ui.projects();
    const proj = (value[0] && value[0].projectId) || (projects.some(p => p._id === last.projectId) ? last.projectId : (projects.find(p => p._id === S.settings.defaultProjectId) || projects[0] || {})._id || '');
    const firstFunder = (pid) => { const p = S.projects.find(x => x._id === pid); return (p && (p.defaultFunderId || ((p.funders || [])[0] || {}).partyId)) || ORG; };
    let rows = value.length ? value.map(l => Object.assign({}, l, { amount: value.length > 1 ? l.amount : '' })) : [{ projectId: proj, itemId: suggestItem || '', funderId: firstFunder(proj), amount: '' }];
    let box = null;
    const popular = () => { const m = new Map(); S.transactions.slice(-400).forEach(t => (isLive(t) ? t.lines || [] : []).forEach(l => m.set(l.itemId, (m.get(l.itemId) || 0) + 1))); return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([x]) => ui.item(x)).filter(i => i && i.active !== false); };
    const itemOptions = () => ui.items(kind).map(i => [i._id, i.name, `${i.code ? i.code + ' — ' : ''}${i.group || ''}`]);
    const sync = () => rows.forEach((r, i) => {
      const it = document.getElementById(`${id}-i${i}`);
      if (!it) return;
      r.itemId = it.dataset.combo || '';
      const am = box.querySelector(`[data-ln-amount="${i}"]`); if (am) r.amount = parseNum(am.value);
      const p = box.querySelector(`[data-ln-project="${i}"]`); if (p && p.value !== r.projectId) { r.projectId = p.value; r.funderId = firstFunder(p.value); }
      const f = box.querySelector(`[data-ln-funder="${i}"]`); if (f && f.value) r.funderId = f.value;
    });
    const draw = () => {
      const split = rows.length > 1, pop = split ? [] : popular();
      box.innerHTML = rows.map((r, i) => {
        const fs = ui.funders(r.projectId);
        return `<div class="fin-line ${split ? 'split' : ''}">
          ${ui.combo({ id: `${id}-i${i}`, options: itemOptions, value: r.itemId, placeholder: 'البند: اكتب للبحث...', label: 'البند' })}
          ${!i && pop.length ? `<div class="fin-chips">${pop.map(p => `<button type="button" class="chip ${p._id === r.itemId ? 'on' : ''}" data-ln-pick="${esc(p._id)}">${esc(p.name)}</button>`).join('')}</div>` : ''}
          ${projects.length > 1 || (r.projectId && !projects.some(p => p._id === r.projectId)) ? `<select class="input-field" data-ln-project="${i}" aria-label="المشروع">${core.options([...(projects.some(p => p._id === r.projectId) || !r.projectId ? [] : [[r.projectId, 'مشروع موقوف']]), ...projects.map(p => [p._id, p.name])], r.projectId)}</select>` : ''}
          ${!split && fs.length <= 4 ? `<div class="fin-chips" role="group" aria-label="الممول">${fs.map(([v, l]) => `<button type="button" class="chip ${v === r.funderId ? 'on' : ''}" data-ln-fund="${esc(v)}">${esc(l)}</button>`).join('')}</div>` : `<select class="input-field" data-ln-funder="${i}" aria-label="الممول">${core.options(fs, r.funderId)}</select>`}
          ${split ? `<input class="input-field" inputmode="decimal" data-ln-amount="${i}" value="${esc(r.amount)}" placeholder="الباقي" aria-label="المبلغ"><button type="button" class="icon-btn mini" data-ln-del="${i}" aria-label="حذف السطر" style="color:var(--danger)"><i class="fas fa-times"></i></button>` : ''}
        </div>`;
      }).join('') + `<div class="fin-line-foot"><button type="button" class="btn btn-outline btn-sm" data-ln-add><i class="fas fa-code-branch"></i> ${split ? 'سطر آخر' : 'تقسيم على أكثر من جهة أو بند'}</button><span class="muted-note" data-ln-left></span></div>`;
      left();
    };
    const left = () => {
      const out = box.querySelector('[data-ln-left]');
      if (!out) return;
      if (rows.length < 2) { out.textContent = ''; return; }
      const t = round2(total()), used = sum(rows, r => +r.amount || 0), free = round2(t - used), blank = rows.some(r => r.amount === '');
      out.textContent = blank ? `الباقي ${free.toLocaleString('en-US')} يذهب للسطر الفارغ` : free ? `الفرق ${free.toLocaleString('en-US')}` : 'موزع بالكامل ✓';
      out.style.color = !blank && free ? 'var(--danger)' : '';
    };
    return {
      id, label, type: 'custom', wide: true, more, html: () => `<div id="${id}-box" class="fin-lines"></div>`,
      mount: () => {
        box = document.getElementById(`${id}-box`);
        draw();
        box.addEventListener('click', (e) => {
          const b = e.target.closest('button'); if (!b) return;
          if (b.dataset.lnPick) { rows[0].itemId = b.dataset.lnPick; draw(); }
          else if (b.dataset.lnFund) { sync(); rows[0].funderId = b.dataset.lnFund; draw(); }
          else if ('lnAdd' in b.dataset) { sync(); const r = rows[0], other = ui.funders(r.projectId).find(([v]) => v !== r.funderId); rows.push({ projectId: r.projectId, itemId: r.itemId, funderId: rows.length === 1 && other ? other[0] : r.funderId, amount: '' }); if (rows.length === 2) rows[0].amount = ''; draw(); const a = box.querySelector('[data-ln-amount="0"]'); if (a) a.focus(); }
          else if (b.dataset.lnDel) { sync(); rows.splice(+b.dataset.lnDel, 1); draw(); }
        });
        box.addEventListener('change', (e) => { sync(); if (e.target.dataset.lnProject !== undefined) draw(); });
        box.addEventListener('input', () => { sync(); left(); });
        document.getElementById('office-form').addEventListener('input', left);
      },
      /** { lines } أو { error } */
      read: () => {
        sync();
        const t = round2(total()), used = rows.filter(r => r.itemId || r.amount !== '');
        if (!used.length || (used.length === 1 && !used[0].itemId)) return { lines: [], error: optional ? '' : 'اختر البند' };
        if (optional && used.every(r => !r.projectId)) return { lines: [], error: '' };
        if (used.some(r => !r.itemId)) return { lines: [], error: 'اختر البند لكل سطر' };
        if (used.some(r => !r.projectId)) return { lines: [], error: 'أضف مشروعاً أولاً من الإعدادات ← المشاريع' };
        if (used.some(r => Number.isNaN(r.amount) || r.amount < 0)) return { lines: [], error: 'مبلغ غير صحيح في التوزيع' };
        const blank = used.filter(r => r.amount === ''), rest = round2(t - sum(used, r => +r.amount || 0));
        if (blank.length > 1) return { lines: [], error: 'اكتب مبلغ كل سطر، ويمكن ترك سطر واحد فارغاً للباقي' };
        const lines = used.map(r => ({ projectId: r.projectId, itemId: r.itemId, funderId: r.funderId || ORG, amount: r.amount === '' ? rest : round2(r.amount) })).filter(l => l.amount);
        if (rest < 0 || round2(linesTotal({ lines }) - t)) return { lines: [], error: `مجموع التوزيع لا يساوي المبلغ. الفرق ${rest}` };
        return { lines, error: '' };
      }
    };
  };

  /* ---------------- صور المستندات ---------------- */
  /** ضغط الصورة على الجهاز حتى تُحفظ داخل قاعدة البيانات وتعمل بدون إنترنت */
  async function compress(file) {
    if (file.type === 'application/pdf') {
      if (file.size > 640 * 1024) throw new Error('ملف PDF أكبر من 640 كيلوبايت. صوّر المستند بدلاً منه.');
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(file); });
      return { mime: file.type, data, size: data.length };
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('تعذر قراءة الصورة')); i.src = url; });
      for (const [max, q] of [[1400, 0.72], [1200, 0.6], [1000, 0.5], [800, 0.4]]) {
        const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        const data = c.toDataURL('image/jpeg', q).split(',')[1];
        if (data.length < 420000) return { mime: 'image/jpeg', data, size: data.length };
      }
    } finally { URL.revokeObjectURL(url); }
    throw new Error('الصورة كبيرة جداً');
  }
  ui.attachField = ({ id = 'files', label = 'صورة المستند (اختياري)', more } = {}) => {
    const files = [];
    return {
      id, label, type: 'custom', more, wide: true,
      html: () => `<div class="fin-attach"><label class="btn btn-outline btn-sm"><i class="fas fa-camera"></i> تصوير أو اختيار ملف<input type="file" id="${id}-in" accept="image/*,application/pdf" multiple class="visually-hidden"></label><div id="${id}-list" class="fin-thumbs"></div></div>`,
      mount: () => {
        const list = document.getElementById(`${id}-list`);
        const draw = () => { list.innerHTML = files.map((f, i) => `<span>${f.mime === 'image/jpeg' ? `<img src="data:image/jpeg;base64,${f.data}" alt="">` : '<i class="fas fa-file-pdf"></i>'}<button type="button" data-i="${i}" aria-label="حذف"><i class="fas fa-times"></i></button></span>`).join(''); };
        document.getElementById(`${id}-in`).addEventListener('change', async (e) => { for (const f of [...e.target.files]) { try { files.push(Object.assign(await compress(f), { name: f.name })); } catch (x) { core.ctx.toast(x.message, 'error'); } } e.target.value = ''; draw(); });
        list.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { files.splice(+b.dataset.i, 1); draw(); } });
      },
      read: () => files
    };
  };
  ui.attachOps = (files, ownerCol, ownerId) => (files || []).map(f => ({ op: 'add', col: 'attachments', data: Object.assign({ ownerCol, ownerId }, f) }));
  /** عرض مرفقات سجل، ومعها إضافة وحذف */
  ui.openAttachments = async (ownerCol, ownerId, title) => {
    const { ctx } = core, owner = (S[ownerCol] || []).find(x => x._id === ownerId);
    ctx.showLoader(true);
    let rows = [];
    try { rows = await DB.fetchOffice('attachments', ['ownerId', '==', ownerId]); } catch (e) { ctx.toast('تعذر تحميل المرفقات. تأكد من الاتصال.', 'error'); }
    ctx.showLoader(false);
    const field = ui.attachField({ label: 'إضافة مستند' });
    core.openForm({
      title: title || 'مستندات العملية', submitLabel: 'حفظ',
      fields: [{ id: 'cur', type: 'info', html: rows.length ? `<div class="fin-docs">${rows.map(a => `<figure>${a.mime === 'application/pdf' ? `<a href="data:application/pdf;base64,${a.data}" download="${esc(a.name || 'document.pdf')}"><i class="fas fa-file-pdf"></i> ${esc(a.name || 'PDF')}</a>` : `<img src="data:${esc(a.mime)};base64,${a.data}" alt="${esc(a.name || '')}">`}<button type="button" class="btn btn-outline btn-sm" data-action="fin-del-attach" data-id="${esc(a._id)}" data-col="${esc(ownerCol)}" data-owner="${esc(ownerId)}"><i class="fas fa-trash"></i> حذف</button></figure>`).join('')}</div>` : 'لا توجد مستندات محفوظة.' }, field],
      onSubmit: (v) => { if (!v.files.length) return false; return core.run([...ui.attachOps(v.files, ownerCol, ownerId), { op: 'update', col: ownerCol, id: ownerId, months: owner, data: { attachmentCount: rows.length + v.files.length } }], 'تم حفظ المستند'); }
    });
  };

  /* ---------------- عرض نموذج تقرير على الشاشة ---------------- */
  const cellHTML = (c, v) => {
    if (v === undefined || v === null || v === '') return '';
    if (c.type === 'money') return typeof v === 'number' ? `<span class="money ${v < 0 ? 'neg' : ''}">${v ? core.plain(v) : '-'}</span>` : esc(v);
    if (c.type === 'pct') return typeof v === 'number' ? `<span class="${v > 1 && c.bar ? 'neg' : ''}">${(v * 100).toFixed(1)}%</span>${c.bar ? `<i class="fin-bar"><b style="width:${Math.min(100, Math.max(0, v * 100))}%" class="${v > 1 ? 'over' : ''}"></b></i>` : ''}` : `<span class="neg">${esc(v)}</span>`;
    if (c.type === 'int') return typeof v === 'number' ? (v ? v.toLocaleString('en-US') : '-') : esc(v);
    if (c.type === 'date') return esc(core.ctx.fmtDate(v));
    return esc(v);
  };
  const right = (c) => ['money', 'int', 'pct', 'date'].includes(c.type) ? '' : ' class="t"';
  ui.modelHTML = (m, { max = 400 } = {}) => {
    const totals = (rows, c) => c.totalV !== undefined ? c.totalV : sum(rows, r => +r[c.key] || 0);
    const kpi = (k) => `<div class="stat-item"><span class="value small ${k.v < 0 ? 'neg' : ''}">${k.type === 'int' ? k.v : k.type === 'pct' ? (k.v * 100).toFixed(1) + '%' : money(k.v)}</span><span class="label">${esc(k.label)}</span></div>`;
    return `${m.kpis && m.kpis.length ? `<div class="office-summary four">${m.kpis.map(kpi).join('')}</div>` : ''}
      ${(m.params || []).filter(p => p.type === 'pct').map(p => `<p class="muted-note">${esc(p.label)}: <b>${+(p.v * 100).toFixed(2)}%</b></p>`).join('')}
      ${(m.tables || []).map(t => {
        const cols = t.columns, all = t.sections ? t.sections.flatMap(s => s.rows) : t.rows || [], ft = cols.findIndex(c => c.total), to = ft > 0 ? ft - 1 : 0;
        const tr = (r) => `<tr${r._go || r._id ? ` class="go" tabindex="0" data-action="fin-drill" data-go="${esc(JSON.stringify(r._go || { id: r._id }))}"` : ''}>${cols.map(c => `<td${right(c)} data-l="${esc(c.label)}">${cellHTML(c, r[c.key])}</td>`).join('')}</tr>`;
        const foot = (label, val, cls) => `<tr class="${cls}"><td class="t" colspan="${to + 1}">${esc(label)}</td>${cols.slice(to + 1).map(c => `<td>${val(c)}</td>`).join('')}</tr>`;
        return `${t.title ? `<h4 class="office-group">${esc(t.title)}</h4>` : ''}<div class="table-container"><table class="office-table fin-table ${cols.length > 8 ? 'wide' : ''}"><thead><tr>${cols.map(c => `<th${right(c)}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>
          ${!all.length ? `<tr><td colspan="${cols.length}" class="muted-note" style="padding:20px">لا توجد بيانات في هذه الفترة</td></tr>` : t.sections ? t.sections.map(s => `<tr class="sec"><td class="t" colspan="${cols.length}">${esc(s.title)}</td></tr>${s.rows.map(tr).join('')}${foot(`إجمالي ${s.title}`, c => c.total ? cellHTML(c, sum(s.rows, r => +r[c.key] || 0)) : '', 'sub')}`).join('') : all.slice(0, max).map(tr).join('')}</tbody>
          ${ft >= 0 && t.totalLabel !== false && all.length ? `<tfoot>${foot(t.totalLabel || 'الإجمالي', c => c.total ? cellHTML(c, totals(all, c)) : '', 'grand')}${(t.footer || []).map(f => foot(f.label, c => { const x = (f.cells || {})[c.key]; return x ? cellHTML(Object.assign({}, c, x.type ? { type: x.type } : {}), x.v) : ''; }, f.strong ? 'grand' : 'sub')).join('')}</tfoot>` : ''}</table></div>${all.length > max && !t.sections ? `<p class="muted-note">تظهر أول ${max} سطر من ${all.length}. ملف Excel يحتوي الكل.</p>` : ''}`;
      }).join('')}
      ${(m.notes || []).filter(Boolean).map(n => `<p class="muted-note">${esc(n)}</p>`).join('')}`;
  };
  ui.sheetsHTML = (m) => sheetsOf(m).map(s => `${m.sheets && m.sheets.length > 1 ? `<h3 class="fin-sheet-title">${esc(s.title)}${s.subtitle ? ` <small>${esc(s.subtitle)}</small>` : ''}</h3>` : ''}${ui.modelHTML(s)}`).join('');
  ui.printModel = (m) => core.printDoc(esc(m.title), sheetsOf(m).map(s => `${m.sheets ? `<h4>${esc(s.title)}</h4>` : ''}${s.subtitle ? `<p style="text-align:center">${esc(s.subtitle)}</p>` : ''}${ui.modelHTML(s, { max: 5000 })}${s.words ? `<p><b>${esc(s.words)}</b></p>` : ''}`).join(''), sheetsOf(m).some(s => s.portrait === false));

  /* ---------------- التصدير ---------------- */
  let logo = null;
  const getLogo = async () => { if (logo) return logo; try { const r = await fetch('images/doc-logo.png'); if (r.ok) logo = new Uint8Array(await r.arrayBuffer()); } catch (e) { /* بدون شعار */ } return logo; };
  ui.download = (bytes, name, mime = XLSX) => { const url = URL.createObjectURL(new Blob([bytes], { type: mime })), a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); };
  ui.excel = async (m) => {
    try {
      const signatures = S.settings.excelSignatures !== false;
      const sheets = sheetsOf(m).map(s => signatures ? s : Object.assign({}, s, { signatures: [] }));
      const bytes = buildWorkbook({ title: m.title, sheets, footer: footerTextOf(S.settings), theme: S.settings.excelTheme || 'navy' }, { logo: S.settings.excelLogo === false ? null : await getLogo() });
      const name = `${m.fileName.replace(/[\\/:*?"<>|]/g, '-')}.xlsx`;
      deliverXlsx(bytes, name, () => ui.download(bytes, name));
    } catch (e) { core.ctx.toast('تعذر إنشاء الملف: ' + e.message, 'error'); }
  };

  /* ---------------- فلتر الفترة ---------------- */
  const PRESETS = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'هذا الأسبوع'], ['month', 'هذا الشهر'], ['lastMonth', 'الشهر الماضي'], ['quarter', 'هذا الربع'], ['year', 'سنة العمل'], ['custom', 'فترة مخصصة']];
  ui.range = (def = 'month') => {
    const l = ui.last(), p = l.preset || def;
    if (p === 'custom') return { start: l.start || `${ui.year()}-01-01`, end: l.end || today() };
    if (p === 'year') return { start: `${ui.year()}-01-01`, end: `${ui.year()}-12-31` };
    const [start, end] = presetRange(p, today());
    return { start, end };
  };
  ui.rangeBar = (def = 'month') => { const p = ui.last().preset || def, r = ui.range(def); return `<div class="fin-range">${PRESETS.map(([k, l]) => `<button type="button" class="chip ${k === p ? 'on' : ''}" data-action="fin-preset" data-p="${k}">${l}</button>`).join('')}${p === 'custom' ? `<label>من <input type="date" class="input-field" data-fin-range="start" value="${esc(r.start)}"></label><label>إلى <input type="date" class="input-field" data-fin-range="end" value="${esc(r.end)}"></label>` : ''}</div>`; };
  document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.finRange; if (k && e.target.value) { ui.remember({ [k]: e.target.value }); core.refresh(); } });

  ui.empty = (text, action = '') => `<div class="fin-empty"><i class="fas fa-inbox"></i><p>${text}</p>${action}</div>`;
  ui.statusChip = (label, kind) => `<span class="badge ${{ ok: 'bg-approved', bad: 'bg-rejected', wait: 'bg-pending' }[kind] || 'bg-pending'}">${esc(label)}</span>`;
  ui.statusLabel = (s) => STATUS_LABELS[s] || s;
  return ui;
}
