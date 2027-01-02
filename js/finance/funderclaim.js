/* =========================================================
   مطالبة ممول: خطاب يُكتب تلقائياً بما صرفته الجمعية على مشروعه ولم يُسدد، لشهر أو أكثر
   المستحق من التسويات نفسها، والمسدد من توزيع الشيكات. المطالبة المسجلة تُحفظ في الصادر كما صدرت.
   ========================================================= */
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';
const { adminLabel } = M;
/** نسبة الإداري لو كانت واحدة في كل سطور المطالبة */
const onePct = (c) => { const p = [...new Set(c.rows.map(r => r.pct))]; return p.length === 1 ? p[0] : 0; };
import { buildDocx } from '../ooxml.js';
import { ORG, footerTextOf } from '../doctemplates.js';

const { monthLabel, round2, sum } = F;
const fmt = (n) => round2(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** بيانات المطالبة. f: { funderId, projectId?, from, to } */
export function claimData(D, { funderId, projectId, from, to }) {
  const projects = D.projects.filter(p => (!projectId || p._id === projectId) && (p.funders || []).some(x => x.partyId === funderId));
  const dues = L.openDues({ funderId, projects, transactions: D.transactions, items: D.items, parties: D.parties, settlements: D.settlements, cheques: D.cheques }).filter(d => d.period >= from && d.period <= to);
  const items = new Map();
  const rows = dues.filter(d => d.remaining > 0).map(d => {
    const project = projects.find(p => p._id === d.projectId), s = L.settlementOf({ project, period: d.period, transactions: D.transactions, items: D.items, parties: D.parties, settlement: (D.settlements || []).find(x => x._id === L.settlementId(project._id, d.period)) }), t = s.totals[funderId];
    s.rows.forEach(r => { const v = round2(r.cells[funderId]); if (v) { const k = items.get(r.itemId) || { code: r.code || '', item: r.name, amount: 0 }; k.amount = round2(k.amount + v); items.set(r.itemId, k); } });
    return { project: d.projectName, period: d.period, subtotal: t.subtotal, pct: +t.adminPct || 0, admin: t.admin, due: d.due, collected: d.collected, remaining: d.remaining, draft: d.status !== 'approved' };
  });
  const total = (k) => sum(rows, r => r[k]);
  return {
    funderId, funder: (D.parties.find(p => p._id === funderId) || {}).name || '', projectId: projectId || '', projects: [...new Set(rows.map(r => r.project))], from, to, rows,
    items: [...items.values()].sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true })),
    totals: { subtotal: total('subtotal'), admin: total('admin'), due: total('due'), collected: total('collected'), remaining: total('remaining') },
    credit: round2(-sum(dues.filter(d => d.remaining < 0), d => d.remaining))
  };
}

/** نص الخطاب. account: حساب التحويل إن اختير */
export function claimLetter(c, account) {
  const months = [...new Set(c.rows.map(r => r.period))].sort(), t = c.totals, pcts = [...new Set(c.rows.map(r => r.pct))];
  const run = months.length > 2 && months.every((m, i) => !i || m === F.addMonths(months[i - 1], 1));
  const when = months.length === 1 ? `شهر ${monthLabel(months[0])}` : run ? `الفترة من ${monthLabel(months[0])} إلى ${monthLabel(months[months.length - 1])}` : `شهور ${months.map(monthLabel).join('، ')}`;
  const what = c.projects.length === 1 ? `«${c.projects[0]}»` : `مشروعات ${c.projects.map(p => `«${p}»`).join(' و')}`;
  return [
    `السادة / ${c.funder}`, 'تحية طيبة وبعد،،',
    `نتشرف بإفادة سيادتكم بأن ${ORG.org} قامت بالصرف على ${what} خلال ${when}، بإجمالي مصروفات ${fmt(t.subtotal)} جنيه${t.admin ? `، يضاف إليها مصاريف إدارية ${fmt(t.admin)} جنيه${pcts.length === 1 ? ` بنسبة ${pcts[0]}%` : ''}` : ''}${t.admin || t.collected ? `، ليصبح إجمالي المستحق ${fmt(t.due)} جنيه` : ''}${t.collected ? `، سُدد منه ${fmt(t.collected)} جنيه` : ''}.`,
    `لذا نرجو من سيادتكم التكرم بسداد مبلغ ${fmt(t.remaining)} جنيه (${F.amountInWords(t.remaining).replace(/^فقط وقدره:?\s*/, '')})${account ? `، بالتحويل إلى حساب الجمعية ${account.bankName || account.name} رقم ${account.accountNumber}` : `، بشيك باسم ${ORG.org}`}.`,
    'ومرفق بهذا الخطاب بيان المصروفات بالشهور والبنود، والمستندات متاحة للاطلاع.', 'وتفضلوا بقبول فائق الاحترام والتقدير،،'
  ].join('\n');
}

