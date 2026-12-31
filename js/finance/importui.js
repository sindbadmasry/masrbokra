/* =========================================================
   شاشة الاستيراد: اختيار الملف، مراجعة ما قرأه البرنامج، ثم الحفظ
   ========================================================= */
import * as DB from '../data.js';
import * as F from '../finance.js';
import * as L from './ledger.js';
import { readXlsx, detect, guessItem, costOps } from './importer.js';

export function initImport(core) {
  const { S, UI, ui, esc, money, run, btn, options, afterSave, ctx } = core;
  const { round2 } = F;
  let files = null, cur = 0, all = false;
  const fail = (e) => ctx.toast(e.message || 'تعذرت قراءة الملف', 'error');
  const redraw = () => { const b = document.getElementById('im-box'); if (b) b.innerHTML = html(); };

  function prepare(d) {
    const p = ui.projects()[0] || {}, first = p._id ? ui.funders(p._id)[0][0] : L.ORG;
    d.projectId = p._id || ''; d.funderId = first; d.year = d.year || ui.year();
    if (d.kind === 'budget') d.sections.forEach(s => { const items = ui.items('expense'), sec = guessItem(s.title, items); s.rows.forEach(r => { const g = guessItem(r.description, items); r.itemId = sec === 'i501' && !['i502', 'i503', 'i504'].includes(g) ? sec : g || sec; }); });
    else if (d.kind !== 'donations') d.rows.forEach(r => { r.itemId = guessItem(r.label, ui.items('expense')); });
    if (d.kind === 'settlement') matchColumns(d);
    if (d.kind === 'annual') d.withCheques = d.cheques.length > 0;
    return d;
  }
  /** أعمدة الجهات: بالاسم إن أمكن، وإلا الممول الأول ثم الجمعية */
  const matchColumns = (d) => { const fs = d.projectId ? ui.funders(d.projectId) : [[L.ORG, L.ORG_NAME]]; d.funderIds = d.columns.map((c, i) => { const n = L.norm(c); return (/جمع/.test(n) ? L.ORG : (fs.find(([, f]) => n && L.norm(f).includes(n.replace(/^ال/, ''))) || fs[i] || fs[0])[0]); }); };

  const projectSel = (d) => `<label>المشروع<select class="input-field" data-im="projectId">${options([['', 'اختر المشروع...'], ...ui.projects().map(p => [p._id, p.name])], d.projectId)}</select></label>`;
  const funderSel = (d, key = 'funderId', v = d.funderId, extra = '') => `<select class="input-field" data-im="${key}" ${extra} aria-label="الجهة">${options(d.projectId ? ui.funders(d.projectId) : [[L.ORG, L.ORG_NAME]], v)}</select>`;
  const itemSel = (r, k) => `<select class="input-field ${r.itemId ? '' : 'missing'}" data-im-item="${k}" aria-label="البند">${options([['', 'أنشئ بنداً جديداً بهذا الاسم'], ...ui.items('expense').map(i => [i._id, i.name])], r.itemId)}</select>`;
  const notesHTML = (l) => l && l.length ? `<div class="fin-note warn"><b>فروق داخل الملف نفسه (لم أصححها):</b><ul>${l.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : '';

  function html() {
    if (!files) return `<div class="card"><p>يقرأ: سجل التبرعات، التسوية السنوية، التسوية الشهرية، والميزانية التقديرية. الملف يُقرأ على جهازك ولا يُرفع. سترى ما فهمه البرنامج قبل أي حفظ.</p><label class="btn btn-primary"><i class="fas fa-file-excel"></i> اختيار ملف Excel<input type="file" class="visually-hidden" accept=".xlsx" data-im-file></label></div>`;
    const d = files[cur];
    const tabs = files.length > 1 ? `<div class="fin-chips">${files.map((f, i) => `<button class="chip ${i === cur ? 'on' : ''}" data-action="im-sheet" data-i="${i}">${esc(f.title)} — ${esc(f.sheet)}</button>`).join('')}</div>` : '';
    return `${tabs}<div class="card"><h4>${esc(d.title)} — ${esc(d.sheet)}</h4>${views[d.kind](d)}<div class="btn-row">${btn('im-save', 'حفظ البيانات', 'fa-check', 'btn-success')}${btn('im-cancel', 'ملف آخر', 'fa-times', 'btn-outline')}</div></div>`;
  }
  const views = {
    donations: (d) => {
      const bad = d.rows.filter(r => r.warn.length), exists = d.rows.filter(r => S.receipts.some(x => x._id === L.receiptId('cash', r.receiptNo))), take = d.rows.filter(r => r.ok), list = (all ? d.rows : bad).slice(0, 400);
      return `<div class="office-summary four"><div class="stat-item"><span class="value small">${take.filter(r => !r.void).length}</span><span class="label">إيصال</span></div><div class="stat-item"><span class="value small">${take.filter(r => r.void).length}</span><span class="label">ملغي</span></div><div class="stat-item"><span class="value small">${money(F.sum(take.filter(r => !r.void), r => r.amount))}</span><span class="label">الإجمالي</span></div><div class="stat-item"><span class="value small neg">${bad.length}</span><span class="label">يحتاج مراجعة</span></div></div>
        <p class="muted-note">تُحفظ كسجل إيصالات فقط ولا تغير رصيد الخزنة. ما تتركه بملاحظة يبقى معلَّماً «للمراجعة» في دفتر الإيصالات.${exists.length ? ` ${exists.length} رقم موجود بالفعل ولن يُكرر.` : ''}${d.missing.length ? ` أرقام غير موجودة في الملف: ${esc(d.missing.slice(0, 40).join('، '))}${d.missing.length > 40 ? '...' : ''}.` : ''}</p>
        <div class="fin-chips"><button class="chip ${all ? '' : 'on'}" data-action="im-all" data-v="">ما يحتاج مراجعة (${bad.length})</button><button class="chip ${all ? 'on' : ''}" data-action="im-all" data-v="1">كل الصفوف (${d.rows.length})</button></div>
        ${core.table(['', 'الإيصال', 'المتبرع', 'المبلغ', 'التاريخ', 'الملاحظة'], list.map(r => { const k = d.rows.indexOf(r); return `<tr><td><input type="checkbox" data-im-row="${k}" data-f="ok" ${r.ok ? 'checked' : ''} aria-label="استيراد"></td><td><input class="input-field" data-im-row="${k}" data-f="receiptNo" value="${esc(r.receiptNo)}" aria-label="رقم الإيصال" size="6"></td><td class="t">${r.void ? '<b>ملغي</b>' : esc(r.partyName)}${r.chequeNo ? `<br><small>شيك ${esc(r.chequeNo)}</small>` : ''}</td><td>${r.void ? '-' : money(r.amount)}</td><td><input type="date" class="input-field" data-im-row="${k}" data-f="date" value="${esc(r.date)}" aria-label="التاريخ"></td><td class="t"><small class="neg">${r.warn.map(esc).join('<br>')}</small>${r.swap ? `<br><button class="btn btn-outline btn-sm" data-action="im-swap" data-i="${k}">عكس اليوم والشهر</button>` : ''}</td></tr>`; }), 'لا توجد صفوف تحتاج مراجعة')}`;
    },
    annual: (d) => `<div class="fin-form-row">${projectSel(d)}<label>الجهة${funderSel(d)}</label><label>السنة<input class="input-field" inputmode="numeric" data-im="year" value="${esc(d.year)}"></label></div>
        <p class="fin-note">راجع السنة قبل الحفظ. تُحفظ كتكلفة شهرية لكل بند (تظهر في التسويات والتقارير)، ولا تغير رصيد أي حساب.${d.adminPct ? ` نسبة المصاريف الإدارية في الملف ${d.adminPct}%.` : ''}</p>${notesHTML(d.notes)}
        ${core.table(['الاسم في الملف', 'البند في البرنامج', 'إجمالي السنة'], d.rows.map((r, k) => `<tr><td class="t">${esc(r.label)}</td><td>${itemSel(r, k)}</td><td>${money(r.total)}</td></tr>`))}<p><b>الإجمالي ${money(d.total)}</b></p>
        ${d.cheques.length ? `<label class="inline-check"><input type="checkbox" data-im="withCheques" ${d.withCheques ? 'checked' : ''}> استيراد ${d.cheques.length} شيك محصل بإجمالي ${money(F.sum(d.cheques, c => c.amount))}</label><small class="muted-note">بلا ربط بالشهور: الملف يضع الشيك في شهر استلامه وليس الشهر الذي يغطيه. اربطها من شاشة الشيكات.</small>` : ''}`,
    settlement: (d) => `<div class="fin-form-row">${projectSel(d)}<label>الشهر<input type="month" class="input-field" data-im="period" value="${esc(d.period)}"></label></div>${notesHTML(d.notes)}
        ${core.table(['الاسم في الملف', 'البند في البرنامج', ...d.columns.map((c, i) => `${esc(c || 'المبلغ')}<br>${funderSel(d, 'col', d.funderIds[i], `data-i="${i}"`)}`)], d.rows.map((r, k) => `<tr><td class="t">${esc(r.label)}</td><td>${itemSel(r, k)}</td>${r.cells.map(c => `<td>${c ? money(c) : '-'}</td>`).join('')}</tr>`))}<p><b>الإجمالي ${money(d.total)}</b> <small class="muted-note">تُحفظ كتكلفة ولا تغير رصيد أي حساب.</small></p>`,
    budget: (d) => { let k = -1; return `<div class="fin-form-row">${projectSel(d)}<label>السنة<input class="input-field" inputmode="numeric" data-im="year" value="${esc(d.year)}"></label><label>مصاريف إدارية %<input class="input-field" inputmode="decimal" data-im="adminPct" value="${esc(d.adminPct)}"></label></div>${notesHTML(d.notes)}
        ${core.table(['الباب', 'البيان', 'البند في البرنامج', 'المبلغ'], d.sections.flatMap(s => s.rows.map(r => `<tr><td>${esc(s.title)}</td><td class="t">${esc(r.description)}</td><td>${itemSel(r, ++k)}</td><td>${money(r.qty * r.price)}</td></tr>`)))}<p><b>الإجمالي ${money(d.total)}</b></p>`; }
  };
  const rowsOf = (d) => d.kind === 'budget' ? d.sections.flatMap(s => s.rows) : d.rows;

  /** البنود التي لا مقابل لها تُنشأ مرة واحدة لكل اسم */
  function resolveItems(d) {
    const ops = [], made = new Map(), seed = S.items.length ? [] : ui.items('', true).map(({ _id, ...data }) => ({ op: 'set', col: 'items', id: _id, data }));
    rowsOf(d).forEach(r => {
      if (r.itemId) { r.useId = r.itemId; r.useName = (ui.item(r.itemId) || {}).name; return; }
      const name = r.label || r.description, key = L.norm(name);
      if (!made.has(key)) { const id = DB.newId('items'); made.set(key, id); ops.push({ op: 'add', col: 'items', id, data: { name, code: '', kind: 'expense', group: 'أخرى', order: 700 + made.size, active: true } }); }
      r.useId = made.get(key); r.useName = name;
    });
    return ops.length ? [...seed, ...ops] : [];
  }
  function guard(d, periods) {
    if (!d.projectId) throw new Error('اختر المشروع أولاً، أو أضفه من الإعدادات ← المشاريع');
    const c = periods.find(p => ui.isClosed(p));
    if (c) throw new Error(`${F.monthLabel(c)} مقفل`);
  }
  async function saveCosts(d, rows) {
    const ops = resolveItems(d), list = rows();
    guard(d, [...new Set(list.map(r => r.period))]);
    const cost = costOps(list, { projectId: d.projectId, note: `مستورد من ${d.title}` }), fresh = cost.filter(o => !S.transactions.some(t => t._id === o.id));
    const clash = [...new Set(list.map(r => r.period))].filter(p => S.transactions.some(t => L.isLive(t) && !t.imported && L.periodOf(t) === p && (t.lines || []).some(l => l.projectId === d.projectId)));
    if (clash.length && !confirm(`توجد مصروفات مسجلة بالفعل على المشروع في: ${clash.map(F.monthLabel).join('، ')}.\nالاستيراد سيُضاف إليها وقد يكرر التكلفة. متابعة؟`)) return null;
    ops.push(...fresh);
    if (d.withCheques) { const party = S.parties.find(p => p._id === d.funderId) || {}; d.cheques.forEach(c => { const id = `imp_${d.projectId}_${d.funderId}_${d.year}_${c.month}`; if (!S.cheques.some(x => x._id === id)) ops.push({ op: 'add', col: 'cheques', id, data: { direction: 'in', chequeNo: c.chequeNo || 'غير مسجل', bank: '', date: F.monthRange(`${d.year}-${String(c.month).padStart(2, '0')}`).end, amount: c.amount, partyId: d.funderId === L.ORG ? '' : d.funderId, partyName: party.name || '', status: 'cleared', allocations: [], imported: true, notes: 'مستورد: اربطه بالتسوية التي يغطيها' } }); }); }
    if (!ops.length) throw new Error('هذه البيانات مستوردة من قبل');
    return run(ops, `تم استيراد ${fresh.length} سجل${cost.length - fresh.length ? ` (${cost.length - fresh.length} موجود من قبل)` : ''}`, 'import');
  }
  const save = {
    donations: async (d) => {
      const ops = [], parties = new Map(), take = d.rows.filter(r => r.ok), ids = new Set(); let old = 0;
      take.forEach(r => {
        const no = String(r.receiptNo).trim(), id = L.receiptId('cash', no);
        if (!no || /[/\\]/.test(no)) throw new Error(`رقم إيصال غير صحيح في الصف ${r.row}`);
        if (ids.has(id)) throw new Error(`رقم الإيصال ${no} مكرر. غيّره أو ألغِ اختياره`);
        ids.add(id);
        if (S.receipts.some(x => x._id === id)) { old++; return; }
        // بلا تاريخ: تاريخ أقرب إيصال قبله ويبقى للمراجعة
        const prev = d.rows.slice(0, d.rows.indexOf(r)).reverse().find(x => x.date), date = r.date || (prev || d.rows.find(x => x.date) || { date: core.today() }).date;
        let partyId = '';
        if (r.partyName) { const key = L.norm(r.partyName), f = S.parties.find(p => L.norm(p.name) === key); partyId = f ? f._id : parties.get(key); if (!partyId) { partyId = DB.newId('parties'); parties.set(key, partyId); ops.push({ op: 'add', col: 'parties', id: partyId, data: { name: r.partyName, roles: ['donor'], active: true } }); } }
        ops.push({ op: 'add', col: 'receipts', id, data: Object.assign({ book: 'cash', receiptNo: no, date, amount: r.void ? 0 : r.amount, partyId, partyName: r.partyName, method: r.method, chequeNo: r.chequeNo, imported: true }, r.void ? { void: true, voidReason: 'ملغي في السجل القديم' } : {}, r.warn.length && !r.void && !r.checked ? { review: true, reviewNote: r.warn.join('، ') } : {}) });
      });
      if (!ops.length) throw new Error('كل الإيصالات المختارة موجودة بالفعل');
      return run(ops, `تم استيراد ${ids.size - old} إيصال`, 'import');
    },
    annual: (d) => { if (!/^20\d\d$/.test(d.year)) throw new Error('اكتب السنة'); return saveCosts(d, () => d.rows.flatMap(r => r.months.map((a, i) => ({ period: `${d.year}-${String(i + 1).padStart(2, '0')}`, itemId: r.useId, itemName: r.useName, funderId: d.funderId, amount: a })))); },
    settlement: (d) => { if (!d.period) throw new Error('اختر الشهر'); return saveCosts(d, () => d.rows.flatMap(r => r.cells.map((a, i) => ({ period: d.period, itemId: r.useId, itemName: r.useName, funderId: d.funderIds[i], amount: a })))); },
    budget: async (d) => {
      if (!/^20\d\d$/.test(d.year)) throw new Error('اكتب السنة');
      guard(d, []);
      const id = L.budgetId(d.projectId, d.year), old = S.budgets.find(b => b._id === id);
      if (old && old.status === 'approved') throw new Error('ميزانية هذه السنة معتمدة');
      if (old && !confirm('توجد ميزانية محفوظة لهذه السنة. استبدالها بالملف؟')) return null;
      const ops = resolveItems(d);
      return run([...ops, { op: old ? 'update' : 'add', col: 'budgets', id, data: { projectId: d.projectId, year: String(d.year), funderId: 'all', adminPct: round2(L.parseNum(d.adminPct)) || 0, status: 'draft', sections: d.sections.map(s => ({ title: s.title, rows: s.rows.map(r => ({ itemId: r.useId, description: r.description, qty: r.qty, price: r.price })) })) } }], 'تم استيراد الميزانية كمسودة. راجعها ثم اعتمدها.', 'import');
    }
  };

  document.addEventListener('change', async (e) => {
    const el = e.target, d = files && files[cur];
    if (el.dataset && 'imFile' in el.dataset && el.files[0]) {
      ctx.showLoader(true);
      try { const found = detect(await readXlsx(await el.files[0].arrayBuffer())); if (!found.length) throw new Error('لم أتعرف على أي نموذج في هذا الملف'); files = found.map(prepare); cur = 0; all = false; } catch (err) { fail(err); }
      ctx.showLoader(false); redraw(); return;
    }
    if (!d || !el.dataset) return;
    const { im, imItem, imRow, f, i } = el.dataset;
    if (im === 'col') d.funderIds[+i] = el.value;
    else if (im) { d[im] = el.type === 'checkbox' ? el.checked : el.value.trim(); if (im === 'projectId') { d.funderId = d.projectId ? ui.funders(d.projectId)[0][0] : L.ORG; if (d.kind === 'settlement') matchColumns(d); redraw(); } }
    else if (imItem) rowsOf(d)[+imItem].itemId = el.value;
    else if (imRow) { const r = d.rows[+imRow]; r[f] = f === 'ok' ? el.checked : el.value; if (f === 'date') r.checked = true; }
  });
  core.importHTML = () => `<div id="im-box">${html()}</div>`;
  const actions = {
    'im-sheet': (el) => { cur = +el.dataset.i; all = false; redraw(); }, 'im-all': (el) => { all = !!el.dataset.v; redraw(); }, 'im-cancel': () => { files = null; redraw(); },
    'im-swap': (el) => { const r = files[cur].rows[+el.dataset.i]; r.date = r.swap; r.swap = ''; r.checked = true; r.warn = r.warn.filter(w => !/معكوسان|بعيد|كنص/.test(w)); redraw(); },
    'im-save': async (el) => { el.disabled = true; try { const r = await save[files[cur].kind](files[cur]); if (r) { files.splice(cur, 1); cur = 0; if (!files.length) files = null; afterSave(r); redraw(); } } catch (e) { fail(e); } el.disabled = false; }
  };
  return { panels: {}, actions, models: {} };
}
