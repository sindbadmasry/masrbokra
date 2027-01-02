/* =========================================================
   مركز الإعدادات المالية: كل ما في النظام يُضاف ويُعدَّل من هنا
   ========================================================= */
import * as DB from '../data.js';
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';
import { DEFAULT_ITEMS, ACCOUNT_TYPES, COST_REDUCING } from './defaults.js';

const TABS = [
  ['general', 'بيانات عامة وتوقيعات', 'fa-building'], ['projects', 'المشاريع والممولون', 'fa-diagram-project'], ['items', 'بنود المصروفات والإيرادات', 'fa-tags'], ['parties', 'الجهات والمتبرعون', 'fa-address-book'],
  ['accounts', 'الخزن والبنوك والعهد', 'fa-building-columns'], ['raise', 'الزيادة السنوية', 'fa-arrow-trend-up'], ['rates', 'الضرائب والتأمينات', 'fa-percent'], ['lists', 'القوائم والتصنيفات', 'fa-list-check'], ['rules', 'قواعد الحساب والتنبيهات', 'fa-sliders'],
  ['excel', 'شكل ملفات Excel', 'fa-file-excel'], ['cloud', 'Google Drive والإيميل', 'fa-cloud'], ['emails', 'إيميلات الجهات', 'fa-at'], ['import', 'استيراد من Excel', 'fa-file-import'], ['upgrade', 'الترقية والنسخ الاحتياطي', 'fa-database'], ['audit', 'سجل التعديلات', 'fa-clock-rotate-left']
];
const ROLES = { funder: 'ممول', donor: 'متبرع', supplier: 'مورد', government: 'جهة حكومية', contact: 'جهة مراسلات' };
const LISTS = [
  ['claims', 'بنود المطالبات المالية', F.CLAIM_CATEGORIES, 'تظهر للموظفين عند تقديم مطالبة'], ['requests', 'أنواع الطلبات الإدارية', F.REQUEST_TYPES, 'تظهر للموظفين عند تقديم طلب', ['سلفة']], ['methods', 'طرق الدفع', F.PAYMENT_METHODS, '', ['نقدي', 'شيك']],
  ['deductions', 'أنواع الخصومات', F.DEDUCTION_CATEGORIES, '', ['غياب', 'تأمينات', 'ضرائب']], ['bonuses', 'أنواع المكافآت والإضافات', F.BONUS_CATEGORIES, ''], ['assetStatus', 'حالات العهد', ['مستلمة', 'بالمخزن', 'تالفة', 'مفقودة', 'مرتجعة'], '']
];
const COLS = { transactions: 'حركة', receipts: 'إيصال', cheques: 'شيك', settlements: 'تسوية', budgets: 'ميزانية', projects: 'مشروع', items: 'بند', parties: 'جهة', accounts: 'حساب', employees: 'موظف', payrolls: 'كشف مرتبات', advances: 'سلفة', adjustments: 'خصم/مكافأة', claims: 'مطالبة', requests: 'طلب', periods: 'شهر', tripSheets: 'كشف سائق', brooke: 'كشف بروك', assets: 'عهدة', meta: 'إعدادات', correspondence: 'خطاب', students: 'طالب', attendance: 'كشف حضور', performance: 'أداء يومي', activities: 'اختيار منهج', leaves: 'إجازة' };
const ACTS = { add: 'إضافة', set: 'حفظ', update: 'تعديل', delete: 'حذف', void: 'إلغاء', bulk: 'عملية مجمعة' };
const FIELD = { amount: 'المبلغ', date: 'التاريخ', party: 'الجهة', partyName: 'الجهة', description: 'البيان', status: 'الحالة', voidReason: 'سبب الإلغاء', period: 'الشهر', category: 'البند', name: 'الاسم', accountId: 'الحساب', lines: 'التوزيع', allocations: 'توزيع الشيك', overrides: 'التعديل اليدوي', reason: 'السبب', baseSalary: 'الأساسي', raises: 'الزيادات السنوية', method: 'الطريقة', active: 'نشط', funders: 'الممولون', chequeNo: 'رقم الشيك', receiptNo: 'رقم الإيصال', openingBalance: 'الرصيد الافتتاحي', void: 'ملغي', studentIds: 'أكواد الطلاب', programs: 'البرامج', teacherNames: 'المدرسون', program: 'البرنامج', teacher: 'المدرس', kids: 'عدد الأولاد', items: 'الأنشطة', stories: 'قصص النجاح', keyword: 'النص', level: 'المستوى', newLevel: 'المستوى الجديد', shift: 'الفترة' };