const hasAdmin = (c) => c.rows.some(r => r.admin || r.pct);
const monthCols = (many, pct, admin) => [...(many ? [{ key: 'project', label: 'المشروع', width: 24 }] : []), { key: 'month', label: 'الشهر', width: 18 }, { key: 'subtotal', label: 'المصروفات', type: 'money', total: true }, ...(admin ? [{ key: 'admin', label: adminLabel(pct, 'مصاريف إدارية'), type: 'money', total: true }] : []), { key: 'due', label: 'المستحق', type: 'money', total: true, f: X => admin ? `${X.c('subtotal')}+${X.c('admin')}` : X.c('subtotal') }, { key: 'collected', label: 'المسدد', type: 'money', total: true }, { key: 'remaining', label: 'المطلوب سداده', type: 'money', total: true, strong: true, width: 17, f: X => `${X.c('due')}-${X.c('collected')}` }];

/** كشف المطالبة: شاشة وطباعة وExcel */
export function claimModel(c, settings = {}, letter = '') {
  const same = c.rows.every(r => Math.abs(round2(r.subtotal + r.admin) - r.due) < 0.005), cols = monthCols(c.projects.length > 1, onePct(c), hasAdmin(c)).map(x => x.key === 'due' && !same ? Object.assign(x, { f: undefined }) : x);
  return {
    fileName: `مطالبة ${c.funder} - ${monthLabel(c.from)}${c.to !== c.from ? ` إلى ${monthLabel(c.to)}` : ''}`, title: `مطالبة مالية — ${c.funder}`, subtitle: c.projects.join('، '), name: 'المطالبة', letter,
    kpis: [{ label: 'إجمالي المستحق', v: c.totals.due, f: X => X.t('main').total('due') }, { label: 'المسدد', v: c.totals.collected, f: X => X.t('main').total('collected') }, { label: 'المطلوب سداده', v: c.totals.remaining, f: X => X.t('main').total('remaining') }],
    meta: [['الممول', c.funder], ...(c.serial ? [['رقم الصادر', c.serial]] : []), ...(c.date ? [['التاريخ', c.date]] : [])],
    tables: [
      { id: 'main', title: 'المستحق حسب الشهر', columns: cols, rows: c.rows.map(r => ({ ...r, month: monthLabel(r.period) })) },
      { id: 'items', title: 'المصروفات حسب البند', columns: [{ key: 'code', label: 'الكود', type: 'code' }, { key: 'item', label: 'البند', width: 30 }, { key: 'amount', label: 'المبلغ', type: 'money', total: true }], rows: c.items }
    ],
    words: `المطلوب سداده: ${F.amountInWords(c.totals.remaining)}`,
    signatures: [{ label: settings.accountantTitle || 'المحاسب', name: settings.accountant || '' }, { label: settings.financeOfficerTitle || 'المسؤول المالي', name: settings.financeOfficer || '' }, { label: settings.chairmanTitle || 'يعتمد، رئيس مجلس الإدارة', name: settings.chairman || '' }]
  };
}

