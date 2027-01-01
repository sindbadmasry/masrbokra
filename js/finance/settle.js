/* =========================================================
   التسويات الشهرية والسنوية وإقفال الشهر، والميزانية ومقارنتها بالفعلي
   ========================================================= */
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';

export function initSettle(core) {
  const { S, UI, ui, esc, money, moneyText, today, run, openForm, btn, options, afterSave, ctx } = core;
  const { monthLabel, round2 } = F;
  const isAdmin = () => core.me().role === 'Admin';
  const fail = (e) => ctx.toast(e.message || 'حدث خطأ', 'error');
  const project = () => { const p = ui.projects(true); return p.find(x => x._id === UI.stProject) || p.find(x => x._id === ui.last().projectId) || p[0]; };
  const month = () => ui.month('stMonth');
  const stored = (p, m) => S.settlements.find(s => s._id === L.settlementId(p._id, m));
  const compute = (p, m) => { const D = ui.data(); return L.settlementOf({ project: p, period: m, transactions: D.transactions, items: D.items, parties: S.parties, settlement: stored(p, m) }); };
  const openTx = (m) => S.transactions.filter(t => L.isUnallocated(t) && L.periodOf(t) === m);
  const projectSelect = (key, value, all) => `<select class="input-field" data-of-change="${key}" aria-label="المشروع">${options([...(all ? [['', 'كل المشاريع']] : []), ...ui.projects(true).map(p => [p._id, p.name])], value)}</select>`;
  const base = (p, m) => { const s = stored(p, m); return { projectId: p._id, period: m, status: (s && s.status) || 'draft', overrides: (s && s.overrides) || [], revision: (s && s.revision) || 0 }; };
  const saveS = (p, m, data, msg) => run([{ op: stored(p, m) ? 'update' : 'add', col: 'settlements', id: L.settlementId(p._id, m), data: Object.assign(base(p, m), data) }], msg);
  /** نسخة لكل ممول ونسخة الشؤون، حتى لو الشهر بلا بيانات */
  const exportButtons = (p) => { const fs = p ? ui.funders(p._id).filter(([f]) => f !== L.ORG) : [['none', 'الممول']]; return fs.map(([f, n]) => btn('st-excel', `Excel نسخة ${esc(n)}`, 'fa-file-excel', 'btn-success', `data-funder="${esc(f)}"`)).join('') + btn('st-excel', 'Excel نسخة الشؤون (كل الجهات)', 'fa-file-excel', 'btn-success') + fs.map(([f, n]) => btn('st-print', `طباعة ${esc(n)}`, 'fa-print', 'btn-outline', `data-funder="${esc(f)}"`)).join('') + btn('st-print', 'طباعة نسخة الشؤون', 'fa-print', 'btn-outline'); };
  const noProject = (more = '') => ui.empty('أضف مشروعاً أولاً', btn('fin-settings', 'إضافة مشروع', 'fa-plus', 'btn-primary', 'data-tab="projects"')) + more;
  /** نموذج فارغ يُعاين ويُصدَّر قبل إضافة أول مشروع أو ميزانية */
  const blankProject = () => ({ _id: '', name: 'المشروع', funders: [{ partyId: 'none', adminPct: 0 }] });
  const budgetOrBlank = () => budget() || { projectId: (project() || {})._id || '', year: ui.year(), funderId: 'all', adminPct: +(((project() || {}).funders || [])[0] || {}).adminPct || 0, status: 'draft', sections: [] };

  function settlementHTML() {
    const p = project(), m = month();
    if (!p) return noProject(`<div class="btn-row">${exportButtons(null)}</div>`);
    const s = compute(p, m), closed = ui.isClosed(m), ok = s.status === 'approved', open = openTx(m), fs = s.funders;
    const cell = (r, f) => { const v = r.cells[f.id] || 0, o = r.over && f.id in r.over; return `<td data-l="${esc(f.name)}"><button class="fin-cell-ro ${o ? 'over' : ''}" ${ok ? `data-action="fin-drill" data-go="${esc(JSON.stringify({ period: m, projectId: p._id, itemId: r.itemId, funderId: f.id }))}"` : `data-action="st-cell" data-item="${esc(r.itemId)}" data-funder="${esc(f.id)}"`} ${o ? `title="تعديل يدوي: ${esc(r.over[f.id])}"` : ''}>${core.plain(v)}${o ? ' ✎' : ''}</button></td>`; };
    const row = (label, fn, cls) => `<tr class="${cls}"><td class="t">${label}</td>${fs.map(f => `<td data-l="${esc(f.name)}">${fn(f)}</td>`).join('')}<td data-l="الإجمالي">${fn(null)}</td></tr>`;
    const all = (k) => F.sum(Object.values(s.totals), t => t[k]);
    return `
      <div class="fin-status">${ui.statusChip(ok ? `معتمدة${s.revision > 1 ? ` — مراجعة ${s.revision}` : ''}` : 'مسودة', ok ? 'ok' : 'wait')} ${closed ? ui.statusChip('الشهر مقفل', 'bad') : ''}
        ${ok && s.settlement.approvedByName ? `<small class="muted-note">اعتمدها ${esc(s.settlement.approvedByName)} ${esc(ctx.fmtDate(s.settlement.approvedDate))}</small>` : ''}</div>
      ${open.length ? `<p class="fin-note warn"><i class="fas fa-triangle-exclamation"></i> ${open.length} حركة في الشهر لم تُوزع على مشروع، ومبلغها ${money(F.sum(open, t => t.amount))} ليس في التسوية. <button class="chip" data-action="fin-show-open">توزيعها</button></p>` : ''}
      ${ok && Math.abs(s.drift) > 0.004 ? `<p class="fin-note warn">تغيرت الحركات بعد الاعتماد: يوجد فرق ${money(s.drift)} عن المعتمد. ${isAdmin() ? '<button class="chip" data-action="st-revise">إصدار مراجعة جديدة</button>' : 'اطلب من المدير إصدار مراجعة.'}</p>` : ''}
      ${s.rows.length ? `<div class="table-container"><table class="office-table fin-grid ro"><thead><tr><th class="t">البند</th>${fs.map(f => `<th>${esc(f.name)}</th>`).join('')}<th>الإجمالي</th></tr></thead>
        <tbody>${s.rows.map(r => `<tr><td class="t"><b>${esc(r.name)}</b></td>${fs.map(f => cell(r, f)).join('')}<td class="tot" data-l="الإجمالي">${core.plain(r.total)}</td></tr>`).join('')}</tbody>
        <tfoot>${row('الإجمالي', f => core.plain(f ? s.totals[f.id].subtotal : s.total), 'sub')}${!all('admin') && !Object.values(s.totals).some(x => x.adminPct) ? '' : row('المصاريف الإدارية', f => f ? (s.totals[f.id].adminPct ? `${core.plain(s.totals[f.id].admin)} <small>${s.totals[f.id].adminPct}%</small>` : '-') : core.plain(all('admin')), 'sub')}${row('المستحق', f => `<b>${core.plain(f ? s.totals[f.id].due : all('due'))}</b>`, 'grand')}
        ${row('المحصّل بالشيكات', f => !f || f.id === L.ORG ? '' : core.plain(L.collectedFor(S.cheques, { projectId: p._id, period: m, funderId: f.id })), 'sub')}</tfoot></table></div>
        ${ok ? '' : '<p class="muted-note">اضغط على أي مبلغ لتفاصيله أو لتعديله يدوياً بسبب. التعديل يخص التسوية فقط ولا يغير الحركات.</p>'}`
      : ui.empty(`لا توجد مصروفات على ${esc(p.name)} في ${esc(monthLabel(m))}`, btn('fin-new-expense', 'تسجيل مصروف', 'fa-plus'))}
      <div class="btn-row">${exportButtons(p)}
        ${!ok && s.rows.length ? btn('st-approve', 'اعتماد التسوية', 'fa-check', 'btn-primary') : ''}${ok && isAdmin() ? btn('st-reopen', 'إعادة فتح التسوية', 'fa-lock-open', 'btn-outline') : ''}
        ${isAdmin() ? (closed ? btn('fin-open-period', 'فتح الشهر', 'fa-lock-open', 'btn-outline', `data-p="${m}"`) : btn('fin-close-period', `إقفال ${monthLabel(m)}`, 'fa-lock', 'btn-outline', `data-p="${m}"`)) : ''}</div>`;
  }

  /* ---------------- السنوية ---------------- */
  const annualModel = () => { const list = ui.projects(true).filter(p => !UI.anProject || p._id === UI.anProject); return M.annualSettlement(ui.data(), { projects: list.length ? list : [blankProject()], year: ui.year(), funderId: UI.anFunder || 'all' }); };
  const allFunders = () => [...new Map(ui.projects(true).flatMap(p => ui.funders(p._id))).entries()];

  /* ---------------- الميزانية ---------------- */
  let draft = null; // تعديل لم يُحفظ بعد
  const budgetKey = () => { const p = project(); return p ? L.budgetId(p._id, ui.year()) : ''; };
  const budget = () => S.budgets.find(b => b._id === budgetKey());
  const blankBudget = () => { const p = project(), f = (p.funders || [])[0]; return { projectId: p._id, year: ui.year(), funderId: f ? f.partyId : 'all', adminPct: f ? +f.adminPct || 0 : 0, status: 'draft', sections: [{ title: 'بنود المشروع', rows: [{ itemId: '', description: '', qty: '', price: '' }] }] }; };
  const startDraft = (b) => { draft = JSON.parse(JSON.stringify({ _key: budgetKey(), projectId: b.projectId, year: String(b.year), funderId: b.funderId || 'all', adminPct: +b.adminPct || 0, status: 'draft', sections: b.sections || [] })); draft.dirty = false; };
  const editing = () => draft && draft._key === budgetKey();
  const clean = (d) => ({ projectId: d.projectId, year: d.year, funderId: d.funderId, adminPct: L.parseNum(d.adminPct) || 0, status: d.status, sections: d.sections.map(s => ({ title: s.title || 'باب', rows: s.rows.filter(r => r.itemId || r.description || r.price).map(r => ({ itemId: r.itemId || '', description: r.description || '', qty: L.parseNum(r.qty) || 0, price: L.parseNum(r.price) || 0 })) })).filter(s => s.rows.length) });
  function budgetHTML() {
    const p = project();
    if (!p) return noProject();
    const b = budget();
    if (!editing()) {
      if (!b) { const prev = S.budgets.find(x => x._id === L.budgetId(p._id, +ui.year() - 1)), docs = S.documents.filter(d => d.type === 'budget' && !d.trashed); return ui.empty(`لا توجد ميزانية لـ ${esc(p.name)} في ${ui.year()}`, `<div class="btn-row">${btn('bg-new', 'ميزانية جديدة', 'fa-plus')}${prev ? btn('bg-copy', `نسخ ميزانية ${+ui.year() - 1}`, 'fa-copy', 'btn-outline') : ''}${docs.length ? btn('bg-from-doc', 'نقل من مستندات الميزانية القديمة', 'fa-file-import', 'btn-outline') : ''}</div>`); }
      const ok = b.status === 'approved';
      return `<div class="fin-status">${ui.statusChip(ok ? 'معتمدة' : 'مسودة', ok ? 'ok' : 'wait')}</div>${ui.modelHTML(M.budgetPlan(ui.data(), b))}
        <div class="btn-row">${!ok || isAdmin() ? btn('bg-edit', 'تعديل', 'fa-pen') : ''}${!ok ? btn('bg-approve', 'اعتماد', 'fa-check', 'btn-success') : ''}${btn('fin-print', 'طباعة', 'fa-print', 'btn-outline', 'data-model="budget"')}</div>`;
    }
    const t = L.budgetTotals(clean(draft), project()), items = [['', 'بند المصروف...'], ...ui.items('expense').map(i => [i._id, i.name])];
    return `<div class="fin-budget"><div class="fin-form-row"><label>الممول<select class="input-field" data-bg="funderId">${options([['all', 'كل الجهات'], ...ui.funders(p._id)], draft.funderId)}</select></label>${L.adminOn(p) ? `<label>المصاريف الإدارية %<input class="input-field" inputmode="decimal" data-bg="adminPct" value="${esc(draft.adminPct)}"></label>` : ''}</div>
      ${draft.sections.map((s, i) => `<section><div class="fin-sec-head"><input class="input-field" data-bg="title" data-s="${i}" value="${esc(s.title)}" placeholder="اسم الباب" aria-label="اسم الباب"><b data-bg-sum="${i}">${money(t.sections[i] || F.sum(s.rows, L.budgetRowAmount))}</b><button class="icon-btn mini" data-action="bg-del-sec" data-s="${i}" aria-label="حذف الباب" style="color:var(--danger)"><i class="fas fa-trash"></i></button></div>
        ${s.rows.map((r, j) => `<div class="fin-bg-row"><select class="input-field" data-bg="itemId" data-s="${i}" data-r="${j}" aria-label="البند">${options(items, r.itemId)}</select><input class="input-field" data-bg="description" data-s="${i}" data-r="${j}" value="${esc(r.description)}" placeholder="البيان" aria-label="البيان"><input class="input-field" inputmode="decimal" data-bg="qty" data-s="${i}" data-r="${j}" value="${esc(r.qty)}" placeholder="العدد" aria-label="العدد"><input class="input-field" inputmode="decimal" data-bg="price" data-s="${i}" data-r="${j}" value="${esc(r.price)}" placeholder="السعر" aria-label="السعر"><b data-bg-amt="${i}-${j}">${core.plain((L.parseNum(r.qty) || 0) * (L.parseNum(r.price) || 0))}</b><button class="icon-btn mini" data-action="bg-del-row" data-s="${i}" data-r="${j}" aria-label="حذف السطر" style="color:var(--danger)"><i class="fas fa-times"></i></button></div>`).join('')}
        ${btn('bg-add-row', 'سطر', 'fa-plus', 'btn-outline', `data-s="${i}"`)}</section>`).join('')}
      <div class="btn-row">${btn('bg-add-sec', 'باب جديد', 'fa-folder-plus', 'btn-outline')}</div>
      <p class="fin-note" id="bg-total">${totalText(t)}</p><div class="btn-row">${btn('bg-save', 'حفظ الميزانية', 'fa-check', 'btn-success')}${btn('bg-cancel', 'إلغاء', 'fa-times', 'btn-outline')}</div></div>`;
  }
  const totalText = (t) => !t.admin ? `إجمالي الميزانية <b>${money(t.due)}</b>` : `إجمالي البنود <b>${money(t.subtotal)}</b> + إداري <b>${money(t.admin)}</b> = <b>${money(t.due)}</b>`;
  document.addEventListener('input', (e) => {
    const d = e.target.dataset;
    if (!d || !d.bg || !editing()) return;
    draft.dirty = true;
    if (d.s === undefined) draft[d.bg] = e.target.value;
    else if (d.r === undefined) draft.sections[+d.s].title = e.target.value;
    else {
      const r = draft.sections[+d.s].rows[+d.r]; r[d.bg] = e.target.value;
      const a = document.querySelector(`[data-bg-amt="${d.s}-${d.r}"]`), amt = (x) => round2((L.parseNum(x.qty) || 0) * (L.parseNum(x.price) || 0));
      if (a) a.textContent = core.plain(amt(r));
      const s = document.querySelector(`[data-bg-sum="${d.s}"]`); if (s) s.innerHTML = money(F.sum(draft.sections[+d.s].rows, amt));
    }
    const tt = document.getElementById('bg-total'); if (tt) tt.innerHTML = totalText(L.budgetTotals(clean(draft), project()));
  });
  /** بند المصروف الأقرب لاسم مكتوب */
  const guessItem = (text) => { const n = L.norm(text), list = ui.items('expense'); return (list.find(i => L.norm(i.name) === n) || list.find(i => n.includes(L.norm(i.name))) || {})._id || ''; };

  const panels = {
    settlement: { toolbar: () => `${projectSelect('stProject', (project() || {})._id)}<input type="month" class="input-field" data-of-change="stMonth" value="${esc(month())}" aria-label="الشهر">`, body: settlementHTML },
    annual: {
      toolbar: () => `${projectSelect('anProject', UI.anProject, true)}<select class="input-field" data-of-change="anFunder" aria-label="الجهة">${options([['all', 'كل الجهات'], ...allFunders()], UI.anFunder)}</select>${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-success', 'data-model="annual"')}${btn('fin-print', 'طباعة', 'fa-print', 'btn-outline', 'data-model="annual"')}`,
      body: () => { const m = annualModel(); return m ? ui.sheetsHTML(m) : noProject(); }
    },
    periods: {
      body: () => `<p class="muted-note">الشهر المقفل لا تُضاف إليه حركة ولا تُعدّل من أي جهاز. الإقفال والفتح للمدير فقط، وكل فتح يُسجل بسببه.</p><div class="fin-months">${L.periodsOfYear(ui.year()).map(p => { const c = ui.isClosed(p), d = S.periods.find(x => x._id === p), n = S.transactions.filter(t => L.isLive(t) && L.periodOf(t) === p).length, open = openTx(p).length; return `<div class="fin-month ${c ? 'closed' : ''}"><b>${esc(monthLabel(p))}</b><small>${n} حركة${open ? ` • <span class="neg">${open} بلا توزيع</span>` : ''}</small>${c ? `<small><i class="fas fa-lock"></i> ${esc(d.closedByName || '')}</small>` : d && d.reason ? `<small>فُتح: ${esc(d.reason)}</small>` : ''}${isAdmin() ? (c ? btn('fin-open-period', 'فتح', 'fa-lock-open', 'btn-outline', `data-p="${p}"`) : btn('fin-close-period', 'إقفال', 'fa-lock', 'btn-outline', `data-p="${p}"`)) : ''}</div>`; }).join('')}</div>`
    },
    budget: { toolbar: () => `${projectSelect('stProject', (project() || {})._id)}${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-success', 'data-model="budget"')}`, mount: (el) => { el.innerHTML = budgetHTML(); }, refresh: (force) => { const el = document.getElementById('office-panel-body'); if (el && (force || !editing())) el.innerHTML = budgetHTML(); } },
    'budget-actual': {
      toolbar: () => `${projectSelect('stProject', (project() || {})._id)}${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-success', 'data-model="budgetActual"')}${btn('fin-print', 'طباعة', 'fa-print', 'btn-outline', 'data-model="budgetActual"')}`,
      body: () => { if (!project()) return noProject(); return budget() ? ui.modelHTML(M.budgetActual(ui.data(), budget(), lastMonth())) : ui.empty('أدخل الميزانية التقديرية أولاً', `<button class="btn btn-primary btn-sm" data-action="of-open" data-panel="budget">الميزانية التقديرية</button>`); }
    }
  };
  /** آخر شهر فيه مصروف، حتى لا يقل المتوقع بسبب شهر لم يُدخل بعد */
  const lastMonth = () => { const y = ui.year(), list = S.transactions.filter(t => L.isLive(t) && t.type === 'expense' && L.periodOf(t).startsWith(y)).map(L.periodOf).sort(); return list.length ? list[list.length - 1] : `${y}-12`; };

  const redrawBudget = () => core.refresh(true);
  const actions = {
    'fin-show-open': () => { UI.fState = 'open'; core.open('expenses'); },
    'st-cell': (el) => {
      const p = project(), m = month(), s = compute(p, m), { item, funder } = el.dataset, r = s.rows.find(x => x.itemId === item), n = M.namesOf(ui.data()), calc = (r && r.computed[funder]) || 0, cur = (r && r.cells[funder]) || 0, over = r && funder in r.over;
      openForm({
        title: `${esc(n.item(item))} — ${esc(n.funder(funder))}`, submitLabel: 'حفظ التعديل',
        fields: [{ id: 'i', type: 'info', html: `المحسوب من الحركات: <b>${money(calc)}</b> <button type="button" class="chip" data-action="fin-drill" data-go="${esc(JSON.stringify({ period: m, projectId: p._id, itemId: item, funderId: funder }))}">عرض الحركات</button>` },
          { id: 'amount', label: 'المبلغ في التسوية', type: 'number', min: 0, value: cur, required: true }, { id: 'reason', label: 'سبب التعديل', type: 'text', value: over ? r.over[funder] : '', help: 'اكتب المبلغ المحسوب نفسه لإلغاء التعديل اليدوي.' }],
        onSubmit: (v) => { const same = round2(v.amount) === round2(calc); if (!same && !v.reason) throw new Error('اكتب سبب التعديل'); const rest = base(p, m).overrides.filter(o => !(o.itemId === item && o.funderId === funder)); return saveS(p, m, { overrides: same ? rest : [...rest, { itemId: item, funderId: funder, amount: v.amount, reason: v.reason }] }, 'تم حفظ التعديل'); }
      });
    },
    'st-approve': async () => {
      const p = project(), m = month(), s = compute(p, m), n = openTx(m).length;
      if (n && !confirm(`يوجد ${n} حركة في الشهر لم تُوزع على مشروع ولن تدخل التسوية. اعتماد رغم ذلك؟`)) return;
      if (!confirm(`اعتماد تسوية ${p.name} عن ${monthLabel(m)} بإجمالي ${moneyText(s.total)}؟`)) return;
      try { afterSave(await saveS(p, m, { status: 'approved', snapshot: L.snapshotOf(s), revision: s.revision + 1, approvedByName: core.me().name, approvedDate: today() }, 'تم اعتماد التسوية')); } catch (e) { fail(e); }
    },
    'st-revise': async () => { const p = project(), m = month(), s = compute(p, m); if (!confirm(`إصدار مراجعة ${s.revision + 1} بإجمالي ${moneyText(s.live.total)} بدلاً من ${moneyText(s.total)}؟`)) return; try { afterSave(await saveS(p, m, { status: 'approved', snapshot: L.snapshotOf(s.live), revision: s.revision + 1, approvedByName: core.me().name, approvedDate: today() }, 'صدرت المراجعة الجديدة')); } catch (e) { fail(e); } },
    'st-reopen': async () => { if (!confirm('إعادة التسوية إلى مسودة لتعديلها؟')) return; try { afterSave(await saveS(project(), month(), { status: 'draft', snapshot: null }, 'التسوية الآن مسودة')); } catch (e) { fail(e); } },
    'st-excel': (el) => ui.excel(withDocs(el.dataset.funder), project() ? () => actions['st-mail'](el) : null),
    'st-mail': async (el) => {
      const p = project(), m = month(), fid = el.dataset.funder, x = withDocs(fid), name = fid ? M.namesOf(ui.data()).funder(fid) : '', t = compute(p, m);
      if (t.status !== 'approved' && !confirm('التسوية لم تُعتمد بعد وقد تتغير أرقامها. إرسالها الآن؟')) return;
      core.sendMail({ title: `إرسال تسوية ${esc(monthLabel(m))}${name ? ` — ${esc(name)}` : ''}`, partyId: fid, subject: `تسوية ${p.name} عن شهر ${monthLabel(m)}`, docs: M.docsOf(ui.data(), { projectId: p._id, from: m, to: m, ...(fid ? { funderId: fid } : {}) }), files: () => core.mailFiles(x),
        body: `السادة / ${name || '...'}\nتحية طيبة وبعد،،\n\nمرفق لسيادتكم تسوية ${p.name} عن شهر ${monthLabel(m)}${fid && t.totals[fid] ? ` بإجمالي مستحق ${moneyText(t.totals[fid].due)}` : ` بإجمالي ${moneyText(t.total)}`}، ومعها المستندات المؤيدة.\n\nوتفضلوا بقبول فائق الاحترام والتقدير،،\nجمعية مصر بكرة للتنمية` });
    }, 'st-print': (el) => ui.printModel(model(el.dataset.funder)),
    'fin-close-period': async (el) => { const p = el.dataset.p, n = openTx(p).length; if (!confirm(`إقفال ${monthLabel(p)}؟ لن يستطيع أحد إضافة أو تعديل حركاته.${n ? `\nتنبيه: ${n} حركة فيه لم تُوزع.` : ''}`)) return; try { afterSave(await run([{ op: 'set', col: 'periods', id: p, data: { status: 'closed', closedByName: core.me().name, closedDate: today() } }], `تم إقفال ${monthLabel(p)}`)); } catch (e) { fail(e); } },
    'fin-open-period': (el) => openForm({ title: `فتح ${monthLabel(el.dataset.p)}`, submitLabel: 'فتح الشهر', fields: [{ id: 'reason', label: 'سبب الفتح', type: 'text', required: true }], onSubmit: (v) => run([{ op: 'set', col: 'periods', id: el.dataset.p, data: { status: 'open', reason: v.reason, openedByName: core.me().name } }], 'تم فتح الشهر') }),
    'bg-new': () => { startDraft(blankBudget()); redrawBudget(); }, 'bg-edit': () => { startDraft(budget()); redrawBudget(); },
    'bg-copy': () => { const b = S.budgets.find(x => x._id === L.budgetId(project()._id, +ui.year() - 1)); startDraft(Object.assign({}, b, { year: ui.year() })); redrawBudget(); },
    'bg-cancel': () => { if (draft.dirty && !confirm('تجاهل التعديلات؟')) return; draft = null; redrawBudget(); },
    'bg-add-sec': () => { draft.sections.push({ title: '', rows: [{ itemId: '', description: '', qty: '', price: '' }] }); redrawBudget(); },
    'bg-add-row': (el) => { draft.sections[+el.dataset.s].rows.push({ itemId: '', description: '', qty: '', price: '' }); redrawBudget(); const all = document.querySelectorAll(`[data-bg="itemId"][data-s="${el.dataset.s}"]`); if (all.length) all[all.length - 1].focus(); },
    'bg-del-row': (el) => { draft.sections[+el.dataset.s].rows.splice(+el.dataset.r, 1); redrawBudget(); },
    'bg-del-sec': (el) => { if (draft.sections[+el.dataset.s].rows.some(r => r.itemId || r.price) && !confirm('حذف الباب وكل سطوره؟')) return; draft.sections.splice(+el.dataset.s, 1); redrawBudget(); },
    'bg-save': async () => {
      const data = clean(draft), rows = data.sections.flatMap(s => s.rows), miss = rows.filter(r => !r.itemId).length;
      if (!rows.length) return ctx.toast('أضف سطراً واحداً على الأقل', 'warning');
      if (miss && !confirm(`${miss} سطر بدون «بند المصروف». ستُحسب في الإجمالي لكن لن تُقارن بالفعلي. حفظ؟`)) return;
      try { const r = await run([{ op: budget() ? 'update' : 'add', col: 'budgets', id: draft._key, data }], 'تم حفظ الميزانية'); draft = null; afterSave(r); redrawBudget(); } catch (e) { fail(e); }
    },
    'bg-approve': async () => { if (!confirm('اعتماد الميزانية؟ بعدها لا يعدلها إلا المدير.')) return; try { afterSave(await run([{ op: 'update', col: 'budgets', id: budgetKey(), data: { status: 'approved', approvedByName: core.me().name, approvedDate: today() } }], 'تم اعتماد الميزانية')); } catch (e) { fail(e); } },
    'bg-from-doc': () => openForm({
      title: 'نقل ميزانية من المستندات', submitLabel: 'نقل للمراجعة',
      fields: [{ id: 'doc', label: 'المستند', type: 'select', options: S.documents.filter(d => d.type === 'budget').map(d => [d._id, d.title || 'ميزانية']) }, { id: 'i', type: 'info', html: 'تُنقل الأبواب والسطور إلى مسودة تراجعها وتربط كل سطر ببنده قبل الحفظ. المستند الأصلي يبقى كما هو.' }],
      onSubmit: (v) => {
        const d = S.documents.find(x => x._id === v.doc), t = ((d || {}).tables || {}).main || {};
        const secs = (t.sections || [{ title: 'بنود', rows: t.rows || [] }]).map(s => ({ title: s.title || 'باب', rows: (s.rows || []).filter(r => r.item || r.price).map(r => ({ itemId: guessItem(`${r.item || ''}`) || guessItem(s.title || ''), description: r.item || '', qty: r.count || 1, price: r.price || 0 })) })).filter(s => s.rows.length);
        if (!secs.length) throw new Error('لا توجد سطور في هذا المستند');
        startDraft(Object.assign(blankBudget(), { adminPct: +((d.params || {}).adminPct ?? 10), sections: secs })); setTimeout(redrawBudget, 50);
        return { message: 'راجع السطور ثم اضغط حفظ' };
      }
    })
  };
  const withDocs = (fid) => { const p = project(); return p ? M.withDocs(ui.data(), model(fid), { projectId: p._id, from: month(), to: month(), ...(fid ? { funderId: fid } : {}) }) : model(fid); };
  const model = (funderId) => { const D = ui.data(), a = { project: project() || blankProject(), period: month(), funderId }; return funderId ? M.funderSettlement(D, a) : M.fullSettlement(D, a); };
  return { panels, actions, compute, models: { annual: annualModel, budget: () => M.budgetPlan(ui.data(), budgetOrBlank()), budgetActual: () => M.budgetActual(ui.data(), budgetOrBlank(), lastMonth()) } };
}