export function initSettings(core) {
  const { S, UI, ui, esc, money, today, run, openForm, btn, mini, options, afterSave, ctx } = core;
  const { round2 } = F;
  const isAdmin = () => core.me().role === 'Admin';
  const fail = (e) => ctx.toast(e.message || 'حدث خطأ', 'error');
  const names = () => M.namesOf(ui.data());
  const q = (text) => { const t = L.norm(UI.setSearch); return !t || L.norm(text).includes(t); };
  const saveMeta = (data, msg = 'تم حفظ الإعدادات') => run([{ op: 'set', col: 'meta', id: 'finance', merge: true, data }], msg);
  /** البنود الافتراضية تُحفظ عند أول تعديل عليها */
  const seedOps = (col) => col === 'items' && !S.items.length ? DEFAULT_ITEMS.map(({ _id, ...data }) => ({ op: 'set', col: 'items', id: _id, data })) : col === 'accounts' && !S.accounts.length ? [{ op: 'set', col: 'accounts', id: 'cash', data: { name: 'الخزنة', type: 'cash', openingBalance: round2(S.settings.openingBalance), active: true, order: 1 } }, { op: 'set', col: 'meta', id: 'finance', merge: true, data: { defaultAccountId: 'cash' } }] : [];

  const usedBy = {
    items: (id) => S.transactions.filter(t => t.itemId === id || (t.lines || []).some(l => l.itemId === id)).length + S.budgets.filter(b => L.budgetByItem(b).has(id)).length,
    parties: (id) => S.transactions.filter(t => t.partyId === id || (t.lines || []).some(l => l.funderId === id)).length + S.receipts.filter(r => r.partyId === id).length + S.cheques.filter(c => c.partyId === id).length + S.projects.filter(p => (p.funders || []).some(f => f.partyId === id)).length,
    projects: (id) => S.transactions.filter(t => (t.lines || []).some(l => l.projectId === id)).length + S.budgets.filter(b => b.projectId === id).length + S.settlements.filter(s => s.projectId === id).length + S.cheques.filter(c => (c.allocations || []).some(a => a.projectId === id)).length,
    accounts: (id) => S.transactions.filter(t => (t.accountId || ui.defaultAccount()) === id || t.toAccountId === id).length + (id === ui.defaultAccount() ? 1 : 0)
  };
  const listOf = { items: () => ui.items('', true), accounts: () => ui.accounts(true), projects: () => ui.projects(true), parties: () => [...S.parties].sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')) };
  const rowBtns = (col, r) => `${mini('set-edit', 'fa-pen', 'تعديل', 'var(--primary)', `data-col="${col}" data-id="${esc(r._id)}"`)}${mini('set-toggle', r.active === false ? 'fa-eye' : 'fa-eye-slash', r.active === false ? 'تفعيل' : 'إيقاف', 'var(--text-muted)', `data-col="${col}" data-id="${esc(r._id)}"`)}${isAdmin() ? mini('set-delete', 'fa-trash', 'حذف', 'var(--danger)', `data-col="${col}" data-id="${esc(r._id)}"`) : ''}`;
  const card = (col, r, main, sub, side = '') => `<div class="fin-item ${r.active === false ? 'void' : ''}"><div class="fin-item-main"><b>${main}</b>${sub.filter(Boolean).map(s => `<small>${s}</small>`).join('')}</div><div class="fin-item-side">${side}<div class="fin-item-actions">${rowBtns(col, r)}</div></div></div>`;
  const search = () => `<input type="search" class="input-field" placeholder="بحث..." data-of-input="setSearch" value="${esc(UI.setSearch || '')}" aria-label="بحث">`;
  const kv = (rows) => `<div class="card">${rows.map(([k, v]) => `<div class="profile-row"><span>${k}</span><span>${v === undefined || v === '' ? '-' : v}</span></div>`).join('')}</div>`;

  /* ---------------- النماذج ---------------- */
  function projectForm(p) {
    const fs = ((p && p.funders) || []).map(f => ({ id: f.partyId, text: names().funder(f.partyId), pct: f.adminPct }));
    openForm({
      title: p ? `تعديل ${esc(p.name)}` : 'مشروع جديد', wide: true,
      fields: [
        { id: 'name', label: 'اسم المشروع', type: 'text', value: p ? p.name : '', required: true }, { id: 'code', label: 'الكود', type: 'text', value: p ? p.code || '' : '', dir: 'ltr' },
        { id: 'startDate', label: 'بداية المشروع', type: 'date', value: p ? p.startDate || '' : '' }, { id: 'endDate', label: 'نهاية المشروع', type: 'date', value: p ? p.endDate || '' : '' },
        { id: 'adminOn', label: 'تفعيل المصاريف الإدارية في هذا المشروع', type: 'checkbox', value: L.adminOn(p), wide: true },
        { id: 'funders', label: 'الممولون ونسبة المصاريف الإدارية', type: 'custom', wide: true, html: () => '<div id="pf-list"></div><small class="muted-note">الجمعية مضافة تلقائياً لكل مشروع بنسبة صفر. اكتب اسم ممول جديد وسيُضاف للدليل.</small>',
          mount: () => {
            const box = document.getElementById('pf-list');
            const read = () => fs.forEach((f, i) => { const c = ui.readCombo(`pf-${i}`), a = box.querySelector(`[data-pct="${i}"]`); if (a) { f.id = c.id; f.text = c.text; f.pct = a.value; } });
            const draw = () => { box.innerHTML = fs.map((f, i) => `<div class="fin-line split">${ui.combo({ id: `pf-${i}`, value: f.id, text: f.text, allowNew: true, placeholder: 'اسم الممول', label: 'الممول', options: () => ui.parties().map(x => [x._id, x.name, (x.roles || []).map(r => ROLES[r]).join('، ')]) })}<input class="input-field" inputmode="decimal" data-pct="${i}" value="${esc(f.pct ?? '')}" placeholder="النسبة %" aria-label="نسبة المصاريف الإدارية"><button type="button" class="icon-btn mini" data-del="${i}" aria-label="حذف" style="color:var(--danger)"><i class="fas fa-times"></i></button></div>`).join('') + '<button type="button" class="btn btn-outline btn-sm" data-add><i class="fas fa-plus"></i> ممول</button>'; };
            draw();
            box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; if ('add' in b.dataset) { read(); fs.push({ id: '', text: '', pct: '' }); draw(); } else if (b.dataset.del) { read(); fs.splice(+b.dataset.del, 1); draw(); } });
            box._read = read;
            // الإيقاف يخفي خانات النسب ويحتفظ بها لوقت التفعيل
            const on = document.getElementById('of-f-adminOn'), sync = () => box.classList.toggle('no-admin', !on.checked); on.addEventListener('change', sync); sync();
          }, read: () => { document.getElementById('pf-list')._read(); return fs; } },
        { id: 'itemIds', label: 'البنود المستخدمة في المشروع (اتركها فارغة لكل البنود)', type: 'custom', wide: true, more: true, html: () => `<div class="fin-checks" id="pf-items">${ui.items('expense').map(i => `<label class="inline-check"><input type="checkbox" value="${esc(i._id)}" ${p && (p.itemIds || []).includes(i._id) ? 'checked' : ''}> ${esc(i.name)}</label>`).join('')}</div>`, read: () => [...document.querySelectorAll('#pf-items input:checked')].map(x => x.value) }
      ],
      onSubmit: (v) => {
        const ops = [], funders = [];
        v.funders.filter(f => f.text).forEach((f, i) => { const pct = f.pct === '' || f.pct === undefined ? 0 : L.parseNum(f.pct); if (!(pct >= 0 && pct <= 100)) throw new Error(`نسبة غير صحيحة للممول ${f.text}`); const r = ui.partyOps(f, 'funder'); ops.push(...r.ops); if (funders.some(x => x.partyId === r.partyId)) throw new Error(`الممول ${f.text} مكرر`); funders.push({ partyId: r.partyId, adminPct: pct, order: i + 1 }); });
        const gone = ((p && p.funders) || []).find(f => !funders.some(x => x.partyId === f.partyId) && L.expenseLines(S.transactions, { projectId: p._id, funderId: f.partyId }).length);
        if (gone) throw new Error(`لا يمكن حذف ${names().funder(gone.partyId)}: عليه مصروفات في المشروع`);
        ops.push({ op: p ? 'update' : 'add', col: 'projects', id: p && p._id, data: { name: v.name, code: v.code, startDate: v.startDate, endDate: v.endDate, itemIds: v.itemIds, funders, adminOff: !v.adminOn, active: p ? p.active !== false : true } });
        return run(ops, 'تم حفظ المشروع');
      }
    });
  }
  const forms = {
    projects: projectForm,
    items: (r) => openForm({
      title: r ? 'تعديل بند' : 'بند جديد',
      fields: [{ id: 'name', label: 'اسم البند', type: 'text', value: r ? r.name : '', required: true }, { id: 'code', label: 'الكود', type: 'text', value: r ? r.code || '' : '', dir: 'ltr' }, { id: 'kind', label: 'النوع', type: 'select', options: [['expense', 'مصروف'], ['income', 'إيراد']], value: r ? r.kind : 'expense' },
        { id: 'group', label: 'المجموعة', type: 'text', value: r ? r.group || '' : '', suggest: [...new Set(ui.items('', true).map(i => i.group).filter(Boolean))] }, { id: 'order', label: 'الترتيب في التسوية', type: 'number', value: r ? r.order : Math.max(0, ...ui.items('expense', true).filter(i => +i.order < 900).map(i => +i.order || 0)) + 1 },
        { id: 'recurring', label: 'بند ثابت كل شهر (يُقترح في شبكة الشهر)', type: 'checkbox', value: r ? !!r.recurring : false }],
      onSubmit: (v) => { if (ui.items('', true).some(i => i._id !== (r && r._id) && i.kind === v.kind && L.norm(i.name) === L.norm(v.name))) throw new Error('يوجد بند بنفس الاسم'); return run([...seedOps('items'), { op: r ? 'update' : 'add', col: 'items', id: r && r._id, data: Object.assign(v, { order: +v.order || 0, active: r ? r.active !== false : true }) }], 'تم حفظ البند'); }
    }),
    parties: (r) => openForm({
      title: r ? 'تعديل جهة' : 'جهة جديدة',
      fields: [{ id: 'name', label: 'الاسم', type: 'text', value: r ? r.name : '', required: true }, { id: 'phone', label: 'التليفون', type: 'tel', value: r ? r.phone || '' : '', dir: 'ltr' }, ...Object.entries(ROLES).map(([k, l]) => ({ id: `r_${k}`, label: l, type: 'checkbox', value: r ? (r.roles || []).includes(k) : UI.setRole === k })), { id: 'notes', label: 'ملاحظات', type: 'textarea', value: r ? r.notes || '' : '' }],
      onSubmit: (v) => { const dup = S.parties.find(p => p._id !== (r && r._id) && L.norm(p.name) === L.norm(v.name)); if (dup) throw new Error(`الاسم مسجل من قبل: ${dup.name}`); return run([{ op: r ? 'update' : 'add', col: 'parties', id: r && r._id, data: { name: v.name, phone: v.phone, notes: v.notes, roles: Object.keys(ROLES).filter(k => v[`r_${k}`]), active: r ? r.active !== false : true } }], 'تم الحفظ'); }
    }),
    accounts: (r) => openForm({
      title: r ? 'تعديل حساب' : 'حساب جديد',
      fields: [{ id: 'name', label: 'اسم الحساب', type: 'text', value: r ? r.name : '', required: true }, { id: 'type', label: 'النوع', type: 'select', options: Object.entries(ACCOUNT_TYPES), value: r ? r.type : 'bank' },
        { id: 'openingBalance', label: 'الرصيد الافتتاحي (قبل أول حركة مسجلة)', type: 'number', min: 0, value: r ? r.openingBalance || 0 : 0 }, { id: 'bankName', label: 'اسم البنك', type: 'text', value: r ? r.bankName || '' : '', showIf: v => v.type === 'bank' }, { id: 'accountNumber', label: 'رقم الحساب', type: 'text', value: r ? r.accountNumber || '' : '', dir: 'ltr', showIf: v => v.type === 'bank' },
        { id: 'holderEmployeeId', label: 'صاحب العهدة', type: 'select', options: core.employeeOptions(), value: r ? r.holderEmployeeId || '' : '', showIf: v => v.type === 'custody' }, { id: 'def', label: 'الحساب الافتراضي للصرف والاستلام', type: 'checkbox', value: !!r && r._id === ui.defaultAccount() }],
      onSubmit: (v) => { const id = r ? r._id : DB.newId('accounts'), { def, ...data } = v; return run([...seedOps('accounts').filter(o => o.col !== 'meta' || !def), { op: r && S.accounts.length ? 'update' : 'set', col: 'accounts', id, data: Object.assign(data, { openingBalance: +v.openingBalance || 0, active: r ? r.active !== false : true, order: r ? r.order || 1 : ui.accounts(true).length + 1 }) }, ...(def ? [{ op: 'set', col: 'meta', id: 'finance', merge: true, data: { defaultAccountId: id } }] : [])], 'تم حفظ الحساب'); }
    })
  };
  function rateForm(i) {
    const rates = S.settings.rates || [], r = i === undefined ? Object.assign({}, rates[rates.length - 1], { from: '' }) : rates[i], br = [...(r.taxBrackets || [])].map(b => ({ upTo: b.upTo || '', pct: b.pct }));
    openForm({
      title: i === undefined ? 'نسب جديدة' : 'تعديل النسب', wide: true,
      fields: [{ id: 'i', type: 'info', html: 'أدخل الأرقام من منشور التأمينات وقانون الضرائب الساريين. النظام لا يفترض أي نسبة. النسب القديمة تبقى للشهور السابقة.' }, { id: 'from', label: 'سارية من', type: 'date', value: r.from || '', required: true },
        { id: 'employeeInsPct', label: 'حصة الموظف في التأمينات %', type: 'number', min: 0, value: r.employeeInsPct ?? '' }, { id: 'employerInsPct', label: 'حصة الجمعية في التأمينات %', type: 'number', min: 0, value: r.employerInsPct ?? '' },
        { id: 'insMin', label: 'الحد الأدنى للأجر التأميني', type: 'number', min: 0, value: r.insMin || '' }, { id: 'insMax', label: 'الحد الأقصى للأجر التأميني', type: 'number', min: 0, value: r.insMax || '' }, { id: 'personalExemption', label: 'الإعفاء الشخصي السنوي', type: 'number', min: 0, value: r.personalExemption || '' },
        { id: 'taxBrackets', label: 'شرائح ضريبة الدخل السنوية', type: 'custom', wide: true, html: () => '<div id="br-list"></div><small class="muted-note">اترك «حتى» فارغة للشريحة الأخيرة. بلا شرائح: تُكتب ضريبة كل موظف يدوياً في بياناته.</small>',
          mount: () => { const box = document.getElementById('br-list'); const read = () => box.querySelectorAll('[data-k]').forEach(x => { br[+x.dataset.k][x.dataset.f] = x.value; }); const draw = () => { box.innerHTML = br.map((b, k) => `<div class="fin-line split"><input class="input-field" inputmode="decimal" data-k="${k}" data-f="upTo" value="${esc(b.upTo)}" placeholder="حتى دخل سنوي" aria-label="حتى"><input class="input-field" inputmode="decimal" data-k="${k}" data-f="pct" value="${esc(b.pct)}" placeholder="النسبة %" aria-label="النسبة"><button type="button" class="icon-btn mini" data-del="${k}" aria-label="حذف" style="color:var(--danger)"><i class="fas fa-times"></i></button></div>`).join('') + '<button type="button" class="btn btn-outline btn-sm" data-add><i class="fas fa-plus"></i> شريحة</button>'; }; draw(); box.addEventListener('input', read); box.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; read(); if ('add' in b.dataset) br.push({ upTo: '', pct: '' }); else br.splice(+b.dataset.del, 1); draw(); }); },
          read: () => br.filter(b => b.pct !== '' && b.pct !== undefined).map(b => ({ upTo: L.parseNum(b.upTo) || 0, pct: L.parseNum(b.pct) || 0 })) }],
      onSubmit: (v) => { if (v.taxBrackets.filter(b => !b.upTo).length > 1) throw new Error('شريحة واحدة فقط بلا حد'); const data = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x === '' ? 0 : x])); const list = rates.filter((_, k) => k !== i); if (list.some(x => x.from === v.from)) throw new Error('توجد نسب بنفس التاريخ'); return saveMeta({ rates: [...list, data].sort((a, b) => a.from.localeCompare(b.from)) }, 'تم حفظ النسب'); }
    });
  }

  /* ---------------- الزيادة السنوية ---------------- */
  const raiseInput = () => ({ who: UI.rsWho || 'teachers', pct: L.parseNum(UI.rsPct), from: UI.rsFrom || core.thisMonth(), retro: !!UI.rsRetro, reportMonth: UI.rsMonth || core.thisMonth() });
  const raiseNow = () => F.raisePlan(Object.assign({ employees: S.employees, payrolls: S.payrolls }, raiseInput()));
  function raisePreview() {
    if (!UI.rsPct) return '<p class="muted-note">اكتب النسبة لتظهر معاينة المرتبات الجديدة قبل التطبيق.</p>';
    const p = raiseNow();
    if (p.error) return `<p class="fin-note warn">${esc(p.error)}</p>`;
    return `${p.skipped.length ? `<p class="fin-note">لهم زيادة مطبقة تغطي هذا الشهر فلن تُكرر: ${esc(p.skipped.join('، '))}.</p>` : ''}${!p.retro && p.approved.length ? `<p class="fin-note warn">كشوف معتمدة بالمرتب القديم: ${esc(p.approved.map(F.monthLabel).join('، '))}. فارقها لن يُصرف إلا باختيار «أثر رجعي».</p>` : ''}
      <p class="muted-note">${p.retro ? `الفارق من ${esc(F.monthLabel(p.from))} حتى ${esc(F.monthLabel(p.reportMonth))} يُضاف لمرتب ${esc(F.monthLabel(p.reportMonth))}: <b>${money(p.total)}</b>. الأساسي الجديد يسري من ${esc(F.monthLabel(p.effective))}.` : `الأساسي الجديد يسري من كشف ${esc(F.monthLabel(p.effective))}.`}</p>
      ${core.table(['الاسم', 'قبل', 'بعد', 'الفارق الشهري', ...(p.retro ? ['الشهور', 'المستحق'] : [])], p.rows.map(r => `<tr><td class="t"><b>${esc(r.name)}</b></td><td>${money(r.oldBase)}</td><td><b>${money(r.newBase)}</b></td><td>${money(r.monthly)}</td>${p.retro ? `<td>${r.months}</td><td><b>${money(r.due)}</b></td>` : ''}</tr>`), '')}`;
  }
  const raiseCancelable = (r) => !S.payrolls.some(p => p.month >= (r.reportMonth || r.effective)) && r.rows.every(x => { const e = S.employees.find(y => y._id === x.employeeId); return !e.raises.some(y => y.effective > r.effective); });
  function raiseHTML() {
    const v = raiseInput(), list = F.raiseHistory(S.employees);
    const people = S.employees.filter(F.canRaise).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')).map(e => [e._id, `${e.name}${e.jobTitle ? ` — ${e.jobTitle}` : ''}`]);
    return `<div class="card" id="raise-form">
        <div class="input-group"><label for="rs-who">تُطبق على</label><select id="rs-who" class="input-field" data-raise="rsWho">${options([['teachers', 'كل المدرسين'], ['workers', 'كل العمال'], ...people], v.who)}</select><small class="muted-note">لنسبة مختلفة لموظف معين: اختر اسمه وطبّقها أولاً، ثم طبّق نسبة الباقين ولن تتكرر عليه.</small></div>
        <div class="input-group"><label for="rs-pct">نسبة الزيادة %</label><input id="rs-pct" class="input-field" inputmode="decimal" autocomplete="off" data-raise="rsPct" value="${esc(UI.rsPct || '')}"></div>
        <div class="input-group"><label for="rs-from">بداية من شهر</label><input id="rs-from" type="month" class="input-field" data-raise="rsFrom" value="${esc(v.from)}"></div>
        <label class="inline-check"><input type="checkbox" id="rs-retro" data-raise="rsRetro" ${v.retro ? 'checked' : ''}> عمل كشف التطبيق بأثر رجعي</label>
        <div class="input-group ${v.retro ? '' : 'hidden'}" id="rs-month-box" style="margin-top:12px;"><label for="rs-month">شهر إنشاء الكشف (يدخل ضمن الفارق)</label><input id="rs-month" type="month" class="input-field" data-raise="rsMonth" value="${esc(v.reportMonth)}"></div>
        <div class="btn-row" style="margin-top:12px;">${btn('raise-apply', 'تطبيق الزيادة', 'fa-check', 'btn-success')}</div>
      </div><div id="raise-preview">${raisePreview()}</div>
      <h4 class="office-group">الزيادات المطبقة</h4><div class="fin-list">${list.map(r => `<div class="fin-item stack"><div class="fin-item-main"><b>زيادة ${r.pct}% من ${esc(F.monthLabel(r.from))}</b><small>${r.rows.length === 1 ? esc(r.rows[0].name) : `${r.rows.length} موظف`} — الأساسي الجديد من ${esc(F.monthLabel(r.effective))}</small>${r.retro ? `<small>فارق بأثر رجعي ضمن مرتب ${esc(F.monthLabel(r.reportMonth))}: ${money(r.total)}</small>` : ''}</div><div class="fin-item-side"><div class="fin-item-actions">${r.retro ? btn('raise-print', 'طباعة كشف الفارق', 'fa-print', 'btn-outline', `data-id="${esc(r.id)}"`) + btn('raise-xl', 'Excel', 'fa-file-excel', 'btn-success', `data-id="${esc(r.id)}"`) : ''}${raiseCancelable(r) ? btn('raise-cancel', 'إلغاء الزيادة', 'fa-undo', 'btn-outline', `data-id="${esc(r.id)}"`) : ''}</div></div></div>`).join('') || ui.empty('لم تُطبق زيادة بعد')}</div>`;
  }
  // المعاينة وحدها تتحدث أثناء الكتابة حتى لا تضيع ضغطة زر التطبيق
  document.addEventListener('input', (e) => {
    const k = e.target.dataset && e.target.dataset.raise; if (!k) return;
    UI[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    document.getElementById('rs-month-box').classList.toggle('hidden', !UI.rsRetro);
    document.getElementById('raise-preview').innerHTML = raisePreview();
  });
  const raiseOf = (el) => F.raiseHistory(S.employees).find(r => r.id === el.dataset.id);
  async function applyRaise() {
    const p = raiseNow();
    if (p.error) return ctx.toast(p.error, 'warning');
    if (!confirm(`تطبيق زيادة ${p.pct}% على ${p.rows.length === 1 ? p.rows[0].name : `${p.rows.length} موظف`}؟\nالأساسي الجديد يسري من ${F.monthLabel(p.effective)}${p.retro ? `\nفارق بأثر رجعي ${core.moneyText(p.total)} يُضاف لمرتب ${F.monthLabel(p.reportMonth)}` : ''}`)) return;
    const id = DB.newId('adjustments'), ops = p.rows.flatMap(r => {
      const e = S.employees.find(x => x._id === r.employeeId), adjId = r.due ? DB.newId('adjustments') : '';
      const raise = { id, pct: p.pct, from: p.from, effective: p.effective, reportMonth: p.reportMonth, oldBase: r.oldBase, newBase: r.newBase, monthly: r.monthly, months: r.months, due: r.due, adjId, date: today() };
      return [{ op: 'update', col: 'employees', id: e._id, data: { baseSalary: r.newBase, raises: [...(e.raises || []), raise] } },
        ...(adjId ? [{ op: 'add', col: 'adjustments', id: adjId, data: { employeeId: e._id, employeeUid: e.uid || '', name: e.name, kind: 'bonus', category: 'فارق الزيادة السنوية', amount: r.due, month: p.reportMonth, reason: `${p.pct}% من ${F.monthLabel(p.from)} (${r.months} شهر)` } }] : [])];
    });
    try { const res = await run(ops, 'تم تطبيق الزيادة'); UI.rsPct = ''; UI.rsRetro = false; afterSave(res); core.refresh(); } catch (e) { fail(e); }
  }
  async function cancelRaise(r) {
    if (!r || !raiseCancelable(r)) return;
    if (!confirm(`إلغاء زيادة ${r.pct}%؟ يعود الأساسي القديم لعدد ${r.rows.length} موظف${r.retro ? ' ويُحذف الفارق من الكشف' : ''}.`)) return;
    const ops = r.rows.flatMap(x => {
      const e = S.employees.find(y => y._id === x.employeeId), raises = e.raises.filter(y => y.id !== r.id);
      // أساسي عُدّل يدوياً بعد الزيادة يبقى كما هو
      return [{ op: 'update', col: 'employees', id: e._id, data: Object.assign({ raises }, round2(e.baseSalary) === x.newBase ? { baseSalary: x.oldBase } : {}) },
        ...(S.adjustments.some(a => a._id === x.adjId) ? [{ op: 'delete', col: 'adjustments', id: x.adjId }] : [])];
    });
    try { afterSave(await run(ops, 'تم إلغاء الزيادة')); } catch (e) { fail(e); }
  }

  /* ---------------- محتوى كل قسم ---------------- */
  const tabs = {
    general: () => { const s = S.settings, n = names(); return kv([['المحاسب', esc(s.accountant || '')], ['المسؤول المالي', esc(s.financeOfficer || '')], ['رئيس مجلس الإدارة', esc(s.chairman || '')], ['عنوان الجمعية', esc(s.orgAddress || '')], ['تليفون الجمعية', `<span dir="ltr">${esc(s.orgPhone || '')}</span>`], ['المشروع الافتراضي', esc(n.project(s.defaultProjectId))], ['الحساب الافتراضي', esc(n.account(ui.defaultAccount()))]]) + btn('of-edit-settings', 'تعديل', 'fa-pen') + '<p class="muted-note">الأسماء والعنوان تظهر في كل ملفات Excel والمطبوعات. من يرى المالية: المدير، ومن له صلاحية «الشؤون الإدارية والمالية» من الإدارة ← المستخدمون.</p>'; },
    projects: () => { const n = names(), l = listOf.projects().filter(p => q(p.name)); return `<div class="office-toolbar">${btn('set-new', 'مشروع جديد', 'fa-plus', 'btn-primary', 'data-col="projects"')}</div><div class="fin-list">${l.map(p => card('projects', p, esc(p.name), [(p.funders || []).map(f => `${esc(n.funder(f.partyId))}${L.adminOn(p) ? ` ${+f.adminPct || 0}%` : ''}`).join(' • ') + (L.adminOn(p) || !(p.funders || []).length ? '' : ' — بلا مصاريف إدارية') || 'بلا ممول (على الجمعية)', [p.code && `كود ${esc(p.code)}`, p.startDate && `من ${esc(ctx.fmtDate(p.startDate))}`, p.endDate && `إلى ${esc(ctx.fmtDate(p.endDate))}`, (p.itemIds || []).length && `${p.itemIds.length} بند`].filter(Boolean).join(' • ')])).join('') || ui.empty('ابدأ بإضافة المشروع وممولَه ونسبة المصاريف الإدارية')}</div>`; },
    items: () => { const l = listOf.items().filter(i => q(`${i.name} ${i.code} ${i.group}`)), groups = [...new Set(l.map(i => i.group || 'بلا مجموعة'))]; return `<div class="office-toolbar">${btn('set-new', 'بند جديد', 'fa-plus', 'btn-primary', 'data-col="items"')}</div>${groups.map(g => `<h4 class="office-group">${esc(g)}</h4><div class="fin-list tight">${l.filter(i => (i.group || 'بلا مجموعة') === g).map(i => card('items', i, `${i.code ? `<span class="muted-note">${esc(i.code)}</span> ` : ''}${esc(i.name)}`, [i.kind === 'income' ? 'إيراد' : '', i.recurring ? 'ثابت كل شهر' : ''])).join('')}</div>`).join('')}`; },
    parties: () => { const l = listOf.parties().filter(p => q(`${p.name} ${p.phone}`) && (!UI.setRole || (p.roles || []).includes(UI.setRole))); return `<div class="office-toolbar">${btn('set-new', 'جهة جديدة', 'fa-plus', 'btn-primary', 'data-col="parties"')}<select class="input-field" data-of-change="setRole" aria-label="الصفة">${options([['', 'كل الصفات'], ...Object.entries(ROLES)], UI.setRole)}</select></div><p class="muted-note">${l.length} جهة</p><div class="fin-list tight">${l.slice(0, 200).map(p => card('parties', p, esc(p.name), [(p.roles || []).map(r => ROLES[r]).filter(Boolean).join('، '), p.phone ? `<span dir="ltr">${esc(p.phone)}</span>` : ''])).join('') || ui.empty('لا توجد جهات. تُضاف أيضاً تلقائياً عند كتابة اسم جديد في أي إيصال أو مصروف.')}</div>`; },
    accounts: () => { const D = ui.data(), n = names(); return `<div class="office-toolbar">${btn('set-new', 'حساب جديد', 'fa-plus', 'btn-primary', 'data-col="accounts"')}</div><div class="fin-list">${listOf.accounts().map(a => card('accounts', a, esc(a.name), [`${ACCOUNT_TYPES[a.type]}${a._id === ui.defaultAccount() ? ' • الافتراضي' : ''}${a.holderEmployeeId ? ' • ' + esc(n.employee(a.holderEmployeeId)) : ''}`, a.accountNumber ? `${esc(a.bankName || '')} <span dir="ltr">${esc(a.accountNumber)}</span>` : '', `افتتاحي ${core.plain(a.openingBalance)}`], `<b>${money(L.balanceOf(a._id, D))}</b>`)).join('')}</div>`; },
    rates: () => { const r = S.settings.rates || []; return `<div class="office-toolbar">${btn('rate-new', 'نسب جديدة', 'fa-plus')}</div>${r.length ? '' : '<p class="fin-note">لم تُدخل نسب بعد. قالب كشف المرتبات القديم كان يستخدم 11% للموظف و18.75% للجمعية: راجعها مع المحاسب قبل إدخالها.</p>'}<div class="fin-list">${r.map((x, i) => `<div class="fin-item"><div class="fin-item-main"><b>من ${esc(ctx.fmtDate(x.from))}</b><small>تأمينات: الموظف ${x.employeeInsPct}% — الجمعية ${x.employerInsPct}%${x.insMin || x.insMax ? ` — الأجر التأميني من ${core.plain(x.insMin)} إلى ${core.plain(x.insMax)}` : ''}</small><small>${(x.taxBrackets || []).length ? `ضرائب: ${x.taxBrackets.map(b => `${b.upTo ? 'حتى ' + core.plain(b.upTo) : 'ما زاد'} ← ${b.pct}%`).join('، ')}` : 'الضريبة تُكتب يدوياً لكل موظف'}</small></div><div class="fin-item-side"><div class="fin-item-actions">${mini('rate-edit', 'fa-pen', 'تعديل', 'var(--primary)', `data-i="${i}"`)}${mini('rate-del', 'fa-trash', 'حذف', 'var(--danger)', `data-i="${i}"`)}</div></div></div>`).join('')}</div><p class="muted-note">من عليه تأمينات أو ضرائب، وأجره التأميني: من الموظفون ← بيانات الموظف.</p>`; },
    raise: () => raiseHTML(),
    lists: () => `<div class="fin-list">${LISTS.map(([k, name, def, note]) => `<div class="fin-item"><div class="fin-item-main"><b>${name}</b>${note ? `<small>${note}</small>` : ''}<div class="fin-chips">${ui.list(k, def).map(x => `<span class="chip">${esc(x)}</span>`).join('')}</div></div><div class="fin-item-side">${btn('list-edit', 'تعديل', 'fa-pen', 'btn-outline', `data-k="${k}"`)}</div></div>`).join('')}</div>`,
    rules: () => { const s = S.settings, red = s.costReducing || COST_REDUCING; return kv([['أيام الشهر لحساب أجر اليوم', esc(s.workDaysPerMonth || 30)], ['خصومات تُنقص تكلفة المشروع', esc(red.join('، ') || 'لا شيء')], ['تنبيه عند تجاوز الميزانية', s.warnBudget === false ? 'لا' : 'نعم'], ['تنبيه عند مبلغ أكبر من ضعف المعتاد', s.warnUnusual === false ? 'لا' : 'نعم'], ['حصة الجمعية في التأمينات تُحمَّل على', s.insuranceLine ? `${esc(names().item(s.insuranceLine.itemId))} — ${esc(names().funder(s.insuranceLine.funderId))}` : 'تأمينات — الجمعية']]) + btn('rules-edit', 'تعديل', 'fa-pen') + '<p class="muted-note">المرتب يُحمَّل على الممول كاملاً شاملاً الضرائب والتأمينات. الجزاء الإداري لا يُنقص التكلفة، والغياب والإجازة بدون أجر يُنقصانها.</p>'; },
    excel: () => { const s = S.settings; return kv([['لون الملفات', esc((core.themes.find(x => x[0] === (s.excelTheme || 'navy')) || core.themes[0])[1])], ['شعار الجمعية', s.excelLogo === false ? 'لا' : 'نعم'], ['خانات التوقيع', s.excelSignatures === false ? 'لا' : 'نعم'], ['مسمى التوقيع الأول', esc(s.accountantTitle || 'المحاسب')], ['مسمى التوقيع الثاني', esc(s.financeOfficerTitle || 'المسؤول المالي')], ['مسمى التوقيع الثالث', esc(s.chairmanTitle || 'يعتمد، رئيس مجلس الإدارة')]]) + btn('excel-edit', 'تعديل', 'fa-pen'); },
    cloud: () => core.cloudHTML(), emails: () => core.contactsHTML(),
    import: () => core.importHTML ? core.importHTML() : '',
    upgrade: () => { const done = +S.settings.schemaVersion >= L.SCHEMA_VERSION, p = planNow(); return `<div class="card"><h4>ترقية النظام المالي</h4>${done && !p.counts.transactions ? '<p>النظام على أحدث شكل ✓</p>' : `<p>تنشئ «الخزنة» بالرصيد الافتتاحي الحالي ودليل البنود، وتضيف للحركات القديمة شهرها وحسابها. لا يُحذف أي سجل ولا يتغير أي مبلغ.</p><ul><li>${p.counts.transactions} حركة تُستكمل بياناتها</li><li>${p.counts.items} بند يُضاف</li></ul>${isAdmin() ? btn('up-run', 'معاينة ثم ترقية', 'fa-wand-magic-sparkles') : '<p class="muted-note">الترقية من حساب المدير.</p>'}`}</div>${isAdmin() ? `<div class="card"><h4>نسخة احتياطية</h4><p class="muted-note">ملف واحد فيه كل بيانات البرنامج. الاسترجاع من شاشة الإدارة.</p><div class="btn-row">${btn('up-backup', 'تنزيل نسخة', 'fa-download', 'btn-outline')}${btn('up-backup', 'نسخة ومعها صور المستندات', 'fa-images', 'btn-outline', 'data-full="1"')}</div></div>` : ''}`; },
    audit: () => `${ui.rangeBar()}<div class="btn-row">${btn('audit-load', 'عرض السجل', 'fa-rotate', 'btn-outline')}</div><div id="audit-box">${auditHTML()}</div>`
  };
  let audit = null;
  const val = (k, v) => { if (v === undefined || v === null || v === '') return '—'; const n = names(); if (k === 'accountId') return n.account(v); if (k === 'lines') return (v || []).map(l => `${n.item(l.itemId)}/${n.funder(l.funderId)}: ${core.plain(l.amount)}`).join('، ') || 'بلا'; if (typeof v === 'number') return core.plain(v); if (typeof v === 'boolean') return v ? 'نعم' : 'لا'; if (['studentIds', 'programs', 'teacherNames'].includes(k) && Array.isArray(v)) return `${k === 'studentIds' ? `${v.length} طالب: ` : ''}${v.join('، ')}`.slice(0, 400); if (Array.isArray(v) || typeof v === 'object') return `${Array.isArray(v) ? v.length : Object.keys(v).length} عنصر`; return ui.statusLabel(String(v)).slice(0, 80); };
  const auditHTML = () => !audit ? '<p class="muted-note">اختر الفترة ثم اضغط «عرض السجل».</p>' : `<p class="muted-note">${audit.length} عملية</p><div class="fin-list">${audit.slice(0, 300).map(a => { const keys = Object.keys(a.after || {}).filter(k => FIELD[k] && (a.before || !['', false, null].includes(a.after[k]))); return `<div class="fin-item"><div class="fin-item-main"><b>${ACTS[a.action] || esc(a.action)} ${COLS[a.col] || esc(a.col)}</b> ${esc(a.label || '')}<small>${esc(a.createdByName || '')} • ${esc(new Date(F.createdMillis(a)).toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }))}</small>${keys.map(k => `<small>${FIELD[k]}: ${a.before && k in a.before ? `<s>${esc(val(k, a.before[k]))}</s> ← ` : ''}<b>${esc(val(k, a.after[k]))}</b></small>`).join('')}</div></div>`; }).join('') || ui.empty('لا توجد عمليات في هذه الفترة')}</div>`;
  const planNow = () => L.migrationPlan({ settings: S.settings, accounts: S.accounts, items: S.items, transactions: S.transactions, payrolls: S.payrolls, defaultItems: DEFAULT_ITEMS });

  const panels = {
    settings: {
      body: () => {
        const t = TABS.find(x => x[0] === UI.setTab);
        if (!t) return `<div class="office-grid">${TABS.map(([id, name, icon]) => `<button class="office-tile" data-action="fin-settings" data-tab="${id}"><i class="fas ${icon}"></i><span class="tile-text"><span class="tile-title">${name}</span></span></button>`).join('')}</div>`;
        return `<div class="fin-report-head"><button class="btn btn-outline btn-sm" data-action="fin-settings" data-tab=""><i class="fas fa-arrow-right"></i> كل الإعدادات</button><h4>${t[1]}</h4></div>${['projects', 'items', 'parties'].includes(t[0]) ? '<div id="set-search"></div>' : ''}<div id="set-body">${tabs[t[0]]()}</div>`;
      },
      // مربع البحث خارج الجزء المعاد رسمه حتى لا يفقد التركيز
      after: () => { const s = document.getElementById('set-search'); if (s) { s.innerHTML = search(); if (core.typing === 'setSearch') { const i = s.querySelector('input'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } } }
    }
  };
  const rec = (el) => listOf[el.dataset.col]().find(r => r._id === el.dataset.id);
  const actions = {
    'fin-settings': (el) => { UI.setTab = el.dataset.tab; UI.setSearch = ''; if (UI.panel !== 'settings') core.open('settings', true); else core.refresh(); window.scrollTo({ top: 0 }); },
    'raise-apply': () => applyRaise(), 'raise-cancel': (el) => cancelRaise(raiseOf(el)), 'raise-xl': (el) => ui.excel(M.raiseModel(ui.data(), raiseOf(el))), 'raise-print': (el) => ui.printModel(M.raiseModel(ui.data(), raiseOf(el))),
    'set-new': (el) => forms[el.dataset.col](null), 'set-edit': (el) => forms[el.dataset.col](rec(el)),
    'set-toggle': async (el) => { const { col, id } = el.dataset, r = rec(el); if (col === 'accounts' && id === ui.defaultAccount() && r.active !== false) return ctx.toast('اختر حساباً افتراضياً آخر أولاً', 'warning'); try { afterSave(await run([...seedOps(col), { op: 'update', col, id, data: { active: r.active === false } }], r.active === false ? 'تم التفعيل' : 'تم الإيقاف: لن يظهر في الاختيارات، وبياناته السابقة باقية')); } catch (e) { fail(e); } },
    'set-delete': async (el) => { const { col, id } = el.dataset, r = rec(el), n = usedBy[col](id); if (n) return ctx.toast(`لا يمكن حذف «${r.name}» لأنه مستخدم في ${n} سجل. يمكنك إيقافه.`, 'warning'); if (!confirm(`حذف «${r.name}» نهائياً؟`)) return; try { afterSave(await run([...seedOps(col), { op: 'delete', col, id }], 'تم الحذف')); } catch (e) { fail(e); } },
    'rate-new': () => rateForm(), 'rate-edit': (el) => rateForm(+el.dataset.i), 'rate-del': async (el) => { if (!confirm('حذف هذه النسب؟ الكشوف المعتمدة لا تتأثر.')) return; try { afterSave(await saveMeta({ rates: S.settings.rates.filter((_, i) => i !== +el.dataset.i) })); } catch (e) { fail(e); } },
    'list-edit': (el) => { const [k, name, def, , keep = []] = LISTS.find(x => x[0] === el.dataset.k); openForm({ title: name, fields: [{ id: 'v', label: 'كل اختيار في سطر', type: 'textarea', rows: 9, value: ui.list(k, def).join('\n'), required: true, help: keep.length ? `تبقى دائماً لأن النظام يعتمد عليها: ${keep.join('، ')}` : '' }], onSubmit: (v) => run([{ op: 'set', col: 'meta', id: 'financeLists', merge: true, data: { [k]: [...new Set([...v.v.split('\n').map(x => x.trim()).filter(Boolean), ...keep])] } }], 'تم حفظ القائمة') }); },
    'rules-edit': () => { const s = S.settings, red = s.costReducing || COST_REDUCING, cats = ui.list('deductions', F.DEDUCTION_CATEGORIES).filter(c => !['تأمينات', 'ضرائب'].includes(c)); openForm({ title: 'قواعد الحساب', fields: [{ id: 'workDaysPerMonth', label: 'أيام الشهر لحساب أجر اليوم', type: 'number', value: s.workDaysPerMonth || 30, required: true, help: 'أجر اليوم = الراتب الأساسي ÷ هذا الرقم' }, { id: 'h', type: 'info', html: '<b>هل يُنقص هذا الخصم المبلغ المحمّل على المشروع؟</b>' }, ...cats.map((c, i) => ({ id: `c${i}`, label: c, type: 'checkbox', value: red.includes(c) })), { id: 'h2', type: 'info', html: '<b>التنبيهات</b>' }, { id: 'warnBudget', label: 'نبّهني عند تجاوز ميزانية البند', type: 'checkbox', value: s.warnBudget !== false }, { id: 'warnUnusual', label: 'اسألني عند مبلغ أكبر من ضعف المعتاد', type: 'checkbox', value: s.warnUnusual !== false },
      ...(ui.projects().length ? [{ id: 'insP', label: 'حصة الجمعية في التأمينات: المشروع', type: 'select', options: [['', 'أختاره عند السداد'], ...ui.projects().map(p => [p._id, p.name])], value: (s.insuranceLine || {}).projectId || '' }, { id: 'insI', label: 'البند', type: 'select', options: ui.items('expense').map(i => [i._id, i.name]), value: (s.insuranceLine || {}).itemId || 'i504', showIf: v => v.insP }, { id: 'insF', label: 'الممول', type: 'select', options: [...new Map(ui.projects().flatMap(p => ui.funders(p._id))).entries()], value: (s.insuranceLine || {}).funderId || L.ORG, showIf: v => v.insP }] : [])],
      onSubmit: (v) => { if (v.insP && !ui.funders(v.insP).some(([f]) => f === v.insF)) throw new Error('هذا الممول غير مضاف للمشروع المختار'); return saveMeta({ workDaysPerMonth: parseInt(v.workDaysPerMonth, 10) || 30, costReducing: cats.filter((_, i) => v[`c${i}`]), warnBudget: v.warnBudget, warnUnusual: v.warnUnusual, insuranceLine: v.insP ? { projectId: v.insP, itemId: v.insI, funderId: v.insF } : null }); } }); },
    'excel-edit': () => { const s = S.settings; openForm({ title: 'شكل ملفات Excel', fields: [{ id: 'excelTheme', label: 'لون الملفات', type: 'select', options: core.themes, value: s.excelTheme || 'navy' }, { id: 'excelLogo', label: 'شعار الجمعية', type: 'checkbox', value: s.excelLogo !== false }, { id: 'excelSignatures', label: 'خانات التوقيع', type: 'checkbox', value: s.excelSignatures !== false }, { id: 'accountantTitle', label: 'مسمى التوقيع الأول', type: 'text', value: s.accountantTitle || 'المحاسب' }, { id: 'financeOfficerTitle', label: 'مسمى التوقيع الثاني', type: 'text', value: s.financeOfficerTitle || 'المسؤول المالي' }, { id: 'chairmanTitle', label: 'مسمى التوقيع الثالث', type: 'text', value: s.chairmanTitle || 'يعتمد، رئيس مجلس الإدارة' }], onSubmit: (v) => saveMeta(v) }); },
    'of-edit-settings': () => { const s = S.settings; openForm({ title: 'بيانات عامة وتوقيعات', fields: [{ id: 'accountant', label: 'اسم المحاسب', type: 'text', value: s.accountant || '' }, { id: 'financeOfficer', label: 'اسم المسؤول المالي', type: 'text', value: s.financeOfficer || '' }, { id: 'chairman', label: 'اسم رئيس مجلس الإدارة', type: 'text', value: s.chairman || '' }, { id: 'orgAddress', label: 'عنوان الجمعية', type: 'text', value: s.orgAddress || '', help: 'يُطبع أسفل كل المستندات والملفات' }, { id: 'orgPhone', label: 'تليفون الجمعية', type: 'text', value: s.orgPhone || '' }, ...(ui.projects().length ? [{ id: 'defaultProjectId', label: 'المشروع الافتراضي', type: 'select', options: ui.projects().map(p => [p._id, p.name]), value: s.defaultProjectId || '' }] : [])], onSubmit: (v) => saveMeta(v) }); },
    'up-backup': async (el) => { try { await backup(!!el.dataset.full); } catch (e) { fail(e); } },
    'up-run': async () => {
      const plan = planNow(), D = { settings: S.settings, accounts: S.accounts, items: S.items, transactions: S.transactions };
      const before = S.accounts.length ? L.accountStatement({ transactions: S.transactions, accounts: S.accounts, settings: S.settings }) : F.treasuryStatement({ transactions: S.transactions, openingBalance: S.settings.openingBalance }), after = L.applyPlan(D, plan.ops), a = L.accountStatement({ transactions: after.transactions, accounts: after.accounts, settings: after.settings });
      const same = [[before.income, a.income], [before.expense, a.expense], [before.closing, a.closing]].every(([x, y]) => round2(x) === round2(y));
      openForm({
        title: 'معاينة الترقية', submitLabel: 'تنزيل نسخة احتياطية ثم الترقية',
        fields: [{ id: 'i', type: 'info', html: `${core.table(['', 'قبل', 'بعد'], [['الوارد', before.income, a.income], ['المنصرف', before.expense, a.expense], ['الرصيد', before.closing, a.closing]].map(([l, x, y]) => `<tr><td>${l}</td><td>${money(x)}</td><td>${money(y)}</td></tr>`))}<p>${same ? 'الأرصدة متطابقة ✓' : '<span class="neg">الأرصدة غير متطابقة. لن تُنفذ الترقية.</span>'} — ${plan.counts.transactions} حركة، ${plan.counts.items} بند، ${plan.counts.accounts} حساب.</p>` }],
        onSubmit: async () => { if (!same) throw new Error('الأرصدة غير متطابقة'); await backup(false); return run(plan.ops, 'تمت الترقية. الحركات القديمة تنتظر توزيعها على المشاريع من «المصروفات».', 'migrate'); }
      });
    },
    'audit-load': async () => { const r = ui.range(); ctx.showLoader(true); try { audit = (await DB.fetchOffice('auditLog', ['createdAt', '>=', new Date(`${r.start}T00:00:00`)], ['createdAt', '<=', new Date(`${r.end}T23:59:59`)])).sort((a, b) => F.createdMillis(b) - F.createdMillis(a)); } catch (e) { fail(e); } ctx.showLoader(false); core.refresh(); }
  };
  async function backup(attachments) {
    const b = await DB.exportBackup({ attachments });
    ui.download(JSON.stringify(b), `masrbokra-backup-${today()}${attachments ? '-full' : ''}.json`, 'application/json');
  }
  return { panels, actions, tabs: TABS };
}