/** نموذج Word: الخطاب ثم البيان */
export function claimDocx(c, letter, settings = {}) {
  const many = c.projects.length > 1, row = (type, cells) => ({ type, cells: cells.map(v => ({ v })) }), t = c.totals, n = many ? 2 : 1, ad = hasAdmin(c);
  return {
    orientation: 'portrait', header: ORG, docLine: { ref: c.serial || '', date: c.dateText || '' }, title: 'مطالبة مالية', subtitle: '',
    blocks: [
      ...letter.split('\n').filter(x => x.trim()).map((text, i) => ({ kind: 'para', text, bold: i === 0, align: i > 1 ? 'justify' : undefined })),
      { kind: 'subheading', text: 'بيان المستحق حسب الشهر' },
      { kind: 'table', columns: [...(many ? [{ label: 'المشروع', width: 1.6 }] : []), { label: 'الشهر', width: 1.3 }, ...['المصروفات', ...(ad ? [adminLabel(onePct(c), 'إداري')] : []), 'المستحق', 'المسدد', 'المطلوب'].map(label => ({ label, width: 1, center: true }))], rows: [...c.rows.map(r => row('data', [...(many ? [r.project] : []), monthLabel(r.period), fmt(r.subtotal), ...(ad ? [fmt(r.admin)] : []), fmt(r.due), fmt(r.collected), fmt(r.remaining)])), row('total', [...(n === 2 ? ['الإجمالي', ''] : ['الإجمالي']), fmt(t.subtotal), ...(ad ? [fmt(t.admin)] : []), fmt(t.due), fmt(t.collected), fmt(t.remaining)])] },
      { kind: 'subheading', text: 'المصروفات حسب البند' },
      { kind: 'table', columns: [{ label: 'البند', width: 3 }, { label: 'المبلغ', width: 1.2, center: true }], rows: [...c.items.map(r => row('data', [r.item, fmt(r.amount)])), row('total', ['الإجمالي', fmt(t.subtotal)])] }
    ],
    signatures: claimModel(c, settings).signatures.slice(1), footer: footerTextOf(settings)
  };
}

