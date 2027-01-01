/* =========================================================
   Google Drive والإيميل: رفع المستندات في الخلفية، نقل القديمة، وإرسال التسويات بمرفقاتها
   كل شيء يمر على سكربت جوجل الخاص بالجمعية (cloud/Code.gs). المستند يبقى في البرنامج حتى يتأكد رفعه.
   ========================================================= */
import * as F from '../finance.js';
import * as L from './ledger.js';
import * as M from './models.js';
import * as DB from '../data.js';
import { toBase64, fromBase64, mergePdf, sheetsToPdf } from '../docpdf.js';
import { renderXlsx } from '../xlsxpreview.js';

const MAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export const validCloudUrl = (u) => /^https:\/\/script\.google\.com\/(a\/macros\/[\w.-]+|macros)\/s\/[\w-]+\/exec$/.test(String(u || '').trim());
const mb = (n) => `${(n / 1048576).toLocaleString('en-US', { maximumFractionDigits: 1 })} ميجا`;
/** حد مرفقات جيميل 25 ميجا بعد الترميز */
const MAX_MAIL = 17 * 1048576;
const PAGE_CSS = '.xp-page{position:relative;background:#fff;color:#000;padding:24px;font-family:Arial,sans-serif;box-sizing:border-box}.xp-page *{box-sizing:border-box}.xp-page table{table-layout:fixed;border-collapse:collapse}.xp-page td{padding:1px 5px;line-height:1.35;overflow-wrap:anywhere;white-space:pre-line}.xp-page td.dots{white-space:nowrap;overflow:hidden}.xp-page a{color:#0563C1}.xp-logo{position:absolute;top:24px;left:40px;height:66px}';

