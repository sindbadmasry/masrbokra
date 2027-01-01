/* =========================================================
   السائقون (كشف المرات)، التزامات الضرائب والتأمينات، العهد والأصول
   ========================================================= */
import * as DB from '../data.js';
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';

export function initPeople(core) {
  const { S, UI, ui, esc, money, today, run, openForm, btn, mini, options, afterSave, ctx, printDoc } = core;
  const { monthLabel, round2 } = F;
  const fail = (e) => ctx.toast(e.message || 'حدث خطأ', 'error');

  /* ---------------- كشف السائق ---------------- */
  const drivers = () => S.employees.filter(e => ['trip', 'day'].includes(e.payType) && e.active !== false);
  const driver = () => drivers().find(d => d._id === UI.trDriver) || drivers()[0];
  const month = () => ui.month('trMonth');
  const sheetId = () => L.tripSheetId(driver()._id, month());
  const sheet = () => S.tripSheets.find(t => t._id === sheetId());
  const locked = () => S.payrolls.some(p => p.month === month());
  /** خطوط الشهر السابق تُقترح تلقائياً */
  const routes = () => { const s = sheet(); if (s) return s.routes; const prev = S.tripSheets.filter(t => t.employeeId === driver()._id && t.period < month()).sort((a, b) => b.period.localeCompare(a.period))[0]; return prev ? prev.routes : []; };
  let pending = null, timer = null; // تجميع اللمسات المتتالية في حفظ واحد
  const daysNow = () => (pending && pending.id === sheetId() ? pending.days : (sheet() || {}).days) || {};
  const flush = async () => {
    clearTimeout(timer);
    if (!pending) return;
    const p = pending; pending = null;
    try { await run([{ op: S.tripSheets.some(t => t._id === p.id) ? 'update' : 'add', col: 'tripSheets', id: p.id, data: p }].map(({ data: { id, ...d }, ...o }) => Object.assign(o, { data: d })), ''); } catch (e) { fail(e); }
  };
  function bump(day, i, by) {
    const d = driver(), days = JSON.parse(JSON.stringify(daysNow())), row = days[day] || [];
    while (row.length < routes().length) row.push(0);
    row[i] = Math.max(0, (+row[i] || 0) + by); days[day] = row;
    pending = { id: sheetId(), employeeId: d._id, employeeUid: d.uid || '', period: month(), routes: routes(), days };
    clearTimeout(timer); timer = setTimeout(flush, 900);
    core.refresh();
  }
  const dayName = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('ar-EG', { weekday: 'long' });
  function tripsHTML() {
    const d = driver();
    if (!d) return ui.empty('لا يوجد سائق. من بيانات الموظف اختر «طريقة حساب الأجر: بعدد المرات».', `<button class="btn btn-primary btn-sm" data-action="of-open" data-panel="employees">بيانات الموظفين</button>`);
    const rs = routes(), days = daysNow(), m = month(), n = +F.monthRange(m).end.slice(8), t = L.tripTotals({ routes: rs, days }), ro = locked();
    if (!rs.length) return ui.empty(`أضف خطوط ${esc(d.name)} وسعر كل ${d.payType === 'day' ? 'يوم' : 'مرة'} أولاً`, btn('tr-routes', 'إضافة الخطوط', 'fa-route'));
    return `${ro ? `<p class="fin-note warn"><i class="fas fa-lock"></i> كشف مرتبات ${esc(monthLabel(m))} معتمد. أي تعديل هنا لن يدخل المرتب إلا بعد إعادة فتح الكشف.</p>` : '<p class="muted-note">لمسة على الخانة تزيد مرة، وضغطة طويلة أو زر الماوس الأيمن تنقص مرة.</p>'}
      <div class="office-summary four"><div class="stat-item"><span class="value small">${t.days}</span><span class="label">أيام العمل</span></div><div class="stat-item"><span class="value small">${t.count}</span><span class="label">عدد المرات</span></div><div class="stat-item"><span class="value small">${money(t.amount)}</span><span class="label">المستحق</span></div></div>
      <div class="table-container"><table class="office-table fin-trips"><thead><tr><th class="t">اليوم</th>${rs.map(r => `<th>${esc(r.name)}<small>${core.plain(r.rate)}</small></th>`).join('')}</tr></thead><tbody>
      ${Array.from({ length: n }, (_, k) => { const day = String(k + 1).padStart(2, '0'), iso = `${m}-${day}`; return `<tr class="${iso === today() ? 'now' : ''}"><td class="t"><b>${k + 1}</b> <small>${esc(dayName(iso))}</small></td>${rs.map((r, i) => { const v = +(days[day] || [])[i] || 0; return `<td><button class="fin-tap ${v ? 'on' : ''}" data-action="tr-tap" data-day="${day}" data-i="${i}" aria-label="${esc(`${r.name} يوم ${k + 1}: ${v}`)}">${v || ''}</button></td>`; }).join('')}</tr>`; }).join('')}</tbody>
      <tfoot><tr class="sub"><td class="t">المرات</td>${t.counts.map(c => `<td>${c}</td>`).join('')}</tr><tr class="grand"><td class="t">المبلغ</td>${t.amounts.map(a => `<td>${core.plain(a)}</td>`).join('')}</tr></tfoot></table></div>`;
  }
  let hold = null, held = false;
  document.addEventListener('pointerdown', (e) => { const b = e.target.closest && e.target.closest('.fin-tap'); if (!b) return; held = false; hold = setTimeout(() => { held = true; if (navigator.vibrate) navigator.vibrate(20); bump(b.dataset.day, +b.dataset.i, -1); }, 480); });
  ['pointerup', 'pointercancel', 'pointermove'].forEach(ev => document.addEventListener(ev, (e) => { if (ev !== 'pointermove' || Math.abs(e.movementY) > 4) clearTimeout(hold); }));
  document.addEventListener('contextmenu', (e) => { const b = e.target.closest && e.target.closest('.fin-tap'); if (b) { e.preventDefault(); if (e.pointerType !== 'touch' && !held) { clearTimeout(hold); bump(b.dataset.day, +b.dataset.i, -1); } } });
  window.addEventListener('pagehide', () => { flush(); });

  const routesForm = () => {
    const d = driver(), rs = routes().length ? routes() : [{ name: '', rate: '' }], list = rs.map(r => Object.assign({}, r));
    openForm({
      title: `خطوط ${esc(d.name)} — ${esc(monthLabel(month()))}`,
      fields: [{ id: 'r', type: 'custom', wide: true, label: 'الخط وسعر المرة', html: () => '<div id="tr-list"></div>',
        mount: () => { const box = document.getElementById('tr-list'); const read = () => box.querySelectorAll('[data-k]').forEach(x => { list[+x.dataset.k][x.dataset.f] = x.value; }); const draw = () => { box.innerHTML = list.map((r, i) => `<div class="fin-line split"><input class="input-field" data-k="${i}" data-f="name" value="${esc(r.name)}" placeholder="اسم الخط" aria-label="اسم الخط"><input class="input-field" inputmode="decimal" data-k="${i}" data-f="rate" value="${esc(r.rate)}" placeholder="السعر" aria-label="السعر"></div>`).join('') + '<button type="button" class="btn btn-outline btn-sm"><i class="fas fa-plus"></i> خط آخر</button>'; }; draw(); box.addEventListener('input', read); box.addEventListener('click', (e) => { if (e.target.closest('button')) { read(); list.push({ name: '', rate: '' }); draw(); } }); },
        read: () => list.map(r => ({ name: String(r.name).trim(), rate: L.parseNum(r.rate) || 0 })) }],
      onSubmit: async (v) => {
        await flush();
        const old = sheet(), keep = v.r.map((r, i) => i).filter(i => v.r[i].name), out = keep.map(i => v.r[i]);
        if (!out.length) throw new Error('أدخل خطاً واحداً على الأقل');
        const gone = v.r.findIndex((r, i) => !r.name && old && Object.values(old.days || {}).some(x => +x[i]));
        if (gone >= 0) throw new Error('لا يمكن حذف خط له مرات مسجلة في هذا الشهر');
        const days = old ? Object.fromEntries(Object.entries(old.days || {}).map(([k, x]) => [k, keep.map(i => +x[i] || 0)])) : {};
        return run([{ op: old ? 'update' : 'add', col: 'tripSheets', id: sheetId(), data: { employeeId: d._id, employeeUid: d.uid || '', period: month(), routes: out, days } }], 'تم حفظ الخطوط');
      }
    });
  };

  /* ---------------- الالتزامات ---------------- */
  const liabRows = () => L.liabilitiesOf(S.payrolls, S.transactions).filter(r => r.period.startsWith(ui.year()) || r.insLeft || r.taxLeft).sort((a, b) => b.period.localeCompare(a.period));
  function payLiability(period, kind) {
    const row = liabRows().find(r => r.period === period), left = kind === 'tax' ? row.taxLeft : row.insLeft, name = kind === 'tax' ? 'ضرائب' : 'تأمينات';
    const amount = () => { const n = L.parseNum((document.getElementById('of-f-amount') || {}).value); return Number.isFinite(n) ? n : 0; };
    // ما استُقطع عن هذا الشهر ولم يُسدد: يُقفل أولاً، والزيادة (حصة الجمعية) تكلفة
    const paid = F.sum(S.transactions.filter(t => L.isLive(t) && t.settles && t.settles.kind === kind && t.settles.period === period).flatMap(t => t.offsets || []), o => -o.amount);
    const withheld = Math.max(0, round2((kind === 'tax' ? row.tax : row.insEmployee) - paid));
    const cost = () => L.settleLiability({ kind, amount: amount(), withheldLeft: withheld, line: {} });
    const costTotal = () => round2(amount() - F.sum(cost().offsets, o => -o.amount));
    openForm({
      title: `سداد ${name} ${esc(monthLabel(period))}`, submitLabel: 'تسجيل السداد', wide: true,
      fields: [
        { id: 'i', type: 'info', html: kind === 'tax' ? 'الضريبة استُقطعت من الموظفين وسبق تحميلها ضمن المرتب، فلا تُحمَّل مرة ثانية.' : `منها ${money(withheld)} حصة الموظفين (سبق تحميلها ضمن المرتب)، والباقي حصة الجمعية ويُحمَّل على البند أدناه.` },
        { id: 'amount', label: 'المبلغ المدفوع', type: 'number', value: left > 0 ? left : '', required: true, big: true }, { id: 'date', label: 'تاريخ السداد', type: 'date', value: today(), required: true },
        { id: 'accountId', label: 'دُفع من', type: 'select', options: ui.accountOptions(), value: ui.defaultAccount() }, { id: 'reference', label: 'رقم الإيصال / أمر الدفع', type: 'text' },
        ...(kind === 'insurance' ? [ui.linesField({ label: 'حصة الجمعية تُحمَّل على', total: costTotal, suggestItem: 'i504', value: S.settings.insuranceLine ? [Object.assign({ amount: '' }, S.settings.insuranceLine)] : [{ projectId: (ui.projects()[0] || {})._id || '', itemId: 'i504', funderId: L.ORG, amount: '' }] })] : []), ui.attachField()
      ],
      onSubmit: (v) => {
        const c = costTotal(), id = DB.newId('transactions');
        if (c && kind === 'insurance' && v.lines.error) throw new Error(v.lines.error);
        if (c && kind === 'tax') throw new Error(`المبلغ أكبر من المستقطع. الباقي من ضرائب الشهر ${withheld}`);
        return run([{ op: 'add', col: 'transactions', id, data: { date: v.date, period, type: 'expense', category: name, amount: v.amount, party: kind === 'tax' ? 'مصلحة الضرائب' : 'التأمينات الاجتماعية', method: 'نقدي', reference: v.reference, description: `سداد ${name} ${monthLabel(period)}`, accountId: v.accountId, settles: { kind, period }, offsets: cost().offsets, lines: c ? v.lines.lines : [], attachmentCount: v.files.length } }, ...ui.attachOps(v.files, 'transactions', id)], 'تم تسجيل السداد');
      }
    });
  }

  /* ---------------- العهد والأصول ---------------- */
  const holder = (a) => (S.employees.find(e => e._id === a.employeeId) || {}).name || '';
  const assetForm = (a) => openForm({
    title: a ? 'تعديل صنف' : 'صنف جديد',
    fields: [{ id: 'name', label: 'الصنف', type: 'text', value: a ? a.name : '', required: true }, { id: 'code', label: 'الكود / الرقم المسلسل', type: 'text', value: a ? a.code || '' : '', dir: 'ltr' }, { id: 'quantity', label: 'العدد', type: 'number', value: a ? a.quantity : 1 }, { id: 'value', label: 'القيمة', type: 'number', value: a ? a.value || '' : '' },
      { id: 'employeeId', label: 'في عهدة', type: 'select', options: [['', 'المخزن'], ...core.employeeOptions().slice(1)], value: a ? a.employeeId || '' : '' }, { id: 'date', label: 'تاريخ التسليم', type: 'date', value: a ? a.date || '' : today() },
      { id: 'status', label: 'الحالة', type: 'select', options: ui.list('assetStatus', ['مستلمة', 'بالمخزن', 'تالفة', 'مفقودة', 'مرتجعة']), value: a ? a.status : 'مستلمة' }, { id: 'notes', label: 'ملاحظات', type: 'textarea', value: a ? a.notes || '' : '' }],
    onSubmit: (v) => { const e = S.employees.find(x => x._id === v.employeeId), data = Object.assign(v, { value: +v.value || 0, quantity: +v.quantity || 1, employeeUid: (e && e.uid) || '' }); return run([a ? { op: 'update', col: 'assets', id: a._id, data } : { op: 'add', col: 'assets', data }], 'تم الحفظ'); }
  });

  const panels = {
    trips: {
      toolbar: () => `<select class="input-field" data-of-change="trDriver" aria-label="السائق">${options(drivers().map(d => [d._id, d.name]), (driver() || {})._id)}</select><input type="month" class="input-field" data-of-change="trMonth" value="${esc(month())}" aria-label="الشهر">${btn('tr-routes', 'الخطوط والأسعار', 'fa-route', 'btn-outline')}${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="trips"')}${btn('fin-print', 'طباعة', 'fa-print', 'btn-outline', 'data-model="trips"')}`,
      body: tripsHTML
    },
    liabilities: {
      toolbar: () => `${btn('fin-settings', 'النسب والشرائح', 'fa-percent', 'btn-outline', 'data-tab="rates"')}${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="tax"')}`,
      body: () => {
        const rows = liabRows(), pay = (r, k, v) => v > 0.004 ? btn('lb-pay', 'سداد', 'fa-money-bill-wave', 'btn-success', `data-p="${r.period}" data-kind="${k}"`) : ui.statusChip('مسدد', 'ok');
        const adv = -L.offsetBalance(S.transactions, 'advance');
        return `<p class="muted-note">ما استُقطع من المرتبات (وحصة الجمعية في التأمينات) يبقى التزاماً هنا حتى يُسدد للجهة.${adv > 0 ? ` رصيد السلف على الموظفين: <b>${money(adv)}</b>.` : ''}</p>
        ${core.table(['الشهر', 'باقي التأمينات', 'باقي الضرائب', 'مستحق التأمينات', 'المدفوع', 'مستحق الضرائب', 'المدفوع'], rows.map(r => `<tr><td><b>${esc(monthLabel(r.period))}</b></td><td>${r.insurance ? `<b>${money(r.insLeft)}</b><br>${pay(r, 'insurance', r.insLeft)}` : '-'}</td><td>${r.tax ? `<b>${money(r.taxLeft)}</b><br>${pay(r, 'tax', r.taxLeft)}` : '-'}</td><td>${money(r.insurance)}<br><small class="text-muted">موظفون ${core.plain(r.insEmployee)} + جمعية ${core.plain(r.insEmployer)}</small></td><td>${money(r.insPaid)}</td><td>${money(r.tax)}</td><td>${money(r.taxPaid)}</td></tr>`), 'لا توجد التزامات. تظهر بعد اعتماد كشف مرتبات فيه تأمينات أو ضرائب.')}`;
      }
    },
    assets: {
      toolbar: () => `${btn('as-new', 'صنف جديد', 'fa-plus')}<select class="input-field" data-of-change="asEmp" aria-label="صاحب العهدة">${options([['', 'الكل'], ['store', 'المخزن'], ...core.employeeOptions().slice(1)], UI.asEmp)}</select>${UI.asEmp && UI.asEmp !== 'store' ? '' : ''}${btn('as-print', 'إقرار استلام', 'fa-print', 'btn-outline')}${btn('fin-xl', 'Excel', 'fa-file-excel', 'btn-outline', 'data-model="assets"')}`,
      body: () => {
        const list = S.assets.filter(a => !UI.asEmp || (UI.asEmp === 'store' ? !a.employeeId : a.employeeId === UI.asEmp));
        const cash = ui.accounts().filter(a => a.type === 'custody'), D = ui.data();
        return `${cash.length ? `<h4 class="office-group">العهد النقدية</h4><div class="fin-accounts">${cash.map(a => `<button data-action="fin-goto-account" data-id="${esc(a._id)}"><i class="fas fa-hand-holding-dollar"></i><span>${esc(a.name)}<small>${esc(holder({ employeeId: a.holderEmployeeId }))}</small></span><b>${money(L.balanceOf(a._id, D))}</b></button>`).join('')}</div>` : ''}<h4 class="office-group">العهد العينية والأصول</h4>
          ${core.table(['الصنف', 'العدد', 'القيمة', 'في عهدة', 'الحالة', ''], list.map(a => `<tr><td class="t"><b>${esc(a.name)}</b>${a.code ? `<br><small dir="ltr">${esc(a.code)}</small>` : ''}</td><td>${esc(a.quantity || 1)}</td><td>${a.value ? money(a.value) : '-'}</td><td>${esc(holder(a) || 'المخزن')}</td><td>${esc(a.status || '')}</td><td>${mini('fin-attach', a.attachmentCount ? 'fa-paperclip' : 'fa-camera', 'المستندات', 'var(--text-muted)', `data-col="assets" data-id="${esc(a._id)}"`)}${mini('as-edit', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${esc(a._id)}"`)}</td></tr>`), 'لا توجد أصناف')}`;
      }
    }
  };
  const actions = {
    'tr-tap': (el) => { if (held) { held = false; return; } bump(el.dataset.day, +el.dataset.i, 1); },
    'tr-routes': () => { if (driver()) routesForm(); },
    'lb-pay': (el) => payLiability(el.dataset.p, el.dataset.kind),
    'as-new': () => assetForm(null), 'as-edit': (el) => assetForm(S.assets.find(a => a._id === el.dataset.id)),
    'fin-goto-account': (el) => { UI.txAccount = el.dataset.id; core.open('treasury'); },
    'as-print': () => { const e = S.employees.find(x => x._id === UI.asEmp); if (!e) return ctx.toast('اختر الموظف صاحب العهدة أولاً', 'warning'); const l = S.assets.filter(a => a.employeeId === e._id); printDoc('إقرار استلام عهدة', `<p>أقر أنا / ${esc(e.name)} — ${esc(e.jobTitle || '')} باستلام الأصناف الآتية بحالة جيدة، وأتعهد بالمحافظة عليها وردها عند الطلب:</p><table class="report-table"><thead><tr><th>م</th><th>الصنف</th><th>الكود</th><th>العدد</th><th>القيمة</th><th>تاريخ التسليم</th></tr></thead><tbody>${l.map((a, i) => `<tr><td>${i + 1}</td><td>${esc(a.name)}</td><td>${esc(a.code || '')}</td><td>${esc(a.quantity || 1)}</td><td>${a.value ? money(a.value) : ''}</td><td>${esc(ctx.fmtDate(a.date))}</td></tr>`).join('')}</tbody></table><div class="print-signs"><div><b>توقيع المستلم</b><span>${esc(e.name)}</span></div></div>`); }
  };
  return { panels, actions, flush, models: { trips: () => M.tripsModel(ui.data(), month(), (driver() || { _id: 'none' })._id), tax: () => M.taxInsurance(ui.data(), { start: `${ui.year()}-01-01`, end: `${ui.year()}-12-31` }), assets: () => M.assetsModel(ui.data()) } };
}
