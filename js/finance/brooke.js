/* =========================================================
   كشف بروك: مبلغ إضافي لعاملين مختارين عن شهر أو أكثر
   منفصل عن المرتب الشهري، ويُسجَّل مصروفاً واحداً عند الصرف
   ========================================================= */
import * as DB from '../data.js';
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';

export function initBrooke(core) {
  const { S, ui, esc, money, moneyText, today, run, openForm, btn, options, afterSave, ctx } = core;
  const { monthLabel, round2, sum } = F;
  const sheetOf = (el) => S.brooke.find(b => b._id === el.dataset.id);
  const model = (b) => M.brookeModel(ui.data(), b);

  /* ---------------- الإعدادات الثلاثة: المبلغ، المستحقون، الشهور ---------------- */
  function sheetForm(b) {
    const months = new Set(b ? b.months : []), old = new Map((b ? b.rows : []).map(r => [r.employeeId, r]));
    const people = S.employees.filter(e => old.has(e._id) || e.active !== false).map(e => ({ employeeId: e._id, name: e.name, job: e.jobTitle || '', group: F.staffGroup(e) }));
    old.forEach((r, id) => { if (!people.some(p => p.employeeId === id)) people.push({ employeeId: id, name: r.name, job: '', group: 'workers' }); });
    // المدرسون أولاً ثم العمال ثم السائقون
    const groups = ['teachers', 'workers', 'drivers'];
    people.sort((x, y) => groups.indexOf(x.group) - groups.indexOf(y.group) || String(x.name).localeCompare(String(y.name), 'ar'));
    if (!people.length) return ctx.toast('لا يوجد عاملون نشطون. أضفهم من بيانات الموظفين.', 'warning');
    const list = people.map(p => { const r = old.get(p.employeeId); return Object.assign(p, { on: !!r, manual: r && r.manual ? r.amount : '' }); });
    const now = +today().slice(0, 4), years = [...new Set([now - 2, now - 1, now, now + 1, ...[...months].map(m => +m.slice(0, 4))])].sort();
    let year = b ? +b.months[b.months.length - 1].slice(0, 4) : now;
    const rate = () => { const n = L.parseNum(document.getElementById('of-f-rate').value); return n > 0 ? n : 0; };
    const auto = () => round2(rate() * months.size), amountOf = (r) => r.manual === '' ? auto() : L.parseNum(r.manual);
    const sync = () => {
      document.querySelectorAll('#br-people [data-k]').forEach(x => { const r = list[+x.dataset.k]; if (r.manual === '' && x !== document.activeElement) x.value = auto() || ''; x.classList.toggle('br-manual', r.manual !== ''); });
      document.getElementById('br-months-text').textContent = months.size ? F.monthsText([...months]) : 'لم تُختر شهور بعد';
      const on = list.filter(r => r.on);
      const box = document.getElementById('br-people'); document.getElementById('br-all').checked = on.length === list.length; box.querySelectorAll('[data-group]').forEach(x => { x.checked = list.every(r => r.group !== x.dataset.group || r.on); });
      document.getElementById('br-total').innerHTML = `${on.length} مستحق — الإجمالي <b>${money(sum(on, r => amountOf(r) || 0))}</b>`;
    };
    openForm({
      title: b ? 'تعديل كشف بروك' : 'كشف بروك جديد', wide: true, submitLabel: 'حفظ الكشف',
      fields: [
        { id: 'rate', label: '1. مبلغ المرتب (للشهر الواحد)', type: 'number', value: b ? b.rate || '' : '' },
        { id: 'months', label: '2. الشهور', type: 'custom', wide: true,
          html: () => `<select class="input-field" id="br-year" aria-label="السنة">${options(years.map(y => [y, y]), year)}</select><div class="fin-checks" id="br-months" style="margin-top:8px;"></div><small class="muted-note" id="br-months-text"></small>`,
          mount: () => {
            const box = document.getElementById('br-months');
            const draw = () => { box.innerHTML = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).map(m => `<label class="inline-check"><input type="checkbox" value="${m}" ${months.has(m) ? 'checked' : ''}> ${esc(monthLabel(m).replace(/ \d+$/, ''))}</label>`).join(''); };
            draw();
            document.getElementById('br-year').addEventListener('change', (e) => { year = +e.target.value; draw(); });
            box.addEventListener('change', (e) => { if (e.target.checked) months.add(e.target.value); else months.delete(e.target.value); sync(); });
          }, read: () => [...months].sort() },
        { id: 'rows', label: '3. المستحقون', type: 'custom', wide: true,
          html: () => `<input type="search" class="input-field" id="br-find" placeholder="بحث بالاسم أو الوظيفة..." aria-label="بحث في العاملين" autocomplete="off"><label class="inline-check"><input type="checkbox" id="br-all"> اختيار الكل</label><div id="br-people">${list.map((r, k) => `${k && list[k - 1].group === r.group ? '' : `<label class="inline-check br-group"><input type="checkbox" data-group="${r.group}"> كل ${F.STAFF_GROUPS[r.group]} (${list.filter(x => x.group === r.group).length})</label>`}<div class="br-row"><label class="inline-check"><input type="checkbox" data-on="${k}" ${r.on ? 'checked' : ''}> <span>${esc(r.name)}${r.job ? ` <small class="muted-note">${esc(r.job)}</small>` : ''}</span></label><input class="input-field" inputmode="decimal" autocomplete="off" data-k="${k}" value="${esc(r.manual)}" aria-label="مبلغ ${esc(r.name)}"></div>`).join('')}</div><small class="muted-note">المبلغ = مبلغ الشهر × عدد الشهور. اكتب مبلغاً مختلفاً لمن تريد، وامسحه ليعود للحساب التلقائي.</small><p id="br-total"></p>`,
          mount: () => {
            const box = document.getElementById('br-people'), all = document.getElementById('br-all');
            const set = (on, test = () => true) => { list.forEach((r, k) => { if (test(r)) { r.on = on; box.querySelector(`[data-on="${k}"]`).checked = on; } }); sync(); };
            all.addEventListener('change', () => set(all.checked));
            document.getElementById('br-find').addEventListener('input', (e) => { const q = L.norm(e.target.value); box.querySelectorAll('.br-row').forEach((x, k) => { x.hidden = !!q && !L.norm(`${list[k].name} ${list[k].job}`).includes(q); }); box.querySelectorAll('.br-group').forEach(x => { x.hidden = !!q; }); });
            box.addEventListener('change', (e) => { const g = e.target.dataset.group; if (g) return set(e.target.checked, r => r.group === g); const k = e.target.dataset.on; if (k !== undefined) list[+k].on = e.target.checked; sync(); });
            box.addEventListener('input', (e) => { const k = e.target.dataset.k; if (k === undefined) return; const r = list[+k]; r.manual = e.target.value.trim(); if (r.manual !== '' && !r.on) { r.on = true; box.querySelector(`[data-on="${k}"]`).checked = true; } sync(); });
            box.addEventListener('focusout', () => setTimeout(() => { if (document.getElementById('br-people')) sync(); }));
            document.getElementById('of-f-rate').addEventListener('input', sync);
            sync();
          }, read: () => list.filter(r => r.on).map(r => ({ employeeId: r.employeeId, name: r.name, amount: amountOf(r), manual: r.manual !== '' })) }
      ],
      onSubmit: (v) => {
        if (!v.months.length) throw new Error('اختر شهراً واحداً على الأقل');
        if (!v.rows.length) throw new Error('اختر مستحقاً واحداً على الأقل');
        const bad = v.rows.find(r => !(r.amount > 0));
        if (bad) throw new Error(bad.manual ? `مبلغ غير صحيح: ${bad.name}` : 'اكتب مبلغ المرتب');
        const rows = v.rows.map(r => Object.assign(r, { amount: round2(r.amount) }));
        const data = { rate: +v.rate || 0, months: v.months, rows, total: sum(rows, r => r.amount), status: 'draft' };
        return run([b ? { op: 'update', col: 'brooke', id: b._id, data } : { op: 'add', col: 'brooke', data: Object.assign(data, { date: today() }) }], 'تم حفظ كشف بروك');
      }
    });
  }

  /* ---------------- الصرف ---------------- */
  const overlapText = (b) => F.brookeOverlap(b, S.brooke).map(o => `${o.name}: ${F.monthsText(o.months)}`);
  function payForm(b) {
    const again = overlapText(b), funder = S.parties.find(p => /بروك|brooke/.test(L.norm(p.name))), project = funder && ui.projects().find(p => (p.funders || []).some(f => f.partyId === funder._id));
    openForm({
      title: `صرف كشف بروك — ${money(b.total)}`, submitLabel: 'تأكيد الصرف', wide: true,
      fields: [
        { id: 'i', type: 'info', html: `${again.length ? `<p class="fin-note warn">صُرف لهم من قبل عن نفس الشهور: ${esc(again.join('، '))}</p>` : ''}${esc(F.monthsText(b.months))}. يُسجَّل مصروفاً واحداً في شهر الصرف، ولا يدخل كشف المرتبات الشهري.` },
        { id: 'date', label: 'تاريخ الصرف', type: 'date', value: today(), required: true },
        { id: 'method', label: 'طريقة الصرف', type: 'select', options: ui.list('methods', F.PAYMENT_METHODS), value: 'نقدي' },
        { id: 'accountId', label: 'دُفع من', type: 'select', options: ui.accountOptions(), value: ui.defaultAccount() }, { id: 'reference', label: 'المرجع', type: 'text' },
        ui.linesField({ total: () => b.total, suggestItem: 'i501', value: project ? [{ projectId: project._id, itemId: 'i501', funderId: funder._id, amount: '' }] : [] })
      ],
      onSubmit: (v) => {
        if (v.lines.error) throw new Error(v.lines.error);
        if (again.length && !confirm(`سبق الصرف عن نفس الشهور:\n${again.join('\n')}\n\nمتابعة الصرف؟`)) return core.STAY;
        const txId = DB.newId('transactions');
        return run([
          { op: 'update', col: 'brooke', id: b._id, data: { status: 'paid', paidDate: v.date, transactionId: txId } },
          { op: 'add', col: 'transactions', id: txId, data: { date: v.date, period: v.date.slice(0, 7), type: 'expense', category: 'مرتبات', amount: b.total, party: `${b.rows.length} مستحق`, method: v.method, reference: v.reference, accountId: v.accountId, voucherNo: core.cash.nextVoucher(), lines: v.lines.lines, description: `كشف بروك — ${F.monthsText(b.months)}`, source: { kind: 'brooke', id: b._id } } }
        ], 'تم تسجيل صرف كشف بروك في الخزينة', 'payBrooke');
      }
    });
  }

  const html = () => {
    const list = [...S.brooke].sort((a, b) => (a.status === 'paid') - (b.status === 'paid') || String(b.paidDate || b.date).localeCompare(String(a.paidDate || a.date)));
    return `<div class="btn-row">${btn('br-new', 'كشف جديد', 'fa-plus')}</div>
      <p class="muted-note">مبلغ إضافي يُصرف عن شهر أو أكثر، منفصل عن المرتب الشهري وعن شهر الكشف المختار أعلاه.</p>
      <div class="fin-list">${list.map(b => {
        const id = `data-id="${esc(b._id)}"`, paid = b.status === 'paid', again = paid ? [] : overlapText(b);
        return `<div class="fin-item stack"><div class="fin-item-main"><b>${esc(F.monthsText(b.months))}</b><small>${b.rows.length} مستحق — ${paid ? `صُرف ${esc(ctx.fmtDate(b.paidDate))}` : 'مسودة'}</small><small>${esc(b.rows.map(r => r.name).join('، '))}</small>${again.length ? `<small class="neg">سبق الصرف: ${esc(again.join('، '))}</small>` : ''}</div>
          <div class="fin-item-side"><b>${money(b.total)}</b><div class="fin-item-actions">${btn('br-print', 'طباعة', 'fa-print', 'btn-outline', id)}${btn('br-xl', 'Excel', 'fa-file-excel', 'btn-success', id)}${paid ? btn('fin-void', 'إلغاء الصرف', 'fa-undo', 'btn-outline', `data-id="${esc(b.transactionId)}"`) : btn('br-edit', 'تعديل', 'fa-pen', 'btn-outline', id) + btn('br-pay', 'صرف', 'fa-money-bill-wave', 'btn-success', id) + btn('br-del', 'حذف', 'fa-trash', 'btn-outline', id)}</div></div></div>`;
      }).join('') || ui.empty('لا توجد كشوف بروك بعد')}</div>`;
  };

  const actions = {
    'br-new': () => sheetForm(null), 'br-edit': (el) => sheetForm(sheetOf(el)), 'br-pay': (el) => payForm(sheetOf(el)), 'br-xl': (el) => ui.excel(model(sheetOf(el))),
    'br-print': (el) => {
      const b = sheetOf(el);
      core.printDoc('كشف بروك', `<p style="text-align:center; font-weight:800;">${esc(F.monthsText(b.months))}</p><table class="report-table br-print"><thead><tr><th>الاسم</th><th>المبلغ</th><th>التوقيع</th></tr></thead><tbody>${b.rows.map(r => `<tr><td>${esc(r.name)}</td><td><b>${money(r.amount)}</b></td><td></td></tr>`).join('')}<tr style="font-weight:900;"><td>الإجمالي</td><td>${money(b.total)}</td><td></td></tr></tbody></table><p><b>الإجمالي:</b> ${esc(F.amountInWords(b.total))}</p>`);
    },
    'br-del': async (el) => {
      const b = sheetOf(el);
      if (b.status === 'paid' || !confirm(`حذف مسودة كشف بروك (${F.monthsText(b.months)}) بإجمالي ${moneyText(b.total)}؟`)) return;
      try { afterSave(await run([{ op: 'delete', col: 'brooke', id: b._id }], 'تم حذف المسودة')); } catch (e) { ctx.toast(e.message, 'error'); }
    }
  };
  return { panels: {}, actions, models: {}, html };
}
