/* =========================================================
   المطالبات المالية: خطاب مهذب لجهة محددة أو «لمن يهمه الأمر» بما صُرف فعلاً خلال فترة
   البنود تُستبعد وتُعدَّل وتُضاف داخل المطالبة فقط، ولا تتغير المصروفات المسجلة.
   ========================================================= */
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';
import { buildDocx } from '../ooxml.js';
import { ORG, footerTextOf } from '../doctemplates.js';

const { round2, sum, monthLabel } = F;
const fmt = (n) => round2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (iso) => String(iso || '').split('-').reverse().join('/');
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const fileSafe = (s) => s.replace(/[\\/:*?"<>|]/g, '-');
const GENERAL = 'من يهمه الأمر';

/** سطور المصروفات الفعلية. f: { start, end, projectId?, funderId?, group? }. id ثابت حتى تبقى تعديلات المستخدم على سطرها */
export function sourceRows(D, f) {
  const n = M.namesOf(D), seen = new Map(), { start, end, projectId, funderId } = f;
  const lines = L.expenseLines(D.transactions, { start, end, projectId, funderId }).map(l => {
    const k = [l.tx._id, l.itemId, l.projectId, l.funderId].join('|'), i = seen.get(k) || 0; seen.set(k, i + 1);
    return { id: `${k}|${i}`, key: `i:${l.itemId}`, date: l.date, item: n.item(l.itemId), text: [/^مستورد من /.test(l.tx.description || '') ? '' : l.tx.description, l.note].filter(Boolean).join(' — ') || l.tx.party || '', amount: l.amount };
  });
  const loose = (D.transactions || []).filter(t => L.isUnallocated(t) && t.date >= start && t.date <= end && L.allocationGap(t) > 0);
  if (!projectId && !funderId) loose.forEach(t => lines.push({ id: `${t._id}|loose`, key: `c:${t.category || ''}`, date: t.date, item: t.category || 'مصروفات', text: t.description || t.party || '', amount: L.allocationGap(t) }));
  lines.sort((a, b) => a.date.localeCompare(b.date));
  const hidden = projectId || funderId ? loose.length : 0;
  if (!f.group) return { rows: lines.map(({ key, ...r }) => r), hidden };
  const by = new Map();
  lines.forEach(l => { const r = by.get(l.key) || { id: ['g', start, end, projectId || '', funderId || '', l.key].join('|'), date: '', item: l.item, text: '', amount: 0 }; r.amount = round2(r.amount + l.amount); by.set(l.key, r); });
  return { rows: [...by.values()].sort((a, b) => b.amount - a.amount), hidden };
}

/** المطالبة كما ستصدر. rows: السطور المختارة بعد تعديل المستخدم */
export const buildClaim = ({ party = '', start, end, project = '', totalOnly = false, rows }) => ({
  party: party.trim(), start, end, project, totalOnly,
  rows: rows.map(r => ({ date: r.date || '', item: r.item || '', text: r.text || '', amount: round2(r.amount) })), total: sum(rows, r => r.amount)
});

const periodText = (c) => {
  const m = c.start.slice(0, 7), r = F.monthRange(m);
  return c.start === r.start && c.end === r.end ? `خلال شهر ${monthLabel(m)}` : c.start === c.end ? `يوم ${dmy(c.start)}` : `خلال الفترة من ${dmy(c.start)} إلى ${dmy(c.end)}`;
};

/** أجزاء الخطاب التي تتبع الاختيارات والمبلغ */
export const letterParts = (c, account) => ({
  to: c.party ? `السادة / ${c.party}` : `إلى ${GENERAL}`,
  what: c.project ? `مشروع «${c.project.replace(/^مشروع\s+/, '')}»` : 'أنشطتها وخدماتها',
  when: periodText(c),
  amount: `${fmt(c.total)} جنيه`,
  words: F.amountInWords(c.total).replace(/^فقط وقدره:?\s*/, ''),
  pay: `سداد المبلغ المذكور، ${account ? `بالتحويل إلى حساب الجمعية ${account.bankName || account.name} رقم ${account.accountNumber}` : `بشيك باسم ${ORG.org}`}`,
  attach: c.totalOnly ? 'والمستندات المؤيدة للصرف متاحة لاطلاع سيادتكم في أي وقت.' : 'ومرفق بهذا الخطاب بيان بالمصروفات، والمستندات المؤيدة لها متاحة لاطلاع سيادتكم في أي وقت.'
});

export const letterText = (p) => [
  p.to, 'تحية طيبة وبعد،،',
  `تهديكم ${ORG.org} أطيب تحياتها، وتتشرف بإفادة سيادتكم بأنها قامت بالصرف على ${p.what} ${p.when}، بإجمالي مبلغ ${p.amount} (${p.words}).`,
  `لذا نرجو من سيادتكم التكرم بالموافقة على ${p.pay}.`,
  p.attach, 'شاكرين لسيادتكم حسن تعاونكم ودعمكم الكريم.', 'وتفضلوا بقبول فائق الاحترام والتقدير،،'
].join('\n');

/** نص عدّله المستخدم يبقى كما كتبه، وتُحدَّث فيه الجهة والفترة والمبلغ فقط عند تغيرها */
export function retarget(text, from, to) {
  const swap = new Map(Object.keys(from).filter(k => from[k] !== to[k]).map(k => [from[k], to[k]]));
  if (!swap.size) return text;
  const re = [...swap.keys()].sort((a, b) => b.length - a.length).map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.replace(new RegExp(`(^|[^\\d,.])(${re})`, 'g'), (m, before, k) => before + swap.get(k));
}

const signs = (s) => [{ label: s.accountantTitle || 'المحاسب', name: s.accountant || '' }, { label: s.financeOfficerTitle || 'المسؤول المالي', name: s.financeOfficer || '' }, { label: s.chairmanTitle || 'يعتمد، رئيس مجلس الإدارة', name: s.chairman || '' }];
const shown = (c) => c.totalOnly ? [{ n: 1, date: '', item: `إجمالي المصروفات ${periodText(c)}`, text: '', amount: c.total }] : c.rows.map((r, i) => ({ n: i + 1, ...r }));

/** البيان: طباعة وExcel */
export function claimTable(c, settings = {}, letter = '') {
  const rows = shown(c), any = (k) => rows.some(r => r[k]);
  return {
    fileName: `مطالبة مالية - ${c.party || GENERAL} - ${dmy(c.start)} إلى ${dmy(c.end)}`, title: `مطالبة مالية — ${c.party || GENERAL}`, subtitle: [c.project, `المصروفات ${periodText(c)}`].filter(Boolean).join(' — '), name: 'المطالبة', letter,
    kpis: letter ? [] : [{ label: 'إجمالي المطالبة', v: c.total, f: X => X.t('main').total('amount') }],
    meta: [['الجهة', c.party || GENERAL], ...(c.serial ? [['رقم الصادر', c.serial]] : []), ...(c.date ? [['التاريخ', c.date]] : [])],
    tables: [{ id: 'main', title: 'بيان المصروفات', columns: [{ key: 'n', label: 'م', type: 'int', width: 6 }, ...(any('date') ? [{ key: 'date', label: 'التاريخ', type: 'date' }] : []), { key: 'item', label: 'البند', width: 30 }, ...(any('text') ? [{ key: 'text', label: 'البيان', width: 34 }] : []), { key: 'amount', label: 'المبلغ (ج.م)', type: 'money', total: true, width: 18 }], rows }],
    words: F.amountInWords(c.total), signatures: signs(settings).slice(letter ? 1 : 0)
  };
}

export function claimWord(c, letter, settings = {}) {
  const { columns, rows } = claimTable(c).tables[0], width = { n: 0.4, date: 1, item: 1.8, text: 2.4, amount: 1.1 }, center = (k) => ['n', 'date', 'amount'].includes(k), cell = { amount: fmt, date: dmy };
  const row = (type, cells) => ({ type, cells: cells.map(v => ({ v })) });
  return {
    orientation: 'portrait', header: ORG, docLine: { ref: c.serial || '', date: c.dateText || '' }, title: 'مطالبة مالية', subtitle: '',
    blocks: [
      ...letter.split('\n').filter(x => x.trim()).map((text, i) => ({ kind: 'para', text, bold: i === 0, align: i > 1 ? 'justify' : undefined })),
      ...(c.totalOnly ? [] : [{ kind: 'subheading', text: 'بيان المصروفات' }, {
        kind: 'table', columns: columns.map(x => ({ label: x.label, width: width[x.key], center: center(x.key) })),
        rows: [...rows.map(r => row('data', columns.map(x => cell[x.key] ? cell[x.key](r[x.key]) : String(r[x.key])))), row('total', columns.map(x => x.key === 'amount' ? fmt(c.total) : x.key === 'item' ? 'الإجمالي' : ''))]
      }])
    ],
    signatures: signs(settings).slice(1), footer: footerTextOf(settings)
  };
}

export function initClaimLetter(core) {
  const { S, UI, ui, esc, money, today, btn, mini, options, run, ctx } = core;
  const draft = { party: '', over: new Map(), extra: [], edited: null }; // مسودة هذا الجهاز حتى تُحفظ في الصادر
  let extraNo = 0;

  const range = () => {
    let m = ui.month('glMonth');
    const has = (x) => S.transactions.some(t => L.isLive(t) && t.type === 'expense' && String(t.date).startsWith(x));
    if (!has(m)) m = S.transactions.filter(t => L.isLive(t) && t.type === 'expense' && String(t.date).slice(0, 7) < m).reduce((a, t) => t.date.slice(0, 7) > a ? t.date.slice(0, 7) : a, '') || m;
    const r = F.monthRange(m), a = UI.glStart || r.start, b = UI.glEnd || r.end;
    return a <= b ? { start: a, end: b } : { start: b, end: a };
  };
  const mode = () => UI.glMode || 'detail';
  const account = () => ui.accounts().find(a => a._id === UI.glAccount && a.accountNumber);
  const filter = () => ({ ...range(), projectId: UI.glProject || '', funderId: UI.glFunder || '', group: mode() === 'items' });
  const source = () => {
    const s = sourceRows(ui.data(), filter());
    return { hidden: s.hidden, rows: [...s.rows.map(r => ({ on: true, ...r, was: r.amount, ...draft.over.get(r.id) })), ...draft.extra] };
  };
  const current = () => {
    const src = source(), f = filter(), p = S.projects.find(x => x._id === f.projectId);
    const c = buildClaim({ party: draft.party, ...f, project: p ? p.name : '', totalOnly: mode() === 'total', rows: src.rows.filter(r => r.on) }), parts = letterParts(c, account());
    return { c, src, parts, letter: draft.edited ? retarget(draft.edited.text, draft.edited.parts, parts) : letterText(parts) };
  };

  const old = () => S.correspondence.filter(r => r.claimLetter).sort((a, b) => String(b.date).localeCompare(String(a.date)) || F.createdMillis(b) - F.createdMillis(a));
  const saved = (id) => { const r = S.correspondence.find(x => x._id === id), f = r && r.claimLetter; return f && { c: Object.assign(JSON.parse(f.data), { serial: r.serial, date: r.date, dateText: ctx.fmtDate(r.date) }), letter: f.letter }; };
  const print = ({ c, letter }) => core.printDoc(`مطالبة مالية${c.serial ? ` رقم ${esc(c.serial)}` : ''}`, `<div class="fc-letter">${letter.split('\n').filter(x => x.trim()).map(x => `<p>${esc(x)}</p>`).join('')}</div>${c.totalOnly ? '' : ui.modelHTML({ tables: claimTable(c).tables }, { max: 5000 })}`);
  const wordFile = ({ c, letter }) => ({ name: fileSafe(`${claimTable(c).fileName}.docx`), mime: DOCX, bytes: buildDocx(claimWord({ dateText: ctx.fmtDate(today()), ...c }, letter, S.settings)) });

  const totalHTML = (src, c) => { const off = src.rows.filter(r => !r.on).length; return `<span>${c.rows.length} بند${off ? ` <small>(مستبعد ${off})</small>` : ''}</span><b>${money(c.total)}</b>`; };
  const wasText = (r) => r.was !== undefined && round2(r.was) !== round2(r.amount) ? `المسجل ${fmt(r.was)}` : '';
  /** تحديث الإجمالي والخطاب دون إعادة الرسم حتى لا يفقد المستخدم موضع الكتابة */
  const patch = () => {
    const { c, src, letter } = current(), put = (id, fn) => { const el = document.getElementById(id); if (el) fn(el); };
    put('gl-total', el => { el.innerHTML = totalHTML(src, c); });
    put('gl-letter', el => { if (el !== document.activeElement) el.value = letter; });
    put('gl-all', el => { el.checked = src.rows.every(r => r.on); });
  };
  const change = (id, data) => {
    const x = draft.extra.find(r => r.id === id);
    if (x) Object.assign(x, data); else draft.over.set(id, { ...draft.over.get(id), ...data });
  };
  document.addEventListener('input', (e) => {
    const el = e.target, row = el.closest && el.closest('[data-gl-row]');
    if (el.id === 'gl-letter') { draft.edited = { text: el.value, parts: current().parts }; return; }
    if (el.id === 'gl-party') { draft.party = el.value; patch(); return; }
    if (!row || !el.dataset.k) return;
    const k = el.dataset.k, id = row.dataset.glRow;
    change(id, { [k]: k === 'on' ? el.checked : k === 'amount' ? round2(L.parseNum(el.value) || 0) : el.value });
    if (k === 'on') row.classList.toggle('off', !el.checked);
    if (k === 'amount') row.querySelector('.gl-was').textContent = wasText(source().rows.find(r => r.id === id) || {});
    patch();
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'gl-all') { source().rows.forEach(r => change(r.id, { on: e.target.checked })); core.refresh(true); } });

  const rowHTML = (r) => `<div class="gl-row ${r.on ? '' : 'off'}" data-gl-row="${esc(r.id)}">
    <input type="checkbox" data-k="on" ${r.on ? 'checked' : ''} aria-label="إدراج البند في المطالبة">
    <input class="input-field gl-item" data-k="item" value="${esc(r.item)}" placeholder="البند" aria-label="البند">
    <input class="input-field gl-text" data-k="text" value="${esc(r.text)}" placeholder="البيان (اختياري)" aria-label="البيان">
    <input class="input-field gl-amount" data-k="amount" inputmode="decimal" dir="ltr" value="${r.amount || ''}" placeholder="0" aria-label="المبلغ">
    <small class="gl-meta">${r.extra ? 'بند مضاف يدوياً' : r.date ? esc(ctx.fmtDate(r.date)) : ''} <em class="gl-was">${wasText(r)}</em></small>
    ${r.extra ? mini('gl-del', 'fa-trash', 'حذف البند المضاف', 'var(--danger)', `data-id="${esc(r.id)}"`) : ''}</div>`;

  const panels = {
    'claim-letter': {
      body: () => {
        const f = filter(), { c, src, letter } = current(), banks = ui.accounts().filter(a => a.accountNumber);
        const sel = (k, label, opts, v) => `<label>${label}<select class="input-field" data-of-change="${k}">${options(opts, v)}</select></label>`, day = (k, label, v) => `<label>${label}<input type="date" class="input-field" data-of-change="${k}" value="${esc(v)}"></label>`;
        const funders = [...new Map(ui.projects(true).filter(p => !f.projectId || p._id === f.projectId).flatMap(p => ui.funders(p._id))).entries()];
        const again = old().filter(r => r.party === (c.party || GENERAL) && r.claimLetter.start <= f.end && r.claimLetter.end >= f.start), changed = draft.over.size || draft.extra.length;
        return `<label class="fc-label" for="gl-party">الجهة الموجه إليها (اتركها فارغة لصيغة عامة «${GENERAL}»)</label>
          <input id="gl-party" class="input-field" list="gl-parties" autocomplete="off" value="${esc(draft.party)}" placeholder="اكتب اسم الجهة أو اختر من الدليل"><datalist id="gl-parties">${ui.parties().map(p => `<option value="${esc(p.name)}"></option>`).join('')}</datalist>
          <div class="fin-form-row">${day('glStart', 'من تاريخ', f.start)}${day('glEnd', 'إلى تاريخ', f.end)}${sel('glProject', 'المشروع', [['', 'كل المشاريع'], ...ui.projects(true).map(p => [p._id, p.name])], f.projectId)}${funders.length ? sel('glFunder', 'محمّل على', [['', 'الكل'], ...funders], f.funderId) : ''}${sel('glMode', 'شكل البيان', [['detail', 'كل مصروف في سطر'], ['items', 'مجمّع حسب البند'], ['total', 'الإجمالي فقط بدون جدول']], mode())}${banks.length ? sel('glAccount', 'السداد', [['', 'شيك باسم الجمعية'], ...banks.map(a => [a._id, `تحويل: ${a.name}`])], UI.glAccount) : ''}</div>
          ${again.length ? `<p class="fin-note warn">سبق إصدار مطالبة لنفس الجهة عن أيام من هذه الفترة: ${again.map(r => `صادر ${esc(r.serial)}`).join('، ')}.</p>` : ''}
          ${src.hidden ? `<p class="fin-note warn">${src.hidden} مصروف في هذه الفترة غير موزع على مشروع أو ممول، فلا يظهر مع هذا الاختيار.</p>` : ''}
          <h4 class="office-group">بنود المطالبة</h4>
          <p class="muted-note">ألغِ العلامة لحذف بند، أو عدّل الاسم والبيان والمبلغ. التعديل هنا لا يغيّر المصروفات المسجلة.${mode() === 'total' ? ' هذه البنود لحساب الإجمالي فقط ولن تظهر في الخطاب.' : ''}</p>
          ${src.rows.length ? `<label class="inline-check gl-allrow"><input type="checkbox" id="gl-all" ${src.rows.every(r => r.on) ? 'checked' : ''}> تحديد الكل</label><div class="gl-rows">${src.rows.map(rowHTML).join('')}</div>` : ui.empty('لا توجد مصروفات في هذه الفترة')}
          <div class="gl-total" id="gl-total">${totalHTML(src, c)}</div>
          <div class="btn-row">${btn('gl-add', 'إضافة بند', 'fa-plus', 'btn-outline')}${changed ? btn('gl-reset', 'استعادة البنود المسجلة', 'fa-rotate-left', 'btn-outline') : ''}</div>
          <label class="fc-label" for="gl-letter">نص الخطاب (يُكتب تلقائياً، ويمكنك تعديله)</label><textarea id="gl-letter" class="input-field" rows="12">${esc(letter)}</textarea>
          <div class="btn-row">${btn('gl-save', 'حفظ وتسجيل في الصادر', 'fa-check', 'btn-success')}${btn('gl-print', 'طباعة / PDF', 'fa-print', 'btn-outline')}${btn('gl-word', 'Word', 'fa-file-word', 'btn-outline')}${btn('gl-excel', 'Excel', 'fa-file-excel', 'btn-outline')}${draft.edited ? btn('gl-rewrite', 'إعادة كتابة النص', 'fa-rotate-left', 'btn-outline') : ''}</div>
          ${old().length ? `<h4 class="office-group">مطالبات سابقة</h4><div class="fin-list">${old().slice(0, 30).map(r => { const id = `data-id="${esc(r._id)}"`; return `<div class="fin-item"><div class="fin-item-main"><b>${esc(r.party)}</b> <small>صادر ${esc(r.serial)} • ${esc(ctx.fmtDate(r.date))} • ${esc(periodText(r.claimLetter))} • ${esc(r.followUp || '')}</small></div><div class="fin-item-side">${money(r.claimLetter.amount)}<div class="fin-item-actions">${mini('gl-print', 'fa-print', 'طباعة', 'var(--text-muted)', id)}${mini('gl-word', 'fa-file-word', 'Word', 'var(--primary)', id)}${mini('gl-excel', 'fa-file-excel', 'Excel', 'var(--success)', id)}</div></div></div>`; }).join('')}</div>` : ''}`;
      }
    }
  };

  const target = (el) => el.dataset.id ? saved(el.dataset.id) : current();
  /** لا تصدر مطالبة بلا مبلغ */
  const issue = (el, fn) => { const x = target(el); if (!x) return; if (!(x.c.total > 0)) { ctx.toast('اختر بنداً واحداً على الأقل بمبلغ أكبر من صفر', 'warning'); return; } fn(x); };
  const mail = () => {
    const x = current(), party = S.parties.find(p => L.norm(p.name) === L.norm(x.c.party));
    core.sendMail({ title: `إرسال مطالبة — ${esc(x.c.party || GENERAL)}`, partyId: party && party._id, subject: `مطالبة مالية بمبلغ ${fmt(x.c.total)} جنيه`, body: x.letter, files: () => x.c.totalOnly ? [wordFile(x)] : core.mailFiles(claimTable(x.c, S.settings, x.letter), [wordFile(x)]) });
  };
  const actions = {
    'gl-add': () => { draft.extra.push({ id: `x${++extraNo}`, extra: true, on: true, date: '', item: '', text: '', amount: 0 }); core.refresh(true); const all = document.querySelectorAll('.gl-row .gl-item'); if (all.length) all[all.length - 1].focus(); },
    'gl-del': (el) => { draft.extra = draft.extra.filter(r => r.id !== el.dataset.id); core.refresh(true); },
    'gl-reset': () => { draft.over.clear(); draft.extra = []; core.refresh(true); },
    'gl-rewrite': () => { draft.edited = null; core.refresh(true); },
    'gl-print': (el) => issue(el, print),
    'gl-word': (el) => issue(el, x => { const f = wordFile(x); ui.download(f.bytes, f.name, f.mime); }),
    'gl-excel': (el) => { const x = target(el); if (x) ui.excel(claimTable(x.c, S.settings, x.letter), !el.dataset.id && x.c.total > 0 ? mail : null); },
    'gl-save': (el) => issue(el, ({ c, letter }) => core.openForm({
      title: 'تسجيل المطالبة في الصادر', submitLabel: 'حفظ وطباعة',
      fields: [{ id: 'i', type: 'info', html: `${esc(c.party || GENERAL)} — ${money(c.total)}. تُحفظ كما صدرت ولا تتغير بعد ذلك لو تغيرت المصروفات.` }, { id: 'serial', label: 'رقم الصادر', type: 'text', value: F.nextSerial(S.correspondence, 'out', today().slice(0, 4)), required: true, dir: 'ltr' }, { id: 'date', label: 'التاريخ', type: 'date', value: today(), required: true }],
      onSubmit: async (v) => {
        if (S.correspondence.some(r => r.direction === 'out' && r.serial === v.serial)) throw new Error('رقم الصادر مستخدم من قبل');
        const r = await run([{ op: 'add', col: 'correspondence', data: { direction: 'out', serial: v.serial, date: v.date, party: c.party || GENERAL, subject: `مطالبة مالية بمبلغ ${fmt(c.total)} جنيه`, reference: '', followUp: 'قيد المتابعة', notes: '', claimLetter: { start: c.start, end: c.end, amount: c.total, letter, data: JSON.stringify(c) } } }], 'تم تسجيل المطالبة في الصادر');
        setTimeout(() => print({ c: { ...c, serial: v.serial, date: v.date }, letter }), 400);
        return r;
      }
    }))
  };
  return { panels, actions, models: {} };
}