export function initFunderClaim(core) {
  const { S, UI, ui, esc, money, today, btn, options, run, afterSave, ctx } = core;
  let edited = null; // { key, text } تعديل المستخدم لنص الخطاب، ما دام الاختيار كما هو
  const funders = () => [...new Map(ui.projects(true).flatMap(p => (p.funders || []).map(f => [f.partyId, (S.parties.find(x => x._id === f.partyId) || {}).name || 'ممول محذوف']))).entries()];
  const duesOf = (id) => { const D = ui.data(); return L.openDues({ funderId: id, projects: D.projects, transactions: D.transactions, items: D.items, parties: D.parties, settlements: D.settlements, cheques: D.cheques }).filter(d => d.remaining > 0); };
  const old = () => S.correspondence.filter(c => c.funderClaim).sort((a, b) => String(b.date).localeCompare(String(a.date)) || F.createdMillis(b) - F.createdMillis(a));
  const pick = () => {
    const list = funders(), id = list.some(([x]) => x === UI.fcFunder) ? UI.fcFunder : (list.find(([x]) => duesOf(x).length) || list[0] || [])[0], open = id ? duesOf(id).filter(d => !UI.fcProject || d.projectId === UI.fcProject) : [], now = today().slice(0, 7);
    const from = UI.fcFrom || (open[0] || {}).period || now, to = UI.fcTo || (open[open.length - 1] || {}).period || now;
    return { funderId: id, projectId: UI.fcProject || '', from: from <= to ? from : to, to: from <= to ? to : from };
  };
  const account = () => ui.accounts().find(a => a._id === UI.fcAccount && a.accountNumber);
  const current = () => { const p = pick(), c = p.funderId ? claimData(ui.data(), p) : null; if (!c) return null; const key = JSON.stringify([p, c.totals, UI.fcAccount || '']); return { c, key, letter: edited && edited.key === key ? edited.text : claimLetter(c, account()) }; };
  const saved = (id) => { const r = S.correspondence.find(x => x._id === id), f = r && r.funderClaim; return f && { c: Object.assign(JSON.parse(f.data), { serial: r.serial, date: r.date, dateText: ctx.fmtDate(r.date) }), letter: f.letter }; };
  const print = ({ c, letter }) => core.printDoc(`مطالبة مالية${c.serial ? ` رقم ${esc(c.serial)}` : ''}`, `<div class="fc-letter">${letter.split('\n').filter(x => x.trim()).map(x => `<p>${esc(x)}</p>`).join('')}</div>${ui.modelHTML(claimModel(c, S.settings))}`);
  const word = ({ c, letter }) => ui.download(buildDocx(claimDocx(Object.assign({ dateText: ctx.fmtDate(today()) }, c), letter, S.settings)), `${claimModel(c).fileName}.docx`.replace(/[\\/:*?"<>|]/g, '-'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  document.addEventListener('input', (e) => { if (e.target.id === 'fc-letter') { const x = current(); if (x) edited = { key: x.key, text: e.target.value }; } });

  const panels = {
    'funder-claim': {
      body: () => {
        const list = funders();
        const xl = `<div class="btn-row">${btn('fc-excel', 'Excel', 'fa-file-excel', 'btn-success')}</div>`;
        if (!list.length) return ui.empty('أضف مشروعاً وممولاً أولاً', btn('fin-settings', 'إضافة مشروع', 'fa-plus', 'btn-primary', 'data-tab="projects"')) + xl;
        const p = pick(), { c, letter } = current(), banks = ui.accounts().filter(a => a.accountNumber), sel = (k, label, opts, v) => `<label>${label}<select class="input-field" data-of-change="${k}">${options(opts, v)}</select></label>`;
        const loose = S.cheques.filter(x => x.partyId === p.funderId && L.chequeCounts(x) && L.chequeUnallocated(x) > 0.004), draft = c.rows.filter(r => r.draft), again = old().filter(r => r.funderClaim.funderId === p.funderId && r.funderClaim.from <= p.to && r.funderClaim.to >= p.from && (!p.projectId || !r.funderClaim.projectId || r.funderClaim.projectId === p.projectId));
        const top = `<div class="fin-form-row">${sel('fcFunder', 'الممول', list, p.funderId)}${sel('fcProject', 'المشروع', [['', 'كل مشروعاته'], ...ui.projects(true).filter(x => (x.funders || []).some(f => f.partyId === p.funderId)).map(x => [x._id, x.name])], p.projectId)}<label>من شهر<input type="month" class="input-field" data-of-change="fcFrom" value="${p.from}"></label><label>إلى شهر<input type="month" class="input-field" data-of-change="fcTo" value="${p.to}"></label>${banks.length ? sel('fcAccount', 'السداد', [['', 'شيك باسم الجمعية'], ...banks.map(a => [a._id, `تحويل: ${a.name}`])], UI.fcAccount) : ''}</div>`;
        const history = old().length ? `<h4 class="office-group">مطالبات سابقة</h4><div class="fin-list">${old().slice(0, 30).map(r => `<div class="fin-item"><div class="fin-item-main"><b>${esc(r.party)}</b> <small>صادر ${esc(r.serial)} • ${esc(ctx.fmtDate(r.date))} • ${esc(monthLabel(r.funderClaim.from))}${r.funderClaim.to !== r.funderClaim.from ? ` إلى ${esc(monthLabel(r.funderClaim.to))}` : ''} • ${esc(r.followUp || '')}</small></div><div class="fin-item-side">${money(r.funderClaim.amount)}<div class="fin-item-actions">${core.mini('fc-print', 'fa-print', 'طباعة', 'var(--text-muted)', `data-id="${esc(r._id)}"`)}${core.mini('fc-word', 'fa-file-word', 'Word', 'var(--primary)', `data-id="${esc(r._id)}"`)}${core.mini('fc-excel', 'fa-file-excel', 'Excel', 'var(--success)', `data-id="${esc(r._id)}"`)}</div></div></div>`).join('')}</div>` : '';
        if (!c.rows.length) return `${top}${ui.empty(`لا يوجد مستحق على ${esc(c.funder)} في هذه الفترة`)}${xl}${history}`;
        return `${top}
          ${again.length ? `<p class="fin-note warn">سبق إصدار مطالبة لنفس الممول عن شهور من هذه الفترة: ${again.map(r => `صادر ${esc(r.serial)}`).join('، ')}. المبلغ هنا هو المتبقي بعد الشيكات الموزعة فقط.</p>` : ''}
          ${draft.length ? `<p class="fin-note warn">تسويات لم تُعتمد بعد: ${[...new Set(draft.map(r => monthLabel(r.period)))].map(esc).join('، ')}. الأفضل اعتمادها قبل إرسال المطالبة حتى لا يتغير المبلغ.</p>` : ''}
          ${loose.length ? `<p class="fin-note warn">من هذا الممول شيكات غير موزعة على الشهور بمبلغ ${money(sum(loose, L.chequeUnallocated))} ولم تُخصم من المطالبة. وزّعها من شاشة الشيكات أولاً.</p>` : ''}
          ${c.credit ? `<p class="fin-note warn">للممول رصيد زائد ${money(c.credit)} في شهور أخرى من الفترة، ولم يُخصم من المطالبة.</p>` : ''}
          <label class="fc-label" for="fc-letter">نص الخطاب (يُكتب تلقائياً، ويمكنك تعديله)</label><textarea id="fc-letter" class="input-field" rows="11">${esc(letter)}</textarea>
          <div class="btn-row">${btn('fc-save', 'حفظ وتسجيل في الصادر', 'fa-check', 'btn-success')}${btn('fc-print', 'طباعة / PDF', 'fa-print', 'btn-outline')}${btn('fc-word', 'Word', 'fa-file-word', 'btn-outline')}${btn('fc-excel', 'Excel', 'fa-file-excel', 'btn-outline')}</div>
          ${ui.modelHTML(claimModel(c, S.settings))}${history}`;
      }
    }
  };
  const target = (el) => el.dataset.id ? saved(el.dataset.id) : current();
  const actions = {
    'fc-print': (el) => { const x = target(el); if (x) print(x); }, 'fc-word': (el) => { const x = target(el); if (x) word(x); }, 'fc-excel': (el) => { const x = target(el) || { c: Object.assign(claimData(ui.data(), pick()), { funder: 'الممول' }) }; ui.excel(claimModel(x.c, S.settings, x.letter), !el.dataset.id && x.c.rows.length ? () => actions['fc-mail']() : null); },
    'fc-mail': () => {
      const x = current(), D = ui.data(), c = x.c, on = new Set(c.rows.map(r => `${r.project}|${r.period}`)), n = M.namesOf(D);
      const docs = D.projects.filter(p => c.projects.includes(p.name)).flatMap(p => [...new Set(c.rows.filter(r => r.project === p.name).map(r => r.period))].filter(m => on.has(`${n.project(p._id)}|${m}`)).flatMap(m => M.docsOf(D, { projectId: p._id, funderId: c.funderId, from: m, to: m })));
      const letter = { name: `${claimModel(c).fileName}.docx`.replace(/[\\/:*?"<>|]/g, '-'), mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: buildDocx(claimDocx(Object.assign({ dateText: ctx.fmtDate(today()) }, c), x.letter, S.settings)) };
      core.sendMail({ title: `إرسال مطالبة — ${esc(c.funder)}`, partyId: c.funderId, subject: `مطالبة مالية بمبلغ ${fmt(c.totals.remaining)} جنيه`, body: x.letter, docs: [...new Map(docs.map(d => [d.id, d])).values()], files: () => core.mailFiles(claimModel(c, S.settings, x.letter), [letter]) });
    },
    'fc-save': () => {
      const { c, letter } = current();
      core.openForm({
        title: 'تسجيل المطالبة في الصادر', submitLabel: 'حفظ وطباعة',
        fields: [{ id: 'i', type: 'info', html: `${esc(c.funder)} — ${money(c.totals.remaining)}. تُحفظ كما صدرت ولا تتغير بعد ذلك لو تغيرت الحركات.` }, { id: 'serial', label: 'رقم الصادر', type: 'text', value: F.nextSerial(S.correspondence, 'out', today().slice(0, 4)), required: true, dir: 'ltr' }, { id: 'date', label: 'التاريخ', type: 'date', value: today(), required: true }],
        onSubmit: async (v) => {
          if (S.correspondence.some(r => r.direction === 'out' && r.serial === v.serial)) throw new Error('رقم الصادر مستخدم من قبل');
          const r = await run([{ op: 'add', col: 'correspondence', data: { direction: 'out', serial: v.serial, date: v.date, party: c.funder, subject: `مطالبة مالية بمبلغ ${fmt(c.totals.remaining)} جنيه`, reference: '', followUp: 'قيد المتابعة', notes: '', funderClaim: { funderId: c.funderId, projectId: c.projectId, from: c.from, to: c.to, amount: c.totals.remaining, letter, data: JSON.stringify(c) } } }], 'تم تسجيل المطالبة في الصادر');
          setTimeout(() => print({ c: Object.assign({}, c, { serial: v.serial, date: v.date }), letter }), 400);
          return r;
        }
      });
    }
  };
  return { panels, actions, models: {} };
}