export function initCloud(core) {
  const { S, UI, ui, esc, money, today, btn, mini, run, openForm, afterSave, ctx } = core;
  let queue = [], working = false, fails = 0, timer = null, state = '';
  const url = () => validCloudUrl(S.settings.cloudUrl) ? S.settings.cloudUrl.trim() : '';
  const fail = (e) => ctx.toast(e.message || 'حدث خطأ', 'error');

  async function call(action, data = {}, to = url()) {
    if (!to) throw new Error('اربط حساب Google من الإعدادات أولاً');
    let r;
    // نص عادي حتى لا يطلب المتصفح إذناً مسبقاً لا يدعمه سكربت جوجل
    try { r = await fetch(to, { method: 'POST', headers: { 'content-type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token: await DB.idToken(), ...data }) }); } catch (e) { throw new Error(navigator.onLine ? 'تعذر الوصول لسكربت جوجل. راجع الرابط وأن النشر لـ «أي شخص» (Anyone)' : 'لا يوجد اتصال بالإنترنت'); }
    let j; try { j = await r.json(); } catch (e) { throw new Error('رد غير مفهوم من جوجل. تأكد أن السكربت منشور كتطبيق ويب لـ «أي شخص» (Anyone)'); }
    if (!j.ok) throw new Error(j.error || 'رفض سكربت جوجل الطلب');
    return j;
  }

  /* ---------------- الرفع في الخلفية ---------------- */
  const LABEL = { transactions: 'مصروفات وإيرادات', receipts: 'إيصالات', cheques: 'شيكات', claims: 'مطالبات', assets: 'عهد', settlements: 'تسويات' };
  function place(a) {
    const o = (S[a.ownerCol] || []).find(x => x._id === a.ownerId) || {}, date = String(o.date || today()), line = (o.lines || [])[0], n = M.namesOf(ui.data()), project = line ? n.project(line.projectId) : o.projectId ? n.project(o.projectId) : '';
    const text = [date, o.party || o.partyName || o.requesterName || o.name || '', line ? n.item(line.itemId) : o.category || '', o.amount ? F.round2(o.amount) : ''].filter(Boolean).join(' - ');
    return { path: [date.slice(0, 4), date.slice(0, 7), project || LABEL[a.ownerCol] || 'أخرى'], name: `${[text, String(a.name || 'مستند').replace(/\.pdf$/i, '')].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]/g, '-').slice(0, 140)}.${{ 'application/pdf': 'pdf', 'image/png': 'png' }[a.mime] || 'jpg'}` };
  }
  async function work() {
    clearTimeout(timer);
    if (working || !queue.length || !url() || !core.isFinance() || navigator.onLine === false) return;
    working = true;
    for (const q of [...queue]) {
      let a = null;
      try {
        a = await DB.claimAttachment(core.me(), q._id); if (!a) continue;
        state = `جارٍ رفع ${a.name || 'مستند'}`; paint();
        const { bytes, partIds } = await ui.docBytes(a), r = await call('upload', { id: a._id, mime: a.mime, data: toBase64(bytes), ...place(a) });
        // لا يُمسح المحتوى من البرنامج قبل التأكد أن جوجل استلمه كاملاً
        if (r.size !== bytes.length) throw new Error('لم يصل الملف كاملاً إلى Google Drive');
        await DB.finishAttachment(core.me(), a, { driveId: r.id, url: r.url }, partIds);
        queue = queue.filter(x => x._id !== a._id); fails = 0; state = '';
      } catch (e) { fails++; state = e.message || String(e); if (a) DB.releaseAttachment(a._id).catch(() => {}); if (fails > 2) break; }
    }
    working = false; paint();
    if (queue.length) timer = setTimeout(work, Math.min(30, 2 ** Math.min(5, fails)) * 20000);
  }
  const paint = () => { const b = document.getElementById('cloud-state'); if (b) b.innerHTML = stateHTML(); };
  const setQueue = (rows) => { queue = rows.filter(a => a.ownerCol !== 'part'); paint(); clearTimeout(timer); timer = setTimeout(work, 1500); };
  window.addEventListener('online', () => { fails = 0; work(); });

  const stateHTML = () => queue.length ? `<p class="fin-note ${fails ? 'warn' : ''}"><i class="fas fa-cloud-arrow-up"></i> ${queue.length} مستند ${url() ? 'ينتظر الرفع' : 'محفوظ في البرنامج وينتظر ربط Google Drive'}.${state ? ` ${esc(state)}` : ''} ${url() ? '<button class="chip" data-action="cloud-now">رفع الآن</button>' : ''}</p>` : '<p class="muted-note"><i class="fas fa-circle-check"></i> كل المستندات مرفوعة.</p>';

  /* ---------------- الإعدادات ---------------- */
  core.cloudHTML = () => `<div class="card"><h4>${url() ? 'مربوط بـ Google Drive ✓' : 'ربط حساب Google الخاص بالجمعية'}</h4>
      ${url() ? '' : `<p>مرة واحدة فقط، من الكمبيوتر، وأنت داخل بحساب الجمعية على Google:</p><ol class="cloud-steps"><li>اضغط <b>نسخ السكربت</b>، ثم افتح <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener">مشروع سكربت جديد</a>.</li><li>امسح المكتوب هناك، والصق السكربت، واحفظ (Ctrl+S).</li><li>من <b>Deploy ← New deployment</b> اختر النوع <b>Web app</b>.</li><li>اجعل <b>Execute as: Me</b> و<b>Who has access: Anyone</b>، ثم <b>Deploy</b>.</li><li>اضغط <b>Authorize access</b> ووافق. لو ظهر تحذير: <b>Advanced ← Go to project</b>. السكربت كتبه البرنامج ويعمل بحسابك أنت فقط.</li><li>انسخ رابط <b>Web app URL</b> (ينتهي بـ <span dir="ltr">/exec</span>) والصقه هنا.</li></ol>`}
      <div class="btn-row">${url() ? btn('cloud-test', 'اختبار الربط', 'fa-plug', 'btn-outline') : btn('cloud-copy', 'نسخ السكربت', 'fa-copy', 'btn-primary')}${btn('cloud-url', url() ? 'تغيير الرابط' : 'لصق الرابط', 'fa-link', url() ? 'btn-outline' : 'btn-success')}</div>
      <p class="muted-note">المستندات تُحفظ في مجلد «مستندات مصر بكرة» مرتبة بالسنة والشهر والمشروع، ويفتحها أي شخص معه الرابط. السكربت لا يقبل إلا مستخدمي البرنامج الذين معهم صلاحية المالية.</p></div>
    <div class="card"><h4>المستندات</h4><div id="cloud-state">${stateHTML()}</div><p class="muted-note">المستندات التي أُضيفت قبل الربط محفوظة داخل البرنامج. النقل يرفعها إلى Google Drive ثم يمسح نسخة البرنامج بعد التأكد من وصولها كاملة.</p>${btn('cloud-move', 'نقل المستندات القديمة', 'fa-cloud-arrow-up', 'btn-outline')}</div>`;
  core.contactsHTML = () => { const list = S.parties.filter(p => p.email).sort((a, b) => String(a.name).localeCompare(String(b.name), 'ar')); return `<div class="office-toolbar">${btn('mail-contact', 'إيميل جديد', 'fa-plus')}</div><p class="muted-note">الجهات التي تراسلها الجمعية. تختار منها عند إرسال أي تسوية أو مطالبة.</p><div class="fin-list">${list.map(p => `<div class="fin-item"><div class="fin-item-main"><b>${esc(p.name)}</b><small>${esc(p.contactName || '')}</small><small dir="ltr" style="text-align:right">${esc(p.email)}</small></div><div class="fin-item-side"><div class="fin-item-actions">${mini('mail-contact', 'fa-pen', 'تعديل', 'var(--primary)', `data-id="${esc(p._id)}"`)}${mini('mail-contact-del', 'fa-trash', 'حذف الإيميل', 'var(--danger)', `data-id="${esc(p._id)}"`)}</div></div></div>`).join('') || ui.empty('لا توجد إيميلات بعد')}</div>`; };

  function contactForm(p, then) {
    openForm({
      title: p ? 'تعديل إيميل' : 'إيميل جديد',
      fields: [ui.partyField({ id: 'party', label: 'الجهة', value: p && p._id, text: p && p.name, required: true }), { id: 'contactName', label: 'اسم المسؤول (اختياري)', type: 'text', value: p ? p.contactName || '' : '' }, { id: 'email', label: 'الإيميل', type: 'email', value: p ? p.email || '' : '', required: true, dir: 'ltr' }],
      onSubmit: async (v) => {
        const email = v.email.trim().toLowerCase(); if (!MAIL_RE.test(email)) throw new Error('إيميل غير صحيح');
        const x = ui.partyOps(v.party, p ? '' : 'contact'), data = { email, contactName: v.contactName.trim() }, add = x.ops.find(o => o.op === 'add');
        if (add) Object.assign(add.data, data); else x.ops.push({ op: 'update', col: 'parties', id: x.partyId, data });
        const r = await run(x.ops, 'تم حفظ الإيميل'); if (then) setTimeout(() => then(x.partyId), 400); return r;
      }
    });
  }

  /* ---------------- الإرسال ---------------- */
  /**
   * files: [{ name, mime, bytes }] ملفات يولدها البرنامج. docs: من M.docsOf
   * كل ملف يُلغى بعلامته، والمستندات تُدمج في PDF واحد أو تُرسل منفصلة
   */
  core.sendMail = async ({ title, partyId, subject, body, files: make, docs = [] }) => {
    if (!url()) { ctx.toast('اربط حساب Google من الإعدادات أولاً لإرسال الإيميلات', 'warning'); UI.setTab = 'cloud'; return core.open('settings', true); }
    ctx.showLoader(true); let files = []; try { files = (await make()).filter(Boolean); } catch (e) { ctx.showLoader(false); return fail(e); } ctx.showLoader(false);
    const open = (pick) => {
      const people = S.parties.filter(p => MAIL_RE.test(p.email || '')).sort((a, b) => (b._id === pick || b._id === partyId) - (a._id === pick || a._id === partyId) || String(a.name).localeCompare(String(b.name), 'ar'));
      openForm({
        title, submitLabel: 'إرسال', wide: true,
        fields: [
          { id: 'who', type: 'custom', wide: true, label: 'إرسال إلى', html: () => `<div class="ml-people">${people.map(p => { const on = p._id === (pick || partyId); return `<div class="ml-row"><span><b>${esc(p.name)}</b>${p.contactName ? ` — ${esc(p.contactName)}` : ''}<small dir="ltr">${esc(p.email)}</small></span><label><input type="checkbox" data-to="${esc(p.email)}" ${on ? 'checked' : ''}> إلى</label><label><input type="checkbox" data-cc="${esc(p.email)}"> نسخة</label></div>`; }).join('') || '<p class="muted-note">لا توجد إيميلات محفوظة. أضف أول إيميل.</p>'}</div><button type="button" class="btn btn-outline btn-sm" id="ml-new"><i class="fas fa-plus"></i> إيميل جديد</button>`,
            mount: () => document.getElementById('ml-new').addEventListener('click', () => contactForm(null, open)), read: () => ({ to: [...document.querySelectorAll('[data-to]:checked')].map(x => x.dataset.to), cc: [...document.querySelectorAll('[data-cc]:checked')].map(x => x.dataset.cc) }) },
          { id: 'subject', label: 'الموضوع', type: 'text', value: subject, required: true, wide: true }, { id: 'body', label: 'نص الرسالة', type: 'textarea', rows: 7, value: body, required: true },
          { id: 'att', type: 'custom', wide: true, label: 'المرفقات (ألغِ العلامة لاستبعاد أي ملف)', html: () => `<div class="ml-files">${files.map((f, i) => `<label class="inline-check"><input type="checkbox" data-file="${i}" checked> <span>${esc(f.name)} <small>${mb(f.bytes.length)}</small></span></label>`).join('')}${docs.length ? `${docs.length > 1 ? '<label class="inline-check ml-merge"><input type="checkbox" id="ml-merge" checked> <b>دمج المستندات المختارة في ملف PDF واحد</b></label>' : ''}${docs.map((d, i) => `<label class="inline-check doc"><input type="checkbox" data-doc="${i}" checked> <span>${esc(d.name)} <small>${esc([d.item, ctx.fmtDate(d.date), `${d.pages} صفحة`].filter(Boolean).join(' • '))}</small></span></label>`).join('')}` : '<p class="muted-note">لا توجد مستندات مرفقة بمصروفات هذه الفترة.</p>'}</div>`,
            read: () => ({ files: [...document.querySelectorAll('[data-file]:checked')].map(x => files[+x.dataset.file]), docs: [...document.querySelectorAll('[data-doc]:checked')].map(x => docs[+x.dataset.doc]), merge: !!(document.getElementById('ml-merge') || {}).checked }) }
        ],
        onSubmit: async (v) => {
          const cc = v.who.cc.filter(x => !v.who.to.includes(x)); if (!v.who.to.length) throw new Error('اختر جهة واحدة على الأقل في «إلى»');
          const payload = v.att.files.map(f => ({ name: f.name, mime: f.mime, data: toBase64(f.bytes) })); let size = v.att.files.reduce((n, f) => n + f.bytes.length, 0), text = v.body; const names = v.att.files.map(f => f.name);
          const load = async (d) => { if (d.driveId) { const r = await call('read', { id: d.driveId }); return fromBase64(r.data); } const a = queue.find(x => x._id === d.id); if (!a) throw new Error(`المستند «${d.name}» غير متاح الآن. استبعده أو حاول بعد قليل`); return (await ui.docBytes(a)).bytes; };
          const got = []; for (const d of v.att.docs) got.push({ name: d.name, mime: d.mime || 'application/pdf', bytes: await load(d), url: d.url });
          if (got.length) {
            let list = got;
            if (v.att.merge && got.length > 1) { try { list = [{ name: 'المستندات.pdf', mime: 'application/pdf', bytes: await mergePdf(got, 'المستندات') }]; } catch (e) { ctx.toast('تعذر دمج أحد الملفات، ستُرسل منفصلة', 'warning'); } }
            const docSize = list.reduce((n, f) => n + f.bytes.length, 0);
            if (size + docSize <= MAX_MAIL) { list.forEach((f) => { payload.push({ name: f.name, mime: f.mime, data: toBase64(f.bytes) }); names.push(f.name); }); size += docSize; }
            else { const links = got.filter(d => d.url); if (links.length < got.length) throw new Error(`حجم المستندات ${mb(docSize)} أكبر من حد الإيميل، وبعضها لم يُرفع على Google Drive بعد. استبعد بعضها أو انتظر الرفع.`); text += `\n\nالمستندات (روابط لكبر حجمها):\n${links.map(d => `- ${d.name}: ${d.url}`).join('\n')}`; names.push(`${links.length} رابط مستند`); }
          }
          if (size > MAX_MAIL) throw new Error(`المرفقات ${mb(size)} أكبر من حد الإيميل`);
          await call('mail', { to: v.who.to, cc, subject: v.subject, body: text, files: payload });
          const who = v.who.to.map(e => (people.find(p => p.email === e) || {}).name || e).join('، ');
          return run([{ op: 'add', col: 'correspondence', data: { direction: 'out', serial: F.nextSerial(S.correspondence, 'out', today().slice(0, 4)), date: today(), party: who, subject: v.subject, reference: '', followUp: 'قيد المتابعة', notes: `أُرسل بالإيميل إلى: ${v.who.to.join('، ')}${cc.length ? `. نسخة: ${cc.join('، ')}` : ''}. المرفقات: ${names.join('، ') || 'لا يوجد'}` } }], `تم الإرسال إلى ${who} وتسجيله في الصادر`);
        }
      });
    };
    open();
  };
  /** Excel، ومعه PDF لمن لا يفتح Excel */
  core.mailFiles = async (m, extra = []) => { const x = await ui.excelFile(m), pdf = await sheetsToPdf((await renderXlsx(x.bytes)).slice(0, 1), PAGE_CSS, m.title); return [...extra, x, pdf && { name: x.name.replace(/\.xlsx$/, '.pdf'), mime: 'application/pdf', bytes: pdf }]; };

  const actions = {
    'cloud-copy': async () => { try { const t = await (await fetch('cloud/Code.gs', { cache: 'no-store' })).text(); if (!/function doPost/.test(t)) throw new Error('تعذر تحميل السكربت'); await navigator.clipboard.writeText(t); ctx.toast('تم نسخ السكربت. الصقه في صفحة Google', 'success'); } catch (e) { fail(e); } },
    'cloud-url': () => openForm({ title: 'رابط سكربت Google', submitLabel: 'اختبار وحفظ', fields: [{ id: 'u', label: 'Web app URL', type: 'text', value: S.settings.cloudUrl || '', required: true, dir: 'ltr', help: 'يبدأ بـ https://script.google.com وينتهي بـ /exec' }], onSubmit: async (v) => { const u = v.u.trim(); if (!validCloudUrl(u)) throw new Error('الرابط غير صحيح. انسخ Web app URL الذي ينتهي بـ /exec'); const r = await call('ping', {}, u), out = await run([{ op: 'set', col: 'meta', id: 'finance', merge: true, data: { cloudUrl: u } }], `تم الربط بحساب ${r.account}`); setTimeout(work, 1500); return out; } }),
    'cloud-test': async () => { ctx.showLoader(true); try { const r = await call('ping'); ctx.toast(`الربط يعمل: ${r.account}. المتبقي اليوم ${r.mailLeft} إيميل`, 'success'); } catch (e) { fail(e); } ctx.showLoader(false); },
    'cloud-now': () => { fails = 0; work(); },
    'cloud-move': async () => { if (!url()) return ctx.toast('اربط حساب Google أولاً', 'warning'); if (!confirm('نقل كل المستندات القديمة إلى Google Drive؟ سيفتحها أي شخص معه رابطها. تُمسح نسخة البرنامج بعد التأكد من وصول كل ملف.')) return; ctx.showLoader(true); try { const n = await DB.queueOldAttachments(); ctx.toast(n ? `${n} مستند في انتظار النقل. يمكنك متابعة عملك` : 'لا توجد مستندات قديمة', 'success'); } catch (e) { fail(e.code === 'permission-denied' ? new Error('انشر قواعد الأمان الجديدة أولاً') : e); } ctx.showLoader(false); },
    'mail-contact': (el) => contactForm(el.dataset.id ? S.parties.find(p => p._id === el.dataset.id) : null),
    'mail-contact-del': async (el) => { if (!confirm('حذف الإيميل من الكشف؟ الجهة نفسها تبقى.')) return; try { afterSave(await run([{ op: 'update', col: 'parties', id: el.dataset.id, data: { email: '', contactName: '' } }], 'تم حذف الإيميل')); } catch (e) { fail(e); } }
  };
  core.cloud = { setQueue, trash: (id) => url() && call('trash', { id }).catch(() => {}), call, work };
  return { panels: {}, actions, models: {} };
}
