/* =========================================================
   المصروفات والوارد والحسابات:
   تسجيل مصروف سريع، شبكة الشهر، الإيصالات، الشيكات، كشف الحساب والتحويلات
   ========================================================= */
import * as DB from '../data.js';
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';
import { RECEIPT_BOOKS, CHEQUE_STATUS, ACCOUNT_TYPES, OLD_CATEGORY_ITEM } from './defaults.js';

export function initCash(core) {
  const { S, UI, ui, esc, money, moneyText, today, run, openForm, btn, mini, options, afterSave, ctx, printDoc } = core;
  const { round2, monthLabel } = F;
  const tx = (id) => S.transactions.find(t => t._id === id);
  const fail = (e) => ctx.toast(e.message || 'حدث خطأ', 'error');
  const methods = () => ui.list('methods', F.PAYMENT_METHODS);
  const names = () => M.namesOf(ui.data());
  const mainCategory = (lines, fallback = '') => { const m = new Map(); (lines || []).forEach(l => m.set(l.itemId, (m.get(l.itemId) || 0) + l.amount)); const top = [...m.entries()].sort((a, b) => b[1] - a[1])[0]; return top ? names().item(top[0]) : fallback; };
  const nextVoucher = () => { const y = today().slice(0, 4), n = S.transactions.filter(t => t.type === 'expense' && String(t.date).startsWith(y)).map(t => parseInt(t.voucherNo, 10)).filter(Number.isFinite); return n.length ? String(Math.max(...n) + 1) : ''; };

  /* ---------------- مصروف ---------------- */

  /** أسئلة تأكيد لا تمنع: تجاوز الميزانية، ومبلغ غير معتاد للبند */
  function expenseWarnings(v, period, oldId) {
    const out = [], n = names(), year = period.slice(0, 4);
    for (const l of v) {
      const b = S.budgets.find(x => x._id === L.budgetId(l.projectId, year));
      if (b && S.settings.warnBudget !== false && (!b.funderId || b.funderId === 'all' || b.funderId === l.funderId)) {
        const plan = L.budgetByItem(b).get(l.itemId) || 0;
        const spent = F.sum(L.expenseLines(S.transactions.filter(t => t._id !== oldId), { projectId: l.projectId, itemId: l.itemId, funderId: b.funderId && b.funderId !== 'all' ? b.funderId : undefined, from: `${year}-01`, to: `${year}-12` }), x => x.amount);
        if (plan && round2(spent + l.amount) > plan) out.push(`بند «${n.item(l.itemId)}» سيتجاوز ميزانيته بـ ${moneyText(spent + l.amount - plan)}`);
      }
      if (S.settings.warnUnusual !== false) {
        const past = L.expenseLines(S.transactions.filter(t => t._id !== oldId), { projectId: l.projectId, itemId: l.itemId }).slice(-12).map(x => x.amount);
        const avg = past.length >= 3 ? F.sum(past) / past.length : 0;
        if (avg && l.amount > avg * 2) out.push(`${moneyText(l.amount)} أكبر من ضعف المعتاد في «${n.item(l.itemId)}» (${moneyText(avg)})`);
      }
    }
    return out;
  }

  function expenseForm(t, preset = {}) {
    const l = ui.last(), o = t || preset;
    const amount = () => { const n = L.parseNum((document.getElementById('of-f-amount') || {}).value); return Number.isFinite(n) ? n : 0; };
    openForm({
      title: t ? 'تعديل مصروف' : 'تسجيل مصروف', submitLabel: 'حفظ', wide: true,
      again: t ? null : (v) => expenseForm(null, { date: v.date, period: v.period, accountId: v.accountId }),
      fields: [
        { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', value: o.amount || '', required: true, big: true },
        { id: 'date', label: 'التاريخ', type: 'date', value: o.date || today(), required: true },
        ui.linesField({ value: o.lines || [], total: amount, suggestItem: o.itemId }),
        ui.partyField({ label: 'المستفيد / المورد (اختياري)', value: o.partyId, text: o.party }),
        { id: 'accountId', label: 'دُفع من', type: 'select', options: ui.accountOptions(), value: o.accountId || (ui.accounts().some(a => a._id === l.accountId) ? l.accountId : ui.defaultAccount()), more: true },
        { id: 'voucherNo', label: 'رقم إذن الصرف', type: 'text', value: t ? t.voucherNo || '' : nextVoucher(), dir: 'ltr', more: true },
        { id: 'method', label: 'طريقة الدفع', type: 'select', options: methods(), value: o.method || 'نقدي', more: true },
        { id: 'chequeNo', label: 'رقم الشيك الصادر', type: 'text', value: o.chequeNo || '', dir: 'ltr', more: true, showIf: v => v.method === 'شيك' },
        { id: 'reference', label: 'رقم الفاتورة / المرجع', type: 'text', value: o.reference || '', more: true },
        { id: 'period', label: 'يخص شهر', type: 'month', value: t ? L.periodOf(t) : preset.period || '', more: true, help: 'اتركه فارغاً ليتبع تاريخ الصرف. اختر شهراً آخر لو المصروف يخصه.' },
        { id: 'description', label: 'البيان', type: 'textarea', rows: 2, value: o.description || '', more: true },
        ...(t ? [] : [ui.attachField()])
      ],
      onSubmit: async (v) => {
        if (v.lines.error) throw new Error(v.lines.error);
        const period = v.period || v.date.slice(0, 7), warn = expenseWarnings(v.lines.lines, period, t && t._id);
        if (warn.length && !confirm(`${warn.join('\n')}\n\nمتابعة الحفظ؟`)) return core.STAY;
        const p = ui.partyOps(v.party, 'supplier'), id = t ? t._id : DB.newId('transactions');
        const data = { date: v.date, period, type: 'expense', category: mainCategory(v.lines.lines, t && t.category), amount: v.amount, party: p.party, partyId: p.partyId, method: v.method, reference: v.reference, description: v.description, accountId: v.accountId, voucherNo: v.voucherNo, chequeNo: v.method === 'شيك' ? v.chequeNo : '', lines: v.lines.lines };
        const ops = [...p.ops];
        if (t) ops.push({ op: 'update', col: 'transactions', id, data });
        else {
          if (v.method === 'شيك' && v.chequeNo) { data.chequeId = DB.newId('cheques'); ops.push({ op: 'add', col: 'cheques', id: data.chequeId, data: { direction: 'out', chequeNo: v.chequeNo, date: v.date, amount: v.amount, partyId: p.partyId, partyName: p.party, bank: names().account(v.accountId), accountId: v.accountId, status: 'issued', transactionId: id, allocations: [] } }); }
          Object.assign(data, ui.docMeta(v.files));
          ops.push({ op: 'add', col: 'transactions', id, data }, ...ui.attachOps(v.files, 'transactions', id));
        }
        const res = await run(ops, `تم حفظ ${moneyText(v.amount)} — ${data.category}`, 'saveExpense');
        const f = v.lines.lines[0];
        ui.remember({ projectId: f.projectId, accountId: v.accountId });
        if (!t) core.undoBar(id);
        return res;
      }
    });
  }

  /** توزيع حركة موجودة على المشاريع (المرتبات والمطالبات والحركات القديمة) */
  function allocateForm(t) {
    const need = round2(t.amount + L.offsetsTotal(t));
    openForm({
      title: `توزيع ${esc(t.category || 'الحركة')} — ${money(need)}`, submitLabel: 'حفظ التوزيع', wide: true,
      fields: [{ id: 'i', type: 'info', html: `${esc(ctx.fmtDate(t.date))} ${t.party ? '• ' + esc(t.party) : ''} ${t.description ? '• ' + esc(t.description) : ''}${need !== round2(t.amount) ? `<br>المدفوع ${money(t.amount)}، والمطلوب توزيعه ${money(need)} لأنه يشمل المستقطع من المرتبات.` : ''}` },
        ui.linesField({ value: t.lines || [], total: () => need, suggestItem: OLD_CATEGORY_ITEM[t.category] })],
      onSubmit: (v) => { if (v.lines.error) throw new Error(v.lines.error); return run([{ op: 'update', col: 'transactions', id: t._id, months: t, data: { lines: v.lines.lines } }], 'تم حفظ التوزيع'); }
    });
  }

  function bulkAllocate(list) {
    const projects = ui.projects();
    if (!projects.length) return ctx.toast('أضف مشروعاً أولاً من الإعدادات ← المشاريع', 'warning');
    let pid = ui.last().projectId || projects[0]._id;
    if (!projects.some(p => p._id === pid)) pid = projects[0]._id;
    openForm({
      title: `توزيع ${list.length} حركة مرة واحدة`, submitLabel: 'توزيع الكل',
      fields: [
        { id: 'projectId', label: 'المشروع', type: 'select', options: projects.map(p => [p._id, p.name]), value: pid },
        { id: 'funderId', label: 'الممول', type: 'select', options: [...new Map(projects.flatMap(p => ui.funders(p._id))).entries()], value: L.ORG },
        { id: 'keep', label: 'استخدم البند المقابل لاسم كل حركة إن وُجد', type: 'checkbox', value: true },
        { id: 'itemId', label: 'البند للباقي', type: 'select', options: ui.items('expense').map(i => [i._id, i.name]), value: 'i999' }
      ],
      onSubmit: (v) => {
        if (!ui.funders(v.projectId).some(([f]) => f === v.funderId)) throw new Error('هذا الممول غير مضاف للمشروع المختار');
        const byName = new Map(ui.items('expense', true).map(i => [L.norm(i.name), i._id]));
        return run(list.map(t => {
          const need = round2(t.amount + L.offsetsTotal(t)), itemId = (v.keep && (byName.get(L.norm(t.category)) || OLD_CATEGORY_ITEM[t.category])) || v.itemId;
          const p = t.source && t.source.kind === 'payroll' && S.payrolls.find(x => x.month === t.source.id);
          const post = p && L.payrollPosting(p, S.employees, { projectId: v.projectId, itemId, funderId: v.funderId, tripItemId: 'i401' });
          return { op: 'update', col: 'transactions', id: t._id, months: t, data: { lines: post && round2(L.linesTotal(post) - need) === 0 ? post.lines : [{ projectId: v.projectId, itemId, funderId: v.funderId, amount: need }] } };
        }), `تم توزيع ${list.length} حركة`);
      }
    });
  }

  /* ---------------- إلغاء حركة ---------------- */

  /** السجل الذي أنشأ الحركة يعود لحالته قبلها */
  function voidOps(t, reason) {
    const ops = [{ op: 'update', col: 'transactions', id: t._id, months: t, data: { void: true, voidReason: reason } }], k = t.source || {};
    if (k.kind === 'claim') ops.push({ op: 'update', col: 'claims', id: k.id, data: { status: 'Approved', paidDate: '', transactionId: '' } });
    if (k.kind === 'brooke' && S.brooke.some(b => b._id === k.id)) ops.push({ op: 'update', col: 'brooke', id: k.id, data: { status: 'draft', paidDate: '', transactionId: '' } });
    if (k.kind === 'advance') ops.push({ op: 'update', col: 'advances', id: k.id, data: { status: 'Cancelled' } });
    if (k.kind === 'payroll') { const p = S.payrolls.find(x => x.month === k.id); if (p) { ops.push({ op: 'update', col: 'payrolls', id: k.id, data: { status: 'approved', paidDate: '', paidAt: '', transactionId: '' } }); p.lines.forEach(l => ops.push({ op: 'update', col: 'payslips', id: `${k.id}_${l.employeeId}`, data: { status: 'approved' } })); } }
    if (t.receiptId && S.receipts.some(r => r._id === t.receiptId)) ops.push({ op: 'update', col: 'receipts', id: t.receiptId, data: { void: true, voidReason: reason } });
    if (t.chequeId && S.cheques.some(c => c._id === t.chequeId)) ops.push({ op: 'update', col: 'cheques', id: t.chequeId, data: t.type === 'income' ? { status: 'received', transactionId: '' } : { status: 'cancelled' } });
    return ops;
  }
  const voidForm = (t) => openForm({
    title: `إلغاء ${moneyText(t.amount)}`, submitLabel: 'إلغاء الحركة', danger: true,
    fields: [{ id: 'i', type: 'info', html: `${esc(M.txText(t, names()))}<br>الحركة تبقى في السجل كملغاة ولا تدخل أي حساب.${t.source ? ' والسجل المرتبط بها يعود لحالته قبل الصرف.' : ''}` }, { id: 'reason', label: 'سبب الإلغاء', type: 'text', required: true }],
    onSubmit: (v) => run(voidOps(t, v.reason), 'تم إلغاء الحركة')
  });

  const txActions = (t) => t.void ? '' : [
    t.type === 'expense' && L.isUnallocated(t) ? mini('fin-allocate', 'fa-diagram-project', 'توزيع على المشاريع', 'var(--warning)', `data-id="${t._id}"`) : '',
    mini('fin-attach', t.attachmentCount ? 'fa-paperclip' : 'fa-camera', t.attachmentCount ? `المستندات (${t.attachmentCount})` : 'إضافة مستند', t.attachmentCount ? 'var(--success)' : 'var(--text-muted)', `data-col="transactions" data-id="${t._id}"`),
    mini('of-print-receipt', 'fa-print', 'طباعة', 'var(--text-muted)', `data-id="${t._id}"`),
    !t.source && !t.receiptId && !t.settles && t.type !== 'transfer' && !(t.type === 'income' && t.chequeId) ? mini('of-edit-tx', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${t._id}"`) : t.type === 'expense' && !t.settles && !L.isUnallocated(t) && (t.lines || []).length ? mini('fin-allocate', 'fa-diagram-project', 'تعديل التوزيع', 'var(--primary)', `data-id="${t._id}"`) : '',
    mini('fin-void', 'fa-ban', 'إلغاء', 'var(--danger)', `data-id="${t._id}"`)
  ].join('');

  const linesText = (t) => { const n = names(); return (t.lines || []).map(l => `${esc(n.item(l.itemId))} • ${esc(n.funder(l.funderId))}${(t.lines || []).length > 1 ? ` ${core.plain(l.amount)}` : ''}`).join('<br>'); };

  /* ---------------- تفاصيل أي رقم ---------------- */
  function drill(go) {
    let list;
    if (go.id) { const r = S.receipts.find(x => x._id === go.id), c = S.cheques.find(x => x._id === go.id); list = [tx(go.id) || (r && tx(r.transactionId)) || (c && tx(c.transactionId))].filter(Boolean); if (!list.length) return ctx.toast(c ? 'هذا الشيك لم تُسجل له حركة في الحساب بعد' : 'لا توجد حركة فلوس لهذا السجل'); } else {
      const f = go.year ? { from: `${go.year}-01`, to: `${go.year}-12` } : go.period ? { from: go.period, to: go.period } : { from: go.from, to: go.to };
      list = [...new Set(L.expenseLines(S.transactions, Object.assign(f, { projectId: go.projectId || undefined, itemId: go.itemId || undefined, funderId: go.funderId || undefined })).map(l => l.tx))];
    }
    list.sort((a, b) => String(b.date).localeCompare(String(a.date)));
    document.getElementById('office-modal-body').innerHTML = `<h3 style="margin-top:0">الحركات (${list.length})</h3><div class="fin-list">${list.map(txCard).join('') || ui.empty('لا توجد حركات')}</div>`;
    ctx.openModal('office-modal');
  }
  function txCard(t) {
    const n = names(), out = t.type === 'expense';
    return `<div class="fin-item ${t.void ? 'void' : ''}"><div class="fin-item-main"><b>${esc(t.type === 'transfer' ? 'تحويل' : t.category || (out ? 'مصروف' : 'إيراد'))}</b> ${t.party ? esc(t.party) : ''}
      <small>${esc(ctx.fmtDate(t.date))}${L.periodOf(t) !== String(t.date).slice(0, 7) ? ` • يخص ${esc(monthLabel(L.periodOf(t)))}` : ''}${t.noCash ? ' • بيانات مستوردة' : ` • ${esc(n.account(t.accountId))}`}${t.voucherNo ? ` • إذن ${esc(t.voucherNo)}` : ''}${t.receiptNo ? ` • إيصال ${esc(t.receiptNo)}` : ''}${t.chequeNo ? ` • شيك ${esc(t.chequeNo)}` : ''}</small>
      ${t.type === 'transfer' ? `<small>${esc(M.txText(t, n))}</small>` : ''}${t.description ? `<small>${esc(t.description)}</small>` : ''}${out && (t.lines || []).length ? `<small class="fin-lines-text">${linesText(t)}</small>` : ''}
      ${L.isUnallocated(t) ? `<button class="chip warn" data-action="fin-allocate" data-id="${t._id}"><i class="fas fa-diagram-project"></i> يحتاج توزيعاً</button>` : ''}${t.void ? `<small class="neg">ملغاة: ${esc(t.voidReason || '')}</small>` : ''}</div>
      <div class="fin-item-side"><b class="${out ? 'neg' : t.type === 'income' ? 'pos' : ''}">${money(t.amount)}</b><div class="fin-item-actions">${txActions(t)}</div></div></div>`;
  }

  /* ---------------- قائمة المصروفات ---------------- */
  const PAGE = 60;
  const filterBar = (keys) => `<select class="input-field" data-of-change="fProject" aria-label="المشروع">${options([['', 'كل المشاريع'], ...ui.projects(true).map(p => [p._id, p.name])], UI.fProject)}</select>
    <select class="input-field" data-of-change="fItem" aria-label="البند">${options([['', 'كل البنود'], ...ui.items('expense', true).map(i => [i._id, i.name])], UI.fItem)}</select>${keys || ''}`;
  const expenseList = () => {
    const r = ui.range(), q = L.norm(UI.fText);
    return S.transactions.filter(t => t.type === 'expense' && (UI.fState === 'void' ? t.void : !t.void) && (UI.fState !== 'open' || L.isUnallocated(t)) && (UI.fState === 'open' || ((!r.start || t.date >= r.start) && (!r.end || t.date <= r.end)))
      && (!UI.fProject || (t.lines || []).some(l => l.projectId === UI.fProject)) && (!UI.fItem || (t.lines || []).some(l => l.itemId === UI.fItem))
      && (!q || L.norm(`${t.category} ${t.party} ${t.description} ${t.reference} ${t.voucherNo} ${t.amount}`).includes(q))).sort((a, b) => String(b.date).localeCompare(String(a.date)) || F.createdMillis(b) - F.createdMillis(a));
  };

  /* ---------------- شبكة الشهر ---------------- */
  const grid = {
    get month() { return ui.month('gridMonth'); },
    get project() { const p = ui.projects(); return p.find(x => x._id === UI.gridProject) || p.find(x => x._id === ui.last().projectId) || p[0]; }
  };
  const cellTx = (period, projectId, itemId, funderId) => [...new Set(L.expenseLines(S.transactions, { from: period, to: period, projectId, itemId, funderId }).map(l => l.tx))];
  /** الخلية تُعدَّل مباشرة إذا كانت فارغة أو فيها حركة واحدة بسطر واحد أنشئت يدوياً */
  const editable = (list) => !list.length || (list.length === 1 && (list[0].lines || []).length === 1 && !list[0].source && !(list[0].offsets || []).length && !list[0].chequeId);
  const gridItems = (p) => { const used = new Set(L.expenseLines(S.transactions, { projectId: p._id, from: grid.month, to: grid.month }).map(l => l.itemId)); return ui.items('expense', true).filter(i => used.has(i._id) || (i.active !== false && (!(p.itemIds || []).length || p.itemIds.includes(i._id)))); };
  function gridSuggest(p) {
    const prev = F.addMonths(grid.month, -1), out = new Map(), fixed = new Set(ui.items('expense').filter(i => i.recurring).map(i => i._id));
    if (!UI.gridCopy) return out;
    L.expenseLines(S.transactions, { projectId: p._id, from: prev, to: prev }).filter(l => fixed.has(l.itemId) && !l.tx.source).forEach(l => { const k = `${l.itemId}|${l.funderId}`; if (!cellTx(grid.month, p._id, l.itemId, l.funderId).length) out.set(k, round2((out.get(k) || 0) + l.amount)); });
    return out;
  }
  function gridHTML() {
    const p = grid.project, month = grid.month;
    if (!p) return ui.empty('أضف مشروعاً أولاً حتى تظهر الشبكة', btn('fin-settings', 'إضافة مشروع', 'fa-plus', 'btn-primary', 'data-tab="projects"'));
    const fs = ui.funders(p._id), closed = ui.isClosed(month), sug = gridSuggest(p), items = gridItems(p), lines = L.expenseLines(S.transactions, { projectId: p._id, from: month, to: month });
    const val = (i, f) => F.sum(lines.filter(l => l.itemId === i && l.funderId === f), l => l.amount);
    const cell = (i, f, label) => { const v = val(i, f), list = cellTx(month, p._id, i, f), ed = editable(list) && !closed, s = sug.get(`${i}|${f}`);
      return `<td data-l="${esc(label)}" class="${s && !v ? 'sug' : ''}">${ed ? `<input inputmode="decimal" class="fin-cell" data-i="${esc(i)}" data-f="${esc(f)}" data-old="${v || ''}" value="${v || ''}" placeholder="${s ? core.plain(s) : '-'}" aria-label="${esc(label)}">` : `<button class="fin-cell-ro" data-action="fin-drill" data-go="${esc(JSON.stringify({ period: month, projectId: p._id, itemId: i, funderId: f }))}">${v ? core.plain(v) : '-'}${list.length > 1 ? `<small>${list.length} حركات</small>` : ''}</button>`}<i class="fin-cell-state"></i></td>`; };
    return `${closed ? `<p class="fin-note warn"><i class="fas fa-lock"></i> ${esc(monthLabel(month))} مقفل، والشبكة للقراءة فقط.</p>` : `<p class="muted-note">اكتب في الخلية ثم انتقل: تُحفظ تلقائياً. الرقم المجمّع من أكثر من حركة يُفتح بالضغط عليه. يمكن لصق عمود من Excel.</p>`}
      ${sug.size ? `<div class="fin-note"><span>${sug.size} مبلغ مقترح من ${esc(monthLabel(F.addMonths(month, -1)))} (البنود الثابتة) باللون الباهت.</span> ${btn('fin-grid-confirm', 'حفظ المقترح', 'fa-check', 'btn-success')}</div>` : ''}
      <div class="table-container"><table class="office-table fin-grid"><thead><tr><th class="t">البند</th>${fs.map(([, l]) => `<th>${esc(l)}</th>`).join('')}<th>الإجمالي</th></tr></thead>
      <tbody>${items.map(i => `<tr><td class="t"><b>${esc(i.name)}</b></td>${fs.map(([f, l]) => cell(i._id, f, l)).join('')}<td class="tot" data-l="الإجمالي">${core.plain(F.sum(fs, ([f]) => val(i._id, f)))}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="grand"><td class="t">الإجمالي</td>${fs.map(([f, l]) => `<td data-l="${esc(l)}">${core.plain(F.sum(items, i => val(i._id, f)))}</td>`).join('')}<td data-l="الإجمالي">${core.plain(F.sum(lines, l => l.amount))}</td></tr></tfoot></table></div>`;
  }
  /** تاريخ إدخال الشبكة: اليوم إذا كان الشهر الحالي، وإلا آخر يوم في الشهر */
  const gridDate = (m) => m === today().slice(0, 7) ? today() : F.monthRange(m).end;
  async function saveCell(el, value) {
    const p = grid.project, month = grid.month, { i, f } = el.dataset, v = L.parseNum(value === undefined ? el.value : value), state = el.parentElement.querySelector('.fin-cell-state');
    const set = (c, t) => { state.className = `fin-cell-state ${c}`; state.title = t; };
    if (Number.isNaN(v) || v < 0) { set('bad', 'رقم غير صحيح'); return; }
    if (String(v || '') === el.dataset.old) { el.value = el.dataset.old; return; }
    const list = cellTx(month, p._id, i, f), cur = list[0];
    if (!editable(list)) return;
    if (!v && !cur) return;
    set('wait', 'جارٍ الحفظ');
    try {
      const line = { projectId: p._id, itemId: i, funderId: f, amount: round2(v) };
      const r = await run([!v ? { op: 'update', col: 'transactions', id: cur._id, months: cur, data: { void: true, voidReason: 'حذف من شبكة الشهر' } } : cur ? { op: 'update', col: 'transactions', id: cur._id, months: cur, data: { amount: round2(v), lines: [line] } }
        : { op: 'add', col: 'transactions', data: { date: gridDate(month), period: month, type: 'expense', category: names().item(i), amount: round2(v), party: '', method: 'نقدي', description: 'إدخال من شبكة الشهر', accountId: ui.defaultAccount(), lines: [line] } }], '');
      el.dataset.old = String(v || ''); el.value = el.dataset.old;
      set(r.result === 'local' ? 'local' : 'ok', r.result === 'local' ? 'محفوظ على الجهاز' : 'محفوظ');
    } catch (e) { set('bad', e.message); fail(e); }
  }
  document.addEventListener('change', (e) => { if (e.target.matches && e.target.matches('.fin-cell')) saveCell(e.target); });
  document.addEventListener('focusout', (e) => { if (e.target.matches && e.target.matches('.fin-cell')) setTimeout(() => { if (UI.panel === 'grid' && !(document.activeElement && document.activeElement.matches('.fin-cell'))) core.refresh(); }, 250); });
  document.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('.fin-cell') || !['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const col = [...document.querySelectorAll('.fin-cell')].filter(x => x.dataset.f === el.dataset.f), n = col[col.indexOf(el) + (e.key === 'ArrowUp' ? -1 : 1)];
    if (n) { n.focus(); n.select(); } else el.blur();
  });
  document.addEventListener('paste', async (e) => {
    const el = e.target;
    if (!el.matches || !el.matches('.fin-cell')) return;
    const rows = String(e.clipboardData.getData('text')).replace(/\r/g, '').replace(/\n$/, '').split('\n').map(r => r.split('\t'));
    if (rows.length < 2 && rows[0].length < 2) return;
    e.preventDefault();
    const trs = [...document.querySelectorAll('.fin-grid tbody tr')], tr = el.closest('tr'), r0 = trs.indexOf(tr), c0 = [...tr.children].indexOf(el.parentElement);
    const jobs = rows.flatMap((r, i) => r.map((v, j) => [trs[r0 + i] && trs[r0 + i].children[c0 + j] && trs[r0 + i].children[c0 + j].querySelector('.fin-cell'), v])).filter(([x, v]) => x && String(v).trim() !== '');
    if (!confirm(`لصق ${jobs.length} مبلغ في الشبكة؟`)) return;
    for (const [x, v] of jobs) { x.value = String(v).trim(); await saveCell(x); }
    core.refresh();
  });

  /* ---------------- الإيصالات ---------------- */
  function receiptForm(r, book = UI.rcBook || 'cash') {
    const o = r || {};
    openForm({
      title: r ? `تعديل إيصال ${esc(r.receiptNo)}` : 'إيصال جديد', wide: true,
      again: r ? null : (v) => receiptForm(null, v.book),
      fields: [
        ...(r ? [] : [{ id: 'book', label: 'الدفتر', type: 'select', options: Object.entries(RECEIPT_BOOKS), value: book, onChange: (v) => { const n = document.getElementById('of-f-receiptNo'); if (n) n.value = L.nextReceiptNo(S.receipts, v.book); } },
          { id: 'receiptNo', label: 'رقم الإيصال الورقي', type: 'text', value: L.nextReceiptNo(S.receipts, book), required: true, dir: 'ltr', inputmode: 'numeric', help: 'مقترح، وتستطيع تغييره ليطابق الدفتر' }]),
        { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', value: o.amount || '', required: true, big: true, showIf: v => (v.book || o.book) !== 'inkind' },
        { id: 'itemDescription', label: 'الصنف المتبرع به', type: 'text', value: o.itemDescription || '', required: true, showIf: v => (v.book || o.book) === 'inkind' },
        { id: 'quantity', label: 'الكمية', type: 'text', value: o.quantity || '', showIf: v => (v.book || o.book) === 'inkind' },
        { id: 'estimatedValue', label: 'القيمة التقديرية', type: 'number', value: o.estimatedValue || '', showIf: v => (v.book || o.book) === 'inkind' },
        ui.partyField({ label: 'المتبرع / المشترك', value: o.partyId, text: o.partyName, required: true }),
        { id: 'date', label: 'التاريخ', type: 'date', value: o.date || today(), required: true },
        { id: 'method', label: 'طريقة الدفع', type: 'select', options: methods(), value: o.method || 'نقدي', showIf: v => (v.book || o.book) !== 'inkind' },
        { id: 'chequeNo', label: 'رقم الشيك', type: 'text', value: o.chequeNo || '', dir: 'ltr', required: true, showIf: v => (v.book || o.book) !== 'inkind' && v.method === 'شيك', help: 'يُسجل في دفتر الشيكات «تحت التحصيل»، ويدخل رصيد البنك عند الإيداع.' },
        { id: 'bank', label: 'البنك', type: 'text', value: o.bank || '', suggest: [...new Set(S.cheques.map(c => c.bank).filter(Boolean))], showIf: v => (v.book || o.book) !== 'inkind' && v.method === 'شيك' },
        { id: 'accountId', label: 'دخل إلى', type: 'select', options: ui.accountOptions(), value: o.accountId || ui.defaultAccount(), more: true, showIf: v => (v.book || o.book) !== 'inkind' && v.method !== 'شيك' },
        { id: 'projectId', label: 'لصالح مشروع', type: 'select', options: [['', 'عام'], ...ui.projects().map(p => [p._id, p.name])], value: o.projectId || '', more: true },
        { id: 'notes', label: 'ملاحظات', type: 'text', value: o.notes || '', more: true },
        ...(r ? [] : [ui.attachField()])
      ],
      onSubmit: (v) => {
        const bk = v.book || o.book, no = r ? r.receiptNo : String(L.parseNum(v.receiptNo) || v.receiptNo).trim(), id = L.receiptId(bk, no), dup = !r && S.receipts.find(x => x._id === id);
        if (dup) throw new Error(`الإيصال ${no} مسجل من قبل في ${RECEIPT_BOOKS[bk]}: ${dup.partyName || ''}${dup.amount ? ` — ${moneyText(dup.amount)}` : ''} بتاريخ ${ctx.fmtDate(dup.date)}`);
        if (!/^[\w-]+$/.test(no)) throw new Error('رقم الإيصال أرقام أو حروف إنجليزية فقط');
        const p = ui.partyOps(v.party, 'donor'), kind = bk === 'inkind' ? 'inkind' : v.method === 'شيك' ? 'cheque' : 'cash';
        const old = r && r.transactionId && tx(r.transactionId), oldC = r && r.chequeId && S.cheques.find(c => c._id === r.chequeId);
        if (r && ((oldC && kind !== 'cheque') || (!oldC && kind === 'cheque'))) throw new Error('لتغيير طريقة الدفع من أو إلى شيك: ألغِ الإيصال وسجله من جديد');
        if (oldC && oldC.status !== 'received' && round2(v.amount) !== round2(oldC.amount)) throw new Error('الشيك أُودع بالفعل. لا يمكن تغيير مبلغه.');
        const data = { date: v.date, partyId: p.partyId, partyName: p.party, amount: kind === 'inkind' ? 0 : v.amount, method: kind === 'inkind' ? '' : v.method, chequeNo: kind === 'cheque' ? v.chequeNo : '', bank: kind === 'cheque' ? v.bank : '', projectId: v.projectId, notes: v.notes, itemDescription: v.itemDescription || '', quantity: v.quantity || '', estimatedValue: +v.estimatedValue || 0, accountId: kind === 'cash' ? v.accountId : '', review: false };
        const ops = [...p.ops], cat = bk === 'subscription' ? 'اشتراكات' : 'تبرعات';
        const txData = { date: v.date, period: v.date.slice(0, 7), type: 'income', category: cat, amount: v.amount, party: p.party, partyId: p.partyId, method: v.method, receiptNo: no, receiptId: id, description: v.notes || '', accountId: v.accountId };
        const chData = { chequeNo: v.chequeNo, bank: v.bank, date: v.date, amount: v.amount, partyId: p.partyId, partyName: p.party };
        if (r) {
          if (old) ops.push({ op: 'update', col: 'transactions', id: old._id, months: old, data: kind === 'cash' ? txData : { party: p.party, partyId: p.partyId } });
          if (oldC) ops.push({ op: 'update', col: 'cheques', id: oldC._id, data: chData });
          ops.push({ op: 'update', col: 'receipts', id: r._id, data });
        } else {
          if (kind === 'cash') { data.transactionId = DB.newId('transactions'); ops.push({ op: 'add', col: 'transactions', id: data.transactionId, data: txData }); }
          if (kind === 'cheque') { data.chequeId = DB.newId('cheques'); ops.push({ op: 'add', col: 'cheques', id: data.chequeId, data: Object.assign(chData, { direction: 'in', status: 'received', receiptId: id, receiptNo: no, allocations: [] }) }); }
          Object.assign(data, ui.docMeta(v.files));
          ops.push({ op: 'add', col: 'receipts', id, data: Object.assign({ book: bk, receiptNo: no }, data) }, ...ui.attachOps(v.files, 'receipts', id));
        }
        UI.rcBook = bk;
        return run(ops, `تم حفظ إيصال ${no}`, 'saveReceipt');
      }
    });
  }
  const voidReceipt = (r) => openForm({
    title: `إلغاء إيصال ${esc(r.receiptNo)}`, submitLabel: 'إلغاء الإيصال', danger: true,
    fields: [{ id: 'reason', label: 'السبب', type: 'text', required: true, value: '' }],
    onSubmit: (v) => {
      const t = tx(r.transactionId), c = S.cheques.find(x => x._id === r.chequeId), ops = [{ op: 'update', col: 'receipts', id: r._id, data: { void: true, voidReason: v.reason } }];
      if (t && !t.void) ops.push({ op: 'update', col: 'transactions', id: t._id, months: t, data: { void: true, voidReason: v.reason } });
      if (c) { ops.push({ op: 'update', col: 'cheques', id: c._id, data: { status: 'cancelled', allocations: [] } }); const ct = tx(c.transactionId); if (ct && !ct.void) ops.push({ op: 'update', col: 'transactions', id: ct._id, months: ct, data: { void: true, voidReason: v.reason } }); }
      return run(ops, 'تم إلغاء الإيصال');
    }
  });
  const voidNumber = (book, no) => openForm({
    title: `إيصال ${esc(no)} — ${RECEIPT_BOOKS[book]}`, submitLabel: 'تسجيله ملغياً', danger: true,
    fields: [{ id: 'i', type: 'info', html: 'لو الإيصال له مبلغ، أغلق هذه النافذة وسجّله من «إيصال جديد».' }, { id: 'date', label: 'التاريخ التقريبي', type: 'date', value: today(), required: true }, { id: 'reason', label: 'سبب الإلغاء', type: 'text', value: 'إيصال تالف', required: true }],
    onSubmit: (v) => run([{ op: 'add', col: 'receipts', id: L.receiptId(book, no), data: { book, receiptNo: String(no), date: v.date, amount: 0, partyName: '', void: true, voidReason: v.reason } }], 'تم تسجيل الرقم كملغي')
  });
  function printReceipt(r) {
    const inkind = r.book === 'inkind';
    printDoc(`${inkind ? 'إيصال استلام تبرع عيني' : r.book === 'subscription' ? 'إيصال اشتراك' : 'إيصال استلام نقدية'} رقم ${esc(r.receiptNo)}`, `<table class="report-table print-kv">
      <tr><th>استلمنا من</th><td>${esc(r.partyName || 'فاعل خير')}</td></tr>
      ${inkind ? `<tr><th>الصنف</th><td>${esc(r.itemDescription)}</td></tr><tr><th>الكمية</th><td>${esc(r.quantity || '-')}</td></tr>${r.estimatedValue ? `<tr><th>القيمة التقديرية</th><td>${money(r.estimatedValue)}</td></tr>` : ''}`
        : `<tr><th>مبلغ وقدره</th><td>${money(r.amount)}<br><small>${esc(F.amountInWords(r.amount))}</small></td></tr><tr><th>طريقة الدفع</th><td>${esc(r.method || '-')}${r.chequeNo ? ` رقم ${esc(r.chequeNo)} ${esc(r.bank || '')}` : ''}</td></tr>`}
      <tr><th>التاريخ</th><td>${esc(ctx.fmtDate(r.date))}</td></tr>${r.projectId ? `<tr><th>لصالح</th><td>${esc(names().project(r.projectId))}</td></tr>` : ''}${r.notes ? `<tr><th>ملاحظات</th><td>${esc(r.notes)}</td></tr>` : ''}</table>`);
  }

  /* ---------------- الشيكات ---------------- */
  const cheque = (id) => S.cheques.find(c => c._id === id);
  function chequeForm(c) {
    const o = c || {};
    openForm({
      title: c ? 'تعديل شيك' : 'شيك جديد',
      fields: [
        ...(c ? [] : [{ id: 'direction', label: 'الاتجاه', type: 'select', options: [['in', 'وارد من ممول أو متبرع'], ['out', 'صادر من الجمعية']], value: 'in' }]),
        { id: 'chequeNo', label: 'رقم الشيك', type: 'text', value: o.chequeNo || '', required: true, dir: 'ltr' },
        { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', value: o.amount || '', required: true, big: true },
        ui.partyField({ label: 'الجهة', value: o.partyId, text: o.partyName, required: true }),
        { id: 'date', label: 'تاريخ الشيك', type: 'date', value: o.date || today(), required: true },
        { id: 'bank', label: 'البنك', type: 'text', value: o.bank || '', suggest: [...new Set(S.cheques.map(x => x.bank).filter(Boolean))] },
        { id: 'notes', label: 'ملاحظات', type: 'text', value: o.notes || '' }
      ],
      onSubmit: (v) => {
        const dup = S.cheques.find(x => x._id !== o._id && x.chequeNo === v.chequeNo && !['cancelled', 'bounced'].includes(x.status));
        if (dup && !confirm(`رقم الشيك ${v.chequeNo} مسجل من قبل: ${dup.partyName || ''} — ${moneyText(dup.amount)}. حفظ الشيك رغم ذلك؟`)) return core.STAY;
        const p = ui.partyOps(v.party, v.direction === 'out' ? 'supplier' : ''), data = { chequeNo: v.chequeNo, amount: v.amount, partyId: p.partyId, partyName: p.party, date: v.date, bank: v.bank, notes: v.notes };
        if (c && L.chequeUnallocated(Object.assign({}, c, data)) < -0.004) throw new Error('المبلغ أقل من الموزع على التسويات');
        const id = c ? c._id : DB.newId('cheques'), dir = c ? c.direction : v.direction;
        if (!c && dir === 'in' && S.projects.some(pr => (pr.funders || []).some(f => f.partyId === p.partyId))) setTimeout(() => { if (cheque(id)) allocForm(cheque(id)); }, 600);
        return run([...p.ops, c ? { op: 'update', col: 'cheques', id, data } : { op: 'add', col: 'cheques', id, data: Object.assign(data, { direction: dir, status: dir === 'out' ? 'issued' : 'received', allocations: [] }) }], 'تم حفظ الشيك');
      }
    });
  }
  /** الإيداع يُدخل المبلغ في رصيد البنك */
  function depositForm(c) {
    const banks = ui.accounts().filter(a => a.type === 'bank');
    openForm({
      title: `إيداع شيك ${esc(c.chequeNo)} — ${money(c.amount)}`, submitLabel: 'تأكيد الإيداع',
      fields: [{ id: 'date', label: 'تاريخ الإيداع', type: 'date', value: today(), required: true }, { id: 'accountId', label: 'في حساب', type: 'select', options: (banks.length ? banks : ui.accounts()).map(a => [a._id, a.name]) },
        { id: 'itemId', label: 'نوع الإيراد', type: 'select', options: ui.items('income').map(i => [i._id, i.name]), value: (c.allocations || []).length ? 'i802' : 'i801' }],
      onSubmit: (v) => {
        const id = DB.newId('transactions'), r = S.receipts.find(x => x._id === c.receiptId);
        return run([{ op: 'update', col: 'cheques', id: c._id, data: { status: 'deposited', depositDate: v.date, accountId: v.accountId, transactionId: id } },
          { op: 'add', col: 'transactions', id, data: { date: v.date, period: v.date.slice(0, 7), type: 'income', category: names().item(v.itemId), itemId: v.itemId, amount: round2(c.amount), party: c.partyName || '', partyId: c.partyId || '', method: 'شيك', chequeNo: c.chequeNo, chequeId: c._id, receiptNo: r ? r.receiptNo : '', description: 'إيداع شيك', accountId: v.accountId } }], 'تم الإيداع ودخل المبلغ رصيد البنك');
      }
    });
  }
  const chequeEnd = (c, status) => openForm({
    title: `${status === 'bounced' ? 'ارتداد' : 'إلغاء'} شيك ${esc(c.chequeNo)}`, submitLabel: 'تأكيد', danger: true,
    fields: [{ id: 'i', type: 'info', html: `${tx(c.transactionId) ? 'تُلغى حركته في الحساب. ' : ''}${(c.allocations || []).length ? 'ويعود المستحق على التسويات التي كان يغطيها.' : ''}` }, { id: 'reason', label: 'السبب', type: 'text', required: true, value: status === 'bounced' ? 'عدم كفاية الرصيد' : '' }],
    onSubmit: (v) => { const t = tx(c.transactionId); return run([{ op: 'update', col: 'cheques', id: c._id, data: { status, statusReason: v.reason } }, ...(t && !t.void ? [{ op: 'update', col: 'transactions', id: t._id, months: t, data: { void: true, voidReason: `شيك ${CHEQUE_STATUS[status]}: ${v.reason}` } }] : [])], 'تم التحديث'); }
  });
  /** توزيع الشيك على التسويات التي يغطيها، من الأقدم */
  function allocForm(c) {
    const key = (a) => `${a.projectId}|${a.period}|${a.funderId}`, mine = new Map((c.allocations || []).map(a => [key(a), a.amount]));
    const funders = [...new Set([c.partyId, ...(c.allocations || []).map(a => a.funderId)])].filter(f => S.projects.some(p => (p.funders || []).some(x => x.partyId === f)));
    const D = ui.data();
    const pool = (funders.length ? funders : [...new Set(S.projects.flatMap(p => (p.funders || []).map(f => f.partyId)))]).flatMap(funderId => L.openDues({ funderId, projects: S.projects, transactions: D.transactions, items: D.items, parties: S.parties, settlements: S.settlements, cheques: S.cheques.filter(x => x._id !== c._id) }));
    (c.allocations || []).forEach(a => { if (!pool.some(d => key(d) === key(a))) pool.push(Object.assign({ projectName: names().project(a.projectId), due: 0, collected: 0, remaining: a.amount }, a)); });
    const dues = pool.filter(d => d.remaining > 0 || mine.has(key(d)));
    const sug = mine.size ? mine : new Map(L.suggestAllocations(c.amount, dues).map(a => [key(a), a.amount]));
    const read = () => dues.map((d, i) => ({ d, v: L.parseNum((document.getElementById(`al-${i}`) || {}).value) || 0 }));
    openForm({
      title: `شيك ${esc(c.chequeNo)} — ${money(c.amount)}`, submitLabel: 'حفظ التوزيع', wide: true,
      fields: [{ id: 'i', type: 'info', html: dues.length ? 'المبلغ موزع على أقدم التسويات غير المسددة. عدّله إذا كان الشيك يغطي شهوراً أخرى. الباقي بلا توزيع يظهر كدفعة مقدمة.' : 'لا توجد تسويات مستحقة على هذه الجهة. يبقى الشيك بلا توزيع كدفعة مقدمة.' },
        { id: 'al', type: 'custom', label: 'مقابل تسوية', wide: true, html: () => `<div class="table-container"><table class="office-table"><thead><tr><th>الشهر</th><th>المشروع</th><th>الباقي</th><th>من هذا الشيك</th></tr></thead><tbody>${dues.map((d, i) => `<tr><td>${esc(monthLabel(d.period))}</td><td>${esc(d.projectName)}<br><small>${esc(names().funder(d.funderId))}</small></td><td>${money(d.remaining)}</td><td><input class="input-field" id="al-${i}" inputmode="decimal" value="${sug.get(key(d)) || ''}" aria-label="من هذا الشيك"></td></tr>`).join('')}</tbody></table></div><p class="muted-note" id="al-left"></p>`,
          mount: (form) => { const upd = () => { const free = round2(c.amount - F.sum(read(), x => x.v)); document.getElementById('al-left').textContent = free < 0 ? `أكثر من مبلغ الشيك بـ ${moneyText(-free)}` : free ? `بلا توزيع: ${moneyText(free)}` : 'الشيك موزع بالكامل ✓'; }; form.addEventListener('input', upd); upd(); }, read }],
      onSubmit: (v) => {
        const allocations = v.al.filter(x => x.v > 0).map(({ d, v: a }) => ({ projectId: d.projectId, period: d.period, funderId: d.funderId, amount: round2(a) }));
        if (F.sum(allocations, a => a.amount) > round2(c.amount) + 0.004) throw new Error('مجموع التوزيع أكبر من مبلغ الشيك');
        return run([{ op: 'update', col: 'cheques', id: c._id, data: { allocations } }], 'تم ربط الشيك بالتسويات');
      }
    });
  }

  /* ---------------- إيراد بدون إيصال، وتحويل ---------------- */
  function incomeForm(t) {
    const items = ui.items('income');
    openForm({
      title: t ? 'تعديل إيراد' : 'إيراد بدون إيصال',
      fields: [
        { id: 'amount', label: 'المبلغ (ج.م)', type: 'number', value: t ? t.amount : '', required: true, big: true },
        { id: 'date', label: 'التاريخ', type: 'date', value: t ? t.date : today(), required: true },
        { id: 'itemId', label: 'النوع', type: 'select', options: items.map(i => [i._id, i.name]), value: t ? t.itemId || (items.find(i => i.name === t.category) || {})._id : (items[0] || {})._id },
        ui.partyField({ label: 'من (المتبرع / الجهة)', value: t && t.partyId, text: t && t.party }),
        { id: 'accountId', label: 'دخل إلى', type: 'select', options: ui.accountOptions(), value: t ? t.accountId : ui.defaultAccount() },
        { id: 'method', label: 'طريقة الدفع', type: 'select', options: methods().filter(m => m !== 'شيك' || (t && t.method === 'شيك')), value: t ? t.method : 'نقدي' },
        { id: 'reference', label: 'المرجع', type: 'text', value: t ? t.reference || '' : '' },
        { id: 'description', label: 'البيان', type: 'textarea', rows: 2, value: t ? t.description || '' : '' }
      ],
      onSubmit: (v) => { const p = ui.partyOps(v.party, 'donor'); const data = { date: v.date, period: v.date.slice(0, 7), type: 'income', category: names().item(v.itemId), itemId: v.itemId, amount: v.amount, party: p.party, partyId: p.partyId, method: v.method, reference: v.reference, description: v.description, accountId: v.accountId }; return run([...p.ops, t ? { op: 'update', col: 'transactions', id: t._id, months: t, data } : { op: 'add', col: 'transactions', data }], 'تم حفظ الإيراد', 'saveTx'); }
    });
  }
  function transferForm() {
    const list = ui.accountOptions();
    if (list.length < 2) return ctx.toast('أضف حساباً آخر أولاً من الإعدادات ← الحسابات', 'warning');
    openForm({
      title: 'تحويل بين الحسابات',
      fields: [{ id: 'amount', label: 'المبلغ (ج.م)', type: 'number', required: true, big: true }, { id: 'date', label: 'التاريخ', type: 'date', value: today(), required: true },
        { id: 'from', label: 'من', type: 'select', options: list, value: (ui.accounts().find(a => a.type === 'bank') || {})._id || list[0][0] }, { id: 'to', label: 'إلى', type: 'select', options: list, value: ui.defaultAccount() },
        { id: 'reference', label: 'المرجع / رقم الشيك', type: 'text' }, { id: 'description', label: 'البيان', type: 'text', help: 'التحويل لحساب من نوع «عهدة» يسلّم العهدة، والمصروف المدفوع منه يسوّيها.' }],
      onSubmit: (v) => { if (v.from === v.to) throw new Error('اختر حسابين مختلفين'); return run([{ op: 'add', col: 'transactions', data: { date: v.date, period: v.date.slice(0, 7), type: 'transfer', category: 'تحويل', amount: v.amount, accountId: v.from, toAccountId: v.to, reference: v.reference, description: v.description } }], 'تم التحويل'); }
    });
  }

  const receipts = () => { const r = ui.range(), q = L.norm(UI.rcText); return S.receipts.filter(x => (!UI.rcBook || x.book === UI.rcBook) && (UI.rcState !== 'review' || x.review) && (UI.rcState === 'review' || ((!r.start || x.date >= r.start) && (!r.end || x.date <= r.end))) && (!q || L.norm(`${x.partyName} ${x.receiptNo} ${x.chequeNo} ${x.itemDescription}`).includes(q))).sort((a, b) => String(b.date).localeCompare(String(a.date)) || (parseInt(b.receiptNo, 10) || 0) - (parseInt(a.receiptNo, 10) || 0)); };

  const panels = {
    expenses: {
      toolbar: () => `${btn('fin-new-expense', 'تسجيل مصروف', 'fa-plus', 'btn-primary')} ${filterBar()}
        <select class="input-field" data-of-change="fState" aria-label="الحالة">${options([['', 'السارية'], ['open', 'تحتاج توزيعاً'], ['void', 'الملغاة']], UI.fState)}</select>
        <input type="search" class="input-field" placeholder="بحث بالاسم أو المبلغ..." data-of-input="fText" value="${esc(UI.fText || '')}">
        ${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="expenses"')}`,
      body: () => {
        const list = expenseList(), more = UI.fMore || 1, open = UI.fState === 'open';
        return `${open ? '' : ui.rangeBar()}<p class="muted-note">${list.length} حركة — الإجمالي <b>${money(F.sum(list.filter(t => !t.void && !t.noCash), t => t.amount))}</b>${open && list.length ? ` ${btn('fin-bulk-allocate', 'توزيع الكل مرة واحدة', 'fa-diagram-project', 'btn-outline')}` : ''}</p>
          <div class="fin-list">${list.slice(0, PAGE * more).map(txCard).join('') || ui.empty(open ? 'كل المصروفات موزعة على المشاريع ✓' : 'لا توجد مصروفات في هذه الفترة', open ? '' : btn('fin-new-expense', 'تسجيل مصروف', 'fa-plus'))}</div>${list.length > PAGE * more ? btn('fin-more', 'عرض المزيد', 'fa-chevron-down', 'btn-outline') : ''}`;
      }
    },
    grid: {
      toolbar: () => `<select class="input-field" data-of-change="gridProject" aria-label="المشروع">${options(ui.projects().map(p => [p._id, p.name]), (grid.project || {})._id)}</select><input type="month" class="input-field" data-of-change="gridMonth" value="${esc(grid.month)}" aria-label="الشهر">
        <label class="inline-check"><input type="checkbox" data-of-change="gridCopy" ${UI.gridCopy ? 'checked' : ''}> اقتراح البنود الثابتة من الشهر السابق</label>`,
      mount: (el) => { el.innerHTML = gridHTML(); },
      // التحديث اللحظي لا يعيد الرسم أثناء الكتابة
      refresh: (force) => { const el = document.getElementById('office-panel-body'); if (el && (force || !(document.activeElement && document.activeElement.matches('.fin-cell')))) el.innerHTML = gridHTML(); }
    },
    receipts: {
      toolbar: () => `${btn('fin-new-receipt', 'إيصال جديد', 'fa-plus', 'btn-success')} <select class="input-field" data-of-change="rcBook" aria-label="الدفتر">${options([['', 'كل الدفاتر'], ...Object.entries(RECEIPT_BOOKS)], UI.rcBook)}</select>
        <select class="input-field" data-of-change="rcState" aria-label="الحالة">${options([['', 'الكل'], ['review', 'تحتاج مراجعة']], UI.rcState)}</select>
        <input type="search" class="input-field" placeholder="بحث بالمتبرع أو رقم الإيصال..." data-of-input="rcText" value="${esc(UI.rcText || '')}"> ${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="receipts"')}`,
      body: () => {
        const list = receipts(), live = list.filter(r => !r.void), more = UI.fMore || 1, books = UI.rcBook ? [UI.rcBook] : Object.keys(RECEIPT_BOOKS);
        const miss = books.flatMap(b => L.missingReceiptNos(S.receipts, b).map(n => [b, n]));
        return `${ui.rangeBar()}<p class="muted-note">${live.length} إيصال ساري — النقدي <b>${money(F.sum(live.filter(r => r.book !== 'inkind'), r => r.amount))}</b>${live.some(r => r.book === 'inkind') ? ` — العيني (تقديري) <b>${money(F.sum(live.filter(r => r.book === 'inkind'), r => r.estimatedValue))}</b>` : ''}</p>
          ${miss.length ? `<details class="fin-note warn"><summary>${miss.length} رقم غير مسجل: ملغي أم لم يُدخل؟</summary><div class="fin-chips">${miss.slice(0, 80).map(([b, n]) => `<button class="chip" data-action="fin-void-number" data-book="${b}" data-no="${n}" title="${RECEIPT_BOOKS[b]}">${n}</button>`).join('')}</div></details>` : ''}
          <div class="fin-list">${list.slice(0, PAGE * more).map(r => `<div class="fin-item ${r.void ? 'void' : ''}"><div class="fin-item-main"><b>${esc(r.receiptNo)}</b> ${esc(r.partyName || '')} <small>${esc(RECEIPT_BOOKS[r.book])} • ${esc(ctx.fmtDate(r.date))}${r.method ? ' • ' + esc(r.method) : ''}${r.chequeNo ? ` ${esc(r.chequeNo)}` : ''}${r.imported ? ' • مستورد' : ''}</small>${r.itemDescription ? `<small>${esc(r.itemDescription)} ${esc(r.quantity || '')}</small>` : ''}${r.review ? `<small class="neg">للمراجعة: ${esc(r.reviewNote || '')}</small>` : ''}${r.void ? `<small class="neg">ملغي: ${esc(r.voidReason || '')}</small>` : ''}</div>
            <div class="fin-item-side"><b class="pos">${r.book === 'inkind' ? (r.estimatedValue ? money(r.estimatedValue) : 'عيني') : money(r.amount)}</b><div class="fin-item-actions">${r.void ? '' : mini('fin-print-receipt', 'fa-print', 'طباعة الإيصال', 'var(--text-muted)', `data-id="${esc(r._id)}"`) + mini('fin-attach', r.attachmentCount ? 'fa-paperclip' : 'fa-camera', 'المستندات', r.attachmentCount ? 'var(--success)' : 'var(--text-muted)', `data-col="receipts" data-id="${esc(r._id)}"`) + mini('fin-edit-receipt', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${esc(r._id)}"`) + mini('fin-void-receipt', 'fa-ban', 'إلغاء', 'var(--danger)', `data-id="${esc(r._id)}"`)}</div></div></div>`).join('') || ui.empty('لا توجد إيصالات في هذه الفترة', btn('fin-new-receipt', 'إيصال جديد', 'fa-plus', 'btn-success'))}</div>${list.length > PAGE * more ? btn('fin-more', 'عرض المزيد', 'fa-chevron-down', 'btn-outline') : ''}`;
      }
    },
    cheques: {
      toolbar: () => `${btn('fin-new-cheque', 'شيك جديد', 'fa-plus', 'btn-success')} <select class="input-field" data-of-change="chState" aria-label="الحالة">${options([['', 'كل الشيكات'], ...Object.entries(CHEQUE_STATUS), ['free', 'غير موزعة على التسويات']], UI.chState)}</select>
        <input type="search" class="input-field" placeholder="بحث بالرقم أو الجهة..." data-of-input="chText" value="${esc(UI.chText || '')}"> ${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="cheques"')}`,
      body: () => {
        const q = L.norm(UI.chText), free = (c) => L.chequeCounts(c) && L.chequeUnallocated(c) > 0.004;
        const list = S.cheques.filter(c => (!UI.chState || (UI.chState === 'free' ? free(c) : c.status === UI.chState)) && (!q || L.norm(`${c.chequeNo} ${c.partyName} ${c.amount}`).includes(q))).sort((a, b) => String(b.date).localeCompare(String(a.date)));
        const inn = S.cheques.filter(c => c.direction !== 'out'), n = names();
        return `<div class="office-summary four"><div class="stat-item"><span class="value small">${money(F.sum(inn.filter(c => c.status === 'received'), c => c.amount))}</span><span class="label">تحت التحصيل</span></div><div class="stat-item"><span class="value small">${money(F.sum(inn.filter(c => ['deposited', 'cleared'].includes(c.status)), c => c.amount))}</span><span class="label">مودع ومحصل</span></div><div class="stat-item"><span class="value small">${money(F.sum(inn.filter(L.chequeCounts), L.chequeUnallocated))}</span><span class="label">بلا توزيع على التسويات</span></div></div>
          <div class="fin-list">${list.map(c => { const id = `data-id="${esc(c._id)}"`, live = L.chequeCounts(c) || c.status === 'issued'; return `<div class="fin-item ${live ? '' : 'void'}"><div class="fin-item-main"><b dir="ltr">${esc(c.chequeNo)}</b> ${esc(c.partyName || n.party(c.partyId))} ${ui.statusChip(CHEQUE_STATUS[c.status], ['deposited', 'cleared'].includes(c.status) ? 'ok' : live ? 'wait' : 'bad')}
            <small>${c.direction === 'out' ? 'صادر' : 'وارد'} • ${esc(ctx.fmtDate(c.date))} ${c.bank ? '• ' + esc(c.bank) : ''}${c.receiptNo ? ` • إيصال ${esc(c.receiptNo)}` : ''}</small>${(c.allocations || []).length ? `<small>يغطي: ${c.allocations.map(a => `${esc(monthLabel(a.period))} (${core.plain(a.amount)})`).join('، ')}</small>` : ''}${free(c) ? `<button class="chip warn" data-action="fin-cheque-alloc" ${id}><i class="fas fa-link"></i> بلا توزيع: ${core.plain(L.chequeUnallocated(c))}</button>` : ''}${c.statusReason ? `<small class="neg">${esc(c.statusReason)}</small>` : ''}</div>
            <div class="fin-item-side"><b class="${c.direction === 'out' ? 'neg' : 'pos'}">${money(c.amount)}</b><div class="fin-item-actions">${mini('fin-attach', c.attachmentCount ? 'fa-paperclip' : 'fa-camera', c.attachmentCount ? `المستندات (${c.attachmentCount})` : 'إضافة مستند', c.attachmentCount ? 'var(--success)' : 'var(--text-muted)', `data-col="cheques" ${id}`)}${c.direction !== 'out' && c.status === 'received' ? btn('fin-cheque-deposit', 'إيداع', 'fa-building-columns', 'btn-success', id) : ''}${['deposited', 'issued'].includes(c.status) ? mini('fin-cheque-clear', 'fa-check-double', 'تم التحصيل', 'var(--success)', id) : ''}${c.direction !== 'out' && live ? mini('fin-cheque-alloc', 'fa-link', 'ربط بالتسويات', 'var(--primary)', id) : ''}${['received', 'issued'].includes(c.status) && !c.transactionId && !c.receiptId ? mini('fin-edit-cheque', 'fa-pen', 'تعديل', 'var(--primary)', id) : ''}${live ? mini('fin-cheque-bounce', 'fa-rotate-left', 'ارتد', 'var(--warning)', id) + mini('fin-cheque-cancel', 'fa-ban', 'إلغاء', 'var(--danger)', id) : ''}</div></div></div>`; }).join('') || ui.empty('لا توجد شيكات', btn('fin-new-cheque', 'شيك جديد', 'fa-plus', 'btn-success'))}</div>`;
      }
    },
    treasury: {
      toolbar: () => `<select class="input-field" data-of-change="txAccount" aria-label="الحساب">${options([['', 'كل الحسابات'], ...ui.accounts(true).map(a => [a._id, a.name])], UI.txAccount)}</select>
        ${btn('of-new-tx', 'إيراد', 'fa-plus', 'btn-success', 'data-type="income"')} ${btn('of-new-tx', 'مصروف', 'fa-minus', 'btn-danger', 'data-type="expense"')} ${btn('fin-transfer', 'تحويل', 'fa-right-left', 'btn-primary')}
        ${btn('fin-print', 'طباعة', 'fa-print', 'btn-outline', 'data-model="account"')} ${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="account"')}`,
      body: () => {
        const D = ui.data(), r = ui.range(), acc = UI.txAccount || '', st = L.accountStatement({ transactions: D.transactions, accounts: D.accounts, settings: D.settings, accountId: acc, start: r.start, end: r.end });
        const n = names(), rows = [...st.rows].reverse(), more = UI.fMore || 1;
        return `${acc ? '' : `<div class="fin-accounts">${D.accounts.filter(a => a.active !== false).map(a => `<button data-action="fin-account" data-id="${esc(a._id)}"><i class="fas ${{ cash: 'fa-cash-register', bank: 'fa-building-columns', custody: 'fa-hand-holding-dollar' }[a.type]}"></i><span>${esc(a.name)}<small>${ACCOUNT_TYPES[a.type]}${a.holderEmployeeId ? ' — ' + esc(n.employee(a.holderEmployeeId)) : ''}</small></span><b>${money(L.balanceOf(a._id, D))}</b></button>`).join('')}</div>`}
          ${ui.rangeBar()}<div class="office-summary four">${[['رصيد أول المدة', st.opening], ['الوارد', st.income, 'pos'], ['المنصرف', st.expense, 'neg'], ['رصيد آخر المدة', st.closing]].map(([l, v, c]) => `<div class="stat-item"><span class="value small ${c || ''}">${money(v)}</span><span class="label">${l}</span></div>`).join('')}</div>
          <div class="fin-list">${rows.slice(0, PAGE * more).map(t => txCard(t).replace('<div class="fin-item-actions">', `<small class="muted-note">الرصيد ${core.plain(t.balance)}</small><div class="fin-item-actions">`)).join('') || ui.empty('لا توجد حركات في هذه الفترة')}</div>${rows.length > PAGE * more ? btn('fin-more', 'عرض المزيد', 'fa-chevron-down', 'btn-outline') : ''}`;
      }
    }
  };

  const id = (el) => el.dataset.id;
  const actions = {
    'fin-new-expense': () => expenseForm(null),
    'fin-allocate': (el) => { const t = tx(id(el)); if (t) allocateForm(t); },
    'fin-bulk-allocate': () => { const l = expenseList(); if (l.length) bulkAllocate(l); },
    'fin-void': (el) => { const t = tx(id(el)); if (t) voidForm(t); },
    'fin-undo': async (el) => { const t = tx(id(el)); core.undoBar(null); if (!t || t.void) return; try { afterSave(await run(voidOps(t, 'تراجع بعد التسجيل'), 'تم التراجع')); } catch (e) { fail(e); } },
    'fin-drill': (el) => drill(JSON.parse(el.dataset.go)),
    'fin-more': () => { UI.fMore = (UI.fMore || 1) + 1; core.refresh(); },
    'fin-account': (el) => { UI.txAccount = id(el); core.redraw(); },
    'fin-attach': (el) => ui.openAttachments(el.dataset.col, id(el)),
    'fin-open-doc': async (el) => { try { await ui.openDoc(el.dataset.id, el.dataset.name); } catch (e) { fail(e); } },
    'fin-scan-doc': async (el) => { const { id: d, col, owner } = el.dataset; try { const r = await ui.rescan(col, owner, d); if (r) { afterSave(r); ctx.closeModal('office-modal'); } } catch (e) { fail(e); } },
    'fin-del-attach': async (el) => {
      if (!confirm('حذف المستند نهائياً؟')) return;
      const { id: att, col, owner, drive } = el.dataset, o = (S[col] || []).find(x => x._id === owner), docs = ((o && o.docs) || []).filter(d => d.id !== att);
      try {
        const parts = (await DB.fetchOffice('attachments', ['ownerId', '==', att], ...(core.isFinance() ? [] : [['createdBy', '==', core.me().uid]]))).map(p => ({ op: 'delete', col: 'attachments', id: p._id }));
        afterSave(await run([{ op: 'update', col, id: owner, months: o, data: { docs, attachmentCount: Math.max(docs.length, ((o && o.attachmentCount) || 1) - 1) } }, { op: 'delete', col: 'attachments', id: att }, ...parts], 'تم حذف المستند'));
        if (drive && core.cloud) core.cloud.trash(drive);
        ctx.closeModal('office-modal');
      } catch (e) { fail(e); }
    },
    'fin-grid-confirm': async () => {
      const p = grid.project, month = grid.month, list = [...gridSuggest(p)];
      try { afterSave(await run(list.map(([k, amount]) => { const [itemId, funderId] = k.split('|'); return { op: 'add', col: 'transactions', data: { date: gridDate(month), period: month, type: 'expense', category: names().item(itemId), amount, party: '', method: 'نقدي', description: 'بند ثابت من شبكة الشهر', accountId: ui.defaultAccount(), lines: [{ projectId: p._id, itemId, funderId, amount }] } }; }), `تم حفظ ${list.length} مبلغ`)); UI.gridCopy = false; core.redraw(); } catch (e) { fail(e); }
    },
    'fin-new-receipt': () => receiptForm(null), 'fin-edit-receipt': (el) => { const r = S.receipts.find(x => x._id === id(el)); if (r) receiptForm(r); },
    'fin-void-receipt': (el) => { const r = S.receipts.find(x => x._id === id(el)); if (r) voidReceipt(r); }, 'fin-print-receipt': (el) => { const r = S.receipts.find(x => x._id === id(el)); if (r) printReceipt(r); },
    'fin-void-number': (el) => voidNumber(el.dataset.book, el.dataset.no),
    'fin-new-cheque': () => chequeForm(null), 'fin-edit-cheque': (el) => { const c = cheque(id(el)); if (c) chequeForm(c); }, 'fin-cheque-deposit': (el) => { const c = cheque(id(el)); if (c) depositForm(c); },
    'fin-cheque-alloc': (el) => { const c = cheque(id(el)); if (c) allocForm(c); }, 'fin-cheque-bounce': (el) => { const c = cheque(id(el)); if (c) chequeEnd(c, 'bounced'); }, 'fin-cheque-cancel': (el) => { const c = cheque(id(el)); if (c) chequeEnd(c, 'cancelled'); },
    'fin-cheque-clear': async (el) => { try { afterSave(await run([{ op: 'update', col: 'cheques', id: id(el), data: { status: 'cleared' } }], 'تم تسجيل التحصيل')); } catch (e) { fail(e); } },
    'fin-transfer': () => transferForm(),
    'of-new-tx': (el) => el.dataset.type === 'income' ? incomeForm(null) : expenseForm(null, UI.txAccount ? { accountId: UI.txAccount } : {}),
    'of-edit-tx': (el) => { const t = tx(id(el)); if (t) (t.type === 'income' ? incomeForm : expenseForm)(t); },
    'of-print-receipt': (el) => {
      const t = tx(id(el)); if (!t) return;
      const n = names(), inn = t.type === 'income';
      printDoc(`${inn ? 'إيصال استلام نقدية' : t.type === 'transfer' ? 'إذن تحويل' : 'إذن صرف نقدية'}${t.voucherNo ? ` رقم ${esc(t.voucherNo)}` : ''}`, `<table class="report-table print-kv"><tr><th>${inn ? 'استلمنا من' : t.type === 'transfer' ? 'البيان' : 'صرف إلى'}</th><td>${esc(t.type === 'transfer' ? M.txText(t, n) : t.party || '-')}</td></tr>
        <tr><th>مبلغ وقدره</th><td>${money(t.amount)}<br><small>${esc(F.amountInWords(t.amount))}</small></td></tr>${(t.lines || []).length ? `<tr><th>يُحمَّل على</th><td>${t.lines.map(l => `${esc(n.item(l.itemId))} — ${esc(n.project(l.projectId))} — ${esc(n.funder(l.funderId))}: ${money(l.amount)}`).join('<br>')}</td></tr>` : `<tr><th>البند</th><td>${esc(t.category)}</td></tr>`}
        <tr><th>البيان</th><td>${esc(t.description || '-')}</td></tr><tr><th>التاريخ</th><td>${esc(ctx.fmtDate(t.date))}</td></tr><tr><th>من حساب</th><td>${esc(n.account(t.accountId))} — ${esc(t.method || '')} ${t.chequeNo ? `شيك ${esc(t.chequeNo)}` : ''} ${esc(t.reference || '')}</td></tr></table>
        <div class="print-signs"><div><b>${inn ? 'المستلم (أمين الخزينة)' : 'توقيع المستلم'}</b><span></span></div></div>`);
    }
  };
  /** حقول التحميل على مشروع لأي عملية صرف أخرى (مطالبة) */
  return { panels, actions, expenseForm, mainCategory, nextVoucher, models: { expenses: () => M.expenseDetail(ui.data(), Object.assign({ projectId: UI.fProject, itemId: UI.fItem }, ui.range())), receipts: () => M.receiptRegister(ui.data(), Object.assign({ book: UI.rcBook }, ui.range())), cheques: () => M.chequeRegister(ui.data(), { status: UI.chState === 'free' ? '' : UI.chState }), account: () => M.accountModel(ui.data(), Object.assign({ accountId: UI.txAccount }, ui.range())) } };
}
